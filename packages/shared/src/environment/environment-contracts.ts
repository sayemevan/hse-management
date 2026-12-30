import { z } from 'zod';

import type { ActionListItemDto } from '../actions/action-contracts';
import type { PersonRefDto } from '../inspections/inspection-contracts';
import type { SafetyEventSummaryDto } from '../safety-events/safety-event-contracts';
import { addIsoDays } from '../workforce/workforce-rules';

/**
 * Environmental Management (Sprint 16: PLT-41, US-103 – US-105; D-77, D-78). Observations and
 * spills are safety events (T-140) and environmental actions are actions with a topic (T-143);
 * only waste is new data.
 */

export const WASTE_UNITS = ['kg', 't', 'm3', 'l', 'container'] as const;
export type WasteUnit = (typeof WASTE_UNITS)[number];

export const WASTE_TREATMENTS = [
  'reuse',
  'recycling',
  'treatment',
  'incineration',
  'landfill',
  'other',
] as const;
export type WasteTreatment = (typeof WASTE_TREATMENTS)[number];

export const WASTE_FILE_KINDS = ['transport_document', 'disposal_proof', 'photo', 'other'] as const;
export type WasteFileKind = (typeof WASTE_FILE_KINDS)[number];

export const WASTE_LIMITS = {
  typesMax: 50,
  typeNameMin: 2,
  typeNameMax: 80,
  /** O-291: a collection is recorded at most this many days later. */
  backDateDays: 90,
  quantityMax: 1_000_000,
  collectorMin: 2,
  collectorMax: 120,
  plateMax: 20,
  destinationMin: 2,
  destinationMax: 200,
  documentMax: 60,
  noteMax: 1000,
  filesMax: 10,
  /** O-294. */
  editDays: 7,
  reasonMin: 5,
  reasonMax: 500,
} as const;

/** O-303 (Q-31). */
export const WASTE_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
} as const;

// ---- Rules shared by the API and the web app ---------------------------------------------------

/** "RMX-02-WST-0008". */
export function wasteReference(projectCode: string, number: number): string {
  return `${projectCode}-WST-${String(number).padStart(4, '0')}`;
}

/** "RMX-02-WST-0008", "WST-0008" or "8" → 8. */
export function parseWasteNumber(search: string): number | null {
  const match = /^(?:.*WST-)?0*(\d{1,6})$/i.exec(search.trim());
  const value = Number(match?.[1] ?? 0);
  return value > 0 ? value : null;
}

/** O-294: still inside the seven days in which a record or file can be changed. */
export function wasteEditOpen(createdAt: number, now: number): boolean {
  return now - createdAt < WASTE_LIMITS.editDays * 86_400_000;
}

/** O-291. */
export function wasteDateIssue(collectedOn: string, today: string): 'future' | 'tooOld' | null {
  if (collectedOn > today) return 'future';
  return collectedOn < addIsoDays(today, -WASTE_LIMITS.backDateDays) ? 'tooOld' : null;
}

/** O-293: the fields hazardous waste needs and doesn't have. */
export function missingHazardousFields(value: {
  collector?: string | null | undefined;
  destination?: string | null | undefined;
  documentNumber?: string | null | undefined;
}): ('collector' | 'destination' | 'documentNumber')[] {
  return (['collector', 'destination', 'documentNumber'] as const).filter((key) => !value[key]?.trim());
}

// ---- Requests --------------------------------------------------------------------------------

const L = WASTE_LIMITS;
const optionalText = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .max(max, 'tooLong')
    .refine((value) => value === '' || value.length >= min, 'tooShort')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
const isoDate = z.iso.date();
const version = z.number().int().min(1);
const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true'));
const place = z
  .object({
    areaId: z.uuid().nullable().optional(),
    locationId: z.uuid().nullable().optional(),
    workZoneId: z.uuid().nullable().optional(),
  })
  .nullable()
  .optional();

export const wasteTypeRequestSchema = z
  .object({
    nameEn: optionalText(L.typeNameMax, L.typeNameMin),
    nameAr: optionalText(L.typeNameMax, L.typeNameMin),
    hazardous: z.boolean(),
    unit: z.enum(WASTE_UNITS),
    position: z.number().int().min(1).max(1000).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.nameEn && !value.nameAr)
      ctx.addIssue({ code: 'custom', path: ['nameEn'], message: 'required' });
  });
export type WasteTypeRequest = z.input<typeof wasteTypeRequestSchema>;

