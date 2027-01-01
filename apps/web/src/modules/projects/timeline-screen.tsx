'use client';

import {
  PROJECT_ACTIVITY_GROUPS,
  type ActivityEntryDto,
  type ActivityGroup,
  localized,
} from '@hse/shared';
import { ClipboardCheck, ClipboardList, Files, Flame, FolderKanban, HardHat, Leaf, ListChecks, MapPin, MessagesSquare, ShieldAlert, Shirt, Siren, Truck, UserCog, Users } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { cn } from '@/utils/cn';

import { usePositionName, useRecordLabel } from '@/modules/workforce/workforce-ui';

import { changeValue, shownFields } from './activity-change';
import { useCurrentProject } from './project-context';
import { projectContextService } from './structure.service';

const ltr = (text: string) => `${String.fromCharCode(0x2066)}${text}${String.fromCharCode(0x2069)}`;

const GROUP_ICONS = {
  project: FolderKanban,
  members: Users,
  structure: MapPin,
  workforce: HardHat,
  actions: ListChecks,
  inspections: ClipboardCheck,
  safety_events: ShieldAlert,
  risk_assessments: ClipboardList,
  permits: Flame,
  toolbox_talks: MessagesSquare,
  ppe: Shirt,
  equipment: Truck,
  environment: Leaf,
  emergency: Siren,
  documents: Files,
  users: UserCog,
} as const;

/** The sentence of a timeline entry in the reader's language (PLT-18 FR-6; Sprint 8 History). */
export function useActivitySentence() {
  const t = useTranslations('timeline.actions');
  const roles = useTranslations('roles');
  const statuses = useTranslations('projectStatus');
  const levels = useTranslations('structure.level');
  const workforceStatus = useTranslations('workforce.status');
  const positionName = usePositionName();
  const recordLabel = useRecordLabel();
  const methods = useTranslations('actions.method');
  const equipment = useTranslations('equipment');
  const emergency = useTranslations('emergency');
  const locale = useLocale();
  return useCallback(
    (entry: ActivityEntryDto) => {
      const s = entry.snapshot;
      const actor = entry.actorName ?? t('system');
      const values = {
        actor,
        member: s.memberName ?? '',
        role: s.roleCode ? roles(s.roleCode as 'worker') : '',
        place: s.placeName ?? '',
        level: s.placeLevel ? levels(s.placeLevel as 'area') : '',
        count: s.count ?? 0,
        from: '',
        to: '',
        project: s.projectCode ? ltr(s.projectCode) : '',
        position: s.positionName
          ? positionName({ id: '', name: s.positionName, seedKey: s.positionKey ?? null })
          : '',
        // Safety event snapshots also carry a status: what was saved, not the status of a worker.
        status:
          s.status && entry.action.startsWith('workforce.')
            ? workforceStatus(s.status as 'active')
            : '',
        record: s.recordKind
          ? recordLabel({
              kind: s.recordKind as 'training',
              type: s.recordType ?? null,
              name: s.recordName ?? null,
            })
          : '',
        // Sprint 8
        ref: s.actionReference ? ltr(s.actionReference) : '',
        title: s.actionTitle ?? '',
        // Sprint 14 snapshots also carry a signature method: only action entries translate it.
        method: s.method && entry.action.startsWith('action.') ? methods(s.method as 'site_visit') : '',
        reason: s.reason ?? '',
        file: s.fileName ?? '',
        // Sprint 10
        inspection: s.inspectionReference ? ltr(s.inspectionReference) : '',
        template: localized({ en: s.templateNameEn ?? null, ar: s.templateNameAr ?? null }, locale),
        finding: s.findingSeq ?? '',
        // Sprint 11
        event: s.eventReference ? ltr(s.eventReference) : '',
        type: localized({ en: s.typeNameEn ?? null, ar: s.typeNameAr ?? null }, locale),
        recommendation: s.recommendationSeq ?? '',
        // Sprint 12
        assessment: s.assessmentReference ? ltr(s.assessmentReference) : '',
        revision: s.revision ?? '',
        control: s.control ? ltr(s.control) : '',
        review: s.reviewDueOn ?? '',
        // Sprint 13
        permit: s.permitReference ? ltr(s.permitReference) : '',
        permitType: localized({ en: s.permitTypeEn ?? null, ar: s.permitTypeAr ?? null }, locale),
        step: localized({ en: s.stepNameEn ?? null, ar: s.stepNameAr ?? null }, locale),
        round: s.round ?? '',
        // Sprint 14
        talk: s.toolboxTalkReference ? ltr(s.toolboxTalkReference) : '',
        topic: localized({ en: s.topicTitleEn ?? null, ar: s.topicTitleAr ?? null }, locale),
        attendee: s.attendeeName ?? '',
        present: s.present ?? 0,
        worker: s.workerName ?? '',
        item: localized({ en: s.itemNameEn ?? null, ar: s.itemNameAr ?? null }, locale),
        size: s.size ? ltr(s.size) : '',
        quantity: s.quantity ?? 0,
        // Sprint 15
        equipment: s.equipmentCode ? `${ltr(s.equipmentCode)} · ${s.equipmentName ?? ''}` : '',
        day: s.date ? ltr(s.date) : '',
        verdict: s.verdict ? equipment(`verdict.${s.verdict as 'safe'}`) : '',
        hold: s.holdKind ? equipment(`holds.kind.${s.holdKind as 'reported_unsafe'}`) : '',
        kind: s.maintenanceKind ? equipment(`maintenance.kind.${s.maintenanceKind as 'repair'}`) : '',
        certificate: s.certificateType
          ? equipment.has(`certificates.type.${s.certificateType as 'insurance'}`)
            ? equipment(`certificates.type.${s.certificateType as 'insurance'}`)
            : s.certificateType
          : '',
        // Sprint 16
        waste: s.wasteReference ? ltr(s.wasteReference) : '',
        contact: s.contactName ?? '',
        planRevision: s.planRevision ?? 0,
        drill: s.drillReference ? `${ltr(s.drillReference)} · ${s.drillTitle ?? ''}` : '',
        response: s.responseReference ? `${ltr(s.responseReference)} · ${s.responseTitle ?? ''}` : '',
        // Sprint 17
        document: s.documentReference ? `${ltr(s.documentReference)} · ${s.documentTitle ?? ''}` : '',
        documentVersion: s.documentVersion ?? 0,
        hasExpiry: s.documentExpiresOn ? 'yes' : 'no',
        expiry: s.documentExpiresOn ? ltr(s.documentExpiresOn) : '',
        entry: s.entryKind ? emergency(`responses.entry.${s.entryKind as 'note'}`) : '',
      };
      if (entry.action === 'action.owner_changed') {
        const before = entry.changes?.before.owner;
        const after = entry.changes?.after.owner;
        values.from = typeof before === 'string' ? before : '';
        values.to = typeof after === 'string' ? after : '';
      }
      if (entry.action === 'project.status.changed' || entry.action === 'project.restored') {
        const before = entry.changes?.before.status;
        const after = entry.changes?.after.status;
        values.from = typeof before === 'string' ? statuses(before as 'active') : '';
        values.to = typeof after === 'string' ? statuses(after as 'active') : '';
      }
      const key = entry.action.replace(/\./g, '_') as 'project_created';
      return t(key, values);
    },
    [t, roles, statuses, levels, workforceStatus, positionName, recordLabel, methods, equipment, emergency, locale],
  );
}

