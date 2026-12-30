'use client';

import type {
  EquipmentAvailability,
  EquipmentFileDto,
  EquipmentSummaryDto,
  EquipmentWarning,
  InspectionVerdict,
} from '@hse/shared';
import { AlertTriangle, Archive, CheckCircle2, Clock, FileText, OctagonX, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { openBlob } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { useLocalized } from '../inspections/inspection-ui';
import { equipmentService } from './equipment.service';

const AVAILABILITY = {
  available: { Icon: CheckCircle2, tone: 'bg-success-surface text-success-foreground' },
  unavailable: { Icon: OctagonX, tone: 'bg-danger text-white' },
  retired: { Icon: Archive, tone: 'bg-muted text-foreground' },
} as const;

/** T-132: "Available", "Do not use" or "Retired", the same on every page: icon and words. */
export function AvailabilityBadge({
  value,
  large,
}: {
  value: EquipmentAvailability;
  large?: boolean;
}) {
  const t = useTranslations('equipment.availability');
  const { Icon, tone } = AVAILABILITY[value];
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1 rounded-full font-semibold',
        large ? 'px-4 py-1.5 text-base' : 'px-2.5 py-0.5 text-sm',
        tone,
      )}
    >
      <Icon aria-hidden className={large ? 'size-5' : 'size-4'} />
      {t(value)}
    </span>
  );
}

const URGENT: readonly EquipmentWarning[] = [
  'inspection_overdue',
  'certificate_expired',
  'certificate_missing',
];

/** O-275: beside the availability, never changing it. */
export function Warnings({
  warnings,
  max,
}: {
  warnings: readonly EquipmentWarning[];
  max?: number;
}) {
  const t = useTranslations('equipment.warnings');
  if (warnings.length === 0) return null;
  const shown = max ? warnings.slice(0, max) : warnings;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {shown.map((w) => {
        const urgent = URGENT.includes(w);
        const Icon = urgent ? AlertTriangle : Clock;
        return (
          <li
            key={w}
            className={cn(
              'inline-flex items-center gap-1',
              urgent ? 'font-medium text-danger' : 'text-warning-foreground',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {t(w)}
          </li>
        );
      })}
      {shown.length < warnings.length ? (
        <li className="text-muted-foreground">
          {t('more', { count: warnings.length - shown.length })}
        </li>
      ) : null}
    </ul>
  );
}

const VERDICT = {
  safe: { Icon: CheckCircle2, tone: 'text-success-foreground' },
  safe_with_findings: { Icon: AlertTriangle, tone: 'text-warning-foreground' },
  unsafe: { Icon: OctagonX, tone: 'text-danger' },
} as const;

/** T-131: icon and words; `large` on the submit sheet. */
export function VerdictText({ verdict, large }: { verdict: InspectionVerdict; large?: boolean }) {
  const t = useTranslations('equipment.verdict');
  const { Icon, tone } = VERDICT[verdict];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-semibold',
        large ? 'text-xl' : 'text-sm',
        tone,
      )}
    >
      <Icon aria-hidden className={large ? 'size-7' : 'size-4'} />
      {t(verdict)}
    </span>
  );
}

export function EquipmentCode({ children }: { children: string }) {
  return (
    <bdi dir="ltr" className="w-fit font-mono font-semibold">
      {children}
    </bdi>
  );
}

/** PLT-40: one card of the project tab or the company register. */
export function EquipmentCard({
  item,
  href,
  showProjects,
}: {
  item: EquipmentSummaryDto;
  href: string;
  showProjects?: boolean;
}) {
  const t = useTranslations('equipment.list');
  const pick = useLocalized();
  return (
    <li>
      <Link
        href={href}
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 hover:bg-muted/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <EquipmentCode>{item.code}</EquipmentCode>
          <AvailabilityBadge value={item.availability} />
        </div>
        <p className="font-medium">
          <bdi>{item.name}</bdi>
        </p>
        <p className="text-sm text-muted-foreground">
          {pick({ en: item.category.nameEn, ar: item.category.nameAr })}
          {item.placeName ? (
            <>
              {' · '}
              <bdi>{item.placeName}</bdi>
            </>
          ) : null}
          {showProjects ? (
            <>
              {' · '}
              {item.projects.length > 0 ? (
                <bdi dir="ltr">{item.projects.map((p) => p.code).join(', ')}</bdi>
              ) : (
                t('unassigned')
              )}
            </>
          ) : null}
        </p>
        <Warnings warnings={item.warnings} max={2} />
      </Link>
    </li>
  );
}

export function PhotoThumb({
  load,
  name,
  small,
}: {
  load: () => Promise<Blob>;
  name: string;
  small?: boolean;
}) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const state: { url: string | null; gone: boolean } = { url: null, gone: false };
    load().then(
      (blob) => {
        if (state.gone) return;
        state.url = URL.createObjectURL(blob);
        setSrc(state.url);
      },
      () => undefined,
    );
    return () => {
      state.gone = true;
      if (state.url) URL.revokeObjectURL(state.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the file never changes
  }, []);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a blob URL, not an optimisable asset
    <img src={src} alt={name} className={cn(small ? 'size-16' : 'size-24', 'rounded-lg object-cover')} />
  ) : (
    <span aria-hidden className={cn(small ? 'size-16' : 'size-24', 'block rounded-lg bg-muted')} />
  );
}

/** Photos as thumbnails and PDFs as links; both open with the reader's token. */
export function FileList({
  files,
  projectId,
  equipmentId,
  onRemove,
}: {
  files: readonly EquipmentFileDto[];
  projectId: string | null;
  equipmentId: string;
  onRemove?: ((id: string) => void) | undefined;
}) {
  const t = useTranslations('equipment.files');
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-3">
      {files.map((file) => {
        const load = () => equipmentService.file(projectId, equipmentId, file.id);
        const image = file.contentType.startsWith('image/');
        return (
          <li key={file.id} className="relative">
            <button
              type="button"
              aria-label={t('open', { name: file.name })}
              onClick={() => void openBlob(load).catch(() => undefined)}
              className={
                image
                  ? 'block'
                  : 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted'
              }
            >
              {image ? (
                <PhotoThumb load={load} name={file.name} />
              ) : (
                <>
                  <FileText aria-hidden className="size-4" />
                  <bdi>{file.name}</bdi>
                </>
              )}
            </button>
            {onRemove ? (
              <Button
                variant="secondary"
                size="sm"
                className="absolute -end-2 -top-2 min-h-8 rounded-full px-1.5"
                aria-label={t('remove', { name: file.name })}
                onClick={() => onRemove(file.id)}
              >
                <X aria-hidden className="size-4" />
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** A file button with the camera on phones. */
export function FileButton({
  label,
  accept,
  onFile,
  disabled,
}: {
  label: string;
  accept: string;
  onFile: (file: File) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={cn(
        'inline-flex min-h-10 w-fit cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium focus-within:outline-2 hover:bg-muted',
        disabled ? 'pointer-events-none opacity-50' : '',
      )}
    >
      {label}
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          if (chosen) onFile(chosen);
          e.target.value = '';
        }}
      />
    </label>
  );
}

/** "Every month", "Every 3 months", "Every day". */
export function useIntervalText(): (unit: 'day' | 'month', count: number) => string {
  const t = useTranslations('equipment.schedules');
  return (unit, count) =>
    unit === 'day' ? t('everyDays', { count }) : t('everyMonths', { count });
}
