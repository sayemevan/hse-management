'use client';

import {
  type DashboardItemDto,
  type DashboardItemKind,
  figureHref,
  type MyDashboardDto,
  TODAY_FIGURES,
} from '@hse/shared';
import {
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  Flame,
  ListTodo,
  MessagesSquare,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { cn } from '@/utils/cn';

import { dashboardService } from './dashboard.service';
import { Freshness, LoadingTiles, Problems, Section, Tiles } from './dashboard-ui';
import { useDashboard } from './use-dashboard';

const ICONS: Record<DashboardItemKind, typeof Flame> = {
  permit_sign: Flame,
  investigation: SearchCheck,
  action_due: ListTodo,
  inspection_due: ClipboardCheck,
  toolbox_talk: MessagesSquare,
  event_review: ShieldAlert,
  risk_assessment_approve: ClipboardList,
  inspection_review: ClipboardCheck,
  action_verify: ListTodo,
};

const PROJECTS_SHOWN = 20;

/** US-064: "Needs you now" and "Today in my projects". */
export function MyDay() {
  const t = useTranslations('dashboard');
  const state = useDashboard(dashboardService.mine, 'me');
  const { value } = state;
  return (
    <>
      <Section title={t('needsYou')} action={<Freshness state={state} />}>
        <Problems state={state} />
        {value ? (
          <Waiting data={value} />
        ) : state.loading ? (
          <LoadingItems />
        ) : null}
      </Section>
      {value ? <Today data={value.today} /> : state.loading ? <LoadingTiles count={4} /> : null}
    </>
  );
}

function LoadingItems() {
  const t = useTranslations('common');
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{t('loading')}</span>
      {[0, 1, 2].map((index) => (
        <div key={index} aria-hidden className="min-h-20 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

function Waiting({ data }: { data: MyDashboardDto }) {
  const t = useTranslations('dashboard');
  if (data.items.length === 0)
    // Without every part it isn't known that nothing waits.
    return data.unavailable.length > 0 ? null : (
      <p className="flex items-center gap-3 rounded-xl border border-border p-4">
        <CircleCheck aria-hidden className="size-6 shrink-0 text-success" />
        {t('nothing')}
      </p>
    );
  return (
    <>
      <ul className="flex flex-col gap-2">
        {data.items.map((item) => (
          <li key={`${item.kind}-${item.id}`}>
            <Item item={item} />
          </li>
        ))}
      </ul>
      {data.more.length > 0 ? (
        <ul className="flex flex-wrap gap-x-4">
          {data.more.map(({ kind, total, href }) => (
            <li key={kind}>
              <Link
                href={href}
                className="inline-flex min-h-12 items-center font-medium text-primary underline-offset-4 hover:underline"
              >
                {t('showAll', { kind: t(`list.${kind}`), total })}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function Item({ item }: { item: DashboardItemDto }) {
  const t = useTranslations('dashboard');
  const pick = useLocalized();
  const { dateTime } = useDateFormat();
  const Icon = ICONS[item.kind];
  const { daysOverdue, at } = item;
  const late = daysOverdue !== null && daysOverdue > 0;
  const when =
    at !== null
      ? t.rich('starts', { time: () => <bdi dir="ltr">{dateTime(at)}</bdi> })
      : daysOverdue === null
        ? null
        : late
          ? t('overdue', { days: daysOverdue })
          : daysOverdue === 0
            ? t('dueToday')
            : t('dueIn', { days: -daysOverdue });
  return (
    <Link
      href={item.href}
      className="flex min-h-12 items-start gap-3 rounded-xl border border-border bg-background p-3 hover:border-primary"
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {t(`item.${item.kind}`)}
          <bdi dir="ltr" className="font-mono">
            {item.reference}
          </bdi>
        </span>
        <span className="line-clamp-2 break-words font-medium">
          <bdi>{pick(item.title)}</bdi>
        </span>
        <span className="flex flex-wrap gap-x-3 text-sm">
          {when ? (
            <span className={late ? 'font-semibold text-danger-foreground' : undefined}>{when}</span>
          ) : null}
          <bdi className="text-muted-foreground">{item.projectName}</bdi>
        </span>
      </span>
      <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" />
    </Link>
  );
}

function Today({ data }: { data: MyDashboardDto['today'] }) {
  const t = useTranslations('dashboard');
  const [all, setAll] = useState(false);
  if (data.tiles.length === 0) return null;
  const rows = all ? data.projects : data.projects.slice(0, PROJECTS_SHOWN);
  return (
    <Section title={data.projectCount === 1 ? t('todayOne') : t('today')}>
      <Tiles tiles={data.tiles} />
      {rows.length > 0 ? (
        <div id="my-projects" className="flex scroll-mt-20 flex-col gap-2">
          <h3 className="font-semibold">{t('byProject')}</h3>
          <ul className="flex flex-col gap-2">
            {rows.map((project) => (
              <li key={project.id} className="flex flex-col gap-2 rounded-xl border border-border p-3">
                <Link href={`/projects/${project.id}`} className="font-medium hover:underline">
                  <bdi dir="ltr" className="font-mono text-muted-foreground">
                    {project.code}
                  </bdi>{' '}
                  <bdi>{project.name}</bdi>
                </Link>
                <ul className="grid grid-cols-2 gap-x-3 sm:grid-cols-4">
                  {TODAY_FIGURES.map((figure) => (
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
          {rows.length < data.projects.length ? (
            <Button
              variant="secondary"
              onClick={() => {
                setAll(true);
              }}
            >
              {t('allProjects', { count: data.projects.length })}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

/** A label and its number, which opens the list; "—" when it isn't the reader's (US-064). */
export function Figure({
  label,
  value,
  href,
  className,
}: {
  label: string;
  value: number | null;
  href: string;
  className?: string;
}) {
  const t = useTranslations('dashboard');
  const style = cn('flex min-h-12 items-center justify-between gap-2 text-sm', className);
  return value === null ? (
    <span className={style}>
      {label}
      <span>
        <span aria-hidden>—</span>
        <span className="sr-only">{t('notShown')}</span>
      </span>
    </span>
  ) : (
    <Link href={href} className={cn(style, 'hover:underline')}>
      {label}
      <span className={cn('text-base tabular-nums', value > 0 && 'font-semibold')}>{value}</span>
    </Link>
  );
}
