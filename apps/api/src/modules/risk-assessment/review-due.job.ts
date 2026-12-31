import {
  addIsoDays,
  daysBetween,
  RISK_ASSESSMENT_LIMITS,
  zonedIsoDate,
} from "@hse/shared";
import { and, eq, isNull, lte } from "drizzle-orm";

import type { JobContext, JobResult, ScheduledJob } from "../../platform/jobs";
import { ReminderService } from "../../platform/reminders";
import { CompanyRepository } from "../company";
import { PermissionResolver } from "../identity";
import { ProjectDirectory } from "../project";
import { RiskAssessmentContext } from "./risk-assessment-context";
import { riskAssessment } from "./risk-assessment.schema";
import { RiskAssessmentService } from "./risk-assessment.service";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A missed run still sends a reminder within this many days (as the other daily jobs). */
const LATE_DAYS = 2;

/**
 * PLT-35 § Review date job (O-193). For each approved revision in force, notifies its owner
 * and the project's `.manage` holders 30 days before the review date and on it, once each.
 */
export const riskAssessmentReviewDueJob: ScheduledJob = {
  name: "risk_assessments.review_due",
  async run({ db, env, logger, clock }: JobContext): Promise<JobResult> {
    const now = clock();
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const reminders = new ReminderService(db, env.JOBS, logger, clock);
    const resolver = new PermissionResolver(db, clock);
    const ctx = new RiskAssessmentContext({
      db,
      meta: {
        requestId: "risk-assessment-job",
        ipAddress: null,
        userAgent: null,
      },
      clock,
      resolver,
    });
    const service = new RiskAssessmentService(ctx);
    const horizon = zonedIsoDate(
      now + (RISK_ASSESSMENT_LIMITS.reviewReminderDays + 1) * DAY_MS,
      "UTC",
    );
    const due = await db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.status, "approved"),
          isNull(riskAssessment.retiredAt),
          lte(riskAssessment.reviewDueOn, horizon),
        ),
      )
      .all();
    const companies = await new CompanyRepository(db).findOperatingByIds([
      ...new Set(due.map((r) => r.companyId)),
    ]);
    for (const company of companies) {
      try {
        const today = zonedIsoDate(now, company.timeZone);
        const rows = due.filter((r) => r.companyId === company.id);
        const projects = await new ProjectDirectory(db).getMany(company.id, [
          ...new Set(rows.map((r) => r.projectId)),
        ]);
        for (const row of rows) {
          const dueOn = row.reviewDueOn;
          if (!dueOn) continue;
          const project = projects.get(row.projectId);
          if (!project || project.status === "archived") continue;
          // Two reminders: 30 days before, and on the date (each with a short catch-up window).
          const early = addIsoDays(
            dueOn,
            -RISK_ASSESSMENT_LIMITS.reviewReminderDays,
          );
          const marks = [
            { kind: "early", on: early },
            { kind: "due", on: dueOn },
          ].filter(
            (m) => m.on <= today && daysBetween(m.on, today) <= LATE_DAYS,
          );
          if (marks.length === 0) continue;
          // Only the latest mark (a missed early reminder is not sent after the due one).
          const mark = marks[marks.length - 1];
          if (!mark) continue;
          result.processed += 1;
          const team = await service.teamRows(row.id);
          const managers = await ctx.audience.projectPermissionHolders(
            company.id,
            project.id,
            "projects.risk_assessments.manage",
            resolver,
          );
          const statements = await ctx.notify(
            "risk_assessment.review_due",
            row,
            { id: project.id, code: project.code, status: project.status },
            null,
            [row.ownerId, ...managers],
            service.canSee({ row, team }),
            {
              reviewDueOn: dueOn,
              daysOverdue: mark.kind === "due" ? 0 : -daysBetween(today, dueOn),
            },
          );
          if (statements.length === 0) continue;
          const outcome = await reminders.sendOnce({
            key: `risk-assessment:${row.id}:review-${mark.kind}:${dueOn}`,
            companyId: company.id,
            template: "risk_assessment.review_due",
            emails: [],
            statements,
          });
          if (outcome === "sent") result.changed += 1;
        }
      } catch (error) {
        result.failed += 1;
        logger.error("risk assessment reminders failed", {
          error,
          companyId: company.id,
        });
      }
    }
    return result;
  },
};
