import { type ListReader, type ListRows } from '../../platform/reporting';
import { searchCondition } from '../../platform/search';
import {
  ACTIVITY_ACTIONS,
  type ActivityEntryDto,
  type AddAttendeesRequest,
  addIsoDays,
  allowedToolboxTalkTransitions,
  type AttendanceState,
  type CreateToolboxTalkRequest,
  deviceLabel,
  generateId,
  instantFromZoned,
  type LocalizedText,
  type MyToolboxTalksPageDto,
  type MyToolboxTalkTab,
  normalizeSearchText,
  recordNumberFor,
  type ProjectStatus,
  type TimelinePageDto,
  TOOLBOX_TALK_LIMITS,
  type ToolboxTalkActionRequest,
  type ToolboxTalkAttendeeDto,
  type ToolboxTalkCountsDto,
  type ToolboxTalkDto,
  type ToolboxTalkFileDto,
  type ToolboxTalkFileKind,
  type ToolboxTalkListQuery,
  type ToolboxTalkPageDto,
  type ToolboxTalkPersonRefDto,
  toolboxTalkReadiness,
  type ToolboxTalkReadinessIssue,
  toolboxTalkReference,
  type ToolboxTalkRiskAssessmentDto,
  type ToolboxTalkRiskAssessmentOptionDto,
  type ToolboxTalkSignatureDto,
  type ToolboxTalkSummaryDto,
  type ToolboxTalkTransitionRequest,
  type ToolboxTalkWarningDto,
  type UpdateAttendeeRequest,
  type UpdateToolboxTalkRequest,
  zonedDateTimeInput,
  zonedDayStart,
} from '@hse/shared';
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, type SQL, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { parseActivityCursor } from '../../platform/activity';
import { file as fileTable, type OpenedFile } from '../../platform/file-storage';
import { assertSignatureImage } from '../../platform/signature/signature-image';
import { ActionContext, ActionDirectory, ActionEngine, withActionNumber } from '../action';
import { userSummaries, WorkforceUserLinks } from '../identity';
import { ProjectArchivedError, ProjectDirectory, withRecordNumber } from '../project';
import { RiskAssessmentDirectory } from '../risk-assessment';
import { type WorkforcePersonFacts, WorkforceDirectory } from '../workforce';
import { type TalkProject, ToolboxTalkContext } from './toolbox-talk-context';
import {
  ProjectNotAcceptingError,
  ToolboxTalkAttendeeLimitError,
  ToolboxTalkDateError,
  ToolboxTalkFileLimitError,
  ToolboxTalkIncompleteError,
  ToolboxTalkLockedError,
  ToolboxTalkNotEditorError,
  ToolboxTalkSignedError,
  ToolboxTalkTopicInactiveError,
  ToolboxTalkTransitionError,
} from './toolbox-talk.errors';
import {
  type StoredQuestion,
  toolboxTalk,
  toolboxTalkAttendee,
  type ToolboxTalkAttendeeRow,
  toolboxTalkFile,
  type ToolboxTalkFileRow,
  toolboxTalkRiskAssessment,
  type ToolboxTalkRiskAssessmentRow,
  type ToolboxTalkRow,
  toolboxTalkSignature,
  type ToolboxTalkSignatureRow,
} from './toolbox-talk.schema';
import { ToolboxTalkTopicService } from './topic.service';

export const TOOLBOX_TALK_NUMBER_INDEX = 'toolbox_talk.project_id, toolbox_talk.number';
const GUARD = 'malformed JSON';
/** O-181: create and run talks on active, mobilising and On Hold projects. */
const OPEN_STATUSES = ['mobilization', 'active', 'on_hold'];

export interface TalkAccess {
  userId: string;
  granted: ReadonlySet<string>;
  archived: boolean;
  view: boolean;
  conduct: boolean;
  manage: boolean;
  conductor: boolean;
  creator: boolean;
  /** Conductor or creator holding `.conduct`, or `.manage` (T-120). */
  editor: boolean;
  /** The signed-in user's attendee row (by account or linked profile), if any. */
  attendeeId: string | null;
}

export interface LoadedTalk {
  row: ToolboxTalkRow;
  project: TalkProject;
  access: TalkAccess;
  attendees: ToolboxTalkAttendeeRow[];
  signatures: ToolboxTalkSignatureRow[];
}

/** T-120: the one access rule. */
export function toolboxTalkAccess(
  userId: string,
  granted: ReadonlySet<string>,
  row: Pick<ToolboxTalkRow, 'conductorId' | 'createdBy'>,
  attendeeId: string | null,
  archived: boolean,
): TalkAccess {
  const conduct = granted.has('projects.toolbox_talks.conduct');
  const manage = granted.has('projects.toolbox_talks.manage');
  const conductor = row.conductorId === userId;
  const creator = row.createdBy === userId;
  return {
    userId,
    granted,
    archived,
    view: granted.has('projects.toolbox_talks.view'),
    conduct,
    manage,
    conductor,
    creator,
    editor: manage || ((conductor || creator) && conduct),
    attendeeId,
  };
}

/** Drafts and cancelled talks: conductor, creator, `.manage`; the rest: readers and attendees. */
export function mayViewTalk(
  access: TalkAccess,
  row: Pick<ToolboxTalkRow, 'status' | 'cancelledAt'>,
): boolean {
  if (access.conductor || access.creator || access.manage) return true;
  if (row.status === 'draft' || row.cancelledAt !== null) return false;
  return access.view || access.attendeeId !== null;
}

function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

export class StaleTalkError extends ConflictError {
  constructor() {
    super('Someone else changed this toolbox talk. Reload to see the latest version.');
  }
}

/** T-120: the talks a reader sees, for the lists and global search. */
export function toolboxTalkVisibility(userId: string, granted: ReadonlySet<string>): SQL {
  if (granted.has('projects.toolbox_talks.manage')) return sql`1`;
  const publicTalks = granted.has('projects.toolbox_talks.view')
    ? and(ne(toolboxTalk.status, 'draft'), isNull(toolboxTalk.cancelledAt))
    : sql`0`;
  return (
    or(publicTalks, eq(toolboxTalk.conductorId, userId), eq(toolboxTalk.createdBy, userId)) ??
    sql`0`
  );
}

/** T-159: what a search for the talk looks through. */
function talkSearchKey(row: Pick<ToolboxTalkRow, 'topicTitle' | 'crewText'>): string {
  return normalizeSearchText(
    [row.topicTitle.en, row.topicTitle.ar, row.crewText].filter(Boolean).join(' '),
  );
}

function firstText(text: LocalizedText): string {
  return (text.en ?? '').trim() || (text.ar ?? '').trim();
}

/** PLT-37, US-086 – US-090. */
function awaitingSignatures(): SQL {
  return sql`${toolboxTalk.status} = 'in_progress' and not exists (select 1 from toolbox_talk_file f where f.talk_id = ${toolboxTalk.id} and f.kind = 'paper_register' and f.removed_at is null) and exists (select 1 from toolbox_talk_attendee a where a.talk_id = ${toolboxTalk.id} and a.attendance = 'present' and not exists (select 1 from toolbox_talk_signature s where s.attendee_id = a.id and s.cleared_at is null))`;
}

function talkFilter(filter: ToolboxTalkListQuery['filter'], today: string, weekStart: number): SQL | undefined {
  switch (filter) {
    case 'today':
      return eq(toolboxTalk.talkDate, today);
    case 'in_progress':
      return eq(toolboxTalk.status, 'in_progress');
    case 'awaiting_signatures':
      return awaitingSignatures();
    case 'completed_week':
      return and(eq(toolboxTalk.status, 'completed'), gte(toolboxTalk.completedAt, new Date(weekStart)));
    case 'draft':
      return eq(toolboxTalk.status, 'draft');
    default:
      return undefined;
  }
}

/** The last seven days, with today. */
const weekStartOf = (today: string, timeZone: string) =>
  zonedDayStart(addIsoDays(today, -6), timeZone);

/** US-070: the talks of the register, and their order. */
export function toolboxTalkRows(
  query: Omit<ToolboxTalkListQuery, 'offset' | 'limit'>,
  { company, projectId, userId, granted, today }: ListReader,
): ListRows {
  const conditions: SQL[] = [
    eq(toolboxTalk.companyId, company.id),
    eq(toolboxTalk.projectId, projectId),
    toolboxTalkVisibility(userId, granted),
  ];
  if (!query.all) conditions.push(isNull(toolboxTalk.cancelledAt));
  const filter = talkFilter(query.filter, today, weekStartOf(today, company.timeZone));
  if (filter) conditions.push(filter);
  if (query.from) conditions.push(gte(toolboxTalk.talkDate, query.from));
  if (query.to) conditions.push(sql`${toolboxTalk.talkDate} <= ${query.to}`);
  if (query.topic) conditions.push(eq(toolboxTalk.topicId, query.topic));
  if (query.category) conditions.push(eq(toolboxTalk.category, query.category));
  if (query.place)
    conditions.push(
      or(eq(toolboxTalk.areaId, query.place), eq(toolboxTalk.locationId, query.place), eq(toolboxTalk.workZoneId, query.place)) ??
        sql`0`,
    );
  if (query.conductor) conditions.push(eq(toolboxTalk.conductorId, query.conductor));
  if (query.mine)
    conditions.push(or(eq(toolboxTalk.conductorId, userId), eq(toolboxTalk.createdBy, userId)) ?? sql`0`);
  if (query.attendee)
    conditions.push(
      sql`exists (select 1 from toolbox_talk_attendee a where a.talk_id = ${toolboxTalk.id} and a.workforce_member_id = ${query.attendee} and a.attendance = 'present')`,
    );
  if (query.search) {
    const number = recordNumberFor('toolbox_talk', query.search);
    conditions.push(
      or(
        number !== null ? eq(toolboxTalk.number, number) : sql`0`,
        searchCondition(toolboxTalk.searchKey, query.search),
      ) ?? sql`0`,
    );
  }
  return {
    where: and(...conditions),
    order: [desc(toolboxTalk.talkDate), desc(toolboxTalk.startsAt), desc(toolboxTalk.number)],
  };
}

