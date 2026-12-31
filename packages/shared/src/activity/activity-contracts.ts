import { z } from 'zod';

import { daysBetween } from '../workforce/workforce-rules';

/**
 * Activity timeline actions (PLT-18, T-43). Each belongs to one filter group. Later modules add
 * their actions here. The web app writes the sentence in the reader's language.
 */
export const ACTIVITY_GROUPS = ['project', 'members', 'structure', 'workforce', 'actions', 'inspections', 'safety_events', 'risk_assessments', 'permits', 'toolbox_talks', 'ppe', 'equipment', 'environment', 'emergency', 'documents', 'users'] as const;
export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number];
/** Entries about the company's users have no project: only the activity center has them (US-119). */
export const PROJECT_ACTIVITY_GROUPS = ACTIVITY_GROUPS.filter(
  (group): group is Exclude<ActivityGroup, 'users'> => group !== 'users',
);

export const ACTIVITY_ACTIONS = {
  'project.created': 'project',
  'project.updated': 'project',
  'project.status.changed': 'project',
  'project.archived': 'project',
  'project.restored': 'project',
  'member.added': 'members',
  'member.changed': 'members',
  'member.removed': 'members',
  'member.access_ended': 'members',
  'place.created': 'structure',
  'place.updated': 'structure',
  'place.moved': 'structure',
  'place.deactivated': 'structure',
  'place.reactivated': 'structure',
  'place.deleted': 'structure',
  // Sprint 7: project timeline (US-025) and the profile History tab (T-56).
  'workforce.assigned': 'workforce',
  'workforce.assignment_changed': 'workforce',
  'workforce.assignment_ended': 'workforce',
  'workforce.assignment_cancelled': 'workforce',
  'workforce.member.created': 'workforce',
  'workforce.member.updated': 'workforce',
  'workforce.member.status_changed': 'workforce',
  'workforce.member.photo_changed': 'workforce',
  'workforce.member.archived': 'workforce',
  'workforce.member.restored': 'workforce',
  'workforce.member.user_linked': 'workforce',
  'workforce.member.user_unlinked': 'workforce',
  'workforce.record.created': 'workforce',
  'workforce.record.updated': 'workforce',
  'workforce.record.renewed': 'workforce',
  'workforce.record.voided': 'workforce',
  'workforce.contacts.updated': 'workforce',
  // Sprint 8: the project timeline and the action's History (PLT-23).
  'action.created': 'actions',
  'action.updated': 'actions',
  'action.owner_changed': 'actions',
  'action.collaborator_added': 'actions',
  'action.collaborator_removed': 'actions',
  'action.started': 'actions',
  'action.progress_added': 'actions',
  'action.file_added': 'actions',
  'action.completed': 'actions',
  'action.verified': 'actions',
  'action.sent_back': 'actions',
  'action.closed': 'actions',
  'action.voided': 'actions',
  // Sprint 10: the project timeline and the inspection's History (PLT-32).
  'inspection.planned': 'inspections',
  'inspection.started': 'inspections',
  'inspection.updated': 'inspections',
  'inspection.items_saved': 'inspections',
  'inspection.file_added': 'inspections',
  'inspection.file_removed': 'inspections',
  'inspection.submitted': 'inspections',
  'inspection.withdrawn': 'inspections',
  'inspection.returned': 'inspections',
  'inspection.approved': 'inspections',
  'inspection.closed': 'inspections',
  'inspection.cancelled': 'inspections',
  'inspection.reassigned': 'inspections',
  'inspection.finding_updated': 'inspections',
  'inspection.finding_action_raised': 'inspections',
  'inspection.finding_no_action': 'inspections',
  'inspection.finding_resolved': 'inspections',
  'inspection.finding_reopened': 'inspections',
  // Sprint 11: the project timeline and the event's History (PLT-33).
  'safety_event.reported': 'safety_events',
  'safety_event.updated': 'safety_events',
  'safety_event.review_started': 'safety_events',
  'safety_event.classified': 'safety_events',
  'safety_event.investigation_assigned': 'safety_events',
  'safety_event.investigation_reassigned': 'safety_events',
  'safety_event.investigation_updated': 'safety_events',
  'safety_event.investigation_completed': 'safety_events',
  'safety_event.returned': 'safety_events',
  'safety_event.action_raised': 'safety_events',
  'safety_event.recommendation_no_action': 'safety_events',
  'safety_event.recommendation_resolved': 'safety_events',
  'safety_event.recommendation_reopened': 'safety_events',
  'safety_event.verification_ready': 'safety_events',
  'safety_event.closed': 'safety_events',
  'safety_event.voided': 'safety_events',
  'safety_event.file_added': 'safety_events',
  'safety_event.file_removed': 'safety_events',
  'safety_event.person_changed': 'safety_events',
  'safety_event.witness_changed': 'safety_events',
  // Sprint 12: the project timeline and the assessment's History (PLT-35).
  'risk_assessment.created': 'risk_assessments',
  'risk_assessment.updated': 'risk_assessments',
  'risk_assessment.worksheet_saved': 'risk_assessments',
  'risk_assessment.rerated': 'risk_assessments',
  'risk_assessment.team_changed': 'risk_assessments',
  'risk_assessment.file_added': 'risk_assessments',
  'risk_assessment.file_removed': 'risk_assessments',
  'risk_assessment.submitted': 'risk_assessments',
  'risk_assessment.withdrawn': 'risk_assessments',
  'risk_assessment.review_started': 'risk_assessments',
  'risk_assessment.returned': 'risk_assessments',
  'risk_assessment.approved': 'risk_assessments',
  'risk_assessment.superseded': 'risk_assessments',
  'risk_assessment.revised': 'risk_assessments',
  'risk_assessment.cancelled': 'risk_assessments',
  'risk_assessment.retired': 'risk_assessments',
  'risk_assessment.review_date_changed': 'risk_assessments',
  'risk_assessment.owner_transferred': 'risk_assessments',
  'risk_assessment.action_raised': 'risk_assessments',
  // Sprint 13: the project timeline and the permit's History (PLT-36).
  'permit.created': 'permits',
  'permit.copied': 'permits',
  'permit.updated': 'permits',
  'permit.crew_changed': 'permits',
  'permit.risk_assessments_changed': 'permits',
  'permit.request_checks_saved': 'permits',
  'permit.file_added': 'permits',
  'permit.file_removed': 'permits',
  'permit.submitted': 'permits',
  'permit.withdrawn': 'permits',
  'permit.review_started': 'permits',
  'permit.step_approved': 'permits',
  'permit.changes_requested': 'permits',
  'permit.rejected': 'permits',
  'permit.approved': 'permits',
  'permit.activated': 'permits',
  'permit.activation_refused': 'permits',
  'permit.suspended': 'permits',
  'permit.resumed': 'permits',
  'permit.extended': 'permits',
  'permit.closure_requested': 'permits',
  'permit.closed': 'permits',
  'permit.expired': 'permits',
  'permit.cancelled': 'permits',
  'permit.risk_assessment_attention': 'permits',
  'permit.action_raised': 'permits',
  // Sprint 14: toolbox talks (PLT-37). Drafts stay off the project timeline.
  'toolbox_talk.created': 'toolbox_talks',
  'toolbox_talk.copied': 'toolbox_talks',
  'toolbox_talk.updated': 'toolbox_talks',
  'toolbox_talk.notes_updated': 'toolbox_talks',
  'toolbox_talk.risk_assessments_changed': 'toolbox_talks',
  'toolbox_talk.attendees_loaded': 'toolbox_talks',
  'toolbox_talk.attendee_added': 'toolbox_talks',
  'toolbox_talk.attendee_updated': 'toolbox_talks',
  'toolbox_talk.attendee_removed': 'toolbox_talks',
  'toolbox_talk.file_added': 'toolbox_talks',
  'toolbox_talk.file_removed': 'toolbox_talks',
  'toolbox_talk.started': 'toolbox_talks',
  'toolbox_talk.signature_captured': 'toolbox_talks',
  'toolbox_talk.signature_cleared': 'toolbox_talks',
  'toolbox_talk.attendance_confirmed': 'toolbox_talks',
  'toolbox_talk.conductor_signed': 'toolbox_talks',
  'toolbox_talk.completed': 'toolbox_talks',
  'toolbox_talk.cancelled': 'toolbox_talks',
  'toolbox_talk.addendum_added': 'toolbox_talks',
  'toolbox_talk.action_raised': 'toolbox_talks',
  // Sprint 14: PPE (PLT-38)
  'ppe.stock_received': 'ppe',
  'ppe.stock_adjusted': 'ppe',
  'ppe.stock_written_off': 'ppe',
  'ppe.issued': 'ppe',
  'ppe.returned': 'ppe',
  'ppe.lost': 'ppe',
  'ppe.replaced': 'ppe',
  'ppe.voided': 'ppe',
  // Sprint 15: equipment (PLT-40)
  'equipment.registered': 'equipment',
  'equipment.updated': 'equipment',
  'equipment.assigned': 'equipment',
  'equipment.assignment_changed': 'equipment',
  'equipment.assignment_ended': 'equipment',
  'equipment.retired': 'equipment',
  'equipment.reactivated': 'equipment',
  'equipment.file_added': 'equipment',
  'equipment.file_removed': 'equipment',
  'equipment.schedule_added': 'equipment',
  'equipment.schedule_changed': 'equipment',
  'equipment.schedule_stopped': 'equipment',
  'equipment.inspected': 'equipment',
  'equipment.inspection_completed': 'equipment',
  'equipment.maintenance_added': 'equipment',
  'equipment.maintenance_voided': 'equipment',
  'equipment.certificate_added': 'equipment',
  'equipment.certificate_renewed': 'equipment',
  'equipment.certificate_voided': 'equipment',
  'equipment.certificate_file_added': 'equipment',
  'equipment.hold_opened': 'equipment',
  'equipment.hold_corrected': 'equipment',
  'equipment.hold_released': 'equipment',
  'equipment.hold_action_raised': 'equipment',
  // Sprint 16: spill details, waste records and emergency management
  'safety_event.spill_updated': 'safety_events',
  'waste_record.created': 'environment',
  'waste_record.updated': 'environment',
  'waste_record.file_added': 'environment',
  'waste_record.file_removed': 'environment',
  'waste_record.voided': 'environment',
  'waste_record.action_raised': 'environment',
  'emergency_contact.added': 'emergency',
  'emergency_contact.updated': 'emergency',
  'emergency_contact.removed': 'emergency',
  'emergency_contact.reordered': 'emergency',
  'emergency_contact.copied': 'emergency',
  'emergency_plan.created': 'emergency',
  'emergency_plan.updated': 'emergency',
  'emergency_plan.submitted': 'emergency',
  'emergency_plan.returned': 'emergency',
  'emergency_plan.withdrawn': 'emergency',
  'emergency_plan.approved': 'emergency',
  'emergency_plan.superseded': 'emergency',
  'emergency_plan.confirmed': 'emergency',
  'emergency_plan.discarded': 'emergency',
  'emergency_plan.file_added': 'emergency',
  'emergency_plan.file_removed': 'emergency',
  'emergency_drill.planned': 'emergency',
  'emergency_drill.updated': 'emergency',
  'emergency_drill.held': 'emergency',
  'emergency_drill.participants_changed': 'emergency',
  'emergency_drill.results_updated': 'emergency',
  'emergency_drill.improvement_added': 'emergency',
  'emergency_drill.improvement_answered': 'emergency',
  'emergency_drill.improvement_removed': 'emergency',
  'emergency_drill.action_raised': 'emergency',
  'emergency_drill.file_added': 'emergency',
  'emergency_drill.file_removed': 'emergency',
  'emergency_drill.closed': 'emergency',
  'emergency_drill.cancelled': 'emergency',
  'emergency_response.started': 'emergency',
  'emergency_response.entry_added': 'emergency',
  'emergency_response.entry_corrected': 'emergency',
  'emergency_response.updated': 'emergency',
  'emergency_response.event_linked': 'emergency',
  'emergency_response.improvement_added': 'emergency',
  'emergency_response.improvement_answered': 'emergency',
  'emergency_response.improvement_removed': 'emergency',
  'emergency_response.action_raised': 'emergency',
  'emergency_response.file_added': 'emergency',
  'emergency_response.file_removed': 'emergency',
  'emergency_response.closed': 'emergency',
  // Sprint 17 (PLT-43); entries of restricted documents aren't shown
  'document.created': 'documents',
  'document.version_added': 'documents',
  // Sprint 19 (US-074)
  'document.expiry_changed': 'documents',
  'document.deleted': 'documents',
  'document.restored': 'documents',
  // Sprint 19 (US-119, T-190): the only entries without a project that are ever listed
  'user.invited': 'users',
  'user.joined': 'users',
  'user.suspended': 'users',
  'user.reactivated': 'users',
  'user.archived': 'users',
  'user.restored': 'users',
  // Sprint 18 (US-066, US-068): in the record's history only
  'inspection.pdf_made': 'inspections',
  'safety_event.pdf_made': 'safety_events',
} as const satisfies Record<string, ActivityGroup>;
export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;

