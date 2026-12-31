import { IntlMessageFormat } from 'intl-messageformat';

import { localized } from '../inspections/inspection-contracts';
import { REPORT_LABELS, type ReportLabelGroup } from '../reports/report-labels';
import {
  type DateFormatOptions,
  formatCalendarDate,
  formatDateParts,
  ltrText,
} from '../utils/company-date';
import type { NotificationParams, NotificationType } from './notification-contracts';
import { NOTIFICATION_REGISTRY } from './notification-registry';
import { NOTIFICATION_TEXTS, type NotificationTextKey } from './notification-texts';

export interface SentenceOptions extends DateFormatOptions {
  /** `en` or `ar`: the language of the sentence and of the names inside it. */
  locale: 'en' | 'ar';
}

type Language = 'en' | 'ar';

/** As the web app formats (O-10): Arabic plural rules, Western digits. */
const FORMAT_LOCALE = { en: 'en', ar: 'ar-u-nu-latn' } as const;
const compiled = new Map<string, IntlMessageFormat>();

function format(
  key: NotificationTextKey,
  language: Language,
  values: Record<string, string | number>,
): string {
  const id = `${language}:${key}`;
  let message = compiled.get(id);
  if (!message) {
    message = new IntlMessageFormat(NOTIFICATION_TEXTS[key][language], FORMAT_LOCALE[language]);
    compiled.set(id, message);
  }
  return String(message.format(values));
}

/** A name from the label lists; an unknown value (from a newer version) is left as it is. */
function labelOf(group: ReportLabelGroup, value: string | null | undefined, language: Language) {
  if (!value) return '';
  const names = REPORT_LABELS[group] as Record<string, Record<Language, string> | undefined>;
  return names[value]?.[language] ?? value;
}

const RECORD_TYPES = {
  certificate: 'certificateType',
  document: 'documentType',
  medical: 'medicalResult',
} as const satisfies Record<string, ReportLabelGroup>;

/** A certificate, training, medical check or document of a person (O-83). */
function recordLabel(p: NotificationParams, language: Language): string {
  const name = p.recordName ?? null;
  const group = RECORD_TYPES[(p.recordKind ?? 'training') as keyof typeof RECORD_TYPES] as
    | ReportLabelGroup
    | undefined;
  if (!group || !p.recordType) return name ?? '';
  const type = labelOf(group, p.recordType, language);
  if (p.recordType === 'other') return name ?? type;
  return name ? `${type} · ${name}` : type;
}

/** A report as it is named in My report files. */
export function reportDisplayName(
  key: string,
  recordReference: string | null,
  locale: string,
): string {
  const language = locale.startsWith('ar') ? 'ar' : 'en';
  const names = REPORT_LABELS.reportName as Record<string, Record<Language, string> | undefined>;
  const name = names[key.replace('.', '_')]?.[language] ?? { en: 'Report', ar: 'تقرير' }[language];
  return recordReference ? `${name} ${ltrText(recordReference)}` : name;
}

