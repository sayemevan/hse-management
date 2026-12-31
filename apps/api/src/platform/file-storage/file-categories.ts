import {
  DOCUMENT_FILE_RULES,
  ACTION_FILE_RULES,
  EMERGENCY_FILE_RULES,
  EQUIPMENT_FILE_RULES,
  INSPECTION_FILE_RULES,
  LOGO_RULES,
  PAYMENT_PROOF_RULES,
  PERMIT_FILE_RULES,
  PPE_FILE_RULES,
  REPORT_FILE_RULES,
  RISK_ASSESSMENT_FILE_RULES,
  SAFETY_EVENT_FILE_RULES,
  SIGNATURE_RULES,
  TOOLBOX_TALK_FILE_RULES,
  TOOLBOX_TALK_TOPIC_FILE_RULES,
  WORKFORCE_FILE_RULES,
  WORKFORCE_PHOTO_RULES,
  WASTE_FILE_RULES,
} from '@hse/shared';

/** Rules per file category (PLT-07 FR-2). Modules add their categories here. */
export interface FileCategoryRules {
  maxBytes: number;
  contentTypes: readonly string[];
  /** `Cache-Control` sent when the file is served. */
  cacheControl: string;
}

export const FILE_CATEGORIES = {
  // US-014, O-30. Public on the company's subdomain (sign-in page), so it may be cached.
  company_logo: {
    maxBytes: LOGO_RULES.maxBytes,
    contentTypes: LOGO_RULES.contentTypes,
    cacheControl: 'public, max-age=3600',
  },
  // PLT-13, O-39. Private: the company's administrators and the System Owner only.
  payment_proof: {
    maxBytes: PAYMENT_PROOF_RULES.maxBytes,
    contentTypes: PAYMENT_PROOF_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 7 (T-49, O-71). Served only through the workforce routes.
  workforce_photo: {
    maxBytes: WORKFORCE_PHOTO_RULES.maxBytes,
    contentTypes: WORKFORCE_PHOTO_RULES.contentTypes,
    cacheControl: 'private, max-age=300',
  },
  workforce_attachment: {
    maxBytes: WORKFORCE_FILE_RULES.maxBytes,
    contentTypes: WORKFORCE_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  workforce_personal: {
    maxBytes: WORKFORCE_FILE_RULES.maxBytes,
    contentTypes: WORKFORCE_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 8 (T-62, O-108). Served only through the action routes, after the view check.
  action_evidence: {
    maxBytes: ACTION_FILE_RULES.maxBytes,
    contentTypes: ACTION_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 10 (O-136): inspection evidence, served by the inspection module (T-83).
  inspection_evidence: {
    maxBytes: INSPECTION_FILE_RULES.maxBytes,
    contentTypes: INSPECTION_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 11 (O-162): safety event evidence and medical documents, module-served (T-92).
  safety_event_evidence: {
    maxBytes: SAFETY_EVENT_FILE_RULES.maxBytes,
    contentTypes: SAFETY_EVENT_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  safety_event_sensitive: {
    maxBytes: SAFETY_EVENT_FILE_RULES.maxBytes,
    contentTypes: SAFETY_EVENT_FILE_RULES.sensitiveContentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 12 (O-198): risk assessment attachments, module-served (T-49).
  risk_assessment_file: {
    maxBytes: RISK_ASSESSMENT_FILE_RULES.maxBytes,
    contentTypes: RISK_ASSESSMENT_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 13 (O-225): permit attachments, module-served (T-49).
  permit_file: {
    maxBytes: PERMIT_FILE_RULES.maxBytes,
    contentTypes: PERMIT_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 14 (O-246, O-257, T-119): toolbox talk and PPE files and drawn signatures, module-served.
  toolbox_talk_file: {
    maxBytes: TOOLBOX_TALK_FILE_RULES.maxBytes,
    contentTypes: TOOLBOX_TALK_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  toolbox_talk_topic_file: {
    maxBytes: TOOLBOX_TALK_TOPIC_FILE_RULES.maxBytes,
    contentTypes: TOOLBOX_TALK_TOPIC_FILE_RULES.contentTypes,
    cacheControl: 'private, max-age=300',
  },
  toolbox_talk_signature: {
    maxBytes: SIGNATURE_RULES.maxBytes,
    contentTypes: SIGNATURE_RULES.contentTypes,
    cacheControl: 'private, max-age=300',
  },
  ppe_file: {
    maxBytes: PPE_FILE_RULES.maxBytes,
    contentTypes: PPE_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  ppe_signature: {
    maxBytes: SIGNATURE_RULES.maxBytes,
    contentTypes: SIGNATURE_RULES.contentTypes,
    cacheControl: 'private, max-age=300',
  },
  // Sprint 15 (O-280): equipment photos, certificates, maintenance and report files.
  equipment_file: {
    maxBytes: EQUIPMENT_FILE_RULES.maxBytes,
    contentTypes: EQUIPMENT_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 16 (O-303): waste documents; plan, drill and response files.
  waste_file: {
    maxBytes: WASTE_FILE_RULES.maxBytes,
    contentTypes: WASTE_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  emergency_file: {
    maxBytes: EMERGENCY_FILE_RULES.maxBytes,
    contentTypes: EMERGENCY_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 17 (O-313): documents, the only category with Word and Excel files (T-156).
  document_file: {
    maxBytes: DOCUMENT_FILE_RULES.maxBytes,
    contentTypes: DOCUMENT_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 18 (O-343): finished reports, written by the API itself, for their maker only (O-342).
  report_file: {
    maxBytes: REPORT_FILE_RULES.maxBytes,
    contentTypes: REPORT_FILE_RULES.contentTypes,
    cacheControl: 'private, no-store',
  },
  // Sprint 9 (O-116): sync probe photos, development and test builds only. Module-served.
  sync_probe_photo: {
    maxBytes: 10 * 1024 * 1024,
    contentTypes: ['image/jpeg', 'image/png', 'image/webp'],
    cacheControl: 'private, no-store',
  },
} as const satisfies Record<string, FileCategoryRules>;

export type FileCategory = keyof typeof FILE_CATEGORIES;

/** Not counted against the plan's storage: receipts (PLT-13 FR-3) and finished reports (O-343). */
export const QUOTA_EXEMPT_CATEGORIES: readonly FileCategory[] = ['payment_proof', 'report_file'];

/** T-49: categories the generic `GET /files/{id}` never serves (their module checks access). */
export const MODULE_SERVED_CATEGORIES: readonly FileCategory[] = [
  'workforce_photo',
  'workforce_attachment',
  'workforce_personal',
  'action_evidence',
  'sync_probe_photo',
  'inspection_evidence',
  'safety_event_evidence',
  'safety_event_sensitive',
  'risk_assessment_file',
  'permit_file',
  'toolbox_talk_file',
  'toolbox_talk_topic_file',
  'toolbox_talk_signature',
  'ppe_file',
  'ppe_signature',
  'equipment_file',
  'waste_file',
  'emergency_file',
  'document_file',
  'report_file',
];
