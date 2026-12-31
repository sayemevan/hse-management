'use client';

import { INVITABLE_ROLES, USER_STATUS_FILTERS, type UserListItemDto } from '@hse/shared';
import { Mail, Search, UserPlus, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { PageNav } from '@/components/ui/page-nav';
import { Spinner } from '@/components/ui/spinner';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';

import { loadProjectOptions } from '@/modules/access/role-people';
import { useLoad } from '@/modules/app/use-load';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { companyService } from '@/modules/company-admin/company.service';

import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions } from '@/modules/filters/filter-defs';
import { useUrlFilters } from '@/modules/filters/use-url-filters';

import { InviteUserDialog } from './invite-user-dialog';
import { LockLeft } from './lock-left';
import { UserStatusBadge } from './user-status-badge';
import { usersService } from './users.service';

/** US-082 FR-1: kept in the address. */
const FILTERS = ['search', 'status', 'role', 'project', 'page'] as const;

type ListState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; items: UserListItemDto[]; total: number; totalPages: number };

/** Seats used and the plan limit, from the account summary (PLT-12 UI). */
const loadSeats = async () => {
  const info = await companyService.information();
  return info.account ? info.account.users : null;
};

/** Settings → Users (US-006): the company's users, invitations, resend and cancel. */
export function UsersScreen() {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const troles = useTranslations('roles');
  const errorMessage = useErrorMessage();
  const { date } = useDateFormat();
  const filters = useUrlFilters(FILTERS);
  const query = filters.values.search ?? '';
  const page = Math.max(1, Number(filters.values.page) || 1);
  const [search, setSearch] = useState(query);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<UserListItemDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // PLT-11 FR-7 and PLT-12: no invitations in read-only mode or at the plan's user limit.
  const readOnly = useReadOnly();
  const seats = useLoad(loadSeats, 'seats');
  const seatInfo = seats.status === 'ready' ? seats.value : null;
  const atLimit = seatInfo !== null && seatInfo.limit !== null && seatInfo.used >= seatInfo.limit;

  const projects = useOptions(loadProjectOptions);
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'status',
        label: t('filter.status'),
        options: USER_STATUS_FILTERS.map((value) => ({ value, label: t(`filter.${value}`) })),
      },
      {
        kind: 'select',
        name: 'role',
        label: t('role'),
        options: INVITABLE_ROLES.map((value) => ({ value, label: troles(value) })),
      },
      // Not every project is offered to everyone, so an unknown one stays in force.
      { kind: 'select', name: 'project', label: t('filter.project'), options: projects, partial: true },
    ],
    [t, troles, projects],
  );
  const filtered = defs.some((def) => def.kind === 'select' && filters.values[def.name]);
  const fetchPage = useCallback(() => {
    const values = JSON.parse(filters.key) as Record<string, string>;
    const { search: text = '', page: number, ...more } = values;
    return usersService.list(text, Math.max(1, Number(number) || 1), more);
  }, [filters.key]);
  const list = useLoad(fetchPage, filters.key);
  const load = list.reload;
  const state: ListState =
    list.status === 'ready'
      ? {
          status: 'ready',
          items: list.value.items,
          total: list.value.meta?.total ?? list.value.items.length,
          totalPages: list.value.meta?.totalPages ?? 1,
        }
      : list.status === 'error'
        ? { status: 'error', error: list.error }
        : { status: 'loading' };

  // Search as the user types, after a short pause.
  const { set } = filters;
  useEffect(() => {
    if (search.trim() === query) return;
    const timer = setTimeout(() => {
      set({ search: search.trim() || null });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [search, query, set]);

  const resend = async (user: UserListItemDto) => {
    setBusyId(user.id);
    setNotice(null);
    try {
      await usersService.resend(user.id);
      setNotice({ tone: 'success', text: t('resent', { email: user.email }) });
      load();
      seats.reload();
    } catch (error) {
      setNotice({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (user: UserListItemDto) => {
    setCancelTarget(null);
    setBusyId(user.id);
    setNotice(null);
    try {
      await usersService.cancel(user.id);
      setNotice({ tone: 'success', text: t('cancelled', { email: user.email }) });
      load();
      seats.reload();
    } catch (error) {
      setNotice({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const roleNames = (user: UserListItemDto) =>
    user.roleCodes.map((code) => troles(code as 'worker')).join(', ');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="text-muted-foreground">{t('intro')}</p>
        </div>
        <div className="flex flex-col gap-1 sm:items-end">
          <Button
            disabled={readOnly || atLimit}
            aria-describedby={readOnly || atLimit ? 'invite-blocked' : undefined}
            onClick={() => {
              setInviteOpen(true);
            }}
          >
            <UserPlus aria-hidden className="size-5" />
            {t('invite')}
          </Button>
          {seatInfo ? (
            <span className="text-sm text-muted-foreground">
              {seatInfo.limit === null
                ? t('seatsUnlimited', { used: seatInfo.used })
                : t('seatsOf', { used: seatInfo.used, limit: seatInfo.limit })}
            </span>
          ) : null}
        </div>
      </div>

      {readOnly || atLimit ? (
        <p id="invite-blocked" className="text-sm text-muted-foreground">
          {readOnly ? t('readOnlyHint') : t('limitReached')}
        </p>
      ) : null}

      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}

      <div className="relative max-w-md">
        <label htmlFor="user-search" className="sr-only">
          {t('search')}
        </label>
        <Search
          aria-hidden
          className="pointer-events-none absolute inset-y-0 start-3 my-auto size-5 text-muted-foreground"
        />
        <Input
          id="user-search"
          type="search"
          className="ps-11"
          placeholder={t('search')}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
      </div>
      <FilterBar filters={filters} defs={defs} />

      {state.status === 'loading' ? (
        <div className="flex items-center gap-3" role="status">
          <Spinner />
          {tc('loading')}
        </div>
      ) : null}

      {state.status === 'error' ? (
        <div className="flex flex-col items-start gap-3">
          <Alert tone="danger">{errorMessage(state.error)}</Alert>
          <Button variant="secondary" onClick={load}>
            {tc('retry')}
          </Button>
        </div>
      ) : null}

      {state.status === 'ready' && state.items.length === 0 ? (
        <Card>
          <p className="text-muted-foreground">{query || filtered ? t('noResults') : t('empty')}</p>
        </Card>
      ) : null}

      {state.status === 'ready' && state.items.length > 0 ? (
        <>
          <p className="text-sm text-muted-foreground">{t('count', { count: state.total })}</p>
          <ul className="flex flex-col gap-3 lg:hidden">
            {state.items.map((user) => {
              const pending =
                user.status === 'invitation_pending' || user.status === 'invitation_expired';
              return (
                <li key={user.id}>
                  <Card className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/settings/users/${user.id}`}
                          className="font-semibold text-primary underline-offset-4 hover:underline"
                        >
                          <bdi>{user.fullName}</bdi>
                        </Link>
                        <UserStatusBadge status={user.status} />
                        <LockLeft until={user.lockedUntil} />
                      </div>
                      <bdi dir="ltr" className="truncate self-start text-sm text-muted-foreground">
                        {user.email}
                      </bdi>
                      <span className="text-sm text-muted-foreground">
                        {roleNames(user)}
                        {user.projectCount > 0
                          ? ` · ${t('projectCount', { count: user.projectCount })}`
                          : null}
                      </span>
                      {pending ? (
                        <span className="text-sm text-muted-foreground">
                          {user.status === 'invitation_expired'
                            ? t('expiredOn', { date: date(user.invitationExpiresAt) })
                            : t('sentOn', {
                                sent: date(user.invitationSentAt),
                                expires: date(user.invitationExpiresAt),
                              })}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {t('lastSignIn', { date: date(user.lastLoginAt) })}
                        </span>
                      )}
                    </div>
                    {pending ? (
                      <div className="flex gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={readOnly || busyId === user.id}
                          onClick={() => void resend(user)}
                        >
                          <Mail aria-hidden className="size-4" />
                          {t('resend')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly || busyId === user.id}
                          onClick={() => {
                            setCancelTarget(user);
                          }}
                        >
                          <X aria-hidden className="size-4" />
                          {t('cancelInvitation')}
                        </Button>
                      </div>
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-background lg:block">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  {[t('fullName'), t('role'), t('filter.projects'), t('filter.status'), t('filter.lastSignIn')].map(
                    (label) => (
                      <th key={label} scope="col" className="px-4 py-3 text-start font-medium">
                        {label}
                      </th>
                    ),
                  )}
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">{t('filter.invitation')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.items.map((user) => {
                  const pending =
                    user.status === 'invitation_pending' || user.status === 'invitation_expired';
                  return (
                    <tr key={user.id} className="border-t border-border hover:bg-muted">
                      <td className="px-4 py-3">
                        <Link
                          href={`/settings/users/${user.id}`}
                          className="font-semibold text-primary underline-offset-4 hover:underline"
                        >
                          <bdi>{user.fullName}</bdi>
                        </Link>
                        <span className="block text-muted-foreground">
                          <bdi dir="ltr">{user.email}</bdi>
                        </span>
                      </td>
                      <td className="px-4 py-3">{roleNames(user)}</td>
                      <td className="px-4 py-3">{user.projectCount}</td>
                      <td className="px-4 py-3">
                        <span className="flex flex-col items-start gap-1">
                          <UserStatusBadge status={user.status} />
                          <LockLeft until={user.lockedUntil} />
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {pending
                          ? t('filter.expires', { date: date(user.invitationExpiresAt) })
                          : date(user.lastLoginAt)}
                      </td>
                      <td className="px-4 py-3">
                        {pending ? (
                          <span className="flex justify-end gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={readOnly || busyId === user.id}
                              onClick={() => void resend(user)}
                            >
                              {t('resend')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={readOnly || busyId === user.id}
                              onClick={() => {
                                setCancelTarget(user);
                              }}
                            >
                              {t('cancelInvitation')}
                            </Button>
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PageNav
            page={page}
            totalPages={state.totalPages}
            onPage={(next) => {
              filters.set({ page: next > 1 ? String(next) : null });
            }}
          />
        </>
      ) : null}

      <InviteUserDialog
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
        }}
        onInvited={(user) => {
          setInviteOpen(false);
          setNotice({ tone: 'success', text: t('invited', { email: user.email }) });
          load();
          seats.reload();
        }}
      />

      <ConfirmDialog
        open={cancelTarget !== null}
        title={t('cancelTitle')}
        body={t('cancelBody', { email: cancelTarget?.email ?? '' })}
        confirmLabel={t('cancelConfirm')}
        cancelLabel={tc('cancel')}
        tone="danger"
        onConfirm={() => {
          if (cancelTarget) void cancel(cancelTarget);
        }}
        onCancel={() => {
          setCancelTarget(null);
        }}
      />
    </div>
  );
}
