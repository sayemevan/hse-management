import {
  addIsoDays,
  addIsoMonths,
  type HazardTypeListDto,
  type MyRiskAssessmentsPageDto,
  type RiskAssessmentCompareDto,
  type RiskAssessmentDto,
  type RiskAssessmentPageDto,
  type RiskAssessmentRevisionDto,
  type TimelinePageDto,
  zonedIsoDate,
} from "@hse/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadConfig } from "../../src/config/config";
import { Logger } from "../../src/core/logging/logger";
import { createDatabase } from "../../src/database/client";
import {
  RiskAssessmentDirectory,
  riskAssessmentReviewDueJob,
} from "../../src/modules/risk-assessment";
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

const DAY_MS = 24 * 60 * 60 * 1000;
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);
const today = () => zonedIsoDate(Date.now(), "Asia/Riyadh");
const uuid = () => crypto.randomUUID();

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
  | "client"
  | "auditor";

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
  auditor: Person;
  hazardTypes: HazardTypeListDto;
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
  const types = await admin.call<HazardTypeListDto>(
    "GET",
    "/risk-assessment-settings/hazard-types",
  );
  expect(types.status, JSON.stringify(types.body.error)).toBe(200);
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
    auditor: await member("auditor"),
    hazardTypes: types.body.data,
  };
}

function base(t: Team): string {
  return `/projects/${t.projectId}/risk-assessments`;
}

function hazardType(t: Team, index = 0): string {
  const found = t.hazardTypes.items[index];
  if (!found) throw new Error("no hazard type");
  return found.id;
}