export function activityGroup(action: string): ActivityGroup | undefined {
  return (ACTIVITY_ACTIONS as Record<string, ActivityGroup>)[action];
}

/** Long text values are recorded as "changed" without the text (PLT-18 FR-5). */
export const ACTIVITY_VALUE_MAX = 500;
/** Stored instead of a text longer than ACTIVITY_VALUE_MAX. */
export const ACTIVITY_LONG_VALUE = '__long__';

/** Old and new values of the fields that changed. */
export interface ActivityChanges {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/** Names shown in the sentence, as they were at the time. */
export interface ActivitySnapshot {
  projectCode?: string;
  projectName?: string;
  placeName?: string;
  placeLevel?: string;
  parentName?: string;
  memberName?: string;
  roleCode?: string;
  count?: number;
  // Sprint 7
  positionName?: string | null;
  positionKey?: string | null;
  status?: string;
  recordKind?: string;
  recordType?: string | null;
  recordName?: string | null;
  // Sprint 8
  actionReference?: string;
  actionTitle?: string;
  method?: string;
  fileName?: string;
  reason?: string;
  // Sprint 10
  inspectionReference?: string | null;
  templateNameEn?: string | null;
  templateNameAr?: string | null;
  findingSeq?: number;
  itemCount?: number;
  // Sprint 11 (never people's names or injury details; T-92)
  eventReference?: string | null;
  typeNameEn?: string | null;
  typeNameAr?: string | null;
  recommendationSeq?: number;
  severity?: string | null;
  /** Shown only to the investigation team and sensitive readers (T-92). */
  sensitive?: boolean;
  // Sprint 12
  assessmentReference?: string | null;
  /** Timeline entries of Draft and Submitted revisions: only for the O-205 audience. */
  draft?: boolean;
  counts?: Record<string, number>;
  revision?: number;
  reviewDueOn?: string | null;
  copiedFrom?: string | null;
  /** "RMX-02-RA-0003 Rev 1 · Step 2 · Control 3". */
  control?: string;
  // Sprint 13
  permitReference?: string;
  permitTypeEn?: string | null;
  permitTypeAr?: string | null;
  stepNameEn?: string | null;
  stepNameAr?: string | null;
  round?: number;
  endsAt?: number | null;
  readings?: number;
  // Sprint 14
  toolboxTalkReference?: string;
  topicTitleEn?: string | null;
  topicTitleAr?: string | null;
  attendeeName?: string;
  present?: number;
  workerName?: string;
  itemNameEn?: string | null;
  itemNameAr?: string | null;
  size?: string | null;
  quantity?: number;
  // Sprint 15
  equipmentCode?: string;
  equipmentName?: string;
  /** Where the change was made; the entry may stay off the project timeline. */
  originProjectId?: string | null;
  verdict?: string | null;
  holdKind?: string;
  certificateType?: string;
  maintenanceKind?: string;
  date?: string | null;
  // Sprint 16 (never phone numbers)
  wasteReference?: string;
  contactRole?: string;
  contactName?: string;
  planRevision?: number;
  drillReference?: string;
  drillTitle?: string;
  drillType?: string;
  responseReference?: string;
  responseTitle?: string;
  responseType?: string;
  entryKind?: string;
  // Sprint 17
  documentReference?: string;
  documentTitle?: string;
  documentVersion?: number;
  documentExpiresOn?: string;
}

const activityCursor = z.string().regex(/^\d+_[0-9a-f-]{36}$/);

export const timelineQuerySchema = z.object({
  type: z.enum(PROJECT_ACTIVITY_GROUPS).optional(),
  before: activityCursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export interface ActivityEntryDto {
  id: string;
  action: ActivityAction;
  group: ActivityGroup;
  actorName: string | null;
  /** The actor has left the company (PLT-18 FR-9). */
  actorFormer: boolean;
  occurredAt: number;
  changes: ActivityChanges | null;
  snapshot: ActivitySnapshot;
}

export interface TimelinePageDto {
  items: ActivityEntryDto[];
  nextBefore: string | null;
}

/** US-119: the period of the activity center. */
export const ACTIVITY_PERIOD_DAYS = 366;

export const activityCenterQuerySchema = z
  .object({
    project: z.uuid().optional(),
    group: z.enum(ACTIVITY_GROUPS).optional(),
    person: z.uuid().optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    before: activityCursor.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine(({ from, to }) => !from || !to || daysBetween(from, to) < ACTIVITY_PERIOD_DAYS, {
    path: ['to'],
    message: 'period',
  });
export type ActivityCenterQuery = z.infer<typeof activityCenterQuerySchema>;

export interface ActivityCenterEntryDto extends ActivityEntryDto {
  /** Null for an entry about one of the company's users. */
  project: { id: string; code: string; name: string } | null;
  /** `{type}:{id}` of the record, to put entries about the same one together. */
  record: string;
  actorId: string | null;
  /** Where the record opens; null when it is gone or isn't this reader's. */
  href: string | null;
}

export interface ActivityCenterPageDto {
  items: ActivityCenterEntryDto[];
  nextBefore: string | null;
}

/** What this reader's activity center can show; without any group there is no page. */
export interface ActivityCenterOptionsDto {
  groups: ActivityGroup[];
  projects: { id: string; code: string; name: string; archived: boolean }[];
}

/** One person, one record, at most ten minutes apart (US-119 FR-7). */
const TOGETHER_MS = 10 * 60_000;

/** Consecutive entries that stand under one line; the newest is first. Nothing is left out. */
export function groupActivity<T extends Pick<ActivityCenterEntryDto, 'record' | 'actorId' | 'occurredAt'>>(
  items: readonly T[],
): T[][] {
  const groups: T[][] = [];
  for (const item of items) {
    const group = groups.at(-1);
    const first = group?.[0];
    if (
      group &&
      first &&
      item.actorId !== null &&
      first.actorId === item.actorId &&
      first.record === item.record &&
      first.occurredAt - item.occurredAt <= TOGETHER_MS
    )
      group.push(item);
    else groups.push([item]);
  }
  return groups;
}
