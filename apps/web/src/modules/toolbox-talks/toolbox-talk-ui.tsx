'use client';

import { type LocalizedText, localized, type ToolboxTalkSummaryDto } from '@hse/shared';
import { Ban, CheckCircle2, CircleDashed, PenLine, PlayCircle, Users } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useDateFormat } from '@/modules/i18n/use-date-format';
import { cn } from '@/utils/cn';

import { toolboxTalkHref } from './toolbox-talks.service';

/** Topic titles and key points in the reader's language, else the other one (T-114). */
export function useTalkText(): (text: LocalizedText | null | undefined) => string {
  const locale = useLocale();
  return useCallback((text) => localized(text, locale), [locale]);
}

/** Status in words with an icon, never by colour alone (UI rules). */
export function TalkStatusBadge({ status, cancelled }: { status: ToolboxTalkSummaryDto['status']; cancelled: boolean }) {
  const t = useTranslations('toolboxTalks.status');
  const Icon = cancelled ? Ban : status === 'completed' ? CheckCircle2 : status === 'in_progress' ? PlayCircle : CircleDashed;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        cancelled
          ? 'border-border text-muted-foreground'
          : status === 'completed'
            ? 'border-success text-success'
            : status === 'in_progress'
              ? 'border-primary text-primary'
              : 'border-border text-foreground',
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {cancelled ? t('cancelled') : t(status)}
    </span>
  );
}

export function TalkCard({ item }: { item: ToolboxTalkSummaryDto }) {
  const t = useTranslations('toolboxTalks.card');
  const text = useTalkText();
  const { dateTime } = useDateFormat();
  return (
    <li>
      <Link
        href={toolboxTalkHref(item.projectId, item.id)}
        className="flex flex-col gap-2 rounded-xl border border-border bg-background p-4 hover:bg-muted"
      >
        <span className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="font-mono text-sm text-muted-foreground">
            {item.reference}
          </bdi>
          <TalkStatusBadge status={item.status} cancelled={item.cancelled} />
        </span>
        <span className="font-medium">{text(item.topicTitle)}</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>
            <bdi dir="ltr">{dateTime(item.startsAt)}</bdi>
          </span>
          {item.placeName ? <bdi>{item.placeName}</bdi> : null}
          {item.conductor ? <span>{t('conductor', { name: item.conductor.name })}</span> : null}
        </span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1">
            <Users aria-hidden className="size-4" />
            {t('present', { count: item.present })}
          </span>
          {item.absent > 0 ? <span>{t('absent', { count: item.absent })}</span> : null}
          {item.status === 'in_progress' && item.unsigned > 0 ? (
            <span className="inline-flex items-center gap-1 text-warning-foreground">
              <PenLine aria-hidden className="size-4" />
              {t('unsigned', { count: item.unsigned })}
            </span>
          ) : null}
          {item.paperRegister ? <span>{t('paper')}</span> : null}
        </span>
      </Link>
    </li>
  );
}