async function create(
  t: Team,
  who: Person = t.engineer,
  overrides: Record<string, unknown> = {},
): Promise<RiskAssessmentDto> {
  const result = await who.client.call<RiskAssessmentDto>("POST", base(t), {
    body: {
      kind: "jsa",
      title: "Steel beam lifting — Building A level 3",
      scope: "Lifting and placing steel beams with a mobile crane on level 3.",
      ...overrides,
    },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data;
}

interface Rating {
  likelihood: number;
  consequence: number;
}

/** A complete worksheet: two steps, three hazards (one initial Critical), controls, residuals. */
function worksheet(
  t: Team,
  residual: { first?: Rating; second?: Rating } = {},
  responsibleUserId: string | null = null,
) {
  return [
    {
      id: uuid(),
      title: "Rig the beam",
      hazards: [
        {
          id: uuid(),
          hazardTypeId: hazardType(t, 5),
          description: "Sling failure drops the load",
          personsAtRisk: ["workers"],
          initial: { likelihood: 4, consequence: 5 },
          residual: residual.first ?? { likelihood: 2, consequence: 2 },
          controls: [
            {
              id: uuid(),
              level: "engineering",
              description: "Certified slings, inspected and tagged",
              status: "existing",
            },
            {
              id: uuid(),
              level: "administrative",
              description: "Pre-lift check by the rigging foreman",
              status: "additional",
              responsibleUserId,
              responsibleName: responsibleUserId ? null : "Rigging foreman",
              dueKind: "before_work",
            },
          ],
        },
      ],
    },
    {
      id: uuid(),
      title: "Land and unrig",
      hazards: [
        {
          id: uuid(),
          hazardTypeId: hazardType(t, 0),
          description: "Fall from the beam edge while unrigging",
          personsAtRisk: ["workers", "subcontractors"],
          initial: { likelihood: 3, consequence: 4 },
          residual: residual.second ?? { likelihood: 3, consequence: 4 },
          controls: [
            {
              id: uuid(),
              level: "ppe",
              description: "Full-body harness clipped to a static line",
              status: "existing",
            },
          ],
        },
        {
          id: uuid(),
          hazardTypeId: hazardType(t, 1),
          description: "Tools dropped onto the floor below",
          personsAtRisk: ["workers"],
          initial: { likelihood: 3, consequence: 3 },
          residual: { likelihood: 2, consequence: 2 },
          controls: [
            {
              id: uuid(),
              level: "engineering",
              description: "Tool lanyards and toe boards",
              status: "existing",
            },
          ],
        },
      ],
    },
  ];
}

async function save(
  t: Team,
  who: Person,
  ra: RiskAssessmentDto,
  steps: unknown[],
): Promise<RiskAssessmentDto> {
  const result = await who.client.call<RiskAssessmentDto>(
    "PUT",
    `${base(t)}/${ra.id}/worksheet`,
    { body: { version: ra.version, steps } },
  );
  expect(result.status, JSON.stringify(result.body.error)).toBe(200);
  return result.body.data;
}

async function move(
  who: Person,
  t: Team,
  id: string,
  body: Record<string, unknown>,
) {
  return who.client.call<RiskAssessmentDto>(
    "POST",
    `${base(t)}/${id}/transitions`,
    { body },
  );
}

async function submitted(
  t: Team,
  steps = worksheet(t),
): Promise<RiskAssessmentDto> {
  const ra = await save(t, t.engineer, await create(t), steps);
  const sent = await move(t.engineer, t, ra.id, {
    to: "submit",
    version: ra.version,
  });
  expect(sent.status, JSON.stringify(sent.body.error)).toBe(200);
  return sent.body.data;
}

async function approved(
  t: Team,
  note = "Harness and rescue plan accepted for the high residual.",
): Promise<RiskAssessmentDto> {
  const ra = await submitted(t);
  const done = await move(t.pm, t, ra.id, {
    to: "approve",
    version: ra.version,
    reviewDueOn: addIsoMonths(today(), 12),
    note,
  });
  expect(done.status, JSON.stringify(done.body.error)).toBe(200);
  return done.body.data;
}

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

describe("O-189 hazard types", () => {
  it("seeds 15 types, lets managers edit them and keeps names unique in both languages", async () => {
    const t = await team();
    expect(t.hazardTypes.items).toHaveLength(15);
    expect(t.hazardTypes.canManage).toBe(true);
    const workerView = await t.worker.client.call<HazardTypeListDto>(
      "GET",
      "/risk-assessment-settings/hazard-types",
    );
    expect(workerView.status).toBe(200);
    expect(workerView.body.data.canManage).toBe(false);
    const refused = await t.engineer.client.call(
      "POST",
      "/risk-assessment-settings/hazard-types",
      {
        body: { nameEn: "Radiation" },
      },
    );
    expect(refused.status).toBe(403);
    const added = await t.manager.client.call<{ id: string }>(
      "POST",
      "/risk-assessment-settings/hazard-types",
      { body: { nameEn: "Radiation", nameAr: "الإشعاع" } },
    );
    expect(added.status).toBe(201);
    const duplicate = await t.manager.client.call(
      "POST",
      "/risk-assessment-settings/hazard-types",
      { body: { nameEn: "fall from HEIGHT" } },
    );
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error?.code).toBe("LIST_ITEM_NAME_TAKEN");
  });
});

describe("US-059 create risk assessment", () => {
  it("gives a number and Rev 0, keeps drafts away from readers and refuses non-preparers", async () => {
    const t = await team();
    const ra = await create(t);
    expect(ra.reference).toBe(`${t.projectCode}-RA-0001 Rev 0`);
    expect(ra.status).toBe("draft");
    expect(ra.matrixVersion).toBe(1);
    expect(ra.access.editor).toBe(true);
    expect(ra.readiness.map((i) => i.code)).toEqual(["no_steps"]);
    // O-205: a Worker and a Client don't see drafts.
    expect(
      (await t.worker.client.call("GET", `${base(t)}/${ra.id}`)).status,
    ).toBe(404);
    const workerList = await t.worker.client.call<RiskAssessmentPageDto>(
      "GET",
      base(t),
    );
    expect(workerList.body.data.items).toHaveLength(0);
    expect(workerList.body.data.canPrepare).toBe(false);
    // Preparing needs .prepare.
    for (const who of [t.client, t.auditor, t.worker]) {
      const refused = await who.client.call("POST", base(t), {
        body: {
          kind: "jha",
          title: "Excavation works",
          scope: "Excavating the trench for the drain.",
        },
      });
      expect(refused.status).toBe(403);
    }
    const second = await create(t, t.supervisor, {
      kind: "general",
      title: "Night works",
    });
    expect(second.number).toBe(2);
  });

  it("sets the team with users, workforce members refused when not on the project, and names", async () => {
    const t = await team();
    const ra = await create(t);
    const teamResult = await t.engineer.client.call<RiskAssessmentDto>(
      "PUT",
      `${base(t)}/${ra.id}/team`,
      {
        body: {
          version: ra.version,
          members: [
            { userId: t.supervisor.id, role: "Rigging supervisor" },
            {
              name: "Ahmed Saleh",
              company: "ABC Cranes",
              role: "Crane operator",
            },
          ],
        },
      },
    );
    expect(teamResult.status, JSON.stringify(teamResult.body.error)).toBe(200);
    expect(teamResult.body.data.team.map((m) => m.name)).toContain(
      "Ahmed Saleh",
    );
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'risk_assessment.team_added' AND recipient_user_id = ?",
        t.supervisor.id,
      ),
    ).toBe(1);
    const stale = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/team`,
      {
        body: { version: ra.version, members: [] },
      },
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error?.code).toBe("CONFLICT");
    const outsider = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/team`,
      {
        body: {
          version: teamResult.body.data.version,
          members: [{ workforceMemberId: uuid() }],
        },
      },
    );
    expect(outsider.status).toBe(422);
    // The supervisor is on the team with .prepare: an editor.
    const asSupervisor = await t.supervisor.client.call<RiskAssessmentDto>(
      "GET",
      `${base(t)}/${ra.id}`,
    );
    expect(asSupervisor.body.data.access.editor).toBe(true);
    // A file attachment while Draft.
    const form = new FormData();
    form.append(
      "file",
      new File([PNG], "lift-plan.png", { type: "image/png" }),
    );
    const uploaded = await t.engineer.client.raw(
      "POST",
      `${base(t)}/${ra.id}/files`,
      { body: form },
    );
    expect(uploaded.status).toBe(201);
  });
});

