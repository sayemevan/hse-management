import { type DrillTransition, EMERGENCY_LIMITS, ErrorCode, type MissingPart } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

const parts = (missing: readonly MissingPart[]) => ({
  params: { count: missing.length },
  details: missing.map((m) => ({ path: m.key ? `${m.part}.${m.key}` : m.part, message: m.part })),
});

export class EmergencyContactLimitError extends AppError {
  constructor() {
    super(ErrorCode.EMERGENCY_CONTACT_LIMIT, 409, 'The contact list is full.', {
      params: { limit: EMERGENCY_LIMITS.contactsMax },
    });
  }
}
export class EmergencyPlanOpenError extends AppError {
  constructor() {
    super(ErrorCode.EMERGENCY_PLAN_OPEN, 409, 'There already is a revision that isn’t approved yet.');
  }
}
export class EmergencyPlanIncompleteError extends AppError {
  constructor(missing: readonly MissingPart[]) {
    super(ErrorCode.EMERGENCY_PLAN_INCOMPLETE, 422, 'The emergency plan is not complete.', parts(missing));
  }
}
export class EmergencyPlanLockedError extends AppError {
  constructor() {
    super(ErrorCode.EMERGENCY_PLAN_LOCKED, 409, 'This revision can’t be changed any more.');
  }
}
export class EmergencySelfApprovalError extends AppError {
  constructor() {
    super(
      ErrorCode.EMERGENCY_SELF_APPROVAL,
      403,
      'You wrote part of this plan, so someone else has to approve it.',
    );
  }
}
export class EmergencyFileLimitError extends AppError {
  constructor(limit: number) {
    super(ErrorCode.EMERGENCY_FILE_LIMIT, 409, 'This record already has the most files it can have.', {
      params: { limit },
    });
  }
}
export class EmergencyImprovementLimitError extends AppError {
  constructor() {
    super(ErrorCode.EMERGENCY_IMPROVEMENT_LIMIT, 409, 'No more improvements can be added.', {
      params: { limit: EMERGENCY_LIMITS.improvementsMax },
    });
  }
}
export class DrillTransitionError extends AppError {
  constructor(transition: DrillTransition | 'roll_call') {
    super(ErrorCode.DRILL_TRANSITION_NOT_ALLOWED, 409, 'This isn’t possible in the drill’s current state.', {
      params: { transition },
    });
  }
}
export class DrillIncompleteError extends AppError {
  constructor(missing: readonly MissingPart[]) {
    super(ErrorCode.DRILL_INCOMPLETE, 422, 'The drill record is not complete.', parts(missing));
  }
}
export class DrillLockedError extends AppError {
  constructor() {
    super(ErrorCode.DRILL_LOCKED, 409, 'This drill is closed and can’t be changed.');
  }
}
export class DrillParticipantLimitError extends AppError {
  constructor(limit: number) {
    super(ErrorCode.DRILL_PARTICIPANT_LIMIT, 409, 'The participants list is full.', { params: { limit } });
  }
}
export class ResponseIncompleteError extends AppError {
  constructor(missing: readonly MissingPart[]) {
    super(ErrorCode.RESPONSE_INCOMPLETE, 422, 'The response log is not complete.', parts(missing));
  }
}
export class ResponseClosedError extends AppError {
  constructor() {
    super(ErrorCode.RESPONSE_CLOSED, 409, 'This response log is closed and can’t be changed.');
  }
}
export class ResponseEntryLimitError extends AppError {
  constructor() {
    super(ErrorCode.RESPONSE_ENTRY_LIMIT, 409, 'This log has the most entries it can have.', {
      params: { limit: EMERGENCY_LIMITS.entriesMax },
    });
  }
}
/** O-50: On Hold projects still take records. */
export class ProjectNotAcceptingError extends AppError {
  constructor(status: string) {
    super(
      ErrorCode.PROJECT_NOT_ACCEPTING_RECORDS,
      409,
      "This project doesn't accept new records in its current status.",
      { params: { status } },
    );
  }
}
