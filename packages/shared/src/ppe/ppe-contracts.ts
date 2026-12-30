import { z } from 'zod';

import type { WorkforceStatus } from '../workforce/workforce-contracts';

/**
 * PPE Management (Sprint 14: PLT-38, US-091 – US-094; D-71, D-72). Company categories and a
 * catalogue (US-091), one store per project whose stock is a ledger that never goes below zero
 * (T-123), issues to active workforce members (O-253) with a history nobody can delete (T-124),
 * returns, replacements and expiry shown live and reminded daily (T-125).
 */

// ---- Fixed lists -----------------------------------------------------------------------------

export const PPE_RECORD_STATUSES = ['active', 'retired'] as const;
export type PpeRecordStatus = (typeof PPE_RECORD_STATUSES)[number];

export const PPE_ISSUE_STATUSES = ['issued', 'returned', 'lost', 'replaced', 'voided'] as const;
export type PpeIssueStatus = (typeof PPE_ISSUE_STATUSES)[number];

export const PPE_RETURN_CONDITIONS = ['reusable', 'damaged', 'expired', 'lost'] as const;
export type PpeReturnCondition = (typeof PPE_RETURN_CONDITIONS)[number];

export const PPE_REPLACE_REASONS = ['expired', 'damaged', 'lost', 'worn_out', 'wrong_size', 'other'] as const;
export type PpeReplaceReason = (typeof PPE_REPLACE_REASONS)[number];

export const PPE_MOVEMENT_KINDS = [
  'received',
  'issued',
  'returned_to_stock',
  'written_off',
  'adjusted',
  'void_reversal',
] as const;
export type PpeMovementKind = (typeof PPE_MOVEMENT_KINDS)[number];

export const PPE_WRITE_OFF_REASONS = ['damaged', 'expired', 'transferred', 'other'] as const;
export type PpeWriteOffReason = (typeof PPE_WRITE_OFF_REASONS)[number];

export const PPE_RECEIPT_METHODS = ['signed', 'verbal'] as const;
export type PpeReceiptMethod = (typeof PPE_RECEIPT_METHODS)[number];

/** T-125: derived from the expiry date, never stored. */
export const PPE_EXPIRY_STATES = ['in_use', 'expiring', 'expired'] as const;
export type PpeExpiryState = (typeof PPE_EXPIRY_STATES)[number];

export const PPE_LIMITS = {
  categoriesMax: 50,
  itemsMax: 300,
  categoryNameMin: 2,
  categoryNameMax: 80,
  itemNameMin: 2,
  itemNameMax: 120,
  standardMax: 120,
  sizesMax: 20,
  sizeLabelMax: 10,
  serviceLifeMin: 1,
  serviceLifeMax: 3650,
  noticeDaysMin: 1,
  noticeDaysMax: 90,
  noticeDaysDefault: 14,
  receiptQuantityMax: 10000,
  thresholdMax: 10000,
  referenceMax: 120,
  noteMax: 500,
  reasonMin: 5,
  reasonMax: 500,
  issueQuantityMax: 50,
  itemsPerIssueMax: 10,
  bulkWorkersMax: 50,
  serialMax: 60,
  /** O-254, O-255: issue and return dates at most this many days back. */
  backDateDays: 30,
  otherReasonMin: 5,
  otherReasonMax: 200,
  filesPerIssueMax: 3,
  filesPerReceiptMax: 5,
  /** US-094: "Replaced 3 times in 12 months". */
  frequentReplacements: 3,
} as const;

/** O-257: photos of damage and delivery notes. */
export const PPE_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
} as const;

/** The size of an item that has no sizes. */
export const PPE_ONE_SIZE = '';

// ---- Expiry (T-125) --------------------------------------------------------------------------

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** In use, expiring (within the notice days) or expired; null when the issue is closed. */
export function ppeIssueState(
  issue: { status: PpeIssueStatus; expiresOn: string | null },
  noticeDays: number,
  today: string,
): PpeExpiryState | null {
  if (issue.status !== 'issued') return null;
  if (!issue.expiresOn) return 'in_use';
  const left = daysBetween(today, issue.expiresOn);
  if (left <= 0) return 'expired';
  if (left <= noticeDays) return 'expiring';
  return 'in_use';
}

/** Days until (positive) or since (negative) the expiry date. */
export function ppeDaysLeft(expiresOn: string, today: string): number {
  return daysBetween(today, expiresOn);
}

