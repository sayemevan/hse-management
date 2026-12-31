'use client';

import type { ReportRunDto } from '@hse/shared';
import { Download, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { cn } from '@/utils/cn';

import { reportHref } from './report-address';
import { ReportState, useReportName } from './report-ui';
import { reportsService, saveReport } from './reports.service';
import { isFinished } from './use-report-run';

const REFRESH_MS = 5_000;

/** PLT-45 "My reports": one's own files of the last 12 months, 25 at a time. */
export function ReportRunsScreen() {
  const t = useTranslations('reports.runs');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const highlighted = useSearchParams().get('run');
  const [items, setItems] = useState<ReportRunDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    (before: string | null) =>
      reportsService.runs(before).then(
        (page) => {
          setError(null);
          setItems((current) => (before && current ? [...current, ...page.items] : page.items));
          setNext(page.nextBefore);
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      ),
    [errorMessage],
  );
  useEffect(() => {
    void load(null);
  }, [load]);

  // The run of the notification may stand on a later page: it comes first then.
  useEffect(() => {
    if (!highlighted) return;
    const effect = { cancelled: false };
    reportsService.run(highlighted).then(
      (run) => {
        if (!effect.cancelled)
          setItems((current) =>
            current && !current.some(({ id }) => id === run.id) ? [run, ...current] : current,
          );
      },
      () => undefined,
    );
    return () => {
      effect.cancelled = true;
    };
  }, [highlighted, items === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unfinished runs are asked for one by one, so that a long list stays where it is.
  const waiting = (items ?? []).filter((run) => !isFinished(run)).map(({ id }) => id).join();
  useEffect(() => {
    if (!waiting) return;
    const effect = { cancelled: false };
    const timer = window.setInterval(() => {
      for (const id of waiting.split(','))
        reportsService.run(id).then(
          (run) => {
            if (!effect.cancelled)
              setItems((current) => current?.map((item) => (item.id === id ? run : item)) ?? null);
          },
          () => undefined,
        );
    }, REFRESH_MS);
    return () => {
      effect.cancelled = true;
      window.clearInterval(timer);
    };
  }, [waiting]);

  const again = (run: ReportRunDto) => {
    setNotice(null);
    setError(null);
    return reportsService
      .create(
        {
          reportKey: run.reportKey,
          format: run.format,
          language: run.language,
          filters: run.filters,
          ...(run.recordId
            ? { recordId: run.recordId }
            : {
                ...(run.from ? { from: run.from } : {}),
                ...(run.to ? { to: run.to } : {}),
                // The list of projects covers those of the day it is made.
                ...(run.projects.length > 0 && run.reportKey !== 'projects.list'
                  ? { projectIds: run.projects.map(({ id }) => id) }
                  : {}),
              }),
        },
        crypto.randomUUID(),
      )
      .then(
        (created) => {
          setItems((current) => [created, ...(current ?? [])]);
          setNotice(t('againDone'));
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('hint')}</p>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {items === null ? (
        error ? null : (
          <div className="flex items-center gap-3 p-6" role="status">
            <Spinner />
            {tc('loading')}
          </div>
        )
      ) : items.length === 0 ? (
        <Card>
          <p>{t('empty')}</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((run) => (
            <li key={run.id}>
              <RunCard
                run={run}
                highlighted={run.id === highlighted}
                onAgain={() => again(run)}
                onError={(failure) => {
                  setError(errorMessage(failure));
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {next ? (
        <Button
          variant="secondary"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void load(next).finally(() => {
              setLoading(false);
            });
          }}
        >
          {loading ? <Spinner /> : null}
          {t('loadMore')}
        </Button>
      ) : null}
    </div>
  );
}

function RunCard({
  run,
  highlighted,
  onAgain,
  onError,
}: {
  run: ReportRunDto;
  highlighted: boolean;
  onAgain: () => Promise<void>;
  onError: (failure: unknown) => void;
}) {
  const t = useTranslations('reports.runs');
  const failures = useTranslations('reports.failure');
  const nameOf = useReportName();
  const { calendarDate, dateTime } = useDateFormat();
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<void>) => {
    setBusy(true);
    work.catch(onError).finally(() => {
      setBusy(false);
    });
  };
  const [project] = run.projects;
  const page = reportHref(run);
  const facts = [
    run.projects.length === 1 && project
      ? `\u2066${project.code}\u2069 · ${project.name}`
      : run.projects.length > 1
        ? t('projects', { count: run.projects.length })
        : null,
    run.from && run.to
      ? t('period', {
          from: `\u2066${calendarDate(run.from)}\u2069`,
          to: `\u2066${calendarDate(run.to)}\u2069`,
        })
      : null,
    // Isolates keep the order in an Arabic line.
    `\u2068${t('format', { format: run.format })}\u2069` +
      (run.sizeBytes === null ? '' : ` · ${sizeText(run.sizeBytes, t)}`),
  ].filter((fact) => fact !== null);

  return (
    <Card
      className={cn('flex flex-col gap-3', highlighted && 'border-primary')}
      {...(highlighted ? { 'aria-current': true } : {})}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-semibold">{nameOf(run.reportKey, run.recordReference)}</h2>
        <ReportState run={run} />
      </div>
      <div className="text-sm text-muted-foreground">
        {facts.map((fact) => (
          <p key={fact}>{fact}</p>
        ))}
        <p>{t('madeOn', { at: digitsTogether(dateTime(run.createdAt)) })}</p>
        {run.fileRemoved ? <p>{t('removed')}</p> : null}
      </div>
      {run.state === 'failed' ? (
        <p className="text-sm text-danger-foreground">{failures(run.failure ?? 'unexpected')}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {run.state === 'ready' && !run.fileRemoved ? (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              act(saveReport(run));
            }}
          >
            <Download aria-hidden className="size-4" />
            {t('download')}
          </Button>
        ) : null}
        {isFinished(run) && page ? (
          // The page shows what the filters give today before a new file is made (PLT-45).
          <Link
            href={page}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            <RotateCw aria-hidden className="size-4" />
            {t('again')}
          </Link>
        ) : isFinished(run) ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              act(onAgain());
            }}
          >
            <RotateCw aria-hidden className="size-4" />
            {t('again')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

/** Day and time stay in order in an Arabic line; the morning or evening mark follows them. */
const digitsTogether = (value: string) => value.replace(/\d.*\d/, '\u2066$&\u2069');

function sizeText(bytes: number, t: ReturnType<typeof useTranslations<'reports.runs'>>): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return kb < 1024
    ? t('size', { size: String(kb) })
    : t('sizeMb', { size: (kb / 1024).toFixed(1) });
}
