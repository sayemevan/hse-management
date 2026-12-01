"use client";

import {
  localized,
  type RiskAssessmentStatus,
  type RiskAssessmentSummaryDto,
  type RiskBandKey,
} from "@hse/shared";
import {
  Archive,
  Ban,
  CheckCircle2,
  Clock,
  FilePen,
  History,
  Send,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";

import { SmallChip } from "@/modules/inspections/inspection-ui";
import { useDateFormat } from "@/modules/i18n/use-date-format";
import { cn } from "@/utils/cn";

import { assessmentHref } from "./risk-assessments.service";

const STATUS_ICONS: Record<RiskAssessmentStatus, typeof Send> = {
  draft: FilePen,
  submitted: Send,
  approved: CheckCircle2,
  superseded: History,
};

/** Status with icon and word (never colour alone). */
export function AssessmentStatusChip({
  status,
  underReview,
  cancelled,
  retired,
}: {
  status: RiskAssessmentStatus;
  underReview?: boolean;
  cancelled?: boolean;
  retired?: boolean;
}) {
  const t = useTranslations("riskAssessments.status");
  if (cancelled)
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium">
        <Ban aria-hidden className="size-3.5" />
        {t("cancelled")}
      </span>
    );
  if (retired)
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium">
        <Archive aria-hidden className="size-3.5" />
        {t("retired")}
      </span>
    );
  const Icon = STATUS_ICONS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        status === "approved" && "border-success/40 bg-success/10",
        status === "submitted" && "border-primary/40 bg-primary/10",
        (status === "draft" || status === "superseded") && "border-border",
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {status === "submitted" && underReview ? t("underReview") : t(status)}
    </span>
  );
}

/** A band as a word (and colour); optional score in left-to-right digits. */
export function BandChip({
  band,
  score,
  label,
}: {
  band: RiskBandKey;
  score?: number;
  /** The stored label (the company's word); falls back to the fixed word for the key. */
  label?: { en: string; ar?: string | null } | null;
}) {
  const t = useTranslations("riskAssessments.band");
  const locale = useLocale();
  const word = label ? localized(label, locale) : t(band);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        band === "critical" && "border-danger bg-danger text-white",
        band === "high" && "border-danger/40 bg-danger/10 text-danger",
        band === "medium" && "border-warning/40 bg-warning/10",
        band === "low" && "border-border",
      )}
    >
      {score !== undefined ? (
        <bdi dir="ltr" className="tabular-nums">
          {String(score)}
        </bdi>
      ) : null}
      {word}
    </span>
  );
}

export function useHazardTypeName() {
  const locale = useLocale();
  return useCallback(
    (item: { hazardTypeEn: string | null; hazardTypeAr: string | null }) =>
      localized({ en: item.hazardTypeEn, ar: item.hazardTypeAr }, locale),
    [locale],
  );
}

/** One assessment in a list (register, My risk assessments). */
export function AssessmentCard({ item }: { item: RiskAssessmentSummaryDto }) {
  const t = useTranslations("riskAssessments");
  const { calendarDate } = useDateFormat();
  return (
    <li>
      <Link
        href={assessmentHref(item.projectId, item.id)}
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 hover:bg-muted"
      >
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="text-sm font-medium text-muted-foreground">
            {item.reference}
          </bdi>
          <AssessmentStatusChip
            status={item.status}
            underReview={item.underReview}
            cancelled={item.cancelled}
            retired={item.retired}
          />
          <SmallChip icon={FilePen}>{t(`kind.${item.kind}`)}</SmallChip>
          {item.openRevision !== null ? (
            <SmallChip icon={History}>
              {t("revisionInProgress", { revision: item.openRevision })}
            </SmallChip>
          ) : null}
          {item.reviewOverdueDays > 0 ? (
            <SmallChip icon={Clock} tone="danger">
              {t("reviewOverdue", { days: item.reviewOverdueDays })}
            </SmallChip>
          ) : null}
        </div>
        <span className="font-medium">{item.title}</span>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {item.highestInitial || item.highestResidual ? (
            <span className="inline-flex items-center gap-1">
              {t("risk")}
              {item.highestInitial ? (
                <BandChip band={item.highestInitial} />
              ) : null}
              <span>{t("arrow")}</span>
              {item.highestResidual ? (
                <BandChip band={item.highestResidual} />
              ) : null}
            </span>
          ) : null}
          {item.owner ? (
            <span>{t("ownerName", { name: item.owner.name })}</span>
          ) : null}
          {item.placeName ? <span>{item.placeName}</span> : null}
          {item.reviewDueOn ? (
            <span>
              {t("reviewBy", { date: calendarDate(item.reviewDueOn) })}
            </span>
          ) : null}
        </div>
      </Link>
    </li>
  );
}
