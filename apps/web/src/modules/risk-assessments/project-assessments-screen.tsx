"use client";

import {
  type CopySourceDto,
  RISK_ASSESSMENT_FILTERS,
  RISK_ASSESSMENT_KINDS,
  RISK_ASSESSMENT_LIMITS,
  RISK_BAND_KEYS,
  type RiskAssessmentFilter,
  type RiskAssessmentKind,
  type RiskAssessmentPageDto,
} from "@hse/shared";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { useCurrentProject } from "@/modules/projects/project-context";
import { FormDialog } from "@/modules/workforce/workforce-ui";
import { cn } from "@/utils/cn";

import { AssessmentCard, BandChip } from "./risk-assessment-ui";
import {
  assessmentHref,
  riskAssessmentsService,
} from "./risk-assessments.service";

/** PLT-35 (O-204): the project's Risk assessments tab — counts, filters, cards. */
export function ProjectRiskAssessmentsScreen() {
  const t = useTranslations("riskAssessments.register");
  const tr = useTranslations("riskAssessments");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const [filter, setFilter] = useState<RiskAssessmentFilter | null>(null);
  const [kind, setKind] = useState("");
  const [band, setBand] = useState("");
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const [page, setPage] = useState<RiskAssessmentPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      riskAssessmentsService
        .list(project.id, {
          filter,
          kind,
          band,
          search: search.trim(),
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
  }, [project.id, filter, kind, band, search, all, errorMessage]);

  const counts = page?.counts;
  const countOf = (name: RiskAssessmentFilter): number | null => {
    if (!counts) return null;
    switch (name) {
      case "draft":
        return counts.draft;
      case "awaiting_approval":
        return counts.awaitingApproval;
      case "approved":
        return counts.approved;
      case "review_overdue":
        return counts.reviewOverdue;
      case "high_residual":
        return counts.highResidual;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t("title")}</h2>
        {page?.canPrepare && !readOnly ? (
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
      <div className="flex flex-wrap gap-2">
        {RISK_ASSESSMENT_FILTERS.map((name) => (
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
            {countOf(name) !== null ? (
              <span className="tabular-nums">{countOf(name)}</span>
            ) : null}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          aria-label={t("search")}
          placeholder={t("search")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
        <Select
          aria-label={t("kind")}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
          }}
        >
          <option value="">{t("anyKind")}</option>
          {RISK_ASSESSMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {tr(`kind.${k}`)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t("band")}
          value={band}
          onChange={(e) => {
            setBand(e.target.value);
          }}
        >
          <option value="">{t("anyBand")}</option>
          {RISK_BAND_KEYS.map((b) => (
            <option key={b} value={b}>
              {tr(`band.${b}`)}
            </option>
          ))}
        </Select>
      </div>
      <Checkbox
        id="show-all-revisions"
        label={t("showAll")}
        checked={all}
        onChange={(e) => {
          setAll(e.target.checked);
        }}
      />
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
            <AssessmentCard key={item.id} item={item} />
          ))}
        </ul>
      )}
      <NewAssessmentDialog
        open={creating}
        projectId={project.id}
        onClose={() => {
          setCreating(false);
        }}
      />
    </div>
  );
}

