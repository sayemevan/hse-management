import { z } from "zod";

/**
 * US-102 (T-141, T-142, O-289, O-290): the spill section of a safety event whose type has the
 * environmental kind `spill`. The device and the server use the same rules.
 */
export const ENVIRONMENT_KINDS = ["general", "spill"] as const;
export type EnvironmentKind = (typeof ENVIRONMENT_KINDS)[number];

export const SPILL_SUBSTANCES = [
  "fuel",
  "oil",
  "hydraulic_fluid",
  "paint_solvent",
  "chemical",
  "concrete_washout",
  "sewage",
  "other",
] as const;
export type SpillSubstance = (typeof SPILL_SUBSTANCES)[number];

export const SPILL_UNITS = ["l", "kg"] as const;
export type SpillUnit = (typeof SPILL_UNITS)[number];

export const SPILL_PLACES = [
  "hard_surface",
  "soil",
  "drain",
  "water_body",
  "outside_site",
] as const;
export type SpillPlace = (typeof SPILL_PLACES)[number];

export const SPILL_CONTAINED = ["yes", "partly", "no"] as const;
export type SpillContained = (typeof SPILL_CONTAINED)[number];

export const SPILL_LIMITS = {
  productMin: 2,
  productMax: 120,
  quantityMax: 1_000_000,
  cleanUpMax: 2000,
  reasonMin: 5,
  reasonMax: 500,
} as const;

/** O-290: reaching one of these makes any spill significant. */
export const SIGNIFICANT_SPILL_PLACES: readonly SpillPlace[] = [
  "drain",
  "water_body",
  "outside_site",
];

/** Substances that need a product name. */
export function spillNeedsProductName(
  substance: SpillSubstance | null | undefined,
): boolean {
  return substance === "chemical" || substance === "other";
}

/** T-142: the one rule, on the phone, at review and at closure. */
export function isSignificantSpill(
  details: { reached: readonly SpillPlace[] } | null | undefined,
): boolean {
  return Boolean(
    details?.reached.some((place) => SIGNIFICANT_SPILL_PLACES.includes(place)),
  );
}

const S = SPILL_LIMITS;
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "tooLong")
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .default(null);

export const spillDetailsSchema = z
  .object({
    substance: z.enum(SPILL_SUBSTANCES),
    productName: text(S.productMax),
    /** null: "Not known". */
    quantity: z.number().gt(0).max(S.quantityMax).nullable(),
    unit: z.enum(SPILL_UNITS).nullable().default(null),
    reached: z
      .array(z.enum(SPILL_PLACES))
      .min(1, "required")
      .max(SPILL_PLACES.length)
      .transform((places) => SPILL_PLACES.filter((p) => places.includes(p))),
    contained: z.enum(SPILL_CONTAINED),
    cleanUp: text(S.cleanUpMax),
    recovered: z.number().min(0).max(S.quantityMax).nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (
      spillNeedsProductName(value.substance) &&
      (value.productName ?? "").length < S.productMin
    )
      ctx.addIssue({
        code: "custom",
        path: ["productName"],
        message: "required",
      });
    if (
      (value.quantity !== null || value.recovered !== null) &&
      value.unit === null
    )
      ctx.addIssue({ code: "custom", path: ["unit"], message: "required" });
    if (
      value.quantity !== null &&
      value.recovered !== null &&
      value.recovered > value.quantity
    )
      ctx.addIssue({
        code: "custom",
        path: ["recovered"],
        message: "moreThanSpilled",
      });
  });
export type SpillDetailsInput = z.input<typeof spillDetailsSchema>;
export type SpillDetails = z.output<typeof spillDetailsSchema>;
