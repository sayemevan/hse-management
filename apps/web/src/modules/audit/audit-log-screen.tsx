'use client';

import {
  addIsoDays,
  AUDIT_GROUP_RIGHTS,
  AUDIT_GROUPS,
  AUDIT_LIMITS,
  auditActionsOf,
  type AuditEntryDto,
  type AuditGroup,
  type AuditLogPageDto,
  ErrorCode,
  PLATFORM_AUDIT_GROUPS,
} from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { loadProjectOptions } from '@/modules/access/role-people';
import { useLoad } from '@/modules/app/use-load';
import { useAuth } from '@/modules/auth/auth-provider';
import { hasPermission } from '@/modules/auth/require-permission';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, type FilterOption, loadPeople, useOptions } from '@/modules/filters/filter-defs';
import { useUrlFilters } from '@/modules/filters/use-url-filters';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { platformCompaniesService } from '@/modules/platform/platform-companies.service';
import { usePlatformDate } from '@/modules/platform/use-platform-date';
import { ApiClientError } from '@/services/api-client';

import { auditService, type AuditScope } from './audit.service';
import { AuditEntryDialog } from './audit-entry-dialog';
import { EntryActor, OutcomeMark, RecordName } from './audit-ui';
import { useAuditText } from './use-audit-text';

const FILTERS = [
  'from',
  'to',
  'person',
  'group',
  'action',
  'project',
  'company',
  'outcome',
  'entity',
] as const;
const nothing = (): Promise<FilterOption[]> => Promise.resolve([]);
const loadCompanies = () => platformCompaniesService.options();

