import {
  commentListQuerySchema,
  commentRequestSchema,
  createPermitRequestSchema,
  createPermitTemplateRequestSchema,
  myPermitsQuerySchema,
  PERMIT_OTHER_SLOT,
  permitActionRequestSchema,
  permitChecksRequestSchema,
  permitCrewRequestSchema,
  permitListQuerySchema,
  permitRiskAssessmentsRequestSchema,
  permitTemplateDraftRequestSchema,
  permitTransitionRequestSchema,
  publishPermitTemplateRequestSchema,
  timelineQuerySchema,
  updatePermitRequestSchema,
  updatePermitTemplateRequestSchema,
} from "@hse/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { authenticate } from "../../core/auth/authenticate.middleware";
import type { AppEnv } from "../../core/context/app-context";
import type { TenantCompany } from "../../core/context/tenant";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-error";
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
import { PermitContext, type PermitProject } from "./permit-context";
import { PermitService } from "./permit.service";
import { PermitWorkflow } from "./permit-workflow";

const signedIn = authenticate(validateIdentitySession);
const onProject = requireProjectPermission("projects.view");
const idParam = z.object({ id: z.uuid() });
const versionParam = idParam.extend({ versionId: z.uuid() });
const permitParam = z.object({ id: z.uuid(), permitId: z.uuid() });
const fileParam = permitParam.extend({ fileId: z.uuid() });
const commentParam = permitParam.extend({ commentId: z.uuid() });
const historyQuery = timelineQuerySchema.pick({ before: true });
const searchQuery = z.object({ search: z.string().trim().max(100).optional() });

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get("tenant");
  if (tenant.kind !== "company") throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): PermitService {
  return new PermitService(
    new PermitContext({
      db: createDatabase(c.env.DB),
      meta: requestMeta(c),
      clock: Date.now,
      bucket: c.env.FILES,
      resolver: permissionResolverFor(c),
    }),
  );
}

function workflow(c: Context<AppEnv>): PermitWorkflow {
  return new PermitWorkflow(service(c));
}

