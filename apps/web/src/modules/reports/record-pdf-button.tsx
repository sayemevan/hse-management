'use client';

import { RECORD_REPORT_PERMISSIONS, type RecordReportKey } from '@hse/shared';
import { useLocale } from 'next-intl';

import { useCurrentProject } from '@/modules/projects/project-context';

import { ReportFileButton } from './report-file-button';

/**
 * US-069: the PDF of one record. It shows only for people who may make it, on a record that is far
 * enough (`available`, the same rule as the API's).
 */
export function RecordPdfButton({
  reportKey,
  recordId,
  available,
}: {
  reportKey: RecordReportKey;
  recordId: string;
  available: boolean;
}) {
  const language = useLocale().startsWith('ar') ? 'ar' : 'en';
  const { project } = useCurrentProject();
  if (
    !available ||
    !project.myPermissions.includes('projects.reports.create') ||
    !project.myPermissions.includes(RECORD_REPORT_PERMISSIONS[reportKey])
  )
    return null;
  return <ReportFileButton request={{ reportKey, recordId, format: 'pdf', language }} />;
}
