import {
  addIsoDays,
  type ActivityAction,
  deviceLabel,
  generateId,
  type MyPpeDto,
  normalizeSearchText,
  PPE_LIMITS,
  PPE_ONE_SIZE,
  type PpeAccessDto,
  type PpeAdjustmentRequest,
  type PpeCountsDto,
  ppeDateInRange,
  ppeDaysLeft,
  ppeDefaultExpiry,
  type PpeIssueDto,
  type PpeIssueListQuery,
  type PpeIssuePageDto,
  type PpeIssueRequest,
  type PpeIssueResultDto,
  ppeIssueState,
  type PpeMovementDto,
  type PpeMovementKind,
  type PpeReceiptRequest,
  type PpeReplaceRequest,
  type PpeReturnRequest,
  type PpeStockDto,
  type PpeWorkerChainDto,
  type PpeWorkerPageDto,
  type PpeWorkerRowDto,
  type PpeWriteOffRequest,
  zonedIsoDate,
} from '@hse/shared';
import { and, asc, desc, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { ActivityService } from '../../platform/activity';
import { type AuditAction, AuditLogService } from '../../platform/audit-log';
import { FileStorageService, type OpenedFile } from '../../platform/file-storage';
import { NotificationService } from '../../platform/notification';
import { assertSignatureImage } from '../../platform/signature/signature-image';
import { type PermissionResolver, ProjectAudience, userSummaries, WorkforceUserLinks } from '../identity';
import { ProjectArchivedError, ProjectDirectory } from '../project';
import { PlanLimitService, SubscriptionService } from '../subscription';
import { type WorkforcePersonFacts, WorkforceDirectory } from '../workforce';
import { PpeCatalogueService } from './catalogue.service';
import {
  PpeDateError,
  PpeIssueClosedError,
  PpeItemInactiveError,
  PpeLimitError,
  PpeNotReusableError,
  PpeOutOfStockError,
  PpeSizeRequiredError,
  PpeWorkerNotActiveError,
  PpeWorkerNotOnProjectError,
  ProjectNotAcceptingError,
} from './ppe.errors';
import {
  ppeCategory,
  ppeFile,
  ppeIssue,
  type PpeIssueRow,
  ppeItem,
  type PpeItemRow,
  ppeStock,
  ppeStockMovement,
  type PpeStockRow,
} from './ppe.schema';

export interface PpeDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  bucket?: R2Bucket;
  resolver: PermissionResolver;
}

export interface PpeProject {
  id: string;
  code: string;
  status: string;
}

/** O-53, PLT-38: receipts and issues need an accepting project; returns also run On Hold. */
const ACCEPTING = ['mobilization', 'active'];
const OPEN = ['mobilization', 'active', 'on_hold'];
const GUARD = 'malformed JSON';

function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}


/** PLT-38, US-091 – US-094. */
export class PpeService {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly audience: ProjectAudience;
  readonly catalogue: PpeCatalogueService;

  constructor(readonly deps: PpeDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.notifications = new NotificationService(deps.db, deps.clock);
    this.audience = new ProjectAudience(deps.db, deps.clock);
    this.catalogue = new PpeCatalogueService(deps.db, this.audit, deps.clock);
  }

  get db(): Database {
    return this.deps.db;
  }

  private get files(): FileStorageService {
    if (!this.deps.bucket) throw new Error('File storage is not available here');
    return new FileStorageService(this.deps.db, this.deps.bucket, this.deps.clock);
  }

  private storageCheck(companyId: string): (sizeBytes: number) => Promise<void> {
    return async (sizeBytes) =>
      new PlanLimitService(new SubscriptionService(this.deps.db, this.deps.clock)).assertCanAdd(
        companyId,
        'storage',
        await this.files.usedBytes(companyId),
        sizeBytes,
      );
  }

  private today(tenant: Pick<TenantCompany, 'timeZone'>): string {
    return zonedIsoDate(this.deps.clock(), tenant.timeZone);
  }

  // ---- Access ----------------------------------------------------------------------------

  async access(principal: Principal, companyId: string, projectId: string): Promise<PpeAccessDto> {
    const granted = await this.deps.resolver.projectPermissions(principal.userId, companyId, projectId);
    return {
      view: granted.has('projects.ppe.view'),
      issue: granted.has('projects.ppe.issue'),
      stock: granted.has('projects.ppe.stock'),
    };
  }

  private async require(
    principal: Principal,
    tenant: TenantCompany,
    project: PpeProject,
    need: keyof PpeAccessDto,
  ): Promise<PpeAccessDto> {
    const access = await this.access(principal, tenant.id, project.id);
    if (!access[need]) throw new ForbiddenError();
    return access;
  }

  private assertProject(project: PpeProject, mode: 'accepting' | 'open'): void {
    if (project.status === 'archived') throw new ProjectArchivedError();
    if (!(mode === 'accepting' ? ACCEPTING : OPEN).includes(project.status)) throw new ProjectNotAcceptingError(project.status);
  }

  private assertDate(tenant: TenantCompany, date: string, notBefore?: string): void {
    if (!ppeDateInRange(date, this.today(tenant)) || (notBefore !== undefined && date < notBefore))
      throw new PpeDateError(PPE_LIMITS.backDateDays);
  }

  // ---- Commit helpers --------------------------------------------------------------------

  private async commit(statements: Statement[], stock?: () => Promise<number>): Promise<void> {
    try {
      await new UnitOfWork(this.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('CHECK constraint') || text.includes('ppe_stock_on_hand_check'))
        throw new PpeOutOfStockError(stock ? await stock() : 0);
      if (text.includes('read-only')) throw new PpeIssueClosedError('closed');
      if (text.includes(GUARD)) throw new ConflictError('Someone else changed this issue. Reload to see the latest version.');
      throw error;
    }
  }

  private issueGuard(row: PpeIssueRow): Statement {
    return this.db
      .select({
        ok: sql<number>`case when ${ppeIssue.version} = ${row.version} and ${ppeIssue.status} = 'issued' then 1 else json('issue changed') end`,
      })
      .from(ppeIssue)
      .where(eq(ppeIssue.id, row.id));
  }

  private issueUpdate(row: PpeIssueRow, principal: Principal, next: Partial<PpeIssueRow>): Statement {
    return this.db
      .update(ppeIssue)
      .set({ ...next, version: row.version + 1, updatedAt: new Date(this.deps.clock()), updatedBy: principal.userId })
      .where(and(eq(ppeIssue.id, row.id), eq(ppeIssue.version, row.version), eq(ppeIssue.status, 'issued')));
  }

