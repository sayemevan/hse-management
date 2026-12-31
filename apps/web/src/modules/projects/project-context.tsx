'use client';

import type { ProjectDto } from '@hse/shared';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { Alert } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useAuth } from '@/modules/auth/auth-provider';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { projectOpened } from '@/modules/offline/offline-profile';
import { cn } from '@/utils/cn';

import { ProjectStatusBadge } from './project-status-badge';
import { projectsService } from './projects.service';
import { projectContextService } from './structure.service';

interface CurrentProject {
  project: ProjectDto;
  /** Replace the project after a change (the server's answer). */
  setProject: (project: ProjectDto) => void;
  /** Fetch it again (counts, permissions). */
  reload: () => void;
}

const ProjectContext = createContext<CurrentProject | null>(null);

/**
 * PLT-19 FR-7: the project of the current URL and the caller's permissions on it, for every
 * screen under `/projects/{id}/…` (T-45). Later modules use it too.
 */
export function useCurrentProject(): CurrentProject {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useCurrentProject() outside a project page');
  return value;
}

function BackLink({ label }: { label: string }) {
  return (
    <Link
      href="/projects"
      className="inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      {label}
    </Link>
  );
}

/** Loads the project once for all its tabs and shows its header and tab bar (PLT-19). */
export function ProjectShell({ id, children }: { id: string; children: ReactNode }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const loaded = useLoad(
    useCallback(() => projectsService.get(id), [id]),
    id,
  );
  const [override, setOverride] = useState<ProjectDto | null>(null);
  const project = override?.id === id ? override : loaded.status === 'ready' ? loaded.value : null;
  // Refresh in place: the tabs stay mounted (and keep their filters) until the new data arrives.
  const reload = useCallback(() => {
    projectsService.get(id).then(setOverride, () => undefined);
  }, [id]);

  // PLT-19 FR-3: remember the last project opened (fire-and-forget).
  // PLT-26: and keep its offline pack on the device (the last 3 opened, plus pinned ones).
  const userId = useAuth().user?.id;
  useEffect(() => {
    if (loaded.status !== 'ready') return;
    void projectContextService.rememberLastProject(id).catch(() => undefined);
    if (userId) void projectOpened(userId, id).catch(() => undefined);
  }, [id, loaded.status, userId]);

  const value = useMemo<CurrentProject | null>(
    () =>
      project
        ? {
            project,
            setProject: setOverride,
            reload,
          }
        : null,
    [project, reload],
  );

  if (!value) {
    if (loaded.status === 'error') {
      return (
        <div className="flex flex-col items-start gap-3">
          <BackLink label={t('back')} />
          <Alert tone="danger">{errorMessage(loaded.error)}</Alert>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-3" role="status">
        <Spinner />
        {tc('loading')}
      </div>
    );
  }

  return (
    <ProjectContext.Provider value={value}>
      <div className="flex flex-col gap-6">
        <BackLink label={t('back')} />
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <bdi dir="ltr" className="font-mono text-muted-foreground">
              {value.project.code}
            </bdi>
            <ProjectStatusBadge status={value.project.status} />
          </div>
          <h1 className="text-2xl font-semibold">
            <bdi>{value.project.name}</bdi>
          </h1>
        </div>
        <ProjectTabs project={value.project} />
        {children}
      </div>
    </ProjectContext.Provider>
  );
}

/** The current tab is in view even when the bar is wider than the screen. */
function showTab(link: HTMLAnchorElement | null): void {
  link?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function ProjectTabs({ project }: { project: ProjectDto }) {
  const t = useTranslations('projectTabs');
  const pathname = usePathname();
  const base = `/projects/${project.id}`;
  const tabs = [
    // Sprint 18 (US-065): an archived project opens on Details, unless its Dashboard tab is chosen.
    {
      href: base,
      to: project.status === 'archived' ? `${base}?dashboard` : base,
      label: t('dashboard'),
      show: true,
    },
    { href: `${base}/details`, label: t('details'), show: true },
    { href: `${base}/structure`, label: t('structure'), show: true },
    {
      href: `${base}/members`,
      label: t('members'),
      show: project.myPermissions.includes('projects.members.view'),
    },
    {
      href: `${base}/workforce`,
      label: t('workforce'),
      show: project.myPermissions.includes('projects.workforce.view'),
    },
    // Sprint 8 (PLT-24): everyone on the project sees the tab; its contents follow T-65.
    { href: `${base}/actions`, label: t('actions'), show: true, prefix: true },
    // Sprint 10 (US-033): everyone on the project sees the tab; its contents follow PLT-32 FR-9.
    { href: `${base}/inspections`, label: t('inspections'), show: true, prefix: true },
    // Sprint 11 (PLT-33): everyone on the project sees the tab; reporters see their own reports.
    { href: `${base}/safety-events`, label: t('safetyEvents'), show: true, prefix: true },
    // Sprint 12 (PLT-35): everyone on the project sees the tab; drafts follow O-205.
    { href: `${base}/risk-assessments`, label: t('riskAssessments'), show: true, prefix: true },
    // Sprint 13 (PLT-36): everyone on the project sees the tab; drafts follow O-223.
    { href: `${base}/permits`, label: t('permits'), show: true, prefix: true },
    // Sprint 14 (PLT-37): everyone on the project sees the tab; drafts stay with their editors.
    { href: `${base}/toolbox-talks`, label: t('toolboxTalks'), show: true, prefix: true },
    // Sprint 14 (PLT-38): PPE records are personal; the tab needs projects.ppe.view.
    {
      href: `${base}/ppe`,
      label: t('ppe'),
      show: project.myPermissions.includes('projects.ppe.view'),
      prefix: true,
    },
    // Sprint 15 (PLT-40)
    {
      href: `${base}/equipment`,
      label: t('equipment'),
      show: project.myPermissions.includes('projects.equipment.view'),
      prefix: true,
    },
    // Sprint 16 (US-105): shown to whoever may see one of its parts.
    {
      href: `${base}/environment`,
      label: t('environment'),
      show: [
        'projects.safety_events.view',
        'projects.actions.view',
        'projects.inspections.view',
        'projects.waste.view',
      ].some((permission) => project.myPermissions.includes(permission)),
      prefix: true,
    },
    // Sprint 16 (PLT-42)
    {
      href: `${base}/emergency`,
      label: t('emergency'),
      show: project.myPermissions.includes('projects.emergency.view'),
      prefix: true,
    },
    // Sprint 17 (PLT-43): `.manage` includes `.view`.
    {
      href: `${base}/documents`,
      label: t('documents'),
      show:
        project.myPermissions.includes('projects.documents.view') ||
        project.myPermissions.includes('projects.documents.manage'),
      prefix: true,
    },
    {
      href: `${base}/timeline`,
      label: t('timeline'),
      show: project.myPermissions.includes('projects.timeline.view'),
    },
  ].filter((tab) => tab.show);
  return (
    <nav aria-label={t('label')} className="-mx-4 overflow-x-auto px-4 print:hidden">
      <ul className="flex min-w-max border-b border-border">
        {tabs.map((tab) => {
          const active =
            pathname.endsWith(tab.href) || ('prefix' in tab && pathname.startsWith(`${tab.href}/`));
          return (
            <li key={tab.href}>
              <Link
                href={tab.to ?? tab.href}
                ref={active ? showTab : undefined}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-12 items-center border-b-2 px-4 font-medium',
                  active ? 'border-primary text-primary' : 'border-transparent hover:bg-muted',
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
