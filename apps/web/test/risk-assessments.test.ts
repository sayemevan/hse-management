import {
  addIsoMonths,
  allowedRiskAssessmentTransitions,
  defaultReviewDate,
  highestBand,
  onlyLowerOrderControls,
  parseRiskAssessmentNumber,
  reviewDateIssue,
  riskAssessmentReadiness,
  riskAssessmentReference,
} from "@hse/shared";
import { describe, expect, it } from "vitest";

const facts = {
  editor: false,
  owner: false,
  submitter: false,
  approver: false,
  manage: false,
  reviewStarted: false,
  cancelled: false,
  retired: false,
  openRevision: false,
};

describe("T-97 readiness", () => {
  it("lists what is missing and is empty for a complete worksheet", () => {
    expect(riskAssessmentReadiness({ steps: [] }).map((i) => i.code)).toEqual(["no_steps"]);
    const issues = riskAssessmentReadiness({
      steps: [
        { id: "s1", hazards: [] },
        {
          id: "s2",
          hazards: [
            {
              id: "h1",
              initial: { likelihood: 2, consequence: 3 },
              residual: { likelihood: 3, consequence: 3 },
              controls: [{ id: "c1", status: "additional", responsibleName: " " }],
            },
          ],
        },
      ],
    });
    expect(issues.map((i) => i.code)).toEqual([
      "step_without_hazards",
      "residual_above_initial",
      "additional_without_responsible",
    ]);
    expect(
      riskAssessmentReadiness({
        steps: [
          {
            id: "s",
            hazards: [
              {
                id: "h",
                initial: { likelihood: 4, consequence: 5 },
                residual: { likelihood: 2, consequence: 2 },
                controls: [{ id: "c", status: "existing" }],
              },
            ],
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("T-96 workflow", () => {
  it("offers each step only to its actor", () => {
    expect(allowedRiskAssessmentTransitions("draft", { ...facts, editor: true, owner: true })).toEqual([
      "submit",
      "cancel",
    ]);
    expect(allowedRiskAssessmentTransitions("submitted", { ...facts, submitter: true })).toEqual(["withdraw"]);
    expect(
      allowedRiskAssessmentTransitions("submitted", { ...facts, submitter: true, reviewStarted: true }),
    ).toEqual([]);
    expect(allowedRiskAssessmentTransitions("submitted", { ...facts, approver: true })).toEqual([
      "return",
      "approve",
    ]);
    expect(allowedRiskAssessmentTransitions("approved", { ...facts, manage: true })).toEqual(["retire"]);
    expect(
      allowedRiskAssessmentTransitions("approved", { ...facts, manage: true, openRevision: true }),
    ).toEqual([]);
    expect(allowedRiskAssessmentTransitions("draft", { ...facts, manage: true, cancelled: true })).toEqual([]);
  });
});

describe("O-186 numbers and O-193 review dates", () => {
  it("formats and parses numbers with revisions", () => {
    expect(riskAssessmentReference("RMX-02", 3, 1)).toBe("RMX-02-RA-0003 Rev 1");
    expect(parseRiskAssessmentNumber("RMX-02-RA-0003 Rev 1")).toBe(3);
    expect(parseRiskAssessmentNumber("ra-12")).toBe(12);
    expect(parseRiskAssessmentNumber("steel")).toBeNull();
  });

  it("adds months at month ends and checks the review window", () => {
    expect(addIsoMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addIsoMonths("2026-12-01", 12)).toBe("2027-12-01");
    expect(defaultReviewDate("2026-12-01")).toBe("2027-12-01");
    expect(reviewDateIssue("2026-12-01", "2026-12-20")).toBe("tooSoon");
    expect(reviewDateIssue("2026-12-01", "2030-01-01")).toBe("tooLate");
    expect(reviewDateIssue("2026-12-01", "2027-12-01")).toBeNull();
  });
});

describe("O-191 hints and bands", () => {
  it("flags High risk controlled only by administrative measures and PPE", () => {
    expect(onlyLowerOrderControls("high", [{ level: "ppe" }, { level: "administrative" }])).toBe(true);
    expect(onlyLowerOrderControls("high", [{ level: "engineering" }, { level: "ppe" }])).toBe(false);
    expect(onlyLowerOrderControls("medium", [{ level: "ppe" }])).toBe(false);
    expect(highestBand(["low", null, "high", "medium"])).toBe("high");
    expect(highestBand([])).toBeNull();
  });
});
