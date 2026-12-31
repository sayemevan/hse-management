'use client';

import { localized, type NotificationDto } from '@hse/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useReportName } from '@/modules/reports/report-ui';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { usePositionName, useRecordLabel } from '@/modules/workforce/workforce-ui';

/** Unicode LEFT-TO-RIGHT ISOLATE and POP DIRECTIONAL ISOLATE, for codes inside sentences. */
const ltr = (text: string) => `${String.fromCharCode(0x2066)}${text}${String.fromCharCode(0x2069)}`;

/**
 * The sentence of a notification in the reader's language, from its type and parameters
 * (T-40). Old notifications follow a language switch because nothing is stored as text.
 */
export function useNotificationText(): (notification: NotificationDto) => string {
  const t = useTranslations('notifications.types');
  const roles = useTranslations('roles');
  const statuses = useTranslations('projectStatus');
  const drillTypes = useTranslations('emergency.drills.type');
  const { calendarDate, date, dateTime } = useDateFormat();
  const locale = useLocale();
  const recordLabel = useRecordLabel();
  const positionName = usePositionName();
  const reportName = useReportName();

  return useCallback(
    (notification: NotificationDto) => {
      const p = notification.params;
      const project = p.projectCode ? `${ltr(p.projectCode)} · ${p.projectName ?? ''}` : '';
      const role = p.roleCode ? roles(p.roleCode as 'worker') : '';
      const status = p.status ? statuses(p.status as 'active') : '';
      switch (notification.type) {
        case 'project.member.added':
          return t('memberAdded', { project, role });
        case 'project.member.joined':
          return t('memberJoined', { project, role, member: p.memberName ?? '' });
        case 'project.member.role_changed':
          return t('memberRoleChanged', { project, role });
        case 'project.member.removed':
          return t('memberRemoved', { project });
        case 'project.member.access_ending':
          return p.self
            ? t('accessEndingSelf', { project, date: calendarDate(p.validUntil ?? null) })
            : t('accessEndingOther', {
                project,
                member: p.memberName ?? '',
                date: calendarDate(p.validUntil ?? null),
              });
        case 'company.role.changed':
          return t('companyRoleChanged', { role });
        case 'project.status.changed':
          return t('statusChanged', { project, status });
        case 'project.archived':
          return t('archived', { project });
        case 'project.restored':
          return t('restored', { project, status });
        case 'role.permissions.changed':
          return p.reset ? t('permissionsReset', { role }) : t('permissionsChanged', { role });
        case 'user.locked':
          return t('userLocked', { user: p.userName ?? '' });
        case 'user.suspended':
          return t('userSuspended', { user: p.userName ?? '' });
        case 'user.archived':
          return t('userArchived', { user: p.userName ?? '' });
        case 'subscription.trial_extended':
          return t('trialExtended', { date: date(p.deadline ?? null) });
        case 'subscription.reminder':
          return t('subscriptionReminder', {
            reminder: (p.reminder ?? '').replace('subscription.', ''),
            days: p.daysLeft ?? 0,
            date: date(p.deadline ?? null),
          });
        case 'workforce.attention.digest':
          return t('workforceDigest', {
            count: p.count ?? 0,
            expired: p.expired ?? 0,
            expiring: p.expiring ?? 0,
            ending: p.ending ?? 0,
          });
        case 'workforce.record.expiring':
          return t('workforceRecordExpiring', {
            record: recordLabel({
              kind: (p.recordKind ?? 'training') as 'training',
              type: p.recordType ?? null,
              name: p.recordName ?? null,
            }),
            days: p.daysLeft ?? 0,
            date: calendarDate(p.expiresOn ?? null),
          });
        case 'workforce.assignment.added':
          return t('workforceAssigned', {
            project,
            position: p.positionName
              ? positionName({ id: '', name: p.positionName, seedKey: p.positionKey ?? null })
              : '',
            date: calendarDate(p.startDate ?? null),
          });
        // Sprint 8 (PLT-23 § Notifications)
        case 'action.assigned':
        case 'action.unassigned':
        case 'action.collaborator_added':
        case 'action.due_tomorrow':
        case 'action.verification_needed':
        case 'action.verified':
        case 'action.closed':
        case 'action.owner_lost_access':
          return t(notification.type.replace('action.', 'action_') as 'action_assigned', {
            ref: ltr(p.actionReference ?? ''),
            title: p.actionTitle ?? '',
          });
        case 'action.overdue':
          return t('action_overdue', {
            ref: ltr(p.actionReference ?? ''),
            title: p.actionTitle ?? '',
            days: p.daysOverdue ?? 1,
          });
        case 'action.sent_back':
        case 'action.voided':
          return t(notification.type.replace('action.', 'action_') as 'action_sent_back', {
            ref: ltr(p.actionReference ?? ''),
            title: p.actionTitle ?? '',
            reason: p.reason ?? '',
          });
        case 'action.due_date_changed':
          return t('action_due_date_changed', {
            ref: ltr(p.actionReference ?? ''),
            title: p.actionTitle ?? '',
            date: calendarDate(p.dueOn ?? null),
          });
        case 'action.comment_added':
          return t('action_comment_added', {
            ref: ltr(p.actionReference ?? ''),
            title: p.actionTitle ?? '',
            count: p.count ?? 1,
          });
        case 'action.due_digest':
          return t('action_due_digest', {
            overdue: p.overdue ?? 0,
            dueToday: p.dueToday ?? 0,
            critical: p.critical ?? 0,
          });
        // Sprint 10 (O-150)
        case 'inspection.assigned':
        case 'inspection.unassigned':
        case 'inspection.submitted':
        case 'inspection.returned':
        case 'inspection.approved':
        case 'inspection.closed':
        case 'inspection.cancelled':
        case 'inspection.overdue':
        case 'inspection.review_waiting':
        case 'inspection.comment_added':
          return t(notification.type.replace('inspection.', 'inspection_') as 'inspection_assigned', {
            ref: ltr(p.inspectionReference ?? ''),
            // Sprint 15 (PLT-39): which equipment, when the inspection is of one.
            template: [localized({ en: p.templateNameEn ?? null, ar: p.templateNameAr ?? null }, locale), p.subjectLabel]
              .filter(Boolean)
              .join(' · '),
            date: calendarDate(p.plannedOn ?? null),
            reason: p.reason ?? '',
            count: p.count ?? 1,
          });
        // Sprint 11 (O-175)
        case 'safety_event.reported':
        case 'safety_event.high_reported':
        case 'safety_event.critical_reported':
        case 'safety_event.investigation_assigned':
        case 'safety_event.investigation_unassigned':
        case 'safety_event.investigation_completed':
        case 'safety_event.verification_ready':
        case 'safety_event.returned':
        case 'safety_event.closed':
        case 'safety_event.voided':
        case 'safety_event.investigation_overdue':
        case 'safety_event.review_waiting':
        case 'safety_event.comment_added':
        case 'safety_event.significant_spill':
          return t(notification.type.replace('safety_event.', 'safety_event_') as 'safety_event_reported', {
            ref: ltr(p.eventReference ?? ''),
            type: localized({ en: p.typeNameEn ?? null, ar: p.typeNameAr ?? null }, locale),
            title: p.eventTitle ?? '',
            date: calendarDate(p.dueOn ?? null),
            reason: p.reason ?? '',
            count: p.count ?? 1,
            days: p.daysOverdue ?? 1,
          });
        // Sprint 12 (O-199)
        case 'risk_assessment.submitted':
        case 'risk_assessment.approved':
        case 'risk_assessment.returned':
        case 'risk_assessment.team_added':
        case 'risk_assessment.review_due':
        case 'risk_assessment.comment_added':
          return t(notification.type.replace('risk_assessment.', 'risk_assessment_') as 'risk_assessment_submitted', {
            ref: ltr(p.assessmentReference ?? ''),
            title: p.assessmentTitle ?? '',
            date: calendarDate(p.reviewDueOn ?? null),
          });
        // Sprint 13 (O-226)
        case 'permit.submitted':
        case 'permit.approval_required':
        case 'permit.changes_requested':
        case 'permit.rejected':
        case 'permit.approved':
        case 'permit.activated':
        case 'permit.suspended':
        case 'permit.resumed':
        case 'permit.extended':
        case 'permit.closure_requested':
        case 'permit.closed':
        case 'permit.expiring':
        case 'permit.expired':
        case 'permit.risk_assessment_changed':
        case 'permit.comment_added':
          return t(notification.type.replace('permit.', 'permit_') as 'permit_submitted', {
            ref: ltr(p.permitReference ?? ''),
            type: localized({ en: p.permitTypeEn ?? null, ar: p.permitTypeAr ?? null }, locale),
            step: localized({ en: p.stepNameEn ?? null, ar: p.stepNameAr ?? null }, locale),
            reason: p.reason ?? '',
            end: p.endsAt ? ltr(dateTime(p.endsAt)) : '',
          });
        // Sprint 14 (O-248, O-258)
        case 'toolbox_talk.confirmation_requested':
        case 'toolbox_talk.completed':
          return t(notification.type.replace('toolbox_talk.', 'toolbox_talk_') as 'toolbox_talk_completed', {
            ref: ltr(p.toolboxTalkReference ?? ''),
            topic: localized({ en: p.topicTitleEn ?? null, ar: p.topicTitleAr ?? null }, locale),
            date: calendarDate(p.talkDate ?? null),
          });
        case 'ppe.expiring':
        case 'ppe.expired':
        case 'ppe.low_stock':
          return t(notification.type.replace('ppe.', 'ppe_') as 'ppe_low_stock', {
            project: ltr(p.projectCode ?? ''),
            count: p.count ?? 1,
            item: localized({ en: p.itemNameEn ?? null, ar: p.itemNameAr ?? null }, locale),
            size: p.size ? ` (${ltr(p.size)})` : '',
            onHand: p.onHand ?? 0,
          });
        // Sprint 15 (O-279, US-100)
        case 'equipment.inspection_due':
        case 'equipment.inspection_overdue':
        case 'equipment.certificate_expiring':
        case 'equipment.certificate_expired':
        case 'equipment.unavailable':
        case 'equipment.released':
          return t(notification.type.replace('equipment.', 'equipment_') as 'equipment_unavailable', {
            project: ltr(p.projectCode ?? ''),
            count: p.count ?? 1,
            equipment: `${ltr(p.equipmentCode ?? '')} · ${p.equipmentName ?? ''}`,
          });
        // Sprint 16 (O-305)
        case 'emergency.plan_submitted':
        case 'emergency.plan_returned':
        case 'emergency.plan_approved':
        case 'emergency.plan_review_due':
        case 'emergency.plan_review_overdue':
        case 'emergency.drill_planned':
        case 'emergency.drill_closed':
        case 'emergency.drill_due':
        case 'emergency.drill_overdue':
        case 'emergency.drill_not_recorded':
        case 'emergency.response_started':
        case 'emergency.response_closed':
          return t(notification.type.replace('emergency.', 'emergency_') as 'emergency_drill_due', {
            project: ltr(p.projectCode ?? ''),
            revision: p.planRevision ?? 0,
            reason: p.reason ?? '',
            drill: `${ltr(p.drillReference ?? '')} · ${p.drillTitle ?? ''}`,
            drills: (p.drillTypes ?? []).map((type) => drillTypes(type as 'fire')).join(t('listSeparator')),
            response: `${ltr(p.responseReference ?? '')} · ${p.responseTitle ?? ''}`,
          });
        // Sprint 17 (O-327)
        case 'document.version_added':
          return t('document_version_added', {
            document: `${ltr(p.documentReference ?? '')} · ${p.documentTitle ?? ''}`,
            version: p.documentVersion ?? 1,
          });
        // Sprint 18 (O-347)
        case 'report.ready':
        case 'report.failed':
          return t(notification.type === 'report.ready' ? 'report_ready' : 'report_failed', {
            format: p.reportFormat ?? 'pdf',
            report: reportName(p.reportKey ?? '', p.recordReference ?? null),
          });
        // Sprint 9 (O-131)
        case 'sync.conflict':
          return t(p.again ? 'sync_conflict_again' : 'sync_conflict', { record: p.recordLabel ?? '' });
        case 'workforce.member.suspended':
          return t('workforceSuspended', {
            member: p.memberName ?? '',
            project,
            date: calendarDate(p.since ?? null),
          });
      }
    },
    [t, roles, statuses, drillTypes, calendarDate, date, dateTime, recordLabel, positionName, reportName, locale],
  );
}

/** "5 min ago", "2 h ago", "3 days ago", or the date after a week. */
export function useRelativeTime(): (time: number) => string {
  const t = useTranslations('notifications');
  const { dateTime } = useDateFormat();
  return useCallback(
    (time: number) => {
      const minutes = Math.floor((Date.now() - time) / 60_000);
      if (minutes < 1) return t('justNow');
      if (minutes < 60) return t('minutesAgo', { count: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return t('hoursAgo', { count: hours });
      const days = Math.floor(hours / 24);
      if (days < 7) return t('daysAgo', { count: days });
      return dateTime(time);
    },
    [t, dateTime],
  );
}
