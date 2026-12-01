import {
  allowedPermitTransitions,
  checkAnswerIssue,
  effectivePermitStatus,
  emptyPermitTemplateContent,
  inActivationWindow,
  instantFromZoned,
  parsePermitNumber,
  permitReadiness,
  permitReference,
  permitTemplateIssues,
  permitTimeIssues,
  SEED_PERMIT_TEMPLATES,
  zonedDateTimeInput,
} from "@hse/shared";
import { describe, expect, it } from "vitest";

const HOUR = 3_600_000;
const facts = {
  editor: false,
  requester: false,
  personInCharge: false,
  manage: false,
  signer: false,
  approve: false,
  control: false,
  reviewStarted: false,
  cancelled: false,
  rejected: false,
  suspended: false,
  closureRequested: false,
};
const hotWork = SEED_PERMIT_TEMPLATES.find((s) => s.seedKey === "hot_work");
if (!hotWork) throw new Error("no hot work seed");

describe("O-210 seeds", () => {
  it("publishes six complete templates in both languages", () => {
    expect(SEED_PERMIT_TEMPLATES).toHaveLength(6);
    for (const seed of SEED_PERMIT_TEMPLATES)
      expect(permitTemplateIssues(seed.content)).toEqual([]);
  });
});

describe("O-232 template checks", () => {
  it("needs a step with roles, both languages and readings with min ≤ max", () => {
    const content = emptyPermitTemplateContent();
    expect(permitTemplateIssues(content)).toEqual([
      { path: "steps", message: "required" },
    ]);
    content.steps.push({ key: "s", name: { en: "Review", ar: "" }, roles: [] });
    content.stages.activation.push({
      key: "a",
      title: { en: "Before", ar: "قبل" },
      items: [
        {
          key: "gas",
          text: { en: "Gas", ar: "غاز" },
          kind: "reading",
          min: 10,
          max: 5,
        },
      ],
    });
    expect(permitTemplateIssues(content).map((i) => i.message)).toEqual(
      expect.arrayContaining(["required", "belowMin"]),
    );
    expect(
      permitTemplateIssues(content).some((i) => i.path === "steps.0.roles"),
    ).toBe(true);
    expect(
      permitTemplateIssues(content).some((i) => i.path === "steps.0.name.ar"),
    ).toBe(true);
  });
});

describe("T-108 readiness", () => {
  const now = Date.UTC(2026, 11, 2, 6);
  it("lists what a request is missing and is empty when complete", () => {
    const issues = permitReadiness({
      content: hotWork.content,
      stage: "request",
      answers: [],
      now,
      request: {
        areaId: null,
        description: "",
        personInChargeId: null,
        startsAt: null,
        endsAt: null,
        fieldValues: {},
        crewCount: 0,
        riskAssessmentCount: 0,
        filledSlots: [],
      },
    });
    expect(issues.map((i) => i.code)).toEqual(
      expect.arrayContaining([
        "place_missing",
        "description_missing",
        "person_in_charge_missing",
        "times_missing",
        "field_missing",
        "risk_assessment_missing",
        "crew_missing",
        "check_missing",
      ]),
    );
    const ready = permitReadiness({
      content: hotWork.content,
      stage: "request",
      answers: [{ key: "hw_fire_watch", note: "Ali" }],
      now,
      request: {
        areaId: "a",
        description: "Welding of handrail brackets",
        personInChargeId: "p",
        startsAt: now + HOUR,
        endsAt: now + 9 * HOUR,
        fieldValues: { hot_work_type: "welding" },
        crewCount: 2,
        riskAssessmentCount: 1,
        filledSlots: [],
      },
    });
    expect(ready).toEqual([]);
  });

  it("fails readings outside their limits and unconfirmed conditions at activation", () => {
    const answers = [
      { key: "hw_combustibles", answer: "yes" as const },
      { key: "hw_extinguisher", answer: "yes" as const },
      { key: "hw_fire_watch_present", answer: "yes" as const },
      { key: "hw_lel", reading: 12 },
      { key: "hw_screens", answer: "no" as const },
    ];
    const issues = permitReadiness({
      content: hotWork.content,
      stage: "activation",
      answers,
      now,
      conditionIds: ["c1"],
      confirmedConditionIds: [],
      crewBriefed: false,
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        { code: "reading_out_of_range", key: "hw_lel" },
        { code: "check_failed", key: "hw_screens" },
        { code: "condition_unconfirmed", key: "c1" },
        { code: "crew_not_briefed" },
      ]),
    );
    const recheck = permitReadiness({
      content: hotWork.content,
      stage: "revalidation",
      answers: [],
      now,
    });
    expect(recheck).toEqual([{ code: "check_missing", key: "hw_lel" }]);
  });

  it("treats N/A as failing unless the item allows it", () => {
    const item = {
      key: "x",
      text: { en: "X", ar: "س" },
      kind: "confirm" as const,
      mustBeYes: true,
    };
    expect(checkAnswerIssue(item, { key: "x", answer: "na" })).toBe(
      "check_failed",
    );
    expect(
      checkAnswerIssue(
        { ...item, naAllowed: true },
        { key: "x", answer: "na" },
      ),
    ).toBeNull();
    expect(
      checkAnswerIssue(
        { ...item, mustBeYes: false },
        { key: "x", answer: "no" },
      ),
    ).toBeNull();
  });
});

