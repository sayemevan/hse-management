import {
  buildPaginationMeta,
  type ExtendTrialRequest,
  extendedTrialEnd,
  generateId,
  type Language,
  type liftSuspensionRequestSchema,
  type PaginationMeta,
  PLATFORM_LIMITS,
  type PlatformCompanyDetailDto,
  type PlatformCompanyListItemDto,
  type PlatformCompanyListQuery,
  type PlatformCompanyStatus,
  type SuspendCompanyRequest,
  type TrialBlock,
} from '@hse/shared';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import { NotFoundError, ValidationError } from '../../core/errors/app-error';
import { companyUrl } from '../../core/http/public-urls';
import { isGuardFailure } from '../../database/guard';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { EnqueuedEmail } from '../../platform/email';
import { NotificationService } from '../../platform/notification';
import { type CompanyRow, CompanySuspensionRepository } from '../company';
import {
  CompanyStatusConflictError,
  limitsOf,
  planName,
  type SubscriptionAccess,
  TrialExtensionLimitError,
  TrialExtensionRepository,
  TrialNotExtendableError,
} from '../subscription';
import type { BillingContext } from './billing.context';
import { planIdsOf, toPaymentDto } from './payment-mapper';
import { afterTransition, needsRecording, recordTransition } from './subscription-transitions';

const LISTED: readonly string[] = ['active', 'read_only', 'suspended'];

const isUniqueFailure = (error: unknown): boolean => {
  const { message, cause } = (error ?? {}) as { message?: unknown; cause?: unknown };
  return /UNIQUE constraint failed/i.test(
    `${String(message)} ${String((cause as { message?: unknown } | undefined)?.message ?? cause)}`,
  );
};

/** The System Owner's Companies pages: suspension (US-117) and trial extension (US-116). */
export class CompanyAdministrationService {
  private readonly suspensions: CompanySuspensionRepository;
  private readonly extensions: TrialExtensionRepository;

  constructor(private readonly ctx: BillingContext) {
    this.suspensions = new CompanySuspensionRepository(ctx.deps.db);
    this.extensions = new TrialExtensionRepository(ctx.deps.db);
  }

  async list(
    query: PlatformCompanyListQuery,
    language: Language,
  ): Promise<{ items: PlatformCompanyListItemDto[]; meta: PaginationMeta }> {
    // The state follows from the dates and the clock (T-22), so it can't be filtered in SQL.
    const all = await this.ctx.subscriptions.accessForAll(this.ctx.lifecycle);
    const companies = new Map(
      (await this.ctx.companies.search(query.search, query.status)).map((row) => [row.id, row]),
    );
    const items = all
      .flatMap((access) => {
        const company = companies.get(access.subscription.companyId);
        if (!company || !LISTED.includes(company.status)) return [];
        if (query.state && access.state !== query.state) return [];
        return [toListItem(company, access, language)];
      })
      .sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
    const start = (query.page - 1) * query.pageSize;
    return {
      items: items.slice(start, start + query.pageSize),
      meta: buildPaginationMeta(query, items.length),
    };
  }

  async detail(id: string, language: Language): Promise<PlatformCompanyDetailDto> {
    const { company, access } = await this.require(id);
    const [payments, extensions, suspensions, usage, administrators] = await Promise.all([
      this.ctx.payments.listForCompany(id),
      this.extensions.list(id),
      this.suspensions.list(id),
      this.ctx.usage(id),
      this.ctx.accounts.listActiveCompanyAdministrators(id, company.defaultLanguage),
    ]);
    const [plans, names] = await Promise.all([
      this.ctx.subscriptions.plansById(planIdsOf(payments)),
      this.ctx.accounts.namesById([
        ...new Set([
          ...extensions.map((row) => row.createdBy),
          ...suspensions.flatMap((row) => [row.suspendedBy, ...(row.liftedBy ? [row.liftedBy] : [])]),
        ]),
      ]),
    ]);
    const used = extensions.reduce((sum, row) => sum + row.days, 0);
    return {
      ...toListItem(company, access, language),
      city: company.city,
      countryCode: company.countryCode,
      contactEmail: company.contactEmail,
      contactPhone: company.contactPhone,
      billingCycle: access.subscription.billingCycle,
      trialEndsAt: access.dates.trialEndsAt,
      currentPeriodEnd: access.dates.currentPeriodEnd,
      graceEndsAt: access.graceEndsAt,
      usage,
      limits: limitsOf(access.plan),
      administrators: administrators.map(({ id: userId, fullName, email }) => ({
        id: userId,
        fullName,
        email,
      })),
      payments: payments.map((row) => toPaymentDto(row, plans, language)),
      extensions: extensions.map((row) => ({
        id: row.id,
        previousEnd: row.previousEnd.getTime(),
        newEnd: row.newEnd.getTime(),
        days: row.days,
        reason: row.reason,
        createdAt: row.createdAt.getTime(),
        createdByName: names.get(row.createdBy) ?? null,
      })),
      suspensions: suspensions.map((row) => ({
        id: row.id,
        reason: row.reason,
        reasonSent: row.reasonSent,
        suspendedAt: row.suspendedAt.getTime(),
        suspendedByName: names.get(row.suspendedBy) ?? null,
        liftedAt: row.liftedAt?.getTime() ?? null,
        liftedByName: row.liftedBy ? (names.get(row.liftedBy) ?? null) : null,
        liftNote: row.liftNote,
      })),
      trial: {
        daysLeft: PLATFORM_LIMITS.extensionDaysTotal - used,
        blocked: trialBlock(company, access, used),
      },
    };
  }

