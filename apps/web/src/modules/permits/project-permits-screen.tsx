"use client";

import {
  PERMIT_CATEGORIES,
  PERMIT_FILTERS,
  type PermitBoardDto,
  type PermitCountsDto,
  type PermitFilter,
  type PermitPageDto,
  type PermitTemplateOptionDto,
} from "@hse/shared";
import { LayoutGrid, List, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { FilterBar } from "@/modules/filters/filter-bar";
import { type FilterDef, usePlaceDef } from "@/modules/filters/filter-defs";
import { useListFilters } from "@/modules/filters/use-list-filters";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { useCurrentProject } from "@/modules/projects/project-context";
import { ProjectExportButton } from "@/modules/reports/export-button";
import { FormDialog } from "@/modules/workforce/workforce-ui";
import { cn } from "@/utils/cn";

import { PermitCard, useMinuteClock, usePermitText } from "./permit-ui";
import { permitHref, permitsService } from "./permits.service";

const COUNT_OF: Record<PermitFilter, keyof PermitCountsDto> = {
  in_force: "inForce",
  suspended: "suspended",
  pending: "pending",
  approved: "approved",
  expiring: "expiring",
  expired_open: "expiredOpen",
  closed_today: "closedToday",
  draft: "draft",
};

/** PLT-36 (O-230): the project's Permits tab — counts, filters, cards, and the In force now board. */
export function ProjectPermitsScreen() {
  const t = useTranslations("permits.register");
  const tp = useTranslations("permits");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const now = useMinuteClock();
  const [view, setView] = useState<"list" | "board">("list");
  const filters = useListFilters("permits", { projectId: project.id });
  const { query, ready, values, set } = filters;
  const filter = values.filter;
  const place = usePlaceDef(project.id);
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: "select",
        name: "filter",
        label: t("show"),
        options: PERMIT_FILTERS.map((value) => ({ value, label: t(`filters.${value}`) })),
        chipOnly: true,
      },
      {
        kind: "select",
        name: "category",
        label: t("category"),
        options: PERMIT_CATEGORIES.map((value) => ({ value, label: tp(`category.${value}`) })),
      },
      { kind: "dates", label: t("date"), from: "from", to: "to", period: true },
      place,
      { kind: "select", name: "template", label: t("template"), options: null, chipOnly: true },
      { kind: "text", name: "date", label: t("date"), chipOnly: true },
      { kind: "check", name: "mine", label: t("mine") },
      { kind: "check", name: "all", label: t("showAll") },
    ],
    [t, tp, place],
  );
  const [page, setPage] = useState<PermitPageDto | null>(null);
  const [board, setBoard] = useState<PermitBoardDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!ready) return;
    const state = { gone: false };
    permitsService.list(project.id, { ...query, limit: 50 }).then(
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

  useEffect(() => {
    if (view !== "board") return;
    permitsService.board(project.id).then(setBoard, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [project.id, view, errorMessage]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t("title")}</h2>
        <div className="flex flex-wrap gap-2">
          <div
            className="inline-flex rounded-lg border border-border"
            role="group"
            aria-label={t("view")}
          >
            {(["list", "board"] as const).map((v) => {
              const Icon = v === "list" ? List : LayoutGrid;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => {
                    setView(v);
                  }}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 px-3 text-sm font-medium first:rounded-s-lg last:rounded-e-lg",
                    view === v ? "bg-primary text-white" : "hover:bg-muted",
                  )}
                >
                  <Icon aria-hidden className="size-4" />
                  {t(`views.${v}`)}
                </button>
              );
            })}
          </div>
          {page?.canRequest && !readOnly ? (
            <Button
              onClick={() => {
                setCreating(true);
              }}
            >
              <Plus aria-hidden className="size-5" />
              {t("new")}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {view === "board" ? (
        !board ? (
          <Spinner />
        ) : board.areas.length === 0 ? (
          <p className="text-muted-foreground">{t("boardEmpty")}</p>
        ) : (
          <div className="flex flex-col gap-4">
            {board.areas.map((area) => (
              <section
                key={area.areaId ?? "none"}
                className="flex flex-col gap-2"
              >
                <h3 className="font-semibold">
                  {area.areaName ?? t("noArea")}
                </h3>
                <ul className="grid gap-2 lg:grid-cols-2">
                  {area.permits.map((item) => (
                    <PermitCard key={item.id} item={item} now={now} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )
      ) : (
        <>
          <FilterBar
            filters={filters}
            defs={defs}
            searchLabel={t("search")}
            actions={
              <ProjectExportButton reportKey="permits.list" filters={query} total={page?.total} />
            }
          >
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("show")}>
            {PERMIT_FILTERS.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={filter === name}
                onClick={() => {
                  set({ filter: filter === name ? null : name });
                }}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium",
                  filter === name
                    ? "border-primary bg-primary text-white"
                    : "border-border hover:bg-muted",
                )}
              >
                {t(`filters.${name}`)}
                {page ? (
                  <span className="tabular-nums">
                    {page.counts[COUNT_OF[name]]}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          </FilterBar>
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
                <PermitCard key={item.id} item={item} now={now} />
              ))}
            </ul>
          )}
          {page && page.items.length < page.total ? (
            <Button
              variant="secondary"
              onClick={() => {
                permitsService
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
        </>
      )}
      {creating ? (
        <NewPermitDialog
          projectId={project.id}
          onClose={() => {
            setCreating(false);
          }}
        />
      ) : null}
    </div>
  );
}

/** US-048: pick a permit type (by category) to start a Draft. */
function NewPermitDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const t = useTranslations("permits.new");
  const tp = useTranslations("permits");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const text = usePermitText();
  const ids = useId();
  const [options, setOptions] = useState<PermitTemplateOptionDto[] | null>(
    null,
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    permitsService.templates(projectId).then(setOptions, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [projectId, errorMessage]);

  const submit = () => {
    if (!picked) {
      setError(t("pick"));
      return;
    }
    setSaving(true);
    permitsService
      .create(projectId, { templateId: picked })
      .then(
        (created) => {
          router.push(permitHref(projectId, created.id));
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      )
      .finally(() => {
        setSaving(false);
      });
  };

  const categories = PERMIT_CATEGORIES.filter((c) =>
    options?.some((o) => o.category === c),
  );
  return (
    <FormDialog
      open
      title={t("title")}
      error={error}
      saving={saving}
      submitLabel={t("create")}
      cancelLabel={tc("cancel")}
      onSubmit={submit}
      onClose={onClose}
    >
      {options === null ? (
        <Spinner />
      ) : options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        categories.map((category) => (
          <fieldset key={category} className="flex flex-col gap-2">
            <legend className="text-sm font-semibold">
              {tp(`category.${category}`)}
            </legend>
            {options
              .filter((o) => o.category === category)
              .map((o) => (
                <label
                  key={o.id}
                  className={cn(
                    "flex cursor-pointer flex-col gap-1 rounded-lg border p-3",
                    picked === o.id
                      ? "border-primary bg-primary/5"
                      : "border-border",
                  )}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name={`${ids}-template`}
                      checked={picked === o.id}
                      onChange={() => {
                        setPicked(o.id);
                      }}
                    />
                    {text(o.name)}
                  </span>
                  {text(o.description) ? (
                    <span className="text-sm text-muted-foreground">
                      {text(o.description)}
                    </span>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {t("meta", { hours: o.maxHours, version: o.versionNo })}
                    {o.riskAssessment === "required"
                      ? ` · ${t("raRequired")}`
                      : ""}
                  </span>
                </label>
              ))}
          </fieldset>
        ))
      )}
    </FormDialog>
  );
}
