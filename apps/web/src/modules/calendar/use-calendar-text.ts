'use client';

import {
  type CalendarEntryDto,
  DEFAULT_COMPANY_SETTINGS,
  type EquipmentCertificateType,
  hijriDate,
  type RecordKind,
  zonedIsoDate,
} from '@hse/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { useRecordLabel } from '@/modules/workforce/workforce-ui';

/** The words of days and entries. Days and times are the company's (T-189). */
export function useCalendarText() {
  const t = useTranslations('calendar');
  const certificate = useTranslations('equipment.certificates.type');
  const recordLabel = useRecordLabel();
  const pick = useLocalized();
  const locale = useLocale().startsWith('ar') ? 'ar' : 'en';
  const { user } = useAuth();
  const settings = user?.companySettings ?? null;
  const timeZone = useCompany()?.timeZone ?? 'Asia/Riyadh';
  const timeFormat = settings?.timeFormat ?? DEFAULT_COMPANY_SETTINGS.timeFormat;
  const withHijri = settings?.showHijriDates ?? false;

  return useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) => {
      const formatter = new Intl.DateTimeFormat(`${locale}-u-ca-gregory-nu-latn`, {
        ...options,
        timeZone: 'UTC',
      });
      return (day: string) => formatter.format(Date.parse(`${day}T12:00:00Z`));
    };
    const clock = new Intl.DateTimeFormat(`${locale}-u-nu-latn`, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
    });
    const time = (instant: number) => clock.format(instant);
    return {
      weekday: format({ weekday: 'short' }),
      weekdayLong: format({ weekday: 'long' }),
      dayMonth: format({ day: 'numeric', month: 'short' }),
      dayLong: format({ weekday: 'long', day: 'numeric', month: 'long' }),
      full: format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      month: format({ month: 'long', year: 'numeric' }),
      /** The second date of a day: null when the company hasn't switched it on (O-382). */
      hijri: (day: string, long: boolean): string | null => {
        if (!withHijri) return null;
        const date = hijriDate(day, locale);
        return long
          ? `${date.day} ${date.month} ${date.year}`
          : date.day === '1'
            ? `${date.day} ${date.month}`
            : date.day;
      },
      kind: (entry: CalendarEntryDto) => {
        if (entry.kind !== 'worker_record') return t(`kind.${entry.kind}`);
        return entry.record
          ? t(`recordKind.${entry.record.kind as RecordKind}`)
          : t('kind.worker_record');
      },
      title: (entry: CalendarEntryDto): string => pick(entry.title),
      detail: (entry: CalendarEntryDto): string | null => {
        const { record } = entry;
        if (!record || record.kind === 'medical') return null;
        return record.kind === 'equipment'
          ? (record.name ?? certificate(record.type as EquipmentCertificateType))
          : recordLabel({ ...record, kind: record.kind as RecordKind });
      },
      /** For a narrow line: only the start on the day it starts. */
      shortTime: ({ date, startsAt, endsAt, allDay }: CalendarEntryDto): string | null => {
        if (startsAt === null || allDay) return null;
        return zonedIsoDate(startsAt, timeZone) < date && endsAt !== null
          ? t('until', { time: time(endsAt) })
          : time(startsAt);
      },
      /** "07:00", "22:00 – 02:00", or how much of this day a longer permit takes. */
      time: ({ date, startsAt, endsAt, allDay }: CalendarEntryDto): string | null => {
        if (startsAt === null) return null;
        if (allDay) return t('allDay');
        if (endsAt === null || endsAt === startsAt) return time(startsAt);
        if (zonedIsoDate(startsAt, timeZone) < date) return t('until', { time: time(endsAt) });
        if (zonedIsoDate(endsAt, timeZone) > date) return t('from', { time: time(startsAt) });
        return t('between', { from: time(startsAt), to: time(endsAt) });
      },
    };
  }, [t, certificate, recordLabel, pick, locale, timeZone, timeFormat, withHijri]);
}
export type CalendarText = ReturnType<typeof useCalendarText>;
