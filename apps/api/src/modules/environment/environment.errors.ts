import { ErrorCode, WASTE_LIMITS } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

export class WasteTypeInactiveError extends AppError {
  constructor() {
    super(ErrorCode.WASTE_TYPE_INACTIVE, 409, 'This waste type is retired. Choose another one.');
  }
}

export class WasteTypeLimitError extends AppError {
  constructor() {
    super(ErrorCode.WASTE_TYPE_LIMIT, 409, 'The list of waste types is full.', {
      params: { limit: WASTE_LIMITS.typesMax },
    });
  }
}

/** O-292: the hazardous mark of a type in use. */
export class WasteTypeInUseError extends AppError {
  constructor() {
    super(
      ErrorCode.WASTE_TYPE_IN_USE,
      409,
      'This type is used by records, so "Hazardous" can’t be changed. Retire it and add another one.',
    );
  }
}

/** O-294. */
export class WasteRecordLockedError extends AppError {
  constructor() {
    super(
      ErrorCode.WASTE_RECORD_LOCKED,
      409,
      `A waste record can be changed for ${String(WASTE_LIMITS.editDays)} days. You can still add files.`,
      { params: { days: WASTE_LIMITS.editDays } },
    );
  }
}

export class WasteRecordVoidedError extends AppError {
  constructor() {
    super(ErrorCode.WASTE_RECORD_VOIDED, 409, 'This waste record is voided.');
  }
}

export class WasteFileLimitError extends AppError {
  constructor() {
    super(ErrorCode.WASTE_FILE_LIMIT, 409, 'This record already has the most files it can have.', {
      params: { limit: WASTE_LIMITS.filesMax },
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
