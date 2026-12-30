import {
  type ActivityAction,
  type ActivityChanges,
  type ActivitySnapshot,
  type EmergencyAccessDto,
  type NotificationParams,
  type NotificationType,
  type PersonRefDto,
  type PlanPlace,
  zonedIsoDate,
} from '@hse/shared';

import { type SQL, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, ForbiddenError, ValidationError } from '../../core/errors/app-error';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { ActivityService } from '../../platform/activity';
import { type AuditAction, AuditLogService } from '../../platform/audit-log';
import { FileStorageService } from '../../platform/file-storage';
import { NotificationService } from '../../platform/notification';
import { type PermissionResolver, ProjectAudience, userSummaries } from '../identity';
import { PlaceDirectory, ProjectArchivedError, RecordNumbers } from '../project';
import { PlanLimitService, SubscriptionService } from '../subscription';
import { emergencyDrill } from './emergency.schema';
import {
  DrillLockedError,
  EmergencyPlanLockedError,
  ProjectNotAcceptingError,
  ResponseClosedError,
} from './emergency.errors';

export interface EmergencyDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  bucket: R2Bucket;
  resolver: PermissionResolver;
}

export interface EmergencyProject {
  id: string;
  code: string;
  status: string;
}

export interface EmergencyScope {
  tenant: TenantCompany;
  project: EmergencyProject;
  principal: Principal;
  granted: ReadonlySet<string>;
  access: EmergencyAccessDto;
}

export type EmergencyEvent = Extract<ActivityAction, `emergency_${string}`> & AuditAction;
export type EmergencyEntity =
  | 'emergency_contact'
  | 'emergency_plan'
  | 'emergency_drill'
  | 'emergency_response';

/** T-151: the only entries that reach the project timeline. */
const TIMELINE: ReadonlySet<string> = new Set([
  'emergency_plan.approved',
  'emergency_drill.held',
  'emergency_drill.closed',
  'emergency_response.started',
  'emergency_response.closed',
]);

const OPEN_STATUSES = ['mobilization', 'active', 'on_hold'];
export const IDS_PER_QUERY = 80;

export async function inChunks<T>(
  ids: readonly string[],
  read: (part: string[]) => Promise<T[]>,
): Promise<T[]> {
  const parts: Promise<T[]>[] = [];
  for (let start = 0; start < ids.length; start += IDS_PER_QUERY)
    parts.push(read(ids.slice(start, start + IDS_PER_QUERY)));
  return (await Promise.all(parts)).flat();
}

/** T-151: one rule for routes, the job, the action source and the recipients of a notice. */
export function emergencyAccess(granted: ReadonlySet<string>): EmergencyAccessDto {
  const view = granted.has('projects.view') && granted.has('projects.emergency.view');
  const may = (part: string) => view && granted.has(`projects.emergency.${part}`);
  return {
    view,
    responses: may('responses.view'),
    record: may('record'),
    manage: may('manage'),
    approve: may('approve'),
  };
}

/** T-151: planned and cancelled drills only for the people who run them; undefined = all. */
export function drillVisibility(access: EmergencyAccessDto): SQL | undefined {
  return access.record || access.manage
    ? undefined
    : sql`${emergencyDrill.status} in ('held', 'closed')`;
}

export function isOpenProject(status: string): boolean {
  return OPEN_STATUSES.includes(status);
}

/** Form times have whole minutes: 10:52 isn't before a start at 10:52:31. */
export function minuteOf(instant: number): number {
  return Math.floor(instant / 60_000) * 60_000;
}

export function placeIdOf(place: PlanPlace): string | null {
  return place.workZoneId ?? place.locationId ?? place.areaId;
}

