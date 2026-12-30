import { z } from 'zod';

import type { ActivityAction } from '../activity/activity-contracts';
import type { InspectionStatus, InspectionVerdict, PersonRefDto } from '../inspections/inspection-contracts';
import { addIsoMonths } from '../risk-assessments/risk-assessment-contracts';
import { addIsoDays, daysBetween, expiryState, type ExpiryState } from '../workforce/workforce-rules';

/**
 * Equipment Inspection (Sprint 15: PLT-40, US-095 – US-100; D-74, D-75). One company register of
 * equipment assigned to projects by date (T-135), inspected through the inspection engine
 * (T-129), with schedules (T-133), certificates (T-134), maintenance records and holds: an open
 * hold is the only thing that makes equipment Unavailable (T-132).
 */

export const EQUIPMENT_SUBJECT = 'equipment';
export const EQUIPMENT_PACK = 'project-equipment';

// ---- Fixed lists -----------------------------------------------------------------------------

export const EQUIPMENT_OWNERSHIPS = ['owned', 'rented', 'subcontractor'] as const;
export type EquipmentOwnership = (typeof EQUIPMENT_OWNERSHIPS)[number];

export const EQUIPMENT_RETIRE_REASONS = ['sold', 'scrapped', 'returned', 'lost', 'other'] as const;
export type EquipmentRetireReason = (typeof EQUIPMENT_RETIRE_REASONS)[number];

export const EQUIPMENT_INTERVAL_UNITS = ['day', 'month'] as const;
export type EquipmentIntervalUnit = (typeof EQUIPMENT_INTERVAL_UNITS)[number];

/** O-278. */
export const EQUIPMENT_CERTIFICATE_TYPES = [
  'third_party',
  'load_test',
  'registration',
  'insurance',
  'calibration',
  'other',
] as const;
export type EquipmentCertificateType = (typeof EQUIPMENT_CERTIFICATE_TYPES)[number];

/** O-277. */
export const EQUIPMENT_MAINTENANCE_KINDS = ['preventive', 'repair', 'calibration', 'modification'] as const;
export type EquipmentMaintenanceKind = (typeof EQUIPMENT_MAINTENANCE_KINDS)[number];

export const EQUIPMENT_HOLD_KINDS = ['failed_inspection', 'reported_unsafe'] as const;
export type EquipmentHoldKind = (typeof EQUIPMENT_HOLD_KINDS)[number];

export const EQUIPMENT_EVIDENCE_KINDS = ['inspection', 'maintenance', 'mistake'] as const;
export type EquipmentEvidenceKind = (typeof EQUIPMENT_EVIDENCE_KINDS)[number];

export const EQUIPMENT_FILE_OWNERS = ['equipment', 'certificate', 'maintenance', 'hold'] as const;
export type EquipmentFileOwner = (typeof EQUIPMENT_FILE_OWNERS)[number];

export const EQUIPMENT_AVAILABILITIES = ['available', 'unavailable', 'retired'] as const;
export type EquipmentAvailability = (typeof EQUIPMENT_AVAILABILITIES)[number];

export const EQUIPMENT_DUE_STATES = ['ok', 'due_soon', 'overdue'] as const;
export type EquipmentDueState = (typeof EQUIPMENT_DUE_STATES)[number];

/** PLT-40: shown beside the availability, never changing it (O-275). Most urgent first. */
export const EQUIPMENT_WARNINGS = [
  'inspection_overdue',
  'certificate_expired',
  'certificate_missing',
  'inspection_due_soon',
  'certificate_expiring',
  'never_inspected',
] as const;
export type EquipmentWarning = (typeof EQUIPMENT_WARNINGS)[number];

