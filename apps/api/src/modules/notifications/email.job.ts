import { sql } from 'drizzle-orm';

import type { JobContext, JobResult, ScheduledJob } from '../../platform/jobs';
import { CompanyRepository } from '../company';
import { NotificationEmailService, summaryMoment } from './notification-email.service';

/**
 * People in one run. A Worker may ask the database 1,000 things in one run; whoever is left waits
 * 15 minutes. Their rows keep their state, so nobody is forgotten.
 */
const PEOPLE_PER_RUN = 100;

/**
 * T-184: every 15 minutes, the emails made from stored notifications: "at once" for what is new,
 * and the daily summary for whoever is due. Only companies in operation (T-179); the rows of a
 * suspended one wait. One person's failure doesn't stop the others.
 */
export const notificationEmailJob: ScheduledJob = {
  name: 'notifications.email',
  async run({ db, env, config, logger, clock }: JobContext): Promise<JobResult> {
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const { at, day } = summaryMoment(clock());
    const people = await db.all<{ userId: string; companyId: string }>(sql`
      select n.recipient_user_id as userId, n.company_id as companyId, min(n.created_at) as oldest
      from notification n
      join company c on c.id = n.company_id and c.status in ('active', 'read_only')
      where n.email_state = 'waiting'
        or (n.email_state = 'for_summary' and n.created_at < ${at} and not exists (
          select 1 from reminder_log r
          where r.key = 'notification-summary:' || n.recipient_user_id || ':' || ${day}))
      group by n.recipient_user_id, n.company_id
      order by oldest
      limit ${PEOPLE_PER_RUN}`);
    const companies = new Map(
      (
        await new CompanyRepository(db).findOperatingByIds([
          ...new Set(people.map((person) => person.companyId)),
        ])
      ).map((company) => [company.id, company]),
    );
    const service = new NotificationEmailService({ db, config, queue: env.JOBS, logger, clock });
    for (const { userId, companyId } of people) {
      const company = companies.get(companyId);
      if (!company) continue;
      result.processed += 1;
      try {
        result.changed += await service.deliver(userId, company);
      } catch (error) {
        result.failed += 1;
        logger.error('notification email failed', { error, userId });
      }
    }
    return result;
  },
};
