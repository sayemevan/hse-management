import { and, eq } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { Database } from '../../database/client';
import type { PermissionResolver } from '../identity';
import { emergencyAccess } from './emergency-context';
import { emergencyDrill, emergencyPlan, emergencyResponse } from './emergency.schema';
import { approvedPlan } from './plan.service';

/** What other modules may know about emergency management (T-35, PLT-42). */
export class EmergencyDirectory {
  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver,
  ) {}

  async currentPlan(
    companyId: string,
    projectId: string,
  ): Promise<{ id: string; revision: number; reviewOn: string | null } | null> {
    const row = await approvedPlan(this.db, companyId, projectId);
    return row ? { id: row.id, revision: row.revision, reviewOn: row.reviewOn } : null;
  }

  /** Where a notification opens, if the reader may see the record now (T-41, T-151). */
  async viewableRoute(
    principal: Principal,
    companyId: string,
    target: { projectId: string | null; entityType: string | null; entityId: string | null },
  ): Promise<string | null> {
    const { projectId, entityType, entityId } = target;
    if (!projectId || !entityId) return null;
    const access = emergencyAccess(
      await this.resolver.projectPermissions(principal.userId, companyId, projectId),
    );
    if (!access.view) return null;
    const home = `/projects/${projectId}/emergency`;
    if (entityType === 'emergency_plan') {
      const row = await this.db
        .select({ status: emergencyPlan.status })
        .from(emergencyPlan)
        .where(and(eq(emergencyPlan.companyId, companyId), eq(emergencyPlan.id, entityId)))
        .get();
      const hidden = row?.status === 'draft' || row?.status === 'submitted';
      return !row || (hidden && !access.manage && !access.approve) ? null : `${home}/plan`;
    }
    if (entityType === 'emergency_drill') {
      const row = await this.db
        .select({ status: emergencyDrill.status })
        .from(emergencyDrill)
        .where(and(eq(emergencyDrill.companyId, companyId), eq(emergencyDrill.id, entityId)))
        .get();
      return !row || (row.status === 'planned' && !access.record && !access.manage)
        ? null
        : `${home}/drills/${entityId}`;
    }
    if (entityType === 'emergency_response') {
      const row = await this.db
        .select({ startedBy: emergencyResponse.startedBy })
        .from(emergencyResponse)
        .where(and(eq(emergencyResponse.companyId, companyId), eq(emergencyResponse.id, entityId)))
        .get();
      return !row || (!access.responses && row.startedBy !== principal.userId)
        ? null
        : `${home}/responses/${entityId}`;
    }
    return home;
  }
}