export const EQUIPMENT_LIMITS = {
  categoriesMax: 50,
  equipmentMax: 5000,
  categoryNameMin: 2,
  categoryNameMax: 80,
  defaultSchedulesMax: 3,
  requiredCertificatesMax: 5,
  codeMax: 30,
  nameMin: 2,
  nameMax: 120,
  detailMax: 80,
  yearMin: 1950,
  capacityMax: 60,
  ownerMin: 2,
  ownerMax: 120,
  descriptionMax: 1000,
  photosMax: 5,
  /** Assignment and end dates at most this many days back. */
  backDateDays: 30,
  schedulesMax: 5,
  intervalDaysMax: 365,
  intervalMonthsMax: 60,
  noticeDaysMax: 30,
  noticeDaysDefault: 7,
  certificatesMax: 20,
  certificateNumberMax: 60,
  maintenanceBackDays: 365,
  maintenanceTextMin: 5,
  maintenanceTextMax: 2000,
  referenceMax: 60,
  filesMax: 5,
  reasonMin: 5,
  reasonMax: 500,
  reportMin: 5,
  reportMax: 1000,
  /** T-138: an inspection started offline is accepted this long after the assignment ended. */
  offlineGraceDays: 7,
} as const;

/** O-280 (Q-31 for equipment files). */
export const EQUIPMENT_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  photoTypes: ['image/jpeg', 'image/png', 'image/webp'],
} as const;

// ---- Rules shared by the API and the web app ---------------------------------------------------

/** T-132: availability comes from open holds only. */
export function equipmentAvailability(retired: boolean, openHolds: number): EquipmentAvailability {
  if (retired) return 'retired';
  return openHolds > 0 ? 'unavailable' : 'available';
}

/** O-273: months use the last day of a shorter month (31 January + 1 month = 28 February). */
export function equipmentNextDue(doneOn: string, unit: EquipmentIntervalUnit, count: number): string {
  return unit === 'day' ? addIsoDays(doneOn, count) : addIsoMonths(doneOn, count);
}

/** The interval in days, months counted as their shortest (28 days): the notice must be shorter. */
export function equipmentIntervalDays(unit: EquipmentIntervalUnit, count: number): number {
  return unit === 'day' ? count : count * 28;
}

/** O-273: seven days, none for intervals under 14 days. */
export function equipmentDefaultNotice(unit: EquipmentIntervalUnit, count: number): number {
  return equipmentIntervalDays(unit, count) < 14 ? 0 : EQUIPMENT_LIMITS.noticeDaysDefault;
}

/** T-133: due today counts as due soon; overdue starts the day after. */
export function equipmentDueState(nextDueOn: string, noticeDays: number, today: string): EquipmentDueState {
  const left = daysBetween(today, nextDueOn);
  if (left < 0) return 'overdue';
  return left <= noticeDays ? 'due_soon' : 'ok';
}

/** PLT-40: the warnings of one item, most urgent first. */
export function equipmentWarnings(
  input: {
    schedules: readonly { nextDueOn: string; noticeDays: number; lastDoneOn: string | null }[];
    certificates: readonly { type: EquipmentCertificateType; expiresOn: string | null }[];
    requiredCertificates: readonly EquipmentCertificateType[];
  },
  today: string,
): EquipmentWarning[] {
  const found = new Set<EquipmentWarning>();
  for (const schedule of input.schedules) {
    const state = equipmentDueState(schedule.nextDueOn, schedule.noticeDays, today);
    if (state === 'overdue') found.add('inspection_overdue');
    if (state === 'due_soon') found.add('inspection_due_soon');
  }
  if (input.schedules.length > 0 && input.schedules.every((s) => s.lastDoneOn === null)) found.add('never_inspected');
  for (const certificate of input.certificates) {
    const state = expiryState(certificate.expiresOn, today);
    if (state === 'expired') found.add('certificate_expired');
    if (state === 'expiring') found.add('certificate_expiring');
  }
  if (input.requiredCertificates.some((type) => !input.certificates.some((c) => c.type === type)))
    found.add('certificate_missing');
  return EQUIPMENT_WARNINGS.filter((warning) => found.has(warning));
}

export const EQUIPMENT_HISTORY_GROUPS = ['inspections', 'service', 'maintenance', 'certificates', 'details'] as const;
export type EquipmentHistoryGroup = (typeof EQUIPMENT_HISTORY_GROUPS)[number];

