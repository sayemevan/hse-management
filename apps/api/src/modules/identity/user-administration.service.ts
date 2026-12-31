import {
  type AdminPasswordResetDto,
  type EndAccessRequest,
  type GiveAccessRequest,
  type Language,
  maskEmail,
  permissionDefinition,
  type UpdateUserDetailsRequest,
  type UserAction,
  type UserDeviceDto,
  USER_LIMITS,
} from '@hse/shared';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { isGuardFailure } from '../../database/guard';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { ActivityService, changedFields } from '../../platform/activity';
import type { AuditAction } from '../../platform/audit-log';
import type { JobMessage } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import { CompanyReadOnlyError } from '../company';
import { PlanLimitService } from '../subscription';
import type { IdentityContext } from './identity.context';
import {
  AdminResetLimitError,
  CannotActOnSelfError,
  EmailTakenSinceError,
  LastAdministratorError,
  SessionNotFoundError,
  UserHasMoreRightsError,
  UserNotFoundError,
  UserStatusConflictError,
} from './identity.errors';
import type { UserRow } from './identity.schema';
import type { PermissionResolver } from './permission-matrix';
import { ProjectAudience } from './project-audience';
import { tenantUrl } from './tenant-urls';

const HOUR_MS = 3_600_000;
const ADMINISTRATOR = 'company_administrator';

/** The project of an ended role, for its timeline entry (T-35: identity never reads projects). */
export interface ProjectLabel {
  code: string;
  name: string;
}

export interface AdministrationView {
  actions: UserAction[];
  blockedBy: 'last_administrator' | null;
}

/**
 * US-082, US-115 (T-175): everything an administrator does to another user's account. Each
 * change is one batch: status, sessions, open links, audit entry. Every request checks its
 * session in the database, so access ends with the batch.
 */
