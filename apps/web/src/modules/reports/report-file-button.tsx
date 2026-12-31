'use client';

import type { CreateReportRunRequest } from '@hse/shared';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useSync } from '@/modules/offline/sync-provider';

import { saveReport } from './reports.service';
import { useReportRun } from './use-report-run';

/** US-069, US-070: makes one PDF or Excel file and offers it when it is ready, also in words. */
export function ReportFileButton({ request }: { request: CreateReportRunRequest }) {
  const t = useTranslations('reports.button');
  const failures = useTranslations('reports.failure');
  const errorMessage = useErrorMessage();
  const { online } = useSync();
  const { run, busy, slow, error, ask } = useReportRun();
  const [saveError, setSaveError] = useState<unknown>(null);

  const { format } = request;
  const Icon = format === 'xlsx' ? FileSpreadsheet : FileText;

  const start = () => {
    setSaveError(null);
    ask(request);
  };
  const ready = run?.state === 'ready';
  const failure = run?.state === 'failed' ? failures(run.failure ?? 'unexpected') : null;
  const problem = error ?? saveError;

  return (
    <div className="flex flex-col gap-2 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        {ready ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setSaveError(null);
                saveReport(run).catch(setSaveError);
              }}
            >
              <Download aria-hidden className="size-4" />
              {t('download', { format })}
            </Button>
            <Button variant="ghost" onClick={start} disabled={!online}>
              {t('again', { format })}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={start} disabled={busy || !online}>
            {busy ? <Spinner /> : <Icon aria-hidden className="size-4" />}
            {busy ? t('preparing', { format }) : failure ? t('retry') : t('make', { format })}
          </Button>
        )}
        {run ? (
          <Link
            href="/reports/runs"
            className="inline-flex min-h-12 items-center px-2 text-sm text-primary underline-offset-4 hover:underline"
          >
            {t('files')}
          </Link>
        ) : null}
      </div>
      <p role="status" className={slow && busy ? 'text-sm text-muted-foreground' : 'sr-only'}>
        {busy ? (slow ? t('stillWorking') : t('preparing', { format })) : ready ? t('ready', { format }) : ''}
      </p>
      {!online ? <p className="text-sm text-muted-foreground">{t('offline', { format })}</p> : null}
      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      {problem ? <Alert tone="danger">{errorMessage(problem)}</Alert> : null}
    </div>
  );
}
