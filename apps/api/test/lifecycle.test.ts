import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app';
import { isAllowedInReadOnly } from '../src/modules/billing';
import {
  addMonths,
  calendarDaysUntil,
  DAY_MS,
  dueThreshold,
  effectiveState,
  isoDateIn,
  nextPeriodStart,
  periodEnd,
  stateAt,
} from '../src/modules/subscription';

const settings = { graceMs: 14 * DAY_MS, pendingProofHoldMs: 5 * DAY_MS };
const T0 = Date.UTC(2026, 10, 1, 9, 0); // 1 Nov 2026, 09:00 UTC

const trial = { trialEndsAt: T0, currentPeriodStart: null, currentPeriodEnd: null };
const paid = {
  trialEndsAt: T0 - 60 * DAY_MS,
  currentPeriodStart: T0 - 30 * DAY_MS,
  currentPeriodEnd: T0,
};

describe('PLT-10 lifecycle states', () => {
  it('a trial runs until its end, then goes straight to read-only (O-31)', () => {
    expect(stateAt(trial, T0 - 1, settings)).toBe('trial');
    expect(stateAt(trial, T0, settings)).toBe('read_only');
  });

  it('a paid period ends in 14 days of grace, then read-only (D-18)', () => {
    expect(stateAt(paid, T0 - 1, settings)).toBe('active');
    expect(stateAt(paid, T0, settings)).toBe('grace');
    expect(stateAt(paid, T0 + 14 * DAY_MS - 1, settings)).toBe('grace');
    expect(stateAt(paid, T0 + 14 * DAY_MS, settings)).toBe('read_only');
  });

  it('a period paid during the trial starts when the trial ends', () => {
    const start = nextPeriodStart('trial', trial, T0 - 3 * DAY_MS);
    expect(start).toBe(T0);
    const queued = {
      ...trial,
      currentPeriodStart: start,
      currentPeriodEnd: periodEnd(start, 'monthly'),
    };
    expect(stateAt(queued, T0 - 1, settings)).toBe('trial');
    expect(stateAt(queued, T0 + DAY_MS, settings)).toBe('active');
  });

  it('early renewal stacks on the current period; a late one starts now (O-33)', () => {
    expect(nextPeriodStart('active', paid, T0 - DAY_MS)).toBe(T0);
    expect(nextPeriodStart('grace', paid, T0 + 3 * DAY_MS)).toBe(T0 + 3 * DAY_MS);
    expect(nextPeriodStart('read_only', trial, T0 + 9 * DAY_MS)).toBe(T0 + 9 * DAY_MS);
  });

  it('a pending proof sent before the deadline holds the state for 5 days (O-32)', () => {
    const sent = T0 - DAY_MS;
    expect(effectiveState(trial, T0 + 4 * DAY_MS, settings, sent)).toBe('trial');
    expect(effectiveState(trial, T0 + 5 * DAY_MS, settings, sent)).toBe('read_only');
    expect(effectiveState(paid, T0 + 2 * DAY_MS, settings, sent)).toBe('active');
  });

  it('a proof sent after the deadline does not bring access back', () => {
    expect(effectiveState(trial, T0 + 2 * DAY_MS, settings, T0 + DAY_MS)).toBe('read_only');
    // In grace, a late proof keeps grace (no worse), but not active.
    expect(effectiveState(paid, T0 + 3 * DAY_MS, settings, T0 + DAY_MS)).toBe('grace');
  });
});

