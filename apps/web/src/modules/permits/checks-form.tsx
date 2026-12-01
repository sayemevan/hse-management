"use client";

import {
  checkAnswerIssue,
  type PermitCheckAnswer,
  type PermitCheckDto,
  type PermitCheckItemDef,
  type PermitCheckSectionDef,
  PERMIT_CONFIRM_ANSWERS,
  type PermitConfirmAnswer,
} from "@hse/shared";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/utils/cn";

import { usePermitText } from "./permit-ui";

export type AnswerMap = Record<string, PermitCheckAnswer>;

export function answerList(map: AnswerMap): PermitCheckAnswer[] {
  return Object.values(map).filter(
    (a) =>
      (a.answer ?? null) !== null ||
      (a.reading ?? null) !== null ||
      (a.note ?? "").trim() !== "",
  );
}

export function answerMapOf(
  checks: readonly PermitCheckDto[],
  occasion: string,
): AnswerMap {
  const map: AnswerMap = {};
  for (const c of checks.filter((x) => x.occasion === occasion))
    map[c.key] = {
      key: c.key,
      answer: c.answer,
      reading: c.reading,
      note: c.note,
    };
  return map;
}

/** "≤ 10 %", "19.5 – 23.5 %". */
export function useLimitText() {
  const t = useTranslations("permits.checks");
  return (item: PermitCheckItemDef) => {
    const unit = item.unit ?? "";
    if (item.min != null && item.max != null && item.min !== item.max)
      return t("range", { min: item.min, max: item.max, unit });
    if (item.max != null) return t("atMost", { max: item.max, unit });
    if (item.min != null) return t("atLeast", { min: item.min, unit });
    return "";
  };
}

/** One stage's checks (O-209): Yes / No / N/A, readings with limits, notes. */
export function ChecksForm({
  sections,
  answers,
  onChange,
  readOnly = false,
  only,
}: {
  sections: readonly PermitCheckSectionDef[];
  answers: AnswerMap;
  onChange?: (next: AnswerMap) => void;
  readOnly?: boolean;
  /** Show only these items (re-checks on extension and resume). */
  only?: (item: PermitCheckItemDef) => boolean;
}) {
  const t = useTranslations("permits.checks");
  const text = usePermitText();
  const limitText = useLimitText();
  const ids = useId();
  const set = (key: string, patch: Partial<PermitCheckAnswer>) => {
    onChange?.({
      ...answers,
      [key]: { ...(answers[key] ?? { key }), ...patch, key },
    });
  };
  const visible = sections
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => (only ? only(i) : true)),
    }))
    .filter((s) => s.items.length > 0);
  if (visible.length === 0)
    return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {visible.map((section) => (
        <fieldset key={section.key} className="flex flex-col gap-2">
          <legend className="font-semibold">{text(section.title)}</legend>
          <ul className="flex flex-col gap-2">
            {section.items.map((item) => {
              const answer = answers[item.key];
              const issue = checkAnswerIssue(item, answer);
              const answered = issue !== "check_missing";
              const failed = answered && issue !== null;
              const fieldId = `${ids}-${item.key}`;
              return (
                <li
                  key={item.key}
                  className={cn(
                    "flex flex-col gap-2 rounded-lg border p-3",
                    failed ? "border-danger bg-danger/5" : "border-border",
                  )}
                >
                  <div className="flex items-start gap-2">
                    {answered && !failed ? (
                      <CheckCircle2
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0 text-success"
                      />
                    ) : failed ? (
                      <XCircle
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0 text-danger"
                      />
                    ) : null}
                    <label htmlFor={fieldId} className="font-medium">
                      {text(item.text)}
                      {item.recheck ? (
                        <span className="ms-2 text-xs text-muted-foreground">
                          {t("recheck")}
                        </span>
                      ) : null}
                    </label>
                  </div>
                  {item.kind === "confirm" ? (
                    <div
                      className="flex flex-wrap gap-2"
                      role="group"
                      aria-label={text(item.text)}
                      id={fieldId}
                    >
                      {PERMIT_CONFIRM_ANSWERS.filter(
                        (a) => a !== "na" || item.naAllowed === true,
                      ).map((a) => (
                        <button
                          key={a}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={answer?.answer === a}
                          onClick={() => {
                            set(item.key, { answer: a as PermitConfirmAnswer });
                          }}
                          className={cn(
                            "min-h-11 min-w-20 rounded-lg border px-4 text-sm font-medium disabled:cursor-default",
                            answer?.answer === a
                              ? a === "no"
                                ? "border-danger bg-danger text-white"
                                : "border-primary bg-primary text-white"
                              : "border-border hover:bg-muted",
                          )}
                        >
                          {t(`answers.${a}`)}
                        </button>
                      ))}
                    </div>
                  ) : item.kind === "reading" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        id={fieldId}
                        type="number"
                        inputMode="decimal"
                        step={
                          item.decimals ? String(10 ** -item.decimals) : "1"
                        }
                        className="w-32"
                        dir="ltr"
                        disabled={readOnly}
                        value={answer?.reading ?? ""}
                        onChange={(e) => {
                          set(item.key, {
                            reading:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          });
                        }}
                      />
                      {item.unit ? <bdi dir="ltr">{item.unit}</bdi> : null}
                      {limitText(item) ? (
                        <span className="text-sm text-muted-foreground">
                          {t("limit", { limit: limitText(item) })}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <Textarea
                      id={fieldId}
                      rows={2}
                      disabled={readOnly}
                      value={answer?.note ?? ""}
                      maxLength={1000}
                      onChange={(e) => {
                        set(item.key, { note: e.target.value });
                      }}
                    />
                  )}
                  {failed ? (
                    <p className="flex items-center gap-1 text-sm font-medium text-danger">
                      <AlertTriangle aria-hidden className="size-4" />
                      {issue === "reading_out_of_range"
                        ? t("outOfRange", { limit: limitText(item) })
                        : t("failed")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}
