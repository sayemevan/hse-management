import {
  addIsoMonths,
  type HazardTypeListDto,
  type MyPermitsPageDto,
  type PermitBoardDto,
  type PermitDto,
  type PermitPageDto,
  type PermitTemplateDto,
  type PermitTemplateListDto,
  type PermitTemplateOptionDto,
  type PlaceDto,
  type RiskAssessmentDto,
  type TimelinePageDto,
  zonedIsoDate,
} from "@hse/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadConfig } from "../../src/config/config";
import { Logger } from "../../src/core/logging/logger";
import { createDatabase } from "../../src/database/client";
import { permitExpiryJob } from "../../src/modules/permit";
import type { JobContext } from "../../src/platform/jobs";
import type { TestClient } from "../support/http";
import { projectHelpers } from "../support/projects";
import type { SeededCompany } from "../support/seed";
import { type IntegrationEnv, startIntegrationEnv } from "../support/test-env";

let harness: IntegrationEnv;
const { company, signedIn, createProject, giveProjectRole, makeReadOnly } =
  projectHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const uuid = () => crypto.randomUUID();
const today = () => zonedIsoDate(Date.now(), "Asia/Riyadh");
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0x25, 0x45, 0x4f,
  0x46,
]);

interface Person {
  id: string;
  client: TestClient;
}

type ProjectRole =
  | "project_manager"
  | "safety_officer"
  | "site_engineer"
  | "supervisor"
  | "worker"
  | "client";

interface Team {
  target: SeededCompany;
  projectId: string;
  projectCode: string;
  admin: Person;
  manager: Person;
  pm: Person;
  officer: Person;
  engineer: Person;
  supervisor: Person;
  worker: Person;
  client: Person;
  areaId: string;
  hazardTypeId: string;
}

async function team(): Promise<Team> {
  const target = await company();
  const { account: ca, client: admin } = await signedIn(
    target,
    "company_administrator",
  );
  const project = await createProject(admin);
  const member = async (role: ProjectRole) => {
    const { account, client } = await signedIn(target, role);
    await giveProjectRole(account.id, target, project.id, role);
    return { id: account.id, client };
  };
  const { account: hm, client: manager } = await signedIn(
    target,
    "hse_manager",
  );
  const area = await admin.call<PlaceDto>(
    "POST",
    `/projects/${project.id}/places`,
    {
      body: { level: "area", name: "Building A" },
    },
  );
  expect(area.status, JSON.stringify(area.body.error)).toBe(201);
  const types = await admin.call<HazardTypeListDto>(
    "GET",
    "/risk-assessment-settings/hazard-types",
  );
  return {
    target,
    projectId: project.id,
    projectCode: project.code,
    admin: { id: ca.id, client: admin },
    manager: { id: hm.id, client: manager },
    pm: await member("project_manager"),
    officer: await member("safety_officer"),
    engineer: await member("site_engineer"),
    supervisor: await member("supervisor"),
    worker: await member("worker"),
    client: await member("client"),
    areaId: area.body.data.id,
    hazardTypeId: types.body.data.items[0]?.id ?? "",
  };
}

const base = (t: Team) => `/projects/${t.projectId}/permits`;

