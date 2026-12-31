import { z } from 'zod';

import { ACTION_PRIORITIES, ACTION_TYPES } from '../actions/action-contracts';
import {
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  INSPECTION_STATUSES,
} from '../inspections/inspection-contracts';
import { PERMIT_CATEGORIES } from '../permits/permit-contracts';
import { RISK_BAND_KEYS } from '../risk/risk-contracts';
import { RISK_ASSESSMENT_KINDS } from '../risk-assessments/risk-assessment-contracts';
import {
  ENVIRONMENT_FILTERS,
  SAFETY_EVENT_FAMILIES,
  SAFETY_EVENT_STATUSES,
  SAFETY_SEVERITIES,
} from '../safety-events/safety-event-contracts';
import { RECORD_KINDS } from '../workforce/workforce-contracts';
import { type DatePeriod } from '../filters/list-filters';

/** The reports about many records (O-335). */
export const LIST_REPORTS = [
  'inspections.summary',
  'inspections.findings',
  'permits.summary',
  'permits.register',
  'safety_events.summary',
  'safety_events.register',
  'actions.summary',
  'actions.register',
  'risk_assessments.register',
  'workforce.summary',
  'workforce.compliance',
] as const;
export type ListReportKey = (typeof LIST_REPORTS)[number];

/** Where an action comes from: the modules that raise actions, `manual`, and follow-ups. */
export const ACTION_SOURCES = [
  'inspection',
  'safety_event',
  'risk_assessment',
  'permit',
  'toolbox_talk',
  'equipment',
  'environment',
  'emergency',
  'action',
  'manual',
] as const;

/** A permit's status as people see it at this moment (T-107). */
export const PERMIT_REPORT_STATUSES = [
  'pending',
  'approved',
  'inForce',
  'suspended',
  'expired',
  'closed',
  'cancelled',
  'rejected',
] as const;
export type PermitReportStatus = (typeof PERMIT_REPORT_STATUSES)[number];

/** Quick choices of a register; the first one is used when nothing is chosen. */
export const PERMIT_VIEWS = ['all', 'in_force', 'expired_open'] as const;
export const ACTION_VIEWS = ['open', 'overdue', 'closed', 'raised'] as const;
export const COMPLIANCE_VIEWS = ['attention', 'expired', 'expiring', 'all'] as const;
export const REVIEW_STATES = ['valid', 'soon', 'overdue'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** These show how things are now, whatever the period (US-113, US-067). */
export const VIEWS_OF_NOW: readonly string[] = ['open', 'overdue', 'in_force', 'expired_open'];

const id = z.uuid().optional();
const one = <const T extends readonly [string, ...string[]]>(values: T) => z.enum(values).optional();
/** Several values, separated by commas, as in the address of a list. */
const many = (values: readonly string[]) =>
  z
    .string()
    .refine((value) => value.split(',').every((part) => values.includes(part)), 'invalid')
    .optional();

/**
 * US-066 – US-068, US-113, US-114: the filters of each report, with the names the module's list
 * uses. The API refuses anything else; the page offers exactly these.
 */
export const REPORT_FILTERS = {
  'inspections.summary': z
    .object({ template: id, category: id, inspector: id, place: id, status: many(INSPECTION_STATUSES) })
    .strict(),
  'inspections.findings': z
    .object({
      template: id,
      category: id,
      inspector: id,
      place: id,
      severity: many(FINDING_SEVERITIES),
      status: many(FINDING_STATUSES),
    })
    .strict(),
  'permits.summary': z
    .object({
      category: many(PERMIT_CATEGORIES),
      template: id,
      place: id,
      status: many(PERMIT_REPORT_STATUSES),
    })
    .strict(),
  'permits.register': z
    .object({
      view: one(PERMIT_VIEWS),
      category: many(PERMIT_CATEGORIES),
      template: id,
      place: id,
      status: many(PERMIT_REPORT_STATUSES),
    })
    .strict(),
  'safety_events.summary': z
    .object({
      family: one(SAFETY_EVENT_FAMILIES),
      type: id,
      severity: many(SAFETY_SEVERITIES),
      status: many(SAFETY_EVENT_STATUSES),
      environment: one(ENVIRONMENT_FILTERS),
      place: id,
    })
    .strict(),
  'safety_events.register': z
    .object({
      family: one(SAFETY_EVENT_FAMILIES),
      type: id,
      severity: many(SAFETY_SEVERITIES),
      status: many(SAFETY_EVENT_STATUSES),
      environment: one(ENVIRONMENT_FILTERS),
      place: id,
    })
    .strict(),
  'actions.summary': z
    .object({
      priority: many(ACTION_PRIORITIES),
      type: many(ACTION_TYPES),
      source: one(ACTION_SOURCES),
      owner: id,
      place: id,
    })
    .strict(),
  'actions.register': z
    .object({
      view: one(ACTION_VIEWS),
      priority: many(ACTION_PRIORITIES),
      type: many(ACTION_TYPES),
      source: one(ACTION_SOURCES),
      owner: id,
      place: id,
    })
    .strict(),
  'risk_assessments.register': z
    .object({
      kind: one(RISK_ASSESSMENT_KINDS),
      band: many(RISK_BAND_KEYS),
      review: one(REVIEW_STATES),
      place: id,
    })
    .strict(),
  'workforce.summary': z.object({}).strict(),
  'workforce.compliance': z
    .object({ view: one(COMPLIANCE_VIEWS), kind: many(RECORD_KINDS) })
    .strict(),
} as const satisfies Record<ListReportKey, z.ZodObject>;
export type ReportFilterValues<K extends ListReportKey> = z.output<(typeof REPORT_FILTERS)[K]>;

export function isListReport(key: string): key is ListReportKey {
  return (LIST_REPORTS as readonly string[]).includes(key);
}

export function reportFilterFields(key: ListReportKey): string[] {
  return Object.keys(REPORT_FILTERS[key].shape);
}

/** O-336: early in a month the last one is what people report on. */
export function defaultReportPeriod(today: string): DatePeriod {
  return Number(today.slice(8, 10)) <= 7 ? 'last_month' : 'this_month';
}