export class ToolboxTalkService {
  readonly topics: ToolboxTalkTopicService;

  constructor(readonly ctx: ToolboxTalkContext) {
    this.topics = new ToolboxTalkTopicService(ctx);
  }

  // ---- Loading and access ----------------------------------------------------------------

  async findRow(companyId: string, projectId: string, id: string): Promise<ToolboxTalkRow | undefined> {
    return this.ctx.db
      .select()
      .from(toolboxTalk)
      .where(and(eq(toolboxTalk.companyId, companyId), eq(toolboxTalk.projectId, projectId), eq(toolboxTalk.id, id)))
      .get();
  }

  attendeeRows(talkId: string): Promise<ToolboxTalkAttendeeRow[]> {
    return this.ctx.db
      .select()
      .from(toolboxTalkAttendee)
      .where(eq(toolboxTalkAttendee.talkId, talkId))
      .orderBy(asc(toolboxTalkAttendee.position))
      .all();
  }

  signatureRows(talkId: string): Promise<ToolboxTalkSignatureRow[]> {
    return this.ctx.db
      .select()
      .from(toolboxTalkSignature)
      .where(eq(toolboxTalkSignature.talkId, talkId))
      .orderBy(asc(toolboxTalkSignature.signedAt))
      .all();
  }

  fileRows(talkId: string): Promise<ToolboxTalkFileRow[]> {
    return this.ctx.db
      .select()
      .from(toolboxTalkFile)
      .where(and(eq(toolboxTalkFile.talkId, talkId), isNull(toolboxTalkFile.removedAt)))
      .orderBy(asc(toolboxTalkFile.createdAt))
      .all();
  }

  linkRows(talkId: string): Promise<ToolboxTalkRiskAssessmentRow[]> {
    return this.ctx.db
      .select()
      .from(toolboxTalkRiskAssessment)
      .where(eq(toolboxTalkRiskAssessment.talkId, talkId))
      .orderBy(asc(toolboxTalkRiskAssessment.position))
      .all();
  }

  /** The attendee row of a user: their account, or the workforce profile linked to it (D-09). */
  async attendeeOf(
    companyId: string,
    userId: string,
    attendees: readonly ToolboxTalkAttendeeRow[],
  ): Promise<string | null> {
    const byUser = attendees.find((a) => a.userId === userId);
    if (byUser) return byUser.id;
    if (!attendees.some((a) => a.workforceMemberId)) return null;
    const memberId = await new WorkforceUserLinks(this.ctx.db).memberOf(userId, companyId);
    if (!memberId) return null;
    return attendees.find((a) => a.workforceMemberId === memberId)?.id ?? null;
  }

  async accessFor(
    userId: string,
    row: ToolboxTalkRow,
    attendees: readonly ToolboxTalkAttendeeRow[],
    archived: boolean,
  ): Promise<TalkAccess> {
    const granted = await this.ctx.resolver.projectPermissions(userId, row.companyId, row.projectId);
    const attendeeId = await this.attendeeOf(row.companyId, userId, attendees);
    return toolboxTalkAccess(userId, granted, row, attendeeId, archived);
  }

  async load(
    tenant: Pick<TenantCompany, 'id'>,
    project: TalkProject,
    principal: Principal,
    id: string,
  ): Promise<LoadedTalk> {
    const row = await this.findRow(tenant.id, project.id, id);
    if (!row) throw new NotFoundError();
    const [attendees, signatures] = await Promise.all([this.attendeeRows(id), this.signatureRows(id)]);
    const access = await this.accessFor(principal.userId, row, attendees, project.status === 'archived');
    if (!mayViewTalk(access, row)) throw new NotFoundError();
    return { row, project, access, attendees, signatures };
  }

  /** T-41: may this user see the talk now? */
  canSee(row: ToolboxTalkRow): (userId: string) => Promise<boolean> {
    return async (userId) => {
      const granted = await this.ctx.resolver.projectPermissions(userId, row.companyId, row.projectId);
      const attendees = await this.attendeeRows(row.id);
      const attendeeId = await this.attendeeOf(row.companyId, userId, attendees);
      // Project routes need project membership (`projects.view`); attendees need no `.view` (O-248).
      if (!granted.has('projects.view')) return false;
      return mayViewTalk(toolboxTalkAccess(userId, granted, row, attendeeId, false), row);
    };
  }

  assertOpenProject(project: TalkProject): void {
    if (project.status === 'archived') throw new ProjectArchivedError();
    if (!OPEN_STATUSES.includes(project.status)) throw new ProjectNotAcceptingError(project.status);
  }

  /** Content changes: Draft or In progress, not cancelled, by an editor. */
  assertEditable(loaded: LoadedTalk): void {
    this.assertOpenProject(loaded.project);
    const { row, access } = loaded;
    if (row.status === 'completed' || row.cancelledAt !== null) throw new ToolboxTalkLockedError();
    if (!access.editor) throw new ToolboxTalkNotEditorError();
  }

  assertVersion(row: ToolboxTalkRow, version: number): void {
    if (row.version !== version) throw new StaleTalkError();
  }

  guard(row: ToolboxTalkRow): Statement {
    return this.ctx.db
      .select({
        ok: sql<number>`case when ${toolboxTalk.version} = ${row.version} and ${toolboxTalk.status} = ${row.status} then 1 else json('talk changed') end`,
      })
      .from(toolboxTalk)
      .where(eq(toolboxTalk.id, row.id));
  }

  /** The row update of a change with the version bump. */
  moved(
    row: ToolboxTalkRow,
    principal: Principal | null,
    next: Partial<ToolboxTalkRow>,
  ): { updated: ToolboxTalkRow; statements: Statement[] } {
    const now = new Date(this.ctx.now());
    const by = principal?.userId ?? null;
    const updated: ToolboxTalkRow = { ...row, ...next, version: row.version + 1, updatedAt: now, updatedBy: by };
    return {
      updated,
      statements: [
        this.guard(row),
        this.ctx.db
          .update(toolboxTalk)
          .set({ ...next, searchKey: talkSearchKey(updated), version: updated.version, updatedAt: now, updatedBy: by })
          .where(and(eq(toolboxTalk.id, row.id), eq(toolboxTalk.version, row.version))),
      ],
    };
  }

  /** A bump of the talk's version alone (child rows changed): keeps stale pages honest. */
  touched(row: ToolboxTalkRow, principal: Principal): Statement {
    return this.ctx.db
      .update(toolboxTalk)
      .set({ version: sql`${toolboxTalk.version} + 1`, updatedAt: new Date(this.ctx.now()), updatedBy: principal.userId })
      .where(eq(toolboxTalk.id, row.id));
  }

  async commit(row: ToolboxTalkRow, statements: Statement[], onGuard: 'transition' | 'conflict' = 'conflict') {
    try {
      await new UnitOfWork(this.ctx.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('read-only')) throw new ToolboxTalkLockedError();
      if (text.includes('UNIQUE') && text.includes('toolbox_talk_signature')) throw new ToolboxTalkSignedError();
      if (text.includes('UNIQUE') && text.includes('toolbox_talk_attendee'))
        throw new ConflictError('This person is already on the register.');
      if (!text.includes(GUARD)) throw error;
      if (onGuard === 'conflict') throw new StaleTalkError();
      const current = await this.ctx.db
        .select({ status: toolboxTalk.status })
        .from(toolboxTalk)
        .where(eq(toolboxTalk.id, row.id))
        .get();
      throw new ToolboxTalkTransitionError(current?.status ?? row.status);
    }
  }

  // ---- Views -----------------------------------------------------------------------------

  private async names(ids: readonly (string | null | undefined)[]): Promise<Map<string, ToolboxTalkPersonRefDto>> {
    const list = ids.filter((id): id is string => Boolean(id));
    const found = await userSummaries(this.ctx.db, list);
    return new Map([...found].map(([id, u]) => [id, { id, name: u.fullName }]));
  }

  private async placeNames(companyId: string, rows: readonly ToolboxTalkRow[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const projectId of new Set(rows.map((r) => r.projectId))) {
      const ids = rows
        .filter((r) => r.projectId === projectId)
        .flatMap((r) => {
          const place = r.workZoneId ?? r.locationId ?? r.areaId;
          return place ? [place] : [];
        });
      if (ids.length === 0) continue;
      const resolved = await this.ctx.places.resolveMany(companyId, projectId, [...new Set(ids)]);
      for (const [id, place] of resolved) result.set(id, place.names.join(' › '));
    }
    return result;
  }

