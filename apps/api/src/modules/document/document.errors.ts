import { DOCUMENT_LIMITS, ErrorCode } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

export class DocumentLockedError extends AppError {
  constructor() {
    super(ErrorCode.DOCUMENT_LOCKED, 409, 'This document is deleted. Restore it to change it.');
  }
}

export class DocumentLimitError extends AppError {
  constructor() {
    super(ErrorCode.DOCUMENT_LIMIT, 422, 'This library is full.', {
      params: { limit: DOCUMENT_LIMITS.perLibrary },
    });
  }
}

/** O-315: own numbers are unique in their library. */
export class DocumentNumberTakenError extends AppError {
  constructor() {
    super(
      ErrorCode.DOCUMENT_NUMBER_TAKEN,
      409,
      'Another document in this library already has this number.',
      { details: [{ path: 'ownNumber', message: 'taken' }] },
    );
  }
}

export class DocumentCategoryInactiveError extends AppError {
  constructor() {
    super(
      ErrorCode.DOCUMENT_CATEGORY_INACTIVE,
      409,
      'This category is retired. Choose another one.',
    );
  }
}

export class DocumentCategoryLimitError extends AppError {
  constructor() {
    super(ErrorCode.DOCUMENT_CATEGORY_LIMIT, 422, 'The list of categories is full.', {
      params: { limit: DOCUMENT_LIMITS.categoriesMax },
    });
  }
}

/** O-312: 200 folders, three levels. */
export class DocumentFolderLimitError extends AppError {
  constructor() {
    super(
      ErrorCode.DOCUMENT_FOLDER_LIMIT,
      422,
      `A library can have ${String(DOCUMENT_LIMITS.foldersMax)} folders on ${String(DOCUMENT_LIMITS.folderDepth)} levels.`,
      { params: { limit: DOCUMENT_LIMITS.foldersMax, levels: DOCUMENT_LIMITS.folderDepth } },
    );
  }
}

export class DocumentFolderNotEmptyError extends AppError {
  constructor() {
    super(
      ErrorCode.DOCUMENT_FOLDER_NOT_EMPTY,
      409,
      'This folder isn’t empty. Move its documents and folders first.',
    );
  }
}

export class DocumentVersionLimitError extends AppError {
  constructor() {
    super(ErrorCode.DOCUMENT_VERSION_LIMIT, 422, 'This document has the most versions it can have.', {
      params: { limit: DOCUMENT_LIMITS.versionsMax },
    });
  }
}

export class DocumentSameFileError extends AppError {
  constructor() {
    super(ErrorCode.DOCUMENT_SAME_FILE, 409, 'This is the same file as the current version.');
  }
}

/** O-317. */
export class DocumentRecoveryEndedError extends AppError {
  constructor() {
    super(
      ErrorCode.DOCUMENT_RECOVERY_ENDED,
      409,
      `The files were removed ${String(DOCUMENT_LIMITS.recoveryDays)} days after the document was deleted.`,
      { params: { days: DOCUMENT_LIMITS.recoveryDays } },
    );
  }
}
