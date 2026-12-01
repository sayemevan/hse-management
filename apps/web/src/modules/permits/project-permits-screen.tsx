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
import { useEffect, useId, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { useCurrentProject } from "@/modules/projects/project-context";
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
  const [filter, setFilter] = useState<PermitFilter | null>(null);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [mine, setMine] = useState(false);
  const [all, setAll] = useState(false);
  const [page, setPage] = useState<PermitPageDto | null>(null);
  const [board, setBoard] = useState<PermitBoardDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      permitsService
        .list(project.id, {
          filter,
          category,
          search: search.trim(),
          mine,
          all,
          limit: 50,
        })
        .then(
          (result) => {
            setPage(result);
            setError(null);
          },
          (failure: unknown) => {
            setError(errorMessage(failure));
          },
        );
    }, 200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [project.id, filter, category, search, mine, all, errorMessage]);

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
          <div className="flex flex-wrap gap-2">
            {PERMIT_FILTERS.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={filter === name}
                onClick={() => {
                  setFilter(filter === name ? null : name);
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              aria-label={t("search")}
              placeholder={t("search")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
            />
            <Select
              aria-label={t("category")}
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
              }}
            >
              <option value="">{t("anyCategory")}</option>
              {PERMIT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tp(`category.${c}`)}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-4">
            <Checkbox
              id="permits-mine"
              label={t("mine")}
              checked={mine}
              onChange={(e) => {
                setMine(e.target.checked);
              }}
            />
            <Checkbox
              id="permits-all"
              label={t("showAll")}
              checked={all}
              onChange={(e) => {
                setAll(e.target.checked);
              }}
            />
          </div>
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
