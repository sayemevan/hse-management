import {
  addIsoDays,
  AUDIT_GROUP_RIGHTS,
  AUDIT_GROUPS,
  AUDIT_LIMITS,
  auditActionsOf,
  type AuditEntryDetailDto,
  type AuditEntryDto,
  type AuditGroup,
  auditGroupOf,
  type AuditLogPageDto,
  type AuditLogQuery,
  auditValueRule,
  PLATFORM_AUDIT_GROUPS,
  type PlatformAuditLogQuery,
  platformAuditValueRule,
  readerMustSeeRecord,
  type SearchType,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError, ValidationError } from '../../core/errors/app-error';
import { describeDevice, type RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import {
  type AuditAction,
  AuditLogReader,
  AuditLogService,
  type AuditRow,
  type AuditScope,
} from '../../platform/audit-log';
import { describeRecords, type SearchViewer } from '../../platform/search';
import { CompanyRepository } from '../company';
import { accessOverview, type PermissionResolver, userSummaries } from '../identity';
import { ProjectDirectory } from '../project';
import { personIdsIn, shownValues } from './audit-values';

const HOUR_MS = 3_600_000;

/** Records that global search knows: their visibility rule, reference and address (T-158). */
const SEARCH_TYPE_OF: Record<string, SearchType> = {
  action: 'action',
  inspection: 'inspection',
  safety_event: 'safety_event',
  risk_assessment: 'risk_assessment',
  permit: 'permit',
  toolbox_talk: 'toolbox_talk',
  document: 'document',
  equipment: 'equipment',
  waste_record: 'waste',
  emergency_drill: 'drill',
  workforce_member: 'workforce',
};

export interface AuditPageDeps {
  db: Database;
  meta: RequestMeta;
  resolver: PermissionResolver;
  principal: Principal;
  clock: () => number;
}

type RecordView = { label: string | null; route: string | null };
type Listed = Pick<AuditEntryDto, 'actor' | 'record' | 'project' | 'company'>;

/** PLT-47: the company's and the platform's audit log pages. Reading only. */
export class AuditPageService {
  private readonly reader: AuditLogReader;

  constructor(private readonly deps: AuditPageDeps) {
    this.reader = new AuditLogReader(deps.db);
  }

  // ---- A company -------------------------------------------------------------------------

  async companyPage(tenant: TenantCompany, query: AuditLogQuery): Promise<AuditLogPageDto> {
    const viewer = await this.viewer(tenant);
    const period = this.period(query, tenant.timeZone);
    await this.recordView(tenant.id, query, period);
    const { items, nextBefore } = await this.reader.page(this.companyScope(tenant, viewer), {
      ...this.filterOf(query, period, tenant.timeZone),
      projectId: query.project,
    });
    const listed = await this.describeCompanyRows(tenant, viewer, items);
    return {
      items: items.map((row) => toEntry(row, listed(row))),
      nextBefore,
      from: period.from,
      to: period.to,
    };
  }

  async companyEntry(tenant: TenantCompany, id: string): Promise<AuditEntryDetailDto> {
    const viewer = await this.viewer(tenant);
    const row = await this.reader.find(this.companyScope(tenant, viewer), id);
    if (!row) throw new NotFoundError();
    const listed = (await this.describeCompanyRows(tenant, viewer, [row]))(row);
    // O-370: a restricted document hides its values with its title.
    const rule =
      readerMustSeeRecord(row.action) && !listed.record?.label
        ? 'hidden'
        : auditValueRule(row.action);
    const people = await userSummaries(this.deps.db, personIdsIn(row.oldValue, row.newValue));
    const shown = shownValues(rule, row.oldValue, row.newValue, (userId) => {
      const person = people.get(userId);
      return person?.companyId === tenant.id ? person.fullName : null;
    });
    const device = describeDevice(row.userAgent);
    return {
      ...toEntry(row, listed),
      ...shown,
      device: viewer.company.has('users.view')
        ? { ipAddress: row.ipAddress, label: device.deviceLabel, browser: device.browser }
        : null,
    };
  }

  // ---- The platform ----------------------------------------------------------------------

  async platformPage(query: PlatformAuditLogQuery, timeZone: string): Promise<AuditLogPageDto> {
    const period = this.period(query, timeZone);
    await this.recordView(null, query, period);
    const { items, nextBefore } = await this.reader.page(platformScope(), {
      ...this.filterOf(query, period, timeZone),
      companyId: query.company,
    });
    const listed = await this.describePlatformRows(items);
    return {
      items: items.map((row) => toEntry(row, listed(row))),
      nextBefore,
      from: period.from,
      to: period.to,
    };
  }

  async platformEntry(id: string): Promise<AuditEntryDetailDto> {
    const row = await this.reader.find(platformScope(), id);
    if (!row) throw new NotFoundError();
    const listed = (await this.describePlatformRows([row]))(row);
    // O-369: no person of a company is named here, so their ids stay "changed".
    const shown = shownValues(
      platformAuditValueRule(row.action),
      row.oldValue,
      row.newValue,
      () => null,
    );
    return { ...toEntry(row, listed), ...shown, device: null };
  }

  // ---- Shared ----------------------------------------------------------------------------

  private async viewer(tenant: TenantCompany): Promise<SearchViewer> {
    const overview = await accessOverview(
      this.deps.resolver,
      this.deps.principal.userId,
      tenant.id,
    );
    return { ...overview, today: zonedIsoDate(this.deps.clock(), tenant.timeZone) };
  }

  /** O-368: groups the reader has no right to are left out by the statement. */
  private companyScope(tenant: TenantCompany, viewer: SearchViewer): AuditScope {
    const refused = AUDIT_GROUPS.filter((group) => {
      const right = AUDIT_GROUP_RIGHTS[group];
      return right !== undefined && !viewer.company.has(right);
    });
    return { companyId: tenant.id, withoutActions: refused.flatMap(auditActionsOf) };
  }

  /** The last 7 days unless asked otherwise; at most 92 (T-182). */
  private period(query: { from?: string | undefined; to?: string | undefined }, zone: string) {
    const to = query.to ?? zonedIsoDate(this.deps.clock(), zone);
    const from = query.from ?? addIsoDays(to, 1 - AUDIT_LIMITS.defaultDays);
    if (from > to || addIsoDays(from, AUDIT_LIMITS.periodDays) <= to) {
      throw new ValidationError([{ path: 'from', message: 'periodTooLong' }]);
    }
    return { from, to };
  }

  private filterOf(
    query: Omit<AuditLogQuery, 'project'>,
    period: { from: string; to: string },
    zone: string,
  ) {
    const split = query.entity?.indexOf(':') ?? -1;
    return {
      from: zonedDayStart(period.from, zone),
      until: zonedDayStart(addIsoDays(period.to, 1), zone),
      actorUserId: query.person,
      actions: actionsOf(query.group, query.action),
      outcome: query.outcome,
      entity:
        query.entity && split > 0
          ? { type: query.entity.slice(0, split), id: query.entity.slice(split + 1) }
          : undefined,
      before: query.before,
      limit: AUDIT_LIMITS.pageSize,
    };
  }

  /** FR-10: one entry per person and hour. Reading must never fail because of it. */
  private async recordView(
    companyId: string | null,
    query: Omit<AuditLogQuery, 'project'>,
    period: { from: string; to: string },
  ): Promise<void> {
    if (query.before !== undefined) return;
    const action: AuditAction = 'audit.viewed';
    const { principal, db, meta, clock } = this.deps;
    const since = clock() - HOUR_MS;
    if (await this.reader.hasEntrySince(companyId, principal.userId, action, since)) return;
    await new AuditLogService(db, meta, clock).record({
      action,
      actorUserId: principal.userId,
      companyId,
      newValue: {
        ...period,
        group: query.group ?? null,
        action: query.action ?? null,
        outcome: query.outcome ?? null,
        person: query.person ?? null,
        entity: query.entity ?? null,
      },
    });
  }

  private async describeCompanyRows(
    tenant: TenantCompany,
    viewer: SearchViewer,
    rows: readonly AuditRow[],
  ): Promise<(row: AuditRow) => Listed> {
    const { db } = this.deps;
    const idsOf = (type: string) => [
      ...new Set(
        rows.flatMap((row) => (row.entityType === type && row.entityId ? [row.entityId] : [])),
      ),
    ];
    const types = new Set(rows.flatMap((row) => row.entityType ?? []));
    const [people, records] = await Promise.all([
      userSummaries(db, [...rows.flatMap((row) => row.actorUserId ?? []), ...idsOf('user')]),
      describeRecords(
        db,
        viewer,
        [...types].flatMap((type) => {
          const known = SEARCH_TYPE_OF[type];
          return known ? [{ type: known, ids: idsOf(type) }] : [];
        }),
      ),
    ]);
    const projects = await new ProjectDirectory(db).getMany(tenant.id, [
      ...new Set([
        ...rows.flatMap((row) => row.projectId ?? []),
        ...idsOf('project'),
        ...[...records.values()].flatMap((record) => record.projectId ?? []),
      ]),
    ]);
    const mayOpenProject = (id: string) =>
      viewer.groups.some(
        (group) =>
          (group.projectIds === null || group.projectIds.includes(id)) &&
          group.granted.has('projects.view'),
      );

    const recordOf = (type: string, id: string): RecordView => {
      const known = SEARCH_TYPE_OF[type];
      if (known) {
        const found = records.get(`${known}:${id}`);
        if (!found) return { label: null, route: null };
        const code = found.projectId ? projects.get(found.projectId)?.code : undefined;
        return {
          label: found.reference(code ?? null),
          route: found.path.startsWith('/')
            ? found.path
            : `/projects/${found.projectId ?? ''}/${found.path}`,
        };
      }
      if (type === 'user') {
        const person = people.get(id);
        const mine = person?.companyId === tenant.id;
        return {
          label: mine ? person.fullName : null,
          route: mine && viewer.company.has('users.view') ? `/settings/users/${id}` : null,
        };
      }
      if (type === 'role') {
        return {
          label: null,
          route: viewer.company.has('roles.view') ? `/settings/roles/${id}` : null,
        };
      }
      if (type === 'project') {
        const project = projects.get(id);
        return {
          label: project?.code ?? null,
          route: project && mayOpenProject(id) ? `/projects/${id}` : null,
        };
      }
      return { label: null, route: null };
    };

    return (row) => {
      const actor = row.actorUserId ? people.get(row.actorUserId) : undefined;
      const project = row.projectId ? projects.get(row.projectId) : undefined;
      return {
        actor: row.actorUserId
          ? {
              id: row.actorUserId,
              // Somebody of the platform: no name in the company's log.
              name: actor?.companyId === tenant.id ? actor.fullName : null,
              former: actor?.companyId === tenant.id && actor.former,
            }
          : null,
        record:
          row.entityType && row.entityId
            ? {
                type: row.entityType,
                id: row.entityId,
                ...recordOf(row.entityType, row.entityId),
              }
            : null,
        project: project ? { id: project.id, code: project.code } : null,
        company: null,
      };
    };
  }

  private async describePlatformRows(
    rows: readonly AuditRow[],
  ): Promise<(row: AuditRow) => Listed> {
    const { db } = this.deps;
    const [people, companies] = await Promise.all([
      userSummaries(
        db,
        rows.flatMap((row) => row.actorUserId ?? []),
      ),
      new CompanyRepository(db).findManyByIds([
        ...new Set(rows.flatMap((row) => row.companyId ?? [])),
      ]),
    ]);
    const companyNames = new Map(companies.map((company) => [company.id, company.name]));
    return (row) => {
      const actor = row.actorUserId ? people.get(row.actorUserId) : undefined;
      return {
        actor: row.actorUserId
          ? {
              id: row.actorUserId,
              // O-369: people of a company aren't named to the platform.
              name: actor?.companyId === null ? actor.fullName : null,
              former: actor?.companyId === null && actor.former,
            }
          : null,
        record:
          row.entityType && row.entityId
            ? {
                type: row.entityType,
                id: row.entityId,
                label: null,
                route: row.entityType === 'payment' ? `/platform/payments/${row.entityId}` : null,
              }
            : null,
        project: null,
        company: row.companyId
          ? { id: row.companyId, name: companyNames.get(row.companyId) ?? '' }
          : null,
      };
    };
  }
}

/** FR-9: the groups are part of the statement, not a filter afterwards. */
function platformScope(): AuditScope {
  return {
    companyId: null,
    onlyActionsOfCompanies: PLATFORM_AUDIT_GROUPS.flatMap(auditActionsOf),
  };
}

function actionsOf(
  group: AuditGroup | undefined,
  action: string | undefined,
): readonly string[] | undefined {
  if (!group) return action ? [action] : undefined;
  const all = auditActionsOf(group);
  return action ? all.filter((code) => code === action) : all;
}

function toEntry(row: AuditRow, listed: Listed): AuditEntryDto {
  return {
    id: row.id,
    at: row.occurredAt.getTime(),
    action: row.action,
    group: auditGroupOf(row.action),
    outcome: row.outcome,
    ...listed,
  };
}
