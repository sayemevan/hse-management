import {
  type ActivityAction,
  type ActivityChanges,
  type ActivitySnapshot,
  isRiskAssessmentOpen,
  type NotificationParams,
  type NotificationType,
  riskAssessmentReference,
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
import type { RiskAssessmentRow } from "./risk-assessment.schema";

export interface RiskAssessmentDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  /** Only needed for files and actions. */
  bucket?: R2Bucket;
  resolver: PermissionResolver;
}

/** The project of an assessment, as loaded by the caller. */
export interface RiskAssessmentProject {
  id: string;
  code: string;
  status: string;
}

/** Shared services of one risk assessment request (the SafetyEventContext pattern). */
export class RiskAssessmentContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly comments: CommentService;
  readonly places: PlaceDirectory;
  readonly numbers: RecordNumbers;
  readonly audience: ProjectAudience;

  constructor(readonly deps: RiskAssessmentDeps) {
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

  reference(row: RiskAssessmentRow, project: RiskAssessmentProject): string {
    return riskAssessmentReference(project.code, row.number, row.revision);
  }

  params(
    row: RiskAssessmentRow,
    project: RiskAssessmentProject,
  ): NotificationParams {
    return {
      projectCode: project.code,
      assessmentReference: this.reference(row, project),
      assessmentTitle: row.title.slice(0, 80),
      reviewDueOn: row.reviewDueOn,
    };
  }

  /** T-41, T-101: only recipients who can still see the revision. */
  async notify(
    type: NotificationType,
    row: RiskAssessmentRow,
    project: RiskAssessmentProject,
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
      companyId: row.companyId,
      projectId: row.projectId,
      entityType: "risk_assessment",
      entityId: row.id,
      actorUserId,
      params: { ...this.params(row, project), ...extra },
      recipients: allowed,
    });
  }

  /**
   * The audit entry and the timeline entry. Entries of Draft and Submitted revisions stay off
   * the project timeline (`projectId` null) and are marked `draft` for the History (O-205).
   */
  record(
    actorUserId: string | null,
    row: RiskAssessmentRow,
    project: RiskAssessmentProject,
    details: {
      audit: AuditAction;
      activity?: ActivityAction;
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      changes?: ActivityChanges | null;
      snapshot?: ActivitySnapshot;
      /** Defaults to "the revision is open or cancelled". */
      draft?: boolean;
      at?: number;
    },
  ): Statement[] {
    const draft =
      details.draft ??
      (isRiskAssessmentOpen(row.status) || row.cancelledAt !== null);
    const statements: Statement[] = [
      this.audit.entry({
        action: details.audit,
        actorUserId,
        companyId: row.companyId,
        projectId: row.projectId,
        entityType: "risk_assessment",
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
          entityType: "risk_assessment",
          entityId: row.id,
          actorUserId,
          changes: details.changes ?? null,
          snapshot: {
            projectCode: project.code,
            assessmentReference: this.reference(row, project),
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
