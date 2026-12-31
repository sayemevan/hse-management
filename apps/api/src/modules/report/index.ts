/**
 * Report module — public contract (Sprint 18: PLT-45, US-069; D-83, D-84).
 *
 * Purpose: requested report files. A person asks for a file, the queue builds it with their access
 * as it is then, and only they can open it (T-165, T-169, T-170, O-342). What a report holds is
 * not decided here: each module registers its definitions in `platform/reporting` (T-164).
 * Dependencies: identity (permissions, names), project (the projects covered), company (name,
 * time zone and logo for the queue), platform/reporting, file-storage, notification, audit-log.
 */
export { processReportJob, type ReportConsumerDeps } from './report.consumer';
export { reportPurgeJob, reportRecoverJob } from './report.jobs';
export { reportRoutes, reportRunRoutes } from './report.routes';
export { reportRun } from './report.schema';
