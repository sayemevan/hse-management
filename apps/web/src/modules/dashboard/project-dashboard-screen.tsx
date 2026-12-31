'use client';

import type {
  ActionsByMonthDto,
  EquipmentCertificateType,
  ProjectDashboardDto,
  RecordKind,
  UpcomingKind,
  UpcomingLineDto,
} from '@hse/shared';
import {
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  Flame,
  HardHat,
  ListTodo,
  Siren,
  Truck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect } from 'react';

import { Alert } from '@/components/ui/alert';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';
import { TimelineDays } from '@/modules/projects/timeline-screen';
import { useRecordLabel } from '@/modules/workforce/workforce-ui';

import { Chart } from './chart';
import {
  EventsChart,
  Freshness,
  LoadingTiles,
  Problems,
  Section,
  Tiles,
  useMonthNames,
} from './dashboard-ui';
import { dashboardService } from './dashboard.service';
import { useDashboard } from './use-dashboard';

/** US-065: the first tab of a project. */
export function ProjectDashboardScreen() {
  const { project } = useCurrentProject();
  return project.status === 'archived' ? (
    <ArchivedProject projectId={project.id} />
  ) : (
    <ProjectDashboard projectId={project.id} />
  );
}

/** An archived project opens on Details; its Dashboard tab says why it is empty. */
function ArchivedProject({ projectId }: { projectId: string }) {
  const t = useTranslations('dashboard');
  const tabs = useTranslations('projectTabs');
  const router = useRouter();
  const asked = useSearchParams().has('dashboard');
  const details = `/projects/${projectId}/details`;
  useEffect(() => {
    if (!asked) router.replace(details);
  }, [asked, router, details]);
  if (!asked) return null;
  const lists = [
    ['safety-events', tabs('safetyEvents')],
    ['permits', tabs('permits')],
    ['actions', tabs('actions')],
    ['inspections', tabs('inspections')],
    ['risk-assessments', tabs('riskAssessments')],
    ['toolbox-talks', tabs('toolboxTalks')],
  ] as const;
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info">{t('archived')}</Alert>
      <ul className="flex flex-wrap gap-x-6">
        {lists.map(([path, label]) => (
          <li key={path}>
            <Link
              href={`/projects/${projectId}/${path}`}
              className="inline-flex min-h-12 items-center font-medium text-primary underline-offset-4 hover:underline"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProjectDashboard({ projectId }: { projectId: string }) {
  const state = useDashboard(
    useCallback(() => dashboardService.project(projectId), [projectId]),
    `project:${projectId}`,
  );
  return (
    <div className="flex flex-col gap-8">
      <div className="-mb-4 flex flex-col gap-3">
        <Freshness state={state} />
        <Problems state={state} />
      </div>
      {state.value ? (
        <Content data={state.value} projectId={projectId} />
      ) : state.loading ? (
        <LoadingTiles count={8} />
      ) : null}
    </div>
  );
}

function Content({ data, projectId }: { data: ProjectDashboardDto; projectId: string }) {
  const t = useTranslations('dashboard');
  const { eventsByMonth, actionsByMonth } = data.charts;
  return (
    <>
      {data.attention.length > 0 || data.unavailable.length === 0 ? (
        <Section title={t('attention')}>
          {data.attention.length > 0 ? (
            <Tiles tiles={data.attention} />
          ) : (
            <p className="flex items-center gap-3 rounded-xl border border-border p-4">
              <CircleCheck aria-hidden className="size-6 shrink-0 text-success" />
              {t('nothingOverdue')}
            </p>
          )}
        </Section>
      ) : null}
      {data.now.length > 0 ? (
        <Section title={t('now')}>
          <Tiles tiles={data.now} />
        </Section>
      ) : null}
      <Section
        title={t('upcoming')}
        action={
          <Link
            href={`/calendar?scope=projects&project=${projectId}`}
            className="inline-flex min-h-12 items-center font-medium text-primary underline-offset-4 hover:underline print:hidden"
          >
            {t('calendar')}
          </Link>
        }
      >
        {data.upcoming.length > 0 ? (
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {data.upcoming.map((line) => (
              <li key={`${line.kind}-${line.id}`}>
                <Upcoming line={line} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t('nothingUpcoming')}</p>
        )}
      </Section>
      {eventsByMonth || actionsByMonth ? (
        <Section title={t('charts')}>
          <div className="grid gap-4 lg:grid-cols-2">
            {eventsByMonth ? <EventsChart data={eventsByMonth} /> : null}
            {actionsByMonth ? <ActionsChart data={actionsByMonth} /> : null}
          </div>
        </Section>
      ) : null}
      {data.activity ? (
        <Section
          title={t('activity')}
          action={
            <Link
              href={`/projects/${projectId}/timeline`}
              className="inline-flex min-h-12 items-center font-medium text-primary underline-offset-4 hover:underline"
            >
              {t('allActivity')}
            </Link>
          }
        >
          {data.activity.length > 0 ? (
            <TimelineDays items={data.activity} heading="h3" />
          ) : (
            <p className="text-muted-foreground">{t('noActivity')}</p>
          )}
        </Section>
      ) : null}
    </>
  );
}

function ActionsChart({ data }: { data: ActionsByMonthDto }) {
  const t = useTranslations('dashboard.chart');
  const months = useMonthNames();
  return (
    <Chart
      title={t('actions')}
      form="columns"
      {...months(data.months)}
      labelTitle={t('month')}
      series={data.series.map(({ key, values }) => ({ name: t(`series.${key}`), values }))}
    />
  );
}

const ICONS: Record<UpcomingKind, typeof Flame> = {
  permit_ending: Flame,
  inspection_planned: ClipboardCheck,
  action_due: ListTodo,
  risk_assessment_review: ClipboardList,
  worker_record: HardHat,
  equipment_certificate: Truck,
  drill_planned: Siren,
};

function Upcoming({ line }: { line: UpcomingLineDto }) {
  const t = useTranslations('dashboard');
  const certificate = useTranslations('equipment.certificates.type');
  const recordLabel = useRecordLabel();
  const pick = useLocalized();
  const { calendarDate, dateTime } = useDateFormat();
  const Icon = ICONS[line.kind];
  const { record } = line;
  const detail = !record
    ? null
    : record.kind === 'equipment'
      ? (record.name ?? certificate(record.type as EquipmentCertificateType))
      : recordLabel({ ...record, kind: record.kind as RecordKind });
  return (
    <Link href={line.href} className="flex min-h-12 items-start gap-3 p-3 hover:bg-muted">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {t(`upcomingKind.${line.kind}`)}
          {line.reference ? (
            <bdi dir="ltr" className="font-mono">
              {line.reference}
            </bdi>
          ) : null}
        </span>
        {line.title ? (
          <span className="line-clamp-2 break-words font-medium">
            <bdi>{pick(line.title)}</bdi>
            {detail ? (
              <>
                {' · '}
                <bdi>{detail}</bdi>
              </>
            ) : null}
          </span>
        ) : null}
        <span className="text-sm">
          {line.at === null ? calendarDate(line.date) : <bdi>{dateTime(line.at)}</bdi>}
        </span>
      </span>
      <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" />
    </Link>
  );
}
