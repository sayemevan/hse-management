import { and, eq } from "drizzle-orm";

import type { Principal } from "../../core/auth/principal";
import type { Database } from "../../database/client";
import { PermissionResolver } from "../identity";
import { permit } from "./permit.schema";
import { mayViewPermit, permitAccess } from "./permit.service";

/** What other modules may know about permits (T-35): notification links today. */
export class PermitDirectory {
  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver = new PermissionResolver(db),
  ) {}

  /** The permit's project, if the principal may see it now (notification links, T-41). */
  async viewableProject(
    principal: Principal,
    companyId: string,
    permitId: string,
  ): Promise<string | null> {
    const row = await this.db
      .select()
      .from(permit)
      .where(and(eq(permit.companyId, companyId), eq(permit.id, permitId)))
      .get();
    if (!row) return null;
    const granted = await this.resolver.projectPermissions(
      principal.userId,
      companyId,
      row.projectId,
    );
    if (!granted.has("projects.view")) return null;
    return mayViewPermit(
      permitAccess(principal.userId, granted, row, false),
      row,
    )
      ? row.projectId
      : null;
  }
}
