import { type ListRows } from '../../platform/reporting';
import { searchCondition } from '../../platform/search';
import {
  ACTIVITY_ACTIONS,
  acceptsRecords,
  type ActivityEntryDto,
  addIsoDays,
  daysBetween,
  EQUIPMENT_FILE_RULES,
  EQUIPMENT_HISTORY_ACTIONS,
  EQUIPMENT_LIMITS,
  EQUIPMENT_SUBJECT,
  equipmentAvailability,
  type EmergencyEquipmentItemDto,
  type EquipmentCategoryDto,
  type EquipmentCountsDto,
  type EquipmentDto,
  equipmentDueState,
  type EquipmentFileDto,
  type EquipmentFileOwner,
  type EquipmentHistoryGroup,
  type EquipmentHoldDto,
  type EquipmentInspectionDto,
  type EquipmentOptionsDto,
  type EquipmentPackItemDto,
  type EquipmentPageDto,
  type EquipmentRegisterQuery,
  type EquipmentScheduleDto,
  type EquipmentSummaryDto,
  equipmentWarnings,
  EXPIRY_WARNING_DAYS,
  expiryState,
  generateId,
  inspectionReference,
  normalizeSearchText,
  type PersonRefDto,
  type ProjectStatus,
  registerEquipmentRequestSchema,
  retireEquipmentRequestSchema,
  type TimelinePageDto,
  updateEquipmentRequestSchema,
} from '@hse/shared';
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/app-error';
import type { Statement } from '../../database/unit-of-work';
import { changedFields, parseActivityCursor } from '../../platform/activity';
import {
  detectFileType,
  file,
  FileTypeNotAllowedError,
  type OpenedFile,
} from '../../platform/file-storage';
import { ActionDirectory } from '../action';
import { userSummaries } from '../identity';
import { ProjectArchivedError } from '../project';
import { EquipmentCatalogueService } from './catalogue.service';
import {
  EquipmentContext,
  type EquipmentDeps,
  type EquipmentProject,
  type EquipmentScope,
  errorText,
} from './equipment-context';
import {
  EquipmentAlreadyAssignedError,
  EquipmentCategoryInactiveError,
  EquipmentCodeTakenError,
  EquipmentInUseError,
  EquipmentLimitError,
  EquipmentProjectClosedError,
  EquipmentRetiredError,
} from './equipment.errors';
import {
  equipment,
  equipmentAssignment,
  type EquipmentAssignmentRow,
  equipmentCategory,
  type EquipmentCategoryRow,
  equipmentCertificate,
  equipmentFile,
  equipmentHold,
  equipmentMaintenance,
  type EquipmentRow,
  equipmentSchedule,
} from './equipment.schema';
import { EquipmentRecordsService } from './records.service';

type RegisterInput = z.output<typeof registerEquipmentRequestSchema>;
type UpdateInput = z.output<typeof updateEquipmentRequestSchema>;
type RetireInput = z.output<typeof retireEquipmentRequestSchema>;
type PlaceInput = RegisterInput['place'];

const L = EQUIPMENT_LIMITS;
/** D1 binds at most 100 parameters per statement. */
const IDS_PER_QUERY = 90;

export type EmergencyItem = EmergencyEquipmentItemDto & {
  areaId: string | null;
  areaName: string | null;
};

export const codeKey = (code: string) => code.trim().toLowerCase();
const searchKey = (input: { code: string; name: string; serial?: string | null | undefined }) =>
  normalizeSearchText([input.code, input.name, input.serial ?? ''].join(' '));

async function inChunks<T>(
  ids: readonly string[],
  read: (part: string[]) => Promise<T[]>,
): Promise<T[]> {
  const parts: Promise<T[]>[] = [];
  for (let start = 0; start < ids.length; start += IDS_PER_QUERY)
    parts.push(read(ids.slice(start, start + IDS_PER_QUERY)));
  return (await Promise.all(parts)).flat();
}

/** PLT-40: the filters of the lists, their counts and the dashboards. */
export function equipmentFilters(
  today: string,
): Record<'unavailable' | 'overdue' | 'due_soon' | 'certificates', SQL> {
  const warnUntil = addIsoDays(today, EXPIRY_WARNING_DAYS);
  return {
    unavailable: sql`exists (select 1 from equipment_hold h where h.equipment_id = equipment.id and h.closed_at is null)`,
    overdue: sql`exists (select 1 from equipment_schedule s where s.equipment_id = equipment.id and s.active = 1 and s.next_due_on < ${today})`,
    due_soon: sql`exists (select 1 from equipment_schedule s where s.equipment_id = equipment.id and s.active = 1 and s.next_due_on >= ${today} and s.next_due_on <= date(${today}, '+' || s.notice_days || ' days'))`,
    certificates: sql`(exists (select 1 from equipment_certificate c where c.equipment_id = equipment.id and c.voided_at is null and c.replaced_at is null and c.expires_on <= ${warnUntil}) or exists (select 1 from equipment_category g, json_each(g.required_certificates) r where g.id = equipment.category_id and not exists (select 1 from equipment_certificate c where c.equipment_id = equipment.id and c.voided_at is null and c.replaced_at is null and c.type = r.value)))`,
  };
}

const onProject = (projectId: string, today: string): SQL =>
  sql`exists (select 1 from equipment_assignment a where a.equipment_id = equipment.id and a.project_id = ${projectId} and a.from_on <= ${today} and (a.to_on is null or a.to_on >= ${today}))`;

/** The items on a project today. */
export const projectEquipment = (companyId: string, projectId: string, today: string): SQL[] => [
  eq(equipment.companyId, companyId),
  isNull(equipment.retiredAt),
  onProject(projectId, today),
];

/** O-283: the items of the company, on any project or none. */
export function companyEquipment(
  companyId: string,
  query: Pick<EquipmentRegisterQuery, 'project' | 'unassigned' | 'retired'>,
  today: string,
): SQL[] {
  return [
    eq(equipment.companyId, companyId),
    query.retired ? sql`equipment.retired_at is not null` : isNull(equipment.retiredAt),
    ...(query.project ? [onProject(query.project, today)] : []),
    ...(query.unassigned
      ? [
          sql`not exists (select 1 from equipment_assignment a where a.equipment_id = equipment.id and a.from_on <= ${today} and (a.to_on is null or a.to_on >= ${today}))`,
        ]
      : []),
  ];
}

