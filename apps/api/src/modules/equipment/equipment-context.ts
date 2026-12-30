import {
  type ActivityAction,
  type ActivityChanges,
  type ActivitySnapshot,
  type EquipmentAccessDto,
  type NotificationParams,
  type NotificationType,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/app-error';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { ActivityService } from '../../platform/activity';
import { AuditLogService } from '../../platform/audit-log';
import { FileStorageService } from '../../platform/file-storage';
import { NotificationService } from '../../platform/notification';
import { type PermissionResolver, ProjectAudience } from '../identity';
import { InspectionDirectory } from '../inspection';
import { PlaceDirectory, ProjectArchivedError, ProjectDirectory } from '../project';
import { PlanLimitService, SubscriptionService } from '../subscription';
import { equipmentAccess } from './equipment-access';
import {
  EquipmentCertificateClosedError,
  EquipmentHoldClosedError,
  EquipmentNotOnProjectError,
  EquipmentRecordVoidedError,
  EquipmentRetiredError,
} from './equipment.errors';
import {
  equipment,
  equipmentAssignment,
  type EquipmentAssignmentRow,
  equipmentHold,
  type EquipmentRow,
} from './equipment.schema';

export interface EquipmentDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  /** Only needed for files and actions. */
  bucket?: R2Bucket;
  resolver: PermissionResolver;
}

export interface EquipmentProject {
  id: string;
  code: string;
  status: string;
}

type Tenant = Pick<TenantCompany, 'id' | 'timeZone'>;

/** One item as one person sees it now, from one project or (null) from the company register. */
export interface EquipmentScope {
  tenant: TenantCompany;
  principal: Principal;
  project: EquipmentProject | null;
  item: EquipmentRow;
  /** Assignments in force today, on every project. */
  current: EquipmentAssignmentRow[];
  access: EquipmentAccessDto;
  /** Project permissions on `project`; empty from the company register. */
  granted: ReadonlySet<string>;
}

/** Everything but `equipment.inspected`, which has no audit entry of its own (PLT-39 has). */
export type EquipmentEvent = Exclude<
  Extract<ActivityAction, `equipment.${string}`>,
  'equipment.inspected'
>;

/** These also appear on the project timeline (PLT-40). */
const TIMELINE: ReadonlySet<string> = new Set([
  'equipment.registered',
  'equipment.assigned',
  'equipment.assignment_ended',
  'equipment.hold_opened',
  'equipment.hold_corrected',
  'equipment.hold_released',
  'equipment.retired',
]);

const GUARD = 'malformed JSON';

export function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

export function equipmentLabel(item: Pick<EquipmentRow, 'code' | 'name'>): string {
  return `${item.code} · ${item.name}`;
}