/** Timeline tab (PLT-18): newest first, grouped by day, filter chips, "Show changes". */
export function TimelineScreen() {
  const t = useTranslations('timeline');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const [group, setGroup] = useState<ActivityGroup | null>(null);
  const [items, setItems] = useState<ActivityEntryDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    (before: string | null) => {
      setError(null);
      if (before) setLoadingMore(true);
      projectContextService
        .timeline(project.id, group, before)
        .then(
          (page) => {
            setItems((current) => (before && current ? [...current, ...page.items] : page.items));
            setNext(page.nextBefore);
          },
          (failure: unknown) => {
            setError(errorMessage(failure));
            setItems((current) => current ?? []);
          },
        )
        .finally(() => {
          setLoadingMore(false);
        });
    },
    [project.id, group, errorMessage],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      load(null);
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [load]);

  const chip = (value: ActivityGroup | null, label: string) => (
    <button
      key={label}
      type="button"
      aria-pressed={group === value}
      onClick={() => {
        setItems(null);
        setGroup(value);
      }}
      className={cn(
        'min-h-10 rounded-full border px-4 text-sm font-medium',
        group === value ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('filter')}>
        {chip(null, t('all'))}
        {PROJECT_ACTIVITY_GROUPS.filter(
          (value) =>
            (value !== 'members' || project.myPermissions.includes('projects.members.view')) &&
            (value !== 'workforce' || project.myPermissions.includes('projects.workforce.view')) &&
            (value !== 'equipment' || project.myPermissions.includes('projects.equipment.view')) &&
            (value !== 'environment' || project.myPermissions.includes('projects.waste.view')) &&
            (value !== 'emergency' || project.myPermissions.includes('projects.emergency.view')) &&
            (value !== 'documents' || project.myPermissions.includes('projects.documents.view')),
        ).map((value) => chip(value, t(`group.${value}`)))}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {items === null ? (
        <div className="flex justify-center p-6" role="status">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <TimelineDays items={items} />
      )}
      {next ? (
        <Button
          variant="secondary"
          disabled={loadingMore}
          onClick={() => {
            load(next);
          }}
        >
          {loadingMore ? <Spinner /> : null}
          {t('loadMore')}
        </Button>
      ) : null}
    </div>
  );
}