describe('PLT-10 calendar periods', () => {
  it('adds months and clamps the day at the month end', () => {
    expect(new Date(addMonths(Date.UTC(2026, 0, 31, 8), 1)).toISOString()).toBe(
      '2026-02-28T08:00:00.000Z',
    );
    expect(new Date(addMonths(Date.UTC(2028, 0, 31), 1)).toISOString()).toBe(
      '2028-02-29T00:00:00.000Z',
    );
    expect(new Date(addMonths(Date.UTC(2028, 1, 29), 12)).toISOString()).toBe(
      '2029-02-28T00:00:00.000Z',
    );
    expect(new Date(addMonths(Date.UTC(2026, 11, 15), 1)).toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
  });

  it('monthly and annual periods', () => {
    expect(periodEnd(Date.UTC(2026, 4, 10), 'monthly')).toBe(Date.UTC(2026, 5, 10));
    expect(periodEnd(Date.UTC(2026, 4, 10), 'annual')).toBe(Date.UTC(2027, 4, 10));
  });
});

describe('PLT-15 reminder timing', () => {
  it('counts calendar days in the company time zone', () => {
    // 22:30 UTC on 9 Nov is already 10 Nov in Riyadh (UTC+3).
    const now = Date.UTC(2026, 10, 9, 22, 30);
    const deadline = Date.UTC(2026, 10, 11, 6, 0);
    expect(calendarDaysUntil(now, deadline, 'Asia/Riyadh')).toBe(1);
    expect(calendarDaysUntil(now, deadline, 'UTC')).toBe(2);
    expect(isoDateIn(now, 'Asia/Riyadh')).toBe('2026-11-10');
  });

  it('picks the most urgent reached threshold, so a missed one is replaced', () => {
    const thresholds = [7, 3, 1];
    expect(dueThreshold(8, thresholds)).toBeNull();
    expect(dueThreshold(7, thresholds)).toBe(7);
    expect(dueThreshold(5, thresholds)).toBe(7);
    expect(dueThreshold(3, thresholds)).toBe(3);
    expect(dueThreshold(1, thresholds)).toBe(1);
    expect(dueThreshold(0, thresholds)).toBe(1);
    expect(dueThreshold(-1, thresholds)).toBeNull();
  });
});

/** Company routes that may change data even in read-only mode, by design (PLT-11 FR-2). */
const REVIEWED_ALLOWED = [
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /auth/change-password',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
  'PATCH /auth/me',
  'DELETE /auth/sessions/:sessionId',
  'POST /auth/sessions/revoke-others',
  'POST /invitations/accept',
  'POST /subscription/payments',
  'DELETE /subscription/payments/:id',
  // Sprint 6
  'POST /notifications/read-all',
  'POST /notifications/:id/read',
  // Sprint 19: personal settings, not safety records (US-071, PLT-48)
  'POST /notifications/:id/unread',
  'PUT /me/notification-preferences',
  'PUT /me/last-project',
  // Sprint 17: a personal setting, not a safety record (US-081)
  'POST /me/saved-filters',
  'PATCH /me/saved-filters/:filterId',
  'DELETE /me/saved-filters/:filterId',
  // Sprint 18: files of one's own records stay possible (PLT-45).
  'POST /report-runs',
  // Sprint 19 (O-360): ending or securing access never waits for a payment.
  'POST /users/:id/suspend',
  'POST /users/:id/reactivate',
  'POST /users/:id/archive',
  'POST /users/:id/unlock',
  'POST /users/:id/password-reset',
  'DELETE /users/:id/sessions',
  'DELETE /users/:id/sessions/:sessionId',
];

/** Company write routes that read-only mode blocks (every other one). */
const REVIEWED_BLOCKED = [
  // Sprint 19 (O-360)
  'PATCH /users/:id',
  'POST /users/:id/restore',
  'POST /users/invitations',
  'POST /users/:id/invitation/resend',
  'DELETE /users/:id/invitation',
  'PATCH /company',
  'PUT /company/settings',
  'PUT /company/notification-defaults',
  'PUT /company/logo',
  'DELETE /company/logo',
  // Sprint 5
  'PUT /users/:id/company-role',
  'POST /users/:id/project-roles',
  'PATCH /users/:id/project-roles/:assignmentId',
  'DELETE /users/:id/project-roles/:assignmentId',
  'POST /projects',
  'PATCH /projects/:id',
  'POST /projects/:id/status',
  'POST /projects/:id/archive',
  'POST /projects/:id/restore',
  'PUT /roles/:roleCode/permissions',
  'POST /roles/:roleCode/permissions/reset',
  // Sprint 6
  'POST /projects/:id/places',
  'PATCH /projects/:id/places/:placeId',
  'POST /projects/:id/places/:placeId/move',
  'POST /projects/:id/places/:placeId/deactivate',
  'POST /projects/:id/places/:placeId/reactivate',
  'DELETE /projects/:id/places/:placeId',
  'POST /projects/:id/members',
  'PATCH /projects/:id/members/:assignmentId',
  'DELETE /projects/:id/members/:assignmentId',
  // Sprint 7 (T-24): every workforce write is blocked in read-only mode.
  'POST /projects/:id/workforce',
  'PATCH /projects/:id/workforce/:assignmentId',
  'POST /projects/:id/workforce/:assignmentId/end',
  'POST /projects/:id/workforce/:assignmentId/cancel',
  'POST /workforce/lists/:list',
  'PATCH /workforce/lists/:list/:itemId',
  'POST /workforce/lists/:list/:itemId/move',
  'POST /workforce/lists/:list/:itemId/deactivate',
  'POST /workforce/lists/:list/:itemId/reactivate',
  'DELETE /workforce/lists/:list/:itemId',
  'POST /workforce',
  'PATCH /workforce/:memberId',
  'POST /workforce/:memberId/status',
  'POST /workforce/:memberId/archive',
  'POST /workforce/:memberId/restore',
  'PUT /workforce/:memberId/photo',
  'DELETE /workforce/:memberId/photo',
  'PUT /workforce/:memberId/user-link',
  'DELETE /workforce/:memberId/user-link',
  'PUT /workforce/:memberId/emergency-contacts',
  'POST /workforce/:memberId/:kind',
  'PATCH /workforce/:memberId/:kind/:recordId',
  'POST /workforce/:memberId/:kind/:recordId/renew',
  'POST /workforce/:memberId/:kind/:recordId/void',
  // Sprint 8 (T-24): every action and comment write is blocked in read-only mode.
  'POST /projects/:id/actions',
  'PATCH /projects/:id/actions/:actionId',
  'POST /projects/:id/actions/:actionId/owner',
  'POST /projects/:id/actions/:actionId/collaborators',
  'DELETE /projects/:id/actions/:actionId/collaborators/:userId',
  'POST /projects/:id/actions/:actionId/updates',
  'POST /projects/:id/actions/:actionId/files',
  'POST /projects/:id/actions/:actionId/transitions',
  'POST /projects/:id/actions/:actionId/void',
  'POST /projects/:id/actions/:actionId/comments',
  'PATCH /projects/:id/actions/:actionId/comments/:commentId',
  // Sprint 9 (T-24, O-126): conflict resolution and the sync probe are blocked too.
  'POST /me/sync/conflicts/:conflictId/resolve',
  'POST /dev/sync-probes',
  'PATCH /dev/sync-probes/:id',
  'POST /dev/sync-probes/:id/photos',
  // Sprint 10 (T-24): every inspection write, including opening a review.
  'POST /inspection-categories',
  'PATCH /inspection-categories/:id',
  'POST /inspection-categories/:id/move',
  'POST /inspection-categories/:id/deactivate',
  'POST /inspection-categories/:id/reactivate',
  'POST /inspection-templates',
  'DELETE /inspection-templates/:id',
  'PUT /inspection-templates/:id/draft',
  'POST /inspection-templates/:id/draft',
  'DELETE /inspection-templates/:id/draft',
  'POST /inspection-templates/:id/publish',
  'POST /inspection-templates/:id/retire',
  'POST /inspection-templates/:id/reactivate',
  'POST /inspection-templates/:id/duplicate',
  'POST /projects/:id/inspections',
  'PATCH /projects/:id/inspections/:inspectionId',
  'PUT /projects/:id/inspections/:inspectionId/items/:itemKey',
  'POST /projects/:id/inspections/:inspectionId/files',
  'DELETE /projects/:id/inspections/:inspectionId/files/:fileId',
  'POST /projects/:id/inspections/:inspectionId/review-start',
  'POST /projects/:id/inspections/:inspectionId/transitions',
  'PATCH /projects/:id/inspections/:inspectionId/findings/:findingId',
  'POST /projects/:id/inspections/:inspectionId/findings/:findingId/actions',
  'POST /projects/:id/inspections/:inspectionId/findings/:findingId/no-action',
  'POST /projects/:id/inspections/:inspectionId/comments',
  'PATCH /projects/:id/inspections/:inspectionId/comments/:commentId',
  // Sprint 11 (T-24): every risk matrix, settings and safety event write, including opening a review.
  'PUT /risk-matrix',
  'POST /risk-matrix/reset',
  'POST /safety-event-settings/types',
  'PATCH /safety-event-settings/types/:id',
  'POST /safety-event-settings/types/:id/move',
  'POST /safety-event-settings/types/:id/deactivate',
  'POST /safety-event-settings/types/:id/reactivate',
  'POST /safety-event-settings/lists/:list',
  'PATCH /safety-event-settings/items/:id',
  'POST /safety-event-settings/items/:id/move',
  'POST /safety-event-settings/items/:id/deactivate',
  'POST /safety-event-settings/items/:id/reactivate',
  'POST /projects/:id/safety-events',
  'PATCH /projects/:id/safety-events/:eventId',
  'POST /projects/:id/safety-events/:eventId/classify',
  'POST /projects/:id/safety-events/:eventId/review-start',
  'POST /projects/:id/safety-events/:eventId/transitions',
  'POST /projects/:id/safety-events/:eventId/files',
  'DELETE /projects/:id/safety-events/:eventId/files/:fileId',
  'PUT /projects/:id/safety-events/:eventId/people',
  'POST /projects/:id/safety-events/:eventId/witnesses',
  'PATCH /projects/:id/safety-events/:eventId/witnesses/:witnessId',
  'POST /projects/:id/safety-events/:eventId/witnesses/:witnessId/remove',
  'PUT /projects/:id/safety-events/:eventId/investigation',
  'PUT /projects/:id/safety-events/:eventId/investigation/causes',
  'POST /projects/:id/safety-events/:eventId/recommendations',
  'PATCH /projects/:id/safety-events/:eventId/recommendations/:recommendationId',
  'POST /projects/:id/safety-events/:eventId/recommendations/:recommendationId/actions',
  'POST /projects/:id/safety-events/:eventId/recommendations/:recommendationId/no-action',
  'POST /projects/:id/safety-events/:eventId/addendum-actions',
  'POST /projects/:id/safety-events/:eventId/comments',
  'PATCH /projects/:id/safety-events/:eventId/comments/:commentId',
  // Sprint 12 (T-24): every hazard type and risk assessment write, including opening a review.
  'POST /risk-assessment-settings/hazard-types',
  'PATCH /risk-assessment-settings/hazard-types/:id',
  'POST /risk-assessment-settings/hazard-types/:id/move',
  'POST /risk-assessment-settings/hazard-types/:id/deactivate',
  'POST /risk-assessment-settings/hazard-types/:id/reactivate',
  'POST /projects/:id/risk-assessments',
  'PATCH /projects/:id/risk-assessments/:assessmentId',
  'PUT /projects/:id/risk-assessments/:assessmentId/team',
  'PUT /projects/:id/risk-assessments/:assessmentId/worksheet',
  'POST /projects/:id/risk-assessments/:assessmentId/rerate',
  'POST /projects/:id/risk-assessments/:assessmentId/files',
  'DELETE /projects/:id/risk-assessments/:assessmentId/files/:fileId',
  'POST /projects/:id/risk-assessments/:assessmentId/review-start',
  'POST /projects/:id/risk-assessments/:assessmentId/transitions',
  'POST /projects/:id/risk-assessments/:assessmentId/revisions',
  'PATCH /projects/:id/risk-assessments/:assessmentId/review-date',
  'PATCH /projects/:id/risk-assessments/:assessmentId/owner',
  'POST /projects/:id/risk-assessments/:assessmentId/controls/:controlId/actions',
  'POST /projects/:id/risk-assessments/:assessmentId/comments',
  'PATCH /projects/:id/risk-assessments/:assessmentId/comments/:commentId',
  // Sprint 13 (T-24): every permit template and permit write, including opening a review.
  'POST /permit-settings/templates',
  'PATCH /permit-settings/templates/:id',
  'DELETE /permit-settings/templates/:id',
  'POST /permit-settings/templates/:id/draft',
  'PUT /permit-settings/templates/:id/draft',
  'DELETE /permit-settings/templates/:id/draft',
  'POST /permit-settings/templates/:id/publish',
  'POST /permit-settings/templates/:id/duplicate',
  'POST /permit-settings/templates/:id/retire',
  'POST /permit-settings/templates/:id/reactivate',
  'POST /projects/:id/permits',
  'PATCH /projects/:id/permits/:permitId',
  'PUT /projects/:id/permits/:permitId/crew',
  'PUT /projects/:id/permits/:permitId/risk-assessments',
  'PUT /projects/:id/permits/:permitId/checks/request',
  'POST /projects/:id/permits/:permitId/files',
  'DELETE /projects/:id/permits/:permitId/files/:fileId',
  'POST /projects/:id/permits/:permitId/review-start',
  'POST /projects/:id/permits/:permitId/transitions',
  'POST /projects/:id/permits/:permitId/actions',
  'POST /projects/:id/permits/:permitId/comments',
  'PATCH /projects/:id/permits/:permitId/comments/:commentId',
  // Sprint 14 (T-24): every toolbox talk and PPE write, signatures and confirmations included.
  'POST /toolbox-talk-settings/topics',
  'PATCH /toolbox-talk-settings/topics/:id',
  'POST /toolbox-talk-settings/topics/:id/retire',
  'POST /toolbox-talk-settings/topics/:id/reactivate',
  'POST /toolbox-talk-settings/topics/:id/file',
  'POST /projects/:id/toolbox-talks',
  'PATCH /projects/:id/toolbox-talks/:talkId',
  'PUT /projects/:id/toolbox-talks/:talkId/risk-assessments',
  'POST /projects/:id/toolbox-talks/:talkId/attendees',
  'POST /projects/:id/toolbox-talks/:talkId/attendees/mark',
  'PATCH /projects/:id/toolbox-talks/:talkId/attendees/:attendeeId',
  'DELETE /projects/:id/toolbox-talks/:talkId/attendees/:attendeeId',
  'POST /projects/:id/toolbox-talks/:talkId/signatures',
  'POST /projects/:id/toolbox-talks/:talkId/signatures/unable',
  'POST /projects/:id/toolbox-talks/:talkId/signatures/conductor-confirm',
  'DELETE /projects/:id/toolbox-talks/:talkId/signatures/:signatureId',
  'POST /projects/:id/toolbox-talks/:talkId/confirm',
  'POST /projects/:id/toolbox-talks/:talkId/files',
  'DELETE /projects/:id/toolbox-talks/:talkId/files/:fileId',
  'POST /projects/:id/toolbox-talks/:talkId/transitions',
  'POST /projects/:id/toolbox-talks/:talkId/addenda',
  'POST /projects/:id/toolbox-talks/:talkId/actions',
  'POST /ppe-settings/categories',
  'PATCH /ppe-settings/categories/:id',
  'POST /ppe-settings/categories/:id/retire',
  'POST /ppe-settings/categories/:id/reactivate',
  'POST /ppe-settings/items',
  'PATCH /ppe-settings/items/:id',
  'POST /ppe-settings/items/:id/retire',
  'POST /ppe-settings/items/:id/reactivate',
  'POST /projects/:id/ppe/stock/receipts',
  'POST /projects/:id/ppe/stock/adjustments',
  'POST /projects/:id/ppe/stock/write-offs',
  'PATCH /projects/:id/ppe/stock/:stockId',
  'POST /projects/:id/ppe/stock/movements/:movementId/files',
  'POST /projects/:id/ppe/issues',
  'POST /projects/:id/ppe/issues/:issueId/receipt',
  'POST /projects/:id/ppe/issues/:issueId/files',
  'POST /projects/:id/ppe/issues/:issueId/return',
  'POST /projects/:id/ppe/issues/:issueId/replace',
  'POST /projects/:id/ppe/issues/:issueId/void',
  // Sprint 15
  // Sprint 16: environment and emergency
  'POST /environment-settings/waste-types',
  'PATCH /environment-settings/waste-types/:id',
  'POST /environment-settings/waste-types/:id/retire',
  'POST /environment-settings/waste-types/:id/reactivate',
  'POST /projects/:id/waste-records',
  'PATCH /projects/:id/waste-records/:recordId',
  'POST /projects/:id/waste-records/:recordId/void',
  'POST /projects/:id/waste-records/:recordId/actions',
  'POST /projects/:id/waste-records/:recordId/files',
  'DELETE /projects/:id/waste-records/:recordId/files/:fileId',
  'POST /projects/:id/emergency/contacts',
  'PUT /projects/:id/emergency/contacts/order',
  'POST /projects/:id/emergency/contacts/copy',
  'PATCH /projects/:id/emergency/contacts/:contactId',
  'DELETE /projects/:id/emergency/contacts/:contactId',
  'POST /projects/:id/emergency/plan',
  'PUT /projects/:id/emergency/plan/:revisionId',
  'DELETE /projects/:id/emergency/plan/:revisionId',
  'POST /projects/:id/emergency/plan/:revisionId/transitions',
  'POST /projects/:id/emergency/plan/:revisionId/confirm',
  'POST /projects/:id/emergency/plan/:revisionId/files',
  'DELETE /projects/:id/emergency/plan/:revisionId/files/:fileId',
  'POST /projects/:id/emergency/drills',
  'PATCH /projects/:id/emergency/drills/:recordId',
  'POST /projects/:id/emergency/drills/:recordId/transitions',
  'POST /projects/:id/emergency/drills/:recordId/participants',
  'PATCH /projects/:id/emergency/drills/:recordId/participants',
  'PATCH /projects/:id/emergency/drills/:recordId/participants/:participantId',
  'DELETE /projects/:id/emergency/drills/:recordId/participants/:participantId',
  'POST /projects/:id/emergency/drills/:recordId/improvements',
  'PATCH /projects/:id/emergency/drills/:recordId/improvements/:improvementId',
  'DELETE /projects/:id/emergency/drills/:recordId/improvements/:improvementId',
  'POST /projects/:id/emergency/drills/:recordId/improvements/:improvementId/actions',
  'POST /projects/:id/emergency/drills/:recordId/files',
  'DELETE /projects/:id/emergency/drills/:recordId/files/:fileId',
  'POST /projects/:id/emergency/responses',
  'PATCH /projects/:id/emergency/responses/:recordId',
  'POST /projects/:id/emergency/responses/:recordId/entries',
  'POST /projects/:id/emergency/responses/:recordId/transitions',
  'POST /projects/:id/emergency/responses/:recordId/improvements',
  'PATCH /projects/:id/emergency/responses/:recordId/improvements/:improvementId',
  'DELETE /projects/:id/emergency/responses/:recordId/improvements/:improvementId',
  'POST /projects/:id/emergency/responses/:recordId/improvements/:improvementId/actions',
  'POST /projects/:id/emergency/responses/:recordId/files',
  'DELETE /projects/:id/emergency/responses/:recordId/files/:fileId',
  'POST /equipment-settings/categories',
  'PATCH /equipment-settings/categories/:id',
  'POST /equipment-settings/categories/:id/retire',
  'POST /equipment-settings/categories/:id/reactivate',
  'PATCH /equipment/:equipmentId',
  'POST /equipment/:equipmentId/files',
  'POST /equipment/:equipmentId/schedules',
  'POST /equipment/:equipmentId/schedules/:recordId/stop',
  'POST /equipment/:equipmentId/certificates',
  'POST /equipment/:equipmentId/certificates/:recordId/renew',
  'POST /equipment/:equipmentId/certificates/:recordId/void',
  'POST /equipment/:equipmentId/certificates/:recordId/file',
  'POST /equipment/:equipmentId/maintenance',
  'POST /equipment/:equipmentId/maintenance/:recordId/files',
  'POST /equipment/:equipmentId/maintenance/:recordId/void',
  'POST /equipment/:equipmentId/holds/:recordId/release',
  'DELETE /equipment/:equipmentId/files/:recordId',
  'PATCH /equipment/:equipmentId/schedules/:recordId',
  'POST /equipment/:equipmentId/retire',
  'POST /equipment/:equipmentId/reactivate',
  'POST /projects/:id/equipment',
  'POST /projects/:id/equipment/assign',
  'PATCH /projects/:id/equipment/:equipmentId',
  'POST /projects/:id/equipment/:equipmentId/files',
  'POST /projects/:id/equipment/:equipmentId/schedules',
  'POST /projects/:id/equipment/:equipmentId/schedules/:recordId/stop',
  'POST /projects/:id/equipment/:equipmentId/certificates',
  'POST /projects/:id/equipment/:equipmentId/certificates/:recordId/renew',
  'POST /projects/:id/equipment/:equipmentId/certificates/:recordId/void',
  'POST /projects/:id/equipment/:equipmentId/certificates/:recordId/file',
  'POST /projects/:id/equipment/:equipmentId/maintenance',
  'POST /projects/:id/equipment/:equipmentId/maintenance/:recordId/files',
  'POST /projects/:id/equipment/:equipmentId/maintenance/:recordId/void',
  'POST /projects/:id/equipment/:equipmentId/holds/:recordId/release',
  'DELETE /projects/:id/equipment/:equipmentId/files/:recordId',
  'PATCH /projects/:id/equipment/:equipmentId/schedules/:recordId',
  'PATCH /projects/:id/equipment/:equipmentId/assignment',
  'POST /projects/:id/equipment/:equipmentId/end-assignment',
  'POST /projects/:id/equipment/:equipmentId/report-unsafe',
  'POST /projects/:id/equipment/:equipmentId/holds/:recordId/files',
  'POST /projects/:id/equipment/:equipmentId/holds/:recordId/actions',
  // Sprint 17
  'POST /documents',
  'POST /documents/folders',
  'PATCH /documents/folders/:folderId',
  'DELETE /documents/folders/:folderId',
  'POST /documents/move',
  'PATCH /documents/:documentId',
  'DELETE /documents/:documentId',
  'POST /documents/:documentId/versions',
  'PUT /documents/:documentId/follow',
  'DELETE /documents/:documentId/follow',
  'PUT /documents/:documentId/access',
  'POST /projects/:id/documents',
  'POST /projects/:id/documents/folders',
  'PATCH /projects/:id/documents/folders/:folderId',
  'DELETE /projects/:id/documents/folders/:folderId',
  'POST /projects/:id/documents/move',
  'PATCH /projects/:id/documents/:documentId',
  'DELETE /projects/:id/documents/:documentId',
  'POST /projects/:id/documents/:documentId/versions',
  'PUT /projects/:id/documents/:documentId/follow',
  'DELETE /projects/:id/documents/:documentId/follow',
  'PUT /projects/:id/documents/:documentId/access',
  'POST /documents/:id/restore',
  'POST /document-settings/categories',
  'PATCH /document-settings/categories/:id',
  'POST /document-settings/categories/:id/retire',
  'POST /document-settings/categories/:id/reactivate',
];

/** Base-domain only, never reached in a company context. */
const PLATFORM_ONLY = /^\/(registrations|platform)(\/|$)/;

describe('PLT-11 read-only allow-list', () => {
  it('every company write route is either blocked or reviewed as allowed', () => {
    const writes = createApp()
      .routes.filter((route) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(route.method))
      .map((route) => ({ method: route.method, path: route.path.replace(/^\/api\/v1/, '') }))
      .filter((route) => !PLATFORM_ONLY.test(route.path));
    const seen = new Set(writes.map((route) => `${route.method} ${route.path}`));

    for (const route of writes) {
      const key = `${route.method} ${route.path}`;
      const allowed = isAllowedInReadOnly(route.path);
      if (allowed) expect(REVIEWED_ALLOWED, `${key} is allowed but not reviewed`).toContain(key);
      else expect(REVIEWED_BLOCKED, `${key} is blocked but not reviewed`).toContain(key);
    }
    for (const key of [...REVIEWED_ALLOWED, ...REVIEWED_BLOCKED]) {
      expect(seen, `${key} is listed but no longer exists`).toContain(key);
    }
  });
});
