'use client';

import type { EnvironmentOverviewDto } from '@hse/shared';
import { Droplets, Leaf, Play, Recycle } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { ActionCard } from '@/modules/actions/action-ui';
import { useLoad } from '@/modules/app/use-load';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { InspectionStatusChip, useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';
import { eventHref, REPORT_ROUTE } from '@/modules/safety-events/safety-event-offline';
import { EventCard } from '@/modules/safety-events/safety-event-ui';

import { environmentService } from './environment.service';
import { Totals, WasteCard } from './waste-ui';

function Part({
  title,
  all,
  href,
  children,
}: {
  title: string;
  all?: string;
  href?: string;
  children: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        {href ? (
          <Link href={href} className="inline-flex min-h-10 items-center text-sm text-primary hover:underline">
            {all}
          </Link>
        ) : null}
      </div>
      {children}
    </Card>
  );
}

/** US-105: events, actions, inspections and waste of the project, each with its own permission. */
export function EnvironmentScreen() {
  const t = useTranslations('environment.overview');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const loaded = useLoad(
    useCallback(() => environmentService.overview(project.id), [project.id]),
    project.id,
  );
  if (loaded.status === 'loading') return <Spinner />;
  if (loaded.status === 'error')
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert tone="danger">{errorMessage(loaded.error)}</Alert>
        <Button variant="secondary" onClick={loaded.reload}>
          {t('retry')}
        </Button>
      </div>
    );
  return <Overview data={loaded.value} projectId={project.id} />;
}

function Overview({ data, projectId }: { data: EnvironmentOverviewDto; projectId: string }) {
  const t = useTranslations('environment.overview');
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const { calendarDate } = useDateFormat();
  const base = `/projects/${projectId}`;
  const eventsHref = `${base}/safety-events?environment=true`;
  const actionsHref = `${base}/actions?topic=environment&status=open,in_progress`;
  const wasteHref = `${base}/environment/waste`;
  const inspections = data.inspections;
  const startHref = `/inspections/start?project=${projectId}${inspections?.categoryId ? `&category=${inspections.categoryId}` : ''}`;
  const report = (typeId: string | null) => `${REPORT_ROUTE}?project=${projectId}&type=${typeId ?? ''}`;
  const counts: { label: string; value: number; href: string }[] = [
    ...(data.events
      ? [
          { label: t('counts.events'), value: data.events.open, href: eventsHref },
          {
            label: t('counts.significant'),
            value: data.events.significantSpills,
            href: `${base}/safety-events?environment=significant`,
          },
        ]
      : []),
    ...(data.actions
      ? [
          { label: t('counts.actions'), value: data.actions.open, href: actionsHref },
          { label: t('counts.overdue'), value: data.actions.overdue, href: `${actionsHref}&due=overdue` },
        ]
      : []),
    ...(data.waste
      ? [{ label: t('counts.proof'), value: data.waste.proofMissing, href: `${wasteHref}?proof=missing` }]
      : []),
  ];
  const empty =
    !data.events?.items.length &&
    !data.actions?.items.length &&
    !inspections?.items.length &&
    !data.waste?.items.length;

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('title')}</h2>
      {readOnly ? null : (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {data.can.report && data.observationTypeId ? (
            <Link href={report(data.observationTypeId)} className={buttonVariants({})}>
              <Leaf aria-hidden className="size-5" />
              {t('reportObservation')}
            </Link>
          ) : null}
          {data.can.report && data.spillTypeId ? (
            <Link href={report(data.spillTypeId)} className={buttonVariants({ variant: 'secondary' })}>
              <Droplets aria-hidden className="size-5" />
              {t('reportSpill')}
            </Link>
          ) : null}
          {data.can.recordWaste ? (
            <Link href={`${wasteHref}?new=true`} className={buttonVariants({ variant: 'secondary' })}>
              <Recycle aria-hidden className="size-5" />
              {t('recordWaste')}
            </Link>
          ) : null}
        </div>
      )}
      <ul className="flex flex-wrap gap-2">
        {counts.map((count) => (
          <li key={count.label}>
            <Link
              href={count.href}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              {count.label}
              <span className="tabular-nums">{count.value}</span>
            </Link>
          </li>
        ))}
      </ul>
      {empty ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {data.events && data.events.items.length > 0 ? (
        <Part title={t('events')} all={t('all')} href={eventsHref}>
          <ul className="flex flex-col gap-2">
            {data.events.items.map((item) => (
              <EventCard key={item.id} item={item} href={eventHref(item.projectId, item.id)} />
            ))}
          </ul>
        </Part>
      ) : null}
      {data.actions && data.actions.items.length > 0 ? (
        <Part title={t('actions')} all={t('all')} href={actionsHref}>
          <ul className="flex flex-col gap-2">
            {data.actions.items.map((item) => (
              <ActionCard key={item.id} item={item} />
            ))}
          </ul>
        </Part>
      ) : null}
      {inspections && (inspections.items.length > 0 || data.can.inspect) ? (
        <Part
          title={t('inspections')}
          {...(inspections.categoryId
            ? { all: t('all'), href: `${base}/inspections?category=${inspections.categoryId}` }
            : {})}
        >
          {inspections.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noInspections')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {inspections.items.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`${base}/inspections/${item.id}`}
                    className="flex flex-col gap-1 py-3 hover:bg-muted/50"
                  >
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      {item.reference ? (
                        <bdi dir="ltr" className="font-mono text-muted-foreground">
                          {item.reference}
                        </bdi>
                      ) : null}
                      <InspectionStatusChip status={item.status as 'draft'} />
                      {item.date ? calendarDate(item.date) : null}
                    </span>
                    <span className="font-medium">
                      {pick({ en: item.templateNameEn, ar: item.templateNameAr })}
                    </span>
                    {item.failed !== null ? (
                      <span className="text-sm text-muted-foreground">{t('failed', { count: item.failed })}</span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data.can.inspect && !readOnly ? (
            <Link href={startHref} className={buttonVariants({ variant: 'secondary' })}>
              <Play aria-hidden className="size-5" />
              {t('startInspection')}
            </Link>
          ) : null}
        </Part>
      ) : null}
      {data.waste ? (
        <Part title={t('waste')} all={t('all')} href={wasteHref}>
          {data.waste.monthTotals.length > 0 ? (
            <p className="flex flex-wrap gap-2">
              {t('thisMonth')}
              <Totals totals={data.waste.monthTotals} />
            </p>
          ) : null}
          {data.waste.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noWaste')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.waste.items.map((item) => (
                <WasteCard key={item.id} item={item} projectId={projectId} />
              ))}
            </ul>
          )}
        </Part>
      ) : null}
    </div>
  );
}
