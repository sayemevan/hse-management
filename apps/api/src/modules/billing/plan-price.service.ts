import {
  amountToHalalas,
  type Language,
  type PlanPricesRequest,
  type PlatformPlanDto,
} from '@hse/shared';

import type { Principal } from '../../core/auth/principal';
import { NotFoundError } from '../../core/errors/app-error';
import { isGuardFailure } from '../../database/guard';
import { UnitOfWork } from '../../database/unit-of-work';
import { limitsOf, PlanChangedError, type PlanRow, planName, toRiyals } from '../subscription';
import type { BillingContext } from './billing.context';

const riyals = (halalas: number | null) => (halalas === null ? null : toRiyals(halalas));
const halalas = (price: string | null) => (price === null ? null : amountToHalalas(price.trim()));

/** US-085, O-367: the prices of the plans. Limits are shown, never changed here. */
export class PlanPriceService {
  constructor(private readonly ctx: BillingContext) {}

  async list(language: Language): Promise<PlatformPlanDto[]> {
    return (await this.ctx.subscriptions.listActivePlans()).map((row) => toDto(row, language));
  }

  /** FR-4: payments store their own amount, so a new price changes no payment. */
  async setPrices(
    code: string,
    input: PlanPricesRequest,
    principal: Principal,
    language: Language,
  ): Promise<PlatformPlanDto> {
    const row = await this.ctx.subscriptions.findActivePlan(code);
    if (!row) throw new NotFoundError();
    if (row.updatedAt.getTime() !== input.updatedAt) throw new PlanChangedError();
    const prices = {
      monthlyPriceHalalas: halalas(input.monthlyPrice),
      annualPriceHalalas: halalas(input.annualPrice),
    };
    if (
      prices.monthlyPriceHalalas === row.monthlyPriceHalalas &&
      prices.annualPriceHalalas === row.annualPriceHalalas
    ) {
      return toDto(row, language);
    }
    // Always later than the version it replaces, so that two saves in one millisecond differ.
    const now = Math.max(this.ctx.now(), row.updatedAt.getTime() + 1);
    try {
      await new UnitOfWork(this.ctx.deps.db)
        .add(
          ...this.ctx.subscriptions.setPrices(row, prices, principal.userId, now),
          this.ctx.audit.entry({
            action: 'plan.prices_changed',
            actorUserId: principal.userId,
            entityType: 'plan',
            entityId: row.id,
            oldValue: {
              plan: row.code,
              monthlyPrice: riyals(row.monthlyPriceHalalas),
              annualPrice: riyals(row.annualPriceHalalas),
            },
            newValue: {
              plan: row.code,
              monthlyPrice: riyals(prices.monthlyPriceHalalas),
              annualPrice: riyals(prices.annualPriceHalalas),
            },
          }),
        )
        .commit();
    } catch (error) {
      if (isGuardFailure(error)) throw new PlanChangedError();
      throw error;
    }
    return toDto({ ...row, ...prices, updatedAt: new Date(now) }, language);
  }
}

function toDto(row: PlanRow, language: Language): PlatformPlanDto {
  return {
    code: row.code,
    name: planName(row, language),
    monthlyPrice: riyals(row.monthlyPriceHalalas),
    annualPrice: riyals(row.annualPriceHalalas),
    limits: limitsOf(row),
    updatedAt: row.updatedAt.getTime(),
  };
}