export const EQUIPMENT_HISTORY_ACTIONS: Record<EquipmentHistoryGroup, readonly ActivityAction[]> = {
  inspections: [
    'equipment.inspected',
    'equipment.inspection_completed',
    'equipment.schedule_added',
    'equipment.schedule_changed',
    'equipment.schedule_stopped',
  ],
  service: [
    'equipment.hold_opened',
    'equipment.hold_corrected',
    'equipment.hold_released',
    'equipment.hold_action_raised',
    'equipment.retired',
    'equipment.reactivated',
  ],
  maintenance: ['equipment.maintenance_added', 'equipment.maintenance_voided'],
  certificates: [
    'equipment.certificate_added',
    'equipment.certificate_renewed',
    'equipment.certificate_voided',
    'equipment.certificate_file_added',
  ],
  details: [
    'equipment.registered',
    'equipment.updated',
    'equipment.assigned',
    'equipment.assignment_changed',
    'equipment.assignment_ended',
    'equipment.file_added',
    'equipment.file_removed',
  ],
};

// ---- Requests --------------------------------------------------------------------------------

const L = EQUIPMENT_LIMITS;
const trimmed = (min: number, max: number) => z.string().trim().min(min, 'tooShort').max(max, 'tooLong');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'tooLong')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
const isoDate = z.iso.date();
const version = z.number().int().min(1);
const place = z
  .object({
    areaId: z.uuid().nullable().optional(),
    locationId: z.uuid().nullable().optional(),
    workZoneId: z.uuid().nullable().optional(),
  })
  .nullable()
  .optional();

const interval = {
  unit: z.enum(EQUIPMENT_INTERVAL_UNITS),
  count: z.number().int().min(1),
  noticeDays: z.number().int().min(0).max(L.noticeDaysMax),
};

function checkInterval(
  value: { unit: EquipmentIntervalUnit; count: number; noticeDays: number },
  ctx: z.RefinementCtx,
): void {
  if (value.count > (value.unit === 'day' ? L.intervalDaysMax : L.intervalMonthsMax))
    ctx.addIssue({ code: 'custom', path: ['count'], message: 'tooLong' });
  if (value.noticeDays >= equipmentIntervalDays(value.unit, value.count))
    ctx.addIssue({ code: 'custom', path: ['noticeDays'], message: 'noticeTooLong' });
}

const defaultSchedule = z.object({ templateId: z.uuid(), ...interval }).superRefine(checkInterval);
export type EquipmentDefaultSchedule = z.output<typeof defaultSchedule>;

export const equipmentCategoryRequestSchema = z
  .object({
    nameEn: optionalText(L.categoryNameMax),
    nameAr: optionalText(L.categoryNameMax),
    defaultSchedules: z.array(defaultSchedule).max(L.defaultSchedulesMax).default([]),
    requiredCertificates: z.array(z.enum(EQUIPMENT_CERTIFICATE_TYPES)).max(L.requiredCertificatesMax).default([]),
    /** US-108: emergency equipment; kept as it is when absent. */
    emergency: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    const names = [value.nameEn, value.nameAr].filter((n): n is string => Boolean(n));
    if (names.length === 0) ctx.addIssue({ code: 'custom', path: ['nameEn'], message: 'required' });
    if (names.some((n) => n.length < L.categoryNameMin))
      ctx.addIssue({ code: 'custom', path: ['nameEn'], message: 'tooShort' });
    if (new Set(value.defaultSchedules.map((s) => s.templateId)).size !== value.defaultSchedules.length)
      ctx.addIssue({ code: 'custom', path: ['defaultSchedules'], message: 'duplicate' });
  });
export type EquipmentCategoryRequest = z.input<typeof equipmentCategoryRequestSchema>;

const scheduleRequest = z.object({ templateId: z.uuid(), ...interval, firstDueOn: isoDate }).superRefine(checkInterval);
export const equipmentScheduleRequestSchema = scheduleRequest;
export type EquipmentScheduleRequest = z.output<typeof scheduleRequest>;

