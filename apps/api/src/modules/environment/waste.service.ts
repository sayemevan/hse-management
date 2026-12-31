import { type ListReader, type ListRows } from '../../platform/reporting';
import { searchCondition } from '../../platform/search';
import {
  type ActivityAction,
  type ActivityChanges,
  type ActivitySnapshot,
  generateId,
  missingHazardousFields,
  normalizeSearchText,
  recordNumberFor,
  type recordActionRequestSchema,
  type updateWasteRecordRequestSchema,
  WASTE_LIMITS,
  WASTE_UNITS,
  wasteDateIssue,
  wasteEditOpen,
  type WasteFileKind,
  type WasteListQuery,
  type WasteOptionsDto,
  type WastePageDto,
  type WasteRecordDto,
  type wasteRecordRequestSchema,
  wasteReference,
  type WasteSummaryDto,
  type WasteTotalDto,
} from '@hse/shared';
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, or, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { AuditAction } from '../../platform/audit-log';
import type { OpenedFile } from '../../platform/file-storage';
import { ActionContext, ActionDirectory, ActionEngine, withActionNumber } from '../action';
import { userSummaries } from '../identity';
import { type ProjectRow, withRecordNumber } from '../project';
import type { EnvironmentContext } from './environment-context';
import {
  WasteFileLimitError,
  WasteRecordLockedError,
  WasteRecordVoidedError,
  WasteTypeInactiveError,
} from './environment.errors';
import {
  wasteRecord,
  wasteRecordFile,
  type WasteRecordFileRow,
  type WasteRecordRow,
  type WasteTypeRow,
} from './environment.schema';
import { WasteTypeService } from './waste-type.service';

type RecordInput = z.output<typeof wasteRecordRequestSchema>;
type UpdateInput = z.output<typeof updateWasteRecordRequestSchema>;
type ActionInput = z.output<typeof recordActionRequestSchema>;

interface Scope {
  tenant: TenantCompany;
  project: ProjectRow;
  principal: Principal;
  granted: ReadonlySet<string>;
}
interface Loaded extends Scope {
  row: WasteRecordRow;
}

const NUMBER_INDEX = 'waste_record.project_id, waste_record.number';
/** O-293: hazardous, in force and without a disposal proof. */
export const PROOF_MISSING = sql`(${wasteRecord.hazardous} = 1 and ${wasteRecord.voidedAt} is null and not exists (select 1 from waste_record_file f where f.record_id = ${sql.raw('waste_record.id')} and f.kind = 'disposal_proof' and f.removed_at is null))`;

/** What a change looks like in history. */
const HISTORY_FIELDS = [
  'collectedOn',
  'typeId',
  'quantity',
  'unit',
  'collector',
  'vehiclePlate',
  'destination',
  'treatment',
  'documentNumber',
  'areaId',
  'locationId',
  'workZoneId',
  'note',
] as const;

type WasteFilters = Omit<WasteListQuery, 'offset' | 'limit'>;

/** The filters of the list; voided records are left out by `wasteRows`. */
function wasteConditions(
  query: WasteFilters,
  { company, projectId }: Pick<ListReader, 'company' | 'projectId'>,
): SQL[] {
  const filters: (SQL | undefined)[] = [];
  if (query.from) filters.push(gte(wasteRecord.collectedOn, query.from));
  if (query.to) filters.push(lte(wasteRecord.collectedOn, query.to));
  if (query.type) filters.push(eq(wasteRecord.typeId, query.type));
  if (query.hazardous !== undefined) filters.push(eq(wasteRecord.hazardous, query.hazardous));
  if (query.treatment) filters.push(eq(wasteRecord.treatment, query.treatment));
  if (query.proof) filters.push(PROOF_MISSING);
  if (query.search) {
    const number = recordNumberFor('waste', query.search);
    const text = searchCondition(wasteRecord.searchKey, query.search);
    filters.push(number === null ? text : or(eq(wasteRecord.number, number), text));
  }
  return [
    eq(wasteRecord.companyId, company.id),
    eq(wasteRecord.projectId, projectId),
    ...filters.filter((f): f is SQL => f !== undefined),
  ];
}

