"use client";

import {
  type PermitSummaryDto,
  type PermitText,
  permitText,
} from "@hse/shared";
import {
  Ban,
  CheckCircle2,
  Clock,
  FilePen,
  Flame,
  Hourglass,
  Lock,
  PauseCircle,
  PlayCircle,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { useDateFormat } from "@/modules/i18n/use-date-format";
import { SmallChip } from "@/modules/inspections/inspection-ui";
import { cn } from "@/utils/cn";

import { permitHref } from "./permits.service";

const MINUTE = 60_000;

/** The template text in the reader's language (both languages are stored, O-209). */
export function usePermitText() {
  const locale = useLocale();
  return useCallback(
    (text: PermitText | null | undefined) => permitText(text, locale),
    [locale],
  );
}

/** "now" that moves every minute, for countdowns (T-107: never shown late). */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

/** The time zone permit times are shown and entered in (T-112: the reader's, the company's by default). */
export function usePermitZone(): string {
  return useDateFormat().options.timeZone;
}

/** A time with the zone name (T-112). */
export function useZonedTime() {
  const { dateTime } = useDateFormat();
  const zone = usePermitZone();
  return useCallback(
    (time: number | null) =>
      time === null ? "—" : `${dateTime(time)}${zone ? ` (${zone})` : ""}`,
    [dateTime, zone],
  );
}

/** "2 h 10 min". */
export function useDuration() {
  const t = useTranslations("permits.time");
  return useCallback(
    (ms: number) => {
      const minutes = Math.max(0, Math.round(ms / MINUTE));
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      if (hours === 0) return t("minutes", { minutes: rest });
      if (rest === 0) return t("hours", { hours });
      return t("hoursMinutes", { hours, minutes: rest });
    },
    [t],
  );
}

type Status =
  | "draft"
  | "pending"
  | "underReview"
  | "approved"
  | "inForce"
  | "suspended"
  | "expired"
  | "closed"
  | "closedOut"
  | "cancelled"
  | "rejected";

export function permitDisplayStatus(item: PermitSummaryDto): Status {
  if (item.cancelled) return "cancelled";
  if (item.rejected) return "rejected";
  if (item.effectiveStatus === "closed")
    return item.expiredAt !== null ? "closedOut" : "closed";
  if (item.effectiveStatus === "expired") return "expired";
  if (item.effectiveStatus === "active")
    return item.suspended ? "suspended" : "inForce";
  if (item.effectiveStatus === "pending")
    return item.underReview ? "underReview" : "pending";
  return item.effectiveStatus === "approved" ? "approved" : "draft";
}

const ICONS: Record<Status, typeof Send> = {
  draft: FilePen,
  pending: Send,
  underReview: Send,
  approved: CheckCircle2,
  inForce: PlayCircle,
  suspended: PauseCircle,
  expired: Hourglass,
  closed: Lock,
  closedOut: Lock,
  cancelled: Ban,
  rejected: XCircle,
};

/** Status with icon and word (never colour alone, PLT-36). */
export function PermitStatusChip({ item }: { item: PermitSummaryDto }) {
  const t = useTranslations("permits.status");
  const status = permitDisplayStatus(item);
  const Icon = ICONS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        status === "inForce" && "border-success bg-success text-white",
        status === "suspended" &&
          "border-warning bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgba(0,0,0,0.06)_4px,rgba(0,0,0,0.06)_8px)]",
        status === "approved" && "border-success/40 bg-success/10",
        (status === "pending" || status === "underReview") &&
          "border-primary/40 bg-primary/10",
        status === "expired" && "border-danger/40 bg-danger/10 text-danger",
        ["draft", "closed", "closedOut", "cancelled", "rejected"].includes(
          status,
        ) && "border-border bg-muted",
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {t(status)}
    </span>
  );
}

/** "Ends in 1 h 20 min" / "Ended". */
export function TimeLeft({
  endsAt,
  now,
}: {
  endsAt: number | null;
  now: number;
}) {
  const t = useTranslations("permits.time");
  const duration = useDuration();
  if (endsAt === null) return null;
  const left = endsAt - now;
  return (
    <SmallChip
      icon={Clock}
      tone={
        left <= 0 ? "danger" : left <= 2 * 60 * MINUTE ? "warning" : "neutral"
      }
    >
      {left <= 0 ? t("ended") : t("left", { duration: duration(left) })}
    </SmallChip>
  );
}

/** One permit in a list (register, board, My permits). */
export function PermitCard({
  item,
  now,
}: {
  item: PermitSummaryDto;
  now: number;
}) {
  const t = useTranslations("permits");
  const text = usePermitText();
  const zoned = useZonedTime();
  const showClock =
    item.effectiveStatus === "active" || item.effectiveStatus === "approved";
  return (
    <li>
      <Link
        href={permitHref(item.projectId, item.id)}
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 hover:bg-muted"
      >
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="text-sm font-medium text-muted-foreground">
            {item.reference}
          </bdi>
          <PermitStatusChip item={item} />
          <SmallChip icon={Flame}>{text(item.templateName)}</SmallChip>
          {item.stepName &&
          item.effectiveStatus === "pending" &&
          !item.rejected &&
          !item.cancelled ? (
            <SmallChip icon={Send}>
              {t("stepOf", {
                step: item.currentStep + 1,
                count: item.stepCount,
                name: text(item.stepName),
              })}
            </SmallChip>
          ) : null}
          {item.closureRequested ? (
            <SmallChip icon={Lock}>{t("closureRequested")}</SmallChip>
          ) : null}
          {item.riskAssessmentAttention ? (
            <SmallChip icon={ShieldAlert} tone="warning">
              {t("raAttention")}
            </SmallChip>
          ) : null}
          {item.noEligibleApprover ? (
            <SmallChip icon={ShieldAlert} tone="danger">
              {t("noEligibleApprover")}
            </SmallChip>
          ) : null}
          {showClock ? <TimeLeft endsAt={item.endsAt} now={now} /> : null}
        </div>
        <span className="font-medium">
          {item.description || t("noDescription")}
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {item.placeName ? <span>{item.placeName}</span> : null}
          {item.startsAt !== null ? (
            <span>
              {t("window", {
                from: zoned(item.startsAt),
                to: zoned(item.endsAt),
              })}
            </span>
          ) : null}
          {item.personInCharge ? (
            <span>{t("inCharge", { name: item.personInCharge.name })}</span>
          ) : null}
        </div>
      </Link>
    </li>
  );
}