  /** US-117 FR-2, T-178: one batch; the cache is cleared afterwards. */
  async suspend(id: string, input: SuspendCompanyRequest, principal: Principal): Promise<void> {
    const { company } = await this.require(id);
    if (company.status !== 'active' && company.status !== 'read_only') {
      throw new CompanyStatusConflictError(company.status);
    }
    if (input.confirmSlug.trim() !== company.slug) {
      throw new ValidationError([{ path: 'confirmSlug', message: 'confirmMismatch' }]);
    }
    const now = this.ctx.now();
    const [admins, sessionsEnded] = await Promise.all([
      this.ctx.accounts.listActiveCompanyAdministrators(company.id, company.defaultLanguage),
      this.ctx.accounts.countCompanySessions(company.id, now),
    ]);
    const emails = admins.map((admin) =>
      this.ctx.emails.enqueue({
        template: 'company.suspended',
        to: admin.email,
        language: admin.language,
        companyId: company.id,
        data: {
          fullName: admin.fullName,
          companyName: company.name,
          reason: input.sendReason ? input.reason : null,
        },
      }),
    );
    await this.commit(company, [
      ...this.suspensions.suspend({
        id: generateId(),
        companyId: company.id,
        reason: input.reason,
        reasonSent: input.sendReason,
        actorId: principal.userId,
        now,
      }),
      this.ctx.accounts.endCompanySessions(company.id, now),
      this.ctx.audit.entry({
        action: 'company.suspended',
        actorUserId: principal.userId,
        companyId: company.id,
        entityType: 'company',
        entityId: company.id,
        oldValue: { status: company.status },
        newValue: { status: 'suspended', reason: input.reason, sessionsEnded },
      }),
      ...emails.map((email) => email.statement),
    ]);
    await this.after(company, emails);
  }

  /** US-117 FR-5, FR-6: the state follows from the dates as they are now (O-366). */
  async lift(
    id: string,
    input: z.output<typeof liftSuspensionRequestSchema>,
    principal: Principal,
  ): Promise<void> {
    const { company, access } = await this.require(id);
    if (company.status !== 'suspended') throw new CompanyStatusConflictError(company.status);
    const now = this.ctx.now();
    const status = access.state === 'read_only' ? 'read_only' : 'active';
    const admins = await this.ctx.accounts.listActiveCompanyAdministrators(
      company.id,
      company.defaultLanguage,
    );
    const emails = admins.map((admin) =>
      this.ctx.emails.enqueue({
        template: 'company.suspension_lifted',
        to: admin.email,
        language: admin.language,
        companyId: company.id,
        data: {
          fullName: admin.fullName,
          companyName: company.name,
          readOnly: status === 'read_only',
          signInUrl: companyUrl(this.ctx.deps.config, company.slug, '/login'),
        },
      }),
    );
    await this.commit(company, [
      ...this.suspensions.lift({
        companyId: company.id,
        status,
        note: input.note ?? null,
        actorId: principal.userId,
        now,
      }),
      // A sign-in that ran beside the suspension may have left a session behind.
      this.ctx.accounts.endCompanySessions(company.id, now),
      ...(needsRecording(access)
        ? recordTransition(this.ctx, access, { ...company, status }, principal.userId)
        : []),
      this.ctx.audit.entry({
        action: 'company.suspension_lifted',
        actorUserId: principal.userId,
        companyId: company.id,
        entityType: 'company',
        entityId: company.id,
        oldValue: { status: 'suspended' },
        newValue: { status, note: input.note ?? null },
      }),
      ...emails.map((email) => email.statement),
    ]);
    await this.after(company, emails);
  }