  /** Present / absent / expected / unsigned counts and the paper register per talk. */
  private async tallies(
    ids: readonly string[],
  ): Promise<Map<string, { present: number; absent: number; expected: number; unsigned: number; paper: boolean }>> {
    const result = new Map<string, { present: number; absent: number; expected: number; unsigned: number; paper: boolean }>();
    if (ids.length === 0) return result;
    const [counts, unsigned, papers] = await Promise.all([
      this.ctx.db
        .select({
          talkId: toolboxTalkAttendee.talkId,
          attendance: toolboxTalkAttendee.attendance,
          count: sql<number>`count(*)`,
        })
        .from(toolboxTalkAttendee)
        .where(inArray(toolboxTalkAttendee.talkId, [...ids]))
        .groupBy(toolboxTalkAttendee.talkId, toolboxTalkAttendee.attendance)
        .all(),
      this.ctx.db
        .select({ talkId: toolboxTalkAttendee.talkId, count: sql<number>`count(*)` })
        .from(toolboxTalkAttendee)
        .where(
          and(
            inArray(toolboxTalkAttendee.talkId, [...ids]),
            eq(toolboxTalkAttendee.attendance, 'present'),
            sql`not exists (select 1 from toolbox_talk_signature s where s.attendee_id = ${toolboxTalkAttendee.id} and s.cleared_at is null)`,
          ),
        )
        .groupBy(toolboxTalkAttendee.talkId)
        .all(),
      this.ctx.db
        .select({ talkId: toolboxTalkFile.talkId })
        .from(toolboxTalkFile)
        .where(
          and(
            inArray(toolboxTalkFile.talkId, [...ids]),
            eq(toolboxTalkFile.kind, 'paper_register'),
            isNull(toolboxTalkFile.removedAt),
          ),
        )
        .all(),
    ]);
    for (const id of ids) result.set(id, { present: 0, absent: 0, expected: 0, unsigned: 0, paper: false });
    for (const c of counts) {
      const entry = result.get(c.talkId);
      if (entry) entry[c.attendance] = c.count;
    }
    for (const u of unsigned) {
      const entry = result.get(u.talkId);
      if (entry) entry.unsigned = u.count;
    }
    for (const p of papers) {
      const entry = result.get(p.talkId);
      if (entry) entry.paper = true;
    }
    return result;
  }

  async summaries(companyId: string, rows: readonly ToolboxTalkRow[]): Promise<ToolboxTalkSummaryDto[]> {
    if (rows.length === 0) return [];
    const [projects, names, places, tallies] = await Promise.all([
      new ProjectDirectory(this.ctx.db).getMany(companyId, [...new Set(rows.map((r) => r.projectId))]),
      this.names(rows.map((r) => r.conductorId)),
      this.placeNames(companyId, rows),
      this.tallies(rows.map((r) => r.id)),
    ]);
    return rows.map((row) => {
      const code = projects.get(row.projectId)?.code ?? '';
      const place = row.workZoneId ?? row.locationId ?? row.areaId;
      const tally = tallies.get(row.id) ?? { present: 0, absent: 0, expected: 0, unsigned: 0, paper: false };
      return {
        id: row.id,
        projectId: row.projectId,
        projectCode: code,
        number: row.number,
        reference: toolboxTalkReference(code, row.number),
        status: row.status,
        cancelled: row.cancelledAt !== null,
        topicTitle: row.topicTitle,
        category: row.category,
        date: row.talkDate,
        startsAt: row.startsAt.getTime(),
        durationMinutes: row.durationMinutes,
        placeName: place ? (places.get(place) ?? null) : null,
        conductor: names.get(row.conductorId) ?? null,
        present: tally.present,
        absent: tally.absent,
        expected: tally.expected,
        unsigned: tally.paper ? 0 : tally.unsigned,
        paperRegister: tally.paper,
        completedAt: row.completedAt?.getTime() ?? null,
      };
    });
  }

  private signatureDto(
    row: ToolboxTalkSignatureRow,
    names: Map<string, ToolboxTalkPersonRefDto>,
    project: TalkProject,
  ): ToolboxTalkSignatureDto {
    return {
      id: row.id,
      method: row.method,
      reason: row.reason,
      signedAt: row.signedAt.getTime(),
      capturedBy: names.get(row.capturedBy) ?? null,
      device: row.device,
      imageUrl:
        row.method === 'drawn' && row.fileId
          ? `/projects/${project.id}/toolbox-talks/${row.talkId}/signatures/${row.id}/image`
          : null,
    };
  }

  readiness(loaded: Pick<LoadedTalk, 'row' | 'attendees' | 'signatures'>, paper: boolean): ToolboxTalkReadinessIssue[] {
    const current = loaded.signatures.filter((s) => s.clearedAt === null);
    return toolboxTalkReadiness({
      topicTitle: loaded.row.topicTitle,
      topicPoints: loaded.row.topicPoints,
      attendees: loaded.attendees,
      signedAttendeeIds: new Set(current.flatMap((s) => (s.attendeeId ? [s.attendeeId] : []))),
      paperRegister: paper,
      conductorSigned: current.some((s) => s.role === 'conductor'),
    });
  }

  async toDto(tenant: TenantCompany, loaded: LoadedTalk): Promise<ToolboxTalkDto> {
    const { row, project, access, attendees, signatures } = loaded;
    const [summary] = await this.summaries(tenant.id, [row]);
    if (!summary) throw new NotFoundError();
    const [files, links, actions] = await Promise.all([
      this.fileRows(row.id),
      this.linkRows(row.id),
      new ActionDirectory(this.ctx.db, this.ctx.resolver).actionsForSource(tenant.id, 'toolbox_talk', [row.id]),
    ]);
    const current = signatures.filter((s) => s.clearedAt === null);
    const fileMeta = files.length
      ? await this.ctx.db
          .select()
          .from(fileTable)
          .where(
            inArray(
              fileTable.id,
              files.map((f) => f.fileId),
            ),
          )
          .all()
      : [];
    const metaOf = new Map(fileMeta.map((f) => [f.id, f]));
    const names = await this.names([
      row.createdBy,
      row.completedBy,
      ...current.map((s) => s.capturedBy),
      ...files.map((f) => f.createdBy),
      ...row.addenda.map((a) => a.by),
    ]);
    const memberIds = attendees.flatMap((a) => (a.workforceMemberId ? [a.workforceMemberId] : []));
    const facts: Map<string, WorkforcePersonFacts> =
      row.status === 'completed' || memberIds.length === 0
        ? new Map()
        : await new WorkforceDirectory(this.ctx.db).facts(tenant.id, project.id, memberIds, row.talkDate);
    const attendeeDtos: ToolboxTalkAttendeeDto[] = attendees.map((a) => {
      const signature = current.find((s) => s.attendeeId === a.id);
      const fact = a.workforceMemberId ? facts.get(a.workforceMemberId) : undefined;
      const warnings: ToolboxTalkWarningDto[] = [];
      if (fact) {
        if (!fact.assigned) warnings.push({ kind: 'not_assigned' });
        if (fact.status !== 'active') warnings.push({ kind: 'status', status: fact.status });
        if (fact.medicalExpired) warnings.push({ kind: 'medical_expired' });
      }
      return {
        id: a.id,
        kind: a.kind,
        workforceMemberId: a.workforceMemberId,
        userId: a.userId,
        name: a.name,
        altName: a.altName,
        employeeId: a.employeeId,
        company: a.company,
        jobPosition: a.jobPosition,
        attendance: a.attendance,
        arrivedLate: a.arrivedLate,
        note: a.note,
        warnings,
        signature: signature ? this.signatureDto(signature, names, project) : null,
      };
    });
    let riskAssessments: ToolboxTalkRiskAssessmentDto[] = [];
    if (links.length > 0) {
      const directory = new RiskAssessmentDirectory(this.ctx.db, this.ctx.resolver);
      const described = await Promise.all(links.map((l) => directory.describe(tenant.id, l.revisionId)));
      riskAssessments = links.flatMap((l, i) => {
        const d = described[i];
        return d
          ? [{ revisionId: l.revisionId, seriesId: l.seriesId, reference: d.reference, title: d.title, highestResidual: d.highestResidual }]
          : [];
      });
    }
    const paper = files.some((f) => f.kind === 'paper_register');
    const fileDtos: ToolboxTalkFileDto[] = files.flatMap((f) => {
      const meta = metaOf.get(f.fileId);
      return meta
        ? [
            {
              id: f.id,
              kind: f.kind,
              caption: f.caption,
              fileName: meta.fileName,
              contentType: meta.contentType,
              sizeBytes: meta.sizeBytes,
              uploadedBy: names.get(f.createdBy) ?? null,
              uploadedAt: f.createdAt.getTime(),
            },
          ]
        : [];
    });
    const actionRefs = new Map(actions.map((a) => [a.id, `${project.code}-ACT-${String(a.number).padStart(4, '0')}`]));
    const open = row.status !== 'completed' && row.cancelledAt === null && project.status !== 'archived';
    const conductorSignature = current.find((s) => s.role === 'conductor');
    const transitions = open
      ? allowedToolboxTalkTransitions(row.status, {
          editor: access.editor,
          manage: access.manage,
          cancelled: row.cancelledAt !== null,
          signed: current.length > 0,
        })
      : [];
    const myAttendee = attendees.find((a) => a.id === access.attendeeId);
    return {
      ...summary,
      topicId: row.topicId,
      topicPoints: row.topicPoints,
      coveredPoints: row.coveredPoints,
      areaId: row.areaId,
      locationId: row.locationId,
      workZoneId: row.workZoneId,
      shift: row.shift,
      crewText: row.crewText,
      additionalTopics: row.additionalTopics,
      discussionNotes: row.discussionNotes,
      questions: row.questions.map((q) => ({
        key: q.key,
        text: q.text,
        state: q.state,
        answer: q.answer,
        action: q.actionId ? { id: q.actionId, reference: actionRefs.get(q.actionId) ?? '' } : null,
      })),
      riskAssessments,
      attendees: attendeeDtos,
      conductorSignature: conductorSignature ? this.signatureDto(conductorSignature, names, project) : null,
      files: fileDtos,
      addenda: row.addenda.map((a) => ({ text: a.text, by: names.get(a.by) ?? null, at: a.at })),
      actions: actions.map((a) => ({
        id: a.id,
        reference: actionRefs.get(a.id) ?? '',
        status: a.status,
        voided: a.voided,
      })),
      readiness: this.readiness(loaded, paper),
      transitions,
      access: {
        editor: open && access.editor,
        conduct: access.conduct,
        manage: access.manage,
        canConfirm:
          row.status === 'in_progress' &&
          row.cancelledAt === null &&
          myAttendee?.attendance === 'present' &&
          !current.some((s) => s.attendeeId === myAttendee.id),
        conductor: access.conductor,
        raiseAction:
          access.granted.has('projects.actions.create') &&
          row.cancelledAt === null &&
          (row.status === 'in_progress' || row.status === 'completed') &&
          project.status !== 'archived',
      },
      cancelReason: row.cancelReason,
      cancelledAt: row.cancelledAt?.getTime() ?? null,
      completedBy: row.completedBy ? (names.get(row.completedBy) ?? null) : null,
      createdBy: row.createdBy ? (names.get(row.createdBy) ?? null) : null,
      version: row.version,
      timeZone: tenant.timeZone,
    };
  }