/** Shared services and rules of one equipment request (the InspectionContext pattern). */
export class EquipmentContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly audience: ProjectAudience;
  readonly inspections: InspectionDirectory;
  readonly projects: ProjectDirectory;
  readonly places: PlaceDirectory;

  constructor(readonly deps: EquipmentDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.notifications = new NotificationService(deps.db, deps.clock);
    this.audience = new ProjectAudience(deps.db, deps.clock);
    this.inspections = new InspectionDirectory(deps.db, deps.resolver);
    this.projects = new ProjectDirectory(deps.db);
    this.places = new PlaceDirectory(deps.db);
  }

  get db(): Database {
    return this.deps.db;
  }

  get resolver(): PermissionResolver {
    return this.deps.resolver;
  }

  get files(): FileStorageService {
    if (!this.deps.bucket) throw new Error('File storage is not available here');
    return new FileStorageService(this.deps.db, this.deps.bucket, this.deps.clock);
  }

  now(): Date {
    return new Date(this.deps.clock());
  }

  today(tenant: Pick<TenantCompany, 'timeZone'>): string {
    return zonedIsoDate(this.deps.clock(), tenant.timeZone);
  }

  storageCheck(companyId: string): (sizeBytes: number) => Promise<void> {
    return async (sizeBytes) =>
      new PlanLimitService(new SubscriptionService(this.deps.db, this.deps.clock)).assertCanAdd(
        companyId,
        'storage',
        await this.files.usedBytes(companyId),
        sizeBytes,
      );
  }

  // ---- Loading and access (T-139) --------------------------------------------------------

  async item(companyId: string, id: string): Promise<EquipmentRow | undefined> {
    return this.db
      .select()
      .from(equipment)
      .where(and(eq(equipment.companyId, companyId), eq(equipment.id, id)))
      .get();
  }

  currentAssignments(equipmentId: string, today: string): Promise<EquipmentAssignmentRow[]> {
    return this.db
      .select()
      .from(equipmentAssignment)
      .where(
        and(
          eq(equipmentAssignment.equipmentId, equipmentId),
          lte(equipmentAssignment.fromOn, today),
          or(isNull(equipmentAssignment.toOn), gte(equipmentAssignment.toOn, today)),
        ),
      )
      .all();
  }

  async access(
    userId: string,
    companyId: string,
    current: readonly Pick<EquipmentAssignmentRow, 'projectId'>[],
  ): Promise<EquipmentAccessDto> {
    const [company, ...projects] = await Promise.all([
      this.resolver.companyPermissions(userId, companyId),
      ...[...new Set(current.map((a) => a.projectId))].map((id) =>
        this.resolver.projectPermissions(userId, companyId, id),
      ),
    ]);
    return equipmentAccess(company, projects);
  }

  /**
   * The item from a project (it must be assigned there today) or from the company register
   * (`equipment.manage`). Anything the reader can't see is a 404.
   */
  async load(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
  ): Promise<EquipmentScope> {
    const item = await this.item(tenant.id, id);
    if (!item) throw new NotFoundError();
    const current = await this.currentAssignments(id, this.today(tenant));
    const access = await this.access(principal.userId, tenant.id, current);
    if (
      project
        ? !access.view || !current.some((a) => a.projectId === project.id)
        : !access.companyManage
    )
      throw new NotFoundError();
    const granted = project
      ? await this.resolver.projectPermissions(principal.userId, tenant.id, project.id)
      : new Set<string>();
    return { tenant, principal, project, item, current, access, granted };
  }

  /** The item for a change: the permission, the project's state and the item's own. */
  async loadFor(
    need: 'manage' | 'report' | 'release',
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
    options: { retired?: boolean } = {},
  ): Promise<EquipmentScope> {
    if (project?.status === 'archived') throw new ProjectArchivedError();
    const scope = await this.load(tenant, project, principal, id).catch(async (error: unknown) => {
      // PLT-40: a write to an item that has left the project says so to whoever could see it here.
      if (
        project &&
        error instanceof NotFoundError &&
        (await this.wasOnProject(tenant, project, principal, id))
      )
        throw new EquipmentNotOnProjectError();
      throw error;
    });
    if (!scope.access[need]) throw new ForbiddenError();
    if (scope.item.retiredAt && !options.retired) throw new EquipmentRetiredError();
    return scope;
  }

  private async wasOnProject(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    id: string,
  ): Promise<boolean> {
    const granted = await this.resolver.projectPermissions(principal.userId, tenant.id, project.id);
    if (!granted.has('projects.equipment.view')) return false;
    const row = await this.db
      .select({ id: equipmentAssignment.id })
      .from(equipmentAssignment)
      .where(
        and(
          eq(equipmentAssignment.companyId, tenant.id),
          eq(equipmentAssignment.equipmentId, id),
          eq(equipmentAssignment.projectId, project.id),
        ),
      )
      .limit(1)
      .get();
    return row !== undefined;
  }

  // ---- Writing ---------------------------------------------------------------------------

  /** Commits and turns the failures of guards and triggers into what the reader must know. */
  async commit(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('closed holds are read-only')) throw new EquipmentHoldClosedError();
      if (text.includes('certificate facts') || text.includes('equipment_certificate.replaces_id'))
        throw new EquipmentCertificateClosedError();
      if (text.includes('maintenance records can only be voided'))
        throw new EquipmentRecordVoidedError();
      if (text.includes(GUARD))
        throw new ConflictError(
          'Someone else changed this equipment. Reload to see the latest version.',
        );
      throw error;
    }
  }

  /** A guard that fails the batch when someone was faster, then the item's next version. */
  bump(
    scope: Pick<EquipmentScope, 'item' | 'principal'>,
    values: Partial<EquipmentRow>,
  ): Statement[] {
    const { item, principal } = scope;
    return [
      this.guard(item),
      this.db
        .update(equipment)
        .set({
          ...values,
          version: item.version + 1,
          updatedAt: this.now(),
          updatedBy: principal.userId,
        })
        .where(eq(equipment.id, item.id)),
    ];
  }

  private guard(item: EquipmentRow): Statement {
    return this.db
      .select({
        ok: sql<number>`case when ${equipment.version} = ${item.version} then 1 else json('equipment changed') end`,
      })
      .from(equipment)
      .where(eq(equipment.id, item.id));
  }

  /**
   * The audit entry and the history entry of one change. Only the PLT-40 list reaches a project
   * timeline; the rest keeps where it was made in `originProjectId`, which readers never get.
   */
  record(
    at: {
      companyId: string;
      item: Pick<EquipmentRow, 'id' | 'code' | 'name'>;
      project: EquipmentProject | null;
      actorUserId: string;
    },
    event: EquipmentEvent,
    details: {
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      changes?: ActivityChanges | null;
      snapshot?: ActivitySnapshot;
    } = {},
  ): Statement[] {
    return [
      this.audit.entry({
        action: event,
        actorUserId: at.actorUserId,
        companyId: at.companyId,
        projectId: at.project?.id ?? null,
        entityType: 'equipment',
        entityId: at.item.id,
        oldValue: details.oldValue ?? null,
        newValue: { code: at.item.code, ...(details.newValue ?? {}) },
      }),
      this.historyEntry(at, event, details),
    ];
  }

  historyEntry(
    at: {
      companyId: string;
      item: Pick<EquipmentRow, 'id' | 'code' | 'name'>;
      project: EquipmentProject | null;
      actorUserId: string;
    },
    action: ActivityAction,
    details: {
      changes?: ActivityChanges | null;
      snapshot?: ActivitySnapshot;
    } = {},
  ): Statement {
    return this.activity.entry({
      action,
      companyId: at.companyId,
      projectId: TIMELINE.has(action) ? (at.project?.id ?? null) : null,
      entityType: 'equipment',
      entityId: at.item.id,
      actorUserId: at.actorUserId,
      changes: details.changes ?? null,
      snapshot: {
        ...(at.project ? { projectCode: at.project.code } : {}),
        originProjectId: at.project?.id ?? null,
        equipmentCode: at.item.code,
        equipmentName: at.item.name,
        ...(details.snapshot ?? {}),
      },
    });
  }

  of(scope: EquipmentScope): {
    companyId: string;
    item: EquipmentRow;
    project: EquipmentProject | null;
    actorUserId: string;
  } {
    return {
      companyId: scope.tenant.id,
      item: scope.item,
      project: scope.project,
      actorUserId: scope.principal.userId,
    };
  }

  // ---- Notifications (O-279) -------------------------------------------------------------

  /**
   * `.manage` and `.release` holders of every project where the item is today, each person once,
   * plus `also` (the person who reported it) when they can still see it.
   */
  async notifyHolders(
    tenant: Tenant,
    item: EquipmentRow,
    type: NotificationType,
    actorUserId: string,
    params: NotificationParams = {},
    also: readonly string[] = [],
  ): Promise<Statement[]> {
    const statements: Statement[] = [];
    const seen = new Set<string>();
    const current = await this.currentAssignments(item.id, this.today(tenant));
    const projects = await this.projects.getMany(tenant.id, [
      ...new Set(current.map((a) => a.projectId)),
    ]);
    for (const project of projects.values()) {
      if (project.status === 'archived') continue;
      const recipients = new Set<string>();
      for (const permission of ['projects.equipment.manage', 'projects.equipment.release']) {
        for (const id of await this.audience.projectPermissionHolders(
          tenant.id,
          project.id,
          permission,
          this.resolver,
        ))
          recipients.add(id);
      }
      for (const id of also) recipients.add(id);
      for (const id of [...recipients]) {
        const granted = await this.resolver.projectPermissions(id, tenant.id, project.id);
        if (
          seen.has(id) ||
          !granted.has('projects.view') ||
          !granted.has('projects.equipment.view')
        )
          recipients.delete(id);
      }
      for (const id of recipients) seen.add(id);
      statements.push(
        ...this.notifications.entries({
          type,
          companyId: tenant.id,
          projectId: project.id,
          entityType: 'equipment',
          entityId: item.id,
          actorUserId,
          params: {
            projectCode: project.code,
            equipmentCode: item.code,
            equipmentName: item.name,
            ...params,
          },
          recipients,
        }),
      );
    }
    return statements;
  }

  async openHoldCount(equipmentId: string): Promise<number> {
    const row = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(equipmentHold)
      .where(and(eq(equipmentHold.equipmentId, equipmentId), isNull(equipmentHold.closedAt)))
      .get();
    return row?.n ?? 0;
  }
}
