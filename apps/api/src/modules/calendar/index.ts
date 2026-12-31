/**
 * Calendar module — public contract (Sprint 19: US-118; T-187 – T-189).
 *
 * Purpose: what is planned, due or expiring, per day. It owns no table and has no rule of its own:
 * each module registers its records with `registerCalendarSource` (platform/calendar).
 * Dependencies: identity (permissions, the reader's own worker), project (names), platform/calendar.
 */
export { calendarRoutes } from './calendar.routes';
