import { accessEndingJob, notificationPurgeJob } from './modules/access';
import { subscriptionLifecycleJob } from './modules/billing';
import { purgeEndedSessionTokens } from './modules/identity';
import { RegistrationContext, runRegistrationMaintenance } from './modules/registration';
import { botCheckFor } from './platform/bot-check';
import { FileStorageService } from './platform/file-storage';
import { JobRunner, NO_WORK, type ScheduledJob } from './platform/jobs';
import { ppeExpiryJob } from './modules/ppe';
import { documentExpiryJob, documentPurgeJob } from './modules/document';
import { notificationEmailJob } from './modules/notifications';
import { workforceExpiryJob } from './modules/workforce';
import { actionDueJob } from './modules/action';
import { syncMaintenanceJob } from './modules/sync';
import { inspectionDueJob } from './modules/inspection';
import { emergencyDueJob } from './modules/emergency';
import { equipmentDueJob } from './modules/equipment';
import { safetyEventDueJob } from './modules/safety-event';
import { riskAssessmentReviewDueJob } from './modules/risk-assessment';
import { permitExpiryJob } from './modules/permit';
import { remindEndDatesPassed } from './modules/project';
import { remindTalksTomorrow } from './modules/toolbox-talk';
import { reportPurgeJob, reportRecoverJob } from './modules/report';

/**
 * The daily jobs, in the order they run (PLT-09, T-25). Each one is independent: a failure is
 * recorded in `job_run` and the next job still runs.
 */
const DAILY_JOBS: readonly ScheduledJob[] = [
  {
    name: 'sessions.purge',
    async run({ db, logger }) {
      await purgeEndedSessionTokens(db, logger);
      return NO_WORK;
    },
  },
  // Sprint 18 (O-341): before the file purge, so that a removed report's 30 days start today
  reportPurgeJob,
  {
    name: 'files.purge',
    async run({ db, env, clock }) {
      const purged = await new FileStorageService(db, env.FILES, clock).purgeDeletedFiles();
      return { processed: purged, changed: purged, failed: 0 };
    },
  },
  // Sprint 17 (T-155): right after the file purge
  documentPurgeJob,
  {
    name: 'registrations.maintenance',
    async run({ db, env, config, logger, clock, runId }) {
      const result = await runRegistrationMaintenance(
        new RegistrationContext({
          db,
          config,
          meta: { requestId: runId, ipAddress: null, userAgent: null },
          logger,
          queue: env.JOBS,
          cache: env.CACHE,
          botCheck: botCheckFor(config),
          clock,
        }),
      );
      const changed = result.removedUnverified + result.closedRejected;
      return { processed: changed, changed, failed: 0 };
    },
  },
  subscriptionLifecycleJob,
  // Sprint 6
  accessEndingJob,
  notificationPurgeJob,
  // Sprint 7
  workforceExpiryJob,
  // Sprint 14 (T-125): right after the workforce expiry job
  ppeExpiryJob,
  // Sprint 19 (US-074): right after the other certificates and dates
  documentExpiryJob,
  // Sprint 8
  actionDueJob,
  // Sprint 9
  syncMaintenanceJob,
  // Sprint 10
  inspectionDueJob,
  // Sprint 19 (US-073): the dates of projects and of their toolbox talks
  {
    name: 'projects.due',
    async run(context) {
      const parts = [await remindTalksTomorrow(context), await remindEndDatesPassed(context)];
      const sum = (key: 'processed' | 'changed' | 'failed') =>
        parts.reduce((total, part) => total + part[key], 0);
      return { processed: sum('processed'), changed: sum('changed'), failed: sum('failed') };
    },
  },
  // Sprint 15 (T-137): right after the inspection reminders
  equipmentDueJob,
  // Sprint 16 (T-151): right after the equipment reminders
  emergencyDueJob,
  // Sprint 11
  safetyEventDueJob,
  // Sprint 12
  riskAssessmentReviewDueJob,
];

export const dailyJobs = new JobRunner(DAILY_JOBS);

/**
 * Sprint 13 (T-107): jobs on the 15-minute cron, after the email recovery. Permit expiry works
 * on instants, so it runs often rather than daily.
 */
const FREQUENT_JOBS: readonly ScheduledJob[] = [
  permitExpiryJob,
  reportRecoverJob,
  // Sprint 19 (T-184): last, so that what the others just wrote goes out in the same run
  notificationEmailJob,
];

export const frequentJobs = new JobRunner(FREQUENT_JOBS);
