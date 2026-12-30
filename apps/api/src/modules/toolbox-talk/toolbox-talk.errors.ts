import { ErrorCode, type ToolboxTalkReadinessIssue } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

export class ToolboxTalkLockedError extends AppError {
  constructor(message = 'This toolbox talk can no longer be changed.') {
    super(ErrorCode.TOOLBOX_TALK_LOCKED, 409, message);
  }
}

export class ToolboxTalkTransitionError extends AppError {
  constructor(status: string) {
    super(ErrorCode.TOOLBOX_TALK_TRANSITION_NOT_ALLOWED, 409, 'This step is not possible now.', {
      params: { status },
    });
  }
}

export class ToolboxTalkNotEditorError extends AppError {
  constructor() {
    super(
      ErrorCode.TOOLBOX_TALK_NOT_EDITOR,
      403,
      'Only the conductor, the creator or a manager can change this toolbox talk.',
    );
  }
}

export class ToolboxTalkIncompleteError extends AppError {
  constructor(issues: readonly ToolboxTalkReadinessIssue[]) {
    super(ErrorCode.TOOLBOX_TALK_INCOMPLETE, 422, 'The toolbox talk is not complete.', {
      params: { count: issues.length },
      details: issues.map((issue) => ({ path: issue.part, message: issue.part })),
    });
  }
}

export class ToolboxTalkDateError extends AppError {
  constructor(days: number) {
    super(
      ErrorCode.TOOLBOX_TALK_DATE_OUT_OF_RANGE,
      422,
      `A toolbox talk is dated at most ${String(days)} days before or after today.`,
      { params: { days } },
    );
  }
}

export class ToolboxTalkSignedError extends AppError {
  constructor() {
    super(ErrorCode.TOOLBOX_TALK_SIGNED, 409, 'This person has already signed.');
  }
}

export class ToolboxTalkAttendeeLimitError extends AppError {
  constructor(max: number) {
    super(ErrorCode.TOOLBOX_TALK_ATTENDEE_LIMIT, 409, 'The register is full.', { params: { max } });
  }
}

export class ToolboxTalkFileLimitError extends AppError {
  constructor(max: number) {
    super(ErrorCode.TOOLBOX_TALK_FILE_LIMIT, 409, 'This toolbox talk has the most files allowed.', {
      params: { max },
    });
  }
}

export class ToolboxTalkTopicLimitError extends AppError {
  constructor(max: number) {
    super(ErrorCode.TOOLBOX_TALK_TOPIC_LIMIT, 409, 'The company has the most topics allowed.', {
      params: { max },
    });
  }
}

export class ToolboxTalkTopicInactiveError extends AppError {
  constructor() {
    super(ErrorCode.TOOLBOX_TALK_TOPIC_INACTIVE, 409, 'This topic is retired.');
  }
}

export class ProjectNotAcceptingError extends AppError {
  constructor(status: string) {
    super(ErrorCode.PROJECT_NOT_ACCEPTING_RECORDS, 409, 'This project does not accept this step now.', {
      params: { status },
    });
  }
}
