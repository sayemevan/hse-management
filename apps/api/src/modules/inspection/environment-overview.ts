import {
  ENVIRONMENT_TEMPLATE_CATEGORY,
  type EnvironmentInspectionDto,
  inspectionListQuerySchema,
  type InspectionSummaryDto,
} from '@hse/shared';
import { and, eq } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { ProjectRow } from '../project';
import { InspectionContext, type InspectionDeps } from './inspection-context';
import { inspectionCategory } from './inspection.schema';
import { InspectionService } from './inspection.service';
import { TemplateService } from './template.service';

const OPEN_MAX = 20;
const CLOSED_MAX = 5;

/** US-104: the project's environmental inspections, open ones first, then the last five done. */
export async function environmentInspections(
  deps: InspectionDeps,
  tenant: TenantCompany,
  project: ProjectRow,
  principal: Principal,
): Promise<{
  part: { categoryId: string | null; items: EnvironmentInspectionDto[] };
  canStart: boolean;
}> {
  await new TemplateService(deps).ensureSeeded(tenant);
  const category = await deps.db
    .select({ id: inspectionCategory.id })
    .from(inspectionCategory)
    .where(
      and(
        eq(inspectionCategory.companyId, tenant.id),
        eq(inspectionCategory.seedKey, ENVIRONMENT_TEMPLATE_CATEGORY.key),
      ),
    )
    .get();
  const service = new InspectionService(new InspectionContext(deps));
  const list = (status: string, limit: number) =>
    service.list(
      tenant,
      project,
      principal,
      inspectionListQuerySchema.parse({ status, limit, ...(category ? { category: category.id } : {}) }),
    );
  const [open, closed] = await Promise.all([
    list('draft,in_progress,submitted,approved', OPEN_MAX),
    list('closed', CLOSED_MAX),
  ]);
  const item = (row: InspectionSummaryDto): EnvironmentInspectionDto => ({
    id: row.id,
    reference: row.reference,
    templateNameEn: row.templateNameEn,
    templateNameAr: row.templateNameAr,
    status: row.status,
    date: row.inspectedOn ?? row.plannedOn,
    failed: ['draft', 'in_progress'].includes(row.status) ? null : row.findingCount,
  });
  return {
    part: {
      categoryId: category?.id ?? null,
      items: category ? [...open.items, ...closed.items].map(item) : [],
    },
    canStart: open.canStart,
  };
}
