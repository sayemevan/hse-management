'use client';

import {
  type CompanyDashboardDto,
  figureHref,
  OVERVIEW_DEFAULT_STATUSES,
  OVERVIEW_FIGURES,
  OVERVIEW_SORTS,
  OVERVIEW_STATUSES,
  type OverviewSort,
  type ProjectStatus,
} from '@hse/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/select';
import { useHasActivity } from '@/modules/activity/activity.service';
import { ProjectStatusBadge } from '@/modules/projects/project-status-badge';

import { Chart } from './chart';
import { EventsChart, Freshness, LoadingTiles, Problems, Section, Tile } from './dashboard-ui';
import { dashboardService } from './dashboard.service';
import { Figure } from './my-day';
import { statusesOf, statusParam } from './overview-status';
import { useDashboard } from './use-dashboard';

/** US-064: the projects side by side. The filter and the order are in the address. */
export function OverviewScreen() {
  const t = useTranslations('dashboard');
  const ts = useTranslations('projectStatus');
  const params = useSearchParams();
  const chosen = statusesOf(params.get('status'));
  const status = statusParam(chosen);
  const sort: OverviewSort = OVERVIEW_SORTS.find((name) => name === params.get('sort')) ?? 'urgent';
  const state = useDashboard(
    useCallback(() => dashboardService.company(status, sort), [status, sort]),
    `company:${status}:${sort}`,
  );
  const { value } = state;
  const hasActivity = useHasActivity();

  const set = (next: { statuses?: readonly ProjectStatus[]; sort?: string }) => {
    const query = new URLSearchParams();
    const statusNext = statusParam(next.statuses ?? chosen);
    if (statusNext) query.set('status', statusNext);
    const sortNext = next.sort ?? sort;
    if (sortNext !== 'urgent') query.set('sort', sortNext);
    const text = query.toString();
    window.history.replaceState(null, '', text ? `/overview?${text}` : '/overview');
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="text-2xl font-semibold">{t('overview.title')}</h1>
        <div className="flex flex-wrap items-center gap-x-4">
          {hasActivity ? (
            <Link
              href="/activity"
              className="inline-flex min-h-12 items-center font-medium text-primary underline-offset-4 hover:underline print:hidden"
            >
              {t('overview.activity')}
            </Link>
          ) : null}
          <Freshness state={state} />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 print:hidden">
        <fieldset className="flex flex-wrap gap-x-4">
          <legend className="text-sm font-medium">{t('overview.status')}</legend>
          {OVERVIEW_STATUSES.map((item) => (
            <Checkbox
              key={item}
              id={`overview-${item}`}
              label={ts(item)}
              checked={chosen.includes(item)}
              onChange={() => {
                const next = OVERVIEW_STATUSES.filter((one) =>
                  one === item ? !chosen.includes(item) : chosen.includes(one),
                );
                // With nothing chosen the usual ones come back.
                set({ statuses: next.length > 0 ? next : OVERVIEW_DEFAULT_STATUSES });
              }}
            />
          ))}
        </fieldset>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('overview.sort')}
          <Select
            value={sort}
            onChange={(event) => {
              set({ sort: event.target.value });
            }}
          >
            {OVERVIEW_SORTS.map((item) => (
              <option key={item} value={item}>
                {t(`overview.sortBy.${item}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <Problems state={state} />
      {value ? <Overview data={value} /> : state.loading ? <LoadingTiles count={7} /> : null}
    </div>
  );
}

function Overview({ data }: { data: CompanyDashboardDto }) {
  const t = useTranslations('dashboard');
  const { projects, totals, charts } = data;
  const included = t(data.allProjects ? 'overview.included' : 'overview.includedMine', {
    count: projects.length,
  });
  if (projects.length === 0) return <p className="text-muted-foreground">{t('overview.none')}</p>;
  return (
    <>
      <Section title={t('overview.totals')}>
        <p className="text-sm text-muted-foreground">{included}</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {OVERVIEW_FIGURES.map((figure) => (
            <li key={figure} className="*:h-full">
              <Tile figure={figure} value={totals[figure]} />
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('overview.byProject')}>
        <ul className="flex flex-col gap-3 md:hidden">
          {projects.map((project) => (
            <li key={project.id} className="flex flex-col gap-1 rounded-xl border border-border p-3">
              <Link href={`/projects/${project.id}`} className="flex flex-wrap items-center gap-2 font-medium">
                <bdi dir="ltr" className="font-mono text-muted-foreground">
                  {project.code}
                </bdi>
                <bdi>{project.name}</bdi>
                <ProjectStatusBadge status={project.status} />
              </Link>
              <ul>
                {OVERVIEW_FIGURES.map((figure) => (
                  <li key={figure}>
                    <Figure
                      label={t(`figure.${figure}`)}
                      value={project.values[figure]}
                      href={figureHref(project.id, figure)}
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('overview.byProject')}</caption>
            <thead className="bg-muted">
              <tr>
                <th scope="col" className="sticky start-0 bg-muted p-3 text-start font-semibold">
                  {t('overview.project')}
                </th>
                <th scope="col" className="p-3 text-start font-semibold">
                  {t('overview.status')}
                </th>
                {OVERVIEW_FIGURES.map((figure) => (
                  <th key={figure} scope="col" className="min-w-24 p-3 text-end align-bottom font-semibold">
                    {t(`figure.${figure}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => (
                <tr key={project.id} className="border-t border-border">
                  <th scope="row" className="sticky start-0 min-w-48 bg-background p-3 text-start font-medium">
                    <Link href={`/projects/${project.id}`} className="hover:underline">
                      <span className="block font-mono text-muted-foreground">
                        <bdi dir="ltr">{project.code}</bdi>
                      </span>
                      <bdi>{project.name}</bdi>
                    </Link>
                  </th>
                  <td className="p-3">
                    <ProjectStatusBadge status={project.status} />
                  </td>
                  {OVERVIEW_FIGURES.map((figure) => {
                    const value = project.values[figure];
                    return (
                      <td key={figure} className="text-end tabular-nums">
                        {value === null ? (
                          <span className="p-3">
                            <span aria-hidden>—</span>
                            <span className="sr-only">{t('notShown')}</span>
                          </span>
                        ) : (
                          <Link
                            href={figureHref(project.id, figure)}
                            aria-label={`${t(`figure.${figure}`)}, ${project.code}: ${String(value)}`}
                            className={`flex min-h-12 items-center justify-end p-3 text-base hover:underline ${value > 0 ? 'font-semibold' : 'text-muted-foreground'}`}
                          >
                            {value}
                          </Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      {charts.eventsByMonth || charts.overdueActions ? (
        <Section title={t('charts')}>
          <div className="grid gap-4 lg:grid-cols-2">
            {charts.eventsByMonth ? <EventsChart data={charts.eventsByMonth} /> : null}
            {charts.overdueActions ? (
              <Chart
                title={t('chart.overdueActions')}
                form="bars"
                labels={charts.overdueActions.map((row) => row.code)}
                labelTitle={t('overview.project')}
                series={[
                  {
                    name: t('figure.overdue_actions'),
                    values: charts.overdueActions.map((row) => row.value),
                  },
                ]}
              />
            ) : null}
          </div>
        </Section>
      ) : null}
    </>
  );
}
