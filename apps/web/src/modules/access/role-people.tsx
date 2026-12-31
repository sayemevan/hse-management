'use client';

import type { RoleHolderDto } from '@hse/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { PageNav } from '@/components/ui/page-nav';
import { Select } from '@/components/ui/select';
import { useLoad } from '@/modules/app/use-load';
import { useOptions } from '@/modules/filters/filter-defs';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { projectContextService } from '@/modules/projects/structure.service';
import { UserStatusBadge } from '@/modules/users/user-status-badge';

import { accessService } from './access.service';

export const loadProjectOptions = () =>
  projectContextService
    .switcher()
    .then(({ items }) =>
      items.map((project) => ({ value: project.id, label: `${project.code} · ${project.name}` })),
    );

/** US-083: everyone who holds the role now or from a later date. */
export function RolePeople({ code }: { code: string }) {
  const t = useTranslations('rolesAdmin.people');
  const [project, setProject] = useState('');
  const [ending, setEnding] = useState(false);
  const [page, setPage] = useState(1);
  const projects = useOptions(loadProjectOptions);
  const key = `${code}:${project}:${String(ending)}:${String(page)}`;
  const holders = useLoad(
    useCallback(
      () => accessService.roleHolders(code, { page, project: project || undefined, ending }),
      [code, page, project, ending],
    ),
    key,
  );
  const { calendarDate } = useDateFormat();

  const dates = (holder: RoleHolderDto) =>
    [
      holder.scheduled && holder.validFrom
        ? t('startsOn', { date: calendarDate(holder.validFrom) })
        : null,
      holder.validUntil ? t('until', { date: calendarDate(holder.validUntil) }) : null,
    ]
      .filter(Boolean)
      .join(' · ') || t('noEnd');
  const where = (holder: RoleHolderDto) =>
    holder.project ? (
      <Link
        href={`/projects/${holder.project.id}`}
        className="text-primary underline-offset-4 hover:underline"
      >
        <bdi dir="ltr">{holder.project.code}</bdi>
      </Link>
    ) : (
      t('company')
    );
  const person = (holder: RoleHolderDto) => (
    <Link
      href={`/settings/users/${holder.userId}`}
      className="font-semibold text-primary underline-offset-4 hover:underline"
    >
      <bdi>{holder.fullName}</bdi>
    </Link>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Select
          aria-label={t('project')}
          className="sm:max-w-xs"
          value={project}
          onChange={(event) => {
            setProject(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t('allProjects')}</option>
          {(projects ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Checkbox
          id="role-ending"
          label={t('endingFirst')}
          checked={ending}
          onChange={(event) => {
            setEnding(event.target.checked);
            setPage(1);
          }}
        />
      </div>
      {holders.status !== 'ready' ? (
        <LoadStatus
          error={holders.status === 'error' ? holders.error : undefined}
          onRetry={holders.reload}
        />
      ) : holders.value.items.length === 0 ? (
        <Card>
          <p className="text-muted-foreground">{t('empty')}</p>
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden">
            {holders.value.items.map((holder) => (
              <li key={holder.assignmentId}>
                <Card className="flex flex-col gap-1 p-4">
                  <span className="flex flex-wrap items-center gap-2">
                    {person(holder)}
                    <UserStatusBadge status={holder.status} />
                  </span>
                  <span className="text-sm">{where(holder)}</span>
                  <span className="text-sm text-muted-foreground">{dates(holder)}</span>
                </Card>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-background lg:block">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  {(['name', 'status', 'where', 'dates'] as const).map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-medium">
                      {t(`columns.${column}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {holders.value.items.map((holder) => (
                  <tr key={holder.assignmentId} className="border-t border-border">
                    <td className="px-4 py-3">{person(holder)}</td>
                    <td className="px-4 py-3">
                      <UserStatusBadge status={holder.status} />
                    </td>
                    <td className="px-4 py-3">{where(holder)}</td>
                    <td className="px-4 py-3">{dates(holder)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PageNav page={page} totalPages={holders.value.meta?.totalPages ?? 1} onPage={setPage} />
        </>
      )}
    </div>
  );
}