describe("T-105 workflow and T-107 expiry", () => {
  it("offers each step only to its actor", () => {
    expect(
      allowedPermitTransitions("draft", {
        ...facts,
        editor: true,
        requester: true,
      }),
    ).toEqual(["submit", "cancel"]);
    expect(
      allowedPermitTransitions("pending", {
        ...facts,
        signer: true,
        approve: true,
      }),
    ).toEqual(["request_changes", "reject", "approve_step"]);
    expect(
      allowedPermitTransitions("pending", {
        ...facts,
        requester: true,
        reviewStarted: true,
      }),
    ).toEqual(["cancel"]);
    expect(
      allowedPermitTransitions("approved", { ...facts, requester: true }),
    ).toEqual([]);
    expect(
      allowedPermitTransitions("approved", {
        ...facts,
        control: true,
        manage: true,
      }),
    ).toEqual(["activate", "cancel"]);
    expect(
      allowedPermitTransitions("active", { ...facts, control: true }),
    ).toEqual(["suspend", "extend", "close"]);
    expect(
      allowedPermitTransitions("active", {
        ...facts,
        control: true,
        suspended: true,
      }),
    ).toEqual(["resume", "close"]);
    expect(
      allowedPermitTransitions("active", { ...facts, personInCharge: true }),
    ).toEqual(["suspend", "request_closure"]);
    expect(
      allowedPermitTransitions("active", {
        ...facts,
        control: true,
        rejected: true,
      }),
    ).toEqual([]);
  });

  it("shows Approved and Active permits as Expired once the end passes", () => {
    const endsAt = 1_000;
    expect(effectivePermitStatus({ status: "active", endsAt }, 999)).toBe(
      "active",
    );
    expect(effectivePermitStatus({ status: "active", endsAt }, 1_000)).toBe(
      "expired",
    );
    expect(effectivePermitStatus({ status: "approved", endsAt }, 2_000)).toBe(
      "expired",
    );
    expect(effectivePermitStatus({ status: "closed", endsAt }, 2_000)).toBe(
      "closed",
    );
    expect(
      inActivationWindow(
        { startsAt: 60 * 60_000, endsAt: 2 * HOUR },
        44 * 60_000,
      ),
    ).toBe(false);
    expect(
      inActivationWindow(
        { startsAt: 60 * 60_000, endsAt: 2 * HOUR },
        45 * 60_000,
      ),
    ).toBe(true);
  });
});

describe("O-211 times, O-208 numbers, T-112 zones", () => {
  it("checks the window against the template maximum", () => {
    const now = Date.UTC(2026, 11, 2);
    expect(permitTimeIssues(now + HOUR, now + 14 * HOUR, 12, now)).toEqual([
      "too_long",
    ]);
    expect(permitTimeIssues(now + 2 * HOUR, now + HOUR, 12, now)).toEqual([
      "end_before_start",
    ]);
    expect(
      permitTimeIssues(
        now + 31 * 24 * HOUR,
        now + 32 * 24 * HOUR - 13 * HOUR,
        12,
        now,
      ),
    ).toEqual(["too_far_ahead"]);
    expect(permitTimeIssues(now - 2 * HOUR, now + HOUR, 12, now)).toEqual([
      "start_in_past",
    ]);
  });

  it("formats and parses numbers", () => {
    expect(permitReference("RMX-02", 14)).toBe("RMX-02-PTW-0014");
    expect(parsePermitNumber("RMX-02-PTW-0014")).toBe(14);
    expect(parsePermitNumber("ptw-7")).toBe(7);
  });

  it("turns wall-clock times in a zone into instants and back", () => {
    const at = instantFromZoned("2026-12-02T08:00", "Asia/Riyadh");
    expect(at).toBe(Date.UTC(2026, 11, 2, 5));
    expect(zonedDateTimeInput(at ?? 0, "Asia/Riyadh")).toBe("2026-12-02T08:00");
    expect(instantFromZoned("nonsense", "Asia/Riyadh")).toBeNull();
  });
});
