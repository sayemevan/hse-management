import { ErrorCode, REPORT_LIMITS } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

/** O-340: nothing is ever cut off without a word; the person narrows the filters. */
export class ReportTooLargeError extends AppError {
  constructor(count: number, limit: number) {
    super(ErrorCode.REPORT_TOO_LARGE, 422, 'This report has too many rows. Choose fewer.', {
      params: { count, limit },
    });
  }
}

/** O-343. `kind`: 0 = today's number, 1 = unfinished at the same time. */
export class ReportLimitError extends AppError {
  constructor(kind: 'day' | 'at_once') {
    super(
      ErrorCode.REPORT_LIMIT,
      429,
      kind === 'day'
        ? "You reached today's number of reports. Try again tomorrow."
        : 'Your other reports are still being made. Wait until one is ready.',
      { params: { kind, limit: kind === 'day' ? REPORT_LIMITS.runsPerDay : REPORT_LIMITS.runsAtOnce } },
    );
  }
}

export class ReportNotReadyError extends AppError {
  constructor() {
    super(ErrorCode.REPORT_NOT_READY, 409, "This report isn't ready.");
  }
}

export class ReportFileRemovedError extends AppError {
  constructor() {
    super(
      ErrorCode.REPORT_FILE_REMOVED,
      410,
      'This file was removed after 12 months. Make the report again.',
    );
  }
}

/** T-165: checked when it is asked for, when it is built and at every download. */
export class ReportAccessLostError extends AppError {
  constructor() {
    super(
      ErrorCode.REPORT_ACCESS_LOST,
      403,
      'You no longer have access to every project in this report.',
    );
  }
}
