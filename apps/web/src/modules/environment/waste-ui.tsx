'use client';

import type { WasteSummaryDto, WasteTotalDto, WasteUnit } from '@hse/shared';
import { AlertTriangle, Ban, FileWarning } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useDateFormat } from '@/modules/i18n/use-date-format';
import { SmallChip, useLocalized } from '@/modules/inspections/inspection-ui';

/** "12.4 t": Western digits (O-10), units in the reader's language, never converted. */
export function useQuantity(): (quantity: number, unit: WasteUnit) => string {
  const t = useTranslations('environment.waste.quantity');
  const locale = useLocale().startsWith('ar') ? 'ar' : 'en';
  return useCallback(
    (quantity, unit) =>
      t(unit, {
        value: new Intl.NumberFormat(`${locale}-u-nu-latn`, { maximumFractionDigits: 3 }).format(quantity),
        count: quantity,
      }),
    [t, locale],
  );
}

export function Totals({ totals }: { totals: readonly WasteTotalDto[] }) {
  const quantity = useQuantity();
  return (
    <span className="flex flex-wrap gap-x-2 font-semibold tabular-nums">
      {totals.map((total, index) => (
        <span key={total.unit}>
          {index > 0 ? <span aria-hidden>· </span> : null}
          <bdi>{quantity(total.quantity, total.unit)}</bdi>
        </span>
      ))}
    </span>
  );
}

export function WasteChips({ item }: { item: WasteSummaryDto }) {
  const t = useTranslations('environment.waste');
  return (
    <>
      {item.voided ? <SmallChip icon={Ban}>{t('voided')}</SmallChip> : null}
      {item.hazardous ? (
        <SmallChip icon={AlertTriangle} tone="warning">
          {t('hazardous')}
        </SmallChip>
      ) : null}
      {item.proofMissing ? (
        <SmallChip icon={FileWarning} tone="danger">
          {t('proofMissing')}
        </SmallChip>
      ) : null}
    </>
  );
}

/** US-103: number, date, type, quantity, collector and the proof label. */
export function WasteCard({ item, projectId }: { item: WasteSummaryDto; projectId: string }) {
  const pick = useLocalized();
  const quantity = useQuantity();
  const { calendarDate } = useDateFormat();
  return (
    <li>
      <Link
        href={`/projects/${projectId}/environment/waste/${item.id}`}
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 hover:bg-muted/50"
      >
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <bdi dir="ltr" className="font-mono text-muted-foreground">
            {item.reference}
          </bdi>
          <WasteChips item={item} />
        </span>
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">{pick({ en: item.typeNameEn, ar: item.typeNameAr })}</span>
          <bdi className="font-semibold tabular-nums">{quantity(item.quantity, item.unit)}</bdi>
        </span>
        <span className="text-sm text-muted-foreground">
          {calendarDate(item.collectedOn)}
          {item.collector ? (
            <>
              {' · '}
              <bdi>{item.collector}</bdi>
            </>
          ) : null}
        </span>
      </Link>
    </li>
  );
}
