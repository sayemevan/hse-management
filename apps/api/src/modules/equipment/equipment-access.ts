import type { EquipmentAccessDto } from '@hse/shared';

/**
 * T-139: the one access rule. `granted` holds the reader's project permissions, one set per
 * project where the item is assigned today: a permission on any of them counts. `equipment.manage`
 * sees and manages every item, and releases one that is on no project.
 */
export function equipmentAccess(
  companyGranted: ReadonlySet<string>,
  granted: readonly ReadonlySet<string>[],
): EquipmentAccessDto {
  const companyManage = companyGranted.has('equipment.manage');
  const any = (code: string) => granted.some((set) => set.has('projects.view') && set.has(code));
  return {
    view: companyManage || any('projects.equipment.view'),
    report: any('projects.equipment.report'),
    manage: companyManage || any('projects.equipment.manage'),
    release: any('projects.equipment.release') || (companyManage && granted.length === 0),
    companyManage,
  };
}
