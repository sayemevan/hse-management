import type { NotificationParams, NotificationType } from './notification-contracts';
import type { NotificationTextKey } from './notification-texts';

/** T-183: people choose per category, never per type. In the order the settings show them. */
export const NOTIFICATION_CATEGORIES = [
  'urgent',
  'tasks',
  'reminders',
  'updates',
  'comments',
  'access',
  'administration',
  'subscription',
  'reports',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const EMAIL_CHOICES = ['instant', 'daily', 'off'] as const;
export type EmailChoice = (typeof EMAIL_CHOICES)[number];

export interface CategoryRule {
  /** In the app: `false` = always shown (O-373). */
  canTurnOff: boolean;
  /** `null` = this category has no email switch: the subscription emails exist already. */
  email: EmailChoice | null;
}

/** O-373, O-374: what holds until a company or a person decides otherwise. */
export const CATEGORY_RULES: Record<NotificationCategory, CategoryRule> = {
  urgent: { canTurnOff: false, email: 'instant' },
  tasks: { canTurnOff: false, email: 'daily' },
  reminders: { canTurnOff: false, email: 'daily' },
  updates: { canTurnOff: true, email: 'off' },
  comments: { canTurnOff: true, email: 'off' },
  access: { canTurnOff: false, email: 'off' },
  administration: { canTurnOff: false, email: 'off' },
  subscription: { canTurnOff: false, email: null },
  reports: { canTurnOff: true, email: 'off' },
};

/**
 * PLT-17 FR-2: where a notification opens, and what the reader needs for it at that moment
 * (T-41). `none` = nothing to open, the notice is the whole message.
 */
export type NotificationTarget =
  | {
      kind: 'project';
      permission: 'projects.view' | 'projects.members.view' | 'projects.workforce.view';
      suffix: string;
    }
  /** PLT-20 digest: the project's Workforce tab when sent for one project, else the directory. */
  | { kind: 'workforce_digest' }
  /** A record page, if the reader may still view the record. */
  | {
      kind:
        | 'action'
        | 'inspection'
        | 'safety_event'
        | 'risk_assessment'
        | 'permit'
        | 'toolbox_talk'
        | 'equipment'
        | 'emergency'
        | 'document';
    }
  /** The reader's own lists, open to everyone. */
  | { kind: 'my_actions' | 'my_inspections' | 'my_safety_events' | 'my_risk_assessments' }
  /** Sprint 14 (O-258): the project PPE tab for store keepers and issuers, else My PPE. */
  | { kind: 'ppe'; suffix: string }
  /** Sprint 15 (O-279): the project Equipment tab with the digest's filter. */
  | { kind: 'equipment_digest'; filter: string }
  /** Sprint 19 (US-074): the document, or its library with the filter when there are several. */
  | { kind: 'document_digest'; filter: 'expiring' | 'expired' }
  | {
      kind: 'company';
      permission: 'roles.view' | 'users.view' | 'subscription.view' | 'workforce.view' | null;
      route: (entityId: string, params: NotificationParams) => string;
    }
  | { kind: 'none' };

export interface NotificationDefinition {
  category: NotificationCategory;
  target: NotificationTarget;
  sentence: NotificationTextKey | ((params: NotificationParams) => NotificationTextKey);
}

const userRoute = (entityId: string) => `/settings/users/${entityId}`;
const reportRunRoute = (entityId: string) => `/reports/runs?run=${entityId}`;
const subscriptionPage = {
  kind: 'company',
  permission: 'subscription.view',
  route: () => '/settings/subscription',
} as const;
const myWorkforce = { kind: 'company', permission: null, route: () => '/me/workforce' } as const;
const project = (
  suffix = '',
  permission: 'projects.view' | 'projects.members.view' | 'projects.workforce.view' = 'projects.view',
) => ({ kind: 'project', permission, suffix }) as const;

/** PLT-48 FR-1. A type without an entry doesn't compile. */
export const NOTIFICATION_REGISTRY: Record<NotificationType, NotificationDefinition> = {
  'project.member.added': { category: 'access', target: project(), sentence: 'memberAdded' },
  'project.member.joined': {
    category: 'access',
    target: project('/members', 'projects.members.view'),
    sentence: 'memberJoined',
  },
  'project.member.role_changed': {
    category: 'access',
    target: project(),
    sentence: 'memberRoleChanged',
  },
  'project.member.removed': {
    category: 'access',
    target: { kind: 'none' },
    sentence: 'memberRemoved',
  },
  'project.member.access_ending': {
    category: 'access',
    target: project(),
    sentence: (p) => (p.self ? 'accessEndingSelf' : 'accessEndingOther'),
  },
  'company.role.changed': {
    category: 'access',
    target: { kind: 'company', permission: null, route: () => '/profile' },
    sentence: 'companyRoleChanged',
  },
  'project.status.changed': { category: 'access', target: project(), sentence: 'statusChanged' },
  'project.archived': { category: 'access', target: project(), sentence: 'archived' },
  'project.restored': { category: 'access', target: project(), sentence: 'restored' },
  'role.permissions.changed': {
    category: 'administration',
    target: {
      kind: 'company',
      permission: 'roles.view',
      route: (_id, params) => `/settings/roles/${params.roleCode ?? ''}`,
    },
    sentence: (p) => (p.reset ? 'permissionsReset' : 'permissionsChanged'),
  },
  'user.locked': {
    category: 'administration',
    target: { kind: 'company', permission: 'users.view', route: userRoute },
    sentence: 'userLocked',
  },
  'subscription.reminder': {
    category: 'subscription',
    target: subscriptionPage,
    sentence: 'subscriptionReminder',
  },
  'workforce.attention.digest': {
    category: 'reminders',
    target: { kind: 'workforce_digest' },
    sentence: 'workforceDigest',
  },
  'workforce.record.expiring': {
    category: 'reminders',
    target: myWorkforce,
    sentence: 'workforceRecordExpiring',
  },
  'workforce.assignment.added': {
    category: 'access',
    target: myWorkforce,
    sentence: 'workforceAssigned',
  },
  'workforce.member.suspended': {
    category: 'access',
    target: project('/workforce', 'projects.workforce.view'),
    sentence: 'workforceSuspended',
  },
  'action.assigned': { category: 'tasks', target: { kind: 'action' }, sentence: 'action_assigned' },
  'action.unassigned': {
    category: 'updates',
    target: { kind: 'action' },
    sentence: 'action_unassigned',
  },
  'action.collaborator_added': {
    category: 'tasks',
    target: { kind: 'action' },
    sentence: 'action_collaborator_added',
  },
  'action.due_tomorrow': {
    category: 'reminders',
    target: { kind: 'action' },
    sentence: 'action_due_tomorrow',
  },
  'action.overdue': {
    category: 'reminders',
    target: { kind: 'action' },
    sentence: 'action_overdue',
  },
  'action.due_digest': {
    category: 'reminders',
    target: { kind: 'my_actions' },
    sentence: 'action_due_digest',
  },
  'action.verification_needed': {
    category: 'tasks',
    target: { kind: 'action' },
    sentence: 'action_verification_needed',
  },
  'action.sent_back': {
    category: 'tasks',
    target: { kind: 'action' },
    sentence: 'action_sent_back',
  },
  'action.verified': {
    category: 'updates',
    target: { kind: 'action' },
    sentence: 'action_verified',
  },
  'action.closed': { category: 'updates', target: { kind: 'action' }, sentence: 'action_closed' },
  'action.voided': { category: 'updates', target: { kind: 'action' }, sentence: 'action_voided' },
  'action.due_date_changed': {
    category: 'updates',
    target: { kind: 'action' },
    sentence: 'action_due_date_changed',
  },
  'action.comment_added': {
    category: 'comments',
    target: { kind: 'action' },
    sentence: 'action_comment_added',
  },
  'action.owner_lost_access': {
    category: 'tasks',
    target: { kind: 'action' },
    sentence: 'action_owner_lost_access',
  },
  'sync.conflict': {
    category: 'tasks',
    target: { kind: 'company', permission: null, route: (id) => `/sync/conflicts/${id}` },
    sentence: (p) => (p.again ? 'sync_conflict_again' : 'sync_conflict'),
  },
  'inspection.assigned': {
    category: 'tasks',
    target: { kind: 'inspection' },
    sentence: 'inspection_assigned',
  },
  'inspection.unassigned': {
    category: 'updates',
    target: { kind: 'inspection' },
    sentence: 'inspection_unassigned',
  },
  'inspection.submitted': {
    category: 'tasks',
    target: { kind: 'inspection' },
    sentence: 'inspection_submitted',
  },
  'inspection.returned': {
    category: 'tasks',
    target: { kind: 'inspection' },
    sentence: 'inspection_returned',
  },
  'inspection.approved': {
    category: 'updates',
    target: { kind: 'inspection' },
    sentence: 'inspection_approved',
  },
  'inspection.closed': {
    category: 'updates',
    target: { kind: 'inspection' },
    sentence: 'inspection_closed',
  },
  'inspection.cancelled': {
    category: 'updates',
    target: { kind: 'inspection' },
    sentence: 'inspection_cancelled',
  },
  'inspection.overdue': {
    category: 'reminders',
    target: { kind: 'inspection' },
    sentence: 'inspection_overdue',
  },
  'inspection.review_waiting': {
    category: 'reminders',
    target: { kind: 'my_inspections' },
    sentence: 'inspection_review_waiting',
  },
  'inspection.comment_added': {
    category: 'comments',
    target: { kind: 'inspection' },
    sentence: 'inspection_comment_added',
  },
  'safety_event.reported': {
    category: 'tasks',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_reported',
  },
  'safety_event.high_reported': {
    category: 'urgent',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_high_reported',
  },
  'safety_event.critical_reported': {
    category: 'urgent',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_critical_reported',
  },
  'safety_event.investigation_assigned': {
    category: 'tasks',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_investigation_assigned',
  },
  'safety_event.investigation_unassigned': {
    category: 'updates',
    target: { kind: 'my_safety_events' },
    sentence: 'safety_event_investigation_unassigned',
  },
  'safety_event.investigation_completed': {
    category: 'updates',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_investigation_completed',
  },
  'safety_event.verification_ready': {
    category: 'tasks',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_verification_ready',
  },
  'safety_event.returned': {
    category: 'tasks',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_returned',
  },
  'safety_event.closed': {
    category: 'updates',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_closed',
  },
  'safety_event.voided': {
    category: 'updates',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_voided',
  },
  'safety_event.investigation_overdue': {
    category: 'reminders',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_investigation_overdue',
  },
  'safety_event.review_waiting': {
    category: 'reminders',
    target: { kind: 'my_safety_events' },
    sentence: 'safety_event_review_waiting',
  },
  'safety_event.comment_added': {
    category: 'comments',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_comment_added',
  },
  'risk_assessment.submitted': {
    category: 'tasks',
    target: { kind: 'risk_assessment' },
    sentence: 'risk_assessment_submitted',
  },
  'risk_assessment.approved': {
    category: 'updates',
    target: { kind: 'risk_assessment' },
    sentence: 'risk_assessment_approved',
  },
  'risk_assessment.returned': {
    category: 'tasks',
    target: { kind: 'risk_assessment' },
    sentence: 'risk_assessment_returned',
  },
  'risk_assessment.team_added': {
    category: 'tasks',
    target: { kind: 'risk_assessment' },
    sentence: 'risk_assessment_team_added',
  },
  'risk_assessment.review_due': {
    category: 'reminders',
    target: { kind: 'risk_assessment' },
    sentence: 'risk_assessment_review_due',
  },
  'risk_assessment.comment_added': {
    category: 'comments',
    target: { kind: 'risk_assessment' },
    sentence: 'risk_assessment_comment_added',
  },
  'permit.submitted': {
    category: 'tasks',
    target: { kind: 'permit' },
    sentence: 'permit_submitted',
  },
  'permit.approval_required': {
    category: 'tasks',
    target: { kind: 'permit' },
    sentence: 'permit_approval_required',
  },
  'permit.changes_requested': {
    category: 'tasks',
    target: { kind: 'permit' },
    sentence: 'permit_changes_requested',
  },
  'permit.rejected': { category: 'tasks', target: { kind: 'permit' }, sentence: 'permit_rejected' },
  'permit.approved': {
    category: 'updates',
    target: { kind: 'permit' },
    sentence: 'permit_approved',
  },
  'permit.activated': {
    category: 'updates',
    target: { kind: 'permit' },
    sentence: 'permit_activated',
  },
  'permit.suspended': {
    category: 'urgent',
    target: { kind: 'permit' },
    sentence: 'permit_suspended',
  },
  'permit.resumed': { category: 'updates', target: { kind: 'permit' }, sentence: 'permit_resumed' },
  'permit.extended': {
    category: 'updates',
    target: { kind: 'permit' },
    sentence: 'permit_extended',
  },
  'permit.closure_requested': {
    category: 'tasks',
    target: { kind: 'permit' },
    sentence: 'permit_closure_requested',
  },
  'permit.closed': { category: 'updates', target: { kind: 'permit' }, sentence: 'permit_closed' },
  'permit.expiring': {
    category: 'reminders',
    target: { kind: 'permit' },
    sentence: 'permit_expiring',
  },
  'permit.expired': { category: 'urgent', target: { kind: 'permit' }, sentence: 'permit_expired' },
  'permit.risk_assessment_changed': {
    category: 'tasks',
    target: { kind: 'permit' },
    sentence: 'permit_risk_assessment_changed',
  },
  'permit.comment_added': {
    category: 'comments',
    target: { kind: 'permit' },
    sentence: 'permit_comment_added',
  },
  'toolbox_talk.confirmation_requested': {
    category: 'tasks',
    target: { kind: 'toolbox_talk' },
    sentence: 'toolbox_talk_confirmation_requested',
  },
  'toolbox_talk.completed': {
    category: 'updates',
    target: { kind: 'toolbox_talk' },
    sentence: 'toolbox_talk_completed',
  },
  'ppe.expiring': {
    category: 'reminders',
    target: { kind: 'ppe', suffix: '/ppe?view=issued&filter=expiring' },
    sentence: 'ppe_expiring',
  },
  'ppe.expired': {
    category: 'reminders',
    target: { kind: 'ppe', suffix: '/ppe?view=issued&filter=expired' },
    sentence: 'ppe_expired',
  },
  'ppe.low_stock': {
    category: 'reminders',
    target: { kind: 'ppe', suffix: '/ppe?view=stock&filter=low' },
    sentence: 'ppe_low_stock',
  },
  'equipment.inspection_due': {
    category: 'reminders',
    target: { kind: 'equipment_digest', filter: 'due_soon' },
    sentence: 'equipment_inspection_due',
  },
  'equipment.inspection_overdue': {
    category: 'reminders',
    target: { kind: 'equipment_digest', filter: 'overdue' },
    sentence: 'equipment_inspection_overdue',
  },
  'equipment.certificate_expiring': {
    category: 'reminders',
    target: { kind: 'equipment_digest', filter: 'certificates' },
    sentence: 'equipment_certificate_expiring',
  },
  'equipment.certificate_expired': {
    category: 'reminders',
    target: { kind: 'equipment_digest', filter: 'certificates' },
    sentence: 'equipment_certificate_expired',
  },
  'equipment.unavailable': {
    category: 'urgent',
    target: { kind: 'equipment' },
    sentence: 'equipment_unavailable',
  },
  'equipment.released': {
    category: 'updates',
    target: { kind: 'equipment' },
    sentence: 'equipment_released',
  },
  'safety_event.significant_spill': {
    category: 'urgent',
    target: { kind: 'safety_event' },
    sentence: 'safety_event_significant_spill',
  },
  'emergency.plan_submitted': {
    category: 'tasks',
    target: { kind: 'emergency' },
    sentence: 'emergency_plan_submitted',
  },
  'emergency.plan_returned': {
    category: 'tasks',
    target: { kind: 'emergency' },
    sentence: 'emergency_plan_returned',
  },
  'emergency.plan_approved': {
    category: 'updates',
    target: { kind: 'emergency' },
    sentence: 'emergency_plan_approved',
  },
  'emergency.plan_review_due': {
    category: 'reminders',
    target: { kind: 'emergency' },
    sentence: 'emergency_plan_review_due',
  },
  'emergency.plan_review_overdue': {
    category: 'reminders',
    target: { kind: 'emergency' },
    sentence: 'emergency_plan_review_overdue',
  },
  'emergency.drill_planned': {
    category: 'updates',
    target: { kind: 'emergency' },
    sentence: 'emergency_drill_planned',
  },
  'emergency.drill_closed': {
    category: 'updates',
    target: { kind: 'emergency' },
    sentence: 'emergency_drill_closed',
  },
  'emergency.drill_due': {
    category: 'reminders',
    target: { kind: 'emergency' },
    sentence: 'emergency_drill_due',
  },
  'emergency.drill_overdue': {
    category: 'reminders',
    target: { kind: 'emergency' },
    sentence: 'emergency_drill_overdue',
  },
  'emergency.drill_not_recorded': {
    category: 'reminders',
    target: { kind: 'emergency' },
    sentence: 'emergency_drill_not_recorded',
  },
  'emergency.response_started': {
    category: 'urgent',
    target: { kind: 'emergency' },
    sentence: 'emergency_response_started',
  },
  'emergency.response_closed': {
    category: 'updates',
    target: { kind: 'emergency' },
    sentence: 'emergency_response_closed',
  },
  'document.version_added': {
    category: 'updates',
    target: { kind: 'document' },
    sentence: 'document_version_added',
  },
  'report.ready': {
    category: 'reports',
    target: { kind: 'company', permission: null, route: reportRunRoute },
    sentence: 'report_ready',
  },
  'report.failed': {
    category: 'reports',
    target: { kind: 'company', permission: null, route: reportRunRoute },
    sentence: 'report_failed',
  },
  'user.suspended': {
    category: 'administration',
    target: { kind: 'company', permission: 'users.view', route: userRoute },
    sentence: 'userSuspended',
  },
  'user.archived': {
    category: 'administration',
    target: { kind: 'company', permission: 'users.view', route: userRoute },
    sentence: 'userArchived',
  },
  'subscription.trial_extended': {
    category: 'subscription',
    target: subscriptionPage,
    sentence: 'trialExtended',
  },
  'inspection.planned_tomorrow': {
    category: 'reminders',
    target: { kind: 'inspection' },
    sentence: 'inspection_planned_tomorrow',
  },
  'toolbox_talk.tomorrow': {
    category: 'reminders',
    target: { kind: 'toolbox_talk' },
    sentence: 'toolbox_talk_tomorrow',
  },
  'project.end_date_passed': {
    category: 'reminders',
    target: project(),
    sentence: 'project_end_date_passed',
  },
  'document.expiring': {
    category: 'reminders',
    target: { kind: 'document_digest', filter: 'expiring' },
    sentence: 'document_expiring',
  },
  'document.expired': {
    category: 'reminders',
    target: { kind: 'document_digest', filter: 'expired' },
    sentence: 'document_expired',
  },
};

export function notificationCategory(type: NotificationType): NotificationCategory {
  return NOTIFICATION_REGISTRY[type].category;
}

const TYPES = Object.keys(NOTIFICATION_REGISTRY) as NotificationType[];

export function typesOfCategories(categories: readonly NotificationCategory[]): NotificationType[] {
  return TYPES.filter((type) => categories.includes(NOTIFICATION_REGISTRY[type].category));
}
