import type { OpenWorkGroupDto, UserOpenWorkDto } from '@hse/shared';

import type { Database } from '../../database/client';
import { ActionDirectory } from '../action';
import type { PermissionResolver } from '../identity';
import { InspectionDirectory } from '../inspection';
import { ProjectDirectory } from '../project';
import { SafetyEventDirectory } from '../safety-event';

/**
 * US-082 FR-7: what a person still has to do, before their access ends. Each module counts its
 * own records (T-35); numbers by project only, no titles, so no rights to the records are needed.
 */
export async function userOpenWork(
  db: Database,
  resolver: PermissionResolver,
  companyId: string,
  userId: string,
): Promise<UserOpenWorkDto> {
  const [actions, inspections, investigations] = await Promise.all([
    new ActionDirectory(db, resolver).openCountsFor(companyId, userId),
    new InspectionDirectory(db, resolver).openCountsFor(companyId, userId),
    new SafetyEventDirectory(db, resolver).openInvestigationCountsFor(companyId, userId),
  ]);
  const projects = await new ProjectDirectory(db).getMany(companyId, [
    ...new Set([...actions, ...inspections, ...investigations].map((row) => row.projectId)),
  ]);
  const group = (rows: { projectId: string; count: number }[]): OpenWorkGroupDto => ({
    total: rows.reduce((sum, row) => sum + row.count, 0),
    projects: rows
      .map((row) => ({
        id: row.projectId,
        code: projects.get(row.projectId)?.code ?? '',
        count: row.count,
      }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
  });
  return {
    actions: group(actions),
    inspections: group(inspections),
    investigations: group(investigations),
  };
}
