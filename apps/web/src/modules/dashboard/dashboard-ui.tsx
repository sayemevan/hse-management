'use client';

import {
  type DashboardFigure,
  type DashboardModule,
  type DashboardTileDto,
  type DashboardTone,
  type EventsByMonthDto,
} from '@hse/shared';
import { CircleAlert, RefreshCw, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useMemo } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { cn } from '@/utils/cn';

import { Chart } from './chart';
import type { DashboardState } from './use-dashboard';

const TONES: Record<DashboardTone, string> = {
  normal: 'border-border bg-background',
  warning: 'border-warning/40 bg-warning-surface text-warning-foreground',
  danger: 'border-danger/30 bg-danger-surface text-danger-foreground',
};

/** One number. The tone has an icon and, for screen readers, words (PLT-46). */
export function Tile({
  figure,
  value,
  tone = 'normal',
  href,
}: {
  figure: DashboardFigure;
  value: number | null;
  tone?: DashboardTone;
  /** Without it the number is only shown: the total of several lists. */
  href?: string;
}) {
  const t = useTranslations('dashboard');
  const Icon = tone === 'danger' ? CircleAlert : TriangleAlert;
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-2xl font-semibold tabular-nums">{value ?? '—'}</span>
        {tone === 'normal' ? null : <Icon aria-hidden className="size-5 shrink-0" />}
      </span>
      <span className="text-sm">{t(`figure.${figure}`)}</span>
      {tone === 'normal' ? null : <span className="sr-only">{t('needsAttention')}</span>}
    </>
  );
  const style = cn('flex min-h-20 flex-col justify-center gap-1 rounded-xl border p-3', TONES[tone]);
  return href ? (
    <Link href={href} className={cn(style, 'hover:border-primary')}>
      {body}
    </Link>
  ) : (
    <div className={style}>{body}</div>
  );
}

const GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4';

export function Tiles({ tiles }: { tiles: readonly DashboardTileDto[] }) {
  return (
    <ul className={GRID}>
      {tiles.map((tile) => (
        <li key={tile.figure} className="*:h-full">
          <Tile {...tile} />
        </li>
      ))}
    </ul>
  );
}

/** Tiles of the same size while the numbers load, so nothing jumps. */
export function LoadingTiles({ count }: { count: number }) {
  const t = useTranslations('common');
  return (
    <div role="status" className={GRID}>
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden className="min-h-20 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

export function Section({
  title,
  id,
  action,
  children,
}: {
  title: string;
  id?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** When the numbers were counted, and Refresh (O-350). */
export function Freshness<T extends { generatedAt: number }>({ state }: { state: DashboardState<T> }) {
  const t = useTranslations('dashboard');
  const { dateTime } = useDateFormat();
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground print:hidden">
      {state.value ? (
        <span>
          {t('updated')} <bdi dir="ltr">{dateTime(state.value.generatedAt)}</bdi>
        </span>
      ) : null}
      <Button variant="link" size="sm" className="px-0" disabled={state.loading || !state.online} onClick={state.refresh}>
        <RefreshCw aria-hidden className={cn('size-4', state.loading && 'animate-spin')} />
        {t('refresh')}
      </Button>
    </div>
  );
}

/** What couldn't be read: no connection, everything, or some parts by name (PLT-46). */
export function Problems<T extends { unavailable: DashboardModule[] }>({
  state,
}: {
  state: DashboardState<T>;
}) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  if (!state.online) return <Alert tone="info">{t('offline')}</Alert>;
  const parts = state.value?.unavailable ?? [];
  if (state.loading || (!state.error && parts.length === 0)) return null;
  return (
    <Alert tone="warning">
      {state.error
        ? t('failed')
        : t('unavailable', {
            parts: parts.map((part) => t(`module.${part}`)).join(t('separator')),
          })}{' '}
      <button type="button" className="font-medium underline" onClick={state.refresh}>
        {tc('retry')}
      </button>
    </Alert>
  );
}

/** Months such as `2026-03`, short for the axis and with the year for the table. */
export function useMonthNames() {
  const locale = useLocale().startsWith('ar') ? 'ar' : 'en';
  const formats = useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(`${locale}-u-ca-gregory-nu-latn`, { ...options, timeZone: 'UTC' });
    return { short: format({ month: 'short' }), long: format({ month: 'long', year: 'numeric' }) };
  }, [locale]);
  return useCallback(
    (months: readonly string[]) => {
      const dates = months.map((month) => new Date(`${month}-01T00:00:00Z`));
      return {
        labels: dates.map((date) => formats.short.format(date)),
        names: dates.map((date) => formats.long.format(date)),
      };
    },
    [formats],
  );
}

export function EventsChart({ data }: { data: EventsByMonthDto }) {
  const t = useTranslations('dashboard.chart');
  const months = useMonthNames();
  return (
    <Chart
      title={t('events')}
      form="columns"
      stacked
      {...months(data.months)}
      labelTitle={t('month')}
      series={data.series.map(({ key, values }) => ({ name: t(`series.${key}`), values }))}
    />
  );
}