describe("US-060 – US-062 worksheet", () => {
  it("saves steps, hazards, controls and ratings computed on the server", async () => {
    const t = await team();
    const ra = await save(t, t.engineer, await create(t), worksheet(t));
    expect(ra.steps).toHaveLength(2);
    const first = ra.steps[0]?.hazards[0];
    expect(first?.initial).toMatchObject({ score: 20, bandKey: "critical" });
    expect(first?.residual).toMatchObject({ score: 4, bandKey: "low" });
    expect(ra.highestInitial).toBe("critical");
    expect(ra.highestResidual).toBe("high");
    expect(ra.readiness).toEqual([]);
    expect(ra.version).toBe(2);
    // History counts the save; a Worker can't read it (draft).
    const history = await t.engineer.client.call<TimelinePageDto>(
      "GET",
      `${base(t)}/${ra.id}/history`,
    );
    expect(history.body.data.items.map((i) => i.action)).toContain(
      "risk_assessment.worksheet_saved",
    );
  });

  it("refuses a stale version, a residual above the initial, an inactive type and a missing responsible", async () => {
    const t = await team();
    const ra = await save(t, t.engineer, await create(t), worksheet(t));
    const stale = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/worksheet`,
      {
        body: { version: 1, steps: worksheet(t) },
      },
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error?.code).toBe("CONFLICT");
    const above = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/worksheet`,
      {
        body: {
          version: ra.version,
          steps: worksheet(t, { second: { likelihood: 4, consequence: 4 } }),
        },
      },
    );
    expect(above.status).toBe(422);
    expect(above.body.error?.code).toBe(
      "RISK_ASSESSMENT_RESIDUAL_ABOVE_INITIAL",
    );
    const deactivated = await t.admin.client.call(
      "POST",
      `/risk-assessment-settings/hazard-types/${hazardType(t, 14)}/deactivate`,
    );
    expect(deactivated.status).toBe(200);
    const steps = worksheet(t);
    const hazard = steps[1]?.hazards[1];
    if (hazard) hazard.hazardTypeId = hazardType(t, 14);
    const inactive = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/worksheet`,
      {
        body: { version: ra.version, steps },
      },
    );
    expect(inactive.status).toBe(422);
    expect(inactive.body.error?.code).toBe("RISK_HAZARD_TYPE_INACTIVE");
    // Saving is allowed incomplete; readiness says what's missing (T-97).
    const partial = worksheet(t);
    const control = partial[0]?.hazards[0]?.controls[1];
    if (control) control.responsibleName = null;
    const saved = await save(t, t.engineer, ra, partial);
    expect(saved.readiness.map((i) => i.code)).toEqual([
      "additional_without_responsible",
    ]);
    // A user outside the project can't edit.
    expect(
      (
        await t.worker.client.call("PUT", `${base(t)}/${ra.id}/worksheet`, {
          body: { version: saved.version, steps: [] },
        })
      ).status,
    ).toBe(404);
  });
});

describe("US-063 approve risk assessment", () => {
  it("refuses an incomplete submit, returns with a reason and approves with a review date", async () => {
    const t = await team();
    const ra = await create(t);
    const incomplete = await move(t.engineer, t, ra.id, {
      to: "submit",
      version: ra.version,
    });
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error?.code).toBe("RISK_ASSESSMENT_INCOMPLETE");
    const ready = await save(t, t.engineer, ra, worksheet(t));
    const sent = await move(t.engineer, t, ra.id, {
      to: "submit",
      version: ready.version,
    });
    expect(sent.status).toBe(200);
    expect(sent.body.data.status).toBe("submitted");
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'risk_assessment.submitted' AND recipient_user_id = ?",
        t.pm.id,
      ),
    ).toBe(1);
    // Locked for editors while submitted.
    const locked = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/worksheet`,
      {
        body: { version: sent.body.data.version, steps: worksheet(t) },
      },
    );
    expect(locked.body.error?.code).toBe("RISK_ASSESSMENT_LOCKED");
    // Under review: withdraw is no longer possible.
    expect(
      (await t.pm.client.call("POST", `${base(t)}/${ra.id}/review-start`))
        .status,
    ).toBe(204);
    const withdraw = await move(t.engineer, t, ra.id, { to: "withdraw" });
    expect(withdraw.body.error?.code).toBe(
      "RISK_ASSESSMENT_TRANSITION_NOT_ALLOWED",
    );
    const returned = await move(t.pm, t, ra.id, {
      to: "return",
      reason: "Add the exclusion zone to step 1",
    });
    expect(returned.status).toBe(200);
    expect(returned.body.data.status).toBe("draft");
    expect(returned.body.data.returnReason).toBe(
      "Add the exclusion zone to step 1",
    );
    const again = await move(t.engineer, t, ra.id, {
      to: "submit",
      version: returned.body.data.version,
    });
    expect(again.status).toBe(200);
    expect(again.body.data.returnReason).toBeNull();
    // High residual (12): a note is required; review date range (O-193).
    const noNote = await move(t.pm, t, ra.id, {
      to: "approve",
      version: again.body.data.version,
      reviewDueOn: addIsoMonths(today(), 12),
    });
    expect(noNote.status).toBe(422);
    expect(noNote.body.error?.code).toBe(
      "RISK_ASSESSMENT_APPROVAL_NOTE_REQUIRED",
    );
    const tooSoon = await move(t.pm, t, ra.id, {
      to: "approve",
      version: again.body.data.version,
      reviewDueOn: addIsoDays(today(), 10),
      note: "Accepted with the harness controls.",
    });
    expect(tooSoon.status).toBe(422);
    const done = await move(t.pm, t, ra.id, {
      to: "approve",
      version: again.body.data.version,
      reviewDueOn: addIsoMonths(today(), 12),
      note: "Accepted with the harness controls.",
    });
    expect(done.status, JSON.stringify(done.body.error)).toBe(200);
    expect(done.body.data.status).toBe("approved");
    expect(done.body.data.approvedBy?.id).toBe(t.pm.id);
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'risk_assessment.approved' AND recipient_user_id = ?",
        t.engineer.id,
      ),
    ).toBe(1);
  });

  it("refuses self-approval, a Critical residual and keeps approved revisions read-only", async () => {
    const t = await team();
    // The owner holds .approve (HSE Manager) but another approver (the PM) exists.
    const owned = await save(
      t,
      t.manager,
      await create(t, t.manager),
      worksheet(t),
    );
    const sent = await move(t.manager, t, owned.id, {
      to: "submit",
      version: owned.version,
    });
    expect(sent.status).toBe(200);
    const self = await move(t.manager, t, owned.id, {
      to: "approve",
      version: sent.body.data.version,
      reviewDueOn: addIsoMonths(today(), 12),
      note: "Accepted with the harness controls.",
    });
    expect(self.status).toBe(403);
    expect(self.body.error?.code).toBe("RISK_ASSESSMENT_SELF_APPROVAL");
    // Critical residual (4 × 5 = 20) can't be approved.
    const critical = await submitted(
      t,
      worksheet(t, { first: { likelihood: 4, consequence: 5 } }),
    );
    const refused = await move(t.pm, t, critical.id, {
      to: "approve",
      version: critical.version,
      reviewDueOn: addIsoMonths(today(), 12),
      note: "Accepted with the harness controls.",
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe("RISK_ASSESSMENT_RESIDUAL_CRITICAL");
    // Doc 23: approved assessments are read-only (routes and SQL).
    const ra = await approved(t);
    const edit = await t.engineer.client.call("PATCH", `${base(t)}/${ra.id}`, {
      body: { version: ra.version, title: "Changed after approval" },
    });
    expect(edit.body.error?.code).toBe("RISK_ASSESSMENT_LOCKED");
    await expect(
      harness.env.DB.prepare(
        "UPDATE risk_assessment SET title = 'x' WHERE id = ?",
      )
        .bind(ra.id)
        .run(),
    ).rejects.toThrow();
    await expect(
      harness.env.DB.prepare(
        "UPDATE risk_assessment_hazard SET description = 'x' WHERE assessment_id = ?",
      )
        .bind(ra.id)
        .run(),
    ).rejects.toThrow();
    await expect(
      harness.env.DB.prepare("DELETE FROM risk_assessment WHERE id = ?")
        .bind(ra.id)
        .run(),
    ).rejects.toThrow();
    // Comments are locked; a Worker reads the approved assessment.
    const comment = await t.engineer.client.call(
      "POST",
      `${base(t)}/${ra.id}/comments`,
      {
        body: { body: "Question after approval" },
      },
    );
    expect(comment.status).not.toBe(201);
    const asWorker = await t.worker.client.call<RiskAssessmentDto>(
      "GET",
      `${base(t)}/${ra.id}`,
    );
    expect(asWorker.status).toBe(200);
    expect(asWorker.body.data.steps).toHaveLength(2);
    expect(asWorker.body.data.canEdit).toBe(false);
  });

  it("lets one of two racing approvers win", async () => {
    const t = await team();
    const ra = await submitted(t);
    const body = {
      to: "approve",
      version: ra.version,
      reviewDueOn: addIsoMonths(today(), 12),
      note: "Accepted with the harness controls.",
    };
    const results = await Promise.all([
      move(t.pm, t, ra.id, body),
      move(t.manager, t, ra.id, body),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
  });

  it("revises: Rev 0 stays in force until Rev 1 is approved, then it is superseded", async () => {
    const t = await team();
    const rev0 = await approved(t);
    const revised = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `${base(t)}/${rev0.id}/revisions`,
    );
    expect(revised.status, JSON.stringify(revised.body.error)).toBe(201);
    const rev1 = revised.body.data;
    expect(rev1.reference).toBe(`${t.projectCode}-RA-0001 Rev 1`);
    expect(rev1.status).toBe("draft");
    expect(rev1.steps).toHaveLength(2);
    const second = await t.officer.client.call(
      "POST",
      `${base(t)}/${rev0.id}/revisions`,
    );
    expect(second.body.error?.code).toBe("RISK_ASSESSMENT_REVISION_OPEN");
    // The Worker still sees Rev 0 and not Rev 1.
    const workerList = await t.worker.client.call<RiskAssessmentPageDto>(
      "GET",
      base(t),
    );
    expect(workerList.body.data.items.map((i) => i.revision)).toEqual([0]);
    expect(
      (await t.worker.client.call("GET", `${base(t)}/${rev1.id}`)).status,
    ).toBe(404);
    const directory = new RiskAssessmentDirectory(
      createDatabase(harness.env.DB),
    );
    expect(await directory.isUsable(t.target.id, rev0.id, today())).toBe(true);
    // Change something, then submit without a change note → refused.
    const steps = rev1.steps.map((s) => ({
      id: s.id,
      title: s.title,
      hazards: s.hazards.map((h) => ({
        id: h.id,
        hazardTypeId: h.hazardTypeId,
        description: h.description,
        personsAtRisk: h.personsAtRisk,
        initial: h.initial
          ? {
              likelihood: h.initial.likelihood,
              consequence: h.initial.consequence,
            }
          : null,
        residual: h.residual
          ? {
              likelihood: h.residual.likelihood,
              consequence: h.residual.consequence,
            }
          : null,
        controls: h.controls.map((c) => ({
          id: c.id,
          level: c.level,
          description: c.description,
          status: c.status,
          responsibleUserId: c.responsibleUserId,
          responsibleName: c.responsibleName,
          dueKind: c.dueKind,
        })),
      })),
    }));
    const firstStep = steps[0];
    if (firstStep) firstStep.title = "Rig the beam with a mobile crane";
    const changed = await save(t, t.engineer, rev1, steps);
    const noNote = await move(t.engineer, t, rev1.id, {
      to: "submit",
      version: changed.version,
    });
    expect(noNote.status).toBe(422);
    const sent = await move(t.engineer, t, rev1.id, {
      to: "submit",
      version: changed.version,
      changeNote: "Crawler crane replaced by mobile crane",
    });
    expect(sent.status).toBe(200);
    const compare = await t.pm.client.call<RiskAssessmentCompareDto>(
      "GET",
      `${base(t)}/${rev1.id}/compare?with=${rev0.id}`,
    );
    expect(compare.status).toBe(200);
    expect(compare.body.data.rows).toEqual([
      expect.objectContaining({
        kind: "step",
        change: "changed",
        text: "Rig the beam with a mobile crane",
      }),
    ]);
    const done = await move(t.pm, t, rev1.id, {
      to: "approve",
      version: sent.body.data.version,
      reviewDueOn: addIsoMonths(today(), 12),
      note: "Accepted with the harness controls.",
    });
    expect(done.status, JSON.stringify(done.body.error)).toBe(200);
    const old = await t.worker.client.call<RiskAssessmentDto>(
      "GET",
      `${base(t)}/${rev0.id}`,
    );
    expect(old.body.data.status).toBe("superseded");
    expect(await directory.isUsable(t.target.id, rev0.id, today())).toBe(false);
    expect(await directory.isUsable(t.target.id, rev1.id, today())).toBe(true);
    const revisions = await t.worker.client.call<RiskAssessmentRevisionDto[]>(
      "GET",
      `${base(t)}/${rev1.id}/revisions`,
    );
    expect(revisions.body.data.map((r) => [r.revision, r.status])).toEqual([
      [1, "approved"],
      [0, "superseded"],
    ]);
  });

  it("raises an action from an additional control without changing the approved revision", async () => {
    const t = await team();
    const ra = await submitted(t, worksheet(t, {}, t.supervisor.id));
    const done = await move(t.pm, t, ra.id, {
      to: "approve",
      version: ra.version,
      reviewDueOn: addIsoMonths(today(), 12),
      note: "Accepted with the harness controls.",
    });
    const approvedRa = done.body.data;
    const additional = approvedRa.steps[0]?.hazards[0]?.controls[1];
    const existing = approvedRa.steps[0]?.hazards[0]?.controls[0];
    if (!additional || !existing) throw new Error("controls missing");
    const refused = await t.officer.client.call(
      "POST",
      `${base(t)}/${ra.id}/controls/${existing.id}/actions`,
      {
        body: {
          title: "Not for existing controls",
          ownerId: t.supervisor.id,
          dueOn: addIsoDays(today(), 3),
        },
      },
    );
    expect(refused.status).toBe(409);
    const raised = await t.officer.client.call<RiskAssessmentDto>(
      "POST",
      `${base(t)}/${ra.id}/controls/${additional.id}/actions`,
      {
        body: {
          title: "Pre-lift check by the rigging foreman",
          ownerId: t.supervisor.id,
          dueOn: addIsoDays(today(), 3),
        },
      },
    );
    expect(raised.status, JSON.stringify(raised.body.error)).toBe(201);
    const control = raised.body.data.steps[0]?.hazards[0]?.controls[1];
    expect(control?.actions).toHaveLength(1);
    expect(control?.actions[0]?.reference).toBe(`${t.projectCode}-ACT-0001`);
    expect(raised.body.data.version).toBe(approvedRa.version);
    expect(raised.body.data.status).toBe("approved");
    // The revision keeps showing the earlier action.
    const rev1 = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `${base(t)}/${ra.id}/revisions`,
    );
    expect(rev1.status).toBe(201);
  });
});

