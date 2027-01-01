import { ACTIVITY_LONG_VALUE } from '@hse/shared';

/** Recorded with a change, but of no use to the reader (or said better by another field). */
const TECHNICAL_FIELDS: ReadonlySet<string> = new Set([
  'family',
  'environmentKind',
  'riskMatrixVersion',
  'riskBandLabel',
  'originalEndsAt',
  'templateVersionId',
  'latitude',
  'longitude',
  'locationAccuracyM',
  'takenBy',
]);

/** Where the texts of a stored code are, by field. */
const CODE_TEXTS: Record<string, string> = {
  severity: 'safetyEvents.severity',
  reportedSeverity: 'safetyEvents.severity',
  riskBand: 'riskAssessments.band',
  kind: 'riskAssessments.kind',
  priority: 'actions.priority',
  type: 'actions.type',
  roleCode: 'roles',
  category: 'workforce.category',
  ownership: 'equipment.form.ownerships',
  intervalUnit: 'calendar.view',
  weather: 'inspections.weather',
  unit: 'environment.waste.units',
  treatment: 'environment.waste.treatments',
};

/** A status means something else in every module. */
const STATUS_TEXTS: Record<string, string> = {
  project: 'projectStatus',
  action: 'actions.status',
  inspection: 'inspections.status',
  safety_event: 'safetyEvents.status',
  workforce: 'workforce.status',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T/;

export type ChangeValue =
  | { kind: 'empty' }
  | { kind: 'long' }
  /** An id or a structure: the reader only learns that it changed. */
  | { kind: 'opaque' }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'day'; value: string }
  | { kind: 'instant'; value: number }
  /** A stored code: `path` is its text, `value` what to show when there is none. */
  | { kind: 'code'; path: string; value: string }
  | { kind: 'text'; value: string };

/** The changed fields to show, in the order they were recorded (PLT-18 "Show changes"). */
export function shownFields(after: Record<string, unknown>): string[] {
  return Object.keys(after).filter(
    (key) => !TECHNICAL_FIELDS.has(key) && (key !== 'note' || Boolean(after.note)),
  );
}

/** How to show one recorded value: never a code, an id or JSON as it is stored. */
export function changeValue(action: string, field: string, value: unknown): ChangeValue {
  if (value === null || value === undefined || value === '') return { kind: 'empty' };
  if (value === ACTIVITY_LONG_VALUE) return { kind: 'long' };
  if (typeof value === 'boolean') return { kind: 'boolean', value };
  if (typeof value === 'number')
    return field.endsWith('At')
      ? { kind: 'instant', value }
      : { kind: 'text', value: String(value) };
  if (typeof value !== 'string' || UUID.test(value)) return { kind: 'opaque' };
  if (DAY.test(value)) return { kind: 'day', value };
  if (field.endsWith('At') && INSTANT.test(value))
    return { kind: 'instant', value: Date.parse(value) };
  const texts =
    field === 'status' ? STATUS_TEXTS[action.split('.')[0] ?? ''] : CODE_TEXTS[field];
  return texts && /^\w+$/.test(value)
    ? { kind: 'code', path: `${texts}.${value}`, value }
    : { kind: 'text', value };
}
