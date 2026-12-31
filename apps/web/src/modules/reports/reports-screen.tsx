'use client';

import type { ReportInfoDto } from '@hse/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useSync } from '@/modules/offline/sync-provider';

import { useReportName } from './report-ui';
import { reportsService } from './reports.service';

const MODULES = [
  'inspections',
  'permits',
  'safety_events',
  'actions',
  'risk_assessments',
  'workforce',
] as const;
const moduleOf = ({ key }: ReportInfoDto) => key.split('.')[0];

/** PLT-45: the reports this person may make, by module. */
export function ReportsScreen() {
  const t = useTranslations('reports');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const nameOf = useReportName();
  const { online } = useSync();
  const list = useLoad(reportsService.list, String(online));
  const about = (key: string) => {
    const id = `about.${key.replace('.', '_')}` as 'about.inspections_summary';
    return t.has(id) ? t(id) : '';
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('page.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('page.hint')}</p>
        <Link
          href="/reports/runs"
          className="inline-flex min-h-10 items-center self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('page.files')}
        </Link>
      </div>
      {!online && list.status !== 'ready' ? (
        <Alert tone="info">{t('page.offline')}</Alert>
      ) : list.status === 'loading' ? (
        <div className="flex items-center gap-3 p-6" role="status">
          <Spinner />
          {tc('loading')}
        </div>
      ) : list.status === 'error' ? (
        <Alert tone="danger">{errorMessage(list.error)}</Alert>
      ) : list.value.reports.length === 0 ? (
        <Card>
          <p>{t('page.none')}</p>
        </Card>
      ) : (
        MODULES.map((module) => {
          const reports = list.value.reports
            .filter((report) => moduleOf(report) === module)
            // The summary of a module comes first.
            .sort((a, b) => Number(b.key.endsWith('.summary')) - Number(a.key.endsWith('.summary')));
          return reports.length === 0 ? null : (
            <section key={module} className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">{t(`modules.${module}`)}</h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {reports.map((report) => (
                  <li key={report.key} className="*:h-full">
                    <Link
                      href={`/reports/${report.key}`}
                      className="flex flex-col gap-1 rounded-xl border border-border p-4 hover:border-primary"
                    >
                      <span className="font-medium">{nameOf(report.key, null)}</span>
                      <span className="text-sm text-muted-foreground">{about(report.key)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