/** US-070: the waste records of the list, and their order. */
export function wasteRows(
  query: WasteFilters,
  reader: Pick<ListReader, 'company' | 'projectId'>,
): ListRows {
  return {
    where: and(
      ...wasteConditions(query, reader),
      query.voided ? undefined : isNull(wasteRecord.voidedAt),
    ),
    order: [desc(wasteRecord.collectedOn), desc(wasteRecord.number)],
  };
}

/** US-103 (O-291 – O-294): waste records of a project. */
export class WasteService {
  readonly types: WasteTypeService;

  constructor(readonly ctx: EnvironmentContext) {
    this.types = new WasteTypeService(ctx);
  }

  // ---- Access ----------------------------------------------------------------------------

  async scope(tenant: TenantCompany, project: ProjectRow, principal: Principal): Promise<Scope> {
    const granted = await this.ctx.deps.resolver.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    if (!granted.has('projects.waste.view')) throw new ForbiddenError();
    return { tenant, project, principal, granted };
  }

  async load(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
  ): Promise<Loaded> {
    const scope = await this.scope(tenant, project, principal);
    const row = await this.ctx.db
      .select()
      .from(wasteRecord)
      .where(
        and(
          eq(wasteRecord.companyId, tenant.id),
          eq(wasteRecord.projectId, project.id),
          eq(wasteRecord.id, id),
        ),
      )
      .get();
    if (!row) throw new NotFoundError();
    return { ...scope, row };
  }

  private mayRecord(granted: ReadonlySet<string>): boolean {
    return granted.has('projects.waste.record') || granted.has('projects.waste.manage');
  }

  /** For every change: the project, then the record's own state. */
  private assertWritable(loaded: Loaded): void {
    this.ctx.assertOpenProject(loaded.project);
    if (loaded.row.voidedAt) throw new WasteRecordVoidedError();
  }

  private isEditor({ granted, row, principal }: Loaded): boolean {
    return (
      granted.has('projects.waste.manage') ||
      (granted.has('projects.waste.record') && row.createdBy === principal.userId)
    );
  }

  // ---- Reading ---------------------------------------------------------------------------

  private summary(project: ProjectRow, row: WasteRecordRow, proofMissing: boolean): WasteSummaryDto {
    return {
      id: row.id,
      reference: wasteReference(project.code, row.number),
      collectedOn: row.collectedOn,
      typeNameEn: row.typeNameEn,
      typeNameAr: row.typeNameAr,
      hazardous: row.hazardous,
      quantity: row.quantity,
      unit: row.unit,
      collector: row.collector,
      destination: row.destination,
      treatment: row.treatment,
      proofMissing,
      voided: row.voidedAt !== null,
    };
  }

  private base(tenant: TenantCompany, project: ProjectRow): SQL[] {
    return [eq(wasteRecord.companyId, tenant.id), eq(wasteRecord.projectId, project.id)];
  }

  /** Per unit; quantities have at most three decimals, so the sums are rounded to that. */
  private async totals(conditions: readonly SQL[]): Promise<WasteTotalDto[]> {
    const rows = await this.ctx.db
      .select({ unit: wasteRecord.unit, quantity: sql<number>`sum(${wasteRecord.quantity})` })
      .from(wasteRecord)
      .where(and(...conditions, isNull(wasteRecord.voidedAt)))
      .groupBy(wasteRecord.unit)
      .all();
    return WASTE_UNITS.flatMap((unit) => {
      const row = rows.find((r) => r.unit === unit);
      return row ? [{ unit, quantity: Math.round(row.quantity * 1000) / 1000 }] : [];
    });
  }

  async list(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    query: WasteListQuery,
  ): Promise<WastePageDto> {
    const { granted } = await this.scope(tenant, project, principal);
    const base = this.base(tenant, project);
    const conditions = wasteConditions(query, { company: tenant, projectId: project.id });
    const { where, order } = wasteRows(query, { company: tenant, projectId: project.id });
    const [rows, total, totals, counts] = await Promise.all([
      this.ctx.db
        .select({ row: wasteRecord, proofMissing: sql<number>`${PROOF_MISSING}` })
        .from(wasteRecord)
        .where(where)
        .orderBy(...order)
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db.select({ n: sql<number>`count(*)` }).from(wasteRecord).where(where).get(),
      this.totals(conditions),
      this.ctx.db
        .select({
          all: sql<number>`count(*)`,
          proofMissing: sql<number>`coalesce(sum(${PROOF_MISSING}), 0)`,
        })
        .from(wasteRecord)
        .where(and(...base, isNull(wasteRecord.voidedAt)))
        .get(),
    ]);
    return {
      items: rows.map(({ row, proofMissing }) => this.summary(project, row, proofMissing === 1)),
      total: total?.n ?? 0,
      totals,
      counts: { all: counts?.all ?? 0, proofMissing: counts?.proofMissing ?? 0 },
      canRecord:
        this.mayRecord(granted) && ['mobilization', 'active', 'on_hold'].includes(project.status),
    };
  }

