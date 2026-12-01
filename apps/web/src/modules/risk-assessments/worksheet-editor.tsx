"use client";

import {
  CONTROL_LEVELS,
  CONTROL_STATUSES,
  type ControlDueKind,
  type ControlLevel,
  type ControlStatus,
  type HazardTypeDto,
  localized,
  onlyLowerOrderControls,
  PERSONS_AT_RISK,
  type PersonAtRisk,
  rateRisk,
  RISK_ASSESSMENT_LIMITS,
  type RiskAssessmentDto,
  type RiskMatrix,
  type WorksheetStepDto,
  type WorksheetStepInput,
} from "@hse/shared";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Lightbulb,
  Plus,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PersonSelect } from "@/modules/actions/person-select";
import { ApiClientError } from "@/services/api-client";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { RiskGrid } from "@/modules/safety-events/safety-event-ui";
import { FormDialog } from "@/modules/workforce/workforce-ui";

import { BandChip } from "./risk-assessment-ui";
import { riskAssessmentsService } from "./risk-assessments.service";

export interface Rating {
  likelihood: number;
  consequence: number;
}

export interface LControl {
  id: string;
  level: ControlLevel;
  description: string;
  status: ControlStatus;
  responsibleUserId: string | null;
  responsibleName: string | null;
  responsibleDisplay: string | null;
  dueKind: ControlDueKind | null;
  dueOn: string | null;
}

export interface LHazard {
  id: string;
  hazardTypeId: string;
  description: string;
  personsAtRisk: PersonAtRisk[];
  initial: Rating | null;
  residual: Rating | null;
  controls: LControl[];
}

export interface LStep {
  id: string;
  title: string;
  description: string;
  hazards: LHazard[];
}

export function fromDto(steps: readonly WorksheetStepDto[]): LStep[] {
  return steps.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description ?? "",
    hazards: s.hazards.map((h) => ({
      id: h.id,
      hazardTypeId: h.hazardTypeId,
      description: h.description,
      personsAtRisk: [...h.personsAtRisk],
      initial: h.initial
        ? {
            likelihood: h.initial.likelihood,
            consequence: h.initial.consequence,
          }
        : null,
      residual: h.residual
        ? {
            likelihood: h.residual.likelihood,
            consequence: h.residual.consequence,
          }
        : null,
      controls: h.controls.map((c) => ({
        id: c.id,
        level: c.level,
        description: c.description,
        status: c.status,
        responsibleUserId: c.responsibleUserId,
        responsibleName: c.responsibleName,
        responsibleDisplay: c.responsibleDisplay,
        dueKind: c.dueKind,
        dueOn: c.dueOn,
      })),
    })),
  }));
}

function toRequest(steps: readonly LStep[]): WorksheetStepInput[] {
  return steps.map((s) => ({
    id: s.id,
    title: s.title.trim(),
    description: s.description.trim() || null,
    hazards: s.hazards.map((h) => ({
      id: h.id,
      hazardTypeId: h.hazardTypeId,
      description: h.description.trim(),
      personsAtRisk: h.personsAtRisk,
      initial: h.initial,
      residual: h.residual,
      controls: h.controls.map((c) => ({
        id: c.id,
        level: c.level,
        description: c.description.trim(),
        status: c.status,
        responsibleUserId:
          c.status === "additional" ? c.responsibleUserId : null,
        responsibleName:
          c.status === "additional" && !c.responsibleUserId
            ? c.responsibleName
            : null,
        dueKind: c.status === "additional" ? c.dueKind : null,
        dueOn:
          c.status === "additional" && c.dueKind === "date" ? c.dueOn : null,
      })),
    })),
  }));
}

const L = RISK_ASSESSMENT_LIMITS;

/** Fields that would fail the request's validation: autosave waits until they're filled. */
function invalidIds(steps: readonly LStep[]): Set<string> {
  const bad = new Set<string>();
  for (const s of steps) {
    if (s.title.trim().length < L.stepTitleMin) bad.add(`${s.id}:title`);
    for (const h of s.hazards) {
      if (!h.hazardTypeId) bad.add(`${h.id}:type`);
      if (h.description.trim().length < L.hazardDescriptionMin)
        bad.add(`${h.id}:description`);
      if (h.personsAtRisk.length === 0) bad.add(`${h.id}:persons`);
      for (const c of h.controls) {
        if (c.description.trim().length < L.controlDescriptionMin)
          bad.add(`${c.id}:description`);
        if (c.status === "additional" && c.dueKind === "date" && !c.dueOn)
          bad.add(`${c.id}:dueOn`);
      }
    }
  }
  return bad;
}