  private record(
    principal: Principal | null,
    project: PpeProject,
    details: {
      audit: AuditAction;
      activity?: ActivityAction;
      entityType: 'ppe_issue' | 'ppe_stock';
      entityId: string;
      companyId: string;
      oldValue?: Record<string, unknown> | null;
      newValue?: Record<string, unknown> | null;
      snapshot?: Record<string, string | number | boolean | null>;
    },
  ): Statement[] {
    const statements: Statement[] = [
      this.audit.entry({
        action: details.audit,
        actorUserId: principal?.userId ?? null,
        companyId: details.companyId,
        projectId: project.id,
        entityType: details.entityType,
        entityId: details.entityId,
        oldValue: details.oldValue ?? null,
        newValue: details.newValue ?? null,
      }),
    ];
    if (details.activity)
      statements.push(
        this.activity.entry({
          action: details.activity,
          companyId: details.companyId,
          projectId: project.id,
          entityType: details.entityType,
          entityId: details.entityId,
          actorUserId: principal?.userId ?? null,
          changes: null,
          snapshot: { projectCode: project.code, ...(details.snapshot ?? {}) },
        }),
      );
    return statements;
  }

  // ---- Stock (US-091, T-122, T-123) ------------------------------------------------------

  private async stockRow(companyId: string, projectId: string, itemId: string, size: string): Promise<PpeStockRow | undefined> {
    return this.db
      .select()
      .from(ppeStock)
      .where(
        and(
          eq(ppeStock.companyId, companyId),
          eq(ppeStock.projectId, projectId),
          eq(ppeStock.itemId, itemId),
          eq(ppeStock.size, size),
        ),
      )
      .get();
  }