/** Shared services and rules of one emergency request (the EquipmentContext pattern). */
export class EmergencyContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly audience: ProjectAudience;
  readonly places: PlaceDirectory;
  readonly numbers: RecordNumbers;
  readonly files: FileStorageService;

  constructor(readonly deps: EmergencyDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.notifications = new NotificationService(deps.db, deps.clock);
    this.audience = new ProjectAudience(deps.db, deps.clock);
    this.places = new PlaceDirectory(deps.db);
    this.numbers = new RecordNumbers(deps.db);
    this.files = new FileStorageService(deps.db, deps.bucket, deps.clock);
  }

  get db(): Database {
    return this.deps.db;
  }

  get resolver(): PermissionResolver {
    return this.deps.resolver;
  }

  now(): Date {
    return new Date(this.deps.clock());
  }

  today(tenant: Pick<TenantCompany, 'timeZone'>): string {
    return zonedIsoDate(this.deps.clock(), tenant.timeZone);
  }

  storageCheck(companyId: string): (sizeBytes: number) => Promise<void> {
    return async (sizeBytes) =>
      new PlanLimitService(new SubscriptionService(this.db, this.deps.clock)).assertCanAdd(
        companyId,
        'storage',
        await this.files.usedBytes(companyId),
        sizeBytes,
      );
  }

  // ---- Access ----------------------------------------------------------------------------

  async scope(
    tenant: TenantCompany,
    project: EmergencyProject,
    principal: Principal,
  ): Promise<EmergencyScope> {
    const granted = await this.resolver.projectPermissions(principal.userId, tenant.id, project.id);
    const access = emergencyAccess(granted);
    if (!access.view) throw new ForbiddenError();
    return { tenant, project, principal, granted, access };
  }

  assertOpenProject(project: EmergencyProject): void {
    if (project.status === 'archived') throw new ProjectArchivedError();
    if (!isOpenProject(project.status)) throw new ProjectNotAcceptingError(project.status);
  }

  /** The permission first, then the project's state. */
  assertMay(scope: EmergencyScope, allowed: boolean): void {
    if (!allowed) throw new ForbiddenError();
    this.assertOpenProject(scope.project);
  }

  async accessOf(userId: string, companyId: string, projectId: string): Promise<EmergencyAccessDto> {
    return emergencyAccess(await this.resolver.projectPermissions(userId, companyId, projectId));
  }

  holders(companyId: string, projectId: string, permission: string): Promise<string[]> {
    return this.audience.projectPermissionHolders(companyId, projectId, permission, this.resolver);
  }

  // ---- People and places -----------------------------------------------------------------

  async people(ids: readonly (string | null)[]): Promise<(id: string | null) => PersonRefDto | null> {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    const found = new Map(
      (
        await inChunks(wanted, async (part) => [...(await userSummaries(this.db, part)).values()])
      ).map((user) => [user.id, { id: user.id, name: user.fullName }]),
    );
    return (id) => (id ? (found.get(id) ?? null) : null);
  }

  async placeNames(
    scope: Pick<EmergencyScope, 'tenant' | 'project'>,
    places: readonly (PlanPlace | null)[],
  ): Promise<(place: PlanPlace | null) => string | null> {
    const ids = places.flatMap((p) => (p ? (placeIdOf(p) ?? []) : []));
    const found = await this.places.resolveMany(scope.tenant.id, scope.project.id, ids);
    return (place) => {
      const id = place ? placeIdOf(place) : null;
      return id ? (found.get(id)?.names.join(' › ') ?? null) : null;
    };
  }

  /** Places already on the record stay valid after they were made inactive. */
  async checkPlace(
    scope: EmergencyScope,
    place: PlanPlace | null | undefined,
    path: string,
    current: PlanPlace | null = null,
  ): Promise<PlanPlace> {
    const chosen = place ?? { areaId: null, locationId: null, workZoneId: null };
    const issues = await this.places.validateSelection(scope.tenant.id, scope.project.id, chosen, {
      allowInactiveIds: current
        ? [current.areaId, current.locationId, current.workZoneId].filter(
            (id): id is string => id !== null,
          )
        : [],
    });
    if (issues.length > 0)
      throw new ValidationError(issues.map((i) => ({ ...i, path: `${path}.${i.path}` })));
    return chosen;
  }

  // ---- Writing ---------------------------------------------------------------------------

  /** Commits and turns the failures of guards and triggers into what the reader must know. */
  async commit(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('plan is locked')) throw new EmergencyPlanLockedError();
      if (text.includes('drill is closed')) throw new DrillLockedError();
      if (text.includes('response is closed')) throw new ResponseClosedError();
      if (text.includes('emergency record is closed') || text.includes('malformed JSON'))
        throw new ConflictError('Someone else changed this record. Reload to see the latest version.');
      throw error;
    }
  }

  record(
    scope: Pick<EmergencyScope, 'tenant' | 'project' | 'principal'>,
    entity: { type: EmergencyEntity; id: string },
    event: EmergencyEvent,
    details: {
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      changes?: ActivityChanges | null;
      snapshot?: ActivitySnapshot;
    } = {},
  ): Statement[] {
    const { tenant, project, principal } = scope;
    return [
      this.audit.entry({
        action: event,
        actorUserId: principal.userId,
        companyId: tenant.id,
        projectId: project.id,
        entityType: entity.type,
        entityId: entity.id,
        oldValue: details.oldValue ?? null,
        newValue: details.newValue ?? null,
      }),
      this.activity.entry({
        action: event,
        companyId: tenant.id,
        projectId: TIMELINE.has(event) ? project.id : null,
        entityType: entity.type,
        entityId: entity.id,
        actorUserId: principal.userId,
        changes: details.changes ?? null,
        snapshot: {
          projectCode: project.code,
          originProjectId: project.id,
          ...(details.snapshot ?? {}),
        },
      }),
    ];
  }

  /** Only people who can still see the record are told (T-41). */
  async notify(
    scope: Pick<EmergencyScope, 'tenant' | 'project' | 'principal'>,
    entity: { type: EmergencyEntity; id: string },
    type: NotificationType,
    recipients: readonly string[],
    params: NotificationParams,
    may: (access: EmergencyAccessDto) => boolean = (access) => access.view,
  ): Promise<Statement[]> {
    const allowed: string[] = [];
    for (const id of new Set(recipients))
      if (may(await this.accessOf(id, scope.tenant.id, scope.project.id))) allowed.push(id);
    return this.notifications.entries({
      type,
      companyId: scope.tenant.id,
      projectId: scope.project.id,
      entityType: entity.type,
      entityId: entity.id,
      actorUserId: scope.principal.userId,
      params: { projectCode: scope.project.code, ...params },
      recipients: allowed,
    });
  }
}

export function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}