  /** The waste part of the Environment tab (US-105). */
  async overview(tenant: TenantCompany, project: ProjectRow, principal: Principal) {
    const page = await this.list(tenant, project, principal, {
      hazardous: undefined,
      voided: false,
      offset: 0,
      limit: 5,
    });
    const today = this.ctx.today(tenant);
    return {
      proofMissing: page.counts.proofMissing,
      monthTotals: await this.totals([
        ...this.base(tenant, project),
        gte(wasteRecord.collectedOn, `${today.slice(0, 7)}-01`),
        lte(wasteRecord.collectedOn, today),
      ]),
      items: page.items,
      canRecord: page.canRecord,
    };
  }

  async options(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
  ): Promise<WasteOptionsDto> {
    const { granted } = await this.scope(tenant, project, principal);
    const names = async (column: typeof wasteRecord.collector | typeof wasteRecord.destination) =>
      this.mayRecord(granted)
        ? (
            await this.ctx.db
              .selectDistinct({ value: column })
              .from(wasteRecord)
              .where(and(...this.base(tenant, project), isNotNull(column)))
              .orderBy(asc(column))
              .limit(50)
              .all()
          ).flatMap(({ value }) => (value ? [value] : []))
        : [];
    const [types, collectors, destinations] = await Promise.all([
      this.types.list(tenant.id),
      names(wasteRecord.collector),
      names(wasteRecord.destination),
    ]);
    return { types, collectors, destinations };
  }

  private fileRows(recordId: string): Promise<WasteRecordFileRow[]> {
    return this.ctx.db
      .select()
      .from(wasteRecordFile)
      .where(and(eq(wasteRecordFile.recordId, recordId), isNull(wasteRecordFile.removedAt)))
      .orderBy(asc(wasteRecordFile.createdAt))
      .all();
  }

  private async toDto(loaded: Loaded): Promise<WasteRecordDto> {
    const { tenant, project, principal, granted, row } = loaded;
    const files = await this.fileRows(row.id);
    const [stored, actions, people, places] = await Promise.all([
      Promise.all(files.map((file) => this.ctx.files.find(file.fileId, tenant.id))),
      new ActionDirectory(this.ctx.db, this.ctx.deps.resolver).actionsForSource(
        tenant.id,
        'environment',
        [row.id],
      ),
      userSummaries(this.ctx.db, [
        ...(row.createdBy ? [row.createdBy] : []),
        ...(row.voidedBy ? [row.voidedBy] : []),
        ...files.map((file) => file.createdBy),
      ]),
      this.ctx.places.resolveMany(
        tenant.id,
        project.id,
        [row.workZoneId ?? row.locationId ?? row.areaId].filter((id): id is string => id !== null),
      ),
    ]);
    const person = (id: string | null) => {
      const found = id ? people.get(id) : undefined;
      return id && found ? { id, name: found.fullName } : null;
    };
    const open =
      row.voidedAt === null && ['mobilization', 'active', 'on_hold'].includes(project.status);
    const now = this.ctx.now().getTime();
    const editable = open && this.isEditor(loaded) && wasteEditOpen(row.createdAt.getTime(), now);
    const placeId = row.workZoneId ?? row.locationId ?? row.areaId;
    return {
      ...this.summary(
        project,
        row,
        row.hazardous && row.voidedAt === null && !files.some((f) => f.kind === 'disposal_proof'),
      ),
      typeId: row.typeId,
      vehiclePlate: row.vehiclePlate,
      documentNumber: row.documentNumber,
      note: row.note,
      place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
      placeName: placeId ? (places.get(placeId)?.names.join(' › ') ?? null) : null,
      createdBy: person(row.createdBy),
      createdAt: row.createdAt.getTime(),
      voidReason: row.voidReason,
      voidedBy: person(row.voidedBy),
      voidedAt: row.voidedAt?.getTime() ?? null,
      files: files.flatMap((file, index) => {
        const found = stored[index];
        return found
          ? [
              {
                id: file.id,
                kind: file.kind,
                name: found.fileName,
                contentType: found.contentType,
                size: found.sizeBytes,
                addedBy: person(file.createdBy),
                addedAt: file.createdAt.getTime(),
                canRemove:
                  open &&
                  this.mayRecord(granted) &&
                  file.createdBy === principal.userId &&
                  wasteEditOpen(file.createdAt.getTime(), now),
              },
            ]
          : [];
      }),
      actions: actions
        .filter((action) => !action.voided)
        .map((action) => ({
          id: action.id,
          reference: `${project.code}-ACT-${String(action.number).padStart(4, '0')}`,
          title: action.title,
          status: action.status,
          href: `/projects/${project.id}/actions/${action.id}`,
        })),
      can: {
        edit: editable,
        addFiles: open && this.mayRecord(granted) && files.length < WASTE_LIMITS.filesMax,
        void: open && granted.has('projects.waste.manage'),
        raiseActions: open && project.status !== 'on_hold' && granted.has('projects.actions.create'),
      },
      version: row.version,
    };
  }

