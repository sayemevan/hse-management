'use client';

import type { CalendarEntryDto, CalendarKind, CalendarState } from '@hse/shared';
import {
  BadgeCheck,
  ClipboardCheck,
  ClipboardList,
  Files,
  Flame,
  FolderKanban,
  HardHat,
  ListTodo,
  MessagesSquare,
  SearchCheck,
  ShieldAlert,
  Siren,
  Truck,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { cn } from '@/utils/cn';

import type { CalendarText } from './use-calendar-text';

export const KIND_ICONS: Record<CalendarKind, typeof Flame> = {
  inspection: ClipboardCheck,
  permit: Flame,
  risk_assessment_review: ClipboardList,
  toolbox_talk: MessagesSquare,
  drill: Siren,
  action_due: ListTodo,
  investigation_due: SearchCheck,
  worker_record: HardHat,
  equipment_inspection: Truck,
  equipment_certificate: BadgeCheck,
  document_expiry: Files,
  project_end: FolderKanban,
  emergency_plan_review: ShieldAlert,
};

const STATE_TONE: Record<CalendarState, string> = {
  overdue: 'bg-danger-surface text-danger-foreground',
  expired: 'bg-warning-surface text-warning-foreground',
  done: 'bg-success-surface text-success-foreground',
};

function State({ state }: { state: CalendarState }) {
  const t = useTranslations('calendar.state');
  return (
    <span className={cn('w-fit shrink-0 rounded-full px-2 text-xs font-medium', STATE_TONE[state])}>
      {t(state)}
    </span>
  );
}

/** One key per entry and day: a permit stands on several. */
export const entryKey = (entry: CalendarEntryDto) => `${entry.date}-${entry.kind}-${entry.id}`;

/** The entries of a day as a list with everything they say. */
export function EntryList({ items, text }: { items: readonly CalendarEntryDto[]; text: CalendarText }) {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
      {items.map((entry) => {
        const Icon = KIND_ICONS[entry.kind];
        const time = text.time(entry);
        const title = text.title(entry);
        const detail = text.detail(entry);
        return (
          <li key={entryKey(entry)}>
            <Link href={entry.href} className="flex min-h-12 items-start gap-3 p-3 hover:bg-muted">
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  {time ? <bdi className="font-medium text-foreground">{time}</bdi> : null}
                  {text.kind(entry)}
                  {entry.reference ? (
                    <bdi dir="ltr" className="font-mono">
                      {entry.reference}
                    </bdi>
                  ) : null}
                </span>
                {title ? (
                  <span className="line-clamp-2 break-words font-medium">
                    <bdi>{title}</bdi>
                    {detail ? (
                      <>
                        {' · '}
                        <bdi>{detail}</bdi>
                      </>
                    ) : null}
                  </span>
                ) : null}
                {entry.project ? (
                  <span className="truncate text-sm text-muted-foreground">
                    <bdi>{entry.project.name}</bdi>
                  </span>
                ) : null}
              </span>
              {entry.state ? <State state={entry.state} /> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** One entry in the column of a week. */
export function EntryCard({ entry, text }: { entry: CalendarEntryDto; text: CalendarText }) {
  const Icon = KIND_ICONS[entry.kind];
  const time = text.time(entry);
  const title = text.title(entry);
  return (
    <Link
      href={entry.href}
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-border p-2 text-sm hover:border-primary"
    >
      <span className="flex items-start gap-1 text-xs text-muted-foreground">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 break-words">{text.kind(entry)}</span>
      </span>
      {time ? <bdi className="text-xs font-medium">{time}</bdi> : null}
      {title ? (
        <span className="line-clamp-3 break-words font-medium">
          <bdi>{title}</bdi>
        </span>
      ) : null}
      {entry.project ? (
        <bdi dir="ltr" className="w-fit font-mono text-xs text-muted-foreground">
          {entry.project.code}
        </bdi>
      ) : null}
      {entry.state ? <State state={entry.state} /> : null}
    </Link>
  );
}

/** One line inside a day of the month. The day itself is the stop of the keyboard. */
export function EntryLine({ entry, text }: { entry: CalendarEntryDto; text: CalendarText }) {
  const t = useTranslations('calendar.state');
  const Icon = KIND_ICONS[entry.kind];
  const time = text.shortTime(entry);
  const kind = text.kind(entry);
  const words = [text.time(entry), kind, text.title(entry), entry.state && t(entry.state)].filter(Boolean).join(' · ');
  return (
    <Link
      href={entry.href}
      tabIndex={-1}
      title={words}
      className="flex min-w-0 items-center gap-1 rounded px-1 text-xs leading-6 hover:bg-muted"
    >
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      {time ? <bdi className="shrink-0 font-medium">{time}</bdi> : null}
      <span className="min-w-0 truncate">
        <bdi>{text.title(entry) || kind}</bdi>
      </span>
      <span className="sr-only">{words}</span>
    </Link>
  );
}
