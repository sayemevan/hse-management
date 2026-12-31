/**
 * Document module — public contract (Sprint 17: PLT-43, US-075 – US-078, US-111, US-112; D-80,
 * D-81).
 *
 * Purpose: the company library and each project's documents: versions, categories, folders,
 * restricted access, deletion and recovery, and the job that hands files to `files.purge`.
 * Dependencies: identity, project, subscription (storage), emergency and risk-assessment (their
 * directories, "Kept elsewhere"), platform/audit-log, activity, notification, file-storage,
 * company-counter, seed-marks, search. Only notifications and search import this module.
 */
import { sql } from 'drizzle-orm';

import { registerHiddenActivity } from '../../platform/activity';
import { registerCalendarSource } from '../../platform/calendar';
import { registerSearchSource } from '../../platform/search';
import { documentCalendarSource } from './document-calendar';
import { documentSearchSource } from './document-search';

// PLT-44: one source of global search.
registerSearchSource(documentSearchSource);
// US-118: its entries in the calendar.
registerCalendarSource(documentCalendarSource);

// PLT-43: nothing about a restricted document on the timeline, entries from before included.
registerHiddenActivity(
  'document',
  sql`activity_entry.entity_type = 'document' and exists (
    select 1 from document d where d.id = activity_entry.entity_id and d.access = 'restricted'
  )`,
);

export {
  type DocumentAccess,
  documentAccess,
  type DocumentFacts,
  type DocumentReach,
  documentReach,
  type DocumentViewer,
  visibleCondition,
} from './document-access';
export { DocumentDirectory } from './document-directory';
export { documentRoutes, documentSettingsRoutes, projectDocumentRoutes } from './document.routes';
export { documentExpiryJob } from './expiry.job';
export { documentPurgeJob } from './purge.job';