  async detail(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
  ): Promise<WasteRecordDto> {
    return this.toDto(await this.load(tenant, project, principal, id));
  }

  // ---- Writing ---------------------------------------------------------------------------

  private async values(scope: Scope, input: RecordInput, current: WasteRecordRow | null) {
    const { tenant, project } = scope;
    const today = this.ctx.today(tenant);
    // A date already accepted stays valid while the record can be edited.
    const dateIssue =
      input.collectedOn === current?.collectedOn ? null : wasteDateIssue(input.collectedOn, today);
    if (dateIssue) throw new ValidationError([{ path: 'collectedOn', message: dateIssue }]);
    let type: Pick<WasteTypeRow, 'id' | 'nameEn' | 'nameAr' | 'hazardous'>;
    if (current?.typeId === input.typeId) {
      type = {
        id: current.typeId,
        nameEn: current.typeNameEn,
        nameAr: current.typeNameAr,
        hazardous: current.hazardous,
      };
    } else {
      const found = await this.types.find(tenant.id, input.typeId);
      if (!found) throw new ValidationError([{ path: 'typeId', message: 'invalid' }]);
      if (found.status === 'retired') throw new WasteTypeInactiveError();
      type = found;
    }
    if (type.hazardous) {
      const missing = missingHazardousFields(input);
      if (missing.length > 0)
        throw new ValidationError(missing.map((path) => ({ path, message: 'required' })));
    }
    const place = input.place ?? {};
    const issues = await this.ctx.places.validateSelection(tenant.id, project.id, place, {
      allowInactiveIds: current
        ? [current.areaId, current.locationId, current.workZoneId].filter(
            (id): id is string => id !== null,
          )
        : [],
    });
    if (issues.length > 0)
      throw new ValidationError(issues.map((i) => ({ ...i, path: `place.${i.path}` })));
    return {
      collectedOn: input.collectedOn,
      typeId: type.id,
      typeNameEn: type.nameEn,
      typeNameAr: type.nameAr,
      hazardous: type.hazardous,
      quantity: input.quantity,
      unit: input.unit,
      collector: input.collector ?? null,
      vehiclePlate: input.vehiclePlate ?? null,
      destination: input.destination ?? null,
      treatment: input.treatment,
      documentNumber: input.documentNumber ?? null,
      searchKey: normalizeSearchText(
        [input.collector, input.destination, input.documentNumber].filter(Boolean).join(' '),
      ),
      areaId: place.areaId ?? null,
      locationId: place.locationId ?? null,
      workZoneId: place.workZoneId ?? null,
      note: input.note ?? null,
    };
  }

