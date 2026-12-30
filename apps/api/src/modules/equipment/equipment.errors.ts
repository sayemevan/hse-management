import { ErrorCode } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

export class EquipmentCodeTakenError extends AppError {
  constructor() {
    super(ErrorCode.EQUIPMENT_CODE_TAKEN, 409, 'This asset code is already used in your company.');
  }
}

export class EquipmentRetiredError extends AppError {
  constructor() {
    super(ErrorCode.EQUIPMENT_RETIRED, 409, 'This equipment is retired.');
  }
}

export class EquipmentNotOnProjectError extends AppError {
  constructor() {
    super(ErrorCode.EQUIPMENT_NOT_ON_PROJECT, 409, 'This equipment is not on this project.');
  }
}

export class EquipmentAlreadyAssignedError extends AppError {
  constructor() {
    super(
      ErrorCode.EQUIPMENT_ALREADY_ASSIGNED,
      409,
      'This equipment is already on this project in that period.',
    );
  }
}

export class EquipmentInUseError extends AppError {
  constructor(by: 'inspection' | 'evidence') {
    super(
      ErrorCode.EQUIPMENT_IN_USE,
      409,
      by === 'inspection'
        ? 'An inspection of this equipment is still open.'
        : 'This record was used to return the equipment to service.',
      { params: { by } },
    );
  }
}

export class EquipmentCategoryInactiveError extends AppError {
  constructor() {
    super(ErrorCode.EQUIPMENT_CATEGORY_INACTIVE, 409, 'This category is retired.');
  }
}

export class EquipmentLimitError extends AppError {
  constructor(max: number) {
    super(ErrorCode.EQUIPMENT_LIMIT, 409, `The most allowed here is ${String(max)}.`, {
      params: { max },
    });
  }
}

export class EquipmentScheduleExistsError extends AppError {
  constructor() {
    super(
      ErrorCode.EQUIPMENT_SCHEDULE_EXISTS,
      409,
      'This template is already scheduled for this equipment.',
    );
  }
}

export class EquipmentTemplateRetiredError extends AppError {
  constructor() {
    super(ErrorCode.TEMPLATE_RETIRED, 409, 'This template is retired.');
  }
}

export class EquipmentCertificateClosedError extends AppError {
  constructor() {
    super(
      ErrorCode.EQUIPMENT_CERTIFICATE_CLOSED,
      409,
      'This certificate was already replaced or voided.',
    );
  }
}

export class EquipmentRecordVoidedError extends AppError {
  constructor() {
    super(ErrorCode.EQUIPMENT_RECORD_VOIDED, 409, 'This record is voided.');
  }
}

export class EquipmentHoldClosedError extends AppError {
  constructor() {
    super(ErrorCode.EQUIPMENT_HOLD_CLOSED, 409, 'This was already resolved.');
  }
}

export class EquipmentEvidenceRequiredError extends AppError {
  constructor(needed: 'inspection' | 'inspection_or_maintenance') {
    super(
      ErrorCode.EQUIPMENT_EVIDENCE_REQUIRED,
      422,
      needed === 'inspection'
        ? 'A later approved inspection on the same template is needed first.'
        : 'A later approved inspection or a maintenance record is needed first.',
      { params: { needed } },
    );
  }
}

export class EquipmentSelfReleaseError extends AppError {
  constructor() {
    super(
      ErrorCode.EQUIPMENT_SELF_RELEASE,
      403,
      'Someone else must return this equipment to service.',
    );
  }
}

/** O-50: registering and assigning need a project that accepts records. */
export class EquipmentProjectClosedError extends AppError {
  constructor(status: string) {
    super(
      ErrorCode.PROJECT_NOT_ACCEPTING_RECORDS,
      409,
      "This project doesn't accept new records in its current status.",
      { params: { status } },
    );
  }
}