  /** US-116, T-180: only the end moves; the state follows from the dates. */
  async extendTrial(id: string, input: ExtendTrialRequest, principal: Principal): Promise<void> {
    const { company, access } = await this.require(id);
    const used = (await this.extensions.list(id)).reduce((sum, row) => sum + row.days, 0);
    const blocked = trialBlock(company, access, used);
    if (blocked === 'paid' || blocked === 'suspended') throw new TrialNotExtendableError(blocked);
    const left = PLATFORM_LIMITS.extensionDaysTotal - used;
    if (input.days > left) throw new TrialExtensionLimitError(left);
    const previousEnd = access.dates.trialEndsAt;
    if (previousEnd === null) throw new TrialNotExtendableError('paid');
    if (previousEnd !== input.expectedTrialEnd) throw new CompanyStatusConflictError(company.status);

    const now = this.ctx.now();
    const newEnd = extendedTrialEnd(previousEnd, input.days, now, company.timeZone);
    const extended = this.ctx.subscriptions.withTrialEnd(access, newEnd, this.ctx.lifecycle);
    const admins = await this.ctx.accounts.listActiveCompanyAdministrators(
      company.id,
      company.defaultLanguage,
    );
    const emails = admins.map((admin) =>
      this.ctx.emails.enqueue({
        template: 'subscription.trial_extended',
        to: admin.email,
        language: admin.language,
        companyId: company.id,
        data: {
          fullName: admin.fullName,
          companyName: company.name,
          trialEndsAt: newEnd,
          timeZone: company.timeZone,
          subscriptionUrl: companyUrl(this.ctx.deps.config, company.slug, '/settings/subscription'),
        },
      }),
    );
    const extension = generateId();
    await this.commit(company, [
      // First: the unique index refuses a second extension from the same end (FR-6).
      this.extensions.create({
        id: extension,
        companyId: company.id,
        subscriptionId: access.subscription.id,
        previousEnd: new Date(previousEnd),
        newEnd: new Date(newEnd),
        days: input.days,
        reason: input.reason.trim(),
        createdAt: new Date(now),
        createdBy: principal.userId,
      }),
      this.extensions.moveEnd(access.subscription.id, newEnd, principal.userId, now),
      ...recordTransition(this.ctx, extended, company, principal.userId),
      this.ctx.audit.entry({
        action: 'subscription.trial_extended',
        actorUserId: principal.userId,
        companyId: company.id,
        entityType: 'subscription',
        entityId: access.subscription.id,
        oldValue: { trialEndsAt: previousEnd },
        newValue: { trialEndsAt: newEnd, days: input.days, reason: input.reason.trim() },
      }),
      ...new NotificationService(this.ctx.deps.db, this.ctx.deps.clock).entries({
        type: 'subscription.trial_extended',
        companyId: company.id,
        entityType: 'subscription',
        entityId: extension,
        actorUserId: null,
        params: { deadline: newEnd },
        recipients: admins.map((admin) => admin.id),
      }),
      ...emails.map((email) => email.statement),
    ]);
    await this.after(company, emails);
  }

  private async after(company: CompanyRow, emails: EnqueuedEmail[]): Promise<void> {
    try {
      await afterTransition(this.ctx, company);
    } catch (error) {
      // US-117: the change counts; sessions and sign-in read the database (T-178).
      this.ctx.deps.logger.error('tenant cache not cleared', { error, companyId: company.id });
    }
    await this.ctx.publish(emails.map((email) => email.job));
  }

  private async commit(company: CompanyRow, statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.deps.db).add(...statements).commit();
    } catch (error) {
      if (!isGuardFailure(error) && !isUniqueFailure(error)) throw error;
      const current = await this.ctx.companies.findById(company.id);
      throw new CompanyStatusConflictError(current?.status ?? company.status);
    }
  }

  private async require(id: string): Promise<{ company: CompanyRow; access: SubscriptionAccess }> {
    const [company, access] = await Promise.all([
      this.ctx.companies.findById(id),
      this.ctx.access(id),
    ]);
    if (!company || !access) throw new NotFoundError();
    return { company, access };
  }
}

function trialBlock(
  company: CompanyRow,
  access: SubscriptionAccess,
  used: number,
): TrialBlock | null {
  // O-363: a confirmed payment always sets a period, also one that has ended.
  if (access.dates.currentPeriodEnd !== null || access.dates.trialEndsAt === null) return 'paid';
  if (company.status === 'suspended') return 'suspended';
  return used >= PLATFORM_LIMITS.extensionDaysTotal ? 'limit' : null;
}

function toListItem(
  company: CompanyRow,
  access: SubscriptionAccess,
  language: Language,
): PlatformCompanyListItemDto {
  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    timeZone: company.timeZone,
    status: company.status as PlatformCompanyStatus,
    planName: planName(access.plan, language),
    state: access.state,
    deadline: access.deadline,
    readOnlySince: access.readOnlySince,
    createdAt: company.createdAt.getTime(),
  };
}