  private record(
    loaded: Pick<Loaded, 'project' | 'principal' | 'row'>,
    action: Extract<ActivityAction, `waste_record.${string}`> & AuditAction,
    details: {
      oldValue?: Record<string, unknown>;
      newValue?: Record<string, unknown>;
      changes?: ActivityChanges;
      snapshot?: ActivitySnapshot;
    } = {},
  ): Statement[] {
    const { project, principal, row } = loaded;
    const reference = wasteReference(project.code, row.number);
    return [
      this.ctx.audit.entry({
        action,
        actorUserId: principal.userId,
        companyId: row.companyId,
        projectId: row.projectId,
        entityType: 'waste_record',
        entityId: row.id,
        oldValue: details.oldValue ?? null,
        newValue: { reference, ...(details.newValue ?? {}) },
      }),
      this.ctx.activity.entry({
        action,
        companyId: row.companyId,
        projectId: null,
        entityType: 'waste_record',
        entityId: row.id,
        actorUserId: principal.userId,
        changes: details.changes ?? null,
        snapshot: {
          projectCode: project.code,
          originProjectId: project.id,
          wasteReference: reference,
          ...(details.snapshot ?? {}),
        },
      }),
    ];
  }

  /** Fails the batch when someone was faster, then the next version. */
  private bump(row: WasteRecordRow, by: string, values: Partial<WasteRecordRow> = {}): Statement[] {
    return [
      this.ctx.db
        .select({
          ok: sql<number>`case when ${wasteRecord.version} = ${row.version} then 1 else json('waste record changed') end`,
        })
        .from(wasteRecord)
        .where(eq(wasteRecord.id, row.id)),
      this.ctx.db
        .update(wasteRecord)
        .set({ ...values, version: row.version + 1, updatedAt: this.ctx.now(), updatedBy: by })
        .where(eq(wasteRecord.id, row.id)),
    ];
  }

  private assertVersion(row: WasteRecordRow, version: number): void {
    if (row.version !== version)
      throw new ConflictError('Someone else changed this record. Reload to see the latest version.');
  }