  async detail(tenant: TenantCompany, project: TalkProject, principal: Principal, id: string): Promise<ToolboxTalkDto> {
    return this.toDto(tenant, await this.load(tenant, project, principal, id));
  }

  // ---- Register (PLT-37) -----------------------------------------------------------------

  private visibility(principal: Principal, granted: ReadonlySet<string>): SQL {
    return toolboxTalkVisibility(principal.userId, granted);
  }

  async list(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    query: ToolboxTalkListQuery,
  ): Promise<ToolboxTalkPageDto> {
    const granted = await this.ctx.resolver.projectPermissions(principal.userId, tenant.id, project.id);
    const today = this.ctx.today(tenant);
    const weekStart = weekStartOf(today, tenant.timeZone);
    const base: SQL[] = [
      eq(toolboxTalk.companyId, tenant.id),
      eq(toolboxTalk.projectId, project.id),
      this.visibility(principal, granted),
    ];
    const notCancelled = isNull(toolboxTalk.cancelledAt);
    const { where, order } = toolboxTalkRows(query, {
      company: tenant,
      projectId: project.id,
      userId: principal.userId,
      granted,
      today,
      now: this.ctx.now(),
    });
    const count = (extra: SQL | undefined) =>
      this.ctx.db
        .select({ count: sql<number>`count(*)` })
        .from(toolboxTalk)
        .where(and(...base, notCancelled, extra))
        .get()
        .then((r) => r?.count ?? 0);
    const [rows, total, todayCount, inProgress, awaiting, completedWeek, draft] = await Promise.all([
      this.ctx.db
        .select()
        .from(toolboxTalk)
        .where(where)
        .orderBy(...order)
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db
        .select({ count: sql<number>`count(*)` })
        .from(toolboxTalk)
        .where(where)
        .get()
        .then((r) => r?.count ?? 0),
      count(talkFilter('today', today, weekStart)),
      count(talkFilter('in_progress', today, weekStart)),
      count(talkFilter('awaiting_signatures', today, weekStart)),
      count(talkFilter('completed_week', today, weekStart)),
      count(talkFilter('draft', today, weekStart)),
    ]);
    const counts: ToolboxTalkCountsDto = { today: todayCount, inProgress, awaitingSignatures: awaiting, completedWeek, draft };
    return { counts, items: await this.summaries(tenant.id, rows), total };
  }

  /** `/me/toolbox-talks` (PLT-37). */
  async mine(tenant: TenantCompany, principal: Principal, tab: MyToolboxTalkTab): Promise<MyToolboxTalksPageDto> {
    const memberId = await new WorkforceUserLinks(this.ctx.db).memberOf(principal.userId, tenant.id);
    const me = principal.userId;
    const attendeeMatch = memberId
      ? sql`(a.user_id = ${me} or a.workforce_member_id = ${memberId})`
      : sql`a.user_id = ${me}`;
    const since = this.ctx.now() - 90 * 86_400_000;
    const conditions: Record<MyToolboxTalkTab, SQL> = {
      to_confirm: sql`${toolboxTalk.status} = 'in_progress' and ${toolboxTalk.cancelledAt} is null and exists (select 1 from toolbox_talk_attendee a where a.talk_id = ${toolboxTalk.id} and a.attendance = 'present' and ${attendeeMatch} and not exists (select 1 from toolbox_talk_signature s where s.attendee_id = a.id and s.cleared_at is null))`,
      attended: sql`${toolboxTalk.status} = 'completed' and ${toolboxTalk.startsAt} >= ${since} and exists (select 1 from toolbox_talk_attendee a where a.talk_id = ${toolboxTalk.id} and a.attendance = 'present' and ${attendeeMatch})`,
      conducted: sql`${toolboxTalk.conductorId} = ${me} and ${toolboxTalk.cancelledAt} is null`,
    };
    const counts = {} as Record<MyToolboxTalkTab, number>;
    for (const key of Object.keys(conditions) as MyToolboxTalkTab[]) {
      const row = await this.ctx.db
        .select({ count: sql<number>`count(*)` })
        .from(toolboxTalk)
        .where(and(eq(toolboxTalk.companyId, tenant.id), conditions[key]))
        .get();
      counts[key] = row?.count ?? 0;
    }
    const rows = await this.ctx.db
      .select()
      .from(toolboxTalk)
      .where(and(eq(toolboxTalk.companyId, tenant.id), conditions[tab]))
      .orderBy(desc(toolboxTalk.startsAt))
      .limit(50)
      .all();
    // Archived projects are left out of the work lists.
    const projects = await new ProjectDirectory(this.ctx.db).getMany(tenant.id, [...new Set(rows.map((r) => r.projectId))]);
    const visible = rows.filter((r) => tab === 'attended' || projects.get(r.projectId)?.status !== 'archived');
    return { tab, counts, items: await this.summaries(tenant.id, visible) };
  }

  async riskAssessmentOptions(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    search: string | undefined,
  ): Promise<ToolboxTalkRiskAssessmentOptionDto[]> {
    const granted = await this.ctx.resolver.projectPermissions(principal.userId, tenant.id, project.id);
    if (!granted.has('projects.toolbox_talks.conduct') && !granted.has('projects.toolbox_talks.manage'))
      throw new ForbiddenError();
    const today = this.ctx.today(tenant);
    const found = await new RiskAssessmentDirectory(this.ctx.db, this.ctx.resolver).listApprovedForProject(
      tenant.id,
      project.id,
      { query: search, limit: 50 },
    );
    return found
      .filter((d) => !d.retired && (d.reviewDueOn === null || d.reviewDueOn >= today))
      .map((d) => ({ revisionId: d.id, reference: d.reference, title: d.title, highestResidual: d.highestResidual }));
  }

  /** The workforce picker of the register (O-237): search with warnings. */
  async workforceOptions(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    search: string,
    date: string,
  ): Promise<{ id: string; name: string; altName: string | null; employeeId: string | null; employer: string; warnings: ToolboxTalkWarningDto[] }[]> {
    const granted = await this.ctx.resolver.projectPermissions(principal.userId, tenant.id, project.id);
    if (!granted.has('projects.toolbox_talks.conduct') && !granted.has('projects.toolbox_talks.manage'))
      throw new ForbiddenError();
    const directory = new WorkforceDirectory(this.ctx.db);
    const ids = search.trim().length >= 2 ? await directory.search(tenant.id, search, 20) : await directory.crewOn(tenant.id, project.id, date);
    const facts = await directory.facts(tenant.id, project.id, ids.slice(0, 50), date);
    return [...facts.values()].map((f) => ({
      id: f.id,
      name: f.fullName,
      altName: f.altName,
      employeeId: f.employeeId,
      employer: f.employer,
      warnings: this.warningsOf(f),
    }));
  }

  private warningsOf(f: WorkforcePersonFacts): ToolboxTalkWarningDto[] {
    const warnings: ToolboxTalkWarningDto[] = [];
    if (!f.assigned) warnings.push({ kind: 'not_assigned' });
    if (f.status !== 'active') warnings.push({ kind: 'status', status: f.status });
    if (f.medicalExpired) warnings.push({ kind: 'medical_expired' });
    return warnings;
  }

  // ---- Create, copy and edit (US-086, US-088) --------------------------------------------

  private startsAt(tenant: TenantCompany, date: string, time: string): Date {
    const instant = instantFromZoned(`${date}T${time}`, tenant.timeZone);
    if (instant === null) throw new ValidationError([{ path: 'startTime', message: 'invalidTime' }]);
    return new Date(instant);
  }

