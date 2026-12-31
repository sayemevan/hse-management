'use client';

import {
  CALENDAR_LIMITS,
  CALENDAR_TYPES,
  type CalendarDayDto,
  type CalendarEntriesDto,
  type CalendarEntryDto,
  type CalendarType,
  DEFAULT_COMPANY_SETTINGS,
  monthPage,
  weekOf,
  zonedIsoDate,
} from '@hse/shared';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { TabList } from '@/components/ui/tab-list';
import { useSave } from '@/modules/app/use-save';
import { useAuth } from '@/modules/auth/auth-provider';
import { type DashboardState, useDashboard } from '@/modules/dashboard/use-dashboard';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions } from '@/modules/filters/filter-defs';
import { useUrlFilters } from '@/modules/filters/use-url-filters';
import { projectOptions } from '@/modules/notifications/notifications-screen';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { cn } from '@/utils/cn';

import { EntryCard, entryKey, EntryList } from './calendar-entries';
import { CalendarMonth } from './calendar-month';
import {
  CALENDAR_VIEWS,
  calendarRange,
  type CalendarView,
  shownDay,
  stepped,
  todayFirst,
} from './calendar-view';
import { type CalendarAsk, calendarService } from './calendar.service';
import { type CalendarText, useCalendarText } from './use-calendar-text';

const FILTERS = ['type', 'project'] as const;
const PLACE = ['view', 'date', 'scope'] as const;

const WIDE = '(min-width: 1024px)';
const watchWidth = (changed: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => {
    query.removeEventListener('change', changed);
  };
};
/** From 1024 px there is room for columns (US-118). */
const useWide = () =>
  useSyncExternalStore(
    watchWidth,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );

/** US-118: what is planned, due or expiring, by day, week or month. */
export function CalendarScreen() {
  const t = useTranslations('calendar');
  const text = useCalendarText();
  const wide = useWide();
  const { user } = useAuth();
  const timeZone = useCompany()?.timeZone ?? 'Asia/Riyadh';
  const [now] = useState(() => Date.now());
  const today = zonedIsoDate(now, timeZone);
  const weekStart = user?.companySettings?.weekStart ?? DEFAULT_COMPANY_SETTINGS.weekStart;
  const workingDays = user?.companySettings?.workingDays ?? DEFAULT_COMPANY_SETTINGS.workingDays;

  const place = useUrlFilters(PLACE);
  const filters = useUrlFilters(FILTERS);
  const projects = useOptions(projectOptions);
  const view = CALENDAR_VIEWS.find((name) => name === place.values.view) ?? 'week';
  const scope = place.values.scope === 'projects' ? 'projects' : 'mine';
  const day = shownDay(place.values.date, today);
  const go = (changes: { view?: CalendarView; date?: string }) => {
    place.set({
      ...(changes.view ? { view: changes.view === 'week' ? null : changes.view } : {}),
      ...(changes.date ? { date: changes.date === today ? null : changes.date } : {}),
    });
  };

  const type = CALENDAR_TYPES.find((name) => name === filters.values.type);
  const { project } = filters.values;
  const days = useMemo(
    () => (view === 'day' ? [day] : view === 'week' ? weekOf(day, weekStart) : monthPage(day, weekStart)),
    [view, day, weekStart],
  );
  const from = days[0] ?? day;
  const to = days.at(-1) ?? day;
  const ask = useMemo(
    (): CalendarAsk => ({ from, to, scope, ...(type ? { type } : {}), ...(project ? { project } : {}) }),
    [from, to, scope, type, project],
  );
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'type',
        label: t('typeFilter'),
        options: CALENDAR_TYPES.map((value) => ({ value, label: t(`type.${value}`) })),
      },
      { kind: 'select', name: 'project', label: t('project'), options: projects },
    ],
    [t, projects],
  );

  const { min, max } = calendarRange(today);
  const step = (direction: 1 | -1) => {
    const next = stepped(day, view, direction, today);
    return (
      <Button
        variant="secondary"
        size="icon"
        aria-label={t(`${direction === 1 ? 'next' : 'previous'}.${view}`)}
        disabled={next === null}
        onClick={() => {
          if (next) go({ date: next });
        }}
      >
        {direction === 1 ? (
          <ChevronRight aria-hidden className="size-5 rtl:-scale-x-100" />
        ) : (
          <ChevronLeft aria-hidden className="size-5 rtl:-scale-x-100" />
        )}
      </Button>
    );
  };
  const heading =
    view === 'month'
      ? text.month(day)
      : view === 'day'
        ? text.full(day)
        : t('weekOf', { from: text.dayMonth(from), to: text.dayMonth(to), year: to.slice(0, 4) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      <TabList
        label={t('scopeLabel')}
        tabs={(['mine', 'projects'] as const).map((value) => ({ value, label: t(`scope.${value}`) }))}
        value={scope}
        onChange={(value) => {
          place.set({ scope: value === 'mine' ? null : value });
        }}
      />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div role="group" aria-label={t('viewLabel')} className="flex gap-1">
          {CALENDAR_VIEWS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === view}
              onClick={() => {
                go({ view: name });
              }}
              className={cn(
                'min-h-12 flex-1 rounded-lg border px-4 font-medium lg:flex-none',
                name === view
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border hover:bg-muted',
              )}
            >
              {t(`view.${name}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {step(-1)}
          <Button
            variant="secondary"
            onClick={() => {
              go({ date: today });
            }}
          >
            {t('today')}
          </Button>
          {step(1)}
          <div className="w-44">
            <Input
              type="date"
              dir="ltr"
              aria-label={t('goTo')}
              min={min}
              max={max}
              value={day}
              onChange={(event) => {
                const { value } = event.target;
                if (value && shownDay(value, today) === value) go({ date: value });
              }}
            />
          </div>
        </div>
      </div>
      <FilterBar filters={filters} defs={defs} />
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 aria-live="polite" className="text-xl font-semibold">
          {heading}
        </h2>
        {view === 'day' && text.hijri(day, true) ? (
          <span className="text-sm text-muted-foreground">{text.hijri(day, true)}</span>
        ) : null}
      </div>
      {view === 'month' ? (
        <Month
          ask={ask}
          days={days}
          day={day}
          today={today}
          workingDays={workingDays}
          text={text}
          wide={wide}
          onShow={(date) => {
            go({ date });
          }}
          onOpen={(date) => {
            go({ date, view: 'day' });
          }}
        />
      ) : (
        <Entries
          ask={ask}
          days={days}
          today={today}
          workingDays={workingDays}
          text={text}
          wide={wide}
          onOpen={(date) => {
            go({ date, view: 'day' });
          }}
        />
      )}
    </div>
  );
}

const nameOf = (what: string, ask: CalendarAsk) => `calendar:${what}:${JSON.stringify(ask)}`;

/** No connection, everything failed, or the types that couldn't be read by name. */
function Problems<T extends { unavailable: CalendarType[] }>({ state }: { state: DashboardState<T> }) {
  const t = useTranslations('calendar');
  const tc = useTranslations('common');
  if (!state.online) return <Alert tone="info">{t('offline')}</Alert>;
  const parts = state.value?.unavailable ?? [];
  if (state.loading || (!state.error && parts.length === 0)) return null;
  return (
    <Alert tone="warning">
      {state.error
        ? t('failed')
        : t('unavailable', {
            parts: parts.map((part) => t(`type.${part}`)).join(t('separator')),
          })}{' '}
      <button type="button" className="font-medium underline" onClick={state.refresh}>
        {tc('retry')}
      </button>
    </Alert>
  );
}

function Refresh<T>({ state }: { state: DashboardState<T> }) {
  const t = useTranslations('calendar');
  return (
    <Button
      variant="link"
      size="sm"
      className="self-start px-0 print:hidden"
      disabled={state.loading || !state.online}
      onClick={state.refresh}
    >
      <RefreshCw aria-hidden className={cn('size-4', state.loading && 'animate-spin')} />
      {t('refresh')}
    </Button>
  );
}

function Loading() {
  const t = useTranslations('common');
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Spinner />
      {t('loading')}
    </p>
  );
}

function Month({
  ask,
  days,
  day,
  today,
  workingDays,
  text,
  wide,
  onShow,
  onOpen,
}: {
  ask: CalendarAsk;
  days: readonly string[];
  day: string;
  today: string;
  workingDays: readonly number[];
  text: CalendarText;
  wide: boolean;
  onShow: (day: string) => void;
  onOpen: (day: string) => void;
}) {
  const lines = wide ? CALENDAR_LIMITS.lines : 0;
  const state = useDashboard(
    useCallback(() => calendarService.days(ask, lines), [ask, lines]),
    nameOf(`days${String(lines)}`, ask),
  );
  const found = useMemo(
    () => new Map((state.value?.days ?? []).map((row): [string, CalendarDayDto] => [row.date, row])),
    [state.value],
  );
  const ofDay = useMemo(() => ({ ...ask, from: day, to: day }), [ask, day]);
  return (
    <>
      <Problems state={state} />
      <CalendarMonth
        days={days}
        found={found}
        shown={day}
        today={today}
        workingDays={workingDays}
        text={text}
        wide={wide}
        loading={!state.value}
        onShow={onShow}
        onOpen={onOpen}
      />
      {wide ? <Refresh state={state} /> : (
        <section className="flex flex-col gap-3">
          <DayHeading day={day} today={today} workingDays={workingDays} text={text} />
          <Entries
            ask={ofDay}
            days={[day]}
            today={today}
            workingDays={workingDays}
            text={text}
            wide={false}
            onOpen={onOpen}
          />
        </section>
      )}
    </>
  );
}

function DayHeading({
  day,
  today,
  workingDays,
  text,
}: {
  day: string;
  today: string;
  workingDays: readonly number[];
  text: CalendarText;
}) {
  const t = useTranslations('calendar');
  const hijri = text.hijri(day, true);
  const off = !workingDays.includes(new Date(`${day}T00:00:00Z`).getUTCDay());
  return (
    <h3 className="flex flex-wrap items-baseline gap-x-2 font-semibold">
      {text.dayLong(day)}
      {day === today ? <span className="text-sm text-primary">{t('today')}</span> : null}
      {hijri ? <span className="text-xs font-normal text-muted-foreground">{hijri}</span> : null}
      {off ? <span className="text-xs font-normal text-muted-foreground">{t('dayOff')}</span> : null}
    </h3>
  );
}

/** The entries of a day or a week: 100 at a time. */
function Entries({
  ask,
  days,
  today,
  workingDays,
  text,
  wide,
  onOpen,
}: {
  ask: CalendarAsk;
  days: readonly string[];
  today: string;
  workingDays: readonly number[];
  text: CalendarText;
  wide: boolean;
  onOpen: (day: string) => void;
}) {
  const t = useTranslations('calendar');
  const state = useDashboard(
    useCallback(() => calendarService.entries(ask), [ask]),
    nameOf('entries', ask),
  );
  const { value } = state;
  // Later pages belong to the first one they were loaded after.
  const [later, setLater] = useState<{
    base: CalendarEntriesDto;
    items: CalendarEntryDto[];
    page: number;
    more: boolean;
  } | null>(null);
  const more = useSave();
  const added = later && later.base === value ? later : null;
  const items = [...(value?.items ?? []), ...(added?.items ?? [])];
  const hasMore = added ? added.more : (value?.more ?? false);
  const byDay = new Map<string, CalendarEntryDto[]>(days.map((day) => [day, []]));
  for (const item of items) byDay.get(item.date)?.push(item);

  const columns = wide && days.length > 1;
  const shown = columns ? days : todayFirst(days, today);
  return (
    <>
      <Problems state={state} />
      {value ? (
        <>
          {items.length === 0 ? (
            <p className="text-muted-foreground">{days.length > 1 ? t('emptyWeek') : t('emptyDay')}</p>
          ) : null}
          {columns ? (
            <div className="grid grid-cols-7 gap-2">
              {shown.map((day) => {
                const off = !workingDays.includes(new Date(`${day}T00:00:00Z`).getUTCDay());
                const hijri = text.hijri(day, false);
                return (
                  <section
                    key={day}
                    aria-label={text.dayLong(day)}
                    className={cn('flex min-h-64 min-w-0 flex-col gap-2 rounded-xl border border-border p-2', off && 'bg-muted')}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onOpen(day);
                      }}
                      className="flex min-h-10 flex-wrap items-baseline gap-x-2 rounded text-start hover:underline"
                    >
                      <span className={cn('font-semibold', day === today && 'text-primary')}>
                        {text.weekday(day)} {Number(day.slice(8))}
                      </span>
                      {hijri ? <span className="text-xs text-muted-foreground">{hijri}</span> : null}
                      {day === today ? <span className="text-xs text-primary">{t('today')}</span> : null}
                      {off ? <span className="sr-only">{t('dayOff')}</span> : null}
                    </button>
                    {byDay.get(day)?.map((entry) => (
                      <EntryCard key={entryKey(entry)} entry={entry} text={text} />
                    ))}
                  </section>
                );
              })}
            </div>
          ) : days.length > 1 ? (
            shown
              .filter((day) => day === today || (byDay.get(day)?.length ?? 0) > 0)
              .map((day) => {
                const its = byDay.get(day) ?? [];
                return (
                  <section key={day} className="flex flex-col gap-2">
                    <DayHeading day={day} today={today} workingDays={workingDays} text={text} />
                    {its.length > 0 ? (
                      <EntryList items={its} text={text} />
                    ) : (
                      <p className="text-muted-foreground">{t('emptyDay')}</p>
                    )}
                  </section>
                );
              })
          ) : items.length > 0 ? (
            <EntryList items={items} text={text} />
          ) : null}
          {more.error ? <Alert tone="danger">{more.error}</Alert> : null}
          {hasMore ? (
            <Button
              variant="secondary"
              disabled={more.saving}
              onClick={() => {
                const page = (added?.page ?? 1) + 1;
                more.run(calendarService.entries(ask, page), (next) => {
                  setLater({
                    base: value,
                    items: [...(added?.items ?? []), ...next.items],
                    page,
                    more: next.more,
                  });
                });
              }}
            >
              {more.saving ? <Spinner /> : null}
              {t('loadMore')}
            </Button>
          ) : null}
          <Refresh state={state} />
        </>
      ) : state.loading ? (
        <Loading />
      ) : null}
    </>
  );
}