export const updateEquipmentScheduleRequestSchema = z.object({ ...interval, version }).superRefine(checkInterval);
export type UpdateEquipmentScheduleRequest = z.output<typeof updateEquipmentScheduleRequestSchema>;

const details = {
  code: z
    .string()
    .trim()
    .min(1, 'required')
    .max(L.codeMax, 'tooLong')
    .regex(/^[\p{L}\p{N}\-/._]+$/u, 'invalidCode'),
  name: trimmed(L.nameMin, L.nameMax),
  categoryId: z.uuid(),
  manufacturer: optionalText(L.detailMax),
  model: optionalText(L.detailMax),
  serial: optionalText(L.detailMax),
  year: z.number().int().min(L.yearMin).max(2100).nullable().optional(),
  capacity: optionalText(L.capacityMax),
  ownership: z.enum(EQUIPMENT_OWNERSHIPS),
  ownerName: optionalText(L.ownerMax),
  description: optionalText(L.descriptionMax),
};

function checkOwner(value: { ownership: EquipmentOwnership; ownerName?: string | null | undefined }, ctx: z.RefinementCtx): void {
  if (value.ownership !== 'owned' && (value.ownerName ?? '').length < L.ownerMin)
    ctx.addIssue({ code: 'custom', path: ['ownerName'], message: 'required' });
}

export const registerEquipmentRequestSchema = z
  .object({
    ...details,
    ownership: details.ownership.default('owned'),
    fromOn: isoDate,
    place,
    /** Absent: the category's defaults, first due on the assignment date. */
    schedules: z.array(scheduleRequest).max(L.schedulesMax).optional(),
  })
  .superRefine(checkOwner);
export type RegisterEquipmentRequest = z.input<typeof registerEquipmentRequestSchema>;

/** The whole form is sent, with the version last read. */
export const updateEquipmentRequestSchema = z.object({ ...details, version }).superRefine(checkOwner);
export type UpdateEquipmentRequest = z.input<typeof updateEquipmentRequestSchema>;

export const assignEquipmentRequestSchema = z.object({ code: z.string().trim().min(1).max(L.codeMax), fromOn: isoDate, place });
export type AssignEquipmentRequest = z.input<typeof assignEquipmentRequestSchema>;
export const equipmentPlaceRequestSchema = z.object({ place });
export const endEquipmentAssignmentRequestSchema = z.object({ toOn: isoDate });

export const retireEquipmentRequestSchema = z
  .object({ version, reason: z.enum(EQUIPMENT_RETIRE_REASONS), note: optionalText(L.reasonMax) })
  .superRefine((value, ctx) => {
    if (value.reason === 'other' && (value.note ?? '').length < L.reasonMin)
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'required' });
  });
export type RetireEquipmentRequest = z.input<typeof retireEquipmentRequestSchema>;
export const equipmentVersionRequestSchema = z.object({ version });

export const equipmentCertificateRequestSchema = z
  .object({
    type: z.enum(EQUIPMENT_CERTIFICATE_TYPES),
    typeName: optionalText(L.categoryNameMax),
    number: optionalText(L.certificateNumberMax),
    issuer: trimmed(L.ownerMin, L.ownerMax),
    issuedOn: isoDate,
    expiresOn: isoDate.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'other' && (value.typeName ?? '').length < L.categoryNameMin)
      ctx.addIssue({ code: 'custom', path: ['typeName'], message: 'required' });
    if (value.expiresOn && value.expiresOn <= value.issuedOn)
      ctx.addIssue({ code: 'custom', path: ['expiresOn'], message: 'beforeIssue' });
  });
export type EquipmentCertificateRequest = z.input<typeof equipmentCertificateRequestSchema>;

export const equipmentMaintenanceRequestSchema = z.object({
  kind: z.enum(EQUIPMENT_MAINTENANCE_KINDS),
  doneOn: isoDate,
  description: trimmed(L.maintenanceTextMin, L.maintenanceTextMax),
  doneBy: trimmed(L.ownerMin, L.ownerMax),
  reference: optionalText(L.referenceMax),
});
export type EquipmentMaintenanceRequest = z.input<typeof equipmentMaintenanceRequestSchema>;

