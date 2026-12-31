'use client';

import {
  DATE_PERIODS,
  isListReport,
  type ListReportKey,
  REPORT_LIMITS,
  type ReportInfoDto,
  type ReportListDto,
  type ReportPreviewDto,
  VIEWS_OF_NOW,
  zonedIsoDate,
} from '@hse/shared';
import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { FilterBar, type FilterState } from '@/modules/filters/filter-bar';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useSync } from '@/modules/offline/sync-provider';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { cn } from '@/utils/cn';

import { type ReportAddress, readReportAddress } from './report-address';
import { ReportFileButton } from './report-file-button';
import { useReportName } from './report-ui';
import { ReportView } from './report-view';
import { type ReportPreviewRequest, reportsService } from './reports.service';
import { DEFAULT_VIEWS, useReportFilterDefs } from './use-report-filter-defs';

/** O-335: one report: its filters, the preview, and the file. */
export function ReportScreen({ reportKey }: { reportKey: string }) {
  const t = useTranslations('reports.page');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { online } = useSync();
  const nameOf = useReportName();
  const list = useLoad(reportsService.list, 'reports');
  const info =
    list.status === 'ready' ? list.value.reports.find(({ key }) => key === reportKey) : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link
          href="/reports"
          className="inline-flex min-h-10 items-center self-start text-sm text-primary underline-offset-4 hover:underline"
        >
          {t('back')}
        </Link>
        <h1 className="text-2xl font-semibold">{nameOf(reportKey, null)}</h1>
      </div>
      {!online && !info ? (
        <Alert tone="info">{t('offline')}</Alert>
      ) : list.status === 'loading' ? (
        <div className="flex items-center gap-3 p-6" role="status">
          <Spinner />
          {tc('loading')}
        </div>
      ) : list.status === 'error' ? (
        <Alert tone="danger">{errorMessage(list.error)}</Alert>
      ) : info && isListReport(reportKey) ? (
        <Report reportKey={reportKey} info={info} projects={list.value.projects} />
      ) : (
        <Alert tone="info">{t('notYours')}</Alert>
      )}
    </div>
  );
}

function Report({
  reportKey,
  info,
  projects,
}: {
  reportKey: ListReportKey;
  info: ReportInfoDto;
  projects: ReportListDto['projects'];
}) {
  const t = useTranslations('reports.page');
  const { online } = useSync();
  const language = useLocale().startsWith('ar') ? 'ar' : 'en';
  const timeZone = useCompany()?.timeZone ?? 'Asia/Riyadh';
  const text = useSearchParams().toString();
  const today = zonedIsoDate(Date.now(), timeZone);
  const address = useMemo(
    () =>
      readReportAddress(reportKey, info, Object.fromEntries(new URLSearchParams(text)), today),
    [reportKey, info, text, today],
  );
  const [left, setLeft] = useState<string[]>([]);
  const defs = useReportFilterDefs(reportKey, info, projects, address.onlyProject);

  /** Changes the address in place: Back leaves the report, and a sent link has the filters. */
  const write = useCallback(
    (changes: Record<string, string | null>) => {
      const params = new URLSearchParams(window.location.search);
      const now = readReportAddress(reportKey, info, Object.fromEntries(params), today);
      for (const name of now.dropped) params.delete(name);
      if (now.values.projects) params.set('projects', now.values.projects);
      // A place belongs to one project.
      if ('projects' in changes) params.delete('place');
      for (const [name, value] of Object.entries(changes)) {
        // `from` and `to` may be empty: a date that is being chosen.
        if (value || (value === '' && changes.period === undefined)) params.set(name, value);
        else params.delete(name);
      }
      const next = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    },
    [reportKey, info, today],
  );
  const filters = useMemo(
    (): FilterState => ({
      values: address.values,
      dropped: [...new Set([...left, ...address.dropped])],
      set: (changes) => {
        setLeft([]);
        write(changes);
      },
      drop: (names) => {
        write(Object.fromEntries(names.map((name) => [name, null])));
        setLeft(names);
      },
      clear: () => {
        setLeft([]);
        write(Object.fromEntries(Object.keys(address.values).map((name) => [name, null])));
      },
    }),
    [address, left, write],
  );

  const request = useMemo((): ReportPreviewRequest => {
    const own = { ...address.values };
    delete own.projects;
    return {
      reportKey,
      language,
      filters: own,
      ...(info.period ? { from: address.from, to: address.to } : {}),
      ...(address.projects.length > 0 ? { projectIds: address.projects } : {}),
    };
  }, [reportKey, language, info, address]);
  const usable = address.issue === null;
  const view = address.values.view ?? DEFAULT_VIEWS[reportKey];
  const ofNow = view !== undefined && VIEWS_OF_NOW.includes(view);

  return (
    <>
      {info.period ? <PeriodChoice address={address} write={write} ofNow={ofNow} /> : null}
      <FilterBar filters={filters} defs={defs} />
      {address.issue ? (
        <Alert tone="info">{t(`issue.${address.issue}`, { days: REPORT_LIMITS.periodDays })}</Alert>
      ) : null}
      {!online ? <Alert tone="info">{t('offline')}</Alert> : null}
      {usable ? <Preview request={request} formats={info.formats} /> : null}
    </>
  );
}

