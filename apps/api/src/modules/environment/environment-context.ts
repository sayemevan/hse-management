import { zonedIsoDate } from '@hse/shared';

import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError } from '../../core/errors/app-error';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { ActivityService } from '../../platform/activity';
import { AuditLogService } from '../../platform/audit-log';
import { FileStorageService } from '../../platform/file-storage';
import type { PermissionResolver } from '../identity';
import { PlaceDirectory, ProjectArchivedError, type ProjectRow, RecordNumbers } from '../project';
import { PlanLimitService, SubscriptionService } from '../subscription';
import { ProjectNotAcceptingError, WasteRecordVoidedError } from './environment.errors';

export interface EnvironmentDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  bucket: R2Bucket;
  resolver: PermissionResolver;
}

const OPEN_STATUSES = ['mobilization', 'active', 'on_hold'];

export function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

/** Shared services of one request (the EquipmentContext pattern). */
export class EnvironmentContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly files: FileStorageService;
  readonly places: PlaceDirectory;
  readonly numbers: RecordNumbers;

  constructor(readonly deps: EnvironmentDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.files = new FileStorageService(deps.db, deps.bucket, deps.clock);
    this.places = new PlaceDirectory(deps.db);
    this.numbers = new RecordNumbers(deps.db);
  }

  get db(): Database {
    return this.deps.db;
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

  assertOpenProject(project: Pick<ProjectRow, 'status'>): void {
    if (project.status === 'archived') throw new ProjectArchivedError();
    if (!OPEN_STATUSES.includes(project.status)) throw new ProjectNotAcceptingError(project.status);
  }

  /** Commits and turns the failures of guards and triggers into what the reader must know. */
  async commit(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('waste record is voided')) throw new WasteRecordVoidedError();
      if (text.includes('malformed JSON'))
        throw new ConflictError(
          'Someone else changed this record. Reload to see the latest version.',
        );
      throw error;
    }
  }
}
