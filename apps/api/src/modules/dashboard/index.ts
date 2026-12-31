/**
 * Dashboard module — public contract (Sprint 18: PLT-46, US-064, US-065; D-83, D-84).
 *
 * Purpose: the home screen's "My day", the projects overview and the project dashboard. It owns no
 * table and counts nothing itself: every module registers a source in `platform/dashboard` that
 * uses the conditions of its own lists (T-171).
 * Dependencies: identity (permissions), project (projects, the project guard, the timeline).
 */
export { dashboardRoutes, projectDashboardRoutes } from './dashboard.routes';
