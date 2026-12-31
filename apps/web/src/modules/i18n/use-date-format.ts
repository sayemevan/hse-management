'use client';

import {
  type DateFormatOptions,
  DEFAULT_COMPANY_SETTINGS,
  formatCalendarDate,
  formatDateParts,
} from '@hse/shared';
import { useLocale } from 'next-intl';
import { useCallback, useMemo } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';
import { useCompany } from '@/modules/tenant/tenant-provider';

/** `date(ms)` and `dateTime(ms)` for the signed-in user; `—` for null. */
export function useDateFormat() {
  const { user } = useAuth();
  const company = useCompany();
  const locale = useLocale().startsWith('ar') ? 'ar' : 'en';
  const options = useMemo<DateFormatOptions>(
    () => ({
      dateFormat: user?.companySettings?.dateFormat ?? DEFAULT_COMPANY_SETTINGS.dateFormat,
      timeFormat: user?.companySettings?.timeFormat ?? DEFAULT_COMPANY_SETTINGS.timeFormat,
      timeZone: user?.effectiveTimeZone ?? company?.timeZone ?? 'Asia/Riyadh',
      locale,
    }),
    [user, company, locale],
  );
  const date = useCallback(
    (time: number | null) => (time === null ? '—' : formatDateParts(time, options, false)),
    [options],
  );
  const dateTime = useCallback(
    (time: number | null) => (time === null ? '—' : formatDateParts(time, options, true)),
    [options],
  );
  /** A calendar day `YYYY-MM-DD` (project dates, T-36) in the company's date format. */
  const calendarDate = useCallback(
    (iso: string | null) => formatCalendarDate(iso, options),
    [options],
  );
  return { date, dateTime, calendarDate, options };
}
