/**
 * Search module — public contract (Sprint 17: US-079 – US-081; T-158 – T-163).
 *
 * Purpose: global search over the sources that modules register in `platform/search`, and each
 * user's saved filters. Dependencies: identity, project, platform/search. No module imports it.
 */
export { savedFilterRoutes, searchRoutes } from './search.routes';
export { savedFilter } from './search.schema';