export const equipmentReasonRequestSchema = z.object({ reason: trimmed(L.reasonMin, L.reasonMax) });
export const reportUnsafeRequestSchema = z.object({ description: trimmed(L.reportMin, L.reportMax) });

export const releaseHoldRequestSchema = z.object({
  version,
  note: trimmed(L.reportMin, L.reportMax),
  evidence: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('inspection'), id: z.uuid() }),
    z.object({ kind: z.literal('maintenance'), id: z.uuid() }),
    z.object({ kind: z.literal('mistake') }),
  ]),
});
export type ReleaseHoldRequest = z.input<typeof releaseHoldRequestSchema>;

export const equipmentHoldActionRequestSchema = z.object({
  title: z.string().trim().min(5).max(150),
  description: optionalText(4000),
  ownerId: z.uuid(),
  dueOn: isoDate,
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('high'),
});
export type EquipmentHoldActionRequest = z.input<typeof equipmentHoldActionRequestSchema>;

export const EQUIPMENT_FILTERS = ['unavailable', 'overdue', 'due_soon', 'certificates'] as const;
export type EquipmentFilter = (typeof EQUIPMENT_FILTERS)[number];

const listQuery = {
  filter: z.enum(EQUIPMENT_FILTERS).optional(),
  category: z.uuid().optional(),
  search: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
};
export const equipmentListQuerySchema = z.object(listQuery);
export const equipmentRegisterQuerySchema = z.object({
  ...listQuery,
  project: z.uuid().optional(),
  unassigned: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  retired: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});
export type EquipmentRegisterQuery = z.output<typeof equipmentRegisterQuerySchema>;

export const equipmentHistoryQuerySchema = z.object({
  group: z.enum(EQUIPMENT_HISTORY_GROUPS).optional(),
  before: z.string().max(100).optional(),
});

// ---- Responses -------------------------------------------------------------------------------

export interface EquipmentCategoryDto {
  id: string;
  nameEn: string | null;
  nameAr: string | null;
  status: 'active' | 'retired';
  defaultSchedules: EquipmentDefaultSchedule[];
  requiredCertificates: EquipmentCertificateType[];
  /** US-108: listed as emergency equipment. */
  emergency: boolean;
  equipmentCount: number;
}

export interface EquipmentTemplateOptionDto {
  id: string;
  versionId: string;
  nameEn: string | null;
  nameAr: string | null;
}

export interface EquipmentOptionsDto {
  categories: EquipmentCategoryDto[];
  templates: EquipmentTemplateOptionDto[];
}

export interface EquipmentSettingsDto {
  categories: EquipmentCategoryDto[];
  templates: EquipmentTemplateOptionDto[];
}

export interface EquipmentAccessDto {
  view: boolean;
  report: boolean;
  manage: boolean;
  release: boolean;
  companyManage: boolean;
}

export interface EquipmentCountsDto {
  all: number;
  unavailable: number;
  overdue: number;
  dueSoon: number;
  certificates: number;
}

export interface EquipmentSummaryDto {
  id: string;
  code: string;
  name: string;
  category: { id: string; nameEn: string | null; nameAr: string | null };
  availability: EquipmentAvailability;
  warnings: EquipmentWarning[];
  placeName: string | null;
  /** Current projects; filled in the company register. */
  projects: { id: string; code: string }[];
}

export interface EquipmentPageDto {
  items: EquipmentSummaryDto[];
  total: number;
  counts: EquipmentCountsDto;
  canManage: boolean;
}

export interface EquipmentFileDto {
  id: string;
  name: string;
  contentType: string;
  size: number;
}