export class UserAdministrationService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly company: TenantCompany,
    private readonly principal: Principal,
    private readonly resolver: PermissionResolver,
  ) {}

  /** What the reader may do with this user now (US-082 API). */
  async allowed(account: UserRow): Promise<AdministrationView> {
    const none: AdministrationView = { actions: [], blockedBy: null };
    if (account.id === this.principal.userId) return none;
    if (account.status === 'pending_invitation' && account.deletedAt) return none;
    const mine = await this.resolver.companyPermissions(this.principal.userId, this.company.id);
    const change = mine.has('users.status.change');
    const reset = mine.has('users.access.reset');
    if ((!change && !reset) || (await this.hasMoreRights(account))) return none;

    const writable = !this.company.readOnly;
    const last = change && account.status === 'active' && (await this.isLastAdministrator(account));
    const actions: UserAction[] = [];
    if (change && writable && account.status !== 'archived') actions.push('edit');
    if (account.status === 'active') {
      if (change && !last) actions.push('suspend', 'archive');
      if (reset) actions.push('reset_password', 'end_sessions');
      if (reset && this.lockedUntil(account) !== null) actions.push('unlock');
    }
    if (change && account.status === 'suspended') actions.push('reactivate', 'archive');
    if (change && writable && account.status === 'archived') actions.push('restore');
    return { actions, blockedBy: last ? 'last_administrator' : null };
  }

  /** The end of a running lock after failed sign-ins (US-115 FR-1). */
  lockedUntil(account: UserRow): number | null {
    const until = account.lockedUntil?.getTime();
    return until !== undefined && until > this.ctx.now() ? until : null;
  }

  /** US-082 FR-3: access ends with this batch. Returns the number of sessions ended. */
  async suspend(userId: string, input: EndAccessRequest): Promise<number> {
    const account = await this.target(userId, input.expectedStatus, ['active']);
    await this.assertNotLastAdministrator(account);
    const now = this.ctx.now();
    const { statements, sessionsEnded } = await this.endAccess(account, now);
    await this.commit(account, [
      this.ctx.users.changeStatus(account, 'suspended', input.reason, this.principal.userId, now),
      ...(await this.guards(account, now)),
      ...statements,
      this.audit('user.suspended', account, {
        oldValue: { status: account.status },
        newValue: { status: 'suspended', reason: input.reason, sessionsEnded },
      }),
      this.told('user.suspended', account),
      ...(await this.tellAdministrators('user.suspended', account)),
    ]);
    return sessionsEnded;
  }

  /** US-082 FR-4: same password, same roles. */
  async reactivate(userId: string, input: GiveAccessRequest): Promise<void> {
    const account = await this.target(userId, input.expectedStatus, ['suspended']);
    const now = this.ctx.now();
    await this.commit(account, [
      this.ctx.users.changeStatus(account, 'active', null, this.principal.userId, now),
      this.ctx.users.guardStatusChange(account.id, 'active', now),
      this.audit('user.reactivated', account, {
        oldValue: { status: account.status },
        newValue: { status: 'active' },
      }),
      this.told('user.reactivated', account),
    ]);
  }

  /** US-082 FR-5: the person has left. Roles on projects end, the seat and the address are free. */
  async archive(
    userId: string,
    input: EndAccessRequest,
    labelsOf: (projectIds: string[]) => Promise<Map<string, ProjectLabel>>,
  ): Promise<number> {
    const account = await this.target(userId, input.expectedStatus, ['active', 'suspended']);
    await this.assertNotLastAdministrator(account);
    const now = this.ctx.now();
    const { statements, sessionsEnded } = await this.endAccess(account, now);

    const activity = new ActivityService(this.ctx.deps.db, this.ctx.deps.clock);
    const roles = (await this.ctx.roles.listAllForUser(account.id, this.company.id)).filter(
      (row) =>
        row.scopeLevel === 'project' &&
        row.projectId !== null &&
        (row.validUntil === null || row.validUntil.getTime() > now),
    );
    const labels = await labelsOf([...new Set(roles.flatMap((row) => row.projectId ?? []))]);
    for (const row of roles) {
      const project = labels.get(row.projectId ?? '');
      statements.push(
        this.ctx.roles.end(row.id, now, this.principal.userId),
        this.audit('user.project_role.removed', account, {
          projectId: row.projectId,
          oldValue: { roleCode: row.roleCode },
          newValue: { via: 'user_archived' },
        }),
        activity.entry({
          action: 'member.removed',
          companyId: this.company.id,
          projectId: row.projectId,
          entityType: 'user',
          entityId: account.id,
          actorUserId: this.principal.userId,
          snapshot: {
            projectCode: project?.code ?? '',
            projectName: project?.name ?? '',
            memberName: account.fullName,
            roleCode: row.roleCode,
          },
        }),
      );
    }

    await this.commit(account, [
      this.ctx.users.archive(account, input.reason, this.principal.userId, now),
      ...(await this.guards(account, now, 'archived')),
      ...statements,
      this.audit('user.archived', account, {
        oldValue: { status: account.status, workforceMemberId: account.workforceMemberId },
        newValue: {
          status: 'archived',
          reason: input.reason,
          sessionsEnded,
          projectRolesEnded: roles.length,
        },
      }),
      this.told('user.archived', account),
      ...(await this.tellAdministrators('user.archived', account)),
    ]);
    return sessionsEnded;
  }

  /** US-082 FR-6: with a free seat and an unused address. The person sets a new password. */
  async restore(userId: string, input: GiveAccessRequest): Promise<AdminPasswordResetDto> {
    if (this.company.readOnly) throw new CompanyReadOnlyError();
    const account = await this.target(userId, input.expectedStatus, ['archived']);
    const email = account.archivedEmail;
    if (!email) throw new UserNotFoundError();
    if (await this.ctx.users.emailExists(email)) throw new EmailTakenSinceError();
    await new PlanLimitService(this.ctx.subscriptions).assertCanAdd(
      this.company.id,
      'users',
      await this.ctx.users.countSeats(this.company.id),
    );
    const now = this.ctx.now();
    const link = await this.resetLink({ ...account, email }, 'restored');
    try {
      await this.commit(account, [
        this.ctx.users.restore(account.id, email, this.principal.userId, now),
        this.ctx.users.guardStatusChange(account.id, 'active', now),
        ...link.statements,
        this.audit('user.restored', account, {
          oldValue: { status: 'archived' },
          newValue: { status: 'active' },
        }),
        this.told('user.restored', account),
      ]);
    } catch (error) {
      // The unique index on the address decides when two requests arrive together.
      if (await this.ctx.users.emailExists(email)) throw new EmailTakenSinceError();
      throw error;
    }
    await this.ctx.publish([link.job]);
    return { sentTo: maskEmail(email) };
  }

  /** US-082 FR-9 (O-361): never the email address. */
  async updateDetails(userId: string, input: UpdateUserDetailsRequest): Promise<void> {
    if (this.company.readOnly) throw new CompanyReadOnlyError();
    const account = await this.target(userId);
    if (account.status === 'archived') throw new UserStatusConflictError(account.status);
    const before = { fullName: account.fullName, phone: account.phone };
    const changes = changedFields(before, { ...before, ...input });
    if (!changes) return;
    await new UnitOfWork(this.ctx.deps.db)
      .add(
        this.ctx.users.updateDetails(
          account.id,
          changes.after as { fullName?: string; phone?: string | null },
          this.principal.userId,
          this.ctx.now(),
        ),
        this.audit('user.details.updated', account, {
          oldValue: changes.before,
          newValue: changes.after,
        }),
      )
      .commit();
  }

  /** US-119 (T-190): the entry for the activity center, never with the reason. */
  private told(
    action: 'user.suspended' | 'user.reactivated' | 'user.archived' | 'user.restored',
    account: UserRow,
  ): Statement {
    return new ActivityService(this.ctx.deps.db, this.ctx.deps.clock).entry({
      action,
      companyId: this.company.id,
      entityType: 'user',
      entityId: account.id,
      actorUserId: this.principal.userId,
      snapshot: { memberName: account.fullName },
    });
  }

  /** US-115 FR-2. A lock that has already ended counts as success. */
  async unlock(userId: string): Promise<void> {
    const account = await this.target(userId, undefined, ['active']);
    if (this.lockedUntil(account) === null && account.failedLoginCount === 0) return;
    await new UnitOfWork(this.ctx.deps.db)
      .add(
        this.ctx.users.recordFailedAttempt(account.id, 0, null),
        this.audit('auth.account.unlocked', account, {}),
      )
      .commit();
  }

  /**
   * US-115 FR-3 – FR-5: the link of US-002. With `blockCurrent` the old password and every
   * session stop working in the same batch. The administrator sees neither link nor password.
   */
  async sendPasswordReset(userId: string, blockCurrent: boolean): Promise<AdminPasswordResetDto> {
    const account = await this.target(userId, undefined, ['active']);
    const now = this.ctx.now();
    const sent = await this.ctx.audit.listForEntity(
      this.company.id,
      { type: 'user', id: account.id },
      {
        action: 'auth.password_reset.sent_by_admin',
        since: now - HOUR_MS,
        limit: USER_LIMITS.adminResetsPerHour,
      },
    );
    if (sent.length >= USER_LIMITS.adminResetsPerHour) throw new AdminResetLimitError();

    const link = await this.resetLink(account, blockCurrent ? 'blocked' : 'link');
    const ended = blockCurrent ? await this.endSessions(account, now) : null;
    await new UnitOfWork(this.ctx.deps.db)
      .add(
        ...link.statements,
        ...(blockCurrent
          ? [this.ctx.users.blockPassword(account.id, this.principal.userId, now)]
          : []),
        ...(ended?.statements ?? []),
        this.audit('auth.password_reset.sent_by_admin', account, {
          newValue: { blockCurrent, sessionsEnded: ended?.ids.length ?? 0 },
        }),
      )
      .commit();
    await this.ctx.publish([link.job]);
    return { sentTo: maskEmail(account.email) };
  }

  /** US-115 FR-6. */
  async devices(userId: string): Promise<UserDeviceDto[]> {
    const account = await this.target(userId, undefined, ['active']);
    const rows = await this.ctx.sessions.listActiveForUser(account.id, this.ctx.now());
    return rows.map((row) => ({
      id: row.id,
      deviceLabel: row.deviceLabel,
      browser: row.browser,
      lastActivityAt: row.lastActivityAt.getTime(),
    }));
  }

  /** US-115 FR-7: one device, or all of them. */
  async signOut(userId: string, sessionId?: string): Promise<void> {
    const account = await this.target(userId, undefined, ['active']);
    const now = this.ctx.now();
    if (sessionId !== undefined) {
      const session = await this.ctx.sessions.findForUser(sessionId, account.id);
      if (!session) throw new SessionNotFoundError();
      if (session.revokedAt) return;
    }
    const { statements } = await this.endSessions(account, now, sessionId);
    await new UnitOfWork(this.ctx.deps.db).add(...statements).commit();
  }

  // ---- Rules -----------------------------------------------------------------------------

  /** The user of this company, after the checks of US-082 FR-8 and FR-10. */
  private async target(
    userId: string,
    expected?: string,
    from?: readonly UserRow['status'][],
  ): Promise<UserRow> {
    const account = await this.ctx.users.findForAdministration(userId, this.company.id);
    if (!account) throw new UserNotFoundError();
    if (account.id === this.principal.userId) throw new CannotActOnSelfError();
    if (await this.hasMoreRights(account)) throw new UserHasMoreRightsError();
    if (
      (expected !== undefined && account.status !== expected) ||
      (from && !from.includes(account.status))
    ) {
      throw new UserStatusConflictError(account.status);
    }
    return account;
  }

  /**
   * T-177: the caller holds every company permission of the target's company role, and only a
   * Company Administrator administers another one, whatever the company gave to other roles.
   */
  private async hasMoreRights(account: UserRow): Promise<boolean> {
    const [mine, own, theirs] = await Promise.all([
      this.resolver.companyPermissions(this.principal.userId, this.company.id),
      this.companyRoles(this.principal.userId),
      this.companyRoles(account.id),
    ]);
    if (theirs.includes(ADMINISTRATOR) && !own.includes(ADMINISTRATOR)) return true;
    for (const role of theirs) {
      for (const code of await this.resolver.roleGrants(this.company.id, role)) {
        if (permissionDefinition(code)?.scope === 'company' && !mine.has(code)) return true;
      }
    }
    return false;
  }

  private async companyRoles(userId: string) {
    const rows = await this.resolver.activeRoles(userId);
    return rows
      .filter((row) => row.scopeLevel === 'company' && row.companyId === this.company.id)
      .map((row) => row.roleCode);
  }

  private async isLastAdministrator(account: UserRow): Promise<boolean> {
    if (!(await this.companyRoles(account.id)).includes(ADMINISTRATOR)) return false;
    return (
      (await this.ctx.roles.countOtherActiveAdministrators(
        this.company.id,
        account.id,
        this.ctx.now(),
      )) === 0
    );
  }

  private async assertNotLastAdministrator(account: UserRow): Promise<void> {
    if (account.status === 'active' && (await this.isLastAdministrator(account))) {
      throw new LastAdministratorError();
    }
  }

  /** T-176: checked again inside the batch, after the change. */
  private async guards(
    account: UserRow,
    now: number,
    status: 'suspended' | 'archived' = 'suspended',
  ): Promise<Statement[]> {
    const isAdministrator = (await this.companyRoles(account.id)).includes(ADMINISTRATOR);
    return [
      this.ctx.users.guardStatusChange(account.id, status, now),
      ...(isAdministrator ? [this.ctx.roles.guardAdministratorRemains(this.company.id, now)] : []),
    ];
  }

  private async commit(account: UserRow, statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.deps.db).add(...statements).commit();
    } catch (error) {
      if (!isGuardFailure(error)) throw error;
      const current = await this.ctx.users.findForAdministration(account.id, this.company.id);
      if (current && current.status !== account.status) {
        throw new UserStatusConflictError(current.status);
      }
      throw new LastAdministratorError();
    }
  }

  // ---- Statements ------------------------------------------------------------------------

  private async endAccess(account: UserRow, now: number) {
    // The number the device list shows; sessions that ended by themselves don't count.
    const active = await this.ctx.sessions.listActiveForUser(account.id, now);
    return {
      sessionsEnded: active.length,
      statements: [
        // Not by id: a session started since the count ends too.
        this.ctx.sessions.revokeAllForUser(account.id, 'admin', now),
        this.ctx.tokens.invalidateAll('password_reset', account.id),
      ] as Statement[],
    };
  }

  private async endSessions(account: UserRow, now: number, only?: string) {
    const ids =
      only === undefined
        ? (await this.ctx.sessions.listActiveForUser(account.id, now)).map((row) => row.id)
        : [only];
    const statements: Statement[] = [
      only === undefined
        ? this.ctx.sessions.revokeAllForUser(account.id, 'admin', now)
        : this.ctx.sessions.revoke(only, 'admin', now),
      ...ids.map((id) =>
        this.ctx.audit.entry({
          action: 'auth.session.revoked',
          actorUserId: this.principal.userId,
          companyId: this.company.id,
          entityType: 'user_session',
          entityId: id,
          newValue: { reason: 'admin', userId: account.id },
        }),
      ),
    ];
    return { ids, statements };
  }

  private async resetLink(
    account: Pick<UserRow, 'id' | 'email' | 'fullName' | 'preferredLanguage'>,
    kind: 'link' | 'blocked' | 'restored',
  ): Promise<{ statements: Statement[]; job: JobMessage }> {
    const { config, tenant } = this.ctx.deps;
    const { passwordResetTtlMs } = config.accounts;
    const token = await this.ctx.tokens.issue('password_reset', account.id, passwordResetTtlMs);
    const resetUrl = new URL(tenantUrl(config, tenant, '/reset-password'));
    resetUrl.searchParams.set('token', token.token);
    const language: Language = account.preferredLanguage ?? this.company.defaultLanguage;
    const email = this.ctx.emails.enqueue({
      template: 'auth.password_reset_by_admin',
      to: account.email,
      language,
      companyId: this.company.id,
      data: {
        fullName: account.fullName,
        companyName: this.company.name,
        minutes: Math.round(passwordResetTtlMs / 60_000),
        kind,
      },
      secrets: { resetUrl: resetUrl.toString() },
    });
    return {
      // US-002 FR-2: only the newest link works.
      statements: [
        this.ctx.tokens.invalidateAll('password_reset', account.id),
        token.statement,
        email.statement,
      ],
      job: email.job,
    };
  }

  /** The other active Company Administrators, in the app (US-082 § Notifications). */
  private async tellAdministrators(
    type: 'user.suspended' | 'user.archived',
    account: UserRow,
  ): Promise<Statement[]> {
    const administrators = await new ProjectAudience(
      this.ctx.deps.db,
      this.ctx.deps.clock,
    ).companyRoleHolders(this.company.id, [ADMINISTRATOR]);
    return new NotificationService(this.ctx.deps.db, this.ctx.deps.clock).entries({
      type,
      companyId: this.company.id,
      entityType: 'user',
      entityId: account.id,
      actorUserId: this.principal.userId,
      params: { userName: account.fullName },
      recipients: administrators.filter((id) => id !== account.id),
    });
  }

  private audit(
    action: AuditAction,
    account: UserRow,
    event: {
      projectId?: string | null;
      oldValue?: Record<string, unknown>;
      newValue?: Record<string, unknown>;
    },
  ): Statement {
    return this.ctx.audit.entry({
      action,
      actorUserId: this.principal.userId,
      companyId: this.company.id,
      entityType: 'user',
      entityId: account.id,
      ...event,
    });
  }
}
