'use client';

import {
  PLATFORM_COMPANY_STATUSES,
  type PlatformCompanyListItemDto,
  SUBSCRIPTION_STATES,
} from '@hse/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageNav } from '@/components/ui/page-nav';
import { useLoad } from '@/modules/app/use-load';
import { SubscriptionStateBadge } from '@/modules/billing/status-badges';
import { FilterBar } from '@/modules/filters/filter-bar';
import type { FilterDef } from '@/modules/filters/filter-defs';
import { useUrlFilters } from '@/modules/filters/use-url-filters';

import { CompanyStates, CompanyStatusBadge } from './company-status-badge';
import { platformCompaniesService } from './platform-companies.service';
import { usePlatformDate } from './use-platform-date';

const FILTERS = ['search', 'status', 'state', 'page'] as const;

/** Platform → Companies (US-117). */
export function CompaniesScreen() {
  const t = useTranslations('platformCompanies');
  const states = useTranslations('subscription.state');
  const formatDate = usePlatformDate();
  const filters = useUrlFilters(FILTERS);
  const inForce = filters.values.search ?? '';
  const [search, setSearch] = useState(inForce);
  const { set } = filters;
  useEffect(() => {
    if (search.trim() === inForce) return;
    const timer = window.setTimeout(() => set({ search: search.trim() || null }), 300);
    return () => window.clearTimeout(timer);
  }, [search, inForce, set]);
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'status',
        label: t('columns.status'),
        options: PLATFORM_COMPANY_STATUSES.map((value) => ({ value, label: t(`status.${value}`) })),
      },
      {
        kind: 'select',
        name: 'state',
        label: t('columns.subscription'),
        options: SUBSCRIPTION_STATES.map((value) => ({ value, label: states(value) })),
      },
    ],
    [t, states],
  );
  const companies = useLoad(
    useCallback(
      () => platformCompaniesService.list(JSON.parse(filters.key) as Record<string, string>),
      [filters.key],
    ),
    filters.key,
  );
  const deadline = (company: PlatformCompanyListItemDto) =>
    formatDate(
      company.state === 'read_only' ? company.readOnlySince : company.deadline,
      company.timeZone,
    );
  const name = (company: PlatformCompanyListItemDto) => (
    <Link
      href={`/platform/companies/${company.id}`}
      className="font-semibold text-primary underline-offset-4 hover:underline"
    >
      <bdi>{company.name}</bdi>
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      <Input
        type="search"
        dir="auto"
        className="max-w-md"
        aria-label={t('search')}
        placeholder={t('search')}
        maxLength={100}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <FilterBar filters={filters} defs={defs} />
      {companies.status !== 'ready' ? (
        <LoadStatus
          error={companies.status === 'error' ? companies.error : undefined}
          onRetry={companies.reload}
        />
      ) : companies.value.items.length === 0 ? (
        <Card>
          <p className="text-muted-foreground">{t('empty')}</p>
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden">
            {companies.value.items.map((company) => (
              <li key={company.id}>
                <Card className="flex flex-col gap-2 p-4">
                  <span className="flex flex-col">
                    {name(company)}
                    <bdi dir="ltr" className="self-start text-sm text-muted-foreground">
                      {company.slug}
                    </bdi>
                  </span>
                  <CompanyStates status={company.status} state={company.state} />
                  <span className="text-sm">
                    <bdi>{company.planName}</bdi>
                    {' · '}
                    <bdi>{deadline(company)}</bdi>
                  </span>
                </Card>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-background lg:block">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  {(['company', 'status', 'plan', 'subscription', 'date'] as const).map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-medium">
                      {t(`columns.${column}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {companies.value.items.map((company) => (
                  <tr key={company.id} className="border-t border-border hover:bg-muted">
                    <td className="px-4 py-3">
                      {name(company)}
                      <span className="block text-muted-foreground">
                        <bdi dir="ltr">{company.slug}</bdi>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <CompanyStatusBadge status={company.status} />
                    </td>
                    <td className="px-4 py-3">{company.planName}</td>
                    <td className="px-4 py-3">
                      <SubscriptionStateBadge state={company.state} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{deadline(company)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PageNav
            page={companies.value.meta?.page ?? 1}
            totalPages={companies.value.meta?.totalPages ?? 1}
            onPage={(page) => filters.set({ page: page > 1 ? String(page) : null })}
          />
        </>
      )}
    </div>
  );
}
