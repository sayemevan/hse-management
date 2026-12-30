'use client';

import {
  normalizeSearchText,
  SEARCH_LIMITS,
  type SearchResultDto,
  type SearchType,
  searchWords,
} from '@hse/shared';
import {
  ClipboardCheck,
  ClipboardList,
  FileText,
  Flame,
  FolderKanban,
  HardHat,
  ListTodo,
  MessagesSquare,
  Recycle,
  ShieldAlert,
  Siren,
  Truck,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useLocalized } from '@/modules/inspections/inspection-ui';

import { matchParts } from './match-text';

const TYPE_ICONS: Record<SearchType, typeof FileText> = {
  project: FolderKanban,
  document: FileText,
  inspection: ClipboardCheck,
  safety_event: ShieldAlert,
  permit: Flame,
  risk_assessment: ClipboardList,
  action: ListTodo,
  toolbox_talk: MessagesSquare,
  equipment: Truck,
  waste: Recycle,
  drill: Siren,
  workforce: HardHat,
};

/** From two letters, or one digit (a record number). */
export function isSearchable(text: string): boolean {
  return (
    searchWords(text).join('').length >= SEARCH_LIMITS.textMin ||
    /^\d$/.test(normalizeSearchText(text))
  );
}

/** A record's own status in words. */
export function useSearchStatus(): (type: SearchType, status: string) => string | null {
  const projects = useTranslations('projectStatus');
  const inspections = useTranslations('inspections.status');
  const events = useTranslations('safetyEvents.status');
  const permits = useTranslations('permits.status');
  const assessments = useTranslations('riskAssessments.status');
  const actions = useTranslations('actions.status');
  const talks = useTranslations('toolboxTalks.status');
  const drills = useTranslations('emergency.drills.status');
  const workforce = useTranslations('workforce.status');
  return useCallback(
    (type, status) => {
      switch (type) {
        case 'project':
          return projects(status as 'active');
        case 'inspection':
          return inspections(status as 'draft');
        case 'safety_event':
          return events(status as 'reported');
        case 'permit':
          return permits(status === 'active' ? 'inForce' : (status as 'draft'));
        case 'risk_assessment':
          return assessments(status as 'draft');
        case 'action':
          return actions(status as 'open');
        case 'toolbox_talk':
          return talks(status as 'draft');
        case 'drill':
          return drills(status as 'planned');
        case 'workforce':
          return workforce(status as 'active');
        default:
          return null;
      }
    },
    [projects, inspections, events, permits, assessments, actions, talks, drills, workforce],
  );
}

/** The matching part is bold and underlined, so it never relies on colour alone. */
export function Marked({ text, search }: { text: string; search: string }) {
  return matchParts(text, search).map((part, index) =>
    part.match ? (
      <mark key={index} className="bg-transparent font-bold text-inherit underline underline-offset-4">
        {part.text}
      </mark>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  );
}

/** One result: icon and type in words, reference, title, project and status. */
export function ResultBody({ item, search }: { item: SearchResultDto; search: string }) {
  const t = useTranslations('search');
  const pick = useLocalized();
  const status = useSearchStatus();
  const Icon = TYPE_ICONS[item.type];
  const state = item.ended ? t(`ended.${item.ended}`) : item.status ? status(item.type, item.status) : null;
  return (
    <span className="flex min-w-0 items-start gap-3">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {t(`type.${item.type}`)}
          {item.reference ? (
            <bdi dir="ltr" className="font-mono">
              <Marked text={item.reference} search={search} />
            </bdi>
          ) : null}
        </span>
        <span className="break-words font-medium">
          <bdi>
            <Marked text={pick(item.title)} search={search} />
          </bdi>
        </span>
        <span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
          {item.detail ? (
            <bdi>
              <Marked text={item.detail} search={search} />
            </bdi>
          ) : null}
          {item.projectName && item.type !== 'project' ? (
            <span>
              <bdi dir="ltr">{item.projectCode}</bdi> <bdi>{item.projectName}</bdi>
            </span>
          ) : null}
          {state ? <span className="rounded-full bg-muted px-2">{state}</span> : null}
          {item.projectArchived ? <span className="rounded-full bg-muted px-2">{t('archived')}</span> : null}
        </span>
      </span>
    </span>
  );
}

/** "Permits couldn't be searched. Try again." */
export function useUnavailableText(): (types: readonly SearchType[]) => string {
  const t = useTranslations('search');
  return useCallback(
    (types) => t('unavailable', { types: types.map((type) => t(`types.${type}`)).join(t('separator')) }),
    [t],
  );
}
