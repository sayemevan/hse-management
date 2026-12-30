import type { EquipmentAvailability, EquipmentPackItemDto } from '@hse/shared';
import { equipmentAvailability } from '@hse/shared';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import type { PermissionResolver } from '../identity';
import { type EmergencyItem, EquipmentService } from './equipment.service';

/** What other modules may know about equipment (T-35, O-284). */
export class EquipmentDirectory {
  private readonly service: EquipmentService;

  constructor(db: Database, resolver: PermissionResolver, clock: () => number = Date.now) {
    this.service = new EquipmentService({
      db,
      meta: {
        requestId: 'equipment-directory',
        ipAddress: null,
        userAgent: null,
      },
      clock,
      resolver,
    });
  }

  /** The equipment on a project today, retired items left out. */
  listForProject(
    tenant: Pick<TenantCompany, 'id' | 'timeZone'>,
    projectId: string,
  ): Promise<EquipmentPackItemDto[]> {
    return this.service.forProject(tenant, projectId);
  }

  /** US-108 (T-146): the project's emergency equipment, with its Area. */
  emergencyForProject(tenant: TenantCompany, projectId: string): Promise<EmergencyItem[]> {
    return this.service.emergencyForProject(tenant, projectId);
  }

  async availability(
    companyId: string,
    equipmentId: string,
  ): Promise<EquipmentAvailability | null> {
    const item = await this.service.ctx.item(companyId, equipmentId);
    if (!item) return null;
    return equipmentAvailability(
      item.retiredAt !== null,
      await this.service.ctx.openHoldCount(equipmentId),
    );
  }

  /**
   * Where a notification about the item opens (T-41): its page on a project where the reader sees
   * it now (the notice's own project first), or in the company register.
   */
  async viewableRoute(
    principal: Principal,
    tenant: Pick<TenantCompany, 'id' | 'timeZone'>,
    equipmentId: string,
    preferredProjectId: string | null,
  ): Promise<string | null> {
    const { ctx } = this.service;
    if (!(await ctx.item(tenant.id, equipmentId))) return null;
    const current = await ctx.currentAssignments(equipmentId, ctx.today(tenant));
    const ids = current
      .map((a) => a.projectId)
      .sort((a, b) => Number(b === preferredProjectId) - Number(a === preferredProjectId));
    for (const projectId of ids) {
      const access = await ctx.access(principal.userId, tenant.id, [{ projectId }]);
      const granted = await ctx.resolver.projectPermissions(principal.userId, tenant.id, projectId);
      if (access.view && granted.has('projects.view'))
        return `/projects/${projectId}/equipment/${equipmentId}`;
    }
    return (await ctx.access(principal.userId, tenant.id, [])).companyManage
      ? `/equipment/${equipmentId}`
      : null;
  }
}
