'use client';

import { type AuditValue, NOTIFICATION_CATEGORIES, notificationCategoryName } from '@hse/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { usePermissionName } from '@/modules/access/use-permission-name';
import { useMoney } from '@/modules/billing/money';
import { useDateFormat } from '@/modules/i18n/use-date-format';

/** Times are stored as milliseconds; no other number of an entry is this large. */
const TIME_FROM = Date.UTC(2020, 0, 1);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** The words of the audit log: actions, records, field names and values in the reader's language. */
export function useAuditText() {
  const t = useTranslations('auditLog');
  const locale = useLocale();
  const roles = useTranslations('roles');
  const permission = usePermissionName();
  const money = useMoney();
  const { calendarDate, dateTime } = useDateFormat();

  const action = useCallback(
    (code: string) => {
      const key = `actions.${code.replaceAll('.', '_')}` as 'actions.audit_viewed';
      return t.has(key) ? t(key) : code;
    },
    [t],
  );
  const recordType = useCallback(
    (type: string) => {
      const key = `records.${type}` as 'records.user';
      return t.has(key) ? t(key) : type;
    },
    [t],
  );
  /** An unknown field by its key. */
  const field = useCallback(
    (name: string) => {
      // Notification defaults: "updates.email" (PLT-48).
      const [first, second] = name.split('.');
      const category = NOTIFICATION_CATEGORIES.find((item) => item === first);
      if (category && (second === 'email' || second === 'inApp'))
        return t('ofCategory', {
          category: notificationCategoryName(category, locale),
          field: t(`fields.${second}`),
        });
      const key = `fields.${name}` as 'fields.name';
      return t.has(key) ? t(key) : name;
    },
    [t, locale],
  );
  const value = useCallback(
    (name: string, content: AuditValue, ofRole: boolean): string => {
      if (content === null || content === '') return '—';
      if (typeof content === 'boolean') return content ? t('yes') : t('no');
      if (typeof content === 'number') {
        if (name.endsWith('Halalas')) return money(content / 100);
        if (name === 'monthlyPrice' || name === 'annualPrice') return money(content);
        return content >= TIME_FROM ? dateTime(content) : String(content);
      }
      if (Array.isArray(content)) {
        const words = content.map((item) => {
          if (ofRole) return permission(item);
          return name === 'fields' || name === 'changedFields' ? field(item) : item;
        });
        return words.length > 0 ? words.join(t('separator')) : '—';
      }
      if (name === 'roleCode' && roles.has(content as 'worker')) return roles(content as 'worker');
      if (ISO_DATE.test(content)) return calendarDate(content);
      if (ISO_TIME.test(content)) return dateTime(Date.parse(content));
      const word = `values.${content}` as 'values.active';
      return /^[a-z_]+$/.test(content) && t.has(word) ? t(word) : content;
    },
    [t, roles, permission, money, calendarDate, dateTime, field],
  );
  return { action, recordType, field, value };
}