  private assertDate(tenant: TenantCompany, date: string): void {
    const today = this.ctx.today(tenant);
    const day = Date.parse(`${date}T00:00:00Z`);
    const now = Date.parse(`${today}T00:00:00Z`);
    if (Number.isNaN(day) || Math.abs(day - now) > TOOLBOX_TALK_LIMITS.dateRangeDays * 86_400_000)
      throw new ToolboxTalkDateError(TOOLBOX_TALK_LIMITS.dateRangeDays);
  }

  private async assertConductor(tenant: TenantCompany, project: TalkProject, userId: string): Promise<void> {
    const granted = await this.ctx.resolver.projectPermissions(userId, tenant.id, project.id);
    if (!granted.has('projects.view') || !granted.has('projects.toolbox_talks.conduct'))
      throw new ValidationError([{ path: 'conductorId', message: 'notConductor' }]);
  }

  private async validatePlace(
    tenant: TenantCompany,
    project: TalkProject,
    place: { areaId?: string | null; locationId?: string | null; workZoneId?: string | null },
    current?: ToolboxTalkRow,
  ): Promise<{ areaId: string | null; locationId: string | null; workZoneId: string | null }> {
    const selection = {
      areaId: place.areaId ?? null,
      locationId: place.locationId ?? null,
      workZoneId: place.workZoneId ?? null,
    };
    const issues = await this.ctx.places.validateSelection(tenant.id, project.id, selection, {
      allowInactiveIds: current
        ? [current.areaId, current.locationId, current.workZoneId].filter((x): x is string => Boolean(x))
        : [],
    });
    if (issues.length > 0) throw new ValidationError(issues);
    return selection;
  }

  private async validatedLinks(
    tenant: TenantCompany,
    project: TalkProject,
    revisionIds: readonly string[],
  ): Promise<{ revisionId: string; seriesId: string }[]> {
    const unique = [...new Set(revisionIds)];
    if (unique.length > TOOLBOX_TALK_LIMITS.riskAssessmentsMax)
      throw new ValidationError([{ path: 'riskAssessmentIds', message: 'tooMany' }]);
    const directory = new RiskAssessmentDirectory(this.ctx.db, this.ctx.resolver);
    const today = this.ctx.today(tenant);
    const result: { revisionId: string; seriesId: string }[] = [];
    for (const id of unique) {
      const d = await directory.describe(tenant.id, id);
      const usable = d && d.projectId === project.id && (await directory.isUsable(tenant.id, id, today));
      if (!d || !usable) throw new ValidationError([{ path: 'riskAssessmentIds', message: 'notUsable' }]);
      result.push({ revisionId: d.id, seriesId: d.seriesId });
    }
    return result;
  }

  private linkStatements(
    tenant: TenantCompany,
    talkId: string,
    links: readonly { revisionId: string; seriesId: string }[],
    by: string,
  ): Statement[] {
    const now = new Date(this.ctx.now());
    return links.map((l, position) =>
      this.ctx.db.insert(toolboxTalkRiskAssessment).values({
        id: generateId(),
        companyId: tenant.id,
        talkId,
        revisionId: l.revisionId,
        seriesId: l.seriesId,
        position,
        createdAt: now,
        createdBy: by,
      }),
    );
  }

