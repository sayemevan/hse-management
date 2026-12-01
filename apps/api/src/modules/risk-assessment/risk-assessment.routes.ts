import {
  commentListQuerySchema,
  commentRequestSchema,
  controlActionRequestSchema,
  copySourcesQuerySchema,
  createRiskAssessmentRequestSchema,
  hazardTypeRequestSchema,
  moveRequestSchema,
  myRiskAssessmentsQuerySchema,
  RISK_ASSESSMENT_LIMITS,
  reviewDateRequestSchema,
  riskAssessmentListQuerySchema,
  riskAssessmentTransitionRequestSchema,
  riskTeamRequestSchema,
  timelineQuerySchema,
  transferOwnerRequestSchema,
  updateRiskAssessmentRequestSchema,
  versionRequestSchema,
  worksheetRequestSchema,
} from "@hse/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { authenticate } from "../../core/auth/authenticate.middleware";
import type { AppEnv } from "../../core/context/app-context";
import type { TenantCompany } from "../../core/context/tenant";
import { NotFoundError, ValidationError } from "../../core/errors/app-error";
import { requestMeta } from "../../core/http/request-meta";
import { created, ok } from "../../core/http/response";
import { validate } from "../../core/http/validation";
import { createDatabase } from "../../database/client";
import { FILE_CATEGORIES } from "../../platform/file-storage";
import { permissionResolverFor, validateIdentitySession } from "../identity";
import {
  currentProject,
  ProjectDirectory,
  requireProjectPermission,
} from "../project";
import {
  RiskAssessmentContext,
  type RiskAssessmentProject,
} from "./risk-assessment-context";
import { RiskAssessmentService } from "./risk-assessment.service";
import { RiskAssessmentWorkflow } from "./risk-assessment-workflow";

const signedIn = authenticate(validateIdentitySession);
const onProject = requireProjectPermission("projects.view");
const idParam = z.object({ id: z.uuid() });
const raParam = z.object({ id: z.uuid(), assessmentId: z.uuid() });
const fileParam = raParam.extend({ fileId: z.uuid() });
const controlParam = raParam.extend({ controlId: z.uuid() });
const commentParam = raParam.extend({ commentId: z.uuid() });
const historyQuery = timelineQuerySchema.pick({ before: true });
const compareQuery = z.object({ with: z.uuid() });

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get("tenant");
  if (tenant.kind !== "company") throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): RiskAssessmentService {
  return new RiskAssessmentService(
    new RiskAssessmentContext({
      db: createDatabase(c.env.DB),
      meta: requestMeta(c),
      clock: Date.now,
      bucket: c.env.FILES,
      resolver: permissionResolverFor(c),
    }),
  );
}

function workflow(c: Context<AppEnv>): RiskAssessmentWorkflow {
  return new RiskAssessmentWorkflow(service(c));
}

