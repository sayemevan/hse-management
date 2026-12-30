import { and, eq } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { Database } from '../../database/client';
import { PermissionResolver, WorkforceUserLinks } from '../identity';
import { toolboxTalk, toolboxTalkAttendee } from './toolbox-talk.schema';
import { mayViewTalk, toolboxTalkAccess } from './toolbox-talk.service';

/** What other modules may know about toolbox talks (T-35): notification links today. */
export class ToolboxTalkDirectory {
  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver = new PermissionResolver(db),
  ) {}

  /** The talk's project, if the principal may see it now (notification links, T-41). */
  async viewableProject(principal: Principal, companyId: string, talkId: string): Promise<string | null> {
    const row = await this.db
      .select()
      .from(toolboxTalk)
      .where(and(eq(toolboxTalk.companyId, companyId), eq(toolboxTalk.id, talkId)))
      .get();
    if (!row) return null;
    const granted = await this.resolver.projectPermissions(principal.userId, companyId, row.projectId);
    if (!granted.has('projects.view')) return null;
    const attendees = await this.db
      .select()
      .from(toolboxTalkAttendee)
      .where(eq(toolboxTalkAttendee.talkId, talkId))
      .all();
    let attendeeId = attendees.find((a) => a.userId === principal.userId)?.id ?? null;
    if (!attendeeId) {
      const memberId = await new WorkforceUserLinks(this.db).memberOf(principal.userId, companyId);
      attendeeId = memberId ? (attendees.find((a) => a.workforceMemberId === memberId)?.id ?? null) : null;
    }
    return mayViewTalk(toolboxTalkAccess(principal.userId, granted, row, attendeeId, false), row)
      ? row.projectId
      : null;
  }
}
