'use client';

import {
  COMPANY_EXPORT_PERMISSIONS,
  type CreateReportRunRequest,
  LIST_EXPORTS,
  type ListExportKey,
  PROJECT_EXPORT_PERMISSIONS,
  type ProjectExportKey,
  REPORT_LIMITS,
} from '@hse/shared';
import { Download, FileSpreadsheet } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/auth-provider';
import { hasPermission } from '@/modules/auth/require-permission';
import { PanelDialog } from '@/modules/filters/panel-dialog';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useSync } from '@/modules/offline/sync-provider';
import { useCurrentProject } from '@/modules/projects/project-context';

import { useMayReport } from './report-ui';
import { saveReport } from './reports.service';
import { useReportRun } from './use-report-run';

type Filters = Readonly<Record<string, string | null | undefined>>;

interface ListProps {
  /** The filters in force, as the list itself asks for them. */
  filters: Filters;
  /** How many rows match; undefined while the list loads, null when the list doesn't count. */
  total: number | null | undefined;
}

/** US-070: Export on a list of the current project. */
export function ProjectExportButton({
  reportKey,
  ...list
}: ListProps & { reportKey: ProjectExportKey }) {
  const { project } = useCurrentProject();
  const may = ['projects.reports.create', PROJECT_EXPORT_PERMISSIONS[reportKey]].every((name) =>
    project.myPermissions.includes(name),
  );
  return may ? <ExportButton reportKey={reportKey} projectId={project.id} {...list} /> : null;
}

/** US-070: Export on a list of the company. */
export function CompanyExportButton({
  reportKey,
  ...list
}: ListProps & { reportKey: keyof typeof COMPANY_EXPORT_PERMISSIONS }) {
  const { user } = useAuth();
  const may = ['reports.workforce.create', COMPANY_EXPORT_PERMISSIONS[reportKey]].every((name) =>
    hasPermission(user, name),
  );
  return may ? <ExportButton reportKey={reportKey} {...list} /> : null;
}

/** US-070: the projects where this person may make reports. */
export function ProjectsExportButton(list: ListProps) {
  const { exports } = useMayReport();
  return exports.includes('projects.list') ? (
    <ExportButton reportKey="projects.list" {...list} />
  ) : null;
}

function ExportButton({
  reportKey,
  projectId,
  filters,
  total,
}: ListProps & { reportKey: ListExportKey; projectId?: string }) {
  const t = useTranslations('reports.export');
  const { online } = useSync();
  const language = useLocale().startsWith('ar') ? 'ar' : 'en';
  // The dialog keeps the filters it was opened with.
  const [asked, setAsked] = useState<CreateReportRunRequest | null>(null);
  const limit = REPORT_LIMITS.xlsxRows;
  const tooMany = typeof total === 'number' && total > limit;

  return (
    <>
      <Button
        variant="secondary"
        disabled={!online || total === undefined || total === 0 || tooMany}
        onClick={() => {
          setAsked({
            reportKey,
            format: 'xlsx',
            language,
            filters: Object.fromEntries(
              // What this list has no filter for, it ignores; so does its file.
              Object.entries(filters).flatMap(([name, value]) =>
                value && name in LIST_EXPORTS[reportKey].shape ? [[name, value]] : [],
              ),
            ),
            ...(projectId ? { projectIds: [projectId] } : {}),
          });
        }}
      >
        <FileSpreadsheet aria-hidden className="size-5" />
        {total === 0 ? t('nothing') : t('button')}
      </Button>
      {tooMany ? (
        <p className="basis-full text-sm text-muted-foreground">
          {t('tooMany', { count: total, limit })}
        </p>
      ) : null}
      {asked ? (
        <ExportDialog
          request={asked}
          onClose={() => {
            setAsked(null);
          }}
        />
      ) : null}
    </>
  );
}

function ExportDialog({
  request,
  onClose,
}: {
  request: CreateReportRunRequest;
  onClose: () => void;
}) {
  const t = useTranslations('reports.export');
  const tb = useTranslations('reports.button');
  const failures = useTranslations('reports.failure');
  const errorMessage = useErrorMessage();
  const { run, slow, error, ask } = useReportRun();
  const [saveError, setSaveError] = useState<unknown>(null);
  const format = useMemo(() => ({ format: request.format }), [request.format]);
  useEffect(() => {
    ask(request);
  }, [ask, request]);

  const ready = run?.state === 'ready';
  const failure = run?.state === 'failed' ? failures(run.failure ?? 'unexpected') : null;
  const problem = error ?? saveError;
  return (
    <PanelDialog
      title={t('title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('close')}
          </Button>
          {ready ? (
            <Button
              onClick={() => {
                setSaveError(null);
                saveReport(run).catch(setSaveError);
              }}
            >
              <Download aria-hidden className="size-4" />
              {tb('download', format)}
            </Button>
          ) : (failure ?? error) ? (
            <Button
              onClick={() => {
                ask(request);
              }}
            >
              {tb('retry')}
            </Button>
          ) : null}
        </>
      }
    >
      <p className="text-sm text-muted-foreground">{t('explain')}</p>
      <div role="status" className="flex min-h-8 items-center gap-3">
        {ready ? (
          <p className="text-lg font-semibold">{t('rows', { count: run.rows ?? 0 })}</p>
        ) : (failure ?? error) ? null : (
          <>
            <Spinner />
            {slow ? tb('stillWorking') : tb('preparing', format)}
          </>
        )}
      </div>
      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      {problem ? <Alert tone="danger">{errorMessage(problem)}</Alert> : null}
      {run ? (
        <Link
          href="/reports/runs"
          className="inline-flex min-h-10 items-center self-start text-sm text-primary underline-offset-4 hover:underline"
        >
          {tb('files')}
        </Link>
      ) : null}
    </PanelDialog>
  );
}