const newId = () => crypto.randomUUID();

function newControl(): LControl {
  return {
    id: newId(),
    level: "engineering",
    description: "",
    status: "existing",
    responsibleUserId: null,
    responsibleName: null,
    responsibleDisplay: null,
    dueKind: null,
    dueOn: null,
  };
}

function newHazard(): LHazard {
  return {
    id: newId(),
    hazardTypeId: "",
    description: "",
    personsAtRisk: ["workers"],
    initial: null,
    residual: null,
    controls: [],
  };
}

function cloneHazard(h: LHazard): LHazard {
  return {
    ...h,
    id: newId(),
    controls: h.controls.map((c) => ({ ...c, id: newId() })),
  };
}

type SaveState =
  "saved" | "saving" | "pending" | "invalid" | "failed" | "conflict";

/**
 * US-060 – US-062: the worksheet of a Draft revision. Edits are kept on the page and saved whole
 * (T-99) two seconds after the last change, when every field is valid.
 */
export function WorksheetEditor({
  projectId,
  assessment,
  matrix,
  hazardTypes,
  onSaved,
}: {
  projectId: string;
  assessment: RiskAssessmentDto;
  matrix: RiskMatrix;
  hazardTypes: HazardTypeDto[];
  onSaved: (dto: RiskAssessmentDto) => void;
}) {
  const t = useTranslations("riskAssessments.worksheet");
  const errorMessage = useErrorMessage();
  const [steps, setSteps] = useState<LStep[]>(() => fromDto(assessment.steps));
  const [state, setState] = useState<SaveState>("saved");
  const [failure, setFailure] = useState<string | null>(null);
  const [seq, setSeq] = useState(0);
  const version = useRef(assessment.version);
  const latest = useRef(steps);
  const saving = useRef(false);
  const savedSeq = useRef(0);
  const bad = invalidIds(steps);

  useEffect(() => {
    latest.current = steps;
  }, [steps]);

  const change = useCallback((update: (current: LStep[]) => LStep[]) => {
    setSteps((current) => update(current));
    setSeq((n) => n + 1);
  }, []);

  const save = useCallback(() => {
    if (saving.current) return;
    const sent = seq;
    if (sent === savedSeq.current) return;
    if (invalidIds(latest.current).size > 0) {
      setState("invalid");
      return;
    }
    saving.current = true;
    setState("saving");
    riskAssessmentsService
      .saveWorksheet(
        projectId,
        assessment.id,
        version.current,
        toRequest(latest.current),
      )
      .then(
        (dto) => {
          version.current = dto.version;
          savedSeq.current = sent;
          setFailure(null);
          setState((current) => (current === "saving" ? "saved" : current));
          onSaved(dto);
        },
        (error: unknown) => {
          if (error instanceof ApiClientError && error.code === "CONFLICT")
            setState("conflict");
          else {
            setState("failed");
            setFailure(errorMessage(error));
          }
        },
      )
      .finally(() => {
        saving.current = false;
      });
  }, [seq, projectId, assessment.id, onSaved, errorMessage]);

  useEffect(() => {
    if (seq === savedSeq.current) return;
    setState("pending");
    const timer = window.setTimeout(save, 2000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [seq, save]);

  // Save when leaving the page.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") save();
    };
    document.addEventListener("visibilitychange", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
    };
  }, [save]);

  const updateStep = (stepId: string, patch: Partial<LStep>) => {
    change((all) => all.map((s) => (s.id === stepId ? { ...s, ...patch } : s)));
  };
  const updateHazard = (hazardId: string, patch: Partial<LHazard>) => {
    change((all) =>
      all.map((s) => ({
        ...s,
        hazards: s.hazards.map((h) =>
          h.id === hazardId ? { ...h, ...patch } : h,
        ),
      })),
    );
  };
  const updateControl = (controlId: string, patch: Partial<LControl>) => {
    change((all) =>
      all.map((s) => ({
        ...s,
        hazards: s.hazards.map((h) => ({
          ...h,
          controls: h.controls.map((c) =>
            c.id === controlId ? { ...c, ...patch } : c,
          ),
        })),
      })),
    );
  };
  const moveIn = <T,>(list: T[], index: number, delta: number): T[] => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const copy = [...list];
    const [item] = copy.splice(index, 1);
    if (item !== undefined) copy.splice(target, 0, item);
    return copy;
  };

  const kindLabel = assessment.kind === "general" ? "activity" : "step";
  const hazardCount = steps.reduce((n, s) => n + s.hazards.length, 0);

  return (
    <section aria-labelledby="worksheet-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="worksheet-title" className="text-lg font-semibold">
          {t(kindLabel === "activity" ? "titleActivities" : "titleSteps")}
        </h2>
        <p role="status" className="text-sm text-muted-foreground">
          {t(`state.${state}`)}
          {state === "failed" || state === "conflict" ? (
            <Button
              variant="ghost"
              className="ms-2"
              onClick={() => {
                if (state === "conflict") window.location.reload();
                else save();
              }}
            >
              {state === "conflict" ? t("reload") : t("retry")}
            </Button>
          ) : null}
        </p>
      </div>
      {failure ? <p className="text-sm text-danger">{failure}</p> : null}
      {steps.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : null}
      <ol className="flex flex-col gap-4">
        {steps.map((step, si) => (
          <li
            key={step.id}
            className="flex flex-col gap-3 rounded-xl border border-border p-4"
          >
            <div className="flex flex-wrap items-start gap-2">
              <span className="pt-2 font-semibold">
                {t(kindLabel === "activity" ? "activityNo" : "stepNo", {
                  no: si + 1,
                })}
              </span>
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                <Input
                  aria-label={t("stepTitle")}
                  placeholder={t("stepTitle")}
                  value={step.title}
                  maxLength={L.stepTitleMax}
                  aria-invalid={bad.has(`${step.id}:title`) || undefined}
                  onChange={(e) => {
                    updateStep(step.id, { title: e.target.value });
                  }}
                />
                <Textarea
                  aria-label={t("stepDescription")}
                  placeholder={t("stepDescription")}
                  rows={2}
                  value={step.description}
                  maxLength={L.stepDescriptionMax}
                  onChange={(e) => {
                    updateStep(step.id, { description: e.target.value });
                  }}
                />
              </div>
              <div className="flex gap-1">
                <IconButton
                  label={t("moveUp")}
                  icon={ArrowUp}
                  disabled={si === 0}
                  onClick={() => {
                    change((all) => moveIn(all, si, -1));
                  }}
                />
                <IconButton
                  label={t("moveDown")}
                  icon={ArrowDown}
                  disabled={si === steps.length - 1}
                  onClick={() => {
                    change((all) => moveIn(all, si, 1));
                  }}
                />
                <IconButton
                  label={t("duplicateStep")}
                  icon={Copy}
                  disabled={
                    steps.length >= L.stepsMax ||
                    hazardCount + step.hazards.length > L.hazardsMax
                  }
                  onClick={() => {
                    change((all) => {
                      const copy = [...all];
                      copy.splice(si + 1, 0, {
                        ...step,
                        id: newId(),
                        hazards: step.hazards.map(cloneHazard),
                      });
                      return copy;
                    });
                  }}
                />
                <IconButton
                  label={t("removeStep")}
                  icon={Trash2}
                  onClick={() => {
                    change((all) => all.filter((s) => s.id !== step.id));
                  }}
                />
              </div>
            </div>
            <ul className="flex flex-col gap-3">
              {step.hazards.map((hazard, hi) => (
                <HazardEditor
                  key={hazard.id}
                  hazard={hazard}
                  number={`${String(si + 1)}.${String(hi + 1)}`}
                  matrix={matrix}
                  hazardTypes={hazardTypes}
                  projectId={projectId}
                  bad={bad}
                  first={hi === 0}
                  last={hi === step.hazards.length - 1}
                  onChange={(patch) => {
                    updateHazard(hazard.id, patch);
                  }}
                  onControl={updateControl}
                  onMove={(delta) => {
                    change((all) =>
                      all.map((s) =>
                        s.id === step.id
                          ? { ...s, hazards: moveIn(s.hazards, hi, delta) }
                          : s,
                      ),
                    );
                  }}
                  onDuplicate={
                    step.hazards.length < L.hazardsPerStepMax &&
                    hazardCount < L.hazardsMax
                      ? () => {
                          change((all) =>
                            all.map((s) => {
                              if (s.id !== step.id) return s;
                              const copy = [...s.hazards];
                              copy.splice(hi + 1, 0, cloneHazard(hazard));
                              return { ...s, hazards: copy };
                            }),
                          );
                        }
                      : null
                  }
                  onRemove={() => {
                    change((all) =>
                      all.map((s) =>
                        s.id === step.id
                          ? {
                              ...s,
                              hazards: s.hazards.filter(
                                (h) => h.id !== hazard.id,
                              ),
                            }
                          : s,
                      ),
                    );
                  }}
                />
              ))}
            </ul>
            <div>
              <Button
                variant="secondary"
                disabled={
                  step.hazards.length >= L.hazardsPerStepMax ||
                  hazardCount >= L.hazardsMax
                }
                onClick={() => {
                  updateStep(step.id, {
                    hazards: [...step.hazards, newHazard()],
                  });
                }}
              >
                <Plus aria-hidden className="size-4" />
                {t("addHazard")}
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div>
        <Button
          variant="secondary"
          disabled={steps.length >= L.stepsMax}
          onClick={() => {
            change((all) => [
              ...all,
              {
                id: newId(),
                title: "",
                description: "",
                hazards: [newHazard()],
              },
            ]);
          }}
        >
          <Plus aria-hidden className="size-4" />
          {t(kindLabel === "activity" ? "addActivity" : "addStep")}
        </Button>
      </div>
    </section>
  );
}

function IconButton({
  label,
  icon: Icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: typeof Plus;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-10 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}

/** A rating as "4 × 5 = 20 Critical" (or "Not rated"), from the pinned matrix. */
export function RatingText({
  matrix,
  rating,
}: {
  matrix: RiskMatrix;
  rating: Rating | null;
}) {
  const t = useTranslations("riskAssessments.worksheet");
  if (!rating)
    return (
      <span className="text-sm text-muted-foreground">{t("notRated")}</span>
    );
  const rated = rateRisk(matrix, rating.likelihood, rating.consequence);
  if (!rated)
    return <span className="text-sm text-danger">{t("outsideMatrix")}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <bdi dir="ltr" className="text-sm tabular-nums">
        {t("product", { l: rating.likelihood, c: rating.consequence })}
      </bdi>
      <BandChip
        band={rated.band.key}
        score={rated.score}
        label={rated.band.label}
      />
    </span>
  );
}

function RatingPicker({
  label,
  matrix,
  value,
  onPick,
}: {
  label: string;
  matrix: RiskMatrix;
  value: Rating | null;
  onPick: (rating: Rating | null) => void;
}) {
  const t = useTranslations("riskAssessments.worksheet");
  const tc = useTranslations("common");
  const locale = useLocale();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Rating | null>(value);
  const rated = draft
    ? rateRisk(matrix, draft.likelihood, draft.consequence)
    : null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-medium">{label}</span>
      <RatingText matrix={matrix} rating={value} />
      <Button
        variant="secondary"
        onClick={() => {
          setDraft(value);
          setOpen(true);
        }}
      >
        {value ? t("changeRating") : t("rate")}
      </Button>
      <FormDialog
        open={open}
        title={label}
        submitLabel={tc("save")}
        cancelLabel={tc("cancel")}
        onSubmit={() => {
          onPick(draft);
          setOpen(false);
        }}
        onClose={() => {
          setOpen(false);
        }}
      >
        <RiskGrid
          matrix={matrix}
          value={draft}
          onPick={(likelihood, consequence) => {
            setDraft({ likelihood, consequence });
          }}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label
            className="flex flex-col gap-1 text-sm font-medium"
            htmlFor={`${ids}-l`}
          >
            {t("likelihood")}
            <Select
              id={`${ids}-l`}
              value={draft ? String(draft.likelihood) : ""}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDraft(
                  v
                    ? { likelihood: v, consequence: draft?.consequence ?? 1 }
                    : null,
                );
              }}
            >
              <option value="">{t("choose")}</option>
              {matrix.likelihood.map((l) => (
                <option key={l.value} value={l.value}>
                  {t("level", {
                    value: l.value,
                    label: localized(l.label, locale),
                  })}
                </option>
              ))}
            </Select>
          </label>
          <label
            className="flex flex-col gap-1 text-sm font-medium"
            htmlFor={`${ids}-c`}
          >
            {t("consequence")}
            <Select
              id={`${ids}-c`}
              value={draft ? String(draft.consequence) : ""}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDraft(
                  v
                    ? { likelihood: draft?.likelihood ?? 1, consequence: v }
                    : null,
                );
              }}
            >
              <option value="">{t("choose")}</option>
              {matrix.consequence.map((c) => (
                <option key={c.value} value={c.value}>
                  {t("level", {
                    value: c.value,
                    label: localized(c.label, locale),
                  })}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {rated ? (
          <p className="text-sm">
            <RatingText matrix={matrix} rating={draft} />{" "}
            <span className="text-muted-foreground">
              {localized(rated.band.response, locale)}
            </span>
          </p>
        ) : null}
        {value ? (
          <Button
            variant="ghost"
            onClick={() => {
              onPick(null);
              setOpen(false);
            }}
          >
            {t("clearRating")}
          </Button>
        ) : null}
      </FormDialog>
    </div>
  );
}

function HazardEditor({
  hazard,
  number,
  matrix,
  hazardTypes,
  projectId,
  bad,
  first,
  last,
  onChange,
  onControl,
  onMove,
  onDuplicate,
  onRemove,
}: {
  hazard: LHazard;
  number: string;
  matrix: RiskMatrix;
  hazardTypes: HazardTypeDto[];
  projectId: string;
  bad: Set<string>;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<LHazard>) => void;
  onControl: (controlId: string, patch: Partial<LControl>) => void;
  onMove: (delta: number) => void;
  onDuplicate: (() => void) | null;
  onRemove: () => void;
}) {
  const t = useTranslations("riskAssessments.worksheet");
  const tr = useTranslations("riskAssessments");
  const locale = useLocale();
  const ids = useId();
  const initial = hazard.initial
    ? rateRisk(matrix, hazard.initial.likelihood, hazard.initial.consequence)
    : null;
  const residual = hazard.residual
    ? rateRisk(matrix, hazard.residual.likelihood, hazard.residual.consequence)
    : null;
  const usable = hazardTypes.filter(
    (type) => type.active || type.id === hazard.hazardTypeId,
  );
  const lowerOnly = onlyLowerOrderControls(initial?.band.key, hazard.controls);
  const above = initial && residual && residual.score > initial.score;
  const unchanged =
    initial &&
    residual &&
    residual.score === initial.score &&
    hazard.controls.length > 0 &&
    hazard.controls.every((c) => c.status === "existing");
  return (
    <li
      id={`hazard-${hazard.id}`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3"
    >
      <div className="flex flex-wrap items-start gap-2">
        <span className="pt-2 text-sm font-semibold">
          {t("hazardNo", { no: number })}
        </span>
        <div className="grid min-w-48 flex-1 gap-2 sm:grid-cols-2">
          <Select
            aria-label={t("hazardType")}
            value={hazard.hazardTypeId}
            aria-invalid={bad.has(`${hazard.id}:type`) || undefined}
            onChange={(e) => {
              onChange({ hazardTypeId: e.target.value });
            }}
          >
            <option value="">{t("chooseHazardType")}</option>
            {usable.map((type) => (
              <option key={type.id} value={type.id}>
                {localized({ en: type.nameEn, ar: type.nameAr }, locale)}
              </option>
            ))}
          </Select>
          <Textarea
            aria-label={t("hazardDescription")}
            placeholder={t("hazardDescription")}
            rows={2}
            value={hazard.description}
            maxLength={L.hazardDescriptionMax}
            aria-invalid={bad.has(`${hazard.id}:description`) || undefined}
            onChange={(e) => {
              onChange({ description: e.target.value });
            }}
          />
        </div>
        <div className="flex gap-1">
          <IconButton
            label={t("moveUp")}
            icon={ArrowUp}
            disabled={first}
            onClick={() => {
              onMove(-1);
            }}
          />
          <IconButton
            label={t("moveDown")}
            icon={ArrowDown}
            disabled={last}
            onClick={() => {
              onMove(1);
            }}
          />
          <IconButton
            label={t("duplicateHazard")}
            icon={Copy}
            disabled={!onDuplicate}
            onClick={() => {
              onDuplicate?.();
            }}
          />
          <IconButton
            label={t("removeHazard")}
            icon={Trash2}
            onClick={onRemove}
          />
        </div>
      </div>
      <fieldset aria-invalid={bad.has(`${hazard.id}:persons`) || undefined}>
        <legend className="text-sm font-medium">{t("personsAtRisk")}</legend>
        <div className="mt-1 flex flex-wrap gap-3">
          {PERSONS_AT_RISK.map((p) => (
            <label
              key={p}
              className="inline-flex min-h-10 items-center gap-2 text-sm"
              htmlFor={`${ids}-${p}`}
            >
              <input
                id={`${ids}-${p}`}
                type="checkbox"
                className="size-4"
                checked={hazard.personsAtRisk.includes(p)}
                onChange={(e) => {
                  onChange({
                    personsAtRisk: e.target.checked
                      ? [...hazard.personsAtRisk, p]
                      : hazard.personsAtRisk.filter((x) => x !== p),
                  });
                }}
              />
              {tr(`persons.${p}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <RatingPicker
        label={t("initialRisk")}
        matrix={matrix}
        value={hazard.initial}
        onPick={(rating) => {
          onChange({ initial: rating });
        }}
      />
      {initial &&
      (initial.band.key === "high" || initial.band.key === "critical") ? (
        <p className="text-sm text-muted-foreground">
          {localized(initial.band.response, locale)}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">{t("controls")}</h4>
        {hazard.controls.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noControls")}</p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {hazard.controls.map((control, ci) => (
            <ControlEditor
              key={control.id}
              control={control}
              number={ci + 1}
              projectId={projectId}
              bad={bad}
              onChange={(patch) => {
                onControl(control.id, patch);
              }}
              onMove={(delta) => {
                const list = [...hazard.controls];
                const target = ci + delta;
                if (target < 0 || target >= list.length) return;
                const [item] = list.splice(ci, 1);
                if (item) list.splice(target, 0, item);
                onChange({ controls: list });
              }}
              onRemove={() => {
                onChange({
                  controls: hazard.controls.filter((c) => c.id !== control.id),
                });
              }}
            />
          ))}
        </ul>
        <div>
          <Button
            variant="secondary"
            disabled={hazard.controls.length >= L.controlsPerHazardMax}
            onClick={() => {
              onChange({ controls: [...hazard.controls, newControl()] });
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t("addControl")}
          </Button>
        </div>
      </div>
      <RatingPicker
        label={t("residualRisk")}
        matrix={matrix}
        value={hazard.residual}
        onPick={(rating) => {
          onChange({ residual: rating });
        }}
      />
      {lowerOnly ? <Hint text={t("hints.lowerOrder")} /> : null}
      {residual?.band.key === "critical" ? (
        <Hint text={t("hints.residualCritical")} danger />
      ) : null}
      {above ? <Hint text={t("hints.residualAbove")} danger /> : null}
      {unchanged ? <Hint text={t("hints.unchanged")} /> : null}
    </li>
  );
}

function Hint({ text, danger }: { text: string; danger?: boolean }) {
  return (
    <p
      className={
        danger
          ? "flex items-start gap-2 text-sm text-danger"
          : "flex items-start gap-2 text-sm"
      }
    >
      <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0" />
      {text}
    </p>
  );
}

function ControlEditor({
  control,
  number,
  projectId,
  bad,
  onChange,
  onMove,
  onRemove,
}: {
  control: LControl;
  number: number;
  projectId: string;
  bad: Set<string>;
  onChange: (patch: Partial<LControl>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("riskAssessments.worksheet");
  const tr = useTranslations("riskAssessments");
  const ids = useId();
  const [byName, setByName] = useState(
    control.responsibleUserId === null && control.responsibleName !== null,
  );
  const additional = control.status === "additional";
  return (
    <li
      id={`control-${control.id}`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
    >
      <div className="flex flex-wrap items-start gap-2">
        <span className="pt-2 text-sm">{t("controlNo", { no: number })}</span>
        <div className="grid min-w-48 flex-1 gap-2 sm:grid-cols-3">
          <Select
            aria-label={t("controlLevel")}
            value={control.level}
            onChange={(e) => {
              onChange({ level: e.target.value as ControlLevel });
            }}
          >
            {CONTROL_LEVELS.map((level) => (
              <option key={level} value={level}>
                {tr(`levels.${level}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("controlStatus")}
            value={control.status}
            onChange={(e) => {
              const status = e.target.value as ControlStatus;
              onChange({
                status,
                dueKind:
                  status === "additional"
                    ? (control.dueKind ?? "before_work")
                    : null,
              });
            }}
          >
            {CONTROL_STATUSES.map((status) => (
              <option key={status} value={status}>
                {tr(`controlStatus.${status}`)}
              </option>
            ))}
          </Select>
          <div className="flex gap-1 sm:justify-end">
            <IconButton
              label={t("moveUp")}
              icon={ArrowUp}
              onClick={() => {
                onMove(-1);
              }}
            />
            <IconButton
              label={t("moveDown")}
              icon={ArrowDown}
              onClick={() => {
                onMove(1);
              }}
            />
            <IconButton
              label={t("removeControl")}
              icon={Trash2}
              onClick={onRemove}
            />
          </div>
          <Textarea
            className="sm:col-span-3"
            aria-label={t("controlDescription")}
            placeholder={t("controlDescription")}
            rows={2}
            value={control.description}
            maxLength={L.controlDescriptionMax}
            aria-invalid={bad.has(`${control.id}:description`) || undefined}
            onChange={(e) => {
              onChange({ description: e.target.value });
            }}
          />
          <p className="text-xs text-muted-foreground sm:col-span-3">
            {tr(`levelHint.${control.level}`)}
          </p>
        </div>
      </div>
      {additional ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("responsible")}</span>
            <label
              className="inline-flex items-center gap-2 text-sm"
              htmlFor={`${ids}-by-name`}
            >
              <input
                id={`${ids}-by-name`}
                type="checkbox"
                className="size-4"
                checked={byName}
                onChange={(e) => {
                  setByName(e.target.checked);
                  onChange({
                    responsibleUserId: null,
                    responsibleName: null,
                    responsibleDisplay: null,
                  });
                }}
              />
              {t("responsibleByName")}
            </label>
            {byName ? (
              <Input
                aria-label={t("responsibleName")}
                placeholder={t("responsibleName")}
                value={control.responsibleName ?? ""}
                maxLength={L.nameMax}
                onChange={(e) => {
                  onChange({ responsibleName: e.target.value || null });
                }}
              />
            ) : (
              <PersonSelect
                id={`${ids}-person`}
                projectId={projectId}
                value={control.responsibleUserId ?? ""}
                currentName={control.responsibleDisplay ?? undefined}
                onChange={(userId, name) => {
                  onChange({
                    responsibleUserId: userId || null,
                    responsibleDisplay: name,
                  });
                }}
              />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium" htmlFor={`${ids}-due`}>
              {t("byWhen")}
            </label>
            <Select
              id={`${ids}-due`}
              value={control.dueKind ?? "before_work"}
              onChange={(e) => {
                onChange({ dueKind: e.target.value as ControlDueKind });
              }}
            >
              <option value="before_work">{t("beforeWork")}</option>
              <option value="date">{t("onDate")}</option>
            </Select>
            {control.dueKind === "date" ? (
              <Input
                type="date"
                aria-label={t("dueOn")}
                value={control.dueOn ?? ""}
                aria-invalid={bad.has(`${control.id}:dueOn`) || undefined}
                onChange={(e) => {
                  onChange({ dueOn: e.target.value || null });
                }}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}
