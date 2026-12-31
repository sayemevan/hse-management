/**
 * Activity module — public contract (Sprint 19: US-119).
 *
 * Purpose: the activity center: the project timelines a person may read, on one page, and what
 * happened to the company's users. It owns no table and has no rule of its own (T-190): the rule
 * per project and the entries come from the project module.
 * Dependencies: identity (permissions), project (timeline rule), platform/activity, search.
 */
export { activityRoutes } from './activity.routes';
