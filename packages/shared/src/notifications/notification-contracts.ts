import { z } from 'zod';

import { NOTIFICATION_CATEGORIES } from './notification-registry';

/**
 * In-app notification types (PLT-17, O-64). Every module adds its types here; the API stores
 * the type and its parameters, and the web app writes the sentence in the reader's language
 * when it shows it (T-40).
 */
export const NOTIFICATION_TYPES = [
  'project.member.added',
  'project.member.joined',
  'project.member.role_changed',
  'project.member.removed',
  'project.member.access_ending',
  'company.role.changed',
  'project.status.changed',
  'project.archived',
  'project.restored',
  'role.permissions.changed',
  'user.locked',
  'subscription.reminder',
  // Sprint 7 (PLT-20, US-024, US-025)
  'workforce.attention.digest',
  'workforce.record.expiring',
  'workforce.assignment.added',
  'workforce.member.suspended',
  // Sprint 8 (PLT-23 § Notifications, O-109)
  'action.assigned',
  'action.unassigned',
  'action.collaborator_added',
  'action.due_tomorrow',
  'action.overdue',
  'action.due_digest',
  'action.verification_needed',
  'action.sent_back',
  'action.verified',
  'action.closed',
  'action.voided',
  'action.due_date_changed',
  'action.comment_added',
  'action.owner_lost_access',
  // Sprint 9 (PLT-30, O-131)
  'sync.conflict',
  // Sprint 10 (O-150)
  'inspection.assigned',
  'inspection.unassigned',
  'inspection.submitted',
  'inspection.returned',
  'inspection.approved',
  'inspection.closed',
  'inspection.cancelled',
  'inspection.overdue',
  'inspection.review_waiting',
  'inspection.comment_added',
  // Sprint 11 (O-175)
  'safety_event.reported',
  'safety_event.high_reported',
  'safety_event.critical_reported',
  'safety_event.investigation_assigned',
  'safety_event.investigation_unassigned',
  'safety_event.investigation_completed',
  'safety_event.verification_ready',
  'safety_event.returned',
  'safety_event.closed',
  'safety_event.voided',
  'safety_event.investigation_overdue',
  'safety_event.review_waiting',
  'safety_event.comment_added',
  // Sprint 12 (O-199)
  'risk_assessment.submitted',
  'risk_assessment.approved',
  'risk_assessment.returned',
  'risk_assessment.team_added',
  'risk_assessment.review_due',
  'risk_assessment.comment_added',
  // Sprint 13 (O-220, O-226)
  'permit.submitted',
  'permit.approval_required',
  'permit.changes_requested',
  'permit.rejected',
  'permit.approved',
  'permit.activated',
  'permit.suspended',
  'permit.resumed',
  'permit.extended',
  'permit.closure_requested',
  'permit.closed',
  'permit.expiring',
  'permit.expired',
  'permit.risk_assessment_changed',
  'permit.comment_added',
  // Sprint 14 (O-248, O-258)
  'toolbox_talk.confirmation_requested',
  'toolbox_talk.completed',
  'ppe.expiring',
  'ppe.expired',
  'ppe.low_stock',
  // Sprint 15 (O-279)
  'equipment.inspection_due',
  'equipment.inspection_overdue',
  'equipment.certificate_expiring',
  'equipment.certificate_expired',
  'equipment.unavailable',
  'equipment.released',
  // Sprint 16 (O-305)
  'safety_event.significant_spill',
  'emergency.plan_submitted',
  'emergency.plan_returned',
  'emergency.plan_approved',
  'emergency.plan_review_due',
  'emergency.plan_review_overdue',
  'emergency.drill_planned',
  'emergency.drill_closed',
  'emergency.drill_due',
  'emergency.drill_overdue',
  'emergency.drill_not_recorded',
  'emergency.response_started',
  'emergency.response_closed',
  // Sprint 17 (O-327)
  'document.version_added',
  // Sprint 18 (O-347)
  'report.ready',
  'report.failed',
  // Sprint 19 (US-082)
  'user.suspended',
  'user.archived',
  // Sprint 19 (US-116)
  'subscription.trial_extended',
  // Sprint 19 (US-073)
  'inspection.planned_tomorrow',
  'toolbox_talk.tomorrow',
  'project.end_date_passed',
  // Sprint 19 (US-074)
  'document.expiring',
  'document.expired',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** O-63: notifications are removed one year after they were created. */
export const NOTIFICATION_RETENTION_DAYS = 365;

/** T-42: the web app asks for the unread count this often while the tab is visible. */
export const NOTIFICATION_POLL_MS = 60_000;

/** Parameters stored with each type (names as they were when it happened, PLT-17 FR-4). */
export interface NotificationParams {
  projectCode?: string;
  projectName?: string;
  roleCode?: string;
  memberName?: string;
  status?: string;
  validUntil?: string | null;
  /** `project.member.access_ending`: the reader is the member (true) or the assigner. */
  self?: boolean;
  reset?: boolean;
  userName?: string;
  /** `subscription.reminder`: the reminder template, e.g. `subscription.trial_ending`. */
  reminder?: string;
  daysLeft?: number;
  deadline?: number;
  // Sprint 7
  /** `workforce.attention.digest`: item counts. */
  count?: number;
  expired?: number;
  expiring?: number;
  ending?: number;
  /** `workforce.record.expiring`: the record (kind, type or name) and its date. */
  recordKind?: string;
  recordType?: string | null;
  recordName?: string | null;
  expiresOn?: string;
  positionName?: string | null;
  positionKey?: string | null;
  startDate?: string;
  since?: string;
  // Sprint 8
  /** `RMX-02-ACT-0012`. */
  actionReference?: string;
  /** The first 80 characters of the title. */
  actionTitle?: string;
  priority?: string;
  dueOn?: string;
  daysOverdue?: number;
  /** `action.due_digest`: counts. */
  overdue?: number;
  dueToday?: number;
  /** Critical actions among the overdue ones (listed every day until resolved, T-64). */
  critical?: number;
  /** `action.sent_back` / `action.voided`: the first 120 characters of the reason. */
  reason?: string;
  // Sprint 9
  /** `sync.conflict`: what the offline change was about, and whether this is the reminder. */
  recordLabel?: string;
  conflictId?: string;
  again?: boolean;
  // Sprint 10
  /** `RMX-02-INS-0012`, or null before the number is given. */
  inspectionReference?: string | null;
  /** The template name in both languages (T-80); the web app picks the reader's. */
  templateNameEn?: string | null;
  templateNameAr?: string | null;
  plannedOn?: string | null;
  // Sprint 11 — never people's names or injury details (PLT-33)
  /** `RMX-02-EVT-0014`. */
  eventReference?: string | null;
  typeNameEn?: string | null;
  typeNameAr?: string | null;
  /** The first 80 characters of the title. */
  eventTitle?: string;
  severity?: string | null;
  /** `safety_event.critical_reported`: shown first, with the word "Urgent". */
  urgent?: boolean;
  // Sprint 12
  /** `RMX-02-RA-0003 Rev 1`. */
  assessmentReference?: string | null;
  /** The first 80 characters of the title. */
  assessmentTitle?: string;
  reviewDueOn?: string | null;
  // Sprint 13
  /** `RMX-02-PTW-0014`. */
  permitReference?: string;
  /** The permit type in both languages; the web app picks the reader's. */
  permitTypeEn?: string | null;
  permitTypeAr?: string | null;
  stepNameEn?: string | null;
  stepNameAr?: string | null;
  /** The permit's end, epoch ms (shown in the company time zone). */
  endsAt?: number | null;
  // Sprint 14
  /** `RMX-02-TBT-0031`. */
  toolboxTalkReference?: string;
  /** The topic title in both languages; the web app picks the reader's. */
  topicTitleEn?: string | null;
  topicTitleAr?: string | null;
  talkDate?: string;
  /** `ppe.low_stock`: the item and size. */
  itemNameEn?: string | null;
  itemNameAr?: string | null;
  size?: string | null;
  onHand?: number;
  // Sprint 15
  equipmentCode?: string;
  equipmentName?: string;
  /** The inspected record on inspection notices (PLT-39). */
  subjectLabel?: string | null;
  // Sprint 16
  planRevision?: number;
  drillReference?: string;
  drillTitle?: string;
  drillType?: string;
  /** Drill types of a digest (`emergency.drill_due`, `emergency.drill_overdue`). */
  drillTypes?: string[];
  responseReference?: string;
  responseTitle?: string;
  responseType?: string;
  // Sprint 17
  documentReference?: string;
  documentTitle?: string;
  documentVersion?: number;
  // Sprint 18
  /** The report's key and, for one record, its reference. */
  reportKey?: string;
  recordReference?: string | null;
  reportFormat?: string;
}

const isoDay = z.iso.date();
const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const withinAYear = ({ from, to }: { from?: string; to?: string }) =>
  !from || !to || (from <= to && Date.parse(to) - Date.parse(from) <= YEAR_MS);
const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

/** US-071: the days are the company's. */
const filterFields = {
  project: z.uuid().optional(),
  from: isoDay.optional(),
  to: isoDay.optional(),
};

export const notificationListQuerySchema = z.object({
  unread: flag,
  /** One or more categories, separated by commas. */
  category: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(',') : undefined))
    .pipe(z.array(z.enum(NOTIFICATION_CATEGORIES)).optional()),
  /** Also those of a category the reader has switched off (PLT-48 FR-3). */
  hidden: flag,
  ...filterFields,
  /** Cursor: `<createdAt>_<id>` of the last row of the previous page. */
  before: z
    .string()
    .regex(/^\d+_[0-9a-f-]{36}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
}).refine(withinAYear, { path: ['to'], message: 'period' });

/** US-071 FR-5: marks what the filter shows. An empty body marks everything. */
export const notificationReadAllSchema = z
  .object({
    category: z.array(z.enum(NOTIFICATION_CATEGORIES)).max(NOTIFICATION_CATEGORIES.length).optional(),
    hidden: z.boolean().optional(),
    ...filterFields,
  })
  .refine(withinAYear, { path: ['to'], message: 'period' });
export type NotificationReadAllRequest = z.input<typeof notificationReadAllSchema>;

export interface NotificationProjectDto {
  id: string;
  code: string;
  name: string;
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  params: NotificationParams;
  actorName: string | null;
  projectId: string | null;
  createdAt: number;
  readAt: number | null;
}

export interface NotificationPageDto {
  items: NotificationDto[];
  nextBefore: string | null;
}

export interface NotificationOpenDto {
  /** The web route to open, or null when the reader can no longer see the record (T-41). */
  route: string | null;
  access: boolean;
}
