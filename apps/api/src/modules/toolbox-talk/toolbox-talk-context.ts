import {
  type ActivityAction,
  type ActivityChanges,
  type ActivitySnapshot,
  type LocalizedText,
  type NotificationParams,
  type NotificationType,
  toolboxTalkReference,
  zonedIsoDate,
} from '@hse/shared';

import type { TenantCompany } from '../../core/context/tenant';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import { ActivityService } from '../../platform/activity';
import { type AuditAction, AuditLogService } from '../../platform/audit-log';
import { FileStorageService } from '../../platform/file-storage';
import { NotificationService } from '../../platform/notification';
import { type PermissionResolver, ProjectAudience } from '../identity';
import { PlaceDirectory, RecordNumbers } from '../project';
import { PlanLimitService, SubscriptionService } from '../subscription';
import type { ToolboxTalkRow } from './toolbox-talk.schema';

export interface ToolboxTalkDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  /** Only needed for files, signatures and actions. */
  bucket?: R2Bucket;
  resolver: PermissionResolver;
}

export interface TalkProject {
  id: string;
  code: string;
  status: string;
}

/** Drafts and cancelled drafts stay off the project timeline (T-120). */
export function isTalkDraftLike(row: Pick<ToolboxTalkRow, 'status' | 'startedAt'>): boolean {
  return row.status === 'draft' && row.startedAt === null;
}

/** Shared services of one toolbox talk request (the PermitContext pattern). */
export class ToolboxTalkContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly places: PlaceDirectory;
  readonly numbers: RecordNumbers;
  readonly audience: ProjectAudience;

  constructor(readonly deps: ToolboxTalkDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.notifications = new NotificationService(deps.db, deps.clock);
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
    if (!this.deps.bucket) throw new Error('File storage is not available here');
    return new FileStorageService(this.deps.db, this.deps.bucket, this.deps.clock);
  }

  now(): number {
    return this.deps.clock();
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

  reference(row: Pick<ToolboxTalkRow, 'number'>, project: TalkProject): string {
    return toolboxTalkReference(project.code, row.number);
  }

  params(row: ToolboxTalkRow, project: TalkProject): NotificationParams {
    const title: LocalizedText = row.topicTitle;
    return {
      projectCode: project.code,
      toolboxTalkReference: this.reference(row, project),
      topicTitleEn: title.en ?? null,
      topicTitleAr: title.ar ?? null,
      talkDate: row.talkDate,
    };
  }

  /** T-41: only recipients who can still see the talk. */
  async notify(
    type: NotificationType,
    row: ToolboxTalkRow,
    project: TalkProject,
    actorUserId: string | null,
    recipients: Iterable<string>,
    canSee: (userId: string) => Promise<boolean>,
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
      entityType: 'toolbox_talk',
      entityId: row.id,
      actorUserId,
      params: this.params(row, project),
      recipients: allowed,
    });
  }

  /** The audit entry and the timeline entry (drafts stay off the project timeline). */
  record(
    actorUserId: string | null,
    row: ToolboxTalkRow,
    project: TalkProject,
    details: {
      audit: AuditAction;
      activity?: ActivityAction;
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      changes?: ActivityChanges | null;
      snapshot?: ActivitySnapshot;
    },
  ): Statement[] {
    const draft = isTalkDraftLike(row);
    const statements: Statement[] = [
      this.audit.entry({
        action: details.audit,
        actorUserId,
        companyId: row.companyId,
        projectId: row.projectId,
        entityType: 'toolbox_talk',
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
          entityType: 'toolbox_talk',
          entityId: row.id,
          actorUserId,
          changes: details.changes ?? null,
          snapshot: {
            projectCode: project.code,
            toolboxTalkReference: this.reference(row, project),
            topicTitleEn: row.topicTitle.en ?? null,
            topicTitleAr: row.topicTitle.ar ?? null,
            ...(draft ? { draft: true } : {}),
            ...(details.snapshot ?? {}),
          },
        }),
      );
    }
    return statements;
  }
}