/** US-070: the items of either list, and their order. */
export function equipmentRows(
  base: readonly SQL[],
  query: Pick<EquipmentRegisterQuery, 'filter' | 'category' | 'search'>,
  today: string,
): ListRows {
  const filters = equipmentFilters(today);
  return {
    where: and(
      ...base,
      query.filter ? filters[query.filter] : undefined,
      query.category ? eq(equipment.categoryId, query.category) : undefined,
      searchCondition(equipment.searchKey, query.search),
    ),
    order: [
      sql`case when ${filters.unavailable} then 0 when ${filters.overdue} then 1 else 2 end`,
      asc(equipment.codeKey),
    ],
  };
}

/** US-095, US-098, PLT-40: the register, assignments, the item's page and its history. */
export class EquipmentService {
  readonly ctx: EquipmentContext;
  readonly catalogue: EquipmentCatalogueService;
  readonly records: EquipmentRecordsService;

  constructor(deps: EquipmentDeps) {
    this.ctx = new EquipmentContext(deps);
    this.catalogue = new EquipmentCatalogueService(this.ctx);
    this.records = new EquipmentRecordsService(this.ctx);
  }

  private get db() {
    return this.ctx.db;
  }

  // ---- Lists (PLT-40) --------------------------------------------------------------------

  private async page(
    tenant: TenantCompany,
    base: SQL[],
    query: Omit<EquipmentRegisterQuery, 'project' | 'unassigned' | 'retired'>,
    projectId: string | null,
  ): Promise<Omit<EquipmentPageDto, 'canManage'>> {
    const today = this.ctx.today(tenant);
    const filters = equipmentFilters(today);
    const { where, order } = equipmentRows(base, query, today);
    const n = (condition: SQL) =>
      sql<number>`coalesce(sum(case when ${condition} then 1 else 0 end), 0)`;
    const [rows, total, counts] = await Promise.all([
      this.db
        .select()
        .from(equipment)
        .where(where)
        .orderBy(...order)
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.db
        .select({ n: sql<number>`count(*)` })
        .from(equipment)
        .where(where)
        .get(),
      this.db
        .select({
          all: sql<number>`count(*)`,
          unavailable: n(filters.unavailable),
          overdue: n(filters.overdue),
          dueSoon: n(filters.due_soon),
          certificates: n(filters.certificates),
        })
        .from(equipment)
        .where(and(...base))
        .get(),
    ]);
    return {
      items: await this.summaries(tenant, rows, projectId),
      total: total?.n ?? 0,
      counts: counts ?? {
        all: 0,
        unavailable: 0,
        overdue: 0,
        dueSoon: 0,
        certificates: 0,
      },
    };
  }

  async list(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    query: Omit<EquipmentRegisterQuery, 'project' | 'unassigned' | 'retired'>,
  ): Promise<EquipmentPageDto> {
    const access = await this.projectAccess(tenant, project, principal);
    if (!access.view) throw new ForbiddenError();
    const base = projectEquipment(tenant.id, project.id, this.ctx.today(tenant));
    return {
      ...(await this.page(tenant, base, query, project.id)),
      canManage: access.manage && project.status !== 'archived',
    };
  }

  async counts(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
  ): Promise<EquipmentCountsDto> {
    return (await this.list(tenant, project, principal, { offset: 0, limit: 1 })).counts;
  }

  /** The company register; the route requires `equipment.manage`. */
  async register(tenant: TenantCompany, query: EquipmentRegisterQuery): Promise<EquipmentPageDto> {
    const today = this.ctx.today(tenant);
    const base = companyEquipment(tenant.id, query, today);
    return { ...(await this.page(tenant, base, query, null)), canManage: true };
  }

  /** The reader's permissions on one project, before any item is chosen. */
  private async projectAccess(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
  ) {
    return this.ctx.access(principal.userId, tenant.id, [{ projectId: project.id }]);
  }

