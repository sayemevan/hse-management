import {
  type EnvironmentOverviewDto,
  safetyEventListQuerySchema,
} from "@hse/shared";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import type { ProjectRow } from "../project";
import {
  SafetyEventContext,
  type SafetyEventDeps,
} from "./safety-event-context";
import { SafetyEventService } from "./safety-event.service";

/** US-105: open environmental events, counted by the same list the counts open. */
export async function environmentEvents(
  deps: SafetyEventDeps,
  tenant: TenantCompany,
  project: ProjectRow,
  principal: Principal,
): Promise<{
  part: NonNullable<EnvironmentOverviewDto["events"]>;
  canReport: boolean;
  observationTypeId: string | null;
  spillTypeId: string | null;
}> {
  const service = new SafetyEventService(new SafetyEventContext(deps));
  await service.settings.ensureSeeded(tenant.id);
  const list = (environment: string, limit: number) =>
    service.list(
      tenant,
      project,
      principal,
      safetyEventListQuerySchema.parse({ filter: "open", environment, limit }),
    );
  const [open, significant, types] = await Promise.all([
    list("true", 5),
    list("significant", 1),
    service.settings.activeSeededTypes(tenant.id),
  ]);
  return {
    part: {
      open: open.total,
      significantSpills: significant.total,
      items: open.items,
    },
    canReport:
      open.canReport &&
      ["mobilization", "active", "on_hold"].includes(project.status),
    observationTypeId: types.get("environmental_observation") ?? null,
    spillTypeId: types.get("spill") ?? null,
  };
}
