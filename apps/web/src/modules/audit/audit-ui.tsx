'use client';

import type { AuditEntryDto } from '@hse/shared';
import { CircleX } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useAuditText } from './use-audit-text';

/** The person, "System", or somebody who has no name here. */
export function EntryActor({ entry }: { entry: AuditEntryDto }) {
  const t = useTranslations('auditLog');
  const timeline = useTranslations('timeline');
  const { actor } = entry;
  if (!actor) return <span className="text-muted-foreground">{t('system')}</span>;
  if (!actor.name)
    return (
      <span className="text-muted-foreground">
        {entry.company ? t('companyUser') : t('otherPerson')}
      </span>
    );
  return (
    <span>
      <bdi>{actor.name}</bdi>
      {actor.former ? (
        <span className="text-muted-foreground"> {timeline('formerUser')}</span>
      ) : null}
    </span>
  );
}

export function OutcomeMark() {
  const t = useTranslations('auditLog');
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-danger-surface px-2 py-0.5 text-xs font-medium whitespace-nowrap text-danger-foreground">
      <CircleX aria-hidden className="size-3.5" />
      {t('refused')}
    </span>
  );
}

export function RecordName({ record }: { record: NonNullable<AuditEntryDto['record']> }) {
  const text = useAuditText();
  const roles = useTranslations('roles');
  const label =
    record.label ??
    (record.type === 'role' && roles.has(record.id as 'worker')
      ? roles(record.id as 'worker')
      : null);
  return (
    <span>
      {text.recordType(record.type)}
      {label ? (
        <>
          {' '}
          <bdi className="font-medium">{label}</bdi>
        </>
      ) : null}
    </span>
  );
}