/** `/api/v1/risk-assessment-settings` — hazard types (O-189). */
export const riskAssessmentSettingsRoutes = new Hono<AppEnv>()
  .get("/hazard-types", signedIn, async (c) =>
    ok(c, await service(c).hazardTypes.list(tenantOf(c), c.get("principal"))),
  )
  .post(
    "/hazard-types",
    signedIn,
    validate("json", hazardTypeRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).hazardTypes.create(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("json"),
        ),
      ),
  )
  .patch(
    "/hazard-types/:id",
    signedIn,
    validate("param", idParam),
    validate("json", hazardTypeRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).hazardTypes.update(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    "/hazard-types/:id/move",
    signedIn,
    validate("param", idParam),
    validate("json", moveRequestSchema),
    async (c) => {
      await service(c).hazardTypes.move(
        tenantOf(c),
        c.get("principal"),
        c.req.valid("param").id,
        c.req.valid("json").direction,
      );
      return c.body(null, 204);
    },
  )
  .post(
    "/hazard-types/:id/deactivate",
    signedIn,
    validate("param", idParam),
    async (c) =>
      ok(
        c,
        await service(c).hazardTypes.setActive(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          false,
        ),
      ),
  )
  .post(
    "/hazard-types/:id/reactivate",
    signedIn,
    validate("param", idParam),
    async (c) =>
      ok(
        c,
        await service(c).hazardTypes.setActive(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          true,
        ),
      ),
  );

const P = "/:id/risk-assessments/:assessmentId";

/** `/api/v1/projects/{id}/risk-assessments` — PLT-35, US-059 – US-063. */
export const projectRiskAssessmentRoutes = new Hono<AppEnv>()
  .get(
    "/:id/risk-assessments",
    signedIn,
    onProject,
    validate("query", riskAssessmentListQuerySchema),
    async (c) =>
      ok(
        c,
        await service(c).list(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("query"),
        ),
      ),
  )
  .get(
    "/:id/risk-assessments/copy-sources",
    signedIn,
    onProject,
    validate("query", copySourcesQuerySchema),
    async (c) =>
      ok(
        c,
        await service(c).copySources(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("query"),
        ),
      ),
  )
  .post(
    "/:id/risk-assessments",
    signedIn,
    onProject,
    validate("json", createRiskAssessmentRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).create(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("json"),
        ),
      ),
  )
  .get(P, signedIn, onProject, validate("param", raParam), async (c) =>
    ok(
      c,
      await service(c).detail(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        c.req.valid("param").assessmentId,
      ),
    ),
  )
  .patch(
    P,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", updateRiskAssessmentRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).updateHeader(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json"),
        ),
      ),
  )
  .put(
    `${P}/team`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", riskTeamRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).setTeam(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json"),
        ),
      ),
  )
  .put(
    `${P}/worksheet`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", worksheetRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).saveWorksheet(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    `${P}/rerate`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", versionRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).rerate(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json").version,
        ),
      ),
  )
  .post(
    `${P}/files`,
    signedIn,
    onProject,
    validate("param", raParam),
    async (c) => {
      const form = await c.req.formData().catch(() => null);
      const upload = form?.get("file");
      if (!(upload instanceof File))
        throw new ValidationError([{ path: "file", message: "required" }]);
      const captionValue = form?.get("caption");
      const caption =
        typeof captionValue === "string" && captionValue.trim() !== ""
          ? captionValue.trim().slice(0, RISK_ASSESSMENT_LIMITS.captionMax)
          : null;
      return created(
        c,
        await service(c).addFile(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          upload,
          caption,
        ),
      );
    },
  )
  .get(
    `${P}/files/:fileId`,
    signedIn,
    onProject,
    validate("param", fileParam),
    async (c) => {
      const { assessmentId, fileId } = c.req.valid("param");
      const opened = await service(c).openFile(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        assessmentId,
        fileId,
      );
      if (!opened) throw new NotFoundError();
      const download = c.req.query("download") === "true";
      const headers: Record<string, string> = {
        "Content-Type": opened.row.contentType,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${opened.row.fileName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": FILE_CATEGORIES.risk_assessment_file.cacheControl,
        ETag: opened.etag,
      };
      if (c.req.header("if-none-match") === opened.etag) {
        void opened.body.cancel();
        return c.body(null, 304, headers);
      }
      return c.body(opened.body, 200, {
        ...headers,
        "Content-Length": String(opened.row.sizeBytes),
      });
    },
  )
  .delete(
    `${P}/files/:fileId`,
    signedIn,
    onProject,
    validate("param", fileParam),
    async (c) => {
      const { assessmentId, fileId } = c.req.valid("param");
      await service(c).removeFile(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        assessmentId,
        fileId,
      );
      return c.body(null, 204);
    },
  )
  .post(
    `${P}/review-start`,
    signedIn,
    onProject,
    validate("param", raParam),
    async (c) => {
      await workflow(c).reviewStart(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        c.req.valid("param").assessmentId,
      );
      return c.body(null, 204);
    },
  )
  .post(
    `${P}/transitions`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", riskAssessmentTransitionRequestSchema),
    async (c) =>
      ok(
        c,
        await workflow(c).transition(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    `${P}/revisions`,
    signedIn,
    onProject,
    validate("param", raParam),
    async (c) =>
      created(
        c,
        await workflow(c).revise(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
        ),
      ),
  )
  .get(
    `${P}/revisions`,
    signedIn,
    onProject,
    validate("param", raParam),
    async (c) =>
      ok(
        c,
        await service(c).revisions(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
        ),
      ),
  )
  .get(
    `${P}/compare`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("query", compareQuery),
    async (c) =>
      ok(
        c,
        await service(c).compare(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("query").with,
        ),
      ),
  )
  .patch(
    `${P}/review-date`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", reviewDateRequestSchema),
    async (c) =>
      ok(
        c,
        await workflow(c).changeReviewDate(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json"),
        ),
      ),
  )
  .patch(
    `${P}/owner`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", transferOwnerRequestSchema),
    async (c) =>
      ok(
        c,
        await workflow(c).transferOwner(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    `${P}/controls/:controlId/actions`,
    signedIn,
    onProject,
    validate("param", controlParam),
    validate("json", controlActionRequestSchema),
    async (c) => {
      const { assessmentId, controlId } = c.req.valid("param");
      return created(
        c,
        await workflow(c).raiseControlAction(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          assessmentId,
          controlId,
          c.req.valid("json"),
        ),
      );
    },
  )
  .get(
    `${P}/history`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("query", historyQuery),
    async (c) =>
      ok(
        c,
        await service(c).history(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("query").before,
        ),
      ),
  )
  .get(
    `${P}/comments`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("query", commentListQuerySchema),
    async (c) =>
      ok(
        c,
        await service(c).comments(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("query").before,
        ),
      ),
  )
  .post(
    `${P}/comments`,
    signedIn,
    onProject,
    validate("param", raParam),
    validate("json", commentRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).addComment(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").assessmentId,
          c.req.valid("json").body,
        ),
      ),
  )
  .patch(
    `${P}/comments/:commentId`,
    signedIn,
    onProject,
    validate("param", commentParam),
    validate("json", commentRequestSchema),
    async (c) => {
      const { assessmentId, commentId } = c.req.valid("param");
      return ok(
        c,
        await service(c).editComment(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          assessmentId,
          commentId,
          c.req.valid("json").body,
        ),
      );
    },
  );

/** `/api/v1/me/risk-assessments` — My risk assessments (PLT-35). */
export const riskAssessmentMeRoutes = new Hono<AppEnv>().get(
  "/risk-assessments",
  signedIn,
  validate("query", myRiskAssessmentsQuerySchema),
  async (c) => {
    const tenant = tenantOf(c);
    const principal = c.get("principal");
    const db = createDatabase(c.env.DB);
    const resolver = permissionResolverFor(c);
    return ok(
      c,
      await service(c).mine(
        tenant,
        principal,
        c.req.valid("query"),
        async (ids) => {
          const access = await resolver.projectAccess(
            principal.userId,
            tenant.id,
            "projects.view",
          );
          const facts = await new ProjectDirectory(db).getMany(tenant.id, ids);
          const result = new Map<string, RiskAssessmentProject>();
          for (const [id, project] of facts) {
            if (project.status === "archived") continue;
            if (!access.allProjects && !access.projectIds.includes(id))
              continue;
            result.set(id, { id, code: project.code, status: project.status });
          }
          return result;
        },
      ),
    );
  },
);