/** The default expiry: the issue date plus the item's service life. */
export function ppeDefaultExpiry(issuedOn: string, serviceLifeDays: number | null): string | null {
  if (!serviceLifeDays) return null;
  const date = new Date(`${issuedOn}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + serviceLifeDays);
  return date.toISOString().slice(0, 10);
}

/** O-254, O-255: today or up to 30 days back. */
export function ppeDateInRange(date: string, today: string): boolean {
  const back = daysBetween(date, today);
  return back >= 0 && back <= PPE_LIMITS.backDateDays;
}

// ---- Requests --------------------------------------------------------------------------------

const L = PPE_LIMITS;
const trimmed = (min: number, max: number) => z.string().trim().min(min, 'tooShort').max(max, 'tooLong');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'tooLong')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalidDate');
const version = z.number().int().min(1);
const size = z.string().trim().max(L.sizeLabelMax).optional();

export const ppeCategoryRequestSchema = z.object({
  nameEn: trimmed(L.categoryNameMin, L.categoryNameMax),
  nameAr: trimmed(L.categoryNameMin, L.categoryNameMax),
});
export type PpeCategoryRequest = z.input<typeof ppeCategoryRequestSchema>;
export const updatePpeCategoryRequestSchema = ppeCategoryRequestSchema.partial();

export const ppeItemRequestSchema = z.object({
  categoryId: z.uuid(),
  nameEn: trimmed(L.itemNameMin, L.itemNameMax),
  nameAr: trimmed(L.itemNameMin, L.itemNameMax),
  standard: optionalText(L.standardMax),
  sizes: z
    .array(z.string().trim().min(1, 'tooShort').max(L.sizeLabelMax, 'tooLong'))
    .max(L.sizesMax, 'tooMany')
    .refine((list) => new Set(list.map((s) => s.toLowerCase())).size === list.length, { message: 'duplicate' })
    .default([]),
  serviceLifeDays: z.number().int().min(L.serviceLifeMin).max(L.serviceLifeMax).nullable().optional(),
  noticeDays: z.number().int().min(L.noticeDaysMin).max(L.noticeDaysMax).optional(),
  reusable: z.boolean().optional(),
});
export type PpeItemRequest = z.input<typeof ppeItemRequestSchema>;
export const updatePpeItemRequestSchema = ppeItemRequestSchema.partial();
export type UpdatePpeItemRequest = z.input<typeof updatePpeItemRequestSchema>;

export const ppeReceiptRequestSchema = z.object({
  itemId: z.uuid(),
  size,
  quantity: z.number().int().min(1).max(L.receiptQuantityMax),
  receivedOn: isoDate,
  reference: optionalText(L.referenceMax),
  note: optionalText(L.noteMax),
});
export type PpeReceiptRequest = z.input<typeof ppeReceiptRequestSchema>;

export const ppeAdjustmentRequestSchema = z.object({
  stockId: z.uuid(),
  /** Signed: +3 or −2. */
  quantity: z
    .number()
    .int()
    .min(-L.receiptQuantityMax)
    .max(L.receiptQuantityMax)
    .refine((value) => value !== 0, { message: 'zero' }),
  reason: trimmed(L.reasonMin, L.reasonMax),
});
export type PpeAdjustmentRequest = z.input<typeof ppeAdjustmentRequestSchema>;

export const ppeWriteOffRequestSchema = z.object({
  stockId: z.uuid(),
  quantity: z.number().int().min(1).max(L.receiptQuantityMax),
  reason: z.enum(PPE_WRITE_OFF_REASONS),
  note: optionalText(L.reasonMax),
});
export type PpeWriteOffRequest = z.input<typeof ppeWriteOffRequestSchema>;

export const ppeThresholdRequestSchema = z.object({
  threshold: z.number().int().min(0).max(L.thresholdMax),
});

const issueLine = z.object({
  itemId: z.uuid(),
  size,
  quantity: z.number().int().min(1).max(L.issueQuantityMax),
  /** Undefined: the item's service life; null: no expiry. */
  expiresOn: isoDate.nullable().optional(),
  serial: optionalText(L.serialMax),
  note: optionalText(L.noteMax),
});

export const ppeIssueRequestSchema = z.union([
  z.object({
    workforceMemberId: z.uuid(),
    issuedOn: isoDate,
    items: z.array(issueLine).min(1).max(L.itemsPerIssueMax),
    /** `verbal`; a drawn signature is sent to `…/issues/{id}/receipt`. */
    receipt: z.enum(['verbal']).nullable().optional(),
  }),
  z.object({
    bulk: z.object({
      itemId: z.uuid(),
      size,
      issuedOn: isoDate,
      expiresOn: isoDate.nullable().optional(),
      workforceMemberIds: z.array(z.uuid()).min(1).max(L.bulkWorkersMax),
    }),
  }),
]);
export type PpeIssueRequest = z.input<typeof ppeIssueRequestSchema>;

export const ppeReturnRequestSchema = z.object({
  version,
  condition: z.enum(PPE_RETURN_CONDITIONS),
  returnedOn: isoDate,
  /** A partial return; the whole quantity when left out. */
  quantity: z.number().int().min(1).max(L.issueQuantityMax).optional(),
  reason: optionalText(L.reasonMax),
  note: optionalText(L.noteMax),
});
export type PpeReturnRequest = z.input<typeof ppeReturnRequestSchema>;

export const ppeReplaceRequestSchema = z.object({
  version,
  reason: z.enum(PPE_REPLACE_REASONS),
  note: optionalText(L.otherReasonMax),
  returnOldToStock: z.boolean().optional(),
  new: z
    .object({
      itemId: z.uuid().optional(),
      size,
      quantity: z.number().int().min(1).max(L.issueQuantityMax).optional(),
      expiresOn: isoDate.nullable().optional(),
      serial: optionalText(L.serialMax),
    })
    .default({}),
  receipt: z.enum(['verbal']).nullable().optional(),
});
export type PpeReplaceRequest = z.input<typeof ppeReplaceRequestSchema>;

export const ppeVoidRequestSchema = z.object({
  version,
  reason: trimmed(L.reasonMin, L.reasonMax),
});

export const ppeIssueListQuerySchema = z.object({
  worker: z.uuid().optional(),
  item: z.uuid().optional(),
  category: z.uuid().optional(),
  /** `expiring` here means within 30 days (O-260). */
  state: z.enum(PPE_EXPIRY_STATES).optional(),
  status: z.enum(PPE_ISSUE_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
export type PpeIssueListQuery = z.output<typeof ppeIssueListQuerySchema>;

// ---- DTOs ------------------------------------------------------------------------------------

export interface PpePersonRefDto {
  id: string;
  name: string;
}

export interface PpeCategoryDto {
  id: string;
  nameEn: string;
  nameAr: string;
  status: PpeRecordStatus;
  seeded: boolean;
  itemCount: number;
}

export interface PpeItemDto {
  id: string;
  categoryId: string;
  nameEn: string;
  nameAr: string;
  standard: string | null;
  sizes: string[];
  serviceLifeDays: number | null;
  noticeDays: number;
  reusable: boolean;
  status: PpeRecordStatus;
  seeded: boolean;
  /** Sizes already stocked or issued: they can't be removed. */
  sizesInUse: string[];
  inUse: boolean;
}

export interface PpeStockDto {
  id: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  categoryId: string;
  size: string;
  onHand: number;
  threshold: number;
  low: boolean;
}

export interface PpeMovementDto {
  id: string;
  kind: PpeMovementKind;
  quantity: number;
  reason: string | null;
  reference: string | null;
  occurredOn: string;
  workerName: string | null;
  by: PpePersonRefDto | null;
  at: number;
}

export interface PpeIssueDto {
  id: string;
  projectId: string;
  workforceMemberId: string;
  workerName: string;
  workerAltName: string | null;
  employeeId: string | null;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  categoryId: string;
  size: string;
  quantity: number;
  issuedOn: string;
  expiresOn: string | null;
  serial: string | null;
  note: string | null;
  status: PpeIssueStatus;
  state: PpeExpiryState | null;
  daysLeft: number | null;
  receiptMethod: PpeReceiptMethod | null;
  receiptImageUrl: string | null;
  returnedOn: string | null;
  returnCondition: PpeReturnCondition | null;
  returnNote: string | null;
  replacedReason: PpeReplaceReason | null;
  replacedNote: string | null;
  voidReason: string | null;
  replacesId: string | null;
  replacedById: string | null;
  splitFromId: string | null;
  reusable: boolean;
  issuedBy: PpePersonRefDto | null;
  closedBy: PpePersonRefDto | null;
  closedAt: number | null;
  createdAt: number;
  version: number;
}

export interface PpeCountsDto {
  inUse: number;
  expiringSoon: number;
  expired: number;
  lowStock: number;
}

export interface PpeIssuePageDto {
  counts: PpeCountsDto;
  items: PpeIssueDto[];
  total: number;
}

export interface PpeWorkerRowDto {
  workforceMemberId: string;
  name: string;
  altName: string | null;
  employeeId: string | null;
  employer: string | null;
  status: WorkforceStatus;
  current: number;
  expired: number;
  expiring: number;
  /** Inactive or Terminated with items not returned (US-093). */
  leaving: boolean;
}

export interface PpeWorkerChainDto {
  /** The current (or latest) issue of a replacement chain, oldest first in `history`. */
  current: PpeIssueDto;
  history: PpeIssueDto[];
  /** Replacements in the last 12 months. */
  recentReplacements: number;
}

export interface PpeWorkerPageDto {
  member: {
    id: string;
    name: string;
    altName: string | null;
    employeeId: string | null;
    employer: string | null;
    status: WorkforceStatus;
    assigned: boolean;
    operational: boolean;
  };
  chains: PpeWorkerChainDto[];
  closed: PpeIssueDto[];
  access: { issue: boolean; stock: boolean };
}

export interface MyPpeDto {
  linked: boolean;
  items: (PpeIssueDto & { projectCode: string })[];
  history: (PpeIssueDto & { projectCode: string })[];
}

export interface PpeIssueResultDto {
  issues: PpeIssueDto[];
}

export interface PpeAccessDto {
  view: boolean;
  issue: boolean;
  stock: boolean;
}
