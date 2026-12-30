'use client';

import type {
  DrillResult,
  DrillSummaryDto,
  MissingPart,
  NextDrillDto,
  PlanAssemblyPointDto,
  ProjectContactDto,
  ResponseSummaryDto,
} from '@hse/shared';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Copy,
  Lock,
  MapPin,
  Phone,
  Siren,
  Users,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { SmallChip } from '@/modules/inspections/inspection-ui';

/** A contact as the pack and the tab both have it. */
export type CallContact = Pick<
  ProjectContactDto,
  'id' | 'group' | 'role' | 'roleName' | 'name' | 'phone' | 'phoneAlt' | 'hours' | 'note'
>;

export function useRoleName(): (contact: Pick<ProjectContactDto, 'role' | 'roleName'>) => string {
  const t = useTranslations('emergency.contacts.roles');
  return useCallback(
    (contact) => (contact.role === 'other' ? (contact.roleName ?? t('other')) : t(contact.role)),
    [t],
  );
}

/** `datetime-local` values in the device's own time, as on the report screen. */
export function toLocalInput(time: number | null): string {
  if (time === null) return '';
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export function fromLocalInput(value: string): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/** One number as a button of at least 56 px; on a desktop it can also be copied. */
function CallNumber({ phone, label, children }: { phone: string; label: string; children: ReactNode }) {
  const t = useTranslations('emergency.contacts');
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex items-stretch gap-2">
      <a
        href={`tel:${phone}`}
        aria-label={t('callLabel', { name: label, phone })}
        className="flex min-h-14 flex-1 items-center gap-3 rounded-xl bg-danger px-4 py-2 text-white hover:bg-danger-hover focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Phone aria-hidden className="size-6 shrink-0" />
        {children}
      </a>
      <Button
        variant="secondary"
        size="icon"
        className="hidden min-h-14 md:inline-flex"
        aria-label={copied ? t('copied') : t('copy', { phone })}
        onClick={() => {
          void navigator.clipboard?.writeText(phone).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
      >
        {copied ? <CheckCircle2 aria-hidden className="size-5" /> : <Copy aria-hidden className="size-5" />}
      </Button>
    </span>
  );
}

/** PLT-42: call buttons with the name, role and number in text. */
export function CallList({
  contacts,
  actions,
}: {
  contacts: readonly CallContact[];
  /** Manager controls of one contact. */
  actions?: (contact: CallContact) => ReactNode;
}) {
  const roleName = useRoleName();
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {contacts.map((contact) => (
        <li key={contact.id} className="flex flex-col gap-1">
          <CallNumber phone={contact.phone} label={contact.name}>
            <span className="flex min-w-0 flex-1 flex-col text-start">
              <span className="text-sm">{roleName(contact)}</span>
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <bdi className="font-semibold">{contact.name}</bdi>
                <bdi dir="ltr" className="text-lg font-semibold tabular-nums">
                  {contact.phone}
                </bdi>
              </span>
            </span>
          </CallNumber>
          {contact.phoneAlt ? (
            <CallNumber phone={contact.phoneAlt} label={contact.name}>
              <bdi dir="ltr" className="text-lg font-semibold tabular-nums">
                {contact.phoneAlt}
              </bdi>
            </CallNumber>
          ) : null}
          {contact.hours || contact.note ? (
            <span className="text-sm text-muted-foreground">
              <bdi>{[contact.hours, contact.note].filter(Boolean).join(' · ')}</bdi>
            </span>
          ) : null}
          {actions?.(contact)}
        </li>
      ))}
    </ul>
  );
}

/** Opens the phone's map app; the directions stay readable without a signal. */
function MapLink({ latitude, longitude }: { latitude: number; longitude: number }) {
  const t = useTranslations('emergency.plan');
  return (
    <a
      href={`https://www.google.com/maps/search/?api=1&query=${String(latitude)},${String(longitude)}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-12 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline print:hidden"
    >
      <MapPin aria-hidden className="size-5" />
      {t('openMap')}
    </a>
  );
}

export function AssemblyPoints({
  points,
  language,
}: {
  points: readonly PlanAssemblyPointDto[];
  language?: string | undefined;
}) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2" {...(language ? { lang: language } : {})}>
      {points.map((point) => (
        <li key={point.key} className="flex gap-3 rounded-xl border border-border p-4">
          <Users aria-hidden className="mt-1 size-6 shrink-0" />
          <span className="flex flex-col gap-1">
            <bdi className="text-lg font-semibold">{point.name}</bdi>
            {point.directions ? <bdi className="whitespace-pre-line">{point.directions}</bdi> : null}
            {point.placeName ? (
              <bdi className="text-sm text-muted-foreground">{point.placeName}</bdi>
            ) : null}
            {point.latitude !== null && point.longitude !== null ? (
              <MapLink latitude={point.latitude} longitude={point.longitude} />
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

const RESULT_ICONS = {
  satisfactory: CheckCircle2,
  needs_improvement: AlertTriangle,
  unsatisfactory: XCircle,
} as const satisfies Record<DrillResult, typeof XCircle>;

export function DrillChips({ drill }: { drill: DrillSummaryDto }) {
  const t = useTranslations('emergency.drills');
  return (
    <>
      <SmallChip
        icon={drill.cancelled ? Ban : drill.status === 'planned' ? CalendarClock : drill.status === 'held' ? Users : Lock}
      >
        {t(drill.cancelled ? 'cancelled' : `status.${drill.status}`)}
      </SmallChip>
      {drill.result ? (
        <SmallChip
          icon={RESULT_ICONS[drill.result]}
          tone={
            drill.result === 'satisfactory' ? 'neutral' : drill.result === 'unsatisfactory' ? 'danger' : 'warning'
          }
        >
          {t(`result.${drill.result}`)}
        </SmallChip>
      ) : null}
      {!drill.announced && !drill.cancelled ? (
        <SmallChip icon={AlertTriangle}>{t('unannounced')}</SmallChip>
      ) : null}
    </>
  );
}

export function DrillCard({ drill, projectId }: { drill: DrillSummaryDto; projectId: string }) {
  const t = useTranslations('emergency.drills');
  const { dateTime } = useDateFormat();
  return (
    <Link
      href={`/projects/${projectId}/emergency/drills/${drill.id}`}
      className="flex flex-col gap-2 rounded-xl border border-border p-4 hover:bg-muted/50"
    >
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <bdi dir="ltr" className="font-mono text-muted-foreground">
          {drill.reference}
        </bdi>
        <DrillChips drill={drill} />
      </span>
      <bdi className="font-medium">{drill.title}</bdi>
      <span className="text-sm text-muted-foreground">
        {[
          t(`type.${drill.type}`),
          dateTime(drill.heldAt ?? drill.plannedAt),
          drill.heldAt === null ? null : t('tookPart', { count: drill.tookPart + drill.headcount }),
          drill.evacuationMinutes === null ? null : t('minutes', { count: drill.evacuationMinutes }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {drill.missing > 0 ? (
        <span className="inline-flex items-center gap-1 text-sm font-medium text-danger">
          <AlertTriangle aria-hidden className="size-4" />
          {t('missing', { count: drill.missing })}
        </span>
      ) : null}
    </Link>
  );
}

/** "Next fire drill due 30 Jun", or how long it is overdue (O-301). */
export function NextDrills({ next }: { next: readonly NextDrillDto[] }) {
  const t = useTranslations('emergency.drills');
  const { calendarDate } = useDateFormat();
  if (next.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {next.map((item) => {
        const overdue = item.daysLeft < 0;
        return (
          <li key={item.type} className={`flex items-start gap-2 ${overdue ? 'font-medium text-danger' : ''}`}>
            {overdue ? (
              <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
            ) : (
              <CalendarClock aria-hidden className="mt-0.5 size-5 shrink-0" />
            )}
            <span>
              {t('next', { type: item.type, date: calendarDate(item.dueOn) })}
              {overdue ? ` · ${t('overdueBy', { days: -item.daysLeft })}` : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function ResponseCard({ item, projectId }: { item: ResponseSummaryDto; projectId: string }) {
  const t = useTranslations('emergency.responses');
  const { dateTime } = useDateFormat();
  return (
    <Link
      href={`/projects/${projectId}/emergency/responses/${item.id}`}
      className="flex flex-col gap-2 rounded-xl border border-border p-4 hover:bg-muted/50"
    >
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <bdi dir="ltr" className="font-mono text-muted-foreground">
          {item.reference}
        </bdi>
        <ResponseChip item={item} />
      </span>
      <bdi className="font-medium">{item.title}</bdi>
      <span className="text-sm text-muted-foreground">
        {t(`type.${item.type}`)} · {dateTime(item.startedAt)}
      </span>
    </Link>
  );
}

export function ResponseChip({ item }: { item: ResponseSummaryDto }) {
  const t = useTranslations('emergency.responses');
  if (item.status === 'open')
    return (
      <SmallChip icon={Siren} tone="danger">
        {t('status.open')}
      </SmallChip>
    );
  return (
    <SmallChip icon={Lock}>
      {t(item.closeKind === 'started_in_error' ? 'closeKind.started_in_error' : 'status.closed')}
    </SmallChip>
  );
}

/** What is still missing, each with a link to its place on the page (`part-…` ids). */
export function MissingParts({
  title,
  parts,
  label,
}: {
  title: string;
  parts: readonly MissingPart[];
  label: (part: MissingPart) => string;
}) {
  if (parts.length === 0) return null;
  return (
    <Alert tone="warning">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc ps-5">
        {parts.map((part) => (
          <li key={`${part.part}-${part.key ?? ''}`}>
            <a href={`#${partId(part.part, part.key)}`} className="underline underline-offset-4">
              {label(part)}
            </a>
          </li>
        ))}
      </ul>
    </Alert>
  );
}

export function partId(part: string, key?: string): string {
  return `part-${part}${key ? `-${key}` : ''}`;
}

export function BackTo({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="self-start text-sm text-primary underline-offset-4 hover:underline print:hidden">
      {children}
    </Link>
  );
}

/** "This app doesn't raise the alarm…": on the tab and before a response is written. */
export function AlarmNote() {
  const t = useTranslations('emergency');
  return <Alert tone="warning">{t('alarmNote')}</Alert>;
}
