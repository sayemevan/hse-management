import {
  type ActivityAction,
  type ActivityChanges,
  type ActivitySnapshot,
  type NotificationParams,
  type NotificationType,
  permitReference,
  zonedIsoDate,
} from "@hse/shared";

import type { TenantCompany } from "../../core/context/tenant";
import type { RequestMeta } from "../../core/http/request-meta";
import type { Database } from "../../database/client";
import type { Statement } from "../../database/unit-of-work";
import { ActivityService } from "../../platform/activity";
import { type AuditAction, AuditLogService } from "../../platform/audit-log";
import { CommentService } from "../../platform/comment";
import { FileStorageService } from "../../platform/file-storage";
import { NotificationService } from "../../platform/notification";
import { type PermissionResolver, ProjectAudience } from "../identity";
import { PlaceDirectory, RecordNumbers } from "../project";
import { PlanLimitService, SubscriptionService } from "../subscription";
import type { PermitRow, PermitTemplateRow } from "./permit.schema";

export interface PermitDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  /** Only needed for files and actions. */
  bucket?: R2Bucket;
  resolver: PermissionResolver;
}

/** The project of a permit, as loaded by the caller. */
export interface PermitProject {
  id: string;
  code: string;
  status: string;
}

/** What notifications and history need to name a permit. */
export interface PermitNaming {
  row: PermitRow;
  project: PermitProject;
  template: Pick<PermitTemplateRow, "nameEn" | "nameAr">;
}

/** Draft, Pending, Cancelled and Rejected permits stay off the project timeline (O-223). */
export function isPermitDraftLike(
  row: Pick<PermitRow, "status" | "cancelledAt" | "rejectedAt" | "approvedAt">,
) {
  return (
    row.approvedAt === null &&
    (row.status === "draft" ||
      row.status === "pending" ||
      row.cancelledAt !== null ||
      row.rejectedAt !== null)
  );
}

/** Shared services of one permit request (the RiskAssessmentContext pattern). */
export class PermitContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly comments: CommentService;
  readonly places: PlaceDirectory;
  readonly numbers: RecordNumbers;
  readonly audience: ProjectAudience;

  constructor(readonly deps: PermitDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.notifications = new NotificationService(deps.db, deps.clock);
    this.comments = new CommentService(deps.db, this.audit, deps.clock);
    this.places = new PlaceDirectory(deps.db);
    this.numbers = new RecordNumbers(deps.db);
    this.audience = new ProjectAudience(deps.db, deps.clock);
  }

  get db(): Database {
    return this.deps.db;
  }

  get resolver(): PermissionResolver {
    return this.deps.resolver;
  }

  get files(): FileStorageService {
    if (!this.deps.bucket)
      throw new Error("File storage is not available here");
    return new FileStorageService(
      this.deps.db,
      this.deps.bucket,
      this.deps.clock,
    );
  }

  now(): number {
    return this.deps.clock();
  }

  today(tenant: Pick<TenantCompany, "timeZone">): string {
    return zonedIsoDate(this.deps.clock(), tenant.timeZone);
  }

  storageCheck(companyId: string): (sizeBytes: number) => Promise<void> {
    return async (sizeBytes) =>
      new PlanLimitService(
        new SubscriptionService(this.deps.db, this.deps.clock),
      ).assertCanAdd(
        companyId,
        "storage",
        await this.files.usedBytes(companyId),
        sizeBytes,
      );
  }

  async projectPermissions(
    userId: string,
    companyId: string,
    projectId: string,
  ): Promise<Set<string>> {
    return this.resolver.projectPermissions(userId, companyId, projectId);
  }

  reference(row: Pick<PermitRow, "number">, project: PermitProject): string {
    return permitReference(project.code, row.number);
  }

  params(naming: PermitNaming): NotificationParams {
    return {
      projectCode: naming.project.code,
      permitReference: this.reference(naming.row, naming.project),
      permitTypeEn: naming.template.nameEn,
      permitTypeAr: naming.template.nameAr,
      endsAt: naming.row.endsAt?.getTime() ?? null,
    };
  }

  /** T-41, T-111: only recipients who can still see the permit. */
  async notify(
    type: NotificationType,
    naming: PermitNaming,
    actorUserId: string | null,
    recipients: Iterable<string>,
    canSee: (userId: string) => Promise<boolean>,
    extra: NotificationParams = {},
  ): Promise<Statement[]> {
    const allowed: string[] = [];
    for (const userId of new Set(recipients)) {
      if (userId === actorUserId) continue;
      if (await canSee(userId)) allowed.push(userId);
    }
    if (allowed.length === 0) return [];
    return this.notifications.entries({
      type,
      companyId: naming.row.companyId,
      projectId: naming.row.projectId,
      entityType: "permit",
      entityId: naming.row.id,
      actorUserId,
      params: { ...this.params(naming), ...extra },
      recipients: allowed,
    });
  }

  /** The audit entry and the timeline entry (O-223: not-yet-approved permits stay off the timeline). */
  record(
    actorUserId: string | null,
    naming: PermitNaming,
    details: {
      audit: AuditAction;
      activity?: ActivityAction;
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      changes?: ActivityChanges | null;
      snapshot?: ActivitySnapshot;
      draft?: boolean;
      at?: number;
    },
  ): Statement[] {
    const { row, project, template } = naming;
    const draft = details.draft ?? isPermitDraftLike(row);
    const statements: Statement[] = [
      this.audit.entry({
        action: details.audit,
        actorUserId,
        companyId: row.companyId,
        projectId: row.projectId,
        entityType: "permit",
        entityId: row.id,
        oldValue: details.oldValue ?? null,
        newValue: details.newValue ?? null,
      }),
    ];
    if (details.activity) {
      statements.push(
        this.activity.entry({
          action: details.activity,
          companyId: row.companyId,
          projectId: draft ? null : row.projectId,
          entityType: "permit",
          entityId: row.id,
          actorUserId,
          changes: details.changes ?? null,
          snapshot: {
            projectCode: project.code,
            permitReference: this.reference(row, project),
            permitTypeEn: template.nameEn,
            permitTypeAr: template.nameAr,
            ...(draft ? { draft: true } : {}),
            ...(details.snapshot ?? {}),
          },
          ...(details.at === undefined ? {} : { occurredAt: details.at }),
        }),
      );
    }
    return statements;
  }
}
