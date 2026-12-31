import {
  type PaginationMeta,
  type RoleHistoryPageDto,
  type RoleHolderDto,
  type RoleHoldersQuery,
  zonedIsoDate,
} from '@hse/shared';

import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import type { Database } from '../../database/client';
import { AuditLogService } from '../../platform/audit-log';
import { isCompanyRole } from './role-permission.service';
import { RoleRepository } from './role.repository';
import { UserRepository } from './user.repository';

const DAY_MS = 24 * 3_600_000;
const ENDING_SOON_DAYS = 30;
const HISTORY_PAGE = 25;

/** A holder before the project's code and name are added (T-35: identity never reads projects). */
export type RoleHolderView = Omit<RoleHolderDto, 'project'> & { projectId: string | null };

/** US-083, US-084: who holds a role, and who changed its permissions. Reading only. */
export class RoleInsightService {
  private readonly roles: RoleRepository;

  constructor(
    private readonly db: Database,
    private readonly clock: () => number = Date.now,
  ) {
    this.roles = new RoleRepository(db);
  }

  async holders(
    company: TenantCompany,
    roleCode: string,
    query: RoleHoldersQuery,
  ): Promise<{ items: RoleHolderView[]; meta: PaginationMeta }> {
    if (!isCompanyRole(roleCode)) throw new NotFoundError();
    const now = this.clock();
    const { rows, total } = await this.roles.listHolders(company.id, roleCode, {
      projectId: query.project,
      endingFirstUntil: query.ending ? now + ENDING_SOON_DAYS * DAY_MS : undefined,
      now,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    return {
      items: rows.map((row) => {
        const from = row.validFrom?.getTime() ?? null;
        const until = row.validUntil?.getTime() ?? null;
        return {
          assignmentId: row.id,
          userId: row.userId,
          fullName: row.fullName,
          status: row.status,
          scope: row.scopeLevel === 'project' ? 'project' : 'company',
          projectId: row.projectId,
          validFrom: from === null ? null : zonedIsoDate(from, company.timeZone),
          // Stored as the start of the next day; shown as the last day of access.
          validUntil: until === null ? null : zonedIsoDate(until - 1, company.timeZone),
          scheduled: from !== null && from > now,
        };
      }),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  /** US-084: from the audit log, so changes made before this page existed appear too. */
  async history(
    company: TenantCompany,
    roleCode: string,
    before: string | undefined,
  ): Promise<RoleHistoryPageDto> {
    if (!isCompanyRole(roleCode)) throw new NotFoundError();
    const page = await new AuditLogService(this.db, {}, this.clock).entityHistory(
      company.id,
      { type: 'role', id: roleCode },
      ['role.permissions.changed', 'role.permissions.reset'],
      { before, limit: HISTORY_PAGE },
    );
    const names = await new UserRepository(this.db).namesByIds(
      page.items.flatMap((entry) => entry.actorUserId ?? []),
    );
    return {
      items: page.items.map((entry) => ({
        id: entry.id,
        at: entry.at,
        actorName: entry.actorUserId ? (names.get(entry.actorUserId) ?? null) : null,
        added: codes(entry.newValue.added),
        removed: codes(entry.oldValue.removed),
        reset: entry.action === 'role.permissions.reset',
      })),
      nextBefore: page.nextBefore,
    };
  }
}

function codes(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((code) => typeof code === 'string') : [];
}
