import { ErrorCode, type RiskReadinessIssue } from "@hse/shared";

import { AppError } from "../../core/errors/app-error";

export class HazardTypeNameTakenError extends AppError {
  constructor() {
    super(
      ErrorCode.LIST_ITEM_NAME_TAKEN,
      409,
      "This name is already in the list.",
    );
  }
}

export class HazardTypeInactiveError extends AppError {
  constructor(path: string) {
    super(
      ErrorCode.RISK_HAZARD_TYPE_INACTIVE,
      422,
      "This hazard type is no longer in use.",
      { params: { path } },
    );
  }
}

export class RiskAssessmentLockedError extends AppError {
  constructor(message = "This risk assessment can no longer be changed.") {
    super(ErrorCode.RISK_ASSESSMENT_LOCKED, 409, message);
  }
}

export class RiskAssessmentTransitionError extends AppError {
  constructor(status: string) {
    super(
      ErrorCode.RISK_ASSESSMENT_TRANSITION_NOT_ALLOWED,
      409,
      "This step is not possible now.",
      { params: { status } },
    );
  }
}

export class NotEditorError extends AppError {
  constructor() {
    super(
      ErrorCode.RISK_ASSESSMENT_NOT_EDITOR,
      403,
      "Only the owner, the team or a manager can change this assessment.",
    );
  }
}

export class RiskAssessmentIncompleteError extends AppError {
  constructor(issues: readonly RiskReadinessIssue[]) {
    super(
      ErrorCode.RISK_ASSESSMENT_INCOMPLETE,
      422,
      "The assessment is not complete.",
      {
        params: { count: issues.length },
        details: issues.map((issue) => ({
          path:
            [issue.stepId, issue.hazardId, issue.controlId]
              .filter(Boolean)
              .join(".") || "steps",
          message: issue.code,
        })),
      },
    );
  }
}

export class ResidualAboveInitialError extends AppError {
  constructor(hazardIds: readonly string[]) {
    super(
      ErrorCode.RISK_ASSESSMENT_RESIDUAL_ABOVE_INITIAL,
      422,
      "The residual risk can't be higher than the initial risk.",
      {
        details: hazardIds.map((path) => ({
          path,
          message: "residualAboveInitial",
        })),
      },
    );
  }
}

export class ResidualCriticalError extends AppError {
  constructor(hazardIds: readonly string[]) {
    super(
      ErrorCode.RISK_ASSESSMENT_RESIDUAL_CRITICAL,
      409,
      "An assessment with a Critical residual risk can't be approved.",
      {
        details: hazardIds.map((path) => ({
          path,
          message: "residualCritical",
        })),
      },
    );
  }
}

export class ApprovalNoteRequiredError extends AppError {
  constructor() {
    super(
      ErrorCode.RISK_ASSESSMENT_APPROVAL_NOTE_REQUIRED,
      422,
      "A note is required to approve a High residual risk.",
    );
  }
}

export class SelfApprovalError extends AppError {
  constructor() {
    super(
      ErrorCode.RISK_ASSESSMENT_SELF_APPROVAL,
      403,
      "The owner, the team and the submitter can't approve this assessment.",
    );
  }
}

export class RevisionOpenError extends AppError {
  constructor() {
    super(
      ErrorCode.RISK_ASSESSMENT_REVISION_OPEN,
      409,
      "This assessment already has a revision in progress.",
    );
  }
}

export class RiskAssessmentLimitError extends AppError {
  constructor(limit: string, max: number) {
    super(ErrorCode.RISK_ASSESSMENT_LIMIT, 422, "A limit was reached.", {
      params: { limit, max },
    });
  }
}

export class RiskAssessmentFileLimitError extends AppError {
  constructor(max: number) {
    super(
      ErrorCode.RISK_ASSESSMENT_FILE_LIMIT,
      409,
      "This assessment has the most files allowed.",
      { params: { max } },
    );
  }
}

export class ProjectNotAcceptingRecordsError extends AppError {
  constructor(status: string) {
    super(
      ErrorCode.PROJECT_NOT_ACCEPTING_RECORDS,
      409,
      "This project does not accept new records.",
      { params: { status } },
    );
  }
}
