import {
  type Language,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_TYPES,
  type NotificationCategory,
  notificationCategory,
  notificationCategoryName,
  type NotificationType,
} from '@hse/shared';
import { z } from 'zod';

import type { EmailContent } from './email-layout';
import { define } from './template-kit';

/** US-072: more than this in one category is "and 7 more". */
export const NOTIFICATION_LINES_MAX = 10;
const SUBJECT_MAX = 70;

const line = z.object({ text: z.string(), url: z.url() });
const common = {
  companyName: z.string(),
  notificationsUrl: z.url(),
  settingsUrl: z.url(),
};

/** The codes stand between isolates in the app's sentence; a subject line does without. */
const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '');

function clip(text: string, max: number): string {
  const letters = [...text];
  return letters.length <= max ? text : `${letters.slice(0, max - 1).join('').trimEnd()}…`;
}

const say = (language: Language, en: string, ar: string) => (language === 'ar' ? ar : en);

const why = (language: Language, companyName: string, settingsUrl: string) => ({
  fromName: companyName,
  footer: say(
    language,
    `You get this email from ${companyName} because your notification settings ask for it.`,
    `تصلك هذه الرسالة من \u2068${companyName}\u2069 لأن إعدادات الإشعارات لديك تطلب ذلك.`,
  ),
  footerLink: {
    label: say(language, 'Notification settings', 'إعدادات الإشعارات'),
    url: settingsUrl,
  },
});

const more = (language: Language, count: number) =>
  count > 0 ? say(language, `and ${String(count)} more`, `و${String(count)} أخرى`) : undefined;

/** The short subject of one urgent notification: "critical event reported on RMX-02". */
function urgentSubject(language: Language, type: NotificationType, project: string): string | null {
  const at = project ? say(language, ` on ${project}`, ` في ${project}`) : '';
  switch (type) {
    case 'safety_event.critical_reported':
      return say(language, `critical event reported${at}`, `بلاغ عن حدث حرج${at}`);
    case 'safety_event.high_reported':
      return say(language, `high severity event reported${at}`, `بلاغ عن حدث عالي الخطورة${at}`);
    case 'safety_event.significant_spill':
      return say(language, `significant spill${at}`, `انسكاب جسيم${at}`);
    case 'permit.suspended':
      return say(language, `permit suspended${at}`, `إيقاف تصريح${at}`);
    case 'permit.expired':
      return say(language, `permit expired${at}`, `انتهاء تصريح${at}`);
    case 'emergency.response_started':
      return say(language, `emergency${at}`, `حالة طوارئ${at}`);
    case 'equipment.unavailable':
      return say(language, `equipment out of use${at}`, `معدة خارج الخدمة${at}`);
    default:
      return null;
  }
}

/** The button under a single notification. */
function openLabel(language: Language, type: NotificationType): string {
  switch (type.split('.')[0]) {
    case 'safety_event':
      return say(language, 'Open the event', 'افتح الحدث');
    case 'permit':
      return say(language, 'Open the permit', 'افتح التصريح');
    case 'action':
      return say(language, 'Open the action', 'افتح الإجراء');
    case 'inspection':
      return say(language, 'Open the inspection', 'افتح التفتيش');
    default:
      return say(language, 'Open', 'افتح');
  }
}

const COUNTS: Record<NotificationCategory, [one: string, many: string]> = {
  urgent: ['urgent', 'urgent'],
  tasks: ['task', 'tasks'],
  reminders: ['reminder', 'reminders'],
  updates: ['update', 'updates'],
  comments: ['comment', 'comments'],
  access: ['access change', 'access changes'],
  administration: ['administration notice', 'administration notices'],
  subscription: ['subscription notice', 'subscription notices'],
  reports: ['report', 'reports'],
};

function countText(language: Language, category: NotificationCategory, count: number): string {
  // Arabic counts change the noun; the name of the category with its number is always right.
  if (language === 'ar') return `${notificationCategoryName(category, 'ar')} ${String(count)}`;
  return `${String(count)} ${COUNTS[category][count === 1 ? 0 : 1]}`;
}