/** Every value a sentence may name. A sentence takes what it needs. */
function valuesOf(
  type: NotificationType,
  p: NotificationParams,
  options: SentenceOptions,
): Record<string, string | number> {
  const language = options.locale;
  const pick = (en?: string | null, ar?: string | null) =>
    localized({ en: en ?? null, ar: ar ?? null }, language);
  const day = (iso?: string | null) => formatCalendarDate(iso ?? null, options);
  const moment = (time?: number | null) => (time == null ? '—' : formatDateParts(time, options, false));
  const named = (code?: string | null, name?: string | null) =>
    `${ltrText(code ?? '')} · ${name ?? ''}`;
  const area = type.split('.')[0];
  const code = ltrText(p.projectCode ?? '');
  return {
    // These modules name a project by its code only, the others with its name.
    project: ['ppe', 'equipment', 'emergency', 'inspection'].includes(area ?? '')
      ? code
      : p.projectCode
        ? named(p.projectCode, p.projectName)
        : '',
    role: labelOf('role', p.roleCode, language),
    status: labelOf('projectStatus', p.status, language),
    member: p.memberName ?? '',
    user: p.userName ?? '',
    reminder: (p.reminder ?? '').replace('subscription.', ''),
    reason: p.reason ?? '',
    record: area === 'sync' ? (p.recordLabel ?? '') : recordLabel(p, language),
    position: p.positionName
      ? (labelOf('workforceSeed', p.positionKey, language) !== p.positionKey &&
          labelOf('workforceSeed', p.positionKey, language)) ||
        p.positionName
      : '',
    count: p.count ?? (type === 'workforce.attention.digest' ? 0 : 1),
    expired: p.expired ?? 0,
    expiring: p.expiring ?? 0,
    ending: p.ending ?? 0,
    overdue: p.overdue ?? 0,
    dueToday: p.dueToday ?? 0,
    critical: p.critical ?? 0,
    days: ['action', 'safety_event'].includes(area ?? '') ? (p.daysOverdue ?? 1) : (p.daysLeft ?? 0),
    ref: ltrText(
      {
        action: p.actionReference,
        inspection: p.inspectionReference,
        safety_event: p.eventReference,
        risk_assessment: p.assessmentReference,
        permit: p.permitReference,
        toolbox_talk: p.toolboxTalkReference,
      }[area ?? ''] ?? '',
    ),
    title: { action: p.actionTitle, safety_event: p.eventTitle, risk_assessment: p.assessmentTitle }[
      area ?? ''
    ] ?? '',
    // Sprint 15 (PLT-39): which equipment, when the inspection is of one.
    template: [pick(p.templateNameEn, p.templateNameAr), p.subjectLabel].filter(Boolean).join(' · '),
    type:
      area === 'permit' ? pick(p.permitTypeEn, p.permitTypeAr) : pick(p.typeNameEn, p.typeNameAr),
    step: pick(p.stepNameEn, p.stepNameAr),
    topic: pick(p.topicTitleEn, p.topicTitleAr),
    item: pick(p.itemNameEn, p.itemNameAr),
    size: p.size ? ` (${ltrText(p.size)})` : '',
    onHand: p.onHand ?? 0,
    end: p.endsAt ? ltrText(formatDateParts(p.endsAt, options, true)) : '',
    equipment: named(p.equipmentCode, p.equipmentName),
    revision: p.planRevision ?? 0,
    drill: named(p.drillReference, p.drillTitle),
    drills: (p.drillTypes ?? [])
      .map((drill) => labelOf('drillType', drill, language))
      .join(NOTIFICATION_TEXTS.listSeparator[language]),
    response: named(p.responseReference, p.responseTitle),
    document: named(p.documentReference, p.documentTitle),
    version: p.documentVersion ?? 1,
    library: p.projectCode ? named(p.projectCode, p.projectName) : NOTIFICATION_TEXTS.companyLibrary[language],
    format: p.reportFormat ?? 'pdf',
    report: reportDisplayName(p.reportKey ?? '', p.recordReference ?? null, language),
    date: dateOf(type, p, day, moment),
  };
}

function dateOf(
  type: NotificationType,
  p: NotificationParams,
  day: (iso?: string | null) => string,
  moment: (time?: number | null) => string,
): string {
  switch (type) {
    case 'project.member.access_ending':
      return day(p.validUntil);
    case 'subscription.reminder':
    case 'subscription.trial_extended':
      return moment(p.deadline);
    case 'workforce.record.expiring':
    case 'document.expiring':
    case 'document.expired':
      return day(p.expiresOn);
    case 'workforce.assignment.added':
      return day(p.startDate);
    case 'workforce.member.suspended':
      return day(p.since);
    case 'project.end_date_passed':
      return day(p.dueOn);
    default:
      if (type.startsWith('inspection.')) return day(p.plannedOn);
      if (type.startsWith('risk_assessment.')) return day(p.reviewDueOn);
      if (type.startsWith('toolbox_talk.')) return day(p.talkDate);
      return day(p.dueOn);
  }
}

/**
 * T-185: the sentence of a notification in one language, from its type and parameters (T-40).
 * Old notifications follow a language switch because nothing is stored as text.
 */
export function notificationSentence(
  notification: { type: NotificationType; params: NotificationParams },
  options: SentenceOptions,
): string {
  const { type, params } = notification;
  // A type of a newer version, in an app that is still open on an older one.
  const definition = (NOTIFICATION_REGISTRY as Partial<typeof NOTIFICATION_REGISTRY>)[type];
  if (!definition) return '';
  const { sentence } = definition;
  const key = typeof sentence === 'function' ? sentence(params) : sentence;
  return format(key, options.locale, valuesOf(type, params, options));
}
