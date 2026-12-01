import {
  ErrorCode,
  type PermitReadinessIssue,
  type PermitTemplateIssue,
} from "@hse/shared";

import { AppError } from "../../core/errors/app-error";

export class PermitLockedError extends AppError {
  constructor(message = "This permit can no longer be changed.") {
    super(ErrorCode.PERMIT_LOCKED, 409, message);
  }
}

export class PermitTransitionError extends AppError {
  constructor(status: string) {
    super(
      ErrorCode.PERMIT_TRANSITION_NOT_ALLOWED,
      409,
      "This step is not possible now.",
      { params: { status } },
    );
  }
}

export class PermitNotEditorError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_NOT_EDITOR,
      403,
      "Only the requester, the person in charge or a manager can change this permit.",
    );
  }
}

export class PermitIncompleteError extends AppError {
  constructor(issues: readonly PermitReadinessIssue[]) {
    super(ErrorCode.PERMIT_INCOMPLETE, 422, "The permit is not complete.", {
      params: { count: issues.length },
      details: issues.map((issue) => ({
        path: issue.key ?? issue.code,
        message: issue.code,
      })),
    });
  }
}

export class PermitDurationError extends AppError {
  constructor(maxHours: number) {
    super(
      ErrorCode.PERMIT_DURATION_TOO_LONG,
      422,
      "The permit runs longer than its type allows.",
      {
        params: { max: maxHours },
      },
    );
  }
}

export class PermitNotEligibleApproverError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_NOT_ELIGIBLE_APPROVER,
      403,
      "Your role is not listed for this approval step.",
    );
  }
}

export class PermitSelfApprovalError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_SELF_APPROVAL,
      403,
      "The requester, the person in charge and the signer of another step cannot sign this step.",
    );
  }
}

export class PermitRiskAssessmentNotUsableError extends AppError {
  constructor(references: readonly string[]) {
    super(
      ErrorCode.PERMIT_RISK_ASSESSMENT_NOT_USABLE,
      409,
      "A linked risk assessment is not in force.",
      {
        params: { references: references.join(", ") },
        details: references.map((path) => ({ path, message: "notUsable" })),
      },
    );
  }
}

export class PermitActivationWindowError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_ACTIVATION_WINDOW,
      409,
      "The permit can be activated from 15 minutes before its start.",
    );
  }
}

export class PermitExpiredError extends AppError {
  constructor() {
    super(ErrorCode.PERMIT_EXPIRED, 409, "This permit has expired.");
  }
}

export class PermitSuspendedError extends AppError {
  constructor() {
    super(ErrorCode.PERMIT_SUSPENDED, 409, "This permit is suspended.");
  }
}

export class PermitExtensionLimitError extends AppError {
  constructor(max: number) {
    super(
      ErrorCode.PERMIT_EXTENSION_LIMIT,
      409,
      "This permit cannot be extended again.",
      { params: { max } },
    );
  }
}

export class PermitLimitError extends AppError {
  constructor(limit: string, max: number) {
    super(ErrorCode.PERMIT_LIMIT, 422, "A limit was reached.", {
      params: { limit, max },
    });
  }
}

export class PermitFileLimitError extends AppError {
  constructor(max: number) {
    super(
      ErrorCode.PERMIT_FILE_LIMIT,
      409,
      "This permit has the most files allowed.",
      { params: { max } },
    );
  }
}

export class PermitTemplateInactiveError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_TEMPLATE_INACTIVE,
      409,
      "This permit type is not available.",
    );
  }
}

export class PermitTemplateVersionLockedError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_TEMPLATE_VERSION_LOCKED,
      409,
      "A published version cannot be changed.",
    );
  }
}

export class PermitTemplateInvalidError extends AppError {
  constructor(issues: readonly PermitTemplateIssue[]) {
    super(
      ErrorCode.PERMIT_TEMPLATE_INVALID,
      422,
      "The template is not complete.",
      {
        params: { count: issues.length },
        details: issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      },
    );
  }
}

export class PermitTemplateInUseError extends AppError {
  constructor() {
    super(
      ErrorCode.PERMIT_TEMPLATE_IN_USE,
      409,
      "This template has permits and cannot be deleted.",
    );
  }
}

/** O-224: the project's status doesn't allow this step. */
export class ProjectNotAcceptingError extends AppError {
  constructor(status: string) {
    super(
      ErrorCode.PROJECT_NOT_ACCEPTING_RECORDS,
      409,
      "This project does not accept this step now.",
      {
        params: { status },
      },
    );
  }
}

export class PermitTemplateNameTakenError extends AppError {
  constructor() {
    super(
      ErrorCode.LIST_ITEM_NAME_TAKEN,
      409,
      "Another template has this name.",
    );
  }
}
