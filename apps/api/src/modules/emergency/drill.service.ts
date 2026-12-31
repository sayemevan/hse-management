import {
  addIsoDays,
  addIsoMonths,
  type addParticipantsRequestSchema,
  allowedDrillTransitions,
  type createDrillRequestSchema,
  daysBetween,
  type DrillCrewDto,
  type DrillDto,
  type DrillListQuery,
  type DrillOptionsDto,
  type DrillPageDto,
  drillReadiness,
  drillReference,
  type DrillSummaryDto,
  drillTimesIssue,
  type drillTransitionRequestSchema,
  EMERGENCY_LIMITS,
  evacuationMinutes,
  generateId,
  type improvementRequestSchema,
  type NextDrillDto,
  nextDrillDue,
  type recordActionRequestSchema,
  SCHEDULED_DRILL_TYPES,
  type updateDrillRequestSchema,
  type updateImprovementRequestSchema,
  type updateParticipantRequestSchema,
  zonedDayStart,
  zonedIsoDate,
  normalizeSearchText,
} from '@hse/shared';
import { and, asc, desc, eq, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';

import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { type ListReader, type ListRows } from '../../platform/reporting';
import type { OpenedFile } from '../../platform/file-storage';
import { userSummaries } from '../identity';
import { withRecordNumber } from '../project';
import { drillVisibility } from './emergency-context';
import { WorkforceDirectory, type WorkforcePersonFacts } from '../workforce';
import {
  type EmergencyContext,
  type EmergencyScope,
  errorText,
  inChunks,
  isOpenProject,
  minuteOf,
} from './emergency-context';
import {
  DrillIncompleteError,
  DrillLockedError,
  DrillParticipantLimitError,
  DrillTransitionError,
} from './emergency.errors';
import {
  emergencyDrill,
  emergencyDrillParticipant,
  type EmergencyDrillParticipantRow,
  type EmergencyDrillRow,
} from './emergency.schema';
import { approvedPlan, PlanService } from './plan.service';
import { EmergencyRecordService, type OwnerRecord } from './record.service';

type CreateInput = z.output<typeof createDrillRequestSchema>;
type UpdateInput = z.output<typeof updateDrillRequestSchema>;
type TransitionInput = z.output<typeof drillTransitionRequestSchema>;
type ParticipantsInput = z.output<typeof addParticipantsRequestSchema>;
type ParticipantInput = z.output<typeof updateParticipantRequestSchema>;
type ActionInput = z.output<typeof recordActionRequestSchema>;

interface Loaded {
  row: EmergencyDrillRow;
  /** Coordinator or observer with `.record`, or `.manage`. */
  runner: boolean;
}

const NUMBER_INDEX = 'emergency_drill.project_id, emergency_drill.number';
const DAY_MS = 86_400_000;
/** Columns of a participant row: several rows fit into one statement (100 variables). */
const ROWS_PER_INSERT = 5;

/** Written out: Drizzle leaves the table's name out of a select's columns, and `id` would be `p.id`. */
const DRILL_ID = sql.raw('emergency_drill.id');
const countOf = (condition: SQL) =>
  sql<number>`(select coalesce(sum(case when ${condition} then coalesce(p.head_count, 1) else 0 end), 0) from emergency_drill_participant p where p.drill_id = ${DRILL_ID})`;
export const DRILL_COUNTS = {
  tookPart: countOf(sql`p.kind <> 'headcount' and p.result = 'took_part'`),
  missing: countOf(sql`p.result = 'missing'`),
  excused: countOf(sql`p.result = 'excused'`),
  notMarked: countOf(sql`p.kind <> 'headcount' and p.result = 'not_marked'`),
  headcount: countOf(sql`p.kind = 'headcount'`),
};
type Counts = { [K in keyof typeof DRILL_COUNTS]: number };

const PLANNING_FIELDS = ['plannedAt', 'announced'] as const;
const RESULT_FIELDS = [
  'heldAt',
  'alarmAt',
  'accountedAt',
  'endedAt',
  'alarmHeard',
  'routesClear',
  'equipmentWorked',
  'countsAsEvacuation',
  'result',
  'wentWell',
  'wentBadly',
] as const;

/** US-070: the drills of the register, and their order. */
export function drillRows(
  query: Omit<DrillListQuery, 'offset' | 'limit'>,
  {
    company,
    projectId,
    access,
  }: Pick<ListReader, 'company' | 'projectId'> & { access: EmergencyScope['access'] },
): ListRows {
  const at = sql`coalesce(${emergencyDrill.heldAt}, ${emergencyDrill.plannedAt})`;
  const day = (iso: string) => zonedDayStart(iso, company.timeZone);
  return {
    where: and(
      eq(emergencyDrill.companyId, company.id),
      eq(emergencyDrill.projectId, projectId),
      drillVisibility(access),
      query.cancelled ? undefined : isNull(emergencyDrill.cancelledAt),
      query.type ? eq(emergencyDrill.type, query.type) : undefined,
      query.status ? eq(emergencyDrill.status, query.status) : undefined,
      query.from ? sql`${at} >= ${day(query.from)}` : undefined,
      query.to ? sql`${at} < ${day(addIsoDays(query.to, 1))}` : undefined,
    ),
    order: [desc(at), desc(emergencyDrill.number)],
  };
}

/** US-109 (T-148): drills, their roll call, results and improvements. */
export class DrillService {
  private readonly records: EmergencyRecordService;
  private readonly plans: PlanService;

  constructor(private readonly ctx: EmergencyContext) {
    this.records = new EmergencyRecordService(ctx);
    this.plans = new PlanService(ctx);
  }

  // ---- Reading ---------------------------------------------------------------------------

  /** T-151: planned and cancelled drills only for the people who run them. */
  private visible({ access }: EmergencyScope): SQL | undefined {
    return drillVisibility(access);
  }

  private base(scope: EmergencyScope): SQL[] {
    const visible = this.visible(scope);
    return [
      eq(emergencyDrill.companyId, scope.tenant.id),
      eq(emergencyDrill.projectId, scope.project.id),
      ...(visible ? [visible] : []),
    ];
  }

  private summary(
    scope: Pick<EmergencyScope, 'project'>,
    row: EmergencyDrillRow,
    counts: Counts,
  ): DrillSummaryDto {
    return {
      id: row.id,
      reference: drillReference(scope.project.code, row.number),
      type: row.type,
      title: row.title,
      status: row.status,
      cancelled: row.cancelledAt !== null,
      announced: row.announced,
      plannedAt: row.plannedAt?.getTime() ?? null,
      heldAt: row.heldAt?.getTime() ?? null,
      result: row.result,
      evacuationMinutes: evacuationMinutes(ms(row.alarmAt), ms(row.accountedAt)),
      tookPart: counts.tookPart,
      missing: counts.missing,
      headcount: counts.headcount,
    };
  }

  async list(scope: EmergencyScope, query: DrillListQuery): Promise<DrillPageDto> {
    const { access, project } = scope;
    const { where, order } = drillRows(query, {
      company: scope.tenant,
      projectId: project.id,
      access,
    });
    const [rows, total, next] = await Promise.all([
      this.ctx.db
        .select({ row: emergencyDrill, ...DRILL_COUNTS })
        .from(emergencyDrill)
        .where(where)
        .orderBy(...order)
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db
        .select({ n: sql<number>`count(*)` })
        .from(emergencyDrill)
        .where(where)
        .get(),
      this.next(scope),
    ]);
    const open = isOpenProject(project.status);
    return {
      items: rows.map(({ row, ...counts }) => this.summary(scope, row, counts)),
      total: total?.n ?? 0,
      next,
      canPlan: open && access.manage,
      canRecord: open && (access.record || access.manage),
    };
  }

  /** O-301: when the next fire and evacuation drills are due; nothing without an approved plan. */
  async next(scope: Pick<EmergencyScope, 'tenant' | 'project'>): Promise<NextDrillDto[]> {
    const { tenant, project } = scope;
    const [plan, first] = await Promise.all([
      approvedPlan(this.ctx.db, tenant.id, project.id),
      this.plans.firstApprovedAt(tenant.id, project.id),
    ]);
    if (!plan || first === null) return [];
    const today = this.ctx.today(tenant);
    return Promise.all(
      SCHEDULED_DRILL_TYPES.map(async (type) => {
        const last = await this.ctx.db
          .select({ heldAt: emergencyDrill.heldAt })
          .from(emergencyDrill)
          .where(
            and(
              eq(emergencyDrill.projectId, project.id),
              eq(emergencyDrill.status, 'closed'),
              isNotNull(emergencyDrill.heldAt),
              type === 'evacuation'
                ? or(eq(emergencyDrill.type, type), eq(emergencyDrill.countsAsEvacuation, true))
                : eq(emergencyDrill.type, type),
            ),
          )
          .orderBy(desc(emergencyDrill.heldAt))
          .limit(1)
          .get();
        const lastHeldOn = last?.heldAt
          ? zonedIsoDate(last.heldAt.getTime(), tenant.timeZone)
          : null;
        const dueOn = nextDrillDue({
          intervalMonths:
            type === 'fire' ? plan.fireIntervalMonths : plan.evacuationIntervalMonths,
          lastHeldOn,
          firstApprovedOn: zonedIsoDate(first, tenant.timeZone),
        });
        return { type, dueOn, daysLeft: daysBetween(today, dueOn), lastHeldOn };
      }),
    );
  }

  /** The drills part of the Emergency tab. */
  async overview(scope: EmergencyScope) {
    const [next, last, planned] = await Promise.all([
      this.next(scope),
      this.ctx.db
        .select({ row: emergencyDrill, ...DRILL_COUNTS })
        .from(emergencyDrill)
        .where(and(...this.base(scope), sql`${emergencyDrill.status} in ('held', 'closed')`))
        .orderBy(desc(emergencyDrill.heldAt))
        .limit(1)
        .get(),
      this.ctx.db
        .select({ n: sql<number>`count(*)` })
        .from(emergencyDrill)
        .where(
          and(
            ...this.base(scope),
            eq(emergencyDrill.status, 'planned'),
            isNull(emergencyDrill.cancelledAt),
          ),
        )
        .get(),
    ]);
    return {
      next,
      last: last ? this.summary(scope, last.row, last) : null,
      planned: planned?.n ?? 0,
    };
  }

  async options(scope: EmergencyScope): Promise<DrillOptionsDto> {
    const { access, tenant, project } = scope;
    if (!access.record && !access.manage) throw new ForbiddenError();
    const [ids, plan] = await Promise.all([
      this.ctx.holders(tenant.id, project.id, 'projects.emergency.record'),
      approvedPlan(this.ctx.db, tenant.id, project.id),
    ]);
    const person = await this.ctx.people(ids);
    return {
      users: ids.flatMap((id) => person(id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      scenarios: (plan?.content.scenarios ?? []).map((s) => ({ key: s.key, title: s.title })),
      assemblyPoints: (plan?.content.assemblyPoints ?? []).map((p) => ({
        key: p.key,
        name: p.name,
      })),
      hasPlan: plan !== undefined,
    };
  }

  /** The crew on the drill's day, or the company's workforce by name, for whoever runs the drill. */
  async crew(scope: EmergencyScope, id: string, search: string): Promise<DrillCrewDto> {
    const { row, runner } = await this.load(scope, id);
    if (!runner) throw new ForbiddenError();
    const { tenant, project } = scope;
    const directory = new WorkforceDirectory(this.ctx.db);
    const day = zonedIsoDate(ms(row.heldAt) ?? ms(row.plannedAt) ?? Date.now(), tenant.timeZone);
    const crew = await directory.crewOn(tenant.id, project.id, day);
    const found = search.length >= 2 ? await directory.search(tenant.id, search, 20) : crew.slice(0, 20);
    const facts = new Map(
      (
        await inChunks([...new Set([...crew, ...found])], async (part) => [
          ...(await directory.facts(tenant.id, project.id, part, day)).values(),
        ])
      ).map((f) => [f.id, f]),
    );
    const onCrew = crew.flatMap((memberId) => facts.get(memberId) ?? []);
    const byName = (a: string, b: string) => a.localeCompare(b);
    return {
      workers: found
        .flatMap((memberId) => facts.get(memberId) ?? [])
        .map((f) => ({
          id: f.id,
          name: f.fullName,
          altName: f.altName,
          employeeId: f.employeeId,
          employer: f.employer,
        })),
      employers: [...new Set(onCrew.map((f) => f.employer))].sort(byName),
      positions: [...new Map(onCrew.map((f) => [f.jobPositionId, f.jobPositionName ?? '']))]
        .map(([positionId, name]) => ({ id: positionId, name }))
        .filter((p) => p.name !== '')
        .sort((a, b) => byName(a.name, b.name)),
    };
  }

  private async load(scope: EmergencyScope, id: string): Promise<Loaded> {
    const row = await this.ctx.db
      .select()
      .from(emergencyDrill)
      .where(and(...this.base(scope), eq(emergencyDrill.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    const { access, principal } = scope;
    const named =
      row.coordinatorId === principal.userId || row.observerIds.includes(principal.userId);
    return { row, runner: access.manage || (access.record && named) };
  }

  private participants(drillId: string): Promise<EmergencyDrillParticipantRow[]> {
    return this.ctx.db
      .select()
      .from(emergencyDrillParticipant)
      .where(eq(emergencyDrillParticipant.drillId, drillId))
      .orderBy(asc(emergencyDrillParticipant.position))
      .all();
  }

  private readiness(
    row: EmergencyDrillRow,
    participants: readonly EmergencyDrillParticipantRow[],
    improvements: Awaited<ReturnType<EmergencyRecordService['improvements']>>['facts'],
  ) {
    return drillReadiness({
      type: row.type,
      countsAsEvacuation: row.countsAsEvacuation,
      alarmAt: ms(row.alarmAt),
      accountedAt: ms(row.accountedAt),
      endedAt: ms(row.endedAt),
      result: row.result,
      wentWell: row.wentWell,
      wentBadly: row.wentBadly,
      participants,
      improvements,
    });
  }

  async detail(scope: EmergencyScope, id: string): Promise<DrillDto> {
    const { row, runner } = await this.load(scope, id);
    const { access, project, tenant, granted } = scope;
    const [participants, improvements, files, person, nameOf] = await Promise.all([
      this.participants(id),
      this.records.improvements(scope, id),
      this.records.files(tenant.id, id),
      this.ctx.people([row.coordinatorId, row.closedBy, ...row.observerIds]),
      this.ctx.placeNames(scope, [row]),
    ]);
    const counts: Counts = {
      tookPart: 0,
      missing: 0,
      excused: 0,
      notMarked: 0,
      headcount: 0,
    };
    for (const p of participants) {
      if (p.kind === 'headcount') counts.headcount += p.count ?? 0;
      else if (p.result === 'took_part') counts.tookPart += 1;
      else if (p.result === 'missing') counts.missing += 1;
      else if (p.result === 'excused') counts.excused += 1;
      else counts.notMarked += 1;
    }
    const open = isOpenProject(project.status) && row.cancelledAt === null;
    const run = open && row.status === 'held' && runner;
    return {
      ...this.summary(scope, row, counts),
      scenario:
        row.scenarioKey && row.scenarioTitle
          ? { key: row.scenarioKey, title: row.scenarioTitle }
          : null,
      assemblyPoints: row.assemblyPoints,
      place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
      placeName: nameOf(row),
      coordinator: person(row.coordinatorId),
      observers: row.observerIds.flatMap((userId) => person(userId) ?? []),
      objectives: row.objectives,
      cancelReason: row.cancelReason,
      alarmAt: ms(row.alarmAt),
      accountedAt: ms(row.accountedAt),
      endedAt: ms(row.endedAt),
      alarmHeard: row.alarmHeard,
      routesClear: row.routesClear,
      equipmentWorked: row.equipmentWorked,
      countsAsEvacuation: row.countsAsEvacuation,
      wentWell: row.wentWell,
      wentBadly: row.wentBadly,
      closedAt: ms(row.closedAt),
      closedBy: person(row.closedBy),
      counts: { notMarked: counts.notMarked, excused: counts.excused },
      participants:
        access.record || access.manage || access.responses
          ? participants.map((p) => ({
              id: p.id,
              kind: p.kind,
              name: p.name,
              altName: p.altName,
              employeeId: p.employeeId,
              company: p.company,
              jobPosition: p.jobPosition,
              count: p.count,
              result: p.result,
              note: p.note,
            }))
          : null,
      improvements: improvements.items,
      files,
      incomplete:
        row.status === 'held' ? this.readiness(row, participants, improvements.facts) : [],
      transitions: open
        ? allowedDrillTransitions(row.status, {
            manage: access.manage,
            runner,
            cancelled: false,
          })
        : [],
      can: {
        edit: open && ((row.status === 'planned' && access.manage) || run),
        run,
        raiseActions: run && project.status !== 'on_hold' && granted.has('projects.actions.create'),
      },
      version: row.version,
    };
  }

  // ---- Planning and recording --------------------------------------------------------------

  private bump(
    scope: EmergencyScope,
    row: EmergencyDrillRow,
    values: Partial<EmergencyDrillRow>,
  ): Statement[] {
    return [
      this.ctx.db
        .select({
          ok: sql<number>`case when ${emergencyDrill.version} = ${row.version} and ${emergencyDrill.status} = ${row.status} then 1 else json('drill changed') end`,
        })
        .from(emergencyDrill)
        .where(eq(emergencyDrill.id, row.id)),
      this.ctx.db
        .update(emergencyDrill)
        .set({
          ...values,
          searchKey: normalizeSearchText(values.title ?? row.title),
          version: row.version + 1,
          updatedAt: this.ctx.now(),
          updatedBy: scope.principal.userId,
        })
        .where(eq(emergencyDrill.id, row.id)),
    ];
  }

  /** For the roll call: two people marking at once don't stop each other. */
  private touch(scope: EmergencyScope, id: string): Statement {
    return this.ctx.db
      .update(emergencyDrill)
      .set({
        version: sql`${emergencyDrill.version} + 1`,
        updatedAt: this.ctx.now(),
        updatedBy: scope.principal.userId,
      })
      .where(eq(emergencyDrill.id, id));
  }

  private assertVersion(row: EmergencyDrillRow, version: number): void {
    if (row.version !== version)
      throw new ConflictError('Someone else changed this drill. Reload to see the latest version.');
  }

  private assertChangeable(row: EmergencyDrillRow): void {
    if (row.status === 'closed' || row.cancelledAt) throw new DrillLockedError();
  }

  private assertPlannedAt(scope: EmergencyScope, plannedAt: number): void {
    const { tenant } = scope;
    const today = this.ctx.today(tenant);
    const on = zonedIsoDate(plannedAt, tenant.timeZone);
    if (on < today) throw invalid('plannedAt', 'inPast');
    if (on > addIsoMonths(today, EMERGENCY_LIMITS.drillAheadMonths))
      throw invalid('plannedAt', 'tooLate');
  }

  private assertNotFuture(path: string, at: number | null): void {
    if (at !== null && at > this.ctx.deps.clock() + EMERGENCY_LIMITS.futureToleranceMs)
      throw invalid(path, 'inFuture');
  }

  /** The people running a drill hold `.record` on this project. */
  private async assertRunners(
    scope: EmergencyScope,
    coordinatorId: string | null,
    observerIds: readonly string[],
  ): Promise<void> {
    if (new Set(observerIds).size !== observerIds.length || observerIds.includes(coordinatorId ?? ''))
      throw invalid('observerIds', 'invalid');
    const ids = [...(coordinatorId ? [coordinatorId] : []), ...observerIds];
    for (const id of ids)
      if (!(await this.ctx.accessOf(id, scope.tenant.id, scope.project.id)).record)
        throw invalid(id === coordinatorId ? 'coordinatorId' : 'observerIds', 'noPermission');
  }

  /** Titles and names are copied from the approved plan; kept copies outlive the plan. */
  private async planCopies(
    scope: EmergencyScope,
    input: { scenarioKey?: string | null; assemblyPointKeys?: readonly string[] },
    current: EmergencyDrillRow | null,
  ) {
    const plan = await approvedPlan(this.ctx.db, scope.tenant.id, scope.project.id);
    const values: Partial<
      Pick<EmergencyDrillRow, 'scenarioKey' | 'scenarioTitle' | 'assemblyPoints'>
    > = {};
    if (input.scenarioKey !== undefined && input.scenarioKey !== current?.scenarioKey) {
      const scenario = plan?.content.scenarios.find((s) => s.key === input.scenarioKey);
      if (input.scenarioKey && !scenario) throw invalid('scenarioKey', 'invalid');
      values.scenarioKey = scenario?.key ?? null;
      values.scenarioTitle = scenario?.title ?? null;
    }
    if (input.assemblyPointKeys)
      values.assemblyPoints = [...new Set(input.assemblyPointKeys)].map((key) => {
        const point =
          current?.assemblyPoints.find((p) => p.key === key) ??
          plan?.content.assemblyPoints.find((p) => p.key === key);
        if (!point) throw invalid('assemblyPointKeys', 'invalid');
        return { key, name: point.name };
      });
    return values;
  }

  private snapshot(scope: EmergencyScope, row: Pick<EmergencyDrillRow, 'number' | 'title' | 'type'>) {
    return {
      drillReference: drillReference(scope.project.code, row.number),
      drillTitle: row.title,
      drillType: row.type,
    };
  }

  private entity(id: string) {
    return { type: 'emergency_drill', id } as const;
  }

  async create(scope: EmergencyScope, input: CreateInput): Promise<DrillDto> {
    const { access, principal, tenant, project } = scope;
    this.ctx.assertMay(
      scope,
      input.mode === 'plan' ? access.manage : access.record || access.manage,
    );
    if (input.mode === 'plan') this.assertPlannedAt(scope, input.plannedAt);
    else {
      this.assertNotFuture('heldAt', input.heldAt);
      if (input.heldAt < this.ctx.deps.clock() - EMERGENCY_LIMITS.backDays * DAY_MS)
        throw invalid('heldAt', 'tooEarly');
    }
    const coordinatorId = input.coordinatorId ?? principal.userId;
    await this.assertRunners(scope, coordinatorId, input.observerIds);
    const [copies, place] = await Promise.all([
      this.planCopies(scope, input, null),
      this.ctx.checkPlace(scope, input.place, 'place'),
    ]);
    const id = generateId();
    const now = this.ctx.now();
    const by = principal.userId;
    const held = input.mode === 'record';
    await withRecordNumber(NUMBER_INDEX, async () => {
      const number = await this.ctx.numbers.peek(project.id, 'drill');
      const row = { number, title: input.title, type: input.type };
      const snapshot = this.snapshot(scope, row);
      const notices =
        input.mode === 'plan'
          ? await this.ctx.notify(
              scope,
              this.entity(id),
              'emergency.drill_planned',
              [coordinatorId, ...input.observerIds],
              snapshot,
              (a) => a.record,
            )
          : [];
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.numbers.claim(project.id, 'drill', number),
          this.ctx.db.insert(emergencyDrill).values({
            id,
            companyId: tenant.id,
            projectId: project.id,
            ...row,
            searchKey: normalizeSearchText(input.title),
            status: held ? 'held' : 'planned',
            scenarioKey: copies.scenarioKey ?? null,
            scenarioTitle: copies.scenarioTitle ?? null,
            assemblyPoints: copies.assemblyPoints ?? [],
            ...place,
            coordinatorId,
            observerIds: input.observerIds,
            announced: input.mode === 'plan' ? input.announced : true,
            objectives: input.objectives ?? null,
            plannedAt: input.mode === 'plan' ? new Date(input.plannedAt) : null,
            heldAt: input.mode === 'record' ? new Date(input.heldAt) : null,
            version: 1,
            createdAt: now,
            createdBy: by,
            updatedAt: now,
            updatedBy: by,
          }),
          ...this.ctx.record(
            scope,
            this.entity(id),
            held ? 'emergency_drill.held' : 'emergency_drill.planned',
            { newValue: { ...input }, snapshot },
          ),
          ...notices,
        )
        .commit();
    });
    return this.detail(scope, id);
  }

  async update(scope: EmergencyScope, id: string, input: UpdateInput): Promise<DrillDto> {
    const { row, runner } = await this.load(scope, id);
    const planned = row.status === 'planned';
    this.ctx.assertMay(scope, planned ? scope.access.manage : runner);
    this.assertChangeable(row);
    this.assertVersion(row, input.version);
    const wrong = (planned ? RESULT_FIELDS : PLANNING_FIELDS).find(
      (field) => input[field] !== undefined,
    );
    if (wrong) throw invalid(wrong, 'notAllowed');
    const people = input.coordinatorId !== undefined || input.observerIds !== undefined;
    const coordinatorId = input.coordinatorId ?? row.coordinatorId;
    const observerIds = input.observerIds ?? row.observerIds;
    if (people) {
      // Who runs the drill is the manager's choice, also after it was held.
      if (!scope.access.manage) throw new ForbiddenError();
      await this.assertRunners(
        scope,
        coordinatorId === row.coordinatorId ? null : coordinatorId,
        observerIds.filter((userId) => !row.observerIds.includes(userId)),
      );
      if (observerIds.includes(coordinatorId)) throw invalid('observerIds', 'invalid');
    }
    if (input.plannedAt !== undefined && input.plannedAt !== ms(row.plannedAt))
      this.assertPlannedAt(scope, input.plannedAt);
    const values: Partial<EmergencyDrillRow> = {
      ...(await this.planCopies(scope, input, row)),
      ...(input.place === undefined
        ? {}
        : await this.ctx.checkPlace(scope, input.place, 'place', row)),
      ...(people ? { coordinatorId, observerIds } : {}),
    };
    for (const field of ['type', 'title', 'objectives', 'announced', 'alarmHeard', 'routesClear',
      'equipmentWorked', 'countsAsEvacuation', 'result', 'wentWell', 'wentBadly'] as const)
      if (input[field] !== undefined) Object.assign(values, { [field]: input[field] });
    for (const field of ['plannedAt', 'heldAt', 'alarmAt', 'accountedAt', 'endedAt'] as const) {
      const value = input[field];
      if (value !== undefined) values[field] = value === null ? null : new Date(value);
    }
    const after = { ...row, ...values };
    if (!planned) this.assertTimes(after, input.heldAt !== undefined);
    if (after.type === 'evacuation') values.countsAsEvacuation = false;
    const changed = Object.entries(values).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(row[key as keyof EmergencyDrillRow]),
    );
    if (changed.length === 0) return this.detail(scope, id);
    const added = [coordinatorId, ...observerIds].filter(
      (userId) => userId !== row.coordinatorId && !row.observerIds.includes(userId),
    );
    const results = changed.some(([key]) => (RESULT_FIELDS as readonly string[]).includes(key));
    const snapshot = this.snapshot(scope, after);
    await this.ctx.commit(
      ...this.bump(scope, row, values),
      ...this.ctx.record(
        scope,
        this.entity(id),
        results ? 'emergency_drill.results_updated' : 'emergency_drill.updated',
        {
          oldValue: Object.fromEntries(
            changed.map(([key]) => [key, row[key as keyof EmergencyDrillRow]]),
          ),
          newValue: Object.fromEntries(changed),
          snapshot,
        },
      ),
      ...(planned && added.length > 0
        ? await this.ctx.notify(
            scope,
            this.entity(id),
            'emergency.drill_planned',
            added,
            snapshot,
            (a) => a.record,
          )
        : []),
    );
    return this.detail(scope, id);
  }

  private assertTimes(row: EmergencyDrillRow, heldChanged: boolean): void {
    const heldAt = ms(row.heldAt) ?? 0;
    if (heldChanged) {
      this.assertNotFuture('heldAt', heldAt);
      if (heldAt < row.createdAt.getTime() - EMERGENCY_LIMITS.backDays * DAY_MS)
        throw invalid('heldAt', 'tooEarly');
    }
    const times = {
      heldAt: minuteOf(heldAt),
      alarmAt: ms(row.alarmAt),
      accountedAt: ms(row.accountedAt),
      endedAt: ms(row.endedAt),
    };
    const issue = drillTimesIssue(times);
    if (issue) throw invalid(issue.path, issue.message);
    for (const path of ['alarmAt', 'accountedAt', 'endedAt'] as const)
      this.assertNotFuture(path, times[path]);
  }

  async transition(scope: EmergencyScope, id: string, input: TransitionInput): Promise<DrillDto> {
    const { row, runner } = await this.load(scope, id);
    const { access, tenant, project, principal } = scope;
    this.ctx.assertMay(scope, input.transition === 'hold' ? runner : access.manage);
    if (row.status === 'closed') throw new DrillLockedError();
    const allowed = allowedDrillTransitions(row.status, {
      manage: access.manage,
      runner,
      cancelled: row.cancelledAt !== null,
    });
    if (!allowed.includes(input.transition)) throw new DrillTransitionError(input.transition);
    this.assertVersion(row, input.version);
    const now = this.ctx.now();
    const by = principal.userId;
    const entity = this.entity(id);
    const snapshot = this.snapshot(scope, row);
    if (input.transition === 'hold') {
      this.assertNotFuture('heldAt', input.heldAt);
      await this.ctx.commit(
        ...this.bump(scope, row, { status: 'held', heldAt: new Date(input.heldAt) }),
        ...this.ctx.record(scope, entity, 'emergency_drill.held', {
          newValue: { heldAt: input.heldAt },
          snapshot,
        }),
      );
    } else if (input.transition === 'cancel') {
      await this.ctx.commit(
        ...this.bump(scope, row, { cancelledAt: now, cancelledBy: by, cancelReason: input.reason }),
        ...this.ctx.record(scope, entity, 'emergency_drill.cancelled', {
          newValue: { reason: input.reason },
          snapshot: { ...snapshot, reason: input.reason },
        }),
      );
    } else {
      const [participants, improvements] = await Promise.all([
        this.participants(id),
        this.records.improvements(scope, id),
      ]);
      const missing = this.readiness(row, participants, improvements.facts);
      if (missing.length > 0) throw new DrillIncompleteError(missing);
      const managers = await this.ctx.holders(tenant.id, project.id, 'projects.emergency.manage');
      await this.ctx.commit(
        ...this.bump(scope, row, { status: 'closed', closedAt: now, closedBy: by }),
        ...this.ctx.record(scope, entity, 'emergency_drill.closed', {
          newValue: { result: row.result, participants: participants.length },
          snapshot,
        }),
        ...(await this.ctx.notify(
          scope,
          entity,
          'emergency.drill_closed',
          [...managers, row.coordinatorId],
          snapshot,
        )),
      );
    }
    return this.detail(scope, id);
  }

  // ---- Roll call (Doc 28 rule 2) -----------------------------------------------------------

  /** A held drill the caller runs. */
  private async loadRunning(scope: EmergencyScope, id: string): Promise<EmergencyDrillRow> {
    const { row, runner } = await this.load(scope, id);
    this.ctx.assertMay(scope, runner);
    this.assertChangeable(row);
    if (row.status !== 'held') throw new DrillTransitionError('roll_call');
    return row;
  }

  private participantRecord(
    scope: EmergencyScope,
    row: EmergencyDrillRow,
    newValue: Record<string, unknown>,
    count: number,
  ): Statement[] {
    return this.ctx.record(
      scope,
      this.entity(row.id),
      'emergency_drill.participants_changed',
      { newValue, snapshot: { ...this.snapshot(scope, row), count } },
    );
  }

  async addParticipants(
    scope: EmergencyScope,
    id: string,
    input: ParticipantsInput,
  ): Promise<DrillDto> {
    const row = await this.loadRunning(scope, id);
    const { tenant, project, principal } = scope;
    const existing = await this.participants(id);
    const directory = new WorkforceDirectory(this.ctx.db);
    const heldOn = zonedIsoDate(ms(row.heldAt) ?? 0, tenant.timeZone);
    const now = this.ctx.now();
    let position = existing.reduce((max, p) => Math.max(max, p.position), 0);
    const make = (
      values: Pick<EmergencyDrillParticipantRow, 'kind' | 'name' | 'result'> &
        Partial<EmergencyDrillParticipantRow>,
    ): EmergencyDrillParticipantRow => ({
      id: generateId(),
      companyId: tenant.id,
      drillId: id,
      workforceMemberId: null,
      userId: null,
      altName: null,
      employeeId: null,
      company: null,
      jobPosition: null,
      count: null,
      note: null,
      position: ++position,
      createdAt: now,
      createdBy: principal.userId,
      ...values,
    });
    const member = (f: WorkforcePersonFacts, result: 'not_marked' | 'took_part') =>
      make({
        kind: 'workforce',
        workforceMemberId: f.id,
        name: f.fullName,
        altName: f.altName,
        employeeId: f.employeeId,
        company: f.employer,
        jobPosition: f.jobPositionName,
        result,
      });
    const facts = async (ids: readonly string[]) =>
      new Map(
        (
          await inChunks(ids, async (part) => [
            ...(await directory.facts(tenant.id, project.id, part, heldOn)).values(),
          ])
        ).map((f) => [f.id, f]),
      );
    const rows: EmergencyDrillParticipantRow[] = [];
    if ('loadCrew' in input) {
      const here = new Set(existing.map((p) => p.workforceMemberId));
      const ids = (
        await directory.crewOn(tenant.id, project.id, heldOn, {
          employer: input.loadCrew.employer || undefined,
          jobPositionId: input.loadCrew.jobPositionId,
        })
      ).filter((memberId) => !here.has(memberId));
      this.assertRoom(existing, ids.length);
      const found = await facts(ids);
      for (const memberId of ids) {
        const f = found.get(memberId);
        if (f) rows.push(member(f, 'not_marked'));
      }
    } else if ('workforceMemberId' in input) {
      const f = (await facts([input.workforceMemberId])).get(input.workforceMemberId);
      if (!f || f.archived) throw new NotFoundError();
      rows.push(member(f, 'took_part'));
    } else if ('userId' in input) {
      if (!(await this.ctx.audience.members(tenant.id, project.id)).includes(input.userId))
        throw invalid('userId', 'notMember');
      const user = (await userSummaries(this.ctx.db, [input.userId])).get(input.userId);
      if (!user) throw new NotFoundError();
      rows.push(
        make({ kind: 'user', userId: user.id, name: user.fullName, result: 'took_part' }),
      );
    } else if ('visitor' in input) {
      rows.push(
        make({
          kind: 'visitor',
          name: input.visitor.name,
          company: input.visitor.company ?? null,
          result: 'took_part',
        }),
      );
    } else {
      if (existing.filter((p) => p.kind === 'headcount').length >= EMERGENCY_LIMITS.headcountRowsMax)
        throw new DrillParticipantLimitError(EMERGENCY_LIMITS.headcountRowsMax);
      rows.push(
        make({
          kind: 'headcount',
          name: input.headcount.name,
          count: input.headcount.count,
          result: 'took_part',
        }),
      );
    }
    if (rows.length === 0) return this.detail(scope, id);
    if (rows[0]?.kind !== 'headcount') this.assertRoom(existing, rows.length);
    const inserts: Statement[] = [];
    for (let start = 0; start < rows.length; start += ROWS_PER_INSERT)
      inserts.push(
        this.ctx.db
          .insert(emergencyDrillParticipant)
          .values(rows.slice(start, start + ROWS_PER_INSERT)),
      );
    try {
      await this.ctx.commit(
        ...inserts,
        this.touch(scope, id),
        ...this.participantRecord(
          scope,
          row,
          { added: rows.length, kind: rows[0]?.kind },
          rows.length,
        ),
      );
    } catch (error) {
      if (errorText(error).includes('UNIQUE'))
        throw new ConflictError('This person is already on the list.');
      throw error;
    }
    return this.detail(scope, id);
  }

  private assertRoom(existing: readonly EmergencyDrillParticipantRow[], adding: number): void {
    const named = existing.filter((p) => p.kind !== 'headcount').length;
    if (named + adding > EMERGENCY_LIMITS.participantsMax)
      throw new DrillParticipantLimitError(EMERGENCY_LIMITS.participantsMax);
  }

  /** "Mark the rest as Took part." */
  async markRest(scope: EmergencyScope, id: string): Promise<DrillDto> {
    const row = await this.loadRunning(scope, id);
    const rest = (await this.participants(id)).filter(
      (p) => p.kind !== 'headcount' && p.result === 'not_marked',
    );
    if (rest.length > 0)
      await this.ctx.commit(
        this.ctx.db
          .update(emergencyDrillParticipant)
          .set({ result: 'took_part' })
          .where(
            and(
              eq(emergencyDrillParticipant.drillId, id),
              eq(emergencyDrillParticipant.result, 'not_marked'),
            ),
          ),
        this.touch(scope, id),
        ...this.participantRecord(scope, row, { markedRest: rest.length }, rest.length),
      );
    return this.detail(scope, id);
  }

  private async participant(drillId: string, id: string): Promise<EmergencyDrillParticipantRow> {
    const found = (await this.participants(drillId)).find((p) => p.id === id);
    if (!found) throw new NotFoundError();
    return found;
  }

  async updateParticipant(
    scope: EmergencyScope,
    id: string,
    participantId: string,
    input: ParticipantInput,
  ): Promise<DrillDto> {
    const row = await this.loadRunning(scope, id);
    const current = await this.participant(id, participantId);
    const group = current.kind === 'headcount';
    if (group ? input.result !== undefined : input.count !== undefined)
      throw invalid(group ? 'result' : 'count', 'notAllowed');
    const values = {
      result: input.result ?? current.result,
      note: input.note === undefined ? current.note : input.note,
      count: input.count ?? current.count,
    };
    await this.ctx.commit(
      this.ctx.db
        .update(emergencyDrillParticipant)
        .set(values)
        .where(eq(emergencyDrillParticipant.id, participantId)),
      this.touch(scope, id),
      ...this.participantRecord(
        scope,
        row,
        { participantId, before: current.result, after: values.result },
        1,
      ),
    );
    return this.detail(scope, id);
  }

  async removeParticipant(
    scope: EmergencyScope,
    id: string,
    participantId: string,
  ): Promise<DrillDto> {
    const row = await this.loadRunning(scope, id);
    const current = await this.participant(id, participantId);
    await this.ctx.commit(
      this.ctx.db
        .delete(emergencyDrillParticipant)
        .where(eq(emergencyDrillParticipant.id, participantId)),
      this.touch(scope, id),
      ...this.participantRecord(scope, row, { removed: current.name, kind: current.kind }, 1),
    );
    return this.detail(scope, id);
  }

  // ---- Improvements and files --------------------------------------------------------------

  private async owner(scope: EmergencyScope, id: string): Promise<OwnerRecord> {
    const row = await this.loadRunning(scope, id);
    return {
      kind: 'drill',
      id,
      reference: drillReference(scope.project.code, row.number),
      place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
      touch: this.touch(scope, id),
    };
  }

  async addImprovement(
    scope: EmergencyScope,
    id: string,
    input: z.output<typeof improvementRequestSchema>,
  ): Promise<DrillDto> {
    await this.records.addImprovement(scope, await this.owner(scope, id), input);
    return this.detail(scope, id);
  }

  async updateImprovement(
    scope: EmergencyScope,
    id: string,
    improvementId: string,
    input: z.output<typeof updateImprovementRequestSchema>,
  ): Promise<DrillDto> {
    await this.records.updateImprovement(scope, await this.owner(scope, id), improvementId, input);
    return this.detail(scope, id);
  }

  async removeImprovement(
    scope: EmergencyScope,
    id: string,
    improvementId: string,
  ): Promise<DrillDto> {
    await this.records.removeImprovement(scope, await this.owner(scope, id), improvementId);
    return this.detail(scope, id);
  }

  async raiseAction(
    scope: EmergencyScope,
    id: string,
    improvementId: string,
    input: ActionInput,
  ): Promise<DrillDto> {
    await this.records.raiseAction(scope, await this.owner(scope, id), improvementId, input);
    return this.detail(scope, id);
  }

  async addFile(scope: EmergencyScope, id: string, file: File): Promise<DrillDto> {
    const owner = await this.owner(scope, id);
    await this.records.addFile(scope, { ...owner, touch: [owner.touch] }, file);
    return this.detail(scope, id);
  }

  async removeFile(scope: EmergencyScope, id: string, fileId: string): Promise<DrillDto> {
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
