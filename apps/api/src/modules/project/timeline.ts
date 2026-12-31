import {
  ACTIVITY_ACTIONS,
  type ActivityEntryDto,
  type ActivityGroup,
  type TimelinePageDto,
} from '@hse/shared';

import type { Database } from '../../database/client';
import {
  type ActivityEntryRow,
  ActivityService,
  parseActivityCursor,
} from '../../platform/activity';
import { userSummaries } from '../identity';

/**
 * The timeline actions a reader may see, per group (PLT-18 FR-7). The one rule for the timeline,
 * the dashboard and the activity center (US-119 FR-1). Entries about users have no project.
 */
export function visibleActions(group: ActivityGroup | undefined, permissions: ReadonlySet<string>): string[] {
  return Object.entries(ACTIVITY_ACTIONS)
    .filter(([, actionGroup]) => actionGroup !== 'users' && (!group || actionGroup === group))
    .filter(
      ([, actionGroup]) => actionGroup !== 'members' || permissions.has('projects.members.view'),
    )
    .filter(
      ([, actionGroup]) =>
        actionGroup !== 'workforce' || permissions.has('projects.workforce.view'),
    )
    // Sprint 8 (T-65): action entries for readers who see all of the project's actions.
    .filter(
      ([, actionGroup]) => actionGroup !== 'actions' || permissions.has('projects.actions.view'),
    )
    // Sprint 12 (O-205): approved assessments only reach the timeline; readers need .view.
    .filter(
      ([, actionGroup]) =>
        actionGroup !== 'risk_assessments' || permissions.has('projects.risk_assessments.view'),
    )
    // Sprint 13 (O-223): approved permits only reach the timeline; readers need .view.
    .filter(([, actionGroup]) => actionGroup !== 'permits' || permissions.has('projects.permits.view'))
    // Sprint 15 (T-139): equipment entries need .view.
    .filter(
      ([, actionGroup]) => actionGroup !== 'equipment' || permissions.has('projects.equipment.view'),
    )
    // Sprint 16 (T-151): waste, emergency and response log entries need their own .view.
    .filter(
      ([, actionGroup]) => actionGroup !== 'environment' || permissions.has('projects.waste.view'),
    )
    .filter(
      ([action, actionGroup]) =>
        actionGroup !== 'emergency' ||
        permissions.has(
          action.startsWith('emergency_response.')
            ? 'projects.emergency.responses.view'
            : 'projects.emergency.view',
        ),
    )
    // Sprint 17 (PLT-43): document entries need .view.
    .filter(
      ([, actionGroup]) => actionGroup !== 'documents' || permissions.has('projects.documents.view'),
    )
    .map(([action]) => action);
}

/** One page of a project's timeline, as this reader sees it (PLT-18; the dashboard shows the start). */
export async function projectTimeline(
  db: Database,
  companyId: string,
  projectId: string,
  permissions: ReadonlySet<string>,
  query: { type?: ActivityGroup | undefined; before?: string | undefined; limit: number },
): Promise<TimelinePageDto> {
  const { rows, next } = await new ActivityService(db).listForProject(companyId, projectId, {
    actions: visibleActions(query.type, permissions),
    before: parseActivityCursor(query.before),
    limit: query.limit,
  });
  return { nextBefore: next, items: await activityEntries(db, companyId, rows) };
}

/** The rows as the web app needs them to write their sentences. */
export async function activityEntries(
  db: Database,
  companyId: string,
  rows: readonly ActivityEntryRow[],
): Promise<ActivityEntryDto[]> {
  const actors = await userSummaries(
    db,
    rows.flatMap((row) => (row.actorUserId ? [row.actorUserId] : [])),
  );
  return rows.map((row): ActivityEntryDto => {
    const actor = row.actorUserId ? actors.get(row.actorUserId) : undefined;
    const action = row.action as ActivityEntryDto['action'];
    return {
      id: row.id,
      action,
      group: ACTIVITY_ACTIONS[action],
      actorName: actor?.fullName ?? null,
      actorFormer: actor ? actor.former || actor.companyId !== companyId : false,
      occurredAt: row.occurredAt.getTime(),
      changes: row.changes ? (JSON.parse(row.changes) as ActivityEntryDto['changes']) : null,
      snapshot: row.snapshot ? (JSON.parse(row.snapshot) as ActivityEntryDto['snapshot']) : {},
    };
  });
}
