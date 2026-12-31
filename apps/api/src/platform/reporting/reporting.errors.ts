import { ErrorCode } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

/** O-349: drafts and unfinished records have no PDF. */
export class ReportRecordDraftError extends AppError {
  constructor() {
    super(ErrorCode.REPORT_RECORD_DRAFT, 409, "This record isn't far enough for a report yet.");
  }
}