  async create(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    input: CreateToolboxTalkRequest,
  ): Promise<ToolboxTalkDto> {
    this.assertOpenProject(project);
    const granted = await this.ctx.resolver.projectPermissions(principal.userId, tenant.id, project.id);
    if (!granted.has('projects.toolbox_talks.conduct')) throw new ForbiddenError();
    this.assertDate(tenant, input.date);
    await this.topics.ensureSeeded(tenant.id);
    let topicId: string | null = null;
    let topicTitle: LocalizedText;
    let topicPoints: LocalizedText[];
    let category: ToolboxTalkRow['category'] = null;
    let durationMinutes = input.durationMinutes ?? null;
    let source: ToolboxTalkRow | undefined;
    if ('topicId' in input) {
      const topic = await this.topics.find(tenant.id, input.topicId);
      if (!topic) throw new NotFoundError();
      if (topic.status !== 'active') throw new ToolboxTalkTopicInactiveError();
      topicId = topic.id;
      topicTitle = topic.title;
      topicPoints = topic.keyPoints;
      category = topic.category;
      durationMinutes ??= topic.durationMinutes;
    } else if ('freeTopic' in input) {
      topicTitle = input.freeTopic.title as LocalizedText;
      topicPoints = input.freeTopic.keyPoints as LocalizedText[];
    } else {
      source = (await this.load(tenant, project, principal, input.copyFrom)).row;
      topicId = source.topicId;
      topicTitle = source.topicTitle;
      topicPoints = source.topicPoints;
      category = source.category;
      durationMinutes ??= source.durationMinutes;
    }
    const conductorId = input.conductorId ?? principal.userId;
    if (conductorId !== principal.userId) await this.assertConductor(tenant, project, conductorId);
    const place = input.place
      ? await this.validatePlace(tenant, project, input.place)
      : source
        ? { areaId: source.areaId, locationId: source.locationId, workZoneId: source.workZoneId }
        : { areaId: null, locationId: null, workZoneId: null };
    const links = await this.validatedLinks(tenant, project, input.riskAssessmentIds ?? []);
    const id = generateId();
    const now = new Date(this.ctx.now());
    const startsAt = this.startsAt(tenant, input.date, input.startTime);
    await withRecordNumber(TOOLBOX_TALK_NUMBER_INDEX, async () => {
      const number = await this.ctx.numbers.peek(project.id, 'toolbox_talk');
      const row: ToolboxTalkRow = {
        id,
        companyId: tenant.id,
        projectId: project.id,
        number,
        status: 'draft',
        topicId,
        topicTitle,
        searchKey: '',
        topicPoints,
        category,
        coveredPoints: [],
        talkDate: input.date,
        startsAt,
        durationMinutes,
        ...place,
        conductorId,
        shift: input.shift ?? source?.shift ?? null,
        crewText: input.crewText ?? source?.crewText ?? null,
        additionalTopics: input.additionalTopics ?? source?.additionalTopics ?? [],
        discussionNotes: null,
        questions: [],
        copiedFromId: source?.id ?? null,
        startedAt: null,
        startedBy: null,
        completedAt: null,
        completedBy: null,
        cancelledAt: null,
        cancelledBy: null,
        cancelReason: null,
        addenda: [],
        version: 1,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      };
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.numbers.claim(project.id, 'toolbox_talk', number),
          this.ctx.db.insert(toolboxTalk).values({ ...row, searchKey: talkSearchKey(row) }),
          ...this.linkStatements(tenant, id, links, principal.userId),
          ...this.ctx.record(principal.userId, row, project, {
            audit: source ? 'toolbox_talk.copied' : 'toolbox_talk.created',
            activity: source ? 'toolbox_talk.copied' : 'toolbox_talk.created',
            newValue: {
              reference: toolboxTalkReference(project.code, number),
              topic: firstText(topicTitle),
              date: input.date,
              copiedFrom: source ? toolboxTalkReference(project.code, source.number) : null,
            },
          }),
        )
        .commit();
    });
    return this.detail(tenant, project, principal, id);
  }

  async update(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    input: UpdateToolboxTalkRequest,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const { row } = loaded;
    this.assertVersion(row, input.version);
    const next: Partial<ToolboxTalkRow> = {};
    const date = input.date ?? row.talkDate;
    if (input.date !== undefined && input.date !== row.talkDate) {
      this.assertDate(tenant, input.date);
      next.talkDate = input.date;
    }
    if (input.date !== undefined || input.startTime !== undefined) {
      const time = input.startTime ?? zonedDateTimeInput(row.startsAt.getTime(), tenant.timeZone).slice(11, 16);
      next.startsAt = this.startsAt(tenant, date, time);
    }
    if (input.durationMinutes !== undefined) next.durationMinutes = input.durationMinutes;
    if (input.place !== undefined) Object.assign(next, await this.validatePlace(tenant, project, input.place ?? {}, row));
    if (input.conductorId !== undefined && input.conductorId !== row.conductorId) {
      if (!loaded.access.manage && !loaded.access.conductor && !loaded.access.creator) throw new ToolboxTalkNotEditorError();
      await this.assertConductor(tenant, project, input.conductorId);
      if (loaded.signatures.some((s) => s.role === 'conductor' && s.clearedAt === null)) throw new ToolboxTalkSignedError();
      next.conductorId = input.conductorId;
    }
    if (input.shift !== undefined) next.shift = input.shift;
    if (input.crewText !== undefined) next.crewText = input.crewText;
    if (input.additionalTopics !== undefined) next.additionalTopics = input.additionalTopics;
    if (input.topicId !== undefined) {
      const topic = await this.topics.find(tenant.id, input.topicId);
      if (!topic) throw new NotFoundError();
      if (topic.status !== 'active') throw new ToolboxTalkTopicInactiveError();
      Object.assign(next, {
        topicId: topic.id,
        topicTitle: topic.title,
        topicPoints: topic.keyPoints,
        category: topic.category,
        coveredPoints: [],
      });
    } else if (input.freeTopic !== undefined) {
      Object.assign(next, {
        topicId: null,
        topicTitle: input.freeTopic.title as LocalizedText,
        topicPoints: input.freeTopic.keyPoints as LocalizedText[],
        category: null,
        coveredPoints: [],
      });
    }
    const notes = input.discussionNotes !== undefined || input.questions !== undefined || input.coveredPoints !== undefined;
    if (input.discussionNotes !== undefined) next.discussionNotes = input.discussionNotes;
    if (input.questions !== undefined) {
      const keys = new Set<string>();
      const before = new Map(row.questions.map((q) => [q.key, q]));
      next.questions = input.questions.map((q): StoredQuestion => {
        if (keys.has(q.key)) throw new ValidationError([{ path: 'questions', message: 'duplicate' }]);
        keys.add(q.key);
        return { key: q.key, text: q.text, state: q.state, answer: q.answer ?? null, actionId: before.get(q.key)?.actionId ?? null };
      });
    }
    if (input.coveredPoints !== undefined) {
      const points = (next.topicPoints ?? row.topicPoints).length;
      next.coveredPoints = [...new Set(input.coveredPoints)].filter((i) => i < points).sort((a, b) => a - b);
    }
    if (Object.keys(next).length === 0) return this.toDto(tenant, loaded);
    const header = Object.keys(next).some((k) => !['discussionNotes', 'questions', 'coveredPoints'].includes(k));
    const { updated, statements } = this.moved(row, principal, next);
    await this.commit(row, [
      ...statements,
      ...this.ctx.record(principal.userId, updated, project, {
        audit: header ? 'toolbox_talk.updated' : 'toolbox_talk.notes_updated',
        activity: header ? 'toolbox_talk.updated' : notes ? 'toolbox_talk.notes_updated' : undefined,
        newValue: { fields: Object.keys(next) },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  async setRiskAssessments(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    revisionIds: readonly string[],
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const links = await this.validatedLinks(tenant, project, revisionIds);
    const current = await this.linkRows(id);
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      ...current.map((l) => this.ctx.db.delete(toolboxTalkRiskAssessment).where(eq(toolboxTalkRiskAssessment.id, l.id))),
      ...this.linkStatements(tenant, id, links, principal.userId),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.risk_assessments_changed',
        activity: 'toolbox_talk.risk_assessments_changed',
        oldValue: { revisions: current.map((l) => l.revisionId) },
        newValue: { revisions: links.map((l) => l.revisionId) },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  // ---- Attendance (US-087) ---------------------------------------------------------------

  private attendeeValues(
    tenant: TenantCompany,
    talkId: string,
    position: number,
    principal: Principal,
    person: Omit<
      ToolboxTalkAttendeeRow,
      'id' | 'companyId' | 'talkId' | 'position' | 'createdAt' | 'createdBy' | 'updatedAt' | 'arrivedLate' | 'note'
    >,
  ): ToolboxTalkAttendeeRow {
    const now = new Date(this.ctx.now());
    return {
      id: generateId(),
      companyId: tenant.id,
      talkId,
      position,
      arrivedLate: false,
      note: null,
      createdAt: now,
      createdBy: principal.userId,
      updatedAt: now,
      ...person,
    };
  }

  private memberAttendee(
    f: WorkforcePersonFacts,
    attendance: AttendanceState,
  ): Pick<
    ToolboxTalkAttendeeRow,
    'kind' | 'workforceMemberId' | 'userId' | 'name' | 'altName' | 'employeeId' | 'company' | 'jobPosition' | 'attendance'
  > {
    return {
      kind: 'workforce',
      workforceMemberId: f.id,
      userId: null,
      name: f.fullName,
      altName: f.altName,
      employeeId: f.employeeId,
      company: f.employer,
      jobPosition: f.jobPositionName,
      attendance,
    };
  }

  /** Users with accounts among attendees: their own account or the user linked to their profile. */
  private async attendeeUsers(companyId: string, attendees: readonly ToolboxTalkAttendeeRow[]): Promise<string[]> {
    const users = attendees.flatMap((a) => (a.userId ? [a.userId] : []));
    const memberIds = attendees.flatMap((a) => (a.workforceMemberId ? [a.workforceMemberId] : []));
    const linked = await new WorkforceUserLinks(this.ctx.db).usersOf(companyId, memberIds);
    for (const entry of linked.values()) if (entry.active) users.push(entry.id);
    return [...new Set(users)];
  }

  async addAttendees(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    input: AddAttendeesRequest,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const { row, attendees } = loaded;
    const directory = new WorkforceDirectory(this.ctx.db);
    let position = attendees.reduce((max, a) => Math.max(max, a.position), 0) + 1;
    const rows: ToolboxTalkAttendeeRow[] = [];
    const inProgress = row.status === 'in_progress';
    if ('loadCrew' in input) {
      const ids = await directory.crewOn(tenant.id, project.id, row.talkDate, {
        employer: input.loadCrew.employer || undefined,
        jobPositionId: input.loadCrew.jobPositionId,
      });
      const fresh = ids.filter((m) => !attendees.some((a) => a.workforceMemberId === m));
      const facts = await directory.facts(tenant.id, project.id, fresh, row.talkDate);
      for (const memberId of fresh) {
        const f = facts.get(memberId);
        if (f) rows.push(this.attendeeValues(tenant, id, position++, principal, this.memberAttendee(f, 'expected')));
      }
    } else if ('workforceMemberId' in input) {
      if (attendees.some((a) => a.workforceMemberId === input.workforceMemberId))
        throw new ConflictError('This person is already on the register.');
      const f = (await directory.facts(tenant.id, project.id, [input.workforceMemberId], row.talkDate)).get(
        input.workforceMemberId,
      );
      if (!f || f.archived) throw new NotFoundError();
      rows.push(this.attendeeValues(tenant, id, position++, principal, this.memberAttendee(f, 'present')));
    } else if ('userId' in input) {
      if (attendees.some((a) => a.userId === input.userId)) throw new ConflictError('This person is already on the register.');
      const granted = await this.ctx.resolver.projectPermissions(input.userId, tenant.id, project.id);
      if (!granted.has('projects.view')) throw new ValidationError([{ path: 'userId', message: 'notMember' }]);
      const user = (await userSummaries(this.ctx.db, [input.userId])).get(input.userId);
      if (!user) throw new NotFoundError();
      rows.push(
        this.attendeeValues(tenant, id, position++, principal, {
          kind: 'user',
          workforceMemberId: null,
          userId: input.userId,
          name: user.fullName,
          altName: null,
          employeeId: null,
          company: null,
          jobPosition: null,
          attendance: 'present',
        }),
      );
    } else {
      rows.push(
        this.attendeeValues(tenant, id, position++, principal, {
          kind: 'visitor',
          workforceMemberId: null,
          userId: null,
          name: input.visitor.name,
          altName: null,
          employeeId: null,
          company: input.visitor.company ?? null,
          jobPosition: null,
          attendance: 'present',
        }),
      );
    }
    if (attendees.length + rows.length > TOOLBOX_TALK_LIMITS.attendeesMax)
      throw new ToolboxTalkAttendeeLimitError(TOOLBOX_TALK_LIMITS.attendeesMax);
    if (rows.length === 0) return this.toDto(tenant, loaded);
    const notify =
      inProgress && !('loadCrew' in input)
        ? await this.ctx.notify(
            'toolbox_talk.confirmation_requested',
            row,
            project,
            principal.userId,
            await this.attendeeUsers(tenant.id, rows),
            async () => true,
          )
        : [];
    await this.commit(row, [
      this.touched(row, principal),
      ...rows.map((r) => this.ctx.db.insert(toolboxTalkAttendee).values(r)),
      ...this.ctx.record(principal.userId, row, project, {
        audit: 'loadCrew' in input ? 'toolbox_talk.attendees_loaded' : 'toolbox_talk.attendee_added',
        activity: 'loadCrew' in input ? 'toolbox_talk.attendees_loaded' : 'toolbox_talk.attendee_added',
        newValue: { count: rows.length, kind: rows[0]?.kind },
        snapshot: 'loadCrew' in input ? { count: rows.length } : { attendeeName: rows[0]?.name ?? '' },
      }),
      ...notify,
    ]);
    return this.detail(tenant, project, principal, id);
  }

  private currentSignatureOf(loaded: LoadedTalk, attendeeId: string): ToolboxTalkSignatureRow | undefined {
    return loaded.signatures.find((s) => s.attendeeId === attendeeId && s.clearedAt === null);
  }

  async updateAttendee(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    attendeeId: string,
    input: UpdateAttendeeRequest,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const attendee = loaded.attendees.find((a) => a.id === attendeeId);
    if (!attendee) throw new NotFoundError();
    if (input.attendance && input.attendance !== 'present' && this.currentSignatureOf(loaded, attendeeId))
      throw new ToolboxTalkSignedError();
    const next: Partial<ToolboxTalkAttendeeRow> = { updatedAt: new Date(this.ctx.now()) };
    if (input.attendance !== undefined) next.attendance = input.attendance;
    if (input.arrivedLate !== undefined) next.arrivedLate = input.arrivedLate;
    if (input.note !== undefined) next.note = input.note;
    const becamePresent =
      loaded.row.status === 'in_progress' && input.attendance === 'present' && attendee.attendance !== 'present';
    const notify = becamePresent
      ? await this.ctx.notify(
          'toolbox_talk.confirmation_requested',
          loaded.row,
          project,
          principal.userId,
          await this.attendeeUsers(tenant.id, [attendee]),
          async () => true,
        )
      : [];
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      this.ctx.db.update(toolboxTalkAttendee).set(next).where(eq(toolboxTalkAttendee.id, attendeeId)),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.attendee_updated',
        oldValue: { attendance: attendee.attendance, arrivedLate: attendee.arrivedLate },
        newValue: { attendance: next.attendance ?? attendee.attendance, arrivedLate: next.arrivedLate ?? attendee.arrivedLate },
      }),
      ...notify,
    ]);
    return this.detail(tenant, project, principal, id);
  }

  async markExpected(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    attendance: 'present' | 'absent',
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const expected = loaded.attendees.filter((a) => a.attendance === 'expected');
    if (expected.length === 0) return this.toDto(tenant, loaded);
    const notify =
      loaded.row.status === 'in_progress' && attendance === 'present'
        ? await this.ctx.notify(
            'toolbox_talk.confirmation_requested',
            loaded.row,
            project,
            principal.userId,
            await this.attendeeUsers(tenant.id, expected),
            async () => true,
          )
        : [];
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      this.ctx.db
        .update(toolboxTalkAttendee)
        .set({ attendance, updatedAt: new Date(this.ctx.now()) })
        .where(and(eq(toolboxTalkAttendee.talkId, id), eq(toolboxTalkAttendee.attendance, 'expected'))),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.attendee_updated',
        newValue: { markedExpected: attendance, count: expected.length },
      }),
      ...notify,
    ]);
    return this.detail(tenant, project, principal, id);
  }

  async removeAttendee(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    attendeeId: string,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const attendee = loaded.attendees.find((a) => a.id === attendeeId);
    if (!attendee) throw new NotFoundError();
    if (loaded.signatures.some((s) => s.attendeeId === attendeeId)) throw new ToolboxTalkSignedError();
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      this.ctx.db.delete(toolboxTalkAttendee).where(eq(toolboxTalkAttendee.id, attendeeId)),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.attendee_removed',
        activity: 'toolbox_talk.attendee_removed',
        oldValue: { name: attendee.name, kind: attendee.kind },
        snapshot: { attendeeName: attendee.name },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  // ---- Signatures (US-089) ---------------------------------------------------------------

  private assertSigning(loaded: LoadedTalk): void {
    this.assertOpenProject(loaded.project);
    if (loaded.row.cancelledAt !== null || loaded.row.status === 'completed') throw new ToolboxTalkLockedError();
    if (loaded.row.status !== 'in_progress') throw new ToolboxTalkTransitionError(loaded.row.status);
  }

  async addSignature(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    input: {
      role: 'attendee' | 'conductor';
      attendeeId: string | null;
      method: 'drawn' | 'unable' | 'confirmed';
      image: File | null;
      reason: string | null;
      userAgent: string | null;
    },
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertSigning(loaded);
    const { row, access } = loaded;
    let attendee: ToolboxTalkAttendeeRow | undefined;
    if (input.role === 'conductor') {
      if (!access.conductor) throw new ForbiddenError();
      if (input.method === 'unable') throw new ValidationError([{ path: 'method', message: 'invalid' }]);
      if (loaded.signatures.some((s) => s.role === 'conductor' && s.clearedAt === null)) throw new ToolboxTalkSignedError();
    } else {
      if (!access.editor) throw new ToolboxTalkNotEditorError();
      if (input.method === 'confirmed') throw new ValidationError([{ path: 'method', message: 'invalid' }]);
      attendee = loaded.attendees.find((a) => a.id === input.attendeeId);
      if (!attendee) throw new NotFoundError();
      if (attendee.attendance !== 'present') throw new ConflictError('Only people marked Present can sign.');
      if (this.currentSignatureOf(loaded, attendee.id)) throw new ToolboxTalkSignedError();
    }
    if (input.method === 'unable') {
      const reason = (input.reason ?? '').trim();
      if (reason.length < TOOLBOX_TALK_LIMITS.unableReasonMin || reason.length > TOOLBOX_TALK_LIMITS.unableReasonMax)
        throw new ValidationError([{ path: 'reason', message: reason.length === 0 ? 'required' : 'tooShort' }]);
    }
    const statements: Statement[] = [];
    let fileId: string | null = null;
    if (input.method === 'drawn') {
      if (!input.image) throw new ValidationError([{ path: 'image', message: 'required' }]);
      await assertSignatureImage(input.image);
      const stored = await this.ctx.files.store({
        companyId: tenant.id,
        category: 'toolbox_talk_signature',
        uploadedBy: principal.userId,
        file: input.image,
        beforeWrite: this.ctx.storageCheck(tenant.id),
      });
      statements.push(stored.statement);
      fileId = stored.row.id;
    }
    const now = new Date(this.ctx.now());
    statements.push(
      this.touched(row, principal),
      this.ctx.db.insert(toolboxTalkSignature).values({
        id: generateId(),
        companyId: tenant.id,
        talkId: id,
        attendeeId: attendee?.id ?? null,
        role: input.role,
        method: input.method,
        fileId,
        reason: input.method === 'unable' ? (input.reason ?? '').trim() : null,
        signedAt: now,
        capturedBy: principal.userId,
        device: deviceLabel(input.userAgent),
        clearedAt: null,
        clearedBy: null,
      }),
      ...this.ctx.record(principal.userId, row, project, {
        audit: input.role === 'conductor' ? 'toolbox_talk.conductor_signed' : 'toolbox_talk.signature_captured',
        activity: input.role === 'conductor' ? 'toolbox_talk.conductor_signed' : 'toolbox_talk.signature_captured',
        newValue: { method: input.method, attendee: attendee?.name ?? null },
        snapshot: { method: input.method, ...(attendee ? { attendeeName: attendee.name } : {}) },
      }),
    );
    await this.commit(row, statements);
    return this.detail(tenant, project, principal, id);
  }

  async clearSignature(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    signatureId: string,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertSigning(loaded);
    const signature = loaded.signatures.find((s) => s.id === signatureId && s.clearedAt === null);
    if (!signature) throw new NotFoundError();
    if (signature.role === 'conductor' ? !loaded.access.conductor : !loaded.access.editor) throw new ToolboxTalkNotEditorError();
    const attendee = loaded.attendees.find((a) => a.id === signature.attendeeId);
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      this.ctx.db
        .update(toolboxTalkSignature)
        .set({ clearedAt: new Date(this.ctx.now()), clearedBy: principal.userId })
        .where(eq(toolboxTalkSignature.id, signatureId)),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.signature_cleared',
        activity: 'toolbox_talk.signature_cleared',
        oldValue: { method: signature.method, attendee: attendee?.name ?? null },
        snapshot: attendee ? { attendeeName: attendee.name } : {},
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  /** US-089: an attendee with an account confirms their own attendance. */
  async confirm(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    userAgent: string | null,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertSigning(loaded);
    const attendee = loaded.attendees.find((a) => a.id === loaded.access.attendeeId);
    if (!attendee) throw new ForbiddenError();
    if (attendee.attendance !== 'present') throw new ConflictError('Only people marked Present can confirm.');
    if (this.currentSignatureOf(loaded, attendee.id)) throw new ToolboxTalkSignedError();
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      this.ctx.db.insert(toolboxTalkSignature).values({
        id: generateId(),
        companyId: tenant.id,
        talkId: id,
        attendeeId: attendee.id,
        role: 'attendee',
        method: 'confirmed',
        fileId: null,
        reason: null,
        signedAt: new Date(this.ctx.now()),
        capturedBy: principal.userId,
        device: deviceLabel(userAgent),
        clearedAt: null,
        clearedBy: null,
      }),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.attendance_confirmed',
        activity: 'toolbox_talk.attendance_confirmed',
        snapshot: { attendeeName: attendee.name },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  async openSignatureImage(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    signatureId: string,
  ): Promise<OpenedFile | null> {
    const loaded = await this.load(tenant, project, principal, id);
    const signature = loaded.signatures.find((s) => s.id === signatureId);
    if (!signature?.fileId) return null;
    return this.ctx.files.open(signature.fileId, tenant.id);
  }

  // ---- Files (US-088) --------------------------------------------------------------------

  async addFile(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    upload: File,
    kind: ToolboxTalkFileKind,
    caption: string | null,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const files = await this.fileRows(id);
    if (files.length >= TOOLBOX_TALK_LIMITS.filesMax) throw new ToolboxTalkFileLimitError(TOOLBOX_TALK_LIMITS.filesMax);
    const stored = await this.ctx.files.store({
      companyId: tenant.id,
      category: 'toolbox_talk_file',
      uploadedBy: principal.userId,
      file: upload,
      beforeWrite: this.ctx.storageCheck(tenant.id),
    });
    await this.commit(loaded.row, [
      stored.statement,
      this.touched(loaded.row, principal),
      this.ctx.db.insert(toolboxTalkFile).values({
        id: generateId(),
        companyId: tenant.id,
        talkId: id,
        fileId: stored.row.id,
        kind,
        caption,
        removedAt: null,
        removedBy: null,
        createdAt: new Date(this.ctx.now()),
        createdBy: principal.userId,
      }),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: kind === 'paper_register' ? 'toolbox_talk.paper_register_added' : 'toolbox_talk.file_added',
        activity: 'toolbox_talk.file_added',
        newValue: { kind, size: stored.row.sizeBytes, type: stored.row.contentType },
        snapshot: { fileName: stored.row.fileName },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  async removeFile(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertEditable(loaded);
    const link = (await this.fileRows(id)).find((f) => f.id === linkId);
    if (!link) throw new NotFoundError();
    await this.commit(loaded.row, [
      this.touched(loaded.row, principal),
      this.ctx.db
        .update(toolboxTalkFile)
        .set({ removedAt: new Date(this.ctx.now()), removedBy: principal.userId })
        .where(eq(toolboxTalkFile.id, linkId)),
      ...this.ctx.record(principal.userId, loaded.row, project, {
        audit: 'toolbox_talk.file_removed',
        activity: 'toolbox_talk.file_removed',
        oldValue: { fileId: link.fileId, kind: link.kind },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  async openFile(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<OpenedFile | null> {
    await this.load(tenant, project, principal, id);
    const link = (await this.fileRows(id)).find((f) => f.id === linkId);
    if (!link) return null;
    return this.ctx.files.open(link.fileId, tenant.id);
  }

  // ---- Workflow (T-115, US-090) ----------------------------------------------------------

  async transition(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    input: ToolboxTalkTransitionRequest,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertOpenProject(project);
    const { row, access } = loaded;
    this.assertVersion(row, input.version);
    const current = loaded.signatures.filter((s) => s.clearedAt === null);
    const allowed = allowedToolboxTalkTransitions(row.status, {
      editor: access.editor,
      manage: access.manage,
      cancelled: row.cancelledAt !== null,
      signed: current.length > 0,
    });
    if (row.status === 'completed' || row.cancelledAt !== null) throw new ToolboxTalkLockedError();
    if (!access.editor) throw new ToolboxTalkNotEditorError();
    if (!allowed.includes(input.to)) throw new ToolboxTalkTransitionError(row.status);
    const now = new Date(this.ctx.now());
    if (input.to === 'start') {
      if (row.talkDate > this.ctx.today(tenant))
        throw new ToolboxTalkTransitionError(row.status);
      if (!firstText(row.topicTitle)) throw new ToolboxTalkIncompleteError([{ part: 'topic' }]);
      const { updated, statements } = this.moved(row, principal, {
        status: 'in_progress',
        startedAt: now,
        startedBy: principal.userId,
        coveredPoints: row.coveredPoints.length > 0 ? row.coveredPoints : row.topicPoints.map((_, i) => i),
      });
      const recipients = await this.attendeeUsers(
        tenant.id,
        loaded.attendees.filter((a) => a.attendance === 'present'),
      );
      await this.commit(
        row,
        [
          ...statements,
          ...this.ctx.record(principal.userId, updated, project, {
            audit: 'toolbox_talk.started',
            activity: 'toolbox_talk.started',
          }),
          ...(await this.ctx.notify('toolbox_talk.confirmation_requested', updated, project, principal.userId, recipients, async () => true)),
        ],
        'transition',
      );
    } else if (input.to === 'complete') {
      const paper = (await this.fileRows(id)).some((f) => f.kind === 'paper_register');
      const issues = this.readiness(loaded, paper);
      if (issues.length > 0) throw new ToolboxTalkIncompleteError(issues);
      const { updated, statements } = this.moved(row, principal, {
        status: 'completed',
        completedAt: now,
        completedBy: principal.userId,
      });
      const present = loaded.attendees.filter((a) => a.attendance === 'present').length;
      const notify =
        row.createdBy && row.createdBy !== row.conductorId
          ? await this.ctx.notify('toolbox_talk.completed', updated, project, principal.userId, [row.createdBy], this.canSee(updated))
          : [];
      await this.commit(
        row,
        [
          ...statements,
          ...this.ctx.record(principal.userId, updated, project, {
            audit: 'toolbox_talk.completed',
            activity: 'toolbox_talk.completed',
            newValue: {
              present,
              absent: loaded.attendees.filter((a) => a.attendance === 'absent').length,
              methods: current.reduce<Record<string, number>>((acc, s) => {
                acc[s.method] = (acc[s.method] ?? 0) + 1;
                return acc;
              }, {}),
              paperRegister: paper,
            },
            snapshot: { present },
          }),
          ...notify,
        ],
        'transition',
      );
    } else {
      const { updated, statements } = this.moved(row, principal, {
        cancelledAt: now,
        cancelledBy: principal.userId,
        cancelReason: input.reason,
      });
      await this.commit(
        row,
        [
          ...statements,
          ...this.ctx.record(principal.userId, updated, project, {
            audit: 'toolbox_talk.cancelled',
            activity: 'toolbox_talk.cancelled',
            newValue: { reason: input.reason },
            snapshot: { reason: input.reason.slice(0, 120) },
          }),
        ],
        'transition',
      );
    }
    return this.detail(tenant, project, principal, id);
  }

  /** O-244: `.manage` appends a correction to a Completed talk. */
  async addAddendum(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    text: string,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (project.status === 'archived') throw new ProjectArchivedError();
    if (!loaded.access.manage) throw new ForbiddenError();
    if (loaded.row.status !== 'completed') throw new ToolboxTalkTransitionError(loaded.row.status);
    const addenda = [...loaded.row.addenda, { text, by: principal.userId, at: this.ctx.now() }];
    const { updated, statements } = this.moved(loaded.row, principal, { addenda });
    await this.commit(loaded.row, [
      ...statements,
      ...this.ctx.record(principal.userId, updated, project, {
        audit: 'toolbox_talk.addendum_added',
        activity: 'toolbox_talk.addendum_added',
        newValue: { text },
      }),
    ]);
    return this.detail(tenant, project, principal, id);
  }

  // ---- Actions (T-121) -------------------------------------------------------------------

  async raiseAction(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    input: ToolboxTalkActionRequest,
  ): Promise<ToolboxTalkDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (project.status === 'archived') throw new ProjectArchivedError();
    const { row, access } = loaded;
    if (!access.granted.has('projects.actions.create')) throw new ForbiddenError();
    if (row.cancelledAt !== null || !['in_progress', 'completed'].includes(row.status))
      throw new ToolboxTalkTransitionError(row.status);
    if (!this.ctx.deps.bucket) throw new Error('Actions need the full request context');
    const question = input.questionKey ? row.questions.find((q) => q.key === input.questionKey) : undefined;
    if (input.questionKey && !question) throw new ValidationError([{ path: 'questionKey', message: 'unknown' }]);
    const engine = new ActionEngine(
      new ActionContext({
        db: this.ctx.db,
        meta: this.ctx.deps.meta,
        clock: this.ctx.deps.clock,
        bucket: this.ctx.deps.bucket,
        resolver: this.ctx.resolver,
      }),
    );
    const label = `${toolboxTalkReference(project.code, row.number)} · ${firstText(row.topicTitle)}`;
    await withActionNumber(async () => {
      const prepared = await engine.prepare({
        tenant,
        project: { id: project.id, code: project.code, status: project.status as ProjectStatus },
        source: { module: 'toolbox_talk', recordId: row.id, label },
        type: 'corrective',
        priority: input.priority ?? 'medium',
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        dueOn: input.dueOn,
        place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
        createdBy: principal.userId,
      });
      // A Completed talk stays unchanged: the question keeps no link (the action is listed on the talk).
      const link: Statement[] =
        question && row.status === 'in_progress'
          ? this.moved(row, principal, {
              questions: row.questions.map((q) => (q.key === question.key ? { ...q, actionId: prepared.row.id } : q)),
            }).statements
          : [];
      await new UnitOfWork(this.ctx.db)
        .add(
          ...prepared.statements,
          ...link,
          ...this.ctx.record(principal.userId, row, project, {
            audit: 'toolbox_talk.action_raised',
            activity: 'toolbox_talk.action_raised',
            newValue: { action: prepared.reference, question: question?.key ?? null },
            snapshot: { actionReference: prepared.reference },
          }),
        )
        .commit();
    });
    return this.detail(tenant, project, principal, id);
  }

  // ---- History ---------------------------------------------------------------------------

  async history(
    tenant: TenantCompany,
    project: TalkProject,
    principal: Principal,
    id: string,
    before: string | undefined,
  ): Promise<TimelinePageDto> {
    const { row } = await this.load(tenant, project, principal, id);
    const { rows, next } = await this.ctx.activity.listForEntity(
      tenant.id,
      { type: 'toolbox_talk', id: row.id },
      { before: parseActivityCursor(before), limit: 50 },
    );
    const actors = await userSummaries(
      this.ctx.db,
      rows.flatMap((r) => (r.actorUserId ? [r.actorUserId] : [])),
    );
    const items: ActivityEntryDto[] = rows.map((entry) => {
      const actor = entry.actorUserId ? actors.get(entry.actorUserId) : undefined;
      const name = entry.action as ActivityEntryDto['action'];
      return {
        id: entry.id,
        action: name,
        group: ACTIVITY_ACTIONS[name],
        actorName: actor?.fullName ?? null,
        actorFormer: actor ? actor.former || actor.companyId !== tenant.id : false,
        occurredAt: entry.occurredAt.getTime(),
        changes: entry.changes ? (JSON.parse(entry.changes) as ActivityEntryDto['changes']) : null,
        snapshot: entry.snapshot ? (JSON.parse(entry.snapshot) as ActivityEntryDto['snapshot']) : {},
      };
    });
    return { nextBefore: next, items };
  }
}
