import { z } from 'zod';

import { paginationQuerySchema } from '../api/pagination';
import { zonedDayStart, zonedIsoDate, nextIsoDate } from '../utils/date';
import { addIsoDays } from '../workforce/workforce-rules';
import {
  amountToHalalas,
  type BillingCycle,
  HALALAS_PER_RIYAL,
  type LimitsDto,
  type PaymentDto,
  SUBSCRIPTION_STATES,
  type SubscriptionState,
  type UsageDto,
} from './subscription-contracts';

/** Companies, trials and prices for the System Owner (US-085, US-116, US-117). */
export const PLATFORM_LIMITS = {
  suspensionReasonMin: 3,
  suspensionReasonMax: 500,
  liftNoteMax: 500,
  extensionReasonMin: 3,
  extensionReasonMax: 300,
  /** O-362: per extension, and in total. */
  extensionDaysMax: 30,
  extensionDaysTotal: 60,
  priceMin: 1,
  priceMax: 1_000_000,
} as const;

/** Statuses the Companies list shows. */
export const PLATFORM_COMPANY_STATUSES = ['active', 'read_only', 'suspended'] as const;
export type PlatformCompanyStatus = (typeof PLATFORM_COMPANY_STATUSES)[number];

export const platformCompanyListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(PLATFORM_COMPANY_STATUSES).optional(),
  state: z.enum(SUBSCRIPTION_STATES).optional(),
});
export type PlatformCompanyListQuery = z.output<typeof platformCompanyListQuerySchema>;

export const suspendCompanyRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(PLATFORM_LIMITS.suspensionReasonMin)
    .max(PLATFORM_LIMITS.suspensionReasonMax),
  sendReason: z.boolean(),
  confirmSlug: z.string().max(100),
});
export type SuspendCompanyRequest = z.input<typeof suspendCompanyRequestSchema>;

export const liftSuspensionRequestSchema = z.object({
  note: z
    .string()
    .trim()
    .max(PLATFORM_LIMITS.liftNoteMax)
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
});
export type LiftSuspensionRequest = z.input<typeof liftSuspensionRequestSchema>;

export const extendTrialRequestSchema = z.object({
  days: z.number().int().min(1).max(PLATFORM_LIMITS.extensionDaysMax),
  reason: z
    .string()
    .trim()
    .min(PLATFORM_LIMITS.extensionReasonMin)
    .max(PLATFORM_LIMITS.extensionReasonMax),
  /** The end the page showed (US-116 FR-6). */
  expectedTrialEnd: z.number().int(),
});
export type ExtendTrialRequest = z.input<typeof extendTrialRequestSchema>;

/**
 * US-116 FR-1, FR-2: the last moment of the new last day. The days count from today or from the
 * present end, whichever is later. The page shows the same date before it is confirmed.
 */
export function extendedTrialEnd(
  presentEnd: number,
  days: number,
  now: number,
  timeZone: string,
): number {
  const from = zonedIsoDate(Math.max(presentEnd, now), timeZone);
  return zonedDayStart(nextIsoDate(addIsoDays(from, days)), timeZone) - 1;
}

const priceSchema = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, 'invalidPrice')
  .refine((value) => {
    const halalas = amountToHalalas(value);
    return (
      halalas >= PLATFORM_LIMITS.priceMin * HALALAS_PER_RIYAL &&
      halalas <= PLATFORM_LIMITS.priceMax * HALALAS_PER_RIYAL
    );
  }, 'invalidPrice')
  .nullable();

/** Riyals as text with up to two decimals, without VAT; null = not set. */
export const planPricesRequestSchema = z.object({
  monthlyPrice: priceSchema,
  annualPrice: priceSchema,
  updatedAt: z.number().int(),
});
export type PlanPricesRequest = z.input<typeof planPricesRequestSchema>;

export interface PlatformPlanDto {
  code: string;
  name: string;
  monthlyPrice: number | null;
  annualPrice: number | null;
  limits: LimitsDto;
  updatedAt: number;
}

export interface PlatformCompanyListItemDto {
  id: string;
  name: string;
  slug: string;
  status: PlatformCompanyStatus;
  planName: string;
  state: SubscriptionState;
  deadline: number | null;
  readOnlySince: number | null;
  createdAt: number;
  /** The company's: its deadlines end with a day there. */
  timeZone: string;
}

/** Why a trial can't be extended (US-116). */
export type TrialBlock = 'paid' | 'suspended' | 'limit';

export interface TrialExtensionDto {
  id: string;
  previousEnd: number;
  newEnd: number;
  days: number;
  reason: string;
  createdAt: number;
  createdByName: string | null;
}

export interface CompanySuspensionDto {
  id: string;
  reason: string;
  reasonSent: boolean;
  suspendedAt: number;
  suspendedByName: string | null;
  liftedAt: number | null;
  liftedByName: string | null;
  liftNote: string | null;
}

/** US-117: no work records and no people, except the administrators' names and emails. */
export interface PlatformCompanyDetailDto extends PlatformCompanyListItemDto {
  city: string | null;
  countryCode: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  billingCycle: BillingCycle | null;
  trialEndsAt: number | null;
  currentPeriodEnd: number | null;
  graceEndsAt: number | null;
  usage: UsageDto;
  limits: LimitsDto;
  administrators: { id: string; fullName: string; email: string }[];
  payments: PaymentDto[];
  extensions: TrialExtensionDto[];
  suspensions: CompanySuspensionDto[];
  trial: { daysLeft: number; blocked: TrialBlock | null };
}
