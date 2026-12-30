/**
 * PPE module — public contract (Sprint 14: PLT-38, US-091 – US-094; D-71, D-72).
 *
 * Purpose: company PPE categories and a catalogue (O-249, O-250), one store per project whose
 * stock is a ledger that never goes below zero (T-122, T-123), issues to Active workers assigned
 * to the project (O-253) with a history nobody can delete (T-124), returns, replacements and
 * voids, expiry shown live and reminded daily (T-125), and My PPE (T-126).
 * Dependencies: identity (permissions, audiences, user links, names), project (projects),
 * workforce (`WorkforceDirectory`), company (time zones for the job), subscription (storage),
 * platform/audit-log, activity, notification, reminders, file-storage, signature.
 * Other modules never read the PPE tables.
 */
export { ppeExpiryJob } from './expiry.job';
export { ppeMeRoutes, ppeSettingsRoutes, projectPpeRoutes } from './ppe.routes';
export { ppeIssue } from './ppe.schema';
