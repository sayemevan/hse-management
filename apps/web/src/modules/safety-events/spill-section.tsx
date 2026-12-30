"use client";

import {
  isSignificantSpill,
  SPILL_CONTAINED,
  SPILL_LIMITS,
  SPILL_PLACES,
  SPILL_SUBSTANCES,
  SPILL_UNITS,
  type SpillContained,
  type SpillDetails,
  type SpillPlace,
  type SpillSubstance,
  type SpillUnit,
  spillNeedsProductName,
} from "@hse/shared";
import {
  Droplet,
  Fence,
  type LucideIcon,
  Shovel,
  Square,
  Waves,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useId } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/utils/cn";

const PLACE_ICONS: Record<SpillPlace, LucideIcon> = {
  hard_surface: Square,
  soil: Shovel,
  drain: Droplet,
  water_body: Waves,
  outside_site: Fence,
};

/** The section while it is being filled in; numbers stay as typed. */
export interface SpillForm {
  substance: SpillSubstance | "";
  productName: string;
  quantity: string;
  unknown: boolean;
  unit: SpillUnit;
  reached: SpillPlace[];
  contained: SpillContained | "";
  cleanUp: string;
  recovered: string;
}

export function spillForm(details?: SpillDetails | null): SpillForm {
  return {
    substance: details?.substance ?? "",
    productName: details?.productName ?? "",
    quantity:
      details?.quantity === null || !details ? "" : String(details.quantity),
    unknown: details ? details.quantity === null : false,
    unit: details?.unit ?? "l",
    reached: details?.reached ?? [],
    contained: details?.contained ?? "",
    cleanUp: details?.cleanUp ?? "",
    recovered:
      details?.recovered === null || !details ? "" : String(details.recovered),
  };
}

export type SpillProblem =
  | "substance"
  | "productName"
  | "quantity"
  | "reached"
  | "contained"
  | "recovered";

/** The details, or the first thing that is missing (the same rules as the server). */
export function readSpillForm(
  form: SpillForm,
): { details: SpillDetails } | { problem: SpillProblem } {
  if (!form.substance) return { problem: "substance" };
  const productName = form.productName.trim() || null;
  if (
    spillNeedsProductName(form.substance) &&
    (productName ?? "").length < SPILL_LIMITS.productMin
  )
    return { problem: "productName" };
  const quantity = form.unknown ? null : Number(form.quantity);
  if (
    quantity !== null &&
    !(quantity > 0 && quantity <= SPILL_LIMITS.quantityMax)
  )
    return { problem: "quantity" };
  if (form.reached.length === 0) return { problem: "reached" };
  if (!form.contained) return { problem: "contained" };
  const recovered = form.recovered.trim() ? Number(form.recovered) : null;
  if (
    recovered !== null &&
    !(recovered >= 0 && recovered <= (quantity ?? SPILL_LIMITS.quantityMax))
  )
    return { problem: "recovered" };
  return {
    details: {
      substance: form.substance,
      productName,
      quantity,
      unit: quantity === null && recovered === null ? null : form.unit,
      reached: SPILL_PLACES.filter((p) => form.reached.includes(p)),
      contained: form.contained,
      cleanUp: form.cleanUp.trim() || null,
      recovered,
    },
  };
}

