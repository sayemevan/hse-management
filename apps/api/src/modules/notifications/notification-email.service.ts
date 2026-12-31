import {
  generateId,
  LTR_ISOLATE,
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  notificationCategory,
  type NotificationParams,
  notificationSentence,
  type SentenceOptions,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';

import type { AppConfig } from '../../config/config';
import { companyUrl } from '../../core/http/public-urls';
import type { Logger } from '../../core/logging/logger';
import type { Database } from '../../database/client';
import { isGuardFailure } from '../../database/guard';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import {
  emailOutbox,
  EmailService,
  type EnqueuedEmail,
  NOTIFICATION_LINES_MAX,
} from '../../platform/email';
import { publishJobs, reminderLog } from '../../platform/jobs';
import {
  type EmailState,
  notification,
  NotificationPreferences,
  type NotificationRow,
} from '../../platform/notification';
import { type CompanyRow, CompanySettingsRepository } from '../company';
import { activeContact, PermissionResolver } from '../identity';
import { NotificationAccess } from './notification-access';

const HOUR_MS = 60 * 60 * 1000;
/** PLT-48: an "at once" email that is later than this would only confuse; it joins the summary. */
const INSTANT_MAX_AGE_MS = 24 * HOUR_MS;
/** O-375. */
export const INSTANT_EMAILS_PER_DAY = 10;
/** US-072 FR-6. */
const TITLE_MAX = 80;
const TITLES = [
  'actionTitle',
  'eventTitle',
  'assessmentTitle',
  'drillTitle',
  'responseTitle',
  'documentTitle',
] as const satisfies readonly (keyof NotificationParams)[];

/**
 * The daily reminder jobs start at 03:00 UTC and may take 15 minutes (the limit of a cron run), so
 * the summaries leave with the run after them: 06:15 in Riyadh (O-375).
 */
const SUMMARY_AT_MS = 3.25 * HOUR_MS;

/** The last moment summaries became due, and the day that names it in the reminder key. */
export function summaryMoment(now: number): { at: number; day: string } {
  const midnight = Math.floor(now / (24 * HOUR_MS)) * 24 * HOUR_MS;
  const today = midnight + SUMMARY_AT_MS;
  const at = now >= today ? today : today - 24 * HOUR_MS;
  return { at, day: new Date(at).toISOString().slice(0, 10) };
}

export const summaryKey = (userId: string, day: string) => `notification-summary:${userId}:${day}`;

interface Deps {
  db: Database;
  config: AppConfig;
  queue: Queue;
  logger: Logger;
  clock: () => number;
}

type Line = { text: string; url: string };

/**
 * US-072, T-184: turns one person's stored notifications into emails. Preferences and access are
 * read now, not when the notification was written. The emails and the new states are one batch: a
 * second run finds nothing, and a run at the same moment writes nothing.
 */
export class NotificationEmailService {
  private readonly emails: EmailService;
  private readonly preferences: NotificationPreferences;
  private readonly resolver: PermissionResolver;
  private readonly formats = new Map<string, Promise<Pick<SentenceOptions, 'dateFormat' | 'timeFormat'>>>();

  constructor(private readonly deps: Deps) {
    this.emails = new EmailService(deps.db, deps.clock);
    this.preferences = new NotificationPreferences(deps.db, deps.clock);
    this.resolver = new PermissionResolver(deps.db, deps.clock);
  }

  /** Returns how many emails were queued. */
  async deliver(userId: string, company: CompanyRow): Promise<number> {
    const { db, clock } = this.deps;
    const now = clock();
    const rows = await db
      .select()
      .from(notification)
      .where(
        and(
          eq(notification.recipientUserId, userId),
          eq(notification.companyId, company.id),
          inArray(notification.emailState, ['waiting', 'for_summary']),
        ),
      )
      .orderBy(asc(notification.createdAt), asc(notification.id))
      .all();
    if (rows.length === 0) return 0;

    const contact = await activeContact(db, userId);
    const states = new Map<string, EmailState>();
    if (contact?.companyId !== company.id) {
      for (const row of rows) states.set(row.id, 'skipped');
      await this.write(rows, states, [], []);
      return 0;
    }

    const choice = new Map(
      (await this.preferences.forUser(userId, company.id)).map((p) => [p.category, p.email]),
    );
    const instant: NotificationRow[] = [];
    const summary: NotificationRow[] = [];
    for (const row of rows) {
      // Read at the very moment it was written = the category is off in the app, not read.
      const read = row.readAt !== null && row.readAt.getTime() !== row.createdAt.getTime();
      const email = choice.get(notificationCategory(row.type)) ?? null;
      if (read || email === null || email === 'off') states.set(row.id, 'skipped');
      else if (
        row.emailState === 'waiting' &&
        email === 'instant' &&
        now - row.createdAt.getTime() <= INSTANT_MAX_AGE_MS
      )
        instant.push(row);
      else summary.push(row);
    }

    const access = new NotificationAccess(db, this.resolver, { userId, sessionId: '' }, company);
    const openable = async (list: NotificationRow[]) => {
      const allowed: NotificationRow[] = [];
      for (const row of list)
        if ((await access.target(row)).access) allowed.push(row);
        else states.set(row.id, 'skipped');
      return allowed;
    };
    const language = contact.preferredLanguage ?? company.defaultLanguage;
    const options: SentenceOptions = {
      ...(await this.formatOf(company)),
      timeZone: company.timeZone,
      locale: language,
    };
    const links = {
      companyName: company.name,
      notificationsUrl: this.url(company, '/notifications'),
      settingsUrl: this.url(company, '/profile/notifications'),
    };
    const queued: EnqueuedEmail[] = [];
    const reminders: Statement[] = [];

    const urgent = await openable(instant);
    if (urgent.length > 0) {
      if ((await this.instantToday(contact.email, company, now)) < INSTANT_EMAILS_PER_DAY) {
        // Urgent ones first, then the newest.
        const ordered = [...urgent].sort(
          (a, b) =>
            Number(notificationCategory(b.type) === 'urgent') -
              Number(notificationCategory(a.type) === 'urgent') ||
            b.createdAt.getTime() - a.createdAt.getTime(),
        );
        queued.push(
          this.emails.enqueue({
            template: 'notification.urgent',
            to: contact.email,
            language,
            companyId: company.id,
            data: {
              ...links,
              total: ordered.length,
              lines: ordered.slice(0, NOTIFICATION_LINES_MAX).map((row) => ({
                ...this.line(row, company, options),
                type: row.type,
                projectCode: (JSON.parse(row.params) as NotificationParams).projectCode ?? codeOf(row),
              })),
            },
          }),
        );
        for (const row of urgent) states.set(row.id, 'sent');
      } else summary.push(...urgent);
    }

    const { at, day } = summaryMoment(now);
    const due =
      summary.some((row) => row.createdAt.getTime() < at) &&
      !(await this.summarySent(userId, day));
    if (!due) for (const row of summary) states.set(row.id, 'for_summary');
    else {
      const lines = await openable(summary);
      if (lines.length > 0) {
        queued.push(
          this.emails.enqueue({
            template: 'notification.summary',
            to: contact.email,
            language,
            companyId: company.id,
            data: {
              ...links,
              at: now,
              timeZone: company.timeZone,
              sections: this.sections(lines, company, options),
            },
          }),
        );
        reminders.push(
          db.insert(reminderLog).values({
            id: generateId(),
            key: summaryKey(userId, day),
            companyId: company.id,
            template: 'notification.summary',
            sentAt: new Date(now),
          }),
        );
        for (const row of lines) states.set(row.id, 'sent');
      }
    }
    const written = await this.write(rows, states, queued, reminders);
    return written ? queued.length : 0;
  }

  private sections(rows: NotificationRow[], company: CompanyRow, options: SentenceOptions) {
    const by = new Map<NotificationCategory, NotificationRow[]>();
    for (const row of rows) {
      const category = notificationCategory(row.type);
      by.set(category, [...(by.get(category) ?? []), row]);
    }
    return NOTIFICATION_CATEGORIES.flatMap((category) => {
      const own = (by.get(category) ?? []).reverse();
      return own.length === 0
        ? []
        : [
            {
              category,
              total: own.length,
              lines: own
                .slice(0, NOTIFICATION_LINES_MAX)
                .map((row) => this.line(row, company, options)),
            },
          ];
    });
  }

  private line(row: NotificationRow, company: CompanyRow, options: SentenceOptions): Line {
    const params = JSON.parse(row.params) as NotificationParams;
    for (const field of TITLES) {
      const title = params[field];
      if (title && title.length > TITLE_MAX) params[field] = `${title.slice(0, TITLE_MAX - 1)}…`;
    }
    return {
      text: notificationSentence({ type: row.type, params }, options),
      url: this.url(company, `/notifications/open/${row.id}`),
    };
  }

  private url(company: CompanyRow, path: string): string {
    return companyUrl(this.deps.config, company.slug, path);
  }

  private formatOf(company: CompanyRow) {
    let found = this.formats.get(company.id);
    if (!found) {
      found = new CompanySettingsRepository(this.deps.db)
        .settingsFor(company.id, company.defaultLanguage, 0)
        .then(({ dateFormat, timeFormat }) => ({ dateFormat, timeFormat }));
      this.formats.set(company.id, found);
    }
    return found;
  }

  /** FR-7: today in the company's time zone. */
  private async instantToday(email: string, company: CompanyRow, now: number): Promise<number> {
    const start = zonedDayStart(zonedIsoDate(now, company.timeZone), company.timeZone);
    const row = await this.deps.db
      .select({ n: count() })
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.recipient, email),
          gte(emailOutbox.createdAt, new Date(start)),
          eq(emailOutbox.template, 'notification.urgent'),
        ),
      )
      .get();
    return row?.n ?? 0;
  }

  private async summarySent(userId: string, day: string): Promise<boolean> {
    const row = await this.deps.db
      .select({ id: reminderLog.id })
      .from(reminderLog)
      .where(eq(reminderLog.key, summaryKey(userId, day)))
      .get();
    return row !== undefined;
  }

  /** FR-6. False when another run was faster: it has sent the emails. */
  private async write(
    rows: NotificationRow[],
    states: Map<string, EmailState>,
    queued: EnqueuedEmail[],
    more: Statement[],
  ): Promise<boolean> {
    const { db, queue, logger } = this.deps;
    const list = (ids: string[]) => sql`(select value from json_each(${JSON.stringify(ids)}))`;
    const work = new UnitOfWork(db);
    const changed = rows.filter((row) => states.get(row.id) !== row.emailState);
    if (changed.length === 0 && queued.length === 0) return true;
    for (const from of ['waiting', 'for_summary'] as const) {
      const ids = rows.filter((row) => row.emailState === from).map((row) => row.id);
      if (ids.length === 0) continue;
      work.add(
        db
          .select({
            ok: sql<number>`case when count(*) = ${ids.length} then 1 else json('notifications changed') end`,
          })
          .from(notification)
          .where(
            and(sql`${notification.id} in ${list(ids)}`, eq(notification.emailState, from)),
          ) as unknown as Statement,
      );
    }
    work.add(...queued.map((email) => email.statement), ...more);
    for (const state of ['for_summary', 'sent', 'skipped'] as const) {
      const ids = changed.filter((row) => states.get(row.id) === state).map((row) => row.id);
      if (ids.length > 0)
        work.add(
          db
            .update(notification)
            .set({ emailState: state })
            .where(sql`${notification.id} in ${list(ids)}`),
        );
    }
    try {
      await work.commit();
    } catch (error) {
      if (!isGuardFailure(error)) throw error;
      logger.info('notifications handled by another run');
      return false;
    }
    await publishJobs(
      queue,
      queued.map((email) => email.job),
      logger,
    );
    return true;
  }
}

/** `RMX-02` of `RMX-02-EVT-0014`: some notifications carry the record's number only. */
function codeOf(row: NotificationRow): string {
  const params = JSON.parse(row.params) as NotificationParams;
  const reference = params.eventReference ?? params.permitReference ?? params.responseReference ?? '';
  return reference.replaceAll(LTR_ISOLATE, '').replace(/-[A-Z]+-\d+.*$/, '');
}
