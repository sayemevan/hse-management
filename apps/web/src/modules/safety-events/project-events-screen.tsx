"use client";

import {
  ENVIRONMENT_FILTERS,
  SAFETY_EVENT_FAMILIES,
  SAFETY_EVENT_STATUSES,
  SAFETY_SEVERITIES,
  type SafetyEventPageDto,
} from "@hse/shared";
import { Megaphone } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { FilterBar } from "@/modules/filters/filter-bar";
import { type FilterDef, usePeopleOptions, usePlaceDef } from "@/modules/filters/filter-defs";
import { useListFilters } from "@/modules/filters/use-list-filters";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { useCurrentProject } from "@/modules/projects/project-context";
import { ProjectExportButton } from "@/modules/reports/export-button";
import { cn } from "@/utils/cn";

import { eventHref, REPORT_ROUTE } from "./safety-event-offline";
import { EventCard } from "./safety-event-ui";
import { safetyEventsService } from "./safety-events.service";

const FILTERS = [
  "open",
  "critical_high",
  "to_review",
  "overdue",
  "verification",
] as const;
type Filter = (typeof FILTERS)[number];

/** PLT-33: the project's Safety events tab — counts, filters, cards. */
export function ProjectSafetyEventsScreen() {
  const t = useTranslations("safetyEvents.tab");
  const ts = useTranslations("safetyEvents.severity");
  const tf = useTranslations("safetyEvents.family");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  // The tab opens with the open events; "all" shows every one (US-080).
  const filters = useListFilters("safety_events", {
    projectId: project.id,
    implicit: { filter: "open" },
  });
  const { query, ready, values, set } = filters;
  const filter = values.filter;
  const tStatus = useTranslations("safetyEvents.status");
  const people = usePeopleOptions();
  const place = usePlaceDef(project.id);
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: "select",
        name: "filter",
        label: t("show"),
        options: FILTERS.map((value) => ({ value, label: t(`filters.${value}`) })),
        partial: true,
        chipOnly: true,
      },
      {
        kind: "select",
        name: "status",
        label: t("status"),
        options: SAFETY_EVENT_STATUSES.map((value) => ({ value, label: tStatus(value) })),
      },
      { kind: "dates", label: t("date"), from: "from", to: "to", period: true },
      {
        kind: "select",
        name: "severity",
        label: t("severity"),
        options: SAFETY_SEVERITIES.map((value) => ({ value, label: ts(value) })),
      },
      {
        kind: "select",
        name: "family",
        label: t("family"),
        options: SAFETY_EVENT_FAMILIES.map((value) => ({ value, label: tf(value) })),
      },
      {
        kind: "select",
        name: "environment",
        label: t("environment"),
        options: ENVIRONMENT_FILTERS.map((value) => ({ value, label: t(`environments.${value}`) })),
      },
      { kind: "select", name: "reporter", label: t("reporter"), options: people, partial: true },
      place,
      { kind: "select", name: "type", label: t("type"), options: null, chipOnly: true },
      { kind: "check", name: "voided", label: t("showVoided") },
    ],
    [t, tStatus, ts, tf, people, place],
  );
  const [page, setPage] = useState<SafetyEventPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    const state = { gone: false };
    safetyEventsService.list(project.id, { ...query, limit: 50 }).then(
      (result) => {
        if (state.gone) return;
        setPage(result);
        setError(null);
      },
      (failure: unknown) => {
        if (!state.gone) setError(errorMessage(failure));
      },
    );
    return () => {
      state.gone = true;
    };
  }, [project.id, ready, query, errorMessage]);

  const counts = page?.counts;
  const countOf = (name: Filter) =>
    !counts
      ? null
      : name === "open"
        ? counts.open
        : name === "critical_high"
          ? counts.criticalHigh
          : name === "to_review"
            ? counts.toReview
            : name === "overdue"
              ? counts.overdueInvestigations
              : counts.verification;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t("title")}</h2>
        {page?.canReport ? (
          <Link
            href={`${REPORT_ROUTE}?project=${project.id}`}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-5 font-medium text-white hover:bg-primary/90"
          >
            <Megaphone aria-hidden className="size-5" />
            {t("report")}
          </Link>
        ) : null}
      </div>
      {page && !page.canViewAll ? (
        <Alert tone="info">{t("ownOnly")}</Alert>
      ) : null}
      <FilterBar
        filters={filters}
        defs={defs}
        searchLabel={t("search")}
        actions={
          <ProjectExportButton reportKey="safety_events.list" filters={query} total={page?.total} />
        }
      >
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("show")}>
        {FILTERS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={filter === name}
            onClick={() => {
              set({ filter: filter === name ? "all" : name });
            }}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium",
              filter === name
                ? "border-primary bg-primary text-white"
                : "border-border hover:bg-muted",
            )}
          >
            {t(`filters.${name}`)}
            {countOf(name) !== null ? (
              <span className="tabular-nums">{countOf(name)}</span>
            ) : null}
          </button>
        ))}
      </div>
      </FilterBar>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        <div className="flex items-center gap-3" role="status">
          <Spinner />
          {tc("loading")}
        </div>
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {page.items.map((item) => (
            <EventCard
              key={item.id}
              item={item}
              href={eventHref(item.projectId, item.id)}
            />
          ))}
        </ul>
      )}
      {page && page.items.length < page.total ? (
        <Button
          variant="secondary"
          onClick={() => {
            safetyEventsService
              .list(project.id, { ...query, limit: 50, offset: page.items.length })
              .then(
                (next) => {
                  setPage({ ...next, items: [...page.items, ...next.items] });
                },
                (failure: unknown) => {
                  setError(errorMessage(failure));
                },
              );
          }}
        >
          {t("more")}
        </Button>
      ) : null}
    </div>
  );
}
