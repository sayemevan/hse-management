/**
 * Toolbox talk module — public contract (Sprint 14: PLT-37, US-086 – US-090; D-71, D-72).
 *
 * Purpose: the company topic library (O-234, O-235), project toolbox talks with a snapshot of
 * the topic (T-114), the Draft → In progress → Completed workflow (T-115), an attendance
 * register of workforce, users and visitors (T-116), drawn signatures, self-confirmation,
 * "unable to sign" and a paper register (T-117 – T-119, O-241 – O-243), one access rule
 * (T-120), links to approved risk assessments (second consumer of T-100) and actions (T-121).
 * Dependencies: identity (permissions, user links, names), project (projects, places, record
 * numbers), workforce (`WorkforceDirectory`), risk-assessment (`RiskAssessmentDirectory`),
 * action (`ActionEngine`, `ActionDirectory`, the source registry), subscription (storage),
 * platform/audit-log, activity, notification, file-storage, signature.
 * Other modules use `ToolboxTalkDirectory` and never read the toolbox talk tables.
 */
import { registerReport } from '../../platform/reporting';
import { toolboxTalkListExport } from './toolbox-talk-list-export';
import { and, eq, or } from 'drizzle-orm';

import { registerActionSource } from '../action';
import { PermissionResolver, WorkforceUserLinks } from '../identity';
import { ProjectDirectory, registerPlaceUsage } from '../project';
import { registerRiskAssessmentUsage } from '../risk-assessment';
import { toolboxTalk, toolboxTalkAttendee } from './toolbox-talk.schema';
import { mayViewTalk, toolboxTalkAccess } from './toolbox-talk.service';
import { registerDashboardSource } from '../../platform/dashboard';
import { registerCalendarSource } from '../../platform/calendar';
import { registerSearchSource } from '../../platform/search';
import { toolboxTalkCalendarSource } from './toolbox-talk-calendar';
import { toolboxTalkSearchSource } from './toolbox-talk-search';
import { toolboxTalkDashboardSource } from './toolbox-talk-dashboard';

// US-070: its list as an Excel file.
registerReport(toolboxTalkListExport);
// PLT-44: one source of global search.
registerSearchSource(toolboxTalkSearchSource);
// US-118: its entries in the calendar.
registerCalendarSource(toolboxTalkCalendarSource);
// PLT-46: its figures on the dashboards.
registerDashboardSource(toolboxTalkDashboardSource);

// T-39: a place used by any toolbox talk (cancelled included) can't be deleted.
registerPlaceUsage({
  module: 'toolbox_talk',
  async countRecordsUsing(db, placeId) {
    const rows = await db
      .select({ id: toolboxTalk.id })
      .from(toolboxTalk)
      .where(or(eq(toolboxTalk.areaId, placeId), eq(toolboxTalk.locationId, placeId), eq(toolboxTalk.workZoneId, placeId)))
      .limit(1)
      .all();
    return rows.length;
  },
});

// T-121: actions raised from a toolbox talk link back to it.
registerActionSource({
  module: 'toolbox_talk',
  async describe(db, companyId, talkId) {
    const row = await db
      .select()
      .from(toolboxTalk)
      .where(and(eq(toolboxTalk.companyId, companyId), eq(toolboxTalk.id, talkId)))
      .get();
    if (!row) return null;
    const project = await new ProjectDirectory(db).get(companyId, row.projectId);
    if (!project) return null;
    const title = (row.topicTitle.en ?? '').trim() || (row.topicTitle.ar ?? '');
    return {
      label: `${project.code}-TBT-${String(row.number).padStart(4, '0')} · ${title}`,
      href: `/projects/${project.id}/toolbox-talks/${row.id}`,
      projectId: project.id,
    };
  },
  // T-120: an action of a talk is visible to whoever may see the talk.
  async canView(db, principal, talkId) {
    const row = await db.select().from(toolboxTalk).where(eq(toolboxTalk.id, talkId)).get();
    if (!row) return false;
    const granted = await new PermissionResolver(db).projectPermissions(principal.userId, row.companyId, row.projectId);
    const attendees = await db.select().from(toolboxTalkAttendee).where(eq(toolboxTalkAttendee.talkId, talkId)).all();
    let attendeeId = attendees.find((a) => a.userId === principal.userId)?.id ?? null;
    if (!attendeeId && attendees.some((a) => a.workforceMemberId)) {
      const memberId = await new WorkforceUserLinks(db).memberOf(principal.userId, row.companyId);
      attendeeId = attendees.find((a) => memberId && a.workforceMemberId === memberId)?.id ?? null;
    }
    return mayViewTalk(toolboxTalkAccess(principal.userId, granted, row, attendeeId, false), row);
  },
});

// T-100: a talk keeps the revision it was briefed on; nothing changes when it is superseded.
registerRiskAssessmentUsage({ module: 'toolbox_talk' });

export { remindTalksTomorrow } from './due.job';
export { ToolboxTalkDirectory } from './toolbox-talk-directory';
export { projectToolboxTalkRoutes, toolboxTalkMeRoutes, toolboxTalkSettingsRoutes } from './toolbox-talk.routes';
export { toolboxTalk } from './toolbox-talk.schema';