/** `/api/v1/permit-settings` — permit templates (US-047). */
export const permitSettingsRoutes = new Hono<AppEnv>()
  .get("/templates", signedIn, async (c) =>
    ok(c, await service(c).templates.list(tenantOf(c), c.get("principal"))),
  )
  .post(
    "/templates",
    signedIn,
    validate("json", createPermitTemplateRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).templates.create(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("json"),
        ),
      ),
  )
  .get("/templates/:id", signedIn, validate("param", idParam), async (c) =>
    ok(
      c,
      await service(c).templates.detail(
        tenantOf(c),
        c.get("principal"),
        c.req.valid("param").id,
      ),
    ),
  )
  .patch(
    "/templates/:id",
    signedIn,
    validate("param", idParam),
    validate("json", updatePermitTemplateRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).templates.update(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
      ),
  )
  .delete("/templates/:id", signedIn, validate("param", idParam), async (c) => {
    await service(c).templates.remove(
      tenantOf(c),
      c.get("principal"),
      c.req.valid("param").id,
    );
    return c.body(null, 204);
  })
  .post(
    "/templates/:id/draft",
    signedIn,
    validate("param", idParam),
    async (c) =>
      ok(
        c,
        await service(c).templates.openDraft(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
        ),
      ),
  )
  .put(
    "/templates/:id/draft",
    signedIn,
    validate("param", idParam),
    validate("json", permitTemplateDraftRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).templates.saveDraft(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
      ),
  )
  .delete(
    "/templates/:id/draft",
    signedIn,
    validate("param", idParam),
    async (c) =>
      ok(
        c,
        await service(c).templates.discardDraft(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
        ),
      ),
  )
  .post(
    "/templates/:id/publish",
    signedIn,
    validate("param", idParam),
    validate("json", publishPermitTemplateRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).templates.publish(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    "/templates/:id/duplicate",
    signedIn,
    validate("param", idParam),
    async (c) =>
      created(
        c,
        await service(c).templates.duplicate(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
        ),
      ),
  )
  .post(
    "/templates/:id/retire",
    signedIn,
    validate("param", idParam),
    async (c) =>
      ok(
        c,
        await service(c).templates.setStatus(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          "retired",
        ),
      ),
  )
  .post(
    "/templates/:id/reactivate",
    signedIn,
    validate("param", idParam),
    async (c) =>
      ok(
        c,
        await service(c).templates.setStatus(
          tenantOf(c),
          c.get("principal"),
          c.req.valid("param").id,
          "active",
        ),
      ),
  )
  .get(
    "/templates/:id/versions/:versionId",
    signedIn,
    validate("param", versionParam),
    async (c) => {
      const { id, versionId } = c.req.valid("param");
      return ok(
        c,
        await service(c).templates.version(
          tenantOf(c),
          c.get("principal"),
          id,
          versionId,
        ),
      );
    },
  );

const P = "/:id/permits/:permitId";

/** `/api/v1/projects/{id}/permits` — PLT-36, US-048 – US-052. */
export const projectPermitRoutes = new Hono<AppEnv>()
  .get("/:id/permit-templates", signedIn, onProject, async (c) => {
    const tenant = tenantOf(c);
    const granted = await permissionResolverFor(c).projectPermissions(
      c.get("principal").userId,
      tenant.id,
      currentProject(c).id,
    );
    if (
      !granted.has("projects.permits.request") &&
      !granted.has("projects.permits.manage")
    )
      throw new ForbiddenError();
    return ok(c, await service(c).templates.options(tenant.id));
  })
  .get(
    "/:id/permit-risk-assessments",
    signedIn,
    onProject,
    validate("query", searchQuery),
    async (c) =>
      ok(
        c,
        await service(c).riskAssessmentOptions(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("query").search,
        ),
      ),
  )
  .get(
    "/:id/permits",
    signedIn,
    onProject,
    validate("query", permitListQuerySchema),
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
  .get("/:id/permits/board", signedIn, onProject, async (c) =>
    ok(
      c,
      await service(c).board(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
      ),
    ),
  )
  .post(
    "/:id/permits",
    signedIn,
    onProject,
    validate("json", createPermitRequestSchema),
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
  .get(P, signedIn, onProject, validate("param", permitParam), async (c) =>
    ok(
      c,
      await service(c).detail(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        c.req.valid("param").permitId,
      ),
    ),
  )
  .patch(
    P,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", updatePermitRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).updateHeader(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("json"),
        ),
      ),
  )
  .put(
    `${P}/crew`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", permitCrewRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).setCrew(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("json"),
        ),
      ),
  )
  .put(
    `${P}/risk-assessments`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", permitRiskAssessmentsRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).setRiskAssessments(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("json"),
        ),
      ),
  )
  .put(
    `${P}/checks/request`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", permitChecksRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).saveRequestChecks(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    `${P}/files`,
    signedIn,
    onProject,
    validate("param", permitParam),
    async (c) => {
      const form = await c.req.formData().catch(() => null);
      const upload = form?.get("file");
      if (!(upload instanceof File))
        throw new ValidationError([{ path: "file", message: "required" }]);
      const slotValue = form?.get("slot");
      const slot =
        typeof slotValue === "string" && slotValue.trim() !== ""
          ? slotValue.trim().slice(0, 64)
          : PERMIT_OTHER_SLOT;
      return created(
        c,
        await service(c).addFile(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          upload,
          slot,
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
      const { permitId, fileId } = c.req.valid("param");
      const opened = await service(c).openFile(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        permitId,
        fileId,
      );
      if (!opened) throw new NotFoundError();
      const download = c.req.query("download") === "true";
      const headers: Record<string, string> = {
        "Content-Type": opened.row.contentType,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${opened.row.fileName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": FILE_CATEGORIES.permit_file.cacheControl,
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
      const { permitId, fileId } = c.req.valid("param");
      await service(c).removeFile(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        permitId,
        fileId,
      );
      return c.body(null, 204);
    },
  )
  .get(
    `${P}/nearby`,
    signedIn,
    onProject,
    validate("param", permitParam),
    async (c) =>
      ok(
        c,
        await service(c).nearby(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
        ),
      ),
  )
  .post(
    `${P}/review-start`,
    signedIn,
    onProject,
    validate("param", permitParam),
    async (c) => {
      await workflow(c).reviewStart(
        tenantOf(c),
        currentProject(c),
        c.get("principal"),
        c.req.valid("param").permitId,
      );
      return c.body(null, 204);
    },
  )
  .post(
    `${P}/transitions`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", permitTransitionRequestSchema),
    async (c) =>
      ok(
        c,
        await workflow(c).transition(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("json"),
        ),
      ),
  )
  .post(
    `${P}/actions`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", permitActionRequestSchema),
    async (c) =>
      created(
        c,
        await workflow(c).raiseAction(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("json"),
        ),
      ),
  )
  .get(
    `${P}/history`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("query", historyQuery),
    async (c) =>
      ok(
        c,
        await service(c).history(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("query").before,
        ),
      ),
  )
  .get(
    `${P}/comments`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("query", commentListQuerySchema),
    async (c) =>
      ok(
        c,
        await service(c).comments(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
          c.req.valid("query").before,
        ),
      ),
  )
  .post(
    `${P}/comments`,
    signedIn,
    onProject,
    validate("param", permitParam),
    validate("json", commentRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).addComment(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          c.req.valid("param").permitId,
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
      const { permitId, commentId } = c.req.valid("param");
      return ok(
        c,
        await service(c).editComment(
          tenantOf(c),
          currentProject(c),
          c.get("principal"),
          permitId,
          commentId,
          c.req.valid("json").body,
        ),
      );
    },
  );

/** `/api/v1/me/permits` — My permits (PLT-36). */
export const permitMeRoutes = new Hono<AppEnv>().get(
  "/permits",
  signedIn,
  validate("query", myPermitsQuerySchema),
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
          const result = new Map<string, PermitProject>();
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