/** `Sunday, 3 January` in the company's time zone, Western digits. */
function longDay(language: Language, epochMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat(`${language === 'ar' ? 'ar' : 'en-GB'}-u-ca-gregory-nu-latn`, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  }).formatToParts(epochMs);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('weekday')}${say(language, ', ', '، ')}${part('day')} ${part('month')}`;
}

/** US-072: made by the job `notifications.email` from stored notifications (T-184). */
export const NOTIFICATION_EMAIL_TEMPLATES = {
  'notification.urgent': define({
    data: z.object({
      ...common,
      lines: z
        .array(line.extend({ type: z.enum(NOTIFICATION_TYPES), projectCode: z.string() }))
        .min(1),
      total: z.number().int(),
    }),
    secrets: null,
    content: (language, data): EmailContent => {
      const [first] = data.lines;
      const urgent = data.lines.filter((item) => notificationCategory(item.type) === 'urgent');
      const word = notificationCategoryName('urgent', language);
      const base = why(language, data.companyName, data.settingsUrl);
      if (first && data.total === 1) {
        const short = urgentSubject(language, first.type, first.projectCode);
        const subject = short ? `${word}: ${short}` : clip(plain(first.text), SUBJECT_MAX);
        return {
          subject,
          heading: short ? subject : say(language, 'New notification', 'إشعار جديد'),
          paragraphs: [first.text],
          action: { label: openLabel(language, first.type), url: first.url },
          ...base,
        };
      }
      const count = String(data.total);
      const title =
        urgent.length === data.lines.length
          ? say(language, `Urgent: ${count} notifications`, `عاجل: ${count} من الإشعارات`)
          : say(language, `${count} new notifications`, `إشعارات جديدة: ${count}`);
      const marked = urgent.length > 0 && urgent.length < data.lines.length;
      return {
        subject: marked
          ? `${title}${say(language, `, ${String(urgent.length)} urgent`, `، منها عاجل: ${String(urgent.length)}`)}`
          : title,
        heading: title,
        paragraphs: [],
        sections: [
          {
            lines: data.lines.map((item) => ({
              text: marked && urgent.includes(item) ? `${word}: ${item.text}` : item.text,
              url: item.url,
            })),
            more: more(language, data.total - data.lines.length),
          },
        ],
        action: {
          label: say(language, 'Open notifications', 'افتح الإشعارات'),
          url: data.notificationsUrl,
        },
        ...base,
      };
    },
  }),

  'notification.summary': define({
    data: z.object({
      ...common,
      at: z.number().int(),
      timeZone: z.string(),
      sections: z
        .array(
          z.object({
            category: z.enum(NOTIFICATION_CATEGORIES),
            total: z.number().int(),
            lines: z.array(line).min(1),
          }),
        )
        .min(1),
    }),
    secrets: null,
    content: (language, data): EmailContent => {
      const day = longDay(language, data.at, data.timeZone);
      const heading = say(language, `Your summary for ${day}`, `ملخصك ليوم ${day}`);
      let subject = heading;
      for (const [index, section] of data.sections.entries()) {
        const separator = index === 0 ? ': ' : say(language, ', ', '، ');
        const longer = `${subject}${separator}${countText(language, section.category, section.total)}`;
        if (longer.length > SUBJECT_MAX) break;
        subject = longer;
      }
      return {
        subject,
        heading,
        paragraphs: [],
        sections: data.sections.map((section) => ({
          title: `${notificationCategoryName(section.category, language)} (${String(section.total)})`,
          lines: section.lines,
          more: more(language, section.total - section.lines.length),
        })),
        action: {
          label: say(language, 'Open notifications', 'افتح الإشعارات'),
          url: data.notificationsUrl,
        },
        ...why(language, data.companyName, data.settingsUrl),
      };
    },
  }),
} as const;