  private async summaries(
    tenant: TenantCompany,
    rows: readonly EquipmentRow[],
    projectId: string | null,
  ): Promise<EquipmentSummaryDto[]> {
    if (rows.length === 0) return [];
    const today = this.ctx.today(tenant);
    const ids = rows.map((r) => r.id);
    const [holds, schedules, certificates, assignments, categories] = await Promise.all([
      inChunks(ids, (part) =>
        this.db
          .select({
            equipmentId: equipmentHold.equipmentId,
            n: sql<number>`count(*)`,
          })
          .from(equipmentHold)
          .where(and(inArray(equipmentHold.equipmentId, part), isNull(equipmentHold.closedAt)))
          .groupBy(equipmentHold.equipmentId)
          .all(),
      ),
      inChunks(ids, (part) =>
        this.db
          .select()
          .from(equipmentSchedule)
          .where(
            and(inArray(equipmentSchedule.equipmentId, part), eq(equipmentSchedule.active, true)),
          )
          .all(),
      ),
      inChunks(ids, (part) =>
        this.db
          .select()
          .from(equipmentCertificate)
          .where(
            and(
              inArray(equipmentCertificate.equipmentId, part),
              isNull(equipmentCertificate.voidedAt),
              isNull(equipmentCertificate.replacedAt),
            ),
          )
          .all(),
      ),
      inChunks(ids, (part) =>
        this.db
          .select()
          .from(equipmentAssignment)
          .where(
            and(
              inArray(equipmentAssignment.equipmentId, part),
              sql`${equipmentAssignment.fromOn} <= ${today} and (${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${today})`,
            ),
          )
          .all(),
      ),
      this.db
        .select()
        .from(equipmentCategory)
        .where(eq(equipmentCategory.companyId, tenant.id))
        .all(),
    ]);
    const projects = await this.ctx.projects.getMany(tenant.id, [
      ...new Set(assignments.map((a) => a.projectId)),
    ]);
    const byCategory = new Map(categories.map((c) => [c.id, c]));
    const placeOf = (a: EquipmentAssignmentRow) => a.workZoneId ?? a.locationId ?? a.areaId;
    const here = new Map(
      assignments.filter((a) => a.projectId === projectId).map((a) => [a.equipmentId, a]),
    );
    const places = projectId
      ? await this.ctx.places.resolveMany(
          tenant.id,
          projectId,
          [...here.values()].flatMap((a) => placeOf(a) ?? []),
        )
      : new Map<string, { names: string[] }>();
    return rows.map((row) => {
      const category = byCategory.get(row.categoryId);
      const assignment = here.get(row.id);
      const placeId = assignment ? placeOf(assignment) : null;
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        category: {
          id: row.categoryId,
          nameEn: category?.nameEn ?? null,
          nameAr: category?.nameAr ?? null,
        },
        availability: equipmentAvailability(
          row.retiredAt !== null,
          holds.find((h) => h.equipmentId === row.id)?.n ?? 0,
        ),
        warnings: row.retiredAt
          ? []
          : equipmentWarnings(
              {
                schedules: schedules.filter((s) => s.equipmentId === row.id),
                certificates: certificates.filter((c) => c.equipmentId === row.id),
                requiredCertificates: category?.requiredCertificates ?? [],
              },
              today,
            ),
        placeName: placeId ? (places.get(placeId)?.names.join(' › ') ?? null) : null,
        projects: assignments
          // A retired item left its projects, also on the day itself.
          .filter((a) => a.equipmentId === row.id && row.retiredAt === null)
          .flatMap((a) => {
            const project = projects.get(a.projectId);
            return project ? [{ id: project.id, code: project.code }] : [];
          })
          .sort((a, b) => a.code.localeCompare(b.code)),
      };
    });
  }

  // ---- Forms -----------------------------------------------------------------------------

  async options(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
  ): Promise<EquipmentOptionsDto> {
    if (project && !(await this.projectAccess(tenant, project, principal)).manage)
      throw new ForbiddenError();
    const categories: EquipmentCategoryDto[] = await this.catalogue.categories(tenant.id);
    return {
      categories,
      templates: await this.catalogue.templateOptions(tenant.id),
    };
  }

  /** O-265: an exact asset code only, so a project can't browse the company's register. */
  async lookup(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    code: string,
  ): Promise<EquipmentSummaryDto> {
    if (!(await this.projectAccess(tenant, project, principal)).manage) throw new ForbiddenError();
    const row = await this.byCode(tenant.id, code);
    const [summary] = await this.summaries(tenant, [row], project.id);
    if (!summary) throw new NotFoundError();
    // Which other projects have it isn't told before it is on this one.
    return {
      ...summary,
      projects: summary.projects.filter((p) => p.id === project.id),
    };
  }

  private async byCode(companyId: string, code: string): Promise<EquipmentRow> {
    const row = await this.db
      .select()
      .from(equipment)
      .where(and(eq(equipment.companyId, companyId), eq(equipment.codeKey, codeKey(code))))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  // ---- Detail ----------------------------------------------------------------------------

  async detail(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
  ): Promise<EquipmentDto> {
    return this.toDto(await this.ctx.load(tenant, project, principal, id));
  }

  private async toDto(scope: EquipmentScope): Promise<EquipmentDto> {
    const { tenant, principal, project, item, current, access, granted } = scope;
    const today = this.ctx.today(tenant);
    const [
      summaries,
      category,
      holdRows,
      scheduleRows,
      certificateRows,
      maintenanceRows,
      fileRows,
      templates,
      inspections,
      twin,
    ] = await Promise.all([
      this.summaries(tenant, [item], project?.id ?? null),
      this.catalogue.category(tenant.id, item.categoryId),
      this.db
        .select()
        .from(equipmentHold)
        .where(eq(equipmentHold.equipmentId, item.id))
        .orderBy(desc(equipmentHold.openedAt))
        .all(),
      this.db
        .select()
        .from(equipmentSchedule)
        .where(and(eq(equipmentSchedule.equipmentId, item.id), eq(equipmentSchedule.active, true)))
        .orderBy(asc(equipmentSchedule.nextDueOn))
        .all(),
      this.db
        .select()
        .from(equipmentCertificate)
        .where(eq(equipmentCertificate.equipmentId, item.id))
        .orderBy(
          asc(sql`coalesce(${equipmentCertificate.expiresOn}, '9999-12-31')`),
          desc(equipmentCertificate.issuedOn),
        )
        .all(),
      this.db
        .select()
        .from(equipmentMaintenance)
        .where(eq(equipmentMaintenance.equipmentId, item.id))
        .orderBy(desc(equipmentMaintenance.doneOn), desc(equipmentMaintenance.createdAt))
        .all(),
      this.db
        .select({
          link: equipmentFile,
          name: file.fileName,
          contentType: file.contentType,
          size: file.sizeBytes,
        })
        .from(equipmentFile)
        .innerJoin(file, eq(file.id, equipmentFile.fileId))
        .where(eq(equipmentFile.equipmentId, item.id))
        .orderBy(asc(equipmentFile.createdAt))
        .all(),
      this.ctx.inspections.templates(tenant.id),
      this.ctx.inspections.forSubject(tenant.id, EQUIPMENT_SUBJECT, item.id),
      item.serialKey
        ? this.db
            .select({ code: equipment.code })
            .from(equipment)
            .where(
              and(
                eq(equipment.companyId, tenant.id),
                eq(equipment.serialKey, item.serialKey),
                sql`${equipment.id} <> ${item.id}`,
              ),
            )
            .limit(1)
            .get()
        : undefined,
    ]);
    const [summary] = summaries;
    if (!summary) throw new NotFoundError();
    const [people, projects, actions] = await Promise.all([
      this.people([
        ...holdRows.flatMap((h) => [h.openedBy, h.closedBy]),
        ...maintenanceRows.map((m) => m.createdBy),
      ]),
      this.ctx.projects.getMany(tenant.id, [...new Set(inspections.map((i) => i.projectId))]),
      new ActionDirectory(this.db, this.ctx.resolver).actionsForSource(
        tenant.id,
        EQUIPMENT_SUBJECT,
        holdRows.slice(0, IDS_PER_QUERY).map((h) => h.id),
      ),
    ]);
    const actionProjects = await this.ctx.projects.getMany(tenant.id, [
      ...new Set(actions.map((a) => a.projectId)),
    ]);
    const files = (owner: EquipmentFileOwner, ownerId: string): EquipmentFileDto[] =>
      fileRows
        .filter((f) => f.link.ownerKind === owner && f.link.ownerId === ownerId)
        .map((f) => ({
          id: f.link.id,
          name: f.name,
          contentType: f.contentType,
          size: f.size,
        }));
    const readable = new Map<string, string>();
    for (const row of inspections) {
      if (await this.ctx.inspections.canView(principal, tenant.id, row))
        readable.set(row.id, `/projects/${row.projectId}/inspections/${row.id}`);
    }
    const holds: EquipmentHoldDto[] = holdRows.map((h) => {
      const row = h.inspectionId ? inspections.find((i) => i.id === h.inspectionId) : undefined;
      const href = row ? readable.get(row.id) : undefined;
      // O-282: a hold from an inspection the reader can't open doesn't name its inspector either.
      const named = !h.inspectionId || href !== undefined;
      return {
        id: h.id,
        kind: h.kind,
        description: h.description,
        inspection:
          row && href
            ? {
                reference:
                  inspectionReference(projects.get(row.projectId)?.code ?? '', row.number) ?? '',
                href,
              }
            : null,
        openedAt: h.openedAt.getTime(),
        openedBy: named ? (people.get(h.openedBy) ?? null) : null,
        closedAt: h.closedAt?.getTime() ?? null,
        closedBy: h.closedBy ? (people.get(h.closedBy) ?? null) : null,
        closeKind: h.closeKind,
        closeNote: h.closeNote,
        evidenceKind: h.evidenceKind,
        files: files('hold', h.id),
        actions: actions
          .filter((a) => a.recordId === h.id && !a.voided)
          .map((a) => ({
            id: a.id,
            reference: `${actionProjects.get(a.projectId)?.code ?? ''}-ACT-${String(a.number).padStart(4, '0')}`,
            status: a.status,
            href: `/projects/${a.projectId}/actions/${a.id}`,
          })),
        version: h.version,
      };
    });
    const schedules: EquipmentScheduleDto[] = scheduleRows.map((s) => {
      const template = templates.get(s.templateId);
      const open = inspections.find(
        (i) =>
          i.templateId === s.templateId &&
          !i.cancelled &&
          ['draft', 'in_progress', 'submitted'].includes(i.status),
      );
      return {
        id: s.id,
        templateId: s.templateId,
        templateVersionId: template && !template.retired ? template.versionId : null,
        templateNameEn: template?.nameEn ?? null,
        templateNameAr: template?.nameAr ?? null,
        templateRetired: template?.retired ?? true,
        unit: s.intervalUnit,
        count: s.intervalCount,
        noticeDays: s.noticeDays,
        lastDoneOn: s.lastDoneOn,
        nextDueOn: s.nextDueOn,
        state: equipmentDueState(s.nextDueOn, s.noticeDays, today),
        daysLeft: daysBetween(today, s.nextDueOn),
        open: open ? { status: open.status, href: readable.get(open.id) ?? null } : null,
        version: s.version,
      };
    });
    const isCurrent = (c: (typeof certificateRows)[number]) =>
      c.voidedAt === null && c.replacedAt === null;
    const assignment = project ? current.find((a) => a.projectId === project.id) : undefined;
    const accepting =
      project !== null &&
      acceptsRecords(project.status as ProjectStatus) &&
      item.retiredAt === null;
    return {
      ...summary,
      manufacturer: item.manufacturer,
      model: item.model,
      serial: item.serial,
      serialAlsoOn: access.manage ? (twin?.code ?? null) : null,
      year: item.year,
      capacity: item.capacity,
      ownership: item.ownership,
      ownerName: item.ownerName,
      description: item.description,
      retired:
        item.retiredAt && item.retireReason
          ? {
              at: item.retiredAt.getTime(),
              reason: item.retireReason,
              note: item.retireNote,
            }
          : null,
      assignment: assignment
        ? {
            fromOn: assignment.fromOn,
            toOn: assignment.toOn,
            place: {
              areaId: assignment.areaId,
              locationId: assignment.locationId,
              workZoneId: assignment.workZoneId,
            },
          }
        : null,
      missingCertificates: category.requiredCertificates.filter(
        (type) => !certificateRows.some((c) => isCurrent(c) && c.type === type),
      ),
      photos: files('equipment', item.id),
      schedules,
      certificates: certificateRows.map((c) => ({
        id: c.id,
        type: c.type,
        typeName: c.typeName,
        number: c.number,
        issuer: c.issuer,
        issuedOn: c.issuedOn,
        expiresOn: c.expiresOn,
        state: expiryState(c.expiresOn, today),
        daysLeft: c.expiresOn ? daysBetween(today, c.expiresOn) : null,
        current: isCurrent(c),
        voidReason: c.voidReason,
        file: files('certificate', c.id)[0] ?? null,
      })),
      maintenance: maintenanceRows.map((m) => ({
        id: m.id,
        kind: m.kind,
        doneOn: m.doneOn,
        description: m.description,
        doneBy: m.doneBy,
        reference: m.reference,
        recordedBy: people.get(m.createdBy) ?? null,
        voidReason: m.voidReason,
        files: files('maintenance', m.id),
      })),
      holds,
      access: this.writable(access, project, item),
      canInspect:
        accepting &&
        granted.has('projects.inspections.conduct') &&
        granted.has('projects.equipment.view'),
      canPlan:
        accepting &&
        granted.has('projects.inspections.manage') &&
        granted.has('projects.equipment.view'),
      canRaiseActions: accepting && granted.has('projects.actions.create'),
      version: item.version,
    };
  }

  /** What the page may offer: nothing on an archived project, only `companyManage` when retired. */
  private writable(
    access: EquipmentScope['access'],
    project: EquipmentProject | null,
    item: EquipmentRow,
  ) {
    if (project?.status === 'archived' || item.retiredAt)
      return {
        view: access.view,
        report: false,
        manage: false,
        release: false,
        companyManage: access.companyManage && project?.status !== 'archived',
      };
    return access;
  }

  private async people(ids: readonly (string | null)[]): Promise<Map<string, PersonRefDto>> {
    const unique = [...new Set(ids.flatMap((id) => id ?? []))];
    const result = new Map<string, PersonRefDto>();
    for (let start = 0; start < unique.length; start += IDS_PER_QUERY) {
      for (const [id, user] of await userSummaries(
        this.db,
        unique.slice(start, start + IDS_PER_QUERY),
      ))
        result.set(id, { id, name: user.fullName });
    }
    return result;
  }

  // ---- Register and assign (US-095) ------------------------------------------------------

  private assertAccepting(project: EquipmentProject): void {
    if (project.status === 'archived') throw new ProjectArchivedError();
    if (!acceptsRecords(project.status as ProjectStatus))
      throw new EquipmentProjectClosedError(project.status);
  }

  private async placeFields(
    tenant: TenantCompany,
    project: EquipmentProject,
    input: PlaceInput,
    allowInactiveIds: readonly string[] = [],
  ): Promise<Pick<EquipmentAssignmentRow, 'areaId' | 'locationId' | 'workZoneId'>> {
    const selection = input ?? {};
    const issues = await this.ctx.places.validateSelection(tenant.id, project.id, selection, {
      allowInactiveIds,
    });
    if (issues.length > 0)
      throw new ValidationError(issues.map((issue) => ({ ...issue, path: `place.${issue.path}` })));
    return {
      areaId: selection.areaId ?? null,
      locationId: selection.locationId ?? null,
      workZoneId: selection.workZoneId ?? null,
    };
  }

  private assertBackDate(date: string, today: string, path: string): void {
    if (date > today || date < addIsoDays(today, -L.backDateDays))
      throw new ValidationError([{ path, message: 'invalidDate' }]);
  }

  private async activeCategory(companyId: string, id: string): Promise<EquipmentCategoryRow> {
    const category = await this.catalogue.category(companyId, id).catch(() => null);
    if (!category) throw new ValidationError([{ path: 'categoryId', message: 'unknown' }]);
    if (category.status === 'retired') throw new EquipmentCategoryInactiveError();
    return category;
  }

  private details(input: Omit<UpdateInput, 'version'>, today: string) {
    if (input.year && input.year > Number(today.slice(0, 4)) + 1)
      throw new ValidationError([{ path: 'year', message: 'tooLate' }]);
    return {
      code: input.code,
      codeKey: codeKey(input.code),
      name: input.name,
      searchKey: searchKey(input),
      categoryId: input.categoryId,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      serial: input.serial ?? null,
      serialKey: input.serial ? normalizeSearchText(input.serial) : null,
      year: input.year ?? null,
      capacity: input.capacity ?? null,
      ownership: input.ownership,
      ownerName: input.ownership === 'owned' ? null : (input.ownerName ?? null),
      description: input.description ?? null,
    };
  }

  async create(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    input: RegisterInput,
  ): Promise<EquipmentDto> {
    if (!(await this.projectAccess(tenant, project, principal)).manage) throw new ForbiddenError();
    this.assertAccepting(project);
    const today = this.ctx.today(tenant);
    await this.catalogue.ensureSeeded(tenant.id);
    const category = await this.activeCategory(tenant.id, input.categoryId);
    this.assertBackDate(input.fromOn, today, 'fromOn');
    const place = await this.placeFields(tenant, project, input.place);
    const count = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(equipment)
      .where(eq(equipment.companyId, tenant.id))
      .get();
    if ((count?.n ?? 0) >= L.equipmentMax) throw new EquipmentLimitError(L.equipmentMax);
    const now = this.ctx.now();
    const row: EquipmentRow = {
      id: generateId(),
      companyId: tenant.id,
      ...this.details(input, today),
      retiredAt: null,
      retiredBy: null,
      retireReason: null,
      retireNote: null,
      version: 1,
      createdAt: now,
      createdBy: principal.userId,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    const at = {
      companyId: tenant.id,
      item: row,
      project,
      actorUserId: principal.userId,
    };
    const schedules = await this.records.newSchedules(
      tenant,
      principal,
      row.id,
      input.schedules ?? category.defaultSchedules.map((s) => ({ ...s, firstDueOn: today })),
      // A default whose template was retired since is left out; one chosen by hand is refused.
      input.schedules === undefined,
    );
    await this.commitCode(
      this.db.insert(equipment).values(row),
      this.db.insert(equipmentAssignment).values({
        id: generateId(),
        companyId: tenant.id,
        equipmentId: row.id,
        projectId: project.id,
        fromOn: input.fromOn,
        toOn: null,
        ...place,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      }),
      ...schedules.map((s) => this.db.insert(equipmentSchedule).values(s)),
      ...this.ctx.record(at, 'equipment.registered', {
        newValue: {
          name: row.name,
          categoryId: row.categoryId,
          fromOn: input.fromOn,
          schedules: schedules.length,
        },
        snapshot: { date: input.fromOn },
      }),
    );
    return this.detail(tenant, project, principal, row.id);
  }

  private async commitCode(...statements: Statement[]): Promise<void> {
    try {
      await this.ctx.commit(...statements);
    } catch (error) {
      if (errorText(error).includes('equipment.code_key')) throw new EquipmentCodeTakenError();
      throw error;
    }
  }

  async update(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
    input: UpdateInput,
  ): Promise<EquipmentDto> {
    const scope = await this.ctx.loadFor('manage', tenant, project, principal, id);
    const { item } = scope;
    if (item.version !== input.version)
      throw new ConflictError(
        'Someone else changed this equipment. Reload to see the latest version.',
      );
    if (input.categoryId !== item.categoryId)
      await this.activeCategory(tenant.id, input.categoryId);
    const next = this.details(input, this.ctx.today(tenant));
    const [oldCategory, newCategory] = await Promise.all(
      [item.categoryId, next.categoryId].map((c) => this.catalogue.category(tenant.id, c)),
    );
    const nameOf = (c: EquipmentCategoryRow | undefined) => c?.nameEn ?? c?.nameAr ?? null;
    const plain = (
      row: ReturnType<EquipmentService['details']>,
      category: EquipmentCategoryRow | undefined,
    ) => ({
      code: row.code,
      name: row.name,
      category: nameOf(category),
      manufacturer: row.manufacturer,
      model: row.model,
      serial: row.serial,
      year: row.year,
      capacity: row.capacity,
      ownership: row.ownership,
      ownerName: row.ownerName,
      description: row.description,
    });
    const changes = changedFields(plain(item, oldCategory), plain(next, newCategory));
    if (changes) {
      await this.commitCode(
        ...this.ctx.bump(scope, next),
        ...this.ctx.record(
          { ...this.ctx.of(scope), item: { ...item, ...next } },
          'equipment.updated',
          {
            oldValue: changes.before,
            newValue: changes.after,
            changes,
          },
        ),
      );
    }
    return this.detail(tenant, project, principal, id);
  }

  /** T-135: an existing item, by its exact asset code. */
  async assign(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    input: { code: string; fromOn: string; place?: PlaceInput },
  ): Promise<EquipmentDto> {
    if (!(await this.projectAccess(tenant, project, principal)).manage) throw new ForbiddenError();
    this.assertAccepting(project);
    const item = await this.byCode(tenant.id, input.code);
    if (item.retiredAt) throw new EquipmentRetiredError();
    this.assertBackDate(input.fromOn, this.ctx.today(tenant), 'fromOn');
    const place = await this.placeFields(tenant, project, input.place);
    // The new period is open-ended, so any earlier one must have ended before it starts.
    const overlap = await this.db
      .select({ id: equipmentAssignment.id })
      .from(equipmentAssignment)
      .where(
        and(
          eq(equipmentAssignment.equipmentId, item.id),
          eq(equipmentAssignment.projectId, project.id),
          sql`(${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${input.fromOn})`,
        ),
      )
      .limit(1)
      .get();
    if (overlap) throw new EquipmentAlreadyAssignedError();
    const now = this.ctx.now();
    try {
      await this.ctx.commit(
        ...this.ctx.bump({ item, principal }, {}),
        this.db.insert(equipmentAssignment).values({
          id: generateId(),
          companyId: tenant.id,
          equipmentId: item.id,
          projectId: project.id,
          fromOn: input.fromOn,
          toOn: null,
          ...place,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        }),
        ...this.ctx.record(
          {
            companyId: tenant.id,
            item,
            project,
            actorUserId: principal.userId,
          },
          'equipment.assigned',
          {
            newValue: { project: project.code, fromOn: input.fromOn },
            snapshot: { date: input.fromOn },
          },
        ),
      );
    } catch (error) {
      if (errorText(error).includes('UNIQUE')) throw new EquipmentAlreadyAssignedError();
      throw error;
    }
    return this.detail(tenant, project, principal, item.id);
  }

  async changePlace(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    id: string,
    input: PlaceInput,
  ): Promise<EquipmentDto> {
    const scope = await this.ctx.loadFor('manage', tenant, project, principal, id);
    const row = scope.current.find((a) => a.projectId === project.id);
    if (!row) throw new NotFoundError();
    const old = [row.areaId, row.locationId, row.workZoneId];
    const place = await this.placeFields(
      tenant,
      project,
      input,
      old.flatMap((v) => v ?? []),
    );
    const names = await this.ctx.places.resolveMany(
      tenant.id,
      project.id,
      [...old, place.areaId, place.locationId, place.workZoneId].flatMap((v) => v ?? []),
    );
    const nameOf = (p: typeof place) => {
      const deepest = p.workZoneId ?? p.locationId ?? p.areaId;
      return deepest ? (names.get(deepest)?.names.join(' › ') ?? null) : null;
    };
    const changes = changedFields({ place: nameOf(row) }, { place: nameOf(place) });
    if (changes)
      await this.ctx.commit(
        this.db
          .update(equipmentAssignment)
          .set({
            ...place,
            updatedAt: this.ctx.now(),
            updatedBy: principal.userId,
          })
          .where(eq(equipmentAssignment.id, row.id)),
        ...this.ctx.record(this.ctx.of(scope), 'equipment.assignment_changed', {
          oldValue: changes.before,
          newValue: changes.after,
          changes,
        }),
      );
    return this.detail(tenant, project, principal, id);
  }

  async endAssignment(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
    id: string,
    toOn: string,
  ): Promise<void> {
    const scope = await this.ctx.loadFor('manage', tenant, project, principal, id);
    const row = scope.current.find((a) => a.projectId === project.id);
    if (!row) throw new NotFoundError();
    this.assertBackDate(toOn, this.ctx.today(tenant), 'toOn');
    if (toOn < row.fromOn) throw new ValidationError([{ path: 'toOn', message: 'beforeStart' }]);
    await this.ctx.commit(
      this.db
        .update(equipmentAssignment)
        .set({ toOn, updatedAt: this.ctx.now(), updatedBy: principal.userId })
        .where(eq(equipmentAssignment.id, row.id)),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.assignment_ended', {
        newValue: { project: project.code, toOn },
        snapshot: { date: toOn },
      }),
    );
  }

  // ---- Retire (O-283) --------------------------------------------------------------------

  async retire(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: RetireInput,
  ): Promise<EquipmentDto> {
    const scope = await this.ctx.loadFor('manage', tenant, null, principal, id);
    const { item, current } = scope;
    if (item.version !== input.version)
      throw new ConflictError(
        'Someone else changed this equipment. Reload to see the latest version.',
      );
    const inspections = await this.ctx.inspections.forSubject(tenant.id, EQUIPMENT_SUBJECT, id);
    if (
      inspections.some(
        (i) => !i.cancelled && ['draft', 'in_progress', 'submitted'].includes(i.status),
      )
    )
      throw new EquipmentInUseError('inspection');
    const today = this.ctx.today(tenant);
    const now = this.ctx.now();
    const projects = await this.ctx.projects.getMany(
      tenant.id,
      current.map((a) => a.projectId),
    );
    const statements: Statement[] = this.ctx.bump(scope, {
      retiredAt: now,
      retiredBy: principal.userId,
      retireReason: input.reason,
      retireNote: input.note ?? null,
    });
    for (const row of current) {
      const project = projects.get(row.projectId) ?? null;
      statements.push(
        this.db
          .update(equipmentAssignment)
          .set({ toOn: today, updatedAt: now, updatedBy: principal.userId })
          .where(and(eq(equipmentAssignment.id, row.id), sql`(to_on is null or to_on > ${today})`)),
        ...this.ctx.record({ ...this.ctx.of(scope), project }, 'equipment.assignment_ended', {
          newValue: { project: project?.code ?? null, toOn: today },
          snapshot: { date: today },
        }),
      );
    }
    const [first] = projects.values();
    statements.push(
      ...this.ctx.record({ ...this.ctx.of(scope), project: first ?? null }, 'equipment.retired', {
        newValue: { reason: input.reason, note: input.note ?? null },
        snapshot: { reason: input.reason },
      }),
    );
    await this.ctx.commit(...statements);
    return this.detail(tenant, null, principal, id);
  }

  /** Reactivating makes every schedule due today: nobody checked the item while it was away. */
  async reactivate(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    version: number,
  ): Promise<EquipmentDto> {
    const scope = await this.ctx.loadFor('manage', tenant, null, principal, id, { retired: true });
    if (scope.item.version !== version)
      throw new ConflictError(
        'Someone else changed this equipment. Reload to see the latest version.',
      );
    if (scope.item.retiredAt) {
      const now = this.ctx.now();
      await this.ctx.commit(
        ...this.ctx.bump(scope, {
          retiredAt: null,
          retiredBy: null,
          retireReason: null,
          retireNote: null,
        }),
        this.db
          .update(equipmentSchedule)
          .set({
            nextDueOn: this.ctx.today(tenant),
            version: sql`${equipmentSchedule.version} + 1`,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(and(eq(equipmentSchedule.equipmentId, id), eq(equipmentSchedule.active, true))),
        ...this.ctx.record(this.ctx.of(scope), 'equipment.reactivated', {
          oldValue: { reason: scope.item.retireReason },
        }),
      );
    }
    return this.detail(tenant, null, principal, id);
  }

  // ---- Files (O-280) ---------------------------------------------------------------------

  /** Adds one file to the item or one of its records; the caller has checked who may. */
  async attach(
    scope: EquipmentScope,
    owner: { kind: EquipmentFileOwner; id: string; max: number },
    upload: File,
    record: Statement[],
  ): Promise<void> {
    const count = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(equipmentFile)
      .where(
        and(
          eq(equipmentFile.equipmentId, scope.item.id),
          eq(equipmentFile.ownerKind, owner.kind),
          eq(equipmentFile.ownerId, owner.id),
        ),
      )
      .get();
    if ((count?.n ?? 0) >= owner.max) throw new EquipmentLimitError(owner.max);
    if (owner.kind === 'equipment' || owner.kind === 'hold') {
      // Photos only here: the shared category also allows PDF.
      const type = detectFileType(new Uint8Array(await upload.slice(0, 16).arrayBuffer()));
      if (type && !(EQUIPMENT_FILE_RULES.photoTypes as readonly string[]).includes(type))
        throw new FileTypeNotAllowedError(EQUIPMENT_FILE_RULES.photoTypes);
    }
    const stored = await this.ctx.files.store({
      companyId: scope.tenant.id,
      category: 'equipment_file',
      uploadedBy: scope.principal.userId,
      file: upload,
      beforeWrite: this.ctx.storageCheck(scope.tenant.id),
    });
    await this.ctx.commit(
      stored.statement,
      this.db.insert(equipmentFile).values({
        id: generateId(),
        companyId: scope.tenant.id,
        equipmentId: scope.item.id,
        ownerKind: owner.kind,
        ownerId: owner.id,
        fileId: stored.row.id,
        createdAt: this.ctx.now(),
        createdBy: scope.principal.userId,
      }),
      ...record,
    );
  }

  async addPhoto(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
    upload: File,
  ): Promise<EquipmentDto> {
    const scope = await this.ctx.loadFor('manage', tenant, project, principal, id);
    await this.attach(
      scope,
      { kind: 'equipment', id, max: L.photosMax },
      upload,
      this.ctx.record(this.ctx.of(scope), 'equipment.file_added', {
        newValue: { size: upload.size },
      }),
    );
    return this.detail(tenant, project, principal, id);
  }

  async removePhoto(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<EquipmentDto> {
    const scope = await this.ctx.loadFor('manage', tenant, project, principal, id);
    const link = await this.db
      .select()
      .from(equipmentFile)
      .where(
        and(
          eq(equipmentFile.equipmentId, id),
          eq(equipmentFile.id, linkId),
          eq(equipmentFile.ownerKind, 'equipment'),
        ),
      )
      .get();
    if (!link) throw new NotFoundError();
    await this.ctx.commit(
      this.db.delete(equipmentFile).where(eq(equipmentFile.id, linkId)),
      this.ctx.files.remove(link.fileId, principal.userId),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.file_removed', {
        oldValue: { fileId: link.fileId },
      }),
    );
    return this.detail(tenant, project, principal, id);
  }

  async openFile(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<OpenedFile | null> {
    await this.ctx.load(tenant, project, principal, id);
    const link = await this.db
      .select()
      .from(equipmentFile)
      .where(and(eq(equipmentFile.equipmentId, id), eq(equipmentFile.id, linkId)))
      .get();
    return link ? this.ctx.files.open(link.fileId, tenant.id) : null;
  }

  // ---- History (US-098) ------------------------------------------------------------------

  /** O-282: an inspection the reader can't open shows its date, template, verdict and project only. */
  async inspections(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
  ): Promise<EquipmentInspectionDto[]> {
    await this.ctx.load(tenant, project, principal, id);
    const rows = (await this.ctx.inspections.forSubject(tenant.id, EQUIPMENT_SUBJECT, id)).filter(
      (r) => !r.cancelled,
    );
    const [projects, people] = await Promise.all([
      this.ctx.projects.getMany(tenant.id, [...new Set(rows.map((r) => r.projectId))]),
      this.people(rows.map((r) => r.inspectorId)),
    ]);
    const result: EquipmentInspectionDto[] = [];
    for (const row of rows) {
      const readable = await this.ctx.inspections.canView(principal, tenant.id, row);
      const submitted = ['submitted', 'approved', 'closed'].includes(row.status);
      if (!submitted && !readable) continue;
      const code = projects.get(row.projectId)?.code ?? '';
      result.push({
        id: row.id,
        projectCode: code,
        date: row.inspectedOn,
        templateNameEn: row.templateNameEn,
        templateNameAr: row.templateNameAr,
        verdict: row.verdict,
        status: readable ? row.status : null,
        reference: readable ? inspectionReference(code, row.number) : null,
        inspectorName: readable ? (people.get(row.inspectorId)?.name ?? null) : null,
        findingCount: readable ? row.findingCount : null,
        href: readable ? `/projects/${row.projectId}/inspections/${row.id}` : null,
      });
    }
    return result;
  }

  async history(
    tenant: TenantCompany,
    project: EquipmentProject | null,
    principal: Principal,
    id: string,
    query: {
      group?: EquipmentHistoryGroup | undefined;
      before?: string | undefined;
    },
  ): Promise<TimelinePageDto> {
    await this.ctx.load(tenant, project, principal, id);
    const { rows, next } = await this.ctx.activity.listForEntity(
      tenant.id,
      { type: 'equipment', id },
      {
        before: parseActivityCursor(query.before),
        limit: 50,
        ...(query.group ? { actions: EQUIPMENT_HISTORY_ACTIONS[query.group] } : {}),
      },
    );
    const actors = await userSummaries(
      this.db,
      rows.flatMap((r) => r.actorUserId ?? []),
    );
    const items: ActivityEntryDto[] = [];
    for (const row of rows) {
      const { originProjectId, ...snapshot } = (
        row.snapshot ? JSON.parse(row.snapshot) : {}
      ) as ActivityEntryDto['snapshot'];
      const origin = row.projectId ?? originProjectId;
      // O-282: who and which inspection, only for readers of that project's inspections.
      const hidden =
        snapshot.inspectionReference !== undefined &&
        origin !== null &&
        origin !== undefined &&
        !(await this.ctx.resolver.projectPermissions(principal.userId, tenant.id, origin)).has(
          'projects.inspections.view',
        );
      if (hidden) delete snapshot.inspectionReference;
      const actor = !hidden && row.actorUserId ? actors.get(row.actorUserId) : undefined;
      const action = row.action as ActivityEntryDto['action'];
      items.push({
        id: row.id,
        action,
        group: ACTIVITY_ACTIONS[action],
        actorName: actor?.fullName ?? null,
        actorFormer: actor ? actor.former || actor.companyId !== tenant.id : false,
        occurredAt: row.occurredAt.getTime(),
        changes: row.changes ? (JSON.parse(row.changes) as ActivityEntryDto['changes']) : null,
        snapshot,
      });
    }
    return { items, nextBefore: next };
  }

  // ---- Offline pack (T-138) --------------------------------------------------------------

  async pack(
    tenant: TenantCompany,
    project: EquipmentProject,
    principal: Principal,
  ): Promise<EquipmentPackItemDto[]> {
    if (!(await this.projectAccess(tenant, project, principal)).view) throw new ForbiddenError();
    return this.forProject(tenant, project.id);
  }

  /** US-108: the project's items of the categories marked as emergency equipment. */
  async emergencyForProject(tenant: TenantCompany, projectId: string): Promise<EmergencyItem[]> {
    const today = this.ctx.today(tenant);
    const rows = await this.db
      .select({
        item: equipment,
        areaId: sql<string | null>`(select a.area_id from equipment_assignment a where a.equipment_id = equipment.id and a.project_id = ${projectId} and a.from_on <= ${today} and (a.to_on is null or a.to_on >= ${today}) limit 1)`,
      })
      .from(equipment)
      .innerJoin(equipmentCategory, eq(equipmentCategory.id, equipment.categoryId))
      .where(
        and(
          eq(equipment.companyId, tenant.id),
          eq(equipmentCategory.emergency, true),
          isNull(equipment.retiredAt),
          onProject(projectId, today),
        ),
      )
      .orderBy(asc(equipment.codeKey))
      .all();
    const ids = rows.map(({ item }) => item.id);
    const [summaries, passed, areas] = await Promise.all([
      this.summaries(
        tenant,
        rows.map(({ item }) => item),
        projectId,
      ),
      this.ctx.inspections.lastPassed(tenant.id, EQUIPMENT_SUBJECT, ids),
      this.ctx.places.resolveMany(
        tenant.id,
        projectId,
        rows.flatMap(({ areaId }) => areaId ?? []),
      ),
    ]);
    return summaries.map((summary, index) => {
      const areaId = rows[index]?.areaId ?? null;
      return {
        id: summary.id,
        code: summary.code,
        name: summary.name,
        category: summary.category,
        placeName: summary.placeName,
        availability: summary.availability,
        warnings: summary.warnings,
        lastPassedOn: passed.get(summary.id) ?? null,
        areaId,
        areaName: areaId ? (areas.get(areaId)?.names[0] ?? null) : null,
      };
    });
  }

  /** Everything on the project today that isn't retired, by asset code. */
  async forProject(
    tenant: Pick<TenantCompany, 'id' | 'timeZone'>,
    projectId: string,
  ): Promise<EquipmentPackItemDto[]> {
    const today = this.ctx.today(tenant);
    const here = and(
      eq(equipmentAssignment.projectId, projectId),
      sql`${equipmentAssignment.fromOn} <= ${today} and (${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${today})`,
      isNull(equipment.retiredAt),
    );
    const [rows, schedules, holds] = await Promise.all([
      this.db
        .select({
          item: equipment,
          assignment: equipmentAssignment,
          nameEn: equipmentCategory.nameEn,
          nameAr: equipmentCategory.nameAr,
        })
        .from(equipmentAssignment)
        .innerJoin(equipment, eq(equipment.id, equipmentAssignment.equipmentId))
        .innerJoin(equipmentCategory, eq(equipmentCategory.id, equipment.categoryId))
        .where(and(eq(equipment.companyId, tenant.id), here))
        .orderBy(asc(equipment.codeKey))
        .all(),
      this.db
        .select({
          equipmentId: equipmentSchedule.equipmentId,
          templateId: equipmentSchedule.templateId,
        })
        .from(equipmentSchedule)
        .innerJoin(equipment, eq(equipment.id, equipmentSchedule.equipmentId))
        .innerJoin(equipmentAssignment, eq(equipmentAssignment.equipmentId, equipment.id))
        .where(and(eq(equipmentSchedule.active, true), here))
        .orderBy(asc(equipmentSchedule.nextDueOn))
        .all(),
      this.db
        .selectDistinct({ equipmentId: equipmentHold.equipmentId })
        .from(equipmentHold)
        .innerJoin(equipment, eq(equipment.id, equipmentHold.equipmentId))
        .innerJoin(equipmentAssignment, eq(equipmentAssignment.equipmentId, equipment.id))
        .where(and(isNull(equipmentHold.closedAt), here))
        .all(),
    ]);
    const held = new Set(holds.map((h) => h.equipmentId));
    const templateIds = new Map<string, string[]>();
    for (const s of schedules)
      templateIds.set(s.equipmentId, [...(templateIds.get(s.equipmentId) ?? []), s.templateId]);
    return rows.map(({ item, assignment, nameEn, nameAr }) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      categoryNameEn: nameEn,
      categoryNameAr: nameAr,
      availability: held.has(item.id) ? 'unavailable' : 'available',
      templateIds: templateIds.get(item.id) ?? [],
      place: {
        areaId: assignment.areaId,
        locationId: assignment.locationId,
        workZoneId: assignment.workZoneId,
      },
    }));
  }
}