/** The entries under "Today", "Yesterday" and then the date. */
export function useEntriesByDay<T extends ActivityEntryDto>(
  items: readonly T[],
): { label: string; entries: T[] }[] {
  const t = useTranslations('timeline');
  const { date } = useDateFormat();
  const [now] = useState(() => Date.now());
  const today = date(now);
  const yesterday = date(now - 24 * 60 * 60 * 1000);
  const days: { label: string; entries: T[] }[] = [];
  for (const item of items) {
    const day = date(item.occurredAt);
    const label = day === today ? t('today') : day === yesterday ? t('yesterday') : day;
    const last = days.at(-1);
    if (last?.label === label) last.entries.push(item);
    else days.push({ label, entries: [item] });
  }
  return days;
}

/** One line of a timeline. The activity center adds the project and opens the record (US-119). */
export function TimelineEntry({
  entry,
  href,
  aside,
  children,
}: {
  entry: ActivityEntryDto;
  href?: string | null;
  /** Beside the time. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations('timeline');
  const { dateTime } = useDateFormat();
  const sentence = useActivitySentence();
  const Icon = GROUP_ICONS[entry.group];
  return (
    <li className="flex gap-3 rounded-xl border border-border p-4">
      <Icon aria-hidden className="mt-1 size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="break-words">
          <span className="sr-only">{t('groupLabel', { group: t(`group.${entry.group}`) })}</span>
          {href ? (
            <Link href={href} className="font-medium underline-offset-4 hover:underline">
              {sentence(entry)}
            </Link>
          ) : (
            sentence(entry)
          )}
          {entry.actorFormer ? ` ${t('formerUser')}` : ''}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          {aside}
          <time dateTime={new Date(entry.occurredAt).toISOString()}>
            {dateTime(entry.occurredAt)}
          </time>
        </span>
        <Changes entry={entry} />
        {children}
      </div>
    </li>
  );
}

/** Entries grouped by day (also the workforce profile History tab, T-56). */
export function TimelineDays({
  items,
  heading: Heading = 'h2',
}: {
  items: ActivityEntryDto[];
  heading?: 'h2' | 'h3';
}) {
  const days = useEntriesByDay(items);
  return (
    <div className="flex flex-col gap-6">
      {days.map((day) => (
        <section key={day.label} className="flex flex-col gap-2">
          <Heading className="text-sm font-semibold text-muted-foreground">{day.label}</Heading>
          <ol className="flex flex-col gap-2">
            {day.entries.map((entry) => (
              <TimelineEntry key={entry.id} entry={entry} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function Changes({ entry }: { entry: ActivityEntryDto }) {
  const t = useTranslations('timeline');
  const fields = useTranslations('timeline.fields');
  const texts = useTranslations();
  const { dateTime, calendarDate } = useDateFormat();
  if (!entry.changes || entry.action === 'project.created') return null;
  const { before, after } = entry.changes;
  const keys = shownFields(after);
  if (keys.length === 0) return null;
  const show = (key: string, raw: unknown): string => {
    const value = changeValue(entry.action, key, raw);
    switch (value.kind) {
      case 'empty':
        return '—';
      case 'long':
        return t('longValue');
      case 'opaque':
        return t('opaqueValue');
      case 'boolean':
        return t(value.value ? 'yes' : 'no');
      case 'day':
        return ltr(calendarDate(value.value));
      case 'instant':
        return ltr(dateTime(value.value));
      case 'code': {
        const path = value.path as 'projectStatus.active';
        return texts.has(path) ? texts(path) : ltr(value.value);
      }
      case 'text':
        return ltr(value.value);
    }
  };
  /** Two ids or structures: "changed" says it all. */
  const opaque = (key: string) =>
    [before[key], after[key]].some((raw) => changeValue(entry.action, key, raw).kind === 'opaque');
  return (
    <details className="text-sm">
      <summary className="min-h-10 cursor-pointer font-medium text-primary">
        {t('showChanges')}
      </summary>
      <dl className="mt-2 flex flex-col gap-1">
        {keys.map((key) => (
          <div key={key} className="flex flex-wrap gap-1">
            <dt className="text-muted-foreground">
              {t('fieldLabel', { field: fields.has(key) ? fields(key as 'name') : key })}
            </dt>
            <dd>
              {opaque(key)
                ? t('opaqueValue')
                : t('change', { before: show(key, before[key]), after: show(key, after[key]) })}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
