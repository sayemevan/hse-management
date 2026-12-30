import { ErrorCode } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

export class PpeOutOfStockError extends AppError {
  constructor(onHand: number, details?: { path: string; message: string }[]) {
    super(ErrorCode.PPE_OUT_OF_STOCK, 409, 'There is not enough of this item in the project store.', {
      params: { onHand },
      ...(details ? { details } : {}),
    });
  }
}

export class PpeWorkerNotActiveError extends AppError {
  constructor(details?: { path: string; message: string }[]) {
    super(ErrorCode.PPE_WORKER_NOT_ACTIVE, 409, 'PPE is issued to Active workers only.', details ? { details } : {});
  }
}

export class PpeWorkerNotOnProjectError extends AppError {
  constructor(details?: { path: string; message: string }[]) {
    super(
      ErrorCode.PPE_WORKER_NOT_ON_PROJECT,
      409,
      'This worker is not assigned to the project on the issue date.',
      details ? { details } : {},
    );
  }
}

export class PpeSizeRequiredError extends AppError {
  constructor() {
    super(ErrorCode.PPE_SIZE_REQUIRED, 422, 'Choose a size for this item.');
  }
}

export class PpeItemInactiveError extends AppError {
  constructor() {
    super(ErrorCode.PPE_ITEM_INACTIVE, 409, 'This item is retired.');
  }
}

export class PpeNotReusableError extends AppError {
  constructor() {
    super(ErrorCode.PPE_NOT_REUSABLE, 409, 'This item is not reusable and cannot go back to stock.');
  }
}

export class PpeIssueClosedError extends AppError {
  constructor(status: string) {
    super(ErrorCode.PPE_ISSUE_CLOSED, 409, 'This issue is closed.', { params: { status } });
  }
}

export class PpeDateError extends AppError {
  constructor(days: number) {
    super(ErrorCode.PPE_DATE_OUT_OF_RANGE, 422, `Use today or a date up to ${String(days)} days back.`, {
      params: { days },
    });
  }
}

export class PpeLimitError extends AppError {
  constructor(max: number) {
    super(ErrorCode.PPE_LIMIT, 409, 'The most allowed has been reached.', { params: { max } });
  }
}

export class PpeInUseError extends AppError {
  constructor() {
    super(ErrorCode.PPE_IN_USE, 409, 'This is in use and can only be retired.');
  }
}

export class ProjectNotAcceptingError extends AppError {
  constructor(status: string) {
    super(ErrorCode.PROJECT_NOT_ACCEPTING_RECORDS, 409, 'This project does not accept this step now.', {
      params: { status },
    });
  }
}