describe("O-195 matrix changes and O-194 copies", () => {
  it("rerates a draft when the matrix changes size, leaving approved ratings as they were", async () => {
    const t = await team();
    const approvedRa = await approved(t);
    const draft = await save(t, t.engineer, await create(t), worksheet(t));
    const reset = await t.admin.client.call("POST", "/risk-matrix/reset", {
      body: { size: 4 },
    });
    expect(reset.status, JSON.stringify(reset.body.error)).toBe(200);
    const outdated = await t.engineer.client.call<RiskAssessmentDto>(
      "GET",
      `${base(t)}/${draft.id}`,
    );
    expect(outdated.body.data.currentMatrixVersion).toBe(2);
    const rerated = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `${base(t)}/${draft.id}/rerate`,
      { body: { version: outdated.body.data.version } },
    );
    expect(rerated.status, JSON.stringify(rerated.body.error)).toBe(200);
    expect(rerated.body.data.matrixVersion).toBe(2);
    expect(rerated.body.data.steps[0]?.hazards[0]?.initial).toBeNull();
    expect(rerated.body.data.readiness.map((i) => i.code)).toContain(
      "hazard_without_initial",
    );
    const old = await t.engineer.client.call<RiskAssessmentDto>(
      "GET",
      `${base(t)}/${approvedRa.id}`,
    );
    expect(old.body.data.matrixVersion).toBe(1);
    expect(old.body.data.steps[0]?.hazards[0]?.initial).toMatchObject({
      score: 20,
      bandKey: "critical",
    });
  });

  it("copies an approved assessment into another project with a new number and no team", async () => {
    const t = await team();
    const source = await approved(t);
    const other = await createProject(t.admin.client);
    await giveProjectRole(t.engineer.id, t.target, other.id, "site_engineer");
    const copied = await t.engineer.client.call<RiskAssessmentDto>(
      "POST",
      `/projects/${other.id}/risk-assessments`,
      { body: { copyFrom: source.id } },
    );
    expect(copied.status, JSON.stringify(copied.body.error)).toBe(201);
    expect(copied.body.data.reference).toBe(`${other.code}-RA-0001 Rev 0`);
    expect(copied.body.data.status).toBe("draft");
    expect(copied.body.data.steps).toHaveLength(2);
    expect(copied.body.data.team).toEqual([]);
    expect(copied.body.data.steps[0]?.hazards[0]?.initial?.score).toBe(20);
    const draftCopy = await t.engineer.client.call(
      "POST",
      `/projects/${other.id}/risk-assessments`,
      {
        body: { copyFrom: copied.body.data.id },
      },
    );
    expect(draftCopy.status).toBe(404);
  });
});