function PeriodChoice({
  address,
  write,
  ofNow,
}: {
  address: ReportAddress;
  write: (changes: Record<string, string | null>) => void;
  ofNow: boolean;
}) {
  const t = useTranslations('reports.page');
  const tf = useTranslations('filters');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-col gap-1 text-sm font-medium sm:w-60">
          {t('period')}
          <Select
            value={address.period ?? ''}
            onChange={(event) => {
              const period = event.target.value;
              write(
                period
                  ? { period, from: null, to: null }
                  : { period: null, from: address.from, to: address.to },
              );
            }}
          >
            {DATE_PERIODS.map((name) => (
              <option key={name} value={name}>
                {tf(`period.${name}`)}
              </option>
            ))}
            <option value="">{tf('ownDates')}</option>
          </Select>
        </label>
        {address.period
          ? null
          : (['from', 'to'] as const).map((name) => (
              <label key={name} className="flex flex-col gap-1 text-sm font-medium sm:w-44">
                {tf(name)}
                <Input
                  type="date"
                  dir="ltr"
                  value={address[name]}
                  onChange={(event) => {
                    // An empty date stays in the address, so that the other one isn't lost.
                    write({ from: address.from, to: address.to, [name]: event.target.value });
                  }}
                />
              </label>
            ))}
      </div>
      {ofNow ? <p className="text-sm text-muted-foreground">{t('periodNotUsed')}</p> : null}
    </div>
  );
}

function Preview({
  request,
  formats,
}: {
  request: ReportPreviewRequest;
  formats: ReportInfoDto['formats'];
}) {
  const t = useTranslations('reports.page');
  const errorMessage = useErrorMessage();
  const { dateTime } = useDateFormat();
  const { online } = useSync();
  const key = JSON.stringify(request);
  const loaded = useLoad(
    useCallback(
      () => reportsService.preview(JSON.parse(key) as ReportPreviewRequest),
      [key],
    ),
    `${key}${String(online)}`,
  );
  // The last answer stays, dimmed, while the next one loads: the page doesn't jump.
  const [last, setLast] = useState<ReportPreviewDto | null>(null);
  if (loaded.status === 'ready' && loaded.value !== last) setLast(loaded.value);
  const loading = loaded.status === 'loading' && online;
  const shown = loaded.status === 'error' && online ? null : last;

  return (
    <div className="flex min-w-0 flex-col gap-4" aria-busy={loading}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* A file belongs to its filters: another choice starts again. */}
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          {formats.map((format) => (
            <ReportFileButton key={`${format}${key}`} request={{ ...request, format }} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground print:hidden">
          <span role="status">
            {loading
              ? t('loading')
              : shown
                ? t.rich('updated', {
                    at: () => <bdi dir="ltr">{dateTime(shown.generatedAt)}</bdi>,
                  })
                : ''}
          </span>
          <Button
            variant="link"
            size="sm"
            className="px-0"
            disabled={loading || !online}
            onClick={loaded.reload}
          >
            <RefreshCw aria-hidden className={cn('size-4', loading && 'animate-spin')} />
            {t('refresh')}
          </Button>
        </div>
      </div>
      {loaded.status === 'error' && online ? (
        <Alert tone="danger">{errorMessage(loaded.error)}</Alert>
      ) : null}
      {shown ? (
        <div className={cn('min-w-0', loading && 'opacity-50')}>
          <ReportView document={shown.document} />
        </div>
      ) : null}
    </div>
  );
}