/** US-059: a new assessment, or a copy of an approved one (O-194). */
function NewAssessmentDialog({
  open,
  projectId,
  onClose,
}: {
  open: boolean;
  projectId: string;
  onClose: () => void;
}) {
  const t = useTranslations("riskAssessments.new");
  const tr = useTranslations("riskAssessments");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const ids = useId();
  const [mode, setMode] = useState<"new" | "copy">("new");
  const [kind, setKind] = useState<RiskAssessmentKind>("jsa");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [search, setSearch] = useState("");
  const [sources, setSources] = useState<CopySourceDto[] | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || mode !== "copy") return;
    const timer = window.setTimeout(() => {
      riskAssessmentsService
        .copySources(projectId, search.trim())
        .then(setSources, (failure: unknown) => {
          setError(errorMessage(failure));
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, mode, projectId, search, errorMessage]);

  const submit = () => {
    setError(null);
    if (mode === "new") {
      if (title.trim().length < RISK_ASSESSMENT_LIMITS.titleMin) {
        setError(t("titleRequired"));
        return;
      }
      if (scope.trim().length < RISK_ASSESSMENT_LIMITS.scopeMin) {
        setError(t("scopeRequired"));
        return;
      }
    } else if (!source) {
      setError(t("pickSource"));
      return;
    }
    setSaving(true);
    const body =
      mode === "new"
        ? {
            kind,
            title: title.trim(),
            scope: scope.trim(),
            workStartOn: start || null,
            workEndOn: end || null,
          }
        : {
            copyFrom: source ?? "",
            ...(title.trim() ? { title: title.trim() } : {}),
          };
    riskAssessmentsService
      .create(projectId, body)
      .then(
        (created) => {
          router.push(assessmentHref(projectId, created.id));
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      )
      .finally(() => {
        setSaving(false);
      });
  };

  return (
    <FormDialog
      open={open}
      title={t("title")}
      error={error}
      saving={saving}
      submitLabel={mode === "new" ? t("create") : t("copy")}
      cancelLabel={tc("cancel")}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="flex gap-2" role="group" aria-label={t("mode")}>
        {(["new", "copy"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
            }}
            className={cn(
              "min-h-10 flex-1 rounded-lg border px-3 text-sm font-medium",
              mode === m
                ? "border-primary bg-primary text-white"
                : "border-border hover:bg-muted",
            )}
          >
            {t(`modes.${m}`)}
          </button>
        ))}
      </div>
      {mode === "new" ? (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">{t("kind")}</legend>
            {RISK_ASSESSMENT_KINDS.map((k) => (
              <label
                key={k}
                className={cn(
                  "flex cursor-pointer flex-col rounded-lg border p-3",
                  kind === k ? "border-primary bg-primary/5" : "border-border",
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name={`${ids}-kind`}
                    checked={kind === k}
                    onChange={() => {
                      setKind(k);
                    }}
                  />
                  {tr(`kind.${k}`)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {tr(`kindHint.${k}`)}
                </span>
              </label>
            ))}
          </fieldset>
          <FormField id={`${ids}-title`} label={t("titleLabel")} required>
            <Input
              id={`${ids}-title`}
              value={title}
              maxLength={RISK_ASSESSMENT_LIMITS.titleMax}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
            />
          </FormField>
          <FormField id={`${ids}-scope`} label={t("scope")} required>
            <Textarea
              id={`${ids}-scope`}
              value={scope}
              rows={4}
              maxLength={RISK_ASSESSMENT_LIMITS.scopeMax}
              onChange={(e) => {
                setScope(e.target.value);
              }}
            />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id={`${ids}-start`} label={t("workStart")}>
              <Input
                id={`${ids}-start`}
                type="date"
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                }}
              />
            </FormField>
            <FormField id={`${ids}-end`} label={t("workEnd")}>
              <Input
                id={`${ids}-end`}
                type="date"
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value);
                }}
              />
            </FormField>
          </div>
        </>
      ) : (
        <>
          <Input
            aria-label={t("searchSources")}
            placeholder={t("searchSources")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
          {sources === null ? (
            <Spinner />
          ) : sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noSources")}</p>
          ) : (
            <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
              {sources.map((s) => (
                <li key={s.id}>
                  <label
                    className={cn(
                      "flex cursor-pointer flex-col gap-1 rounded-lg border p-3",
                      source === s.id
                        ? "border-primary bg-primary/5"
                        : "border-border",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`${ids}-source`}
                        checked={source === s.id}
                        onChange={() => {
                          setSource(s.id);
                        }}
                      />
                      <bdi dir="ltr" className="text-sm text-muted-foreground">
                        {s.reference}
                      </bdi>
                      {s.highestResidual ? (
                        <BandChip band={s.highestResidual} />
                      ) : null}
                    </span>
                    <span className="font-medium">{s.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("sourceMeta", {
                        kind: tr(`kind.${s.kind}`),
                        project: s.projectName,
                      })}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <FormField id={`${ids}-copy-title`} label={t("copyTitle")}>
            <Input
              id={`${ids}-copy-title`}
              value={title}
              maxLength={RISK_ASSESSMENT_LIMITS.titleMax}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
            />
          </FormField>
          <p className="text-sm text-muted-foreground">{t("copyNote")}</p>
        </>
      )}
    </FormDialog>
  );
}