describe("PLT-35 register, retire, cancel and the daily job", () => {
  it("counts, my tabs, retire, cancel and the review-due reminders", async () => {
    const t = await team();
    const ra = await approved(t);
    const other = await submitted(t);
    const page = await t.officer.client.call<RiskAssessmentPageDto>(
      "GET",
      base(t),
    );
    expect(page.body.data.counts).toMatchObject({
      approved: 1,
      awaitingApproval: 1,
      highResidual: 1,
    });
    const mine = await t.pm.client.call<MyRiskAssessmentsPageDto>(
      "GET",
      "/me/risk-assessments?tab=to_approve",
    );
    expect(mine.body.data.items.map((i) => i.id)).toEqual([other.id]);
    const myOwn = await t.engineer.client.call<MyRiskAssessmentsPageDto>(
      "GET",
      "/me/risk-assessments?tab=mine",
    );
    expect(myOwn.body.data.counts.mine).toBe(1);
    // Cancel the submitted one (manager), retire the approved one.
    const cancelled = await move(t.officer, t, other.id, {
      to: "cancel",
      reason: "Work method changed",
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.cancelled).toBe(true);
    // Review-due job: 30 days before the date, once.
    await harness.env.DB.prepare(
      "UPDATE risk_assessment SET review_due_on = ? WHERE id = ?",
    )
      .bind(addIsoDays(today(), 30), ra.id)
      .run();
    await riskAssessmentReviewDueJob.run(jobContext());
    await riskAssessmentReviewDueJob.run(jobContext());
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'risk_assessment.review_due' AND entity_id = ? AND recipient_user_id = ?",
        ra.id,
        t.engineer.id,
      ),
    ).toBe(1);
    const due = await t.engineer.client.call<MyRiskAssessmentsPageDto>(
      "GET",
      "/me/risk-assessments?tab=review_due",
    );
    expect(due.body.data.items.map((i) => i.id)).toEqual([ra.id]);
    // Review overdue → not usable.
    const later = Date.now() + 31 * DAY_MS;
    const directory = new RiskAssessmentDirectory(
      createDatabase(harness.env.DB),
    );
    expect(
      await directory.isUsable(
        t.target.id,
        ra.id,
        zonedIsoDate(later, "Asia/Riyadh"),
      ),
    ).toBe(false);
    const retired = await move(t.officer, t, ra.id, {
      to: "retire",
      reason: "Lifting completed",
    });
    expect(retired.status, JSON.stringify(retired.body.error)).toBe(200);
    expect(retired.body.data.retired).toBe(true);
    expect(await directory.isUsable(t.target.id, ra.id, today())).toBe(false);
    const after = await t.officer.client.call<RiskAssessmentPageDto>(
      "GET",
      base(t),
    );
    expect(after.body.data.items).toHaveLength(0);
    const all = await t.officer.client.call<RiskAssessmentPageDto>(
      "GET",
      `${base(t)}?all=true`,
    );
    expect(all.body.data.items).toHaveLength(2);
  });

  it("blocks writes when the company is read-only", async () => {
    const t = await team();
    const ra = await create(t);
    await makeReadOnly(t.target);
    const refused = await t.engineer.client.call("POST", base(t), {
      body: {
        kind: "jsa",
        title: "Steel erection",
        scope: "Erecting steel on level 4 of building A.",
      },
    });
    expect(refused.status).toBe(403);
    const save = await t.engineer.client.call(
      "PUT",
      `${base(t)}/${ra.id}/worksheet`,
      {
        body: { version: ra.version, steps: [] },
      },
    );
    expect(save.status).toBe(403);
  });
});