  private async stockById(companyId: string, projectId: string, id: string): Promise<PpeStockRow> {
    const row = await this.db
      .select()
      .from(ppeStock)
      .where(and(eq(ppeStock.companyId, companyId), eq(ppeStock.projectId, projectId), eq(ppeStock.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  private onHandOf(stockId: string): () => Promise<number> {
    return async () =>
      (await this.db.select({ onHand: ppeStock.onHand }).from(ppeStock).where(eq(ppeStock.id, stockId)).get())?.onHand ?? 0;
  }

  /** The item's size: required and checked for sized items, `''` for one-size items. */
  private sizeOf(item: PpeItemRow, size: string | undefined): string {
    if (item.sizes.length === 0) return PPE_ONE_SIZE;
    const value = (size ?? '').trim();
    if (!value) throw new PpeSizeRequiredError();
    if (!item.sizes.includes(value)) throw new ValidationError([{ path: 'size', message: 'notInItem' }]);
    return value;
  }

  /**
   * A ledger movement and the on-hand change in one unit of work (T-123). The CHECK constraint
   * refuses on hand below zero; low-stock notices are sent once per crossing (O-258).
   */
  private async movement(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    stock: PpeStockRow,
    item: PpeItemRow,
    input: {
      kind: PpeMovementKind;
      quantity: number;
      reason?: string | null;
      reference?: string | null;
      occurredOn: string;
      issueId?: string | null;
    },
  ): Promise<{ statements: Statement[]; movementId: string }> {
    const after = stock.onHand + input.quantity;
    const crossesLow = input.quantity < 0 && stock.threshold > 0 && after <= stock.threshold && !stock.lowNotified;
    const rearm = input.quantity > 0 && stock.lowNotified && after > stock.threshold;
    const movementId = generateId();
    const now = new Date(this.deps.clock());
    const statements: Statement[] = [
      this.db.insert(ppeStockMovement).values({
        id: movementId,
        companyId: tenant.id,
        projectId: project.id,
        stockId: stock.id,
        kind: input.kind,
        quantity: input.quantity,
        reason: input.reason ?? null,
        reference: input.reference ?? null,
        occurredOn: input.occurredOn,
        issueId: input.issueId ?? null,
        createdAt: now,
        createdBy: principal.userId,
      }),
      this.db
        .update(ppeStock)
        .set({
          onHand: sql`${ppeStock.onHand} + ${input.quantity}`,
          ...(crossesLow ? { lowNotified: true } : rearm ? { lowNotified: false } : {}),
          updatedAt: now,
          updatedBy: principal.userId,
        })
        .where(eq(ppeStock.id, stock.id)),
    ];
    if (crossesLow) {
      const recipients = await this.audience.projectPermissionHolders(
        tenant.id,
        project.id,
        'projects.ppe.stock',
        this.deps.resolver,
      );
      statements.push(
        ...this.notifications.entries({
          type: 'ppe.low_stock',
          companyId: tenant.id,
          projectId: project.id,
          entityType: 'ppe_stock',
          entityId: stock.id,
          actorUserId: null,
          params: {
            projectCode: project.code,
            itemNameEn: item.nameEn,
            itemNameAr: item.nameAr,
            size: stock.size,
            onHand: after,
          },
          recipients,
        }),
      );
    }
    // Keep the in-memory row current for several movements on one row in one request.
    stock.onHand = after;
    if (crossesLow) stock.lowNotified = true;
    if (rearm) stock.lowNotified = false;
    return { statements, movementId };
  }

  async stock(tenant: TenantCompany, project: PpeProject, principal: Principal): Promise<PpeStockDto[]> {
    await this.require(principal, tenant, project, 'view');
    const rows = await this.db
      .select({ stock: ppeStock, item: ppeItem })
      .from(ppeStock)
      .innerJoin(ppeItem, eq(ppeItem.id, ppeStock.itemId))
      .innerJoin(ppeCategory, eq(ppeCategory.id, ppeItem.categoryId))
      .where(and(eq(ppeStock.companyId, tenant.id), eq(ppeStock.projectId, project.id)))
      .orderBy(asc(ppeCategory.position), asc(ppeItem.nameKeyEn), asc(ppeStock.size))
      .all();
    return rows.map(({ stock, item }) => this.stockDto(stock, item));
  }

  private stockDto(stock: PpeStockRow, item: PpeItemRow): PpeStockDto {
    return {
      id: stock.id,
      itemId: item.id,
      itemNameEn: item.nameEn,
      itemNameAr: item.nameAr,
      categoryId: item.categoryId,
      size: stock.size,
      onHand: stock.onHand,
      threshold: stock.threshold,
      low: stock.threshold > 0 && stock.onHand <= stock.threshold,
    };
  }

  async movements(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    stockId: string,
  ): Promise<PpeMovementDto[]> {
    await this.require(principal, tenant, project, 'view');
    await this.stockById(tenant.id, project.id, stockId);
    const rows = await this.db
      .select({ movement: ppeStockMovement, workerId: ppeIssue.workforceMemberId })
      .from(ppeStockMovement)
      .leftJoin(ppeIssue, eq(ppeIssue.id, ppeStockMovement.issueId))
      .where(eq(ppeStockMovement.stockId, stockId))
      .orderBy(desc(ppeStockMovement.createdAt))
      .limit(200)
      .all();
    const users = await userSummaries(
      this.db,
      rows.flatMap((r) => (r.movement.createdBy ? [r.movement.createdBy] : [])),
    );
    const workers = await new WorkforceDirectory(this.db).facts(
      tenant.id,
      project.id,
      [...new Set(rows.flatMap((r) => (r.workerId ? [r.workerId] : [])))],
      this.today(tenant),
    );
    return rows.map(({ movement, workerId }) => {
      const by = movement.createdBy ? users.get(movement.createdBy) : undefined;
      return {
        id: movement.id,
        kind: movement.kind,
        quantity: movement.quantity,
        reason: movement.reason,
        reference: movement.reference,
        occurredOn: movement.occurredOn,
        workerName: workerId ? (workers.get(workerId)?.fullName ?? null) : null,
        by: by && movement.createdBy ? { id: movement.createdBy, name: by.fullName } : null,
        at: movement.createdAt.getTime(),
      };
    });
  }

  async receive(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    input: PpeReceiptRequest,
  ): Promise<PpeStockDto & { movementId: string }> {
    await this.require(principal, tenant, project, 'stock');
    this.assertProject(project, 'accepting');
    this.assertDate(tenant, input.receivedOn);
    const item = await this.catalogue.item(tenant.id, input.itemId);
    if (item.status !== 'active') throw new PpeItemInactiveError();
    const size = this.sizeOf(item, input.size);
    let stock = await this.stockRow(tenant.id, project.id, item.id, size);
    const statements: Statement[] = [];
    if (!stock) {
      const now = new Date(this.deps.clock());
      stock = {
        id: generateId(),
        companyId: tenant.id,
        projectId: project.id,
        itemId: item.id,
        size,
        onHand: 0,
        threshold: 0,
        lowNotified: false,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      };
      statements.push(this.db.insert(ppeStock).values(stock));
    }
    const { statements: moved, movementId } = await this.movement(tenant, project, principal, stock, item, {
      kind: 'received',
      quantity: input.quantity,
      reference: input.reference ?? null,
      reason: input.note ?? null,
      occurredOn: input.receivedOn,
    });
    try {
      await this.commit([
        ...statements,
        ...moved,
        ...this.record(principal, project, {
          audit: 'ppe.stock_received',
          activity: 'ppe.stock_received',
          entityType: 'ppe_stock',
          entityId: stock.id,
          companyId: tenant.id,
          newValue: { item: item.nameEn, size, quantity: input.quantity, reference: input.reference ?? null },
          snapshot: { itemNameEn: item.nameEn, itemNameAr: item.nameAr, size, quantity: input.quantity },
        }),
      ]);
    } catch (error) {
      // A concurrent first receipt created the row: try once more against it.
      if (statements.length > 0 && errorText(error).includes('UNIQUE')) return this.receive(tenant, project, principal, input);
      throw error;
    }
    return { ...this.stockDto(await this.stockById(tenant.id, project.id, stock.id), item), movementId };
  }

  async adjust(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    input: PpeAdjustmentRequest | (PpeWriteOffRequest & { writeOff: true }),
  ): Promise<PpeStockDto> {
    await this.require(principal, tenant, project, 'stock');
    this.assertProject(project, 'open');
    const stock = await this.stockById(tenant.id, project.id, input.stockId);
    const item = await this.catalogue.item(tenant.id, stock.itemId);
    const writeOff = 'writeOff' in input;
    const quantity = writeOff ? -input.quantity : input.quantity;
    if (stock.onHand + quantity < 0) throw new PpeOutOfStockError(stock.onHand);
    const reason = writeOff ? [input.reason, input.note].filter(Boolean).join(': ') : input.reason;
    if (writeOff && input.reason === 'other' && !input.note) throw new ValidationError([{ path: 'note', message: 'required' }]);
    const { statements } = await this.movement(tenant, project, principal, stock, item, {
      kind: writeOff ? 'written_off' : 'adjusted',
      quantity,
      reason,
      occurredOn: this.today(tenant),
    });
    await this.commit(
      [
        ...statements,
        ...this.record(principal, project, {
          audit: writeOff ? 'ppe.stock_written_off' : 'ppe.stock_adjusted',
          activity: writeOff ? 'ppe.stock_written_off' : 'ppe.stock_adjusted',
          entityType: 'ppe_stock',
          entityId: stock.id,
          companyId: tenant.id,
          newValue: { quantity, reason },
          snapshot: { itemNameEn: item.nameEn, itemNameAr: item.nameAr, size: stock.size, quantity },
        }),
      ],
      this.onHandOf(stock.id),
    );
    return this.stockDto(await this.stockById(tenant.id, project.id, stock.id), item);
  }

  async setThreshold(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    stockId: string,
    threshold: number,
  ): Promise<PpeStockDto> {
    await this.require(principal, tenant, project, 'stock');
    this.assertProject(project, 'open');
    const stock = await this.stockById(tenant.id, project.id, stockId);
    const item = await this.catalogue.item(tenant.id, stock.itemId);
    await this.commit([
      this.db
        .update(ppeStock)
        .set({
          threshold,
          // Re-armed whenever the threshold changes; already low stays notified to avoid noise.
          lowNotified: threshold > 0 && stock.onHand <= threshold ? stock.lowNotified : false,
          updatedAt: new Date(this.deps.clock()),
          updatedBy: principal.userId,
        })
        .where(eq(ppeStock.id, stockId)),
      ...this.record(principal, project, {
        audit: 'ppe.threshold_changed',
        entityType: 'ppe_stock',
        entityId: stockId,
        companyId: tenant.id,
        oldValue: { threshold: stock.threshold },
        newValue: { threshold },
      }),
    ]);
    return this.stockDto(await this.stockById(tenant.id, project.id, stockId), item);
  }

  async addReceiptFile(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    movementId: string,
    upload: File,
  ): Promise<{ count: number }> {
    await this.require(principal, tenant, project, 'stock');
    this.assertProject(project, 'open');
    const movement = await this.db
      .select()
      .from(ppeStockMovement)
      .where(
        and(
          eq(ppeStockMovement.companyId, tenant.id),
          eq(ppeStockMovement.projectId, project.id),
          eq(ppeStockMovement.id, movementId),
          eq(ppeStockMovement.kind, 'received'),
        ),
      )
      .get();
    if (!movement) throw new NotFoundError();
    return this.attach(tenant, project, principal, 'receipt', movementId, upload, PPE_LIMITS.filesPerReceiptMax);
  }

  private async attach(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    ownerKind: 'issue' | 'return' | 'receipt',
    ownerId: string,
    upload: File,
    max: number,
  ): Promise<{ count: number }> {
    const existing = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(ppeFile)
      .where(and(eq(ppeFile.ownerKind, ownerKind), eq(ppeFile.ownerId, ownerId)))
      .get();
    const count = existing?.n ?? 0;
    if (count >= max) throw new PpeLimitError(max);
    const stored = await this.files.store({
      companyId: tenant.id,
      category: 'ppe_file',
      uploadedBy: principal.userId,
      file: upload,
      beforeWrite: this.storageCheck(tenant.id),
    });
    await this.commit([
      stored.statement,
      this.db.insert(ppeFile).values({
        id: generateId(),
        companyId: tenant.id,
        projectId: project.id,
        ownerKind,
        ownerId,
        fileId: stored.row.id,
        createdAt: new Date(this.deps.clock()),
        createdBy: principal.userId,
      }),
      this.audit.entry({
        action: 'ppe.file_added',
        actorUserId: principal.userId,
        companyId: tenant.id,
        projectId: project.id,
        entityType: ownerKind === 'receipt' ? 'ppe_stock_movement' : 'ppe_issue',
        entityId: ownerId,
        newValue: { kind: ownerKind, size: stored.row.sizeBytes },
      }),
    ]);
    return { count: count + 1 };
  }

  // ---- Issue views -----------------------------------------------------------------------

  async issueRow(companyId: string, projectId: string, id: string): Promise<PpeIssueRow> {
    const row = await this.db
      .select()
      .from(ppeIssue)
      .where(and(eq(ppeIssue.companyId, companyId), eq(ppeIssue.projectId, projectId), eq(ppeIssue.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async issueDtos(
    tenant: TenantCompany,
    rows: readonly PpeIssueRow[],
    today = this.today(tenant),
  ): Promise<PpeIssueDto[]> {
    if (rows.length === 0) return [];
    const items = await this.catalogue.itemsByIds(
      tenant.id,
      rows.map((r) => r.itemId),
    );
    const directory = new WorkforceDirectory(this.db);
    const workers = new Map<string, WorkforcePersonFacts>();
    for (const projectId of new Set(rows.map((r) => r.projectId))) {
      const ids = [...new Set(rows.filter((r) => r.projectId === projectId).map((r) => r.workforceMemberId))];
      for (const [id, f] of await directory.facts(tenant.id, projectId, ids, today)) workers.set(id, f);
    }
    const users = await userSummaries(
      this.db,
      rows.flatMap((r) => [r.issuedBy, ...(r.closedBy ? [r.closedBy] : [])]),
    );
    const replacements = await this.db
      .select({ id: ppeIssue.id, replacesId: ppeIssue.replacesId })
      .from(ppeIssue)
      .where(
        inArray(
          ppeIssue.replacesId,
          rows.map((r) => r.id),
        ),
      )
      .all();
    const replacedBy = new Map(replacements.map((r) => [r.replacesId, r.id]));
    const person = (id: string | null) => {
      const u = id ? users.get(id) : undefined;
      return u && id ? { id, name: u.fullName } : null;
    };
    return rows.map((row) => {
      const item = items.get(row.itemId);
      const worker = workers.get(row.workforceMemberId);
      return {
        id: row.id,
        projectId: row.projectId,
        workforceMemberId: row.workforceMemberId,
        workerName: worker?.fullName ?? '',
        workerAltName: worker?.altName ?? null,
        employeeId: worker?.employeeId ?? null,
        itemId: row.itemId,
        itemNameEn: item?.nameEn ?? '',
        itemNameAr: item?.nameAr ?? '',
        categoryId: item?.categoryId ?? '',
        size: row.size,
        quantity: row.quantity,
        issuedOn: row.issuedOn,
        expiresOn: row.expiresOn,
        serial: row.serial,
        note: row.note,
        status: row.status,
        state: ppeIssueState(row, item?.noticeDays ?? PPE_LIMITS.noticeDaysDefault, today),
        daysLeft: row.expiresOn && row.status === 'issued' ? ppeDaysLeft(row.expiresOn, today) : null,
        receiptMethod: row.receiptMethod,
        receiptImageUrl:
          row.receiptMethod === 'signed' && row.receiptFileId
            ? `/projects/${row.projectId}/ppe/issues/${row.id}/receipt`
            : null,
        returnedOn: row.returnedOn,
        returnCondition: row.returnCondition,
        returnNote: row.returnNote,
        replacedReason: row.replacedReason,
        replacedNote: row.replacedNote,
        voidReason: row.voidReason,
        replacesId: row.replacesId,
        replacedById: replacedBy.get(row.id) ?? null,
        splitFromId: row.splitFromId,
        reusable: item?.reusable ?? false,
        issuedBy: person(row.issuedBy),
        closedBy: person(row.closedBy),
        closedAt: row.closedAt?.getTime() ?? null,
        createdAt: row.createdAt.getTime(),
        version: row.version,
      };
    });
  }

  private expiryCondition(state: 'in_use' | 'expiring' | 'expired', today: string): SQL {
    switch (state) {
      case 'expired':
        return sql`${ppeIssue.status} = 'issued' and ${ppeIssue.expiresOn} is not null and ${ppeIssue.expiresOn} <= ${today}`;
      case 'expiring':
        // O-260: "Expiring within 30 days" in the register.
        return sql`${ppeIssue.status} = 'issued' and ${ppeIssue.expiresOn} > ${today} and ${ppeIssue.expiresOn} <= ${addIsoDays(today, 30)}`;
      default:
        return sql`${ppeIssue.status} = 'issued' and (${ppeIssue.expiresOn} is null or ${ppeIssue.expiresOn} > ${today})`;
    }
  }

  async counts(tenant: TenantCompany, project: PpeProject): Promise<PpeCountsDto> {
    const today = this.today(tenant);
    const where = (extra: SQL) =>
      this.db
        .select({ n: sql<number>`count(*)` })
        .from(ppeIssue)
        .where(and(eq(ppeIssue.companyId, tenant.id), eq(ppeIssue.projectId, project.id), extra))
        .get()
        .then((r) => r?.n ?? 0);
    const [inUse, expired, expiring, low] = await Promise.all([
      where(sql`${ppeIssue.status} = 'issued'`),
      where(this.expiryCondition('expired', today)),
      // Counts follow the item's notice days (T-125).
      this.db
        .select({ n: sql<number>`count(*)` })
        .from(ppeIssue)
        .innerJoin(ppeItem, eq(ppeItem.id, ppeIssue.itemId))
        .where(
          and(
            eq(ppeIssue.companyId, tenant.id),
            eq(ppeIssue.projectId, project.id),
            eq(ppeIssue.status, 'issued'),
            sql`${ppeIssue.expiresOn} > ${today} and julianday(${ppeIssue.expiresOn}) - julianday(${today}) <= ${ppeItem.noticeDays}`,
          ),
        )
        .get()
        .then((r) => r?.n ?? 0),
      this.db
        .select({ n: sql<number>`count(*)` })
        .from(ppeStock)
        .where(
          and(
            eq(ppeStock.companyId, tenant.id),
            eq(ppeStock.projectId, project.id),
            sql`${ppeStock.threshold} > 0 and ${ppeStock.onHand} <= ${ppeStock.threshold}`,
          ),
        )
        .get()
        .then((r) => r?.n ?? 0),
    ]);
    return { inUse, expiringSoon: expiring, expired, lowStock: low };
  }

  async issues(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    query: PpeIssueListQuery,
  ): Promise<PpeIssuePageDto> {
    await this.require(principal, tenant, project, 'view');
    const today = this.today(tenant);
    const conditions: SQL[] = [eq(ppeIssue.companyId, tenant.id), eq(ppeIssue.projectId, project.id)];
    if (query.worker) conditions.push(eq(ppeIssue.workforceMemberId, query.worker));
    if (query.item) conditions.push(eq(ppeIssue.itemId, query.item));
    if (query.category)
      conditions.push(sql`${ppeIssue.itemId} in (select id from ppe_item where category_id = ${query.category})`);
    if (query.status) conditions.push(eq(ppeIssue.status, query.status));
    if (query.state) conditions.push(this.expiryCondition(query.state, today));
    if (query.search) {
      const ids = await new WorkforceDirectory(this.db).search(tenant.id, query.search, 200);
      conditions.push(ids.length > 0 ? inArray(ppeIssue.workforceMemberId, ids) : sql`0`);
    }
    const where = and(...conditions);
    const [rows, total, counts] = await Promise.all([
      this.db
        .select()
        .from(ppeIssue)
        .where(where)
        .orderBy(desc(ppeIssue.issuedOn), desc(ppeIssue.createdAt))
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.db
        .select({ n: sql<number>`count(*)` })
        .from(ppeIssue)
        .where(where)
        .get()
        .then((r) => r?.n ?? 0),
      this.counts(tenant, project),
    ]);
    return { counts, items: await this.issueDtos(tenant, rows, today), total };
  }

  async catalogueOptions(tenant: TenantCompany, project: PpeProject, principal: Principal) {
    await this.require(principal, tenant, project, 'view');
    const [categories, items] = await Promise.all([
      this.catalogue.categories(tenant.id),
      this.catalogue.items(tenant.id, { activeOnly: true }),
    ]);
    return { categories: categories.filter((c) => c.status === 'active'), items };
  }

  // ---- Issue (US-092) --------------------------------------------------------------------

  private assertWorker(f: WorkforcePersonFacts | undefined, path: string): void {
    if (!f || f.archived) throw new NotFoundError();
    if (f.status !== 'active') throw new PpeWorkerNotActiveError([{ path, message: 'notActive' }]);
    if (!f.assigned) throw new PpeWorkerNotOnProjectError([{ path, message: 'notOnProject' }]);
  }

  private newIssue(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    fields: Pick<PpeIssueRow, 'workforceMemberId' | 'itemId' | 'size' | 'quantity' | 'issuedOn' | 'expiresOn'> &
      Partial<Pick<PpeIssueRow, 'serial' | 'note' | 'replacesId' | 'receiptMethod'>>,
  ): PpeIssueRow {
    const now = new Date(this.deps.clock());
    return {
      id: generateId(),
      companyId: tenant.id,
      projectId: project.id,
      serial: null,
      note: null,
      status: 'issued',
      receiptMethod: null,
      receiptFileId: null,
      receiptAt: fields.receiptMethod ? now : null,
      receiptBy: fields.receiptMethod ? principal.userId : null,
      receiptDevice: null,
      returnedOn: null,
      returnCondition: null,
      returnNote: null,
      replacedReason: null,
      replacedNote: null,
      voidReason: null,
      closedAt: null,
      closedBy: null,
      replacesId: null,
      splitFromId: null,
      issuedBy: principal.userId,
      version: 1,
      createdAt: now,
      updatedAt: now,
      updatedBy: principal.userId,
      ...fields,
    };
  }

  private expiryOf(item: PpeItemRow, issuedOn: string, expiresOn: string | null | undefined): string | null {
    const value = expiresOn === undefined ? ppeDefaultExpiry(issuedOn, item.serviceLifeDays) : expiresOn;
    if (value !== null && value < issuedOn) throw new ValidationError([{ path: 'expiresOn', message: 'beforeIssue' }]);
    return value;
  }

  async issue(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    input: PpeIssueRequest,
  ): Promise<PpeIssueResultDto> {
    await this.require(principal, tenant, project, 'issue');
    this.assertProject(project, 'accepting');
    const directory = new WorkforceDirectory(this.db);
    const lines: {
      memberId: string;
      itemId: string;
      size: string | undefined;
      quantity: number;
      expiresOn: string | null | undefined;
      serial?: string | null;
      note?: string | null;
    }[] = [];
    let issuedOn: string;
    let receipt: 'verbal' | null = null;
    if ('bulk' in input) {
      issuedOn = input.bulk.issuedOn;
      for (const memberId of new Set(input.bulk.workforceMemberIds))
        lines.push({ memberId, itemId: input.bulk.itemId, size: input.bulk.size, quantity: 1, expiresOn: input.bulk.expiresOn });
    } else {
      issuedOn = input.issuedOn;
      receipt = input.receipt ?? null;
      for (const l of input.items)
        lines.push({ memberId: input.workforceMemberId, itemId: l.itemId, size: l.size, quantity: l.quantity, expiresOn: l.expiresOn, serial: l.serial, note: l.note });
    }
    this.assertDate(tenant, issuedOn);
    const facts = await directory.facts(tenant.id, project.id, [...new Set(lines.map((l) => l.memberId))], issuedOn);
    // Bulk: all-or-nothing, listing every refused worker (O-254).
    const inactive = [...facts.values()].filter((f) => f.status !== 'active');
    const missing = [...new Set(lines.map((l) => l.memberId))].filter((id) => !facts.has(id) || facts.get(id)?.archived);
    if (missing.length > 0) throw new NotFoundError();
    if (inactive.length > 0) throw new PpeWorkerNotActiveError(inactive.map((f) => ({ path: f.id, message: 'notActive' })));
    const away = [...facts.values()].filter((f) => !f.assigned);
    if (away.length > 0) throw new PpeWorkerNotOnProjectError(away.map((f) => ({ path: f.id, message: 'notOnProject' })));
    const items = await this.catalogue.itemsByIds(
      tenant.id,
      lines.map((l) => l.itemId),
    );
    const stocks = new Map<string, PpeStockRow>();
    const statements: Statement[] = [];
    const rows: PpeIssueRow[] = [];
    for (const line of lines) {
      const item = items.get(line.itemId);
      if (!item) throw new NotFoundError();
      if (item.status !== 'active') throw new PpeItemInactiveError();
      const size = this.sizeOf(item, line.size);
      const stockKey = `${item.id}|${size}`;
      let stock = stocks.get(stockKey);
      if (!stock) {
        stock = await this.stockRow(tenant.id, project.id, item.id, size);
        if (!stock) throw new PpeOutOfStockError(0);
        stocks.set(stockKey, stock);
      }
      if (stock.onHand < line.quantity) throw new PpeOutOfStockError(stock.onHand);
      const row = this.newIssue(tenant, project, principal, {
        workforceMemberId: line.memberId,
        itemId: item.id,
        size,
        quantity: line.quantity,
        issuedOn,
        expiresOn: this.expiryOf(item, issuedOn, line.expiresOn),
        serial: line.serial ?? null,
        note: line.note ?? null,
        receiptMethod: receipt,
      });
      rows.push(row);
      const worker = facts.get(line.memberId);
      statements.push(this.db.insert(ppeIssue).values(row));
      const moved = await this.movement(tenant, project, principal, stock, item, {
        kind: 'issued',
        quantity: -line.quantity,
        occurredOn: issuedOn,
        issueId: row.id,
      });
      statements.push(
        ...moved.statements,
        ...this.record(principal, project, {
          audit: 'ppe.issued',
          activity: 'ppe.issued',
          entityType: 'ppe_issue',
          entityId: row.id,
          companyId: tenant.id,
          newValue: { worker: line.memberId, item: item.nameEn, size, quantity: line.quantity, expiresOn: row.expiresOn },
          snapshot: {
            workerName: worker?.fullName ?? '',
            itemNameEn: item.nameEn,
            itemNameAr: item.nameAr,
            size,
            quantity: line.quantity,
          },
        }),
      );
    }
    const firstStock = [...stocks.values()][0];
    await this.commit(statements, firstStock ? this.onHandOf(firstStock.id) : undefined);
    return { issues: await this.issueDtos(tenant, rows) };
  }

  /** T-119: the worker's drawn receipt signature on an Issued row. */
  async addReceipt(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    id: string,
    image: File,
    userAgent: string | null,
  ): Promise<PpeIssueDto> {
    await this.require(principal, tenant, project, 'issue');
    this.assertProject(project, 'open');
    const row = await this.issueRow(tenant.id, project.id, id);
    if (row.status !== 'issued') throw new PpeIssueClosedError(row.status);
    if (row.receiptMethod === 'signed') throw new ConflictError('This issue already has a receipt signature.');
    await assertSignatureImage(image);
    const stored = await this.files.store({
      companyId: tenant.id,
      category: 'ppe_signature',
      uploadedBy: principal.userId,
      file: image,
      beforeWrite: this.storageCheck(tenant.id),
    });
    await this.commit([
      stored.statement,
      this.issueGuard(row),
      this.issueUpdate(row, principal, {
        receiptMethod: 'signed',
        receiptFileId: stored.row.id,
        receiptAt: new Date(this.deps.clock()),
        receiptBy: principal.userId,
        receiptDevice: deviceLabel(userAgent),
      }),
      ...this.record(principal, project, {
        audit: 'ppe.receipt_recorded',
        entityType: 'ppe_issue',
        entityId: id,
        companyId: tenant.id,
        newValue: { method: 'signed' },
      }),
    ]);
    const [dto] = await this.issueDtos(tenant, [await this.issueRow(tenant.id, project.id, id)]);
    if (!dto) throw new NotFoundError();
    return dto;
  }

  async openReceipt(tenant: TenantCompany, project: PpeProject, principal: Principal, id: string): Promise<OpenedFile | null> {
    await this.require(principal, tenant, project, 'view');
    const row = await this.issueRow(tenant.id, project.id, id);
    if (!row.receiptFileId) return null;
    return this.files.open(row.receiptFileId, tenant.id);
  }

  async addIssueFile(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    id: string,
    upload: File,
  ): Promise<{ count: number }> {
    await this.require(principal, tenant, project, 'issue');
    this.assertProject(project, 'open');
    const row = await this.issueRow(tenant.id, project.id, id);
    const kind = row.status === 'issued' ? 'issue' : 'return';
    if (row.status === 'voided' || row.status === 'replaced') throw new PpeIssueClosedError(row.status);
    return this.attach(tenant, project, principal, kind, id, upload, PPE_LIMITS.filesPerIssueMax);
  }

  // ---- Return, replace, void (US-093, US-094) --------------------------------------------

  async returnIssue(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    id: string,
    input: PpeReturnRequest,
  ): Promise<PpeIssueDto> {
    await this.require(principal, tenant, project, 'issue');
    this.assertProject(project, 'open');
    const row = await this.issueRow(tenant.id, project.id, id);
    if (row.status !== 'issued') throw new PpeIssueClosedError(row.status);
    if (row.version !== input.version) throw new ConflictError('Someone else changed this issue. Reload to see the latest version.');
    this.assertDate(tenant, input.returnedOn, row.issuedOn);
    const item = await this.catalogue.item(tenant.id, row.itemId);
    const lost = input.condition === 'lost';
    if (input.condition === 'reusable' && !item.reusable) throw new PpeNotReusableError();
    if (lost && (!input.reason || input.reason.length < PPE_LIMITS.reasonMin))
      throw new ValidationError([{ path: 'reason', message: input.reason ? 'tooShort' : 'required' }]);
    const quantity = input.quantity ?? row.quantity;
    if (quantity > row.quantity)
      throw new ValidationError([{ path: 'quantity', message: 'tooMany' }]);
    const partial = quantity < row.quantity;
    const now = new Date(this.deps.clock());
    const closed: Partial<PpeIssueRow> = {
      status: lost ? 'lost' : 'returned',
      returnedOn: input.returnedOn,
      returnCondition: input.condition,
      returnNote: lost ? (input.reason ?? null) : (input.note ?? null),
      closedAt: now,
      closedBy: principal.userId,
    };
    const statements: Statement[] = [this.issueGuard(row)];
    let closedId = row.id;
    if (partial) {
      // The returned part becomes its own closed row; the original keeps the rest (T-124).
      const part: PpeIssueRow = {
        ...row,
        ...closed,
        id: generateId(),
        quantity,
        splitFromId: row.id,
        replacesId: null,
        receiptMethod: null,
        receiptFileId: null,
        receiptAt: null,
        receiptBy: null,
        receiptDevice: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
        updatedBy: principal.userId,
      } as PpeIssueRow;
      closedId = part.id;
      statements.push(
        this.issueUpdate(row, principal, { quantity: row.quantity - quantity }),
        this.db.insert(ppeIssue).values(part),
      );
    } else {
      statements.push(this.issueUpdate(row, principal, closed));
    }
    if (input.condition === 'reusable') {
      let stock = await this.stockRow(tenant.id, project.id, row.itemId, row.size);
      if (!stock) {
        stock = {
          id: generateId(),
          companyId: tenant.id,
          projectId: project.id,
          itemId: row.itemId,
          size: row.size,
          onHand: 0,
          threshold: 0,
          lowNotified: false,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        };
        statements.push(this.db.insert(ppeStock).values(stock));
      }
      statements.push(
        ...(
          await this.movement(tenant, project, principal, stock, item, {
            kind: 'returned_to_stock',
            quantity,
            occurredOn: input.returnedOn,
            issueId: closedId,
          })
        ).statements,
      );
    }
    const worker = (await new WorkforceDirectory(this.db).facts(tenant.id, project.id, [row.workforceMemberId], this.today(tenant))).get(
      row.workforceMemberId,
    );
    statements.push(
      ...this.record(principal, project, {
        audit: lost ? 'ppe.lost' : 'ppe.returned',
        activity: lost ? 'ppe.lost' : 'ppe.returned',
        entityType: 'ppe_issue',
        entityId: closedId,
        companyId: tenant.id,
        newValue: { condition: input.condition, quantity, partial, splitFrom: partial ? row.id : null },
        snapshot: {
          workerName: worker?.fullName ?? '',
          itemNameEn: item.nameEn,
          itemNameAr: item.nameAr,
          size: row.size,
          quantity,
        },
      }),
    );
    await this.commit(statements);
    const [dto] = await this.issueDtos(tenant, [await this.issueRow(tenant.id, project.id, closedId)]);
    if (!dto) throw new NotFoundError();
    return dto;
  }

  async replace(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    id: string,
    input: PpeReplaceRequest,
  ): Promise<PpeIssueResultDto> {
    await this.require(principal, tenant, project, 'issue');
    this.assertProject(project, 'accepting');
    const row = await this.issueRow(tenant.id, project.id, id);
    if (row.status !== 'issued') throw new PpeIssueClosedError(row.status);
    if (row.version !== input.version) throw new ConflictError('Someone else changed this issue. Reload to see the latest version.');
    if (input.reason === 'other' && (!input.note || input.note.length < PPE_LIMITS.otherReasonMin))
      throw new ValidationError([{ path: 'note', message: input.note ? 'tooShort' : 'required' }]);
    const oldItem = await this.catalogue.item(tenant.id, row.itemId);
    const fresh = input.new ?? {};
    const newItem = fresh.itemId && fresh.itemId !== row.itemId ? await this.catalogue.item(tenant.id, fresh.itemId) : oldItem;
    if (newItem.categoryId !== oldItem.categoryId) throw new ValidationError([{ path: 'new.itemId', message: 'otherCategory' }]);
    if (newItem.status !== 'active') throw new PpeItemInactiveError();
    if (input.returnOldToStock && (!oldItem.reusable || input.reason === 'lost')) throw new PpeNotReusableError();
    const today = this.today(tenant);
    const worker = (await new WorkforceDirectory(this.db).facts(tenant.id, project.id, [row.workforceMemberId], today)).get(
      row.workforceMemberId,
    );
    this.assertWorker(worker, 'workforceMemberId');
    const size = this.sizeOf(newItem, fresh.size ?? (newItem.id === oldItem.id ? row.size || undefined : undefined));
    const quantity = fresh.quantity ?? row.quantity;
    const stock = await this.stockRow(tenant.id, project.id, newItem.id, size);
    if (!stock || stock.onHand < quantity) throw new PpeOutOfStockError(stock?.onHand ?? 0);
    const next = this.newIssue(tenant, project, principal, {
      workforceMemberId: row.workforceMemberId,
      itemId: newItem.id,
      size,
      quantity,
      issuedOn: today,
      expiresOn: this.expiryOf(newItem, today, fresh.expiresOn),
      serial: fresh.serial ?? null,
      replacesId: row.id,
      receiptMethod: input.receipt ?? null,
    });
    const now = new Date(this.deps.clock());
    const statements: Statement[] = [
      this.issueGuard(row),
      this.issueUpdate(row, principal, {
        status: 'replaced',
        replacedReason: input.reason,
        replacedNote: input.note ?? null,
        closedAt: now,
        closedBy: principal.userId,
      }),
      this.db.insert(ppeIssue).values(next),
      ...(
        await this.movement(tenant, project, principal, stock, newItem, {
          kind: 'issued',
          quantity: -quantity,
          occurredOn: today,
          issueId: next.id,
        })
      ).statements,
    ];
    if (input.returnOldToStock) {
      const oldStock =
        newItem.id === oldItem.id && size === row.size ? stock : await this.stockRow(tenant.id, project.id, row.itemId, row.size);
      if (oldStock)
        statements.push(
          ...(
            await this.movement(tenant, project, principal, oldStock, oldItem, {
              kind: 'returned_to_stock',
              quantity: row.quantity,
              occurredOn: today,
              issueId: row.id,
            })
          ).statements,
        );
    }
    statements.push(
      ...this.record(principal, project, {
        audit: 'ppe.replaced',
        activity: 'ppe.replaced',
        entityType: 'ppe_issue',
        entityId: row.id,
        companyId: tenant.id,
        newValue: { reason: input.reason, replacement: next.id, size, quantity },
        snapshot: {
          workerName: worker?.fullName ?? '',
          itemNameEn: newItem.nameEn,
          itemNameAr: newItem.nameAr,
          size,
          quantity,
        },
      }),
    );
    await this.commit(statements, this.onHandOf(stock.id));
    return {
      issues: await this.issueDtos(tenant, [
        await this.issueRow(tenant.id, project.id, row.id),
        await this.issueRow(tenant.id, project.id, next.id),
      ]),
    };
  }

  async voidIssue(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    id: string,
    input: { version: number; reason: string },
  ): Promise<PpeIssueDto> {
    await this.require(principal, tenant, project, 'stock');
    this.assertProject(project, 'open');
    const row = await this.issueRow(tenant.id, project.id, id);
    if (row.status !== 'issued') throw new PpeIssueClosedError(row.status);
    if (row.version !== input.version) throw new ConflictError('Someone else changed this issue. Reload to see the latest version.');
    const item = await this.catalogue.item(tenant.id, row.itemId);
    const stock = await this.stockRow(tenant.id, project.id, row.itemId, row.size);
    const statements: Statement[] = [
      this.issueGuard(row),
      this.issueUpdate(row, principal, {
        status: 'voided',
        voidReason: input.reason,
        closedAt: new Date(this.deps.clock()),
        closedBy: principal.userId,
      }),
    ];
    if (stock)
      statements.push(
        ...(
          await this.movement(tenant, project, principal, stock, item, {
            kind: 'void_reversal',
            quantity: row.quantity,
            reason: input.reason,
            occurredOn: this.today(tenant),
            issueId: row.id,
          })
        ).statements,
      );
    statements.push(
      ...this.record(principal, project, {
        audit: 'ppe.voided',
        activity: 'ppe.voided',
        entityType: 'ppe_issue',
        entityId: row.id,
        companyId: tenant.id,
        newValue: { reason: input.reason },
        snapshot: { itemNameEn: item.nameEn, itemNameAr: item.nameAr, size: row.size, quantity: row.quantity },
      }),
    );
    await this.commit(statements);
    const [dto] = await this.issueDtos(tenant, [await this.issueRow(tenant.id, project.id, id)]);
    if (!dto) throw new NotFoundError();
    return dto;
  }

  // ---- Workers (O-260) and My PPE (T-126) ------------------------------------------------

  async workers(tenant: TenantCompany, project: PpeProject, principal: Principal): Promise<PpeWorkerRowDto[]> {
    await this.require(principal, tenant, project, 'view');
    const today = this.today(tenant);
    const directory = new WorkforceDirectory(this.db);
    const crewIds = await directory.crewOn(tenant.id, project.id, today);
    const open = await this.db
      .select({ memberId: ppeIssue.workforceMemberId, expiresOn: ppeIssue.expiresOn, noticeDays: ppeItem.noticeDays })
      .from(ppeIssue)
      .innerJoin(ppeItem, eq(ppeItem.id, ppeIssue.itemId))
      .where(and(eq(ppeIssue.companyId, tenant.id), eq(ppeIssue.projectId, project.id), eq(ppeIssue.status, 'issued')))
      .all();
    // Assigned today, plus anyone who still holds items (a leaving worker, US-093).
    const ids = [...new Set([...crewIds, ...open.map((o) => o.memberId)])];
    const facts = await directory.facts(tenant.id, project.id, ids, today);
    return [...facts.values()]
      .map((f) => {
        const mine = open.filter((o) => o.memberId === f.id);
        const states = mine.map((o) => ppeIssueState({ status: 'issued', expiresOn: o.expiresOn }, o.noticeDays, today));
        return {
          workforceMemberId: f.id,
          name: f.fullName,
          altName: f.altName,
          employeeId: f.employeeId,
          employer: f.employer,
          status: f.status,
          current: mine.length,
          expired: states.filter((s) => s === 'expired').length,
          expiring: states.filter((s) => s === 'expiring').length,
          leaving: (f.status === 'inactive' || f.status === 'terminated') && mine.length > 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private chains(dtos: PpeIssueDto[], today: string): { chains: PpeWorkerChainDto[]; closed: PpeIssueDto[] } {
    const byId = new Map(dtos.map((d) => [d.id, d]));
    const current = dtos.filter((d) => d.status === 'issued');
    const inChain = new Set<string>();
    const yearAgo = addIsoDays(today, -365);
    const chains = current.map((head) => {
      const history: PpeIssueDto[] = [];
      let at = head.replacesId ? byId.get(head.replacesId) : undefined;
      while (at) {
        history.unshift(at);
        inChain.add(at.id);
        at = at.replacesId ? byId.get(at.replacesId) : undefined;
      }
      const recent = history.filter((h) => h.status === 'replaced' && h.closedAt !== null && zonedIsoDate(h.closedAt, 'UTC') >= yearAgo);
      return { current: head, history, recentReplacements: recent.length };
    });
    const closed = dtos.filter((d) => d.status !== 'issued' && !inChain.has(d.id));
    return { chains, closed };
  }

  async worker(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    memberId: string,
  ): Promise<PpeWorkerPageDto> {
    const access = await this.require(principal, tenant, project, 'view');
    const today = this.today(tenant);
    const f = (await new WorkforceDirectory(this.db).facts(tenant.id, project.id, [memberId], today)).get(memberId);
    if (!f) throw new NotFoundError();
    const rows = await this.db
      .select()
      .from(ppeIssue)
      .where(and(eq(ppeIssue.companyId, tenant.id), eq(ppeIssue.projectId, project.id), eq(ppeIssue.workforceMemberId, memberId)))
      .orderBy(desc(ppeIssue.issuedOn), desc(ppeIssue.createdAt))
      .all();
    const dtos = await this.issueDtos(tenant, rows, today);
    const { chains, closed } = this.chains(dtos, today);
    return {
      member: {
        id: f.id,
        name: f.fullName,
        altName: f.altName,
        employeeId: f.employeeId,
        employer: f.employer,
        status: f.status,
        assigned: f.assigned,
        operational: f.status === 'active' && f.assigned,
      },
      chains,
      closed,
      access: {
        issue: access.issue && OPEN.includes(project.status),
        stock: access.stock && OPEN.includes(project.status),
      },
    };
  }

  async mine(tenant: TenantCompany, principal: Principal): Promise<MyPpeDto> {
    const memberId = await new WorkforceUserLinks(this.db).memberOf(principal.userId, tenant.id);
    if (!memberId) return { linked: false, items: [], history: [] };
    const rows = await this.db
      .select()
      .from(ppeIssue)
      .where(and(eq(ppeIssue.companyId, tenant.id), eq(ppeIssue.workforceMemberId, memberId)))
      .orderBy(desc(ppeIssue.issuedOn), desc(ppeIssue.createdAt))
      .limit(300)
      .all();
    const dtos = await this.issueDtos(tenant, rows);
    const projects = await new ProjectDirectory(this.db).getMany(tenant.id, [...new Set(rows.map((r) => r.projectId))]);
    const withCode = dtos.map((d) => ({ ...d, projectCode: projects.get(d.projectId)?.code ?? '', receiptImageUrl: null }));
    return {
      linked: true,
      items: withCode.filter((d) => d.status === 'issued'),
      history: withCode.filter((d) => d.status !== 'issued' && d.status !== 'voided'),
    };
  }

  // ---- Expiry digests (T-125, O-258) -----------------------------------------------------

  /** Issued rows with an expiry date up to `until` (for the daily job). */
  async expiringIssues(until: string): Promise<(PpeIssueRow & { noticeDays: number })[]> {
    const rows = await this.db
      .select({ issue: ppeIssue, noticeDays: ppeItem.noticeDays })
      .from(ppeIssue)
      .innerJoin(ppeItem, eq(ppeItem.id, ppeIssue.itemId))
      .where(and(eq(ppeIssue.status, 'issued'), isNotNull(ppeIssue.expiresOn), sql`${ppeIssue.expiresOn} <= ${until}`))
      .all();
    return rows.map((r) => ({ ...r.issue, noticeDays: r.noticeDays }));
  }

  /** Workers' text search helper for the picker: active, assigned on the date, with warnings. */
  async workerOptions(
    tenant: TenantCompany,
    project: PpeProject,
    principal: Principal,
    search: string,
    date: string,
  ) {
    await this.require(principal, tenant, project, 'issue');
    const directory = new WorkforceDirectory(this.db);
    const ids =
      search.trim().length >= 2
        ? await directory.search(tenant.id, normalizeSearchText(search), 50)
        : await directory.crewOn(tenant.id, project.id, date);
    const facts = await directory.facts(tenant.id, project.id, ids.slice(0, 50), date);
    return [...facts.values()]
      .filter((f) => !f.archived)
      .map((f) => ({
        id: f.id,
        name: f.fullName,
        altName: f.altName,
        employeeId: f.employeeId,
        employer: f.employer,
        status: f.status,
        assigned: f.assigned,
        medicalExpired: f.medicalExpired,
      }));
  }
}