/** PLT-47: who did what and when, for a company or for the platform. */
export function AuditLogScreen({ scope }: { scope: AuditScope }) {
  const t = useTranslations('auditLog');
  const text = useAuditText();
  const { user } = useAuth();
  const { dateTime, calendarDate } = useDateFormat();
  const platformDate = usePlatformDate();
  const formatTime = scope === 'platform' ? platformDate : dateTime;
  const filters = useUrlFilters(FILTERS);
  const ofCompany = scope === 'company';
  const people = useOptions(ofCompany ? loadPeople : nothing);
  const projects = useOptions(ofCompany ? loadProjectOptions : nothing);
  const companies = useOptions(ofCompany ? nothing : loadCompanies);

  const groups = useMemo(
    () =>
      ofCompany
        ? AUDIT_GROUPS.filter((group) => {
            const right = AUDIT_GROUP_RIGHTS[group];
            return !right || hasPermission(user, right);
          })
        : PLATFORM_AUDIT_GROUPS,
    [ofCompany, user],
  );
  const group = groups.find((name) => name === filters.values.group);
  const defs = useMemo((): FilterDef[] => {
    const actionsOf = (names: readonly AuditGroup[]) =>
      names
        .flatMap(auditActionsOf)
        .map((value) => ({ value, label: text.action(value) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    return [
      { kind: 'dates', label: t('period'), from: 'from', to: 'to' },
      ...(ofCompany
        ? [
            // Only people the reader may see are offered; another id stays, without a name.
            { kind: 'select' as const, name: 'person', label: t('columns.person'), options: people, partial: true },
          ]
        : [
            { kind: 'select' as const, name: 'company', label: t('columns.company'), options: companies, partial: true },
          ]),
      {
        kind: 'select',
        name: 'group',
        label: t('group'),
        options: groups.map((value) => ({ value, label: t(`groups.${value}`) })),
      },
      {
        kind: 'select',
        name: 'action',
        label: t('columns.action'),
        options: actionsOf(group ? [group] : groups),
        // Hundreds of names: offered after a group is chosen.
        chipOnly: !group,
      },
      ...(ofCompany
        ? [
            { kind: 'select' as const, name: 'project', label: t('columns.project'), options: projects, partial: true },
          ]
        : []),
      {
        kind: 'select',
        name: 'outcome',
        label: t('columns.outcome'),
        options: [
          { value: 'success', label: t('done') },
          { value: 'failure', label: t('refused') },
        ],
      },
      ...(filters.values.entity
        ? [
            {
              kind: 'select' as const,
              name: 'entity',
              label: t('columns.record'),
              options: [
                {
                  value: filters.values.entity,
                  label: text.recordType(filters.values.entity.split(':')[0] ?? ''),
                },
              ],
              chipOnly: true,
            },
          ]
        : []),
    ];
  }, [t, text, ofCompany, people, companies, projects, groups, group, filters.values.entity]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t(ofCompany ? 'intro' : 'platformIntro')}</p>
      </div>
      <FilterBar filters={filters} defs={defs} />
      <Entries
        key={filters.key}
        scope={scope}
        filterKey={filters.key}
        formatTime={formatTime}
        formatDay={calendarDate}
        onRecord={(entity, to) => {
          // The whole period that one search allows, without the other filters.
          filters.set({
            ...Object.fromEntries(FILTERS.map((name) => [name, null])),
            entity,
            from: addIsoDays(to, 1 - AUDIT_LIMITS.periodDays),
            to,
          });
        }}
      />
    </div>
  );
}

function Entries({
  scope,
  filterKey,
  formatTime,
  formatDay,
  onRecord,
}: {
  scope: AuditScope;
  filterKey: string;
  formatTime: (time: number) => string;
  formatDay: (day: string) => string;
  onRecord: (entity: string, to: string) => void;
}) {
  const t = useTranslations('auditLog');
  const text = useAuditText();
  const errorMessage = useErrorMessage();
  const query = useMemo(() => JSON.parse(filterKey) as Record<string, string>, [filterKey]);
  const first = useLoad(
    useCallback(() => auditService.page(scope, query), [scope, query]),
    filterKey,
  );
  const [more, setMore] = useState<AuditLogPageDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<AuditEntryDto | null>(null);

  if (first.status === 'error') {
    const { error: failure } = first;
    if (failure instanceof ApiClientError && failure.code === ErrorCode.VALIDATION_FAILED) {
      return <Alert tone="danger">{t('periodTooLong', { days: AUDIT_LIMITS.periodDays })}</Alert>;
    }
  }
  if (first.status !== 'ready') {
    return (
      <LoadStatus
        error={first.status === 'error' ? first.error : undefined}
        onRetry={first.reload}
      />
    );
  }
  const pages = [first.value, ...more];
  const items = pages.flatMap((page) => page.items);
  const next = pages.at(-1)?.nextBefore ?? null;

  const loadMore = async () => {
    if (!next) return;
    setBusy(true);
    setError(null);
    try {
      // The same period, also after midnight.
      const page = await auditService.page(scope, {
        ...query,
        from: first.value.from,
        to: first.value.to,
        before: next,
      });
      setMore((current) => [...current, page]);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const where = (entry: AuditEntryDto) =>
    entry.company ? (
      <bdi>{entry.company.name}</bdi>
    ) : entry.project ? (
      <bdi dir="ltr">{entry.project.code}</bdi>
    ) : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t('shown', { from: formatDay(first.value.from), to: formatDay(first.value.to) })}
      </p>
      {items.length === 0 ? (
        <Card>
          <p className="text-muted-foreground">{t('empty')}</p>
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden">
            {items.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => setOpened(entry)}
                  className="flex w-full flex-col gap-1 rounded-xl border border-border bg-background p-4 text-start shadow-sm hover:bg-muted"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{text.action(entry.action)}</span>
                    {entry.outcome === 'failure' ? <OutcomeMark /> : null}
                  </span>
                  {entry.record ? (
                    <span className="text-sm">
                      <RecordName record={entry.record} />
                    </span>
                  ) : null}
                  <span className="text-sm text-muted-foreground">
                    <EntryActor entry={entry} />
                    {where(entry) ? <> · {where(entry)}</> : null}
                  </span>
                  <span className="text-sm text-muted-foreground">{formatTime(entry.at)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-background lg:block">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  {(
                    ['time', 'person', 'action', 'record', scope === 'company' ? 'project' : 'company'] as const
                  ).map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-medium">
                      {t(`columns.${column}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => (
                  <tr key={entry.id} className="border-t border-border align-top hover:bg-muted">
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatTime(entry.at)}
                    </td>
                    <td className="px-4 py-3">
                      <EntryActor entry={entry} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setOpened(entry)}
                          className="text-start font-medium text-primary underline-offset-4 hover:underline"
                        >
                          {text.action(entry.action)}
                        </button>
                        {entry.outcome === 'failure' ? <OutcomeMark /> : null}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {entry.record ? <RecordName record={entry.record} /> : '—'}
                    </td>
                    <td className="px-4 py-3">{where(entry) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {next ? (
        <Button variant="secondary" className="self-start" disabled={busy} onClick={() => void loadMore()}>
          {busy ? <Spinner /> : null}
          {t('more')}
        </Button>
      ) : null}
      {opened ? (
        <AuditEntryDialog
          scope={scope}
          entry={opened}
          formatTime={formatTime}
          onClose={() => setOpened(null)}
          onRecord={(entity) => {
            setOpened(null);
            onRecord(entity, first.value.to);
          }}
        />
      ) : null}
    </div>
  );
}
