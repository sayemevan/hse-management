'use client';

import { CALENDAR_LIMITS, type CalendarDayDto, weekOf } from '@hse/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import { cn } from '@/utils/cn';

import { EntryLine } from './calendar-entries';
import { calendarRange, dayOfKey } from './calendar-view';
import type { CalendarText } from './use-calendar-text';

export const countOf = (day: CalendarDayDto | undefined) =>
  Object.values(day?.counts ?? {}).reduce((sum, count) => sum + count, 0);

/** Whole weeks as a table. Arrow keys move between days, Enter opens one (US-118). */
export function CalendarMonth({
  days,
  found,
  shown,
  today,
  workingDays,
  text,
  wide,
  loading,
  onShow,
  onOpen,
}: {
  days: readonly string[];
  found: ReadonlyMap<string, CalendarDayDto>;
  shown: string;
  today: string;
  workingDays: readonly number[];
  text: CalendarText;
  /** Room for the first entries of a day; else only their number. */
  wide: boolean;
  /** The numbers aren't there yet. */
  loading: boolean;
  onShow: (day: string) => void;
  onOpen: (day: string) => void;
}) {
  const t = useTranslations('calendar');
  const rtl = useLocale().startsWith('ar');
  const table = useRef<HTMLTableElement>(null);
  const byKey = useRef(false);
  // The keyboard follows the day, also into the next month.
  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    table.current?.querySelector<HTMLElement>(`[data-day="${shown}"]`)?.focus();
  }, [shown]);
  const weeks = days.filter((_, index) => index % 7 === 0).map((first) => weekOf(first, weekdayOf(first)));
  const { min, max } = calendarRange(today);

  return (
    <table
      ref={table}
      role="grid"
      aria-label={text.month(shown)}
      aria-busy={loading}
      className="w-full table-fixed border-collapse"
    >
      <thead>
        <tr>
          {weeks[0]?.map((day) => (
            <th key={day} scope="col" className="p-1 text-xs font-medium text-muted-foreground sm:text-sm">
              <span aria-hidden>{text.weekday(day)}</span>
              <span className="sr-only">{text.weekdayLong(day)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((day) => {
              const its = found.get(day);
              const count = countOf(its);
              const off = !workingDays.includes(weekdayOf(day));
              const other = day.slice(0, 7) !== shown.slice(0, 7);
              const hijri = text.hijri(day, false);
              const lines = wide ? (its?.lines ?? []) : [];
              return (
                <td
                  key={day}
                  aria-selected={day === shown}
                  className={cn(
                    'border border-border p-0 align-top',
                    off && 'bg-muted',
                    day === shown && 'outline-2 -outline-offset-2 outline-primary',
                  )}
                >
                  <div className={cn('flex flex-col', wide && 'min-h-32')}>
                    <button
                      type="button"
                      data-day={day}
                      tabIndex={day === shown ? 0 : -1}
                      aria-current={day === today ? 'date' : undefined}
                      onClick={() => (wide ? onOpen(day) : onShow(day))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          onOpen(day);
                          return;
                        }
                        const next = dayOfKey(day, event.key, rtl);
                        if (!next || next < min || next > max) return;
                        event.preventDefault();
                        byKey.current = true;
                        onShow(next);
                      }}
                      className={cn(
                        'flex w-full gap-1 p-1 hover:bg-border focus-visible:outline-2',
                        wide ? 'min-h-9 items-center justify-between' : 'min-h-14 flex-col items-center',
                        other && 'text-muted-foreground',
                      )}
                    >
                      <span aria-hidden className="flex items-center gap-1">
                        <span
                          className={cn(
                            'flex size-7 items-center justify-center rounded-full text-sm',
                            day === today && 'bg-primary font-semibold text-primary-foreground',
                          )}
                        >
                          {Number(day.slice(8))}
                        </span>
                        {hijri && wide ? (
                          <span className="truncate text-xs text-muted-foreground">{hijri}</span>
                        ) : null}
                      </span>
                      {hijri && !wide ? (
                        <span aria-hidden className="max-w-full truncate text-[0.625rem] leading-none text-muted-foreground">
                          {hijri}
                        </span>
                      ) : null}
                      {count > 0 && !wide ? (
                        <span aria-hidden className="rounded-full bg-info-surface px-1.5 text-xs font-medium text-info-foreground">
                          {count}
                        </span>
                      ) : null}
                      <span className="sr-only">
                        {loading ? text.dayLong(day) : t('dayWithCount', { day: text.dayLong(day), count })}
                        {off ? ` ${t('dayOff')}` : ''}
                      </span>
                    </button>
                    {lines.length > 0 ? (
                      <ul className="flex flex-col pb-1">
                        {lines.map((entry) => (
                          <li key={`${entry.kind}-${entry.id}`} className="min-w-0">
                            <EntryLine entry={entry} text={text} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {wide && count > CALENDAR_LIMITS.lines ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => onOpen(day)}
                        className="px-1 pb-1 text-start text-xs font-medium text-primary hover:underline"
                      >
                        {t('more', { count: count - lines.length })}
                      </button>
                    ) : null}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
