import type { EnvironmentOverviewDto } from '@hse/shared';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ForbiddenError } from '../../core/errors/app-error';
import { topicOverview } from '../action';
import { environmentInspections } from '../inspection';
import type { ProjectRow } from '../project';
import { environmentEvents } from '../safety-event';
import type { EnvironmentContext } from './environment-context';
import { WasteService } from './waste.service';

/** US-105: each part comes from its own module, with that module's visibility and counts. */
export async function environmentOverview(
  ctx: EnvironmentContext,
  tenant: TenantCompany,
  project: ProjectRow,
  principal: Principal,
): Promise<EnvironmentOverviewDto> {
  const { deps } = ctx;
  const granted = await deps.resolver.projectPermissions(principal.userId, tenant.id, project.id);
  const may = (code: string) => granted.has(code);
  if (
    ![
      'projects.safety_events.view',
      'projects.actions.view',
      'projects.inspections.view',
      'projects.waste.view',
    ].some(may)
  )
    throw new ForbiddenError();
  const [events, actions, inspections, waste] = await Promise.all([
    environmentEvents(deps, tenant, project, principal),
    topicOverview(deps, tenant, project, principal, 'environment'),
    may('projects.inspections.view')
      ? environmentInspections(deps, tenant, project, principal)
      : null,
    may('projects.waste.view') ? new WasteService(ctx).overview(tenant, project, principal) : null,
  ]);
  return {
    events: may('projects.safety_events.view') ? events.part : null,
    actions,
    inspections: inspections?.part ?? null,
    waste: waste
      ? { proofMissing: waste.proofMissing, monthTotals: waste.monthTotals, items: waste.items }
      : null,
    can: {
      report: events.canReport,
      recordWaste: waste?.canRecord ?? false,
      inspect: inspections?.canStart ?? false,
    },
    observationTypeId: events.observationTypeId,
    spillTypeId: events.spillTypeId,
  };
}