  async create(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    input: RecordInput,
  ): Promise<WasteRecordDto> {
    const scope = await this.scope(tenant, project, principal);
    if (!this.mayRecord(scope.granted)) throw new ForbiddenError();
    this.ctx.assertOpenProject(project);
    await this.types.list(tenant.id);
    const values = await this.values(scope, input, null);
    const id = generateId();
    const now = this.ctx.now();
    await withRecordNumber(NUMBER_INDEX, async () => {
      const number = await this.ctx.numbers.peek(project.id, 'waste');
      const row: WasteRecordRow = {
        id,
        companyId: tenant.id,
        projectId: project.id,
        number,
        ...values,
        voidedAt: null,
        voidedBy: null,
        voidReason: null,
        version: 1,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      };
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.numbers.claim(project.id, 'waste', number),
          this.ctx.db.insert(wasteRecord).values(row),
          ...this.record({ ...scope, row }, 'waste_record.created', { newValue: input }),
        )
        .commit();
    });
    return this.detail(tenant, project, principal, id);
  }

  async update(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
    input: UpdateInput,
  ): Promise<WasteRecordDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (!this.isEditor(loaded)) throw new ForbiddenError();
    this.assertWritable(loaded);
    const { row } = loaded;
    if (!wasteEditOpen(row.createdAt.getTime(), this.ctx.now().getTime()))
      throw new WasteRecordLockedError();
    this.assertVersion(row, input.version);
    const values = await this.values(loaded, input, row);
    const changed = HISTORY_FIELDS.filter((field) => values[field] !== row[field]);
    if (changed.length === 0) return this.toDto(loaded);
    const before = Object.fromEntries(changed.map((field) => [field, row[field]]));
    const after = Object.fromEntries(changed.map((field) => [field, values[field]]));
    await this.ctx.commit(
      ...this.bump(row, principal.userId, values),
      ...this.record(loaded, 'waste_record.updated', {
        oldValue: before,
        newValue: after,
        changes: { before, after },
      }),
    );
    return this.detail(tenant, project, principal, id);
  }

  async void(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
    input: { version: number; reason: string },
  ): Promise<WasteRecordDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (!loaded.granted.has('projects.waste.manage')) throw new ForbiddenError();
    this.assertWritable(loaded);
    this.assertVersion(loaded.row, input.version);
    await this.ctx.commit(
      ...this.bump(loaded.row, principal.userId, {
        voidedAt: this.ctx.now(),
        voidedBy: principal.userId,
        voidReason: input.reason,
      }),
      ...this.record(loaded, 'waste_record.voided', {
        newValue: { reason: input.reason },
        snapshot: { reason: input.reason },
      }),
    );
    return this.detail(tenant, project, principal, id);
  }

  // ---- Files -----------------------------------------------------------------------------

  async addFile(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
    file: File,
    kind: WasteFileKind,
  ): Promise<WasteRecordDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (!this.mayRecord(loaded.granted)) throw new ForbiddenError();
    this.assertWritable(loaded);
    if ((await this.fileRows(id)).length >= WASTE_LIMITS.filesMax) throw new WasteFileLimitError();
    const stored = await this.ctx.files.store({
      companyId: tenant.id,
      category: 'waste_file',
      uploadedBy: principal.userId,
      file,
      beforeWrite: this.ctx.storageCheck(tenant.id),
    });
    await this.ctx.commit(
      stored.statement,
      ...this.bump(loaded.row, principal.userId),
      this.ctx.db.insert(wasteRecordFile).values({
        id: generateId(),
        companyId: tenant.id,
        recordId: id,
        fileId: stored.row.id,
        kind,
        removedAt: null,
        removedBy: null,
        createdAt: this.ctx.now(),
        createdBy: principal.userId,
      }),
      ...this.record(loaded, 'waste_record.file_added', {
        newValue: { kind, size: stored.row.sizeBytes, type: stored.row.contentType },
        snapshot: { fileName: stored.row.fileName },
      }),
    );
    return this.detail(tenant, project, principal, id);
  }

  async removeFile(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
    fileId: string,
  ): Promise<WasteRecordDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertWritable(loaded);
    const file = (await this.fileRows(id)).find((f) => f.id === fileId);
    if (!file) throw new NotFoundError();
    if (!this.mayRecord(loaded.granted) || file.createdBy !== principal.userId)
      throw new ForbiddenError();
    if (!wasteEditOpen(file.createdAt.getTime(), this.ctx.now().getTime()))
      throw new WasteRecordLockedError();
    await this.ctx.commit(
      ...this.bump(loaded.row, principal.userId),
      this.ctx.db
        .update(wasteRecordFile)
        .set({ removedAt: this.ctx.now(), removedBy: principal.userId })
        .where(eq(wasteRecordFile.id, fileId)),
      ...this.record(loaded, 'waste_record.file_removed', {
        oldValue: { fileId: file.fileId, kind: file.kind },
      }),
    );
    return this.detail(tenant, project, principal, id);
  }

  async openFile(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
    fileId: string,
  ): Promise<OpenedFile | null> {
    await this.load(tenant, project, principal, id);
    const file = (await this.fileRows(id)).find((f) => f.id === fileId);
    return file ? this.ctx.files.open(file.fileId, tenant.id) : null;
  }

  // ---- Actions (T-57, T-143) ---------------------------------------------------------------

  async raiseAction(
    tenant: TenantCompany,
    project: ProjectRow,
    principal: Principal,
    id: string,
    input: ActionInput,
  ): Promise<WasteRecordDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (!loaded.granted.has('projects.actions.create')) throw new ForbiddenError();
    this.assertWritable(loaded);
    const { row } = loaded;
    const engine = new ActionEngine(new ActionContext(this.ctx.deps));
    await withActionNumber(async () => {
      const prepared = await engine.prepare({
        tenant,
        project: { id: project.id, code: project.code, status: project.status },
        source: {
          module: 'environment',
          recordId: row.id,
          label: wasteLabel(project.code, row),
          topic: 'environment',
        },
        type: 'corrective',
        priority: input.priority,
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        dueOn: input.dueOn,
        place: { areaId: row.areaId, locationId: row.locationId, workZoneId: row.workZoneId },
        createdBy: principal.userId,
      });
      await new UnitOfWork(this.ctx.db)
        .add(
          ...prepared.statements,
          ...this.record(loaded, 'waste_record.action_raised', {
            newValue: { action: prepared.reference },
            snapshot: { actionReference: prepared.reference },
          }),
        )
        .commit();
    });
    return this.detail(tenant, project, principal, id);
  }
}

/** "RMX-02-WST-0008 · Used oil and lubricants". */
export function wasteLabel(
  projectCode: string,
  row: Pick<WasteRecordRow, 'number' | 'typeNameEn' | 'typeNameAr'>,
): string {
  return `${wasteReference(projectCode, row.number)} · ${row.typeNameEn ?? row.typeNameAr ?? ''}`;
}
