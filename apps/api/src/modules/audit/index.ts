/**
 * Audit log page module — public contract (Sprint 19, PLT-47).
 *
 * Purpose: reading the audit log, for a company and for the System Owner. Writing stays with
 * `AuditLogService` in platform; there is no route that writes, changes or deletes.
 * Dependencies: platform/audit-log (the reader), platform/search (a record's reference and
 * address, with the reader's own rights), identity, project, company.
 * What may be shown of each action is decided in `AUDIT_REGISTRY` of the shared package (T-181).
 */
export { auditLogRoutes, platformAuditLogRoutes } from './audit.routes';