const wasteFields = {
  collectedOn: isoDate,
  typeId: z.uuid(),
  quantity: z
    .number()
    .gt(0)
    .max(L.quantityMax)
    .refine((value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6, 'tooPrecise'),
  unit: z.enum(WASTE_UNITS),
  collector: optionalText(L.collectorMax, L.collectorMin),
  vehiclePlate: optionalText(L.plateMax),
  destination: optionalText(L.destinationMax, L.destinationMin),
  treatment: z.enum(WASTE_TREATMENTS),
  documentNumber: optionalText(L.documentMax),
  place,
  note: optionalText(L.noteMax),
};
export const wasteRecordRequestSchema = z.object(wasteFields);
export type WasteRecordRequest = z.input<typeof wasteRecordRequestSchema>;
/** The whole form is sent, with the version last read. */
export const updateWasteRecordRequestSchema = z.object({ ...wasteFields, version });
export type UpdateWasteRecordRequest = z.input<typeof updateWasteRecordRequestSchema>;

export const voidWasteRecordRequestSchema = z.object({
  version,
  reason: z.string().trim().min(L.reasonMin, 'tooShort').max(L.reasonMax, 'tooLong'),
});

/** An action raised from a record of this sprint's modules (T-57). */
export const recordActionRequestSchema = z.object({
  title: z.string().trim().min(5, 'tooShort').max(150, 'tooLong'),
  description: optionalText(4000),
  ownerId: z.uuid(),
  dueOn: isoDate,
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
});
export type RecordActionRequest = z.input<typeof recordActionRequestSchema>;

export const wasteListQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  type: z.uuid().optional(),
  hazardous: flag,
  treatment: z.enum(WASTE_TREATMENTS).optional(),
  proof: z.literal('missing').optional(),
  voided: flag,
  search: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type WasteListQuery = z.output<typeof wasteListQuerySchema>;

// ---- Responses -------------------------------------------------------------------------------

export interface WasteTypeDto {
  id: string;
  nameEn: string | null;
  nameAr: string | null;
  hazardous: boolean;
  unit: WasteUnit;
  status: 'active' | 'retired';
  position: number;
  /** The hazardous flag can't be changed any more (O-292). */
  inUse: boolean;
}

export interface WasteTotalDto {
  unit: WasteUnit;
  quantity: number;
}

export interface WasteSummaryDto {
  id: string;
  reference: string;
  collectedOn: string;
  typeNameEn: string | null;
  typeNameAr: string | null;
  hazardous: boolean;
  quantity: number;
  unit: WasteUnit;
  collector: string | null;
  destination: string | null;
  treatment: WasteTreatment;
  proofMissing: boolean;
  voided: boolean;
}

export interface WasteFileDto {
  id: string;
  kind: WasteFileKind;
  name: string;
  contentType: string;
  size: number;
  addedBy: PersonRefDto | null;
  addedAt: number;
  canRemove: boolean;
}

export interface WasteRecordDto extends WasteSummaryDto {
  typeId: string;
  vehiclePlate: string | null;
  documentNumber: string | null;
  note: string | null;
  place: { areaId: string | null; locationId: string | null; workZoneId: string | null };
  placeName: string | null;
  createdBy: PersonRefDto | null;
  createdAt: number;
  voidReason: string | null;
  voidedBy: PersonRefDto | null;
  voidedAt: number | null;
  files: WasteFileDto[];
  actions: { id: string; reference: string; title: string; status: string; href: string }[];
  can: { edit: boolean; addFiles: boolean; void: boolean; raiseActions: boolean };
  version: number;
}

export interface WastePageDto {
  items: WasteSummaryDto[];
  total: number;
  /** Per unit, never added together; voided records left out. */
  totals: WasteTotalDto[];
  counts: { all: number; proofMissing: number };
  canRecord: boolean;
}

export interface WasteOptionsDto {
  types: WasteTypeDto[];
  /** Names used before on the project. */
  collectors: string[];
  destinations: string[];
}

export interface EnvironmentInspectionDto {
  id: string;
  reference: string | null;
  templateNameEn: string | null;
  templateNameAr: string | null;
  status: string;
  date: string | null;
  failed: number | null;
}

/** US-105: a part is null when the reader may not view it. */
export interface EnvironmentOverviewDto {
  events: { open: number; significantSpills: number; items: SafetyEventSummaryDto[] } | null;
  actions: { open: number; overdue: number; items: ActionListItemDto[] } | null;
  inspections: { categoryId: string | null; items: EnvironmentInspectionDto[] } | null;
  waste: { proofMissing: number; monthTotals: WasteTotalDto[]; items: WasteSummaryDto[] } | null;
  can: { report: boolean; recordWaste: boolean; inspect: boolean };
  /** The two seeded types, for the buttons at the top (null when retired or absent). */
  observationTypeId: string | null;
  spillTypeId: string | null;
}