/** US-102: the Spill section of the report and of the review. */
export function SpillFields({
  value,
  onChange,
}: {
  value: SpillForm;
  onChange: (value: SpillForm) => void;
}) {
  const t = useTranslations("safetyEvents.spill");
  const ids = useId();
  const set = (changes: Partial<SpillForm>) => {
    onChange({ ...value, ...changes });
  };
  return (
    <fieldset className="flex flex-col gap-4 rounded-xl border border-border p-4">
      <legend className="px-1 font-medium">{t("title")}</legend>
      <FormField id={`${ids}-substance`} label={t("substance")} required>
        <Select
          id={`${ids}-substance`}
          value={value.substance}
          onChange={(e) => {
            set({ substance: e.target.value as SpillSubstance | "" });
          }}
        >
          <option value="">{t("choose")}</option>
          {SPILL_SUBSTANCES.map((s) => (
            <option key={s} value={s}>
              {t(`substances.${s}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField
        id={`${ids}-product`}
        label={t("productName")}
        required={spillNeedsProductName(value.substance || null)}
      >
        <Input
          id={`${ids}-product`}
          value={value.productName}
          maxLength={SPILL_LIMITS.productMax}
          onChange={(e) => {
            set({ productName: e.target.value });
          }}
        />
      </FormField>
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-3">
          <FormField
            id={`${ids}-quantity`}
            label={t("quantity")}
            required={!value.unknown}
          >
            <Input
              id={`${ids}-quantity`}
              type="number"
              inputMode="decimal"
              dir="ltr"
              min={0}
              step="any"
              disabled={value.unknown}
              value={value.unknown ? "" : value.quantity}
              onChange={(e) => {
                set({ quantity: e.target.value });
              }}
            />
          </FormField>
          <FormField id={`${ids}-unit`} label={t("unit")}>
            <Select
              id={`${ids}-unit`}
              value={value.unit}
              onChange={(e) => {
                set({ unit: e.target.value as SpillUnit });
              }}
            >
              {SPILL_UNITS.map((u) => (
                <option key={u} value={u}>
                  {t(`units.${u}`)}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <Checkbox
          id={`${ids}-unknown`}
          label={t("notKnown")}
          checked={value.unknown}
          onChange={(e) => {
            set({ unknown: e.target.checked });
          }}
        />
      </div>
      <div
        role="group"
        aria-labelledby={`${ids}-reached`}
        className="flex flex-col gap-2"
      >
        <p id={`${ids}-reached`} className="text-sm font-medium">
          {t("reached")}
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SPILL_PLACES.map((place) => {
            const Icon = PLACE_ICONS[place];
            const on = value.reached.includes(place);
            return (
              <button
                key={place}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  set({
                    reached: on
                      ? value.reached.filter((p) => p !== place)
                      : [...value.reached, place],
                  });
                }}
                className={cn(
                  "flex min-h-16 items-center gap-2 rounded-xl border p-3 text-start text-sm font-medium",
                  on
                    ? "border-primary bg-primary text-white"
                    : "border-border hover:bg-muted",
                )}
              >
                <Icon aria-hidden className="size-5 shrink-0" />
                {t(`places.${place}`)}
              </button>
            );
          })}
        </div>
      </div>
      {isSignificantSpill(value) ? (
        <Alert tone="warning">{t("significantHint")}</Alert>
      ) : null}
      <div
        role="radiogroup"
        aria-labelledby={`${ids}-contained`}
        className="flex flex-col gap-2"
      >
        <p id={`${ids}-contained`} className="text-sm font-medium">
          {t("contained")}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {SPILL_CONTAINED.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={value.contained === c}
              onClick={() => {
                set({ contained: c });
              }}
              className={cn(
                "min-h-12 rounded-xl border px-3 text-sm font-medium",
                value.contained === c
                  ? "border-primary bg-primary text-white"
                  : "border-border hover:bg-muted",
              )}
            >
              {t(`containedValues.${c}`)}
            </button>
          ))}
        </div>
      </div>
      <FormField id={`${ids}-cleanup`} label={t("cleanUp")}>
        <Textarea
          id={`${ids}-cleanup`}
          rows={3}
          value={value.cleanUp}
          maxLength={SPILL_LIMITS.cleanUpMax}
          onChange={(e) => {
            set({ cleanUp: e.target.value });
          }}
        />
      </FormField>
      <FormField id={`${ids}-recovered`} label={t("recovered")}>
        <Input
          id={`${ids}-recovered`}
          type="number"
          inputMode="decimal"
          dir="ltr"
          min={0}
          step="any"
          value={value.recovered}
          onChange={(e) => {
            set({ recovered: e.target.value });
          }}
        />
      </FormField>
    </fieldset>
  );
}

function useAmount() {
  const t = useTranslations("safetyEvents.spill");
  const locale = useLocale().startsWith("ar") ? "ar" : "en";
  return useCallback(
    (quantity: number, unit: SpillUnit | null) =>
      `${new Intl.NumberFormat(`${locale}-u-nu-latn`, { maximumFractionDigits: 3 }).format(quantity)} ${unit ? t(`units.${unit}`) : ""}`.trim(),
    [t, locale],
  );
}

export function SpillDetailsList({ details }: { details: SpillDetails }) {
  const t = useTranslations("safetyEvents.spill");
  const amount = useAmount();
  const rows: [string, string | null][] = [
    [
      t("substance"),
      [t(`substances.${details.substance}`), details.productName]
        .filter(Boolean)
        .join(" · "),
    ],
    [
      t("quantity"),
      details.quantity === null
        ? t("notKnown")
        : amount(details.quantity, details.unit),
    ],
    [
      t("reached"),
      details.reached.map((p) => t(`places.${p}`)).join(t("separator")),
    ],
    [t("contained"), t(`containedValues.${details.contained}`)],
    [
      t("recovered"),
      details.recovered === null
        ? null
        : amount(details.recovered, details.unit),
    ],
    [t("cleanUp"), details.cleanUp],
  ];
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) =>
        value ? (
          <div key={label}>
            <dt className="font-medium">{label}</dt>
            <dd className="whitespace-pre-line text-muted-foreground">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** The section as one field on the conflict review screen (T-90). */
export function SpillConflictValue({ value }: { value: unknown }) {
  const details = value as SpillDetails | null | undefined;
  return details?.substance ? <SpillDetailsList details={details} /> : <>—</>;
}
