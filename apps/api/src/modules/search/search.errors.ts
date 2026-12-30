import { ErrorCode, SAVED_FILTER_LIMITS } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

export class SearchUnavailableError extends AppError {
  constructor() {
    super(ErrorCode.INTERNAL_ERROR, 500, "Search isn't available now. Try again.");
  }
}

export class SavedFilterLimitError extends AppError {
  constructor() {
    super(ErrorCode.SAVED_FILTER_LIMIT, 422, 'This list already has the most saved filters.', {
      params: { limit: SAVED_FILTER_LIMITS.perList },
    });
  }
}

export class SavedFilterNameTakenError extends AppError {
  constructor() {
    super(
      ErrorCode.SAVED_FILTER_NAME_TAKEN,
      409,
      'You already have a filter with this name on this list.',
      { details: [{ path: 'name', message: 'taken' }] },
    );
  }
}