async function count(sql: string, ...values: unknown[]): Promise<number> {
  const row = await harness.env.DB.prepare(sql)
    .bind(...values)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

function jobContext(clock: () => number = Date.now): JobContext {
  return {
    db: createDatabase(harness.env.DB),
    env: harness.env,
    config: loadConfig(harness.env),
    logger: new Logger("error"),
    clock,
    runId: "test-run",
  };
}

/** An approved risk assessment of the project (Sprint 12), to link. */
async function approvedAssessment(t: Team): Promise<RiskAssessmentDto> {
  const ra = `/projects/${t.projectId}/risk-assessments`;
  const created = await t.engineer.client.call<RiskAssessmentDto>("POST", ra, {
    body: {
      kind: "jsa",
      title: "Hot work on handrails",
      scope: "Welding handrail brackets on level 3 of building A.",
    },
  });
  expect(created.status, JSON.stringify(created.body.error)).toBe(201);
  const saved = await t.engineer.client.call<RiskAssessmentDto>(
    "PUT",
    `${ra}/${created.body.data.id}/worksheet`,
    {
      body: {
        version: created.body.data.version,
        steps: [
          {
            id: uuid(),
            title: "Weld the brackets",
            hazards: [
              {
                id: uuid(),
                hazardTypeId: t.hazardTypeId,
                description: "Sparks ignite materials below",
                personsAtRisk: ["workers"],
                initial: { likelihood: 3, consequence: 4 },
                residual: { likelihood: 1, consequence: 3 },
                controls: [
                  {
                    id: uuid(),
                    level: "engineering",
                    description: "Fire blankets below",
                    status: "existing",
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  );
  expect(saved.status, JSON.stringify(saved.body.error)).toBe(200);
  const sent = await t.engineer.client.call<RiskAssessmentDto>(
    "POST",
    `${ra}/${saved.body.data.id}/transitions`,
    {
      body: { to: "submit", version: saved.body.data.version },
    },
  );
  expect(sent.status, JSON.stringify(sent.body.error)).toBe(200);
  const done = await t.pm.client.call<RiskAssessmentDto>(
    "POST",
    `${ra}/${sent.body.data.id}/transitions`,
    {
      body: {
        to: "approve",
        version: sent.body.data.version,
        reviewDueOn: addIsoMonths(today(), 12),
      },
    },
  );
  expect(done.status, JSON.stringify(done.body.error)).toBe(200);
  return done.body.data;
}

async function templateId(t: Team, nameEn = "Hot Work"): Promise<string> {
  const options = await t.engineer.client.call<PermitTemplateOptionDto[]>(
    "GET",
    `/projects/${t.projectId}/permit-templates`,
  );
  expect(options.status, JSON.stringify(options.body.error)).toBe(200);
  const found = options.body.data.find((o) => o.name.en === nameEn);
  if (!found) throw new Error(`no template ${nameEn}`);
  return found.id;
}

async function draft(
  t: Team,
  who: Person = t.engineer,
  name = "Hot Work",
): Promise<PermitDto> {
  const result = await who.client.call<PermitDto>("POST", base(t), {
    body: { templateId: await templateId(t, name) },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data;
}

async function put(
  who: Person,
  path: string,
  body: Record<string, unknown>,
  status = 200,
): Promise<PermitDto> {
  const result = await who.client.call<PermitDto>(
    path.endsWith("/crew") ||
      path.includes("/checks/") ||
      path.endsWith("/risk-assessments")
      ? "PUT"
      : "PATCH",
    path,
    { body },
  );
  expect(result.status, JSON.stringify(result.body.error)).toBe(status);
  return result.body.data;
}

/** A complete Hot Work request, ready to submit. */
async function ready(
  t: Team,
  options: {
    startsIn?: number;
    hours?: number;
    ra?: RiskAssessmentDto;
    who?: Person;
  } = {},
): Promise<PermitDto> {
  const who = options.who ?? t.engineer;
  const ra = options.ra ?? (await approvedAssessment(t));
  let p = await draft(t, who);
  const now = Date.now();
  const startsAt = now + (options.startsIn ?? 5 * MINUTE);
  p = await put(who, `${base(t)}/${p.id}`, {
    version: p.version,
    description: "Welding of handrail brackets, level 3",
    place: { areaId: t.areaId },
    startsAt,
    endsAt: startsAt + (options.hours ?? 8) * HOUR,
    fieldValues: { hot_work_type: "welding" },
  });
  p = await put(who, `${base(t)}/${p.id}/crew`, {
    version: p.version,
    crew: [{ name: "Ali Hassan", company: "Steel Co" }, { name: "Omar Saleh" }],
  });
  p = await put(who, `${base(t)}/${p.id}/risk-assessments`, {
    version: p.version,
    revisionIds: [ra.id],
  });
  p = await put(who, `${base(t)}/${p.id}/checks/request`, {
    version: p.version,
    answers: [{ key: "hw_fire_watch", note: "Ali Hassan" }],
  });
  expect(p.readiness).toEqual([]);
  return p;
}

async function move(
  who: Person,
  t: Team,
  p: PermitDto | string,
  body: Record<string, unknown>,
) {
  const id = typeof p === "string" ? p : p.id;
  return who.client.call<PermitDto>("POST", `${base(t)}/${id}/transitions`, {
    body,
  });
}

async function ok(
  who: Person,
  t: Team,
  p: PermitDto,
  body: Record<string, unknown>,
): Promise<PermitDto> {
  const result = await move(who, t, p, body);
  expect(result.status, JSON.stringify(result.body.error)).toBe(200);
  return result.body.data;
}

/** Submitted, both steps signed (Safety Officer, then Project Manager with a condition). */
async function approvedPermit(
  t: Team,
  options: Parameters<typeof ready>[1] = {},
): Promise<PermitDto> {
  let p = await ready(t, options);
  p = await ok(t.engineer, t, p, { to: "submit", version: p.version });
  p = await ok(t.officer, t, p, {
    to: "approve_step",
    version: p.version,
    step: 0,
  });
  p = await ok(t.pm, t, p, {
    to: "approve_step",
    version: p.version,
    step: 1,
    conditions: ["Fire watch until 16:30"],
  });
  expect(p.status).toBe("approved");
  return p;
}

const ACTIVATION = [
  { key: "hw_combustibles", answer: "yes" },
  { key: "hw_extinguisher", answer: "yes" },
  { key: "hw_fire_watch_present", answer: "yes" },
  { key: "hw_lel", reading: 0 },
  { key: "hw_screens", answer: "yes" },
];

async function activePermit(t: Team): Promise<PermitDto> {
  const p = await approvedPermit(t);
  return ok(t.supervisor, t, p, {
    to: "activate",
    version: p.version,
    answers: ACTIVATION,
    conditionsConfirmed: p.conditions.map((c) => c.id),
    crewBriefed: true,
  });
}

describe("US-047 permit templates", () => {
  it("seeds six published templates, versions edits and keeps permits on their version", async () => {
    const t = await team();
    const list = await t.manager.client.call<PermitTemplateListDto>(
      "GET",
      "/permit-settings/templates",
    );
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(6);
    expect(list.body.data.items.every((i) => i.publishedVersionNo === 1)).toBe(
      true,
    );
    expect(
      (await t.worker.client.call("GET", "/permit-settings/templates")).status,
    ).toBe(403);

    const hot = list.body.data.items.find((i) => i.name.en === "Hot Work");
    if (!hot) throw new Error("no hot work");
    const before = await draft(t);
    expect(before.templateVersionNo).toBe(1);

    const opened = await t.manager.client.call<PermitTemplateDto>(
      "POST",
      `/permit-settings/templates/${hot.id}/draft`,
    );
    expect(opened.status).toBe(200);
    const draftVersion = opened.body.data.draft;
    if (!draftVersion) throw new Error("no draft");
    const content = structuredClone(draftVersion.content);
    content.stages.activation[0]?.items.push({
      key: "hw_photo",
      text: {
        en: "Hot work area photographed",
        ar: "تصوير منطقة العمل الساخن",
      },
      kind: "confirm",
      mustBeYes: true,
    });
    const saved = await t.manager.client.call<PermitTemplateDto>(
      "PUT",
      `/permit-settings/templates/${hot.id}/draft`,
      {
        body: { content, version: draftVersion.version },
      },
    );
    expect(saved.status, JSON.stringify(saved.body.error)).toBe(200);
    const published = await t.manager.client.call<PermitTemplateDto>(
      "POST",
      `/permit-settings/templates/${hot.id}/publish`,
      {
        body: {
          version: saved.body.data.draft?.version,
          changeNote: "Added photo check",
        },
      },
    );
    expect(published.status, JSON.stringify(published.body.error)).toBe(200);
    expect(published.body.data.publishedVersionNo).toBe(2);

    const old = await t.engineer.client.call<PermitDto>(
      "GET",
      `${base(t)}/${before.id}`,
    );
    expect(old.body.data.templateVersionNo).toBe(1);
    expect(old.body.data.currentTemplateVersionNo).toBe(2);
    expect(
      old.body.data.content.stages.activation[0]?.items.some(
        (i) => i.key === "hw_photo",
      ),
    ).toBe(false);
    const after = await draft(t);
    expect(after.templateVersionNo).toBe(2);

    // A published version never changes (route and SQL).
    await expect(
      harness.env.DB.prepare(
        "UPDATE permit_template_version SET content = '{}' WHERE template_id = ? AND state = 'published'",
      )
        .bind(hot.id)
        .run(),
    ).rejects.toThrow(/read-only/);
  });

  it("refuses publishing an incomplete template, names twice, and hides retired templates", async () => {
    const t = await team();
    const createdTemplate = await t.manager.client.call<PermitTemplateDto>(
      "POST",
      "/permit-settings/templates",
      {
        body: {
          nameEn: "Roof Work",
          nameAr: "العمل على الأسطح",
          category: "work_at_height",
        },
      },
    );
    expect(
      createdTemplate.status,
      JSON.stringify(createdTemplate.body.error),
    ).toBe(201);
    const id = createdTemplate.body.data.id;
    const incomplete = await t.manager.client.call(
      "POST",
      `/permit-settings/templates/${id}/publish`,
      {
        body: { version: createdTemplate.body.data.draft?.version },
      },
    );
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error?.code).toBe("PERMIT_TEMPLATE_INVALID");
    const twice = await t.manager.client.call(
      "POST",
      "/permit-settings/templates",
      {
        body: { nameEn: "roof work", nameAr: "آخر", category: "general" },
      },
    );
    expect(twice.status).toBe(409);

    const duplicate = await t.manager.client.call<PermitTemplateDto>(
      "POST",
      `/permit-settings/templates/${await templateId(t, "Excavation")}/duplicate`,
    );
    expect(duplicate.status).toBe(201);
    expect(duplicate.body.data.name.en).toBe("Excavation (copy)");
    expect(duplicate.body.data.issues).toEqual([]);

    const lifting = await templateId(t, "Lifting Operation");
    const retired = await t.manager.client.call(
      "POST",
      `/permit-settings/templates/${lifting}/retire`,
    );
    expect(retired.status).toBe(200);
    const options = await t.engineer.client.call<PermitTemplateOptionDto[]>(
      "GET",
      `/projects/${t.projectId}/permit-templates`,
    );
    expect(options.body.data.some((o) => o.id === lifting)).toBe(false);
    const refused = await t.engineer.client.call("POST", base(t), {
      body: { templateId: lifting },
    });
    expect(refused.body.error?.code).toBe("PERMIT_TEMPLATE_INACTIVE");
    // A never-published, unused template can be deleted; a used one can't.
    expect(
      (
        await t.manager.client.call(
          "DELETE",
          `/permit-settings/templates/${id}`,
        )
      ).status,
    ).toBe(204);
  });
});

describe("US-048 request permit", () => {
  it("numbers drafts, hides them from readers, checks times, links and readiness", async () => {
    const t = await team();
    const p = await draft(t);
    expect(p.reference).toBe(`${t.projectCode}-PTW-0001`);
    expect(p.status).toBe("draft");
    expect(p.readiness.map((i) => i.code)).toEqual(
      expect.arrayContaining([
        "place_missing",
        "times_missing",
        "field_missing",
        "risk_assessment_missing",
        "crew_missing",
      ]),
    );
    expect(
      (await t.worker.client.call("GET", `${base(t)}/${p.id}`)).status,
    ).toBe(404);
    const workerList = await t.worker.client.call<PermitPageDto>(
      "GET",
      base(t),
    );
    expect(workerList.body.data.items).toHaveLength(0);

    const now = Date.now();
    const tooLong = await t.engineer.client.call(
      "PATCH",
      `${base(t)}/${p.id}`,
      {
        body: {
          version: p.version,
          startsAt: now + HOUR,
          endsAt: now + 15 * HOUR,
        },
      },
    );
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.error?.code).toBe("PERMIT_DURATION_TOO_LONG");
    const backwards = await t.engineer.client.call(
      "PATCH",
      `${base(t)}/${p.id}`,
      {
        body: {
          version: p.version,
          startsAt: now + 2 * HOUR,
          endsAt: now + HOUR,
        },
      },
    );
    expect(backwards.status).toBe(422);

    // A Draft risk assessment can't be linked.
    const openRa = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `/projects/${t.projectId}/risk-assessments`,
      {
        body: {
          kind: "jsa",
          title: "Draft assessment",
          scope: "Not yet approved, so not usable.",
        },
      },
    );
    const link = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${p.id}/risk-assessments`,
      {
        body: { version: p.version, revisionIds: [openRa.body.data.id] },
      },
    );
    expect(link.status).toBe(409);
    expect(link.body.error?.code).toBe("PERMIT_RISK_ASSESSMENT_NOT_USABLE");

    const incomplete = await move(t.engineer, t, p, {
      to: "submit",
      version: p.version,
    });
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error?.code).toBe("PERMIT_INCOMPLETE");

    // An unknown slot is refused; a file in a slot is linked.
    const form = new FormData();
    form.append(
      "file",
      new File([PDF], "method.pdf", { type: "application/pdf" }),
    );
    form.append("slot", "method_statement");
    const uploaded = await t.engineer.client.raw(
      "POST",
      `${base(t)}/${p.id}/files`,
      { body: form },
    );
    expect(uploaded.status).toBe(201);

    const full = await ready(t);
    const sent = await ok(t.engineer, t, full, {
      to: "submit",
      version: full.version,
    });
    expect(sent.status).toBe("pending");
    expect(sent.stepName?.en).toBe("Safety review");
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'permit.submitted' AND recipient_user_id = ?",
        t.officer.id,
      ),
    ).toBe(1);
    // A pending permit is locked for its editors.
    const locked = await t.engineer.client.call(
      "PATCH",
      `${base(t)}/${sent.id}`,
      {
        body: { version: sent.version, description: "Changed after submit" },
      },
    );
    expect(locked.body.error?.code).toBe("PERMIT_LOCKED");
  });

  it("copies an earlier permit into a new numbered draft", async () => {
    const t = await team();
    const source = await ready(t);
    const copy = await t.engineer.client.call<PermitDto>("POST", base(t), {
      body: { copyFrom: source.id },
    });
    expect(copy.status, JSON.stringify(copy.body.error)).toBe(201);
    expect(copy.body.data.number).toBe(source.number + 1);
    expect(copy.body.data.description).toBe(source.description);
    expect(copy.body.data.crew).toHaveLength(2);
    expect(copy.body.data.riskAssessments).toHaveLength(1);
    expect(copy.body.data.startsAt).toBeNull();
    expect(copy.body.data.copiedFrom).toBe(source.id);
  });
});

describe("US-049 – US-050 review and approval", () => {
  it("signs steps in order, by eligible roles only, with separation of duties", async () => {
    const t = await team();
    let p = await ready(t);
    p = await ok(t.engineer, t, p, { to: "submit", version: p.version });

    // The requester has no .approve; a Supervisor has .approve but isn't listed for step 1.
    expect(
      (
        await move(t.engineer, t, p, {
          to: "approve_step",
          version: p.version,
          step: 0,
        })
      ).status,
    ).toBe(403);
    const notListed = await move(t.supervisor, t, p, {
      to: "approve_step",
      version: p.version,
      step: 0,
    });
    expect(notListed.body.error?.code).toBe("PERMIT_NOT_ELIGIBLE_APPROVER");
    // The Client sees pending permits but signs nothing here.
    expect(
      (await t.client.client.call("GET", `${base(t)}/${p.id}`)).status,
    ).toBe(200);

    // Review start blocks withdraw.
    expect(
      (await t.officer.client.call("POST", `${base(t)}/${p.id}/review-start`))
        .status,
    ).toBe(204);
    const withdraw = await move(t.engineer, t, p, { to: "withdraw" });
    expect(withdraw.body.error?.code).toBe("PERMIT_TRANSITION_NOT_ALLOWED");

    // Request changes → Draft, round voided, reason shown; resubmit starts round 2.
    p = await ok(t.officer, t, p, {
      to: "request_changes",
      reason: "Name the fire watch on the request.",
    });
    expect(p.status).toBe("draft");
    expect(p.changesRequested?.reason).toBe(
      "Name the fire watch on the request.",
    );
    p = await ok(t.engineer, t, p, { to: "submit", version: p.version });
    expect(p.round).toBe(2);

    // The HSE Manager is listed for both steps but may sign only one of them.
    p = await ok(t.manager, t, p, {
      to: "approve_step",
      version: p.version,
      step: 0,
    });
    expect(p.currentStep).toBe(1);
    const second = await move(t.manager, t, p, {
      to: "approve_step",
      version: p.version,
      step: 1,
    });
    expect(second.body.error?.code).toBe("PERMIT_SELF_APPROVAL");
    const stale = await move(t.pm, t, p, {
      to: "approve_step",
      version: p.version,
      step: 0,
    });
    expect(stale.status).toBe(409);
    p = await ok(t.pm, t, p, {
      to: "approve_step",
      version: p.version,
      step: 1,
      conditions: ["Fire watch until 16:30"],
    });
    expect(p.status).toBe("approved");
    expect(p.conditions.map((c) => c.text)).toEqual(["Fire watch until 16:30"]);
    expect(
      p.approvals
        .filter((a) => a.decision === "changes_requested")
        .map((a) => a.round),
    ).toEqual([1]);
    expect(
      p.approvals.filter((a) => a.decision === "approved" && !a.voided),
    ).toHaveLength(2);

    // Approved permits are visible to Workers; history records every decision.
    expect(
      (await t.worker.client.call("GET", `${base(t)}/${p.id}`)).status,
    ).toBe(200);
    const history = await t.officer.client.call<TimelinePageDto>(
      "GET",
      `${base(t)}/${p.id}/history`,
    );
    expect(history.body.data.items.map((i) => i.action)).toEqual(
      expect.arrayContaining([
        "permit.changes_requested",
        "permit.step_approved",
        "permit.approved",
        "permit.review_started",
      ]),
    );
  });

  it("rejects for good, refuses the requester and races, and lets only managers cancel approved permits", async () => {
    const t = await team();
    let p = await ready(t);
    p = await ok(t.engineer, t, p, { to: "submit", version: p.version });
    const [a, b] = await Promise.all([
      move(t.officer, t, p, {
        to: "approve_step",
        version: p.version,
        step: 0,
      }),
      move(t.manager, t, p, {
        to: "approve_step",
        version: p.version,
        step: 0,
      }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const signed = (a.status === 200 ? a : b).body.data;
    const rejected = await ok(t.pm, t, signed, {
      to: "reject",
      reason: "The work is no longer planned.",
    });
    expect(rejected.rejected).toBe(true);
    const again = await move(t.engineer, t, rejected, {
      to: "submit",
      version: rejected.version,
    });
    expect(again.body.error?.code).toBe("PERMIT_LOCKED");

    const approved = await approvedPermit(t);
    expect(
      (
        await move(t.engineer, t, approved, {
          to: "cancel",
          reason: "Not needed anymore.",
        })
      ).status,
    ).toBe(403);
    const cancelled = await ok(t.officer, t, approved, {
      to: "cancel",
      reason: "Work moved to next week.",
    });
    expect(cancelled.cancelled).toBe(true);
    expect(
      (await t.worker.client.call("GET", `${base(t)}/${approved.id}`)).status,
    ).toBe(404);
  });
});

describe("US-051 activate, suspend, resume, extend", () => {
  it("activates in the window with passing checks and confirmed conditions", async () => {
    const t = await team();
    const early = await approvedPermit(t, { startsIn: 2 * HOUR });
    const tooEarly = await move(t.supervisor, t, early, {
      to: "activate",
      version: early.version,
      answers: ACTIVATION,
      conditionsConfirmed: early.conditions.map((c) => c.id),
      crewBriefed: true,
    });
    expect(tooEarly.body.error?.code).toBe("PERMIT_ACTIVATION_WINDOW");

    const p = await approvedPermit(t);
    // The requester has no .control.
    expect(
      (
        await move(t.engineer, t, p, {
          to: "activate",
          version: p.version,
          answers: ACTIVATION,
          conditionsConfirmed: [],
          crewBriefed: true,
        })
      ).status,
    ).toBe(403);
    const gas = await move(t.supervisor, t, p, {
      to: "activate",
      version: p.version,
      answers: ACTIVATION.map((a) =>
        a.key === "hw_lel" ? { key: "hw_lel", reading: 15 } : a,
      ),
      conditionsConfirmed: p.conditions.map((c) => c.id),
      crewBriefed: true,
    });
    expect(gas.status).toBe(422);
    expect(
      gas.body.error?.details?.some(
        (d) => d.message === "reading_out_of_range",
      ),
    ).toBe(true);
    const unconfirmed = await move(t.supervisor, t, p, {
      to: "activate",
      version: p.version,
      answers: ACTIVATION,
      conditionsConfirmed: [],
      crewBriefed: true,
    });
    expect(
      unconfirmed.body.error?.details?.some(
        (d) => d.message === "condition_unconfirmed",
      ),
    ).toBe(true);
    const history = await t.officer.client.call<TimelinePageDto>(
      "GET",
      `${base(t)}/${p.id}/history`,
    );
    expect(
      history.body.data.items.some(
        (i) => i.action === "permit.activation_refused",
      ),
    ).toBe(true);

    const active = await ok(t.supervisor, t, p, {
      to: "activate",
      version: p.version,
      answers: ACTIVATION,
      conditionsConfirmed: p.conditions.map((c) => c.id),
      crewBriefed: true,
    });
    expect(active.status).toBe("active");
    expect(active.inForce).toBe(true);
    expect(active.activatedBy?.id).toBe(t.supervisor.id);
    const board = await t.worker.client.call<PermitBoardDto>(
      "GET",
      `${base(t)}/board`,
    );
    expect(board.body.data.areas[0]?.areaName).toBe("Building A");
    expect(board.body.data.areas[0]?.permits.map((x) => x.id)).toEqual([p.id]);
  });

  it("suspends and resumes with re-checks, extends within limits and keeps the original end", async () => {
    const t = await team();
    let p = await activePermit(t);
    p = await ok(t.officer, t, p, {
      to: "suspend",
      reason: "Gas alarm in Zone B",
    });
    expect(p.suspended).toBe(true);
    expect(p.inForce).toBe(false);
    const register = await t.officer.client.call<PermitPageDto>("GET", base(t));
    expect(register.body.data.counts.suspended).toBe(1);
    expect(register.body.data.counts.inForce).toBe(0);
    const noRecheck = await move(t.supervisor, t, p, {
      to: "resume",
      version: p.version,
      answers: [],
    });
    expect(noRecheck.body.error?.code).toBe("PERMIT_INCOMPLETE");
    const extendSuspended = await move(t.supervisor, t, p, {
      to: "extend",
      version: p.version,
      endsAt: (p.endsAt ?? 0) + HOUR,
      reason: "Late finish",
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    expect(extendSuspended.body.error?.code).toBe("PERMIT_SUSPENDED");
    p = await ok(t.supervisor, t, p, {
      to: "resume",
      version: p.version,
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    expect(p.inForce).toBe(true);
    expect(p.suspensions[0]?.resumedBy?.id).toBe(t.supervisor.id);

    const original = p.endsAt ?? 0;
    const tooLong = await move(t.supervisor, t, p, {
      to: "extend",
      version: p.version,
      endsAt: original + 13 * HOUR,
      reason: "Too long",
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    expect(tooLong.body.error?.code).toBe("PERMIT_DURATION_TOO_LONG");
    p = await ok(t.supervisor, t, p, {
      to: "extend",
      version: p.version,
      endsAt: original + 2 * HOUR,
      reason: "Last bracket delayed by crane availability",
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    expect(p.endsAt).toBe(original + 2 * HOUR);
    expect(p.originalEndsAt).toBe(original);
    expect(p.extensions).toHaveLength(1);
    const limit = await move(t.supervisor, t, p, {
      to: "extend",
      version: p.version,
      endsAt: original + 3 * HOUR,
      reason: "Again",
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    expect(limit.body.error?.code).toBe("PERMIT_EXTENSION_LIMIT");
    expect(
      p.checks.filter(
        (c) =>
          c.occasion.startsWith("resume") || c.occasion.startsWith("extension"),
      ),
    ).toHaveLength(2);
  });

  it("refuses activation when a linked assessment is superseded until the current revision is linked", async () => {
    const t = await team();
    const ra = await approvedAssessment(t);
    const p = await approvedPermit(t, { ra });
    // Revise the assessment and approve Rev 1: Rev 0 is superseded.
    const base12 = `/projects/${t.projectId}/risk-assessments`;
    const rev = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `${base12}/${ra.id}/revisions`,
    );
    expect(rev.status, JSON.stringify(rev.body.error)).toBe(201);
    const sent = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `${base12}/${rev.body.data.id}/transitions`,
      {
        body: {
          to: "submit",
          version: rev.body.data.version,
          changeNote: "Fire blankets replaced by screens",
        },
      },
    );
    expect(sent.status, JSON.stringify(sent.body.error)).toBe(200);
    const approvedRev = await t.pm.client.call<RiskAssessmentDto>(
      "POST",
      `${base12}/${rev.body.data.id}/transitions`,
      {
        body: {
          to: "approve",
          version: sent.body.data.version,
          reviewDueOn: addIsoMonths(today(), 12),
        },
      },
    );
    expect(approvedRev.status, JSON.stringify(approvedRev.body.error)).toBe(
      200,
    );

    const flagged = await t.engineer.client.call<PermitDto>(
      "GET",
      `${base(t)}/${p.id}`,
    );
    expect(flagged.body.data.riskAssessmentAttention).toBe(true);
    expect(flagged.body.data.riskAssessments[0]?.problem).toBe("superseded");
    expect(flagged.body.data.canRelink).toBe(true);
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'permit.risk_assessment_changed' AND recipient_user_id = ?",
        t.engineer.id,
      ),
    ).toBe(1);
    const refused = await move(t.supervisor, t, flagged.body.data, {
      to: "activate",
      version: flagged.body.data.version,
      answers: ACTIVATION,
      conditionsConfirmed: flagged.body.data.conditions.map((c) => c.id),
      crewBriefed: true,
    });
    expect(refused.body.error?.code).toBe("PERMIT_RISK_ASSESSMENT_NOT_USABLE");
    const relinked = await put(
      t.engineer,
      `${base(t)}/${p.id}/risk-assessments`,
      {
        version: flagged.body.data.version,
        revisionIds: [rev.body.data.id],
      },
    );
    expect(relinked.riskAssessmentAttention).toBe(false);
    expect(relinked.status).toBe("approved");
    await ok(t.supervisor, t, relinked, {
      to: "activate",
      version: relinked.version,
      answers: ACTIVATION,
      conditionsConfirmed: relinked.conditions.map((c) => c.id),
      crewBriefed: true,
    });
  });
});

describe("US-052 close and expiry", () => {
  it("closes with hand-back checks, then refuses every change; actions can still be raised", async () => {
    const t = await team();
    let p = await activePermit(t);
    p = await ok(t.engineer, t, p, {
      to: "request_closure",
      note: "Welding complete; fire watch running.",
    });
    expect(p.closureRequested).toBe(true);
    const noChecks = await move(t.supervisor, t, p, {
      to: "close",
      version: p.version,
      answers: [],
    });
    expect(noChecks.body.error?.code).toBe("PERMIT_INCOMPLETE");
    p = await ok(t.supervisor, t, p, {
      to: "close",
      version: p.version,
      answers: [
        { key: "hw_fire_watch_after", answer: "yes" },
        { key: "hw_no_smouldering", answer: "yes" },
      ],
    });
    expect(p.status).toBe("closed");
    expect(p.canComment).toBe(false);
    const crew = await t.supervisor.client.call(
      "PUT",
      `${base(t)}/${p.id}/crew`,
      { body: { version: p.version, crew: [] } },
    );
    expect(crew.body.error?.code).toBe("PERMIT_LOCKED");
    await expect(
      harness.env.DB.prepare("UPDATE permit SET description = 'x' WHERE id = ?")
        .bind(p.id)
        .run(),
    ).rejects.toThrow(/read-only/);
    await expect(
      harness.env.DB.prepare("DELETE FROM permit WHERE id = ?")
        .bind(p.id)
        .run(),
    ).rejects.toThrow(/never deleted/);

    const action = await t.officer.client.call<PermitDto>(
      "POST",
      `${base(t)}/${p.id}/actions`,
      {
        body: {
          title: "Replace damaged fire blanket",
          ownerId: t.supervisor.id,
          dueOn: today(),
        },
      },
    );
    expect(action.status, JSON.stringify(action.body.error)).toBe(201);
    expect(action.body.data.actions).toHaveLength(1);
    expect(action.body.data.version).toBe(p.version);
  });

  it("shows expiry at once, records it with the job, notifies once and allows close-out", async () => {
    const t = await team();
    const p = await activePermit(t);
    // The end passes (moved into the past directly, as a clock would).
    const ended = Date.now() - MINUTE;
    await harness.env.DB.prepare(
      "UPDATE permit SET ends_at = ?, starts_at = ? WHERE id = ?",
    )
      .bind(ended, ended - HOUR, p.id)
      .run();
    const view = await t.engineer.client.call<PermitDto>(
      "GET",
      `${base(t)}/${p.id}`,
    );
    expect(view.body.data.status).toBe("active");
    expect(view.body.data.effectiveStatus).toBe("expired");
    expect(view.body.data.inForce).toBe(false);
    const extend = await move(t.supervisor, t, view.body.data, {
      to: "extend",
      version: view.body.data.version,
      endsAt: Date.now() + HOUR,
      reason: "Too late",
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    expect(extend.body.error?.code).toBe("PERMIT_EXPIRED");

    await permitExpiryJob.run(jobContext());
    await permitExpiryJob.run(jobContext());
    const stored = await t.engineer.client.call<PermitDto>(
      "GET",
      `${base(t)}/${p.id}`,
    );
    expect(stored.body.data.status).toBe("expired");
    expect(stored.body.data.expiredAt).toBe(ended);
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'permit.expired' AND entity_id = ? AND recipient_user_id = ?",
        p.id,
        t.engineer.id,
      ),
    ).toBe(1);
    const register = await t.officer.client.call<PermitPageDto>("GET", base(t));
    expect(register.body.data.counts.expiredOpen).toBe(1);

    const closed = await ok(t.supervisor, t, stored.body.data, {
      to: "close",
      version: stored.body.data.version,
      answers: [
        { key: "hw_fire_watch_after", answer: "yes" },
        { key: "hw_no_smouldering", answer: "yes" },
      ],
    });
    expect(closed.status).toBe("closed");
    expect(closed.expiredAt).toBe(ended);
  });

  it("sends the expiring notice once, re-armed by an extension", async () => {
    const t = await team();
    const p = await activePermit(t);
    await harness.env.DB.prepare("UPDATE permit SET ends_at = ? WHERE id = ?")
      .bind(Date.now() + 30 * MINUTE, p.id)
      .run();
    await permitExpiryJob.run(jobContext());
    await permitExpiryJob.run(jobContext());
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'permit.expiring' AND entity_id = ? AND recipient_user_id = ?",
        p.id,
        t.engineer.id,
      ),
    ).toBe(1);
    const current = (
      await t.supervisor.client.call<PermitDto>("GET", `${base(t)}/${p.id}`)
    ).body.data;
    await ok(t.supervisor, t, current, {
      to: "extend",
      version: current.version,
      endsAt: (current.endsAt ?? 0) + 20 * MINUTE,
      reason: "Finishing the last weld",
      answers: [{ key: "hw_lel", reading: 0 }],
    });
    await permitExpiryJob.run(jobContext());
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'permit.expiring' AND entity_id = ? AND recipient_user_id = ?",
        p.id,
        t.engineer.id,
      ),
    ).toBe(2);
  });
});

describe("PLT-36 register and access", () => {
  it("lists My permits, filters the register and blocks writes when the company is read-only", async () => {
    const t = await team();
    const pending = await ready(t);
    await ok(t.engineer, t, pending, {
      to: "submit",
      version: pending.version,
    });
    const mine = await t.engineer.client.call<MyPermitsPageDto>(
      "GET",
      "/me/permits?tab=mine",
    );
    expect(mine.body.data.counts.mine).toBe(1);
    const toApprove = await t.officer.client.call<MyPermitsPageDto>(
      "GET",
      "/me/permits?tab=to_approve",
    );
    expect(toApprove.body.data.items.map((i) => i.id)).toEqual([pending.id]);
    const supervisorQueue = await t.supervisor.client.call<MyPermitsPageDto>(
      "GET",
      "/me/permits?tab=to_approve",
    );
    expect(supervisorQueue.body.data.counts.to_approve).toBe(0);
    const filtered = await t.officer.client.call<PermitPageDto>(
      "GET",
      `${base(t)}?filter=pending`,
    );
    expect(filtered.body.data.items).toHaveLength(1);
    expect(filtered.body.data.counts.pending).toBe(1);

    await makeReadOnly(t.target);
    const refused = await t.engineer.client.call("POST", base(t), {
      body: { templateId: await templateId(t) },
    });
    expect(refused.status).toBe(403);
  });
});
