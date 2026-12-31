import { and, eq, gt, inArray, lte } from "drizzle-orm";

import type { JobContext, JobResult, ScheduledJob } from "../../platform/jobs";
import { ReminderService } from "../../platform/reminders";
import { CompanyRepository } from "../company";
import { PermissionResolver } from "../identity";
import { ProjectDirectory } from "../project";
import { PermitContext } from "./permit-context";
import { permit, permitTemplate, permitTemplateVersion } from "./permit.schema";
import { PermitService } from "./permit.service";

const MINUTE_MS = 60_000;
/** The longest "expiring soon" notice a template can set (O-209). */
const NOTICE_MAX_MS = 240 * MINUTE_MS;
/** One run handles at most this many permits of each kind; the next run takes the rest. */
const BATCH = 200;

/**
 * T-107, O-220: every 15 minutes, Approved and Active permits past their end become Expired
 * (`expired_at` = the end), and Active permits within their template's notice time get one
 * "expiring" notice. Reads already treat them as expired between runs (`effectivePermitStatus`).
 */
export const permitExpiryJob: ScheduledJob = {
  name: "permits.expiry",
  async run({ db, env, logger, clock }: JobContext): Promise<JobResult> {
    const now = clock();
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const reminders = new ReminderService(db, env.JOBS, logger, clock);
    const resolver = new PermissionResolver(db, clock);
    const ctx = new PermitContext({
      db,
      meta: {
        requestId: "permit-expiry-job",
        ipAddress: null,
        userAgent: null,
      },
      clock,
      resolver,
    });
    const service = new PermitService(ctx);
    const projects = new Map<
      string,
      { id: string; code: string; status: string }
    >();
    const projectOf = async (companyId: string, projectId: string) => {
      if (!projects.has(projectId)) {
        const found = await new ProjectDirectory(db).get(companyId, projectId);
        if (found)
          projects.set(projectId, {
            id: found.id,
            code: found.code,
            status: found.status,
          });
      }
      return projects.get(projectId);
    };
    const operating = async (companyIds: readonly string[]) =>
      new Set(
        (
          await new CompanyRepository(db).findOperatingByIds([
            ...new Set(companyIds),
          ])
        ).map(({ id }) => id),
      );
    const controlHolders = (companyId: string, projectId: string) =>
      ctx.audience.projectPermissionHolders(
        companyId,
        projectId,
        "projects.permits.control",
        resolver,
      );

    // 1. Expire.
    const ended = await db
      .select({ row: permit, template: permitTemplate })
      .from(permit)
      .innerJoin(permitTemplate, eq(permitTemplate.id, permit.templateId))
      .where(
        and(
          inArray(permit.status, ["approved", "active"]),
          lte(permit.endsAt, new Date(now)),
        ),
      )
      .limit(BATCH)
      .all();
    const endedOperating = await operating(ended.map(({ row }) => row.companyId));
    for (const { row, template } of ended) {
      result.processed += 1;
      try {
        const project = await projectOf(row.companyId, row.projectId);
        if (!project || !row.endsAt) continue;
        const expiredAt = row.endsAt;
        const { updated, statements } = service.moved({ row }, null, {
          status: "expired",
          expiredAt,
        });
        const naming = { row: updated, project, template };
        const active = row.status === "active" && row.cancelledAt === null;
        statements.push(
          ...ctx.record(null, naming, {
            audit: "permit.expired",
            activity: "permit.expired",
            newValue: { endsAt: expiredAt.getTime(), from: row.status },
            draft: row.cancelledAt !== null,
            at: expiredAt.getTime(),
          }),
        );
        // T-179: the permit still expires, but a suspended company hears nothing.
        if (row.cancelledAt === null && endedOperating.has(row.companyId))
          statements.push(
            ...(await ctx.notify(
              "permit.expired",
              naming,
              null,
              [
                row.requesterId,
                ...(row.personInChargeId ? [row.personInChargeId] : []),
                ...(row.activatedBy ? [row.activatedBy] : []),
                ...(active
                  ? await controlHolders(row.companyId, row.projectId)
                  : []),
              ],
              service.canSee(updated),
            )),
          );
        const outcome = await reminders.sendOnce({
          key: `permit:${row.id}:expired:${String(expiredAt.getTime())}`,
          companyId: row.companyId,
          template: "permit.expired",
          emails: [],
          statements,
        });
        if (outcome === "sent") result.changed += 1;
      } catch (error) {
        result.failed += 1;
        logger.error("permit expiry failed", { error, permitId: row.id });
      }
    }

    // 2. Expiring soon (Active, not cancelled, within the template's notice time).
    const soon = await db
      .select({
        row: permit,
        template: permitTemplate,
        version: permitTemplateVersion,
      })
      .from(permit)
      .innerJoin(permitTemplate, eq(permitTemplate.id, permit.templateId))
      .innerJoin(
        permitTemplateVersion,
        eq(permitTemplateVersion.id, permit.templateVersionId),
      )
      .where(
        and(
          eq(permit.status, "active"),
          gt(permit.endsAt, new Date(now)),
          lte(permit.endsAt, new Date(now + NOTICE_MAX_MS)),
        ),
      )
      .limit(BATCH)
      .all();
    const soonOperating = await operating(soon.map(({ row }) => row.companyId));
    for (const { row, template, version } of soon) {
      if (!row.endsAt || row.cancelledAt !== null) continue;
      if (!soonOperating.has(row.companyId)) continue;
      if (
        row.endsAt.getTime() - now >
        version.content.validity.noticeMinutes * MINUTE_MS
      )
        continue;
      result.processed += 1;
      try {
        const project = await projectOf(row.companyId, row.projectId);
        if (!project || project.status === "archived") continue;
        const statements = await ctx.notify(
          "permit.expiring",
          { row, project, template },
          null,
          [
            row.requesterId,
            ...(row.personInChargeId ? [row.personInChargeId] : []),
            ...(row.activatedBy ? [row.activatedBy] : []),
          ],
          service.canSee(row),
        );
        if (statements.length === 0) continue;
        const outcome = await reminders.sendOnce({
          key: `permit:${row.id}:expiring:${String(row.endsAt.getTime())}`,
          companyId: row.companyId,
          template: "permit.expiring",
          emails: [],
          statements,
        });
        if (outcome === "sent") result.changed += 1;
      } catch (error) {
        result.failed += 1;
        logger.error("permit expiring notice failed", {
          error,
          permitId: row.id,
        });
      }
    }
    return result;
  },
};
