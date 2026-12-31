import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CATEGORY_RULES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_REGISTRY,
  NOTIFICATION_TYPES,
  type NotificationParams,
  notificationSentence,
  type NotificationType,
  resolvePreferences,
} from '@hse/shared';
import { describe, expect, it } from 'vitest';

/**
 * T-185: every sentence as the web app wrote it before the move, in both languages, for the 105
 * types of that time (102 and the three of Part 1) with many values. Written once from the old code; never regenerate it.
 */
interface Row {
  type: string;
  empty?: true;
  params?: NotificationParams;
  format?: '12h';
  en: string;
  ar: string;
}
const before = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/notification-sentences.json'), 'utf8'),
) as { base: NotificationParams; rows: Row[] };

const zone = { timeZone: 'Asia/Riyadh' } as const;
const FORMAT = { dateFormat: 'DD/MM/YYYY', timeFormat: '24h', ...zone } as const;
const FORMAT_12H = { dateFormat: 'MM/DD/YYYY', timeFormat: '12h', ...zone } as const;

describe('T-185 the notification sentences', () => {
  it.each(['en', 'ar'] as const)('are the same as before the move (%s)', (locale) => {
    expect(new Set(before.rows.map((row) => row.type)).size).toBe(105);
    for (const row of before.rows) {
      const params = row.empty ? {} : { ...before.base, ...row.params };
      const text = notificationSentence(
        { type: row.type as NotificationType, params },
        { ...(row.format ? FORMAT_12H : FORMAT), locale },
      );
      expect({ type: row.type, params: row.params, text }).toEqual({
        type: row.type,
        params: row.params,
        text: row[locale],
      });
    }
  });

  it.each(['en', 'ar'] as const)('exist for every type, without a hole (%s)', (locale) => {
    for (const type of NOTIFICATION_TYPES) {
      const text = notificationSentence({ type, params: before.base }, { ...FORMAT, locale });
      expect(text, type).toMatch(/\p{L}{2}/u);
      expect(text, type).not.toMatch(/undefined|null|[{}]/);
    }
  });

  it('the new ones read well', () => {
    const say = (type: NotificationType, params: NotificationParams) =>
      notificationSentence({ type, params }, { ...FORMAT, locale: 'en' }).replace(/[\u2066\u2069]/g, '');
    const doc = { documentReference: 'RMX-02-DOC-0007', documentTitle: 'Insurance', expiresOn: '2027-03-31' };
    expect(say('document.expiring', { ...doc, count: 1, daysLeft: 30 })).toBe(
      'Document RMX-02-DOC-0007 · Insurance expires soon (31/03/2027).',
    );
    expect(say('document.expiring', { ...doc, count: 1, daysLeft: 0 })).toBe(
      'Document RMX-02-DOC-0007 · Insurance expires today (31/03/2027).',
    );
    expect(say('document.expiring', { count: 3 })).toBe('3 documents expire soon in the company library.');
    expect(say('document.expired', { count: 2, projectCode: 'RMX-02', projectName: 'Metro' })).toBe(
      '2 documents have expired in RMX-02 · Metro.',
    );
    expect(say('project.end_date_passed', { projectCode: 'RMX-02', projectName: 'Metro', dueOn: '2027-01-02' })).toBe(
      'RMX-02 · Metro passed its expected completion date (02/01/2027). Change the date, or set the project to Completed.',
    );
  });
});

describe('PLT-48 categories and preferences', () => {
  it('every category has types, and every comment is a comment', () => {
    const used = new Set(Object.values(NOTIFICATION_REGISTRY).map((entry) => entry.category));
    expect([...used].sort()).toEqual([...NOTIFICATION_CATEGORIES].sort());
    for (const type of NOTIFICATION_TYPES)
      expect(NOTIFICATION_REGISTRY[type].category === 'comments', type).toBe(type.endsWith('.comment_added'));
  });

  it('takes the own choice, then the company, then the platform', () => {
    const rows = resolvePreferences(
      { comments: { inApp: false, email: 'daily' }, tasks: { inApp: null, email: 'instant' } },
      { comments: { inApp: true, email: null }, urgent: { inApp: false, email: 'off' } },
    );
    const of = (category: string) => rows.find((row) => row.category === category);
    expect(of('comments')).toMatchObject({ inApp: true, email: 'daily', source: 'own' });
    expect(of('tasks')).toMatchObject({ inApp: true, email: 'instant', source: 'company' });
    // A stored "off" never hides what is always shown.
    expect(of('urgent')).toMatchObject({ inApp: true, email: 'off' });
    expect(of('updates')).toMatchObject({ inApp: true, email: CATEGORY_RULES.updates.email, source: 'platform' });
    expect(of('subscription')).toMatchObject({ email: null, hasEmail: false });
  });
});
