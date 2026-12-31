/**
 * Notification centre module — public contract (Sprint 6, PLT-17; Sprint 19, PLT-48, US-071, US-072).
 *
 * Purpose: the signed-in user's notifications (list, filters, unread count, read, open), their
 * preferences, the company's defaults, and the emails made from notifications.
 * Dependencies: platform/notification (the one notification service and its tables), platform/email,
 * identity, company, project, and the directories of the modules a notification can open.
 * Modules write notifications through `NotificationService` in platform, never here.
 */
export { notificationEmailJob } from './email.job';
export { notificationRoutes } from './notification.routes';
export { notificationDefaultRoutes, notificationPreferenceRoutes } from './preference.routes';