export interface EquipmentScheduleDto {
  id: string;
  templateId: string;
  templateVersionId: string | null;
  templateNameEn: string | null;
  templateNameAr: string | null;
  templateRetired: boolean;
  unit: EquipmentIntervalUnit;
  count: number;
  noticeDays: number;
  lastDoneOn: string | null;
  nextDueOn: string;
  state: EquipmentDueState;
  daysLeft: number;
  /** An open inspection on this template (US-097). */
  open: { status: InspectionStatus; href: string | null } | null;
  version: number;
}

export interface EquipmentCertificateDto {
  id: string;
  type: EquipmentCertificateType;
  typeName: string | null;
  number: string | null;
  issuer: string;
  issuedOn: string;
  expiresOn: string | null;
  state: ExpiryState;
  daysLeft: number | null;
  current: boolean;
  voidReason: string | null;
  file: EquipmentFileDto | null;
}

export interface EquipmentMaintenanceDto {
  id: string;
  kind: EquipmentMaintenanceKind;
  doneOn: string;
  description: string;
  doneBy: string;
  reference: string | null;
  recordedBy: PersonRefDto | null;
  voidReason: string | null;
  files: EquipmentFileDto[];
}

export interface EquipmentHoldDto {
  id: string;
  kind: EquipmentHoldKind;
  description: string | null;
  /** The failed inspection; null when the reader can't view it (O-282). */
  inspection: { reference: string; href: string } | null;
  openedAt: number;
  openedBy: PersonRefDto | null;
  closedAt: number | null;
  closedBy: PersonRefDto | null;
  closeKind: 'corrected' | 'released' | null;
  closeNote: string | null;
  evidenceKind: EquipmentEvidenceKind | null;
  files: EquipmentFileDto[];
  actions: { id: string; reference: string; status: string; href: string }[];
  version: number;
}

export interface EquipmentDto extends EquipmentSummaryDto {
  manufacturer: string | null;
  model: string | null;
  serial: string | null;
  /** Another item with the same serial number. */
  serialAlsoOn: string | null;
  year: number | null;
  capacity: string | null;
  ownership: EquipmentOwnership;
  ownerName: string | null;
  description: string | null;
  retired: { at: number; reason: EquipmentRetireReason; note: string | null } | null;
  /** On the project this was opened from. */
  assignment: { fromOn: string; toOn: string | null; place: { areaId: string | null; locationId: string | null; workZoneId: string | null } } | null;
  missingCertificates: EquipmentCertificateType[];
  photos: EquipmentFileDto[];
  schedules: EquipmentScheduleDto[];
  certificates: EquipmentCertificateDto[];
  maintenance: EquipmentMaintenanceDto[];
  holds: EquipmentHoldDto[];
  access: EquipmentAccessDto;
  canInspect: boolean;
  canPlan: boolean;
  canRaiseActions: boolean;
  version: number;
}

/** O-282: `reference`, `inspector` and `href` only when the reader may view the inspection. */
export interface EquipmentInspectionDto {
  id: string;
  projectCode: string;
  date: string | null;
  templateNameEn: string | null;
  templateNameAr: string | null;
  verdict: InspectionVerdict | null;
  status: InspectionStatus | null;
  reference: string | null;
  inspectorName: string | null;
  findingCount: number | null;
  href: string | null;
}

export interface EquipmentEvidenceDto {
  inspections: { id: string; reference: string | null; date: string | null; templateNameEn: string | null; templateNameAr: string | null; own: boolean }[];
  maintenance: { id: string; doneOn: string; description: string; own: boolean }[];
  /** "Reported by mistake" is offered for reports made by someone else. */
  mistake: boolean;
  /** What a failed inspection needs when nothing fits. */
  needsTemplate: { id: string; nameEn: string | null; nameAr: string | null; anyTemplate: boolean } | null;
  openFindings: number;
}

export interface EquipmentPackItemDto {
  id: string;
  code: string;
  name: string;
  categoryNameEn: string | null;
  categoryNameAr: string | null;
  availability: EquipmentAvailability;
  templateIds: string[];
  place: { areaId: string | null; locationId: string | null; workZoneId: string | null };
}

export interface EquipmentPackDto {
  items: EquipmentPackItemDto[];
  generatedAt: number;
}
