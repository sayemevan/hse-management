import type { Database } from "../../database/client";
import type { Statement } from "../../database/unit-of-work";

/**
 * T-100: modules that rely on approved risk assessments (permits, Sprint 13) are told when a
 * revision is superseded or retired, inside that batch. None are registered in Sprint 12.
 */
export interface RiskAssessmentUsage {
  readonly module: string;
  onSuperseded?(input: {
    db: Database;
    revisionId: string;
    by: string;
  }): Promise<Statement[]>;
  onRetired?(input: { db: Database; revisionId: string }): Promise<Statement[]>;
}

const usages = new Map<string, RiskAssessmentUsage>();

export function registerRiskAssessmentUsage(usage: RiskAssessmentUsage): void {
  usages.set(usage.module, usage);
}

export function riskAssessmentUsages(): RiskAssessmentUsage[] {
  return [...usages.values()];
}
