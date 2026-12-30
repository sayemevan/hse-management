import type {
  emergencyEquipmentQuerySchema,
  EmergencyEquipmentDto,
  EmergencyEquipmentItemDto,
  EmergencyOverviewDto,
  EmergencyPackDto,
} from '@hse/shared';
import type { z } from 'zod';

import { ForbiddenError } from '../../core/errors/app-error';
import { EquipmentDirectory } from '../equipment';
import { ContactService } from './contact.service';
import { DrillService } from './drill.service';
import { type EmergencyContext, type EmergencyScope, isOpenProject } from './emergency-context';
import { approvedPlan, PlanService } from './plan.service';
import { ResponseService } from './response.service';

type Item = EmergencyEquipmentItemDto & { areaId: string | null; areaName: string | null };

/** PLT-42 and US-108: the Emergency tab, its offline pack and the equipment list. */
export class OverviewService {
  private readonly contacts: ContactService;
  private readonly plans: PlanService;

  constructor(private readonly ctx: EmergencyContext) {
    this.contacts = new ContactService(ctx);
    this.plans = new PlanService(ctx);
  }

  async overview(scope: EmergencyScope): Promise<EmergencyOverviewDto> {
    const { tenant, project, access, granted } = scope;
    const plan = await approvedPlan(this.ctx.db, tenant.id, project.id);
    const [contacts, content, openPlan, drills, equipment, responses] = await Promise.all([
      this.contacts.list(scope),
      plan ? this.plans.contentDto(scope, plan.content) : null,
      this.plans.openSummary(scope),
      new DrillService(this.ctx).overview(scope),
      granted.has('projects.equipment.view')
        ? this.items(scope).then((items) => counts(items))
        : null,
      new ResponseService(this.ctx).overview(scope),
    ]);
    return {
      contacts,
      assemblyPoints: content?.assemblyPoints ?? [],
      hospital: content?.hospital ?? null,
      plan: plan
        ? {
            id: plan.id,
            revision: plan.revision,
            approvedAt: plan.approvedAt?.getTime() ?? 0,
            reviewOn: plan.reviewOn ?? '',
            reviewOverdue: (plan.reviewOn ?? '') < this.ctx.today(tenant),
          }
        : null,
      openPlan,
      drills,
      equipment,
      responses,
      access,
    };
  }

  /** T-149: only what helps in an emergency; no drafts, drills, logs or files. */
  async pack(scope: EmergencyScope): Promise<Omit<EmergencyPackDto, 'generatedAt'>> {
    const { tenant, project } = scope;
    const [rows, plan] = await Promise.all([
      this.contacts.rows(tenant.id, project.id),
      approvedPlan(this.ctx.db, tenant.id, project.id),
    ]);
    return {
      contacts: rows.map((row) => ({
        id: row.id,
        group: row.group,
        role: row.role,
        roleName: row.roleName,
        name: row.name,
        phone: row.phone,
        phoneAlt: row.phoneAlt,
        hours: row.hours,
        note: row.note,
      })),
      plan: plan
        ? {
            revision: plan.revision,
            language: plan.language,
            approvedAt: plan.approvedAt?.getTime() ?? 0,
            reviewOn: plan.reviewOn ?? '',
            content: await this.plans.contentDto(scope, plan.content),
          }
        : null,
    };
  }

  private items({ tenant, project }: EmergencyScope): Promise<Item[]> {
    return new EquipmentDirectory(
      this.ctx.db,
      this.ctx.resolver,
      this.ctx.deps.clock,
    ).emergencyForProject(tenant, project.id);
  }

  /** US-108 (T-146): items of the marked categories by Area; without a place last. */
  async equipment(
    scope: EmergencyScope,
    query: z.output<typeof emergencyEquipmentQuerySchema>,
  ): Promise<EmergencyEquipmentDto> {
    const { granted, project } = scope;
    if (!granted.has('projects.equipment.view')) throw new ForbiddenError();
    const all = await this.items(scope);
    const groups = new Map<string | null, EmergencyEquipmentDto['groups'][number]>();
    for (const { areaId, areaName, ...item } of all) {
      if (query.category && item.category.id !== query.category) continue;
      if (query.attention && !needsAttention(item)) continue;
      const group = groups.get(areaId) ?? { areaId, areaName, items: [] };
      group.items.push(item);
      groups.set(areaId, group);
    }
    return {
      groups: [...groups.values()].sort((a, b) =>
        a.areaId === null || b.areaId === null
          ? Number(a.areaId === null) - Number(b.areaId === null)
          : (a.areaName ?? '').localeCompare(b.areaName ?? ''),
      ),
      counts: counts(all),
      categories: [...new Map(all.map((i) => [i.category.id, i.category])).values()],
      canAdd: isOpenProject(project.status) && granted.has('projects.equipment.manage'),
    };
  }
}

type Facts = Pick<EmergencyEquipmentItemDto, 'availability' | 'warnings' | 'placeName'>;

function needsAttention(item: Facts): boolean {
  return (
    item.availability === 'unavailable' ||
    item.warnings.includes('inspection_overdue') ||
    item.placeName === null
  );
}

function counts(items: readonly Facts[]) {
  return {
    items: items.length,
    doNotUse: items.filter((i) => i.availability === 'unavailable').length,
    overdue: items.filter((i) => i.warnings.includes('inspection_overdue')).length,
    noPlace: items.filter((i) => i.placeName === null).length,
  };
}
