'use client';

import type { ReportRunDto, ReportRunState } from '@hse/shared';
import { CircleAlert, CircleCheck, Clock, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { cn } from '@/utils/cn';

import { reportsService } from './reports.service';

/** `Inspection RMX-02-INS-0044`; a report this app doesn't know yet is "Report". */
export function useReportName(): (key: string, recordReference: string | null) => string {
  const t = useTranslations('reports');
  return useCallback(
    (key, recordReference) => {
      const id = `names.${key.replace('.', '_')}` as 'names.inspections_record';
      const name = t.has(id) ? t(id) : t('otherReport');
      return recordReference
        ? t('nameWithReference', { name, reference: `\u2066${recordReference}\u2069` })
        : name;
    },
    [t],
  );
}

const STATES: Record<ReportRunState, { Icon: typeof Clock; tone: string }> = {
  queued: { Icon: Clock, tone: 'text-muted-foreground' },
  building: { Icon: LoaderCircle, tone: 'text-muted-foreground' },
  ready: { Icon: CircleCheck, tone: 'text-success-foreground' },
  failed: { Icon: CircleAlert, tone: 'text-danger-foreground' },
};

export function ReportState({ run }: { run: Pick<ReportRunDto, 'state'> }) {
  const t = useTranslations('reports.state');
  const { Icon, tone } = STATES[run.state];
  return (
    <span className={cn('inline-flex items-center gap-1 text-sm font-medium', tone)}>
      <Icon aria-hidden className="size-4" />
      {t(run.state)}
    </span>
  );
}

interface MayReport {
  /** Some report or file: "My report files" is shown. */
  files: boolean;
  /** A report about many records: the Reports page is shown. */
  reports: boolean;
  /** The lists this person may export somewhere (US-070). */
  exports: readonly string[];
}
const NOTHING: MayReport = { files: false, reports: false, exports: [] };
const known = new Map<string, MayReport>();

/** What this person may make, for the links on the home screen; asked once per sign-in. */
export function useMayReport(): MayReport {
  const { user } = useAuth();
  const company = useCompany();
  const id = company ? (user?.id ?? null) : null;
  const [may, setMay] = useState(() => (id ? (known.get(id) ?? NOTHING) : NOTHING));
  useEffect(() => {
    if (!id) return;
    const effect = { cancelled: false };
    reportsService.list().then(
      ({ mayReport, reports, exports }) => {
        const next = { files: mayReport, reports: reports.length > 0, exports };
        known.set(id, next);
        if (!effect.cancelled) setMay(next);
      },
      () => undefined,
    );
    return () => {
      effect.cancelled = true;
    };
  }, [id]);
  return may;
}
