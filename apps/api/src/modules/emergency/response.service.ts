import {
  EMERGENCY_LIMITS,
  generateId,
  type improvementRequestSchema,
  type recordActionRequestSchema,
  type ResponseDto,
  type ResponseEntryDto,
  type responseEntryRequestSchema,
  type ResponseListQuery,
  type ResponsePageDto,
  responseReadiness,
  responseReference,
  type ResponseSummaryDto,
  type responseTransitionRequestSchema,
  type startResponseRequestSchema,
  type updateImprovementRequestSchema,
  type updateResponseRequestSchema,
} from '@hse/shared';
import { and, asc, desc, eq, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { ConflictError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { OpenedFile } from '../../platform/file-storage';
import { withRecordNumber } from '../project';
import { SafetyEventDirectory } from '../safety-event';
import {
  type EmergencyContext,
  type EmergencyScope,
  errorText,
  isOpenProject,
  minuteOf,
} from './emergency-context';
import {
  ResponseClosedError,
  ResponseEntryLimitError,
  ResponseIncompleteError,
} from './emergency.errors';
import {
  emergencyPlan,
  emergencyResponse,
  emergencyResponseEntry,
  type EmergencyResponseEntryRow,
  type EmergencyResponseRow,
} from './emergency.schema';
import { planInForceAt } from './plan.service';
import { EmergencyRecordService, type OwnerRecord } from './record.service';

type StartInput = z.output<typeof startResponseRequestSchema>;
type UpdateInput = z.output<typeof updateResponseRequestSchema>;
type EntryInput = z.output<typeof responseEntryRequestSchema>;
type TransitionInput = z.output<typeof responseTransitionRequestSchema>;

const NUMBER_INDEX = 'emergency_response.project_id, emergency_response.number';
const DAY_MS = 86_400_000;

/** US-110 (T-148, T-150): how the site responded to a real emergency. */
export class ResponseService {
  private readonly records: EmergencyRecordService;
  private readonly events: SafetyEventDirectory;

  constructor(private readonly ctx: EmergencyContext) {
    this.records = new EmergencyRecordService(ctx);
    this.events = new SafetyEventDirectory(ctx.db, ctx.resolver);
  }

  // ---- Reading ---------------------------------------------------------------------------

  /** O-306: `.responses.view`; whoever started a log always sees it. */
  private base(scope: EmergencyScope): SQL[] {
    return [
      eq(emergencyResponse.companyId, scope.tenant.id),
      eq(emergencyResponse.projectId, scope.project.id),
      ...(scope.access.responses
        ? []
        : [eq(emergencyResponse.startedBy, scope.principal.userId)]),
    ];
  }

  private summary(scope: EmergencyScope, row: EmergencyResponseRow): ResponseSummaryDto {
    return {
      id: row.id,
      reference: responseReference(scope.project.code, row.number),
      type: row.type,
      title: row.title,
      status: row.status,
      closeKind: row.closeKind,
      startedAt: row.startedAt.getTime(),
      endedAt: ms(row.endedAt),
    };
  }

  async list(scope: EmergencyScope, query: ResponseListQuery): Promise<ResponsePageDto> {
    const { access, project } = scope;
    this.assertReader(scope);
    const where = and(
      ...this.base(scope),
      ...(query.status ? [eq(emergencyResponse.status, query.status)] : []),
      ...(query.event ? [eq(emergencyResponse.safetyEventId, query.event)] : []),
    );
    // The logs of an event the reader can't open would say that it exists.
    const hidden =
      query.event !== undefined &&
      (await this.events.viewable(scope.principal, scope.tenant.id, query.event)) === null;
    const [rows, total] = hidden
      ? [[], { n: 0 }]
      : await Promise.all([
          this.ctx.db
            .select()
            .from(emergencyResponse)
            .where(where)
            .orderBy(
              sql`case when ${emergencyResponse.status} = 'open' then 0 else 1 end`,
              desc(emergencyResponse.startedAt),
            )
            .limit(query.limit)
            .offset(query.offset)
            .all(),
          this.ctx.db
            .select({ n: sql<number>`count(*)` })
            .from(emergencyResponse)
            .where(where)
            .get(),
        ]);
    return {
      items: rows.map((row) => this.summary(scope, row)),
      total: total?.n ?? 0,
      canStart: access.record && isOpenProject(project.status),
    };
  }

  private assertReader({ access }: EmergencyScope): void {
    // Without the permission the logs aren't said to exist.
    if (!access.responses && !access.record) throw new NotFoundError();
  }

  /** The response logs part of the Emergency tab; null for readers without `.responses.view`. */
  async overview(scope: EmergencyScope) {
    if (!scope.access.responses) return null;
    const [open, all] = await Promise.all([
      this.list(scope, { status: 'open', offset: 0, limit: 5 }),
      this.list(scope, { offset: 0, limit: 1 }),
    ]);
    return { open: open.items, total: all.total };
  }

  private async load(scope: EmergencyScope, id: string): Promise<EmergencyResponseRow> {
    const row = await this.ctx.db
      .select()
      .from(emergencyResponse)
      .where(and(...this.base(scope), eq(emergencyResponse.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  private entryRows(responseId: string): Promise<EmergencyResponseEntryRow[]> {
    return this.ctx.db
      .select()
      .from(emergencyResponseEntry)
      .where(eq(emergencyResponseEntry.responseId, responseId))
      .orderBy(asc(emergencyResponseEntry.happenedAt), asc(emergencyResponseEntry.createdAt))
      .all();
  }

  private async entryDtos(rows: readonly EmergencyResponseEntryRow[]): Promise<ResponseEntryDto[]> {
    const person = await this.ctx.people(rows.map((r) => r.createdBy));
    const corrected = new Set(rows.map((r) => r.correctsId));
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      text: row.text,
      happenedAt: row.happenedAt.getTime(),
      writtenAt: row.createdAt.getTime(),
      by: person(row.createdBy),
      correctsId: row.correctsId,
      corrected: corrected.has(row.id),
    }));
  }

  /** `after`: entries written later than that moment, and those a later one corrected. */
  async entries(
    scope: EmergencyScope,
    id: string,
    after: number | undefined,
  ): Promise<ResponseEntryDto[]> {
    await this.load(scope, id);
    const all = await this.entryDtos(await this.entryRows(id));
    if (after === undefined) return all;
    const fresh = all.filter((e) => e.writtenAt > after);
    const touched = new Set(fresh.map((e) => e.correctsId));
    return all.filter((e) => e.writtenAt > after || touched.has(e.id));
  }

  private readiness(
    row: EmergencyResponseRow,
    improvements: Awaited<ReturnType<EmergencyRecordService['improvements']>>['facts'],
  ) {
    return responseReadiness({ ...row, endedAt: ms(row.endedAt), improvements });
  }

  async detail(scope: EmergencyScope, id: string): Promise<ResponseDto> {
    const row = await this.load(scope, id);
    const { access, granted, principal, project, tenant } = scope;
    const [entries, improvements, files, person, nameOf, plan, event] = await Promise.all([
      this.entryRows(id).then((rows) => this.entryDtos(rows)),
      this.records.improvements(scope, id),
      this.records.files(tenant.id, id),
      this.ctx.people([row.startedBy, row.closedBy]),
      this.ctx.placeNames(scope, [row]),
      row.planRevisionId
        ? this.ctx.db
            .select({ revision: emergencyPlan.revision })
            .from(emergencyPlan)
            .where(eq(emergencyPlan.id, row.planRevisionId))
            .get()
        : undefined,
      row.safetyEventId
        ? this.events.viewable(principal, tenant.id, row.safetyEventId)
        : null,
    ]);
    const open = row.status === 'open' && isOpenProject(project.status);
    const write = open && access.record;
    return {
      ...this.summary(scope, row),
      place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
      placeName: nameOf(row),
      startedBy: person(row.startedBy),
      services: row.services,
      evacuated: row.evacuated,
      accountedFor: row.accountedFor,
      planFollowed: row.planFollowed,
      planNote: row.planNote,
      planRevision: plan?.revision ?? null,
      outcome: row.outcome,
      lessons: row.lessons,
      safetyEvent: row.safetyEventId
        ? {
            id: event ? row.safetyEventId : '',
            reference: event?.reference ?? null,
            title: event?.title ?? null,
            href: event ? `/projects/${event.projectId}/safety-events/${row.safetyEventId}` : null,
          }
        : null,
      noEventReason: row.noEventReason,
      closeReason: row.closeReason,
      closedAt: ms(row.closedAt),
      closedBy: person(row.closedBy),
      entries,
      improvements: improvements.items,
      files,
      incomplete: row.status === 'open' ? this.readiness(row, improvements.facts) : [],
      can: {
        write,
        close: open && access.manage,
        raiseActions:
          write && project.status !== 'on_hold' && granted.has('projects.actions.create'),
      },
      version: row.version,
    };
  }

  // ---- Writing ---------------------------------------------------------------------------

  private snapshot(
    scope: EmergencyScope,
    row: Pick<EmergencyResponseRow, 'number' | 'title' | 'type'>,
  ) {
    return {
      responseReference: responseReference(scope.project.code, row.number),
      responseTitle: row.title,
      responseType: row.type,
    };
  }

  private entity(id: string) {
    return { type: 'emergency_response', id } as const;
  }

  /** O-305: `.manage` holders of the project, HSE Directors and HSE Managers. */
  private async recipients({ tenant, project }: EmergencyScope): Promise<string[]> {
    const [managers, hse] = await Promise.all([
      this.ctx.holders(tenant.id, project.id, 'projects.emergency.manage'),
      this.ctx.audience.companyRoleHolders(tenant.id, ['hse_director', 'hse_manager']),
    ]);
    return [...managers, ...hse];
  }

  private assertNotFuture(path: string, at: number): void {
    if (at > this.ctx.deps.clock() + EMERGENCY_LIMITS.futureToleranceMs)
      throw invalid(path, 'inFuture');
  }

  async start(scope: EmergencyScope, input: StartInput): Promise<ResponseDto> {
    const { access, principal, project, tenant } = scope;
    this.ctx.assertMay(scope, access.record);
    const now = this.ctx.now();
    const startedAt = input.startedAt ?? now.getTime();
    this.assertNotFuture('startedAt', startedAt);
    if (startedAt < now.getTime() - EMERGENCY_LIMITS.backDays * DAY_MS)
      throw invalid('startedAt', 'tooEarly');
    const [place, plan, recipients] = await Promise.all([
      this.ctx.checkPlace(scope, input.place, 'place'),
      planInForceAt(this.ctx.db, tenant.id, project.id, new Date(startedAt)),
      this.recipients(scope),
    ]);
    const id = generateId();
    const by = principal.userId;
    await withRecordNumber(NUMBER_INDEX, async () => {
      const number = await this.ctx.numbers.peek(project.id, 'response');
      const row = { number, title: input.title, type: input.type };
      const snapshot = this.snapshot(scope, row);
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.numbers.claim(project.id, 'response', number),
          this.ctx.db.insert(emergencyResponse).values({
            id,
            companyId: tenant.id,
            projectId: project.id,
            ...row,
            status: 'open',
            startedAt: new Date(startedAt),
            startedBy: by,
            ...place,
            planRevisionId: plan?.id ?? null,
            version: 1,
            createdAt: now,
            createdBy: by,
            updatedAt: now,
            updatedBy: by,
          }),
          ...this.ctx.record(scope, this.entity(id), 'emergency_response.started', {
            newValue: { ...row, startedAt },
            snapshot,
          }),
          ...(await this.ctx.notify(
            scope,
            this.entity(id),
            'emergency.response_started',
            recipients,
            { ...snapshot, urgent: true },
            (a) => a.responses,
          )),
        )
        .commit();
    });
    return this.detail(scope, id);
  }

  /** An open log the caller may write in. */
  private async loadWritable(scope: EmergencyScope, id: string): Promise<EmergencyResponseRow> {
    const row = await this.load(scope, id);
    this.ctx.assertMay(scope, scope.access.record);
    if (row.status === 'closed') throw new ResponseClosedError();
    return row;
  }

  private bump(
    scope: EmergencyScope,
    row: EmergencyResponseRow,
    values: Partial<EmergencyResponseRow>,
  ): Statement[] {
    return [
      this.ctx.db
        .select({
          ok: sql<number>`case when ${emergencyResponse.version} = ${row.version} and ${emergencyResponse.status} = 'open' then 1 else json('response changed') end`,
        })
        .from(emergencyResponse)
        .where(eq(emergencyResponse.id, row.id)),
      this.ctx.db
        .update(emergencyResponse)
        .set({
          ...values,
          version: row.version + 1,
          updatedAt: this.ctx.now(),
          updatedBy: scope.principal.userId,
        })
        .where(eq(emergencyResponse.id, row.id)),
    ];
  }

  private assertVersion(row: EmergencyResponseRow, version: number): void {
    if (row.version !== version)
      throw new ConflictError('Someone else changed this log. Reload to see the latest version.');
  }

  async update(scope: EmergencyScope, id: string, input: UpdateInput): Promise<ResponseDto> {
    const row = await this.loadWritable(scope, id);
    this.assertVersion(row, input.version);
    const { principal, project, tenant } = scope;
    const values: Partial<EmergencyResponseRow> = {
      ...(input.place === undefined
        ? {}
        : await this.ctx.checkPlace(scope, input.place, 'place', row)),
    };
    for (const field of ['type', 'title', 'services', 'evacuated', 'accountedFor', 'planFollowed',
      'planNote', 'outcome', 'lessons', 'noEventReason'] as const)
      if (input[field] !== undefined) Object.assign(values, { [field]: input[field] });
    if (input.endedAt !== undefined)
      values.endedAt = input.endedAt === null ? null : new Date(input.endedAt);
    if (input.startedAt !== undefined && input.startedAt !== row.startedAt.getTime()) {
      this.assertNotFuture('startedAt', input.startedAt);
      if (input.startedAt < row.createdAt.getTime() - EMERGENCY_LIMITS.backDays * DAY_MS)
        throw invalid('startedAt', 'tooEarly');
      const first = (await this.entryRows(id))[0];
      if (first && first.happenedAt.getTime() < minuteOf(input.startedAt))
        throw invalid('startedAt', 'afterEntry');
      values.startedAt = new Date(input.startedAt);
      // T-147: the plan that applied then, which may be another revision.
      values.planRevisionId =
        (await planInForceAt(this.ctx.db, tenant.id, project.id, values.startedAt))?.id ?? null;
    }
    const after = { ...row, ...values };
    if (after.endedAt) {
      this.assertNotFuture('endedAt', after.endedAt.getTime());
      if (after.endedAt.getTime() < minuteOf(after.startedAt.getTime()))
        throw invalid('endedAt', 'outOfOrder');
    }
    if (input.safetyEventId !== undefined && input.safetyEventId !== row.safetyEventId) {
      if (input.safetyEventId) {
        const event = await this.events.viewable(principal, tenant.id, input.safetyEventId);
        if (event?.projectId !== project.id || event.voided)
          throw invalid('safetyEventId', 'invalid');
      }
      values.safetyEventId = input.safetyEventId;
      if (input.safetyEventId) values.noEventReason = null;
    }
    const changed = Object.entries(values).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(row[key as keyof EmergencyResponseRow]),
    );
    if (changed.length === 0) return this.detail(scope, id);
    const linked = changed.some(([key]) => key === 'safetyEventId') && values.safetyEventId !== null;
    await this.ctx.commit(
      ...this.bump(scope, row, values),
      ...this.ctx.record(
        scope,
        this.entity(id),
        linked ? 'emergency_response.event_linked' : 'emergency_response.updated',
        {
          oldValue: Object.fromEntries(
            changed.map(([key]) => [key, row[key as keyof EmergencyResponseRow]]),
          ),
          newValue: Object.fromEntries(changed),
          snapshot: this.snapshot(scope, after),
        },
      ),
    );
    return this.detail(scope, id);
  }

  /**
   * T-150: append-only and idempotent by the id made on the device. The log's version doesn't
   * move, so people writing at the same time never stop each other.
   */
  async addEntry(scope: EmergencyScope, id: string, input: EntryInput): Promise<ResponseEntryDto[]> {
    const row = await this.load(scope, id);
    const before = await this.entryRows(id);
    // A retry of a saved entry gets its answer, also when the log was closed in between.
    if (before.some((e) => e.id === input.id)) return this.entryDtos(before);
    await this.loadWritable(scope, id);
    if (before.length >= EMERGENCY_LIMITS.entriesMax) throw new ResponseEntryLimitError();
    const now = this.ctx.now();
    const happenedAt = input.happenedAt ?? now.getTime();
    this.assertNotFuture('happenedAt', happenedAt);
    if (happenedAt < minuteOf(row.startedAt.getTime())) throw invalid('happenedAt', 'beforeStart');
    if (input.correctsId) {
      if (!before.some((e) => e.id === input.correctsId)) throw invalid('correctsId', 'invalid');
      if (before.some((e) => e.correctsId === input.correctsId))
        throw invalid('correctsId', 'alreadyCorrected');
    }
    try {
      await this.ctx.commit(
        this.ctx.db.insert(emergencyResponseEntry).values({
          id: input.id,
          companyId: scope.tenant.id,
          responseId: id,
          kind: input.kind,
          text: input.text ?? null,
          happenedAt: new Date(happenedAt),
          correctsId: input.correctsId ?? null,
          createdAt: now,
          createdBy: scope.principal.userId,
        }),
        ...this.ctx.record(
          scope,
          this.entity(id),
          input.correctsId ? 'emergency_response.entry_corrected' : 'emergency_response.entry_added',
          {
            newValue: { ...input, happenedAt },
            snapshot: { ...this.snapshot(scope, row), entryKind: input.kind },
          },
        ),
      );
    } catch (error) {
      if (!errorText(error).includes('UNIQUE')) throw error;
      const saved = await this.entryRows(id);
      if (!saved.some((e) => e.id === input.id))
        throw new ConflictError('This entry could not be saved. Try again.');
      return this.entryDtos(saved);
    }
    return this.entryDtos(await this.entryRows(id));
  }

  async transition(
    scope: EmergencyScope,
    id: string,
    input: TransitionInput,
  ): Promise<ResponseDto> {
    const row = await this.load(scope, id);
    this.ctx.assertMay(scope, scope.access.manage);
    if (row.status === 'closed') throw new ResponseClosedError();
    this.assertVersion(row, input.version);
    if (input.kind === 'completed') {
      const missing = this.readiness(row, (await this.records.improvements(scope, id)).facts);
      if (missing.length > 0) throw new ResponseIncompleteError(missing);
    }
    const reason = input.kind === 'started_in_error' ? input.reason : null;
    const snapshot = this.snapshot(scope, row);
    await this.ctx.commit(
      ...this.bump(scope, row, {
        status: 'closed',
        closeKind: input.kind,
        closeReason: reason,
        closedAt: this.ctx.now(),
        closedBy: scope.principal.userId,
      }),
      ...this.ctx.record(scope, this.entity(id), 'emergency_response.closed', {
        newValue: { kind: input.kind, reason },
        snapshot: { ...snapshot, ...(reason ? { reason } : {}) },
      }),
      ...(await this.ctx.notify(
        scope,
        this.entity(id),
        'emergency.response_closed',
        await this.recipients(scope),
        snapshot,
        (a) => a.responses,
      )),
      // The starter always sees the log, so also without `.responses.view`.
      ...((await this.ctx.accessOf(row.startedBy, scope.tenant.id, scope.project.id)).responses &&
      (await this.recipients(scope)).includes(row.startedBy)
        ? []
        : await this.ctx.notify(
            scope,
            this.entity(id),
            'emergency.response_closed',
            [row.startedBy],
            snapshot,
          )),
    );
    return this.detail(scope, id);
  }

  // ---- Improvements and files --------------------------------------------------------------

  private async owner(scope: EmergencyScope, id: string): Promise<OwnerRecord> {
    const row = await this.loadWritable(scope, id);
    return {
      kind: 'response',
      id,
      reference: responseReference(scope.project.code, row.number),
      place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
      touch: this.ctx.db
        .update(emergencyResponse)
        .set({
          version: sql`${emergencyResponse.version} + 1`,
          updatedAt: this.ctx.now(),
          updatedBy: scope.principal.userId,
        })
        .where(eq(emergencyResponse.id, id)),
    };
  }

  async addImprovement(
    scope: EmergencyScope,
    id: string,
    input: z.output<typeof improvementRequestSchema>,
  ): Promise<ResponseDto> {
    await this.records.addImprovement(scope, await this.owner(scope, id), input);
    return this.detail(scope, id);
  }

  async updateImprovement(
    scope: EmergencyScope,
    id: string,
    improvementId: string,
    input: z.output<typeof updateImprovementRequestSchema>,
  ): Promise<ResponseDto> {
    await this.records.updateImprovement(scope, await this.owner(scope, id), improvementId, input);
    return this.detail(scope, id);
  }

  async removeImprovement(
    scope: EmergencyScope,
    id: string,
    improvementId: string,
  ): Promise<ResponseDto> {
    await this.records.removeImprovement(scope, await this.owner(scope, id), improvementId);
    return this.detail(scope, id);
  }

  async raiseAction(
    scope: EmergencyScope,
    id: string,
    improvementId: string,
    input: z.output<typeof recordActionRequestSchema>,
  ): Promise<ResponseDto> {
    await this.records.raiseAction(scope, await this.owner(scope, id), improvementId, input);
    return this.detail(scope, id);
  }

  async addFile(scope: EmergencyScope, id: string, file: File): Promise<ResponseDto> {
    const owner = await this.owner(scope, id);
    await this.records.addFile(scope, { ...owner, touch: [owner.touch] }, file);
    return this.detail(scope, id);
  }

  async removeFile(scope: EmergencyScope, id: string, fileId: string): Promise<ResponseDto> {
    const owner = await this.owner(scope, id);
    await this.records.removeFile(scope, { ...owner, touch: [owner.touch] }, fileId);
    return this.detail(scope, id);
  }

  async openFile(scope: EmergencyScope, id: string, fileId: string): Promise<OpenedFile | null> {
    await this.load(scope, id);
    return this.records.open(scope.tenant.id, id, fileId);
  }
}

function ms(value: Date | null): number | null {
  return value?.getTime() ?? null;
}
function invalid(path: string, message: string): ValidationError {
  return new ValidationError([{ path, message }]);
}
