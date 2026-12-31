'use client';

import {
  Activity,
  Building2,
  CalendarDays,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileDown,
  Files,
  Flame,
  FolderKanban,
  HardHat,
  History,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  MessagesSquare,
  MonitorSmartphone,
  Receipt,
  Settings,
  ShieldAlert,
  Shirt,
  Tags,
  Truck,
  UserRound,
} from 'lucide-react';
import type { SwitcherProjectDto } from '@hse/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/modules/auth/auth-provider';
import { hasPermission } from '@/modules/auth/require-permission';
import { useHasActivity } from '@/modules/activity/activity.service';
import { MyDay } from '@/modules/dashboard/my-day';
import { useMayReport } from '@/modules/reports/report-ui';
import { isSystemOwner } from '@/modules/platform/require-system-owner';
import { projectContextService } from '@/modules/projects/structure.service';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { cn } from '@/utils/cn';

import { SETTINGS_LINKS } from './settings-links';

/** US-064: My day for company users, then every link in groups. System Owners keep their home. */
export function HomeScreen() {
  const t = useTranslations();
  const { user } = useAuth();
  const company = useCompany();
  const platformLinks =
    !company && isSystemOwner(user)
      ? [
          {
            href: '/platform/registrations',
            label: t('home.registrations'),
            Icon: ClipboardCheck,
          },
          { href: '/platform/payments', label: t('home.payments'), Icon: Receipt },
          {
            href: '/platform/subscriptions',
            label: t('home.subscriptions'),
            Icon: CreditCard,
          },
          // Sprint 19 (US-117, US-085, PLT-47)
          { href: '/platform/companies', label: t('home.companies'), Icon: Building2 },
          { href: '/platform/plans', label: t('home.plans'), Icon: Tags },
          { href: '/platform/audit-log', label: t('home.auditLog'), Icon: History },
        ]
      : [];

  // PLT-08: the menu follows the permissions the server reported; the API checks again.
  const adminLinks = company
    ? SETTINGS_LINKS.filter((link) => hasPermission(user, link.permission)).map((link) => ({
        ...link,
        label: t(`home.${link.label}`),
      }))
    : [];

  // Sprint 5: every company user has a projects list (filtered by the API, PLT-16).
  const mayReport = useMayReport();
  const hasActivity = useHasActivity();
  const workLinks = company
    ? [
        { href: '/projects', label: t('home.projects'), Icon: FolderKanban },
        // Sprint 19 (US-118, US-119)
        { href: '/calendar', label: t('home.calendar'), Icon: CalendarDays },
        ...(hasActivity ? [{ href: '/activity', label: t('home.activity'), Icon: Activity }] : []),
        // Sprint 10 (US-033): works offline too.
        { href: '/inspections', label: t('home.myInspections'), Icon: ClipboardCheck },
        { href: '/safety-events', label: t('home.myReports'), Icon: ShieldAlert },
        // Sprint 12 (PLT-35)
        { href: '/risk-assessments', label: t('home.myRiskAssessments'), Icon: ClipboardList },
        // Sprint 13 (PLT-36)
        { href: '/permits', label: t('home.myPermits'), Icon: Flame },
        // Sprint 14 (PLT-37, US-094)
        { href: '/toolbox-talks', label: t('home.myToolboxTalks'), Icon: MessagesSquare },
        ...(user?.workforceMemberId ? [{ href: '/me/ppe', label: t('home.myPpe'), Icon: Shirt }] : []),
        // Sprint 15 (O-283)
        ...(hasPermission(user, 'equipment.manage')
          ? [{ href: '/equipment', label: t('home.equipment'), Icon: Truck }]
          : []),
        // Sprint 17 (O-309)
        ...(hasPermission(user, 'documents.view') || hasPermission(user, 'documents.manage')
          ? [{ href: '/documents', label: t('home.documents'), Icon: Files }]
          : []),
        ...(hasPermission(user, 'workforce.view')
          ? [{ href: '/workforce', label: t('home.workforce'), Icon: HardHat }]
          : []),
        // Sprint 18 (PLT-45)
        ...(mayReport.reports
          ? [{ href: '/reports', label: t('home.reports'), Icon: ChartColumn }]
          : []),
        ...(mayReport.files
          ? [{ href: '/reports/runs', label: t('home.reportFiles'), Icon: FileDown }]
          : []),
      ]
    : [];

  const links = [
    { href: '/profile', label: t('userMenu.profile'), Icon: UserRound },
    ...(company && hasPermission(user, 'company.view')
      ? [{ href: '/company', label: t('userMenu.company'), Icon: Building2 }]
      : []),
    ...(company && user?.workforceMemberId
      ? [{ href: '/me/workforce', label: t('userMenu.myWorkforce'), Icon: HardHat }]
      : []),
    { href: '/profile/change-password', label: t('userMenu.changePassword'), Icon: KeyRound },
    { href: '/profile/sessions', label: t('userMenu.sessions'), Icon: MonitorSmartphone },
  ];

  // US-064: the company's own pages apart from the lists and templates its records use.
  const companyLinks = adminLinks.filter(({ href }) => COMPANY_PAGES.has(href));
  const settingsLinks = [
    ...adminLinks.filter(({ href }) => !COMPANY_PAGES.has(href)),
    ...(adminLinks.length > 0
      ? [{ href: '/settings', label: t('home.allSettings'), Icon: Settings }]
      : []),
  ];

  if (!company)
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">
            {t('home.welcome', { name: user?.fullName ?? '' })}
          </h1>
          <p className="text-muted-foreground">{t('home.intro')}</p>
        </div>
        {platformLinks.length > 0 ? (
          <LinkCard title={t('home.platformTitle')} items={platformLinks} />
        ) : null}
        <LinkCard title={t('home.accountTitle')} items={links} />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">
          {t('home.welcome', { name: user?.fullName ?? '' })}
        </h1>
        <div className="flex flex-col gap-3 sm:flex-row">
          {/* Sprint 11 (PLT-33): report in one tap; works offline too. */}
          <Link href="/safety-events/report" className={buttonVariants({ className: 'min-h-14' })}>
            <Megaphone aria-hidden className="size-5" />
            {t('home.report')}
          </Link>
          {hasPermission(user, 'dashboard.company.view') ? (
            <Link href="/overview" className={buttonVariants({ variant: 'secondary' })}>
              <LayoutDashboard aria-hidden className="size-5" />
              {t('home.overview')}
            </Link>
          ) : null}
        </div>
      </div>
      <MyDay />
      <ContinueInProject />
      <LinkCard title={t('home.workTitle')} items={workLinks} />
      {companyLinks.length > 0 ? (
        <LinkCard title={t('home.adminTitle')} items={companyLinks} />
      ) : null}
      {settingsLinks.length > 0 ? (
        <LinkCard title={t('home.settingsTitle')} items={settingsLinks} />
      ) : null}
      <LinkCard title={t('home.accountTitle')} items={links} />
    </div>
  );
}

const COMPANY_PAGES = new Set([
  '/settings/users',
  '/settings/roles',
  '/settings/company',
  '/settings/preferences',
  '/settings/subscription',
]);
/** Longer groups are closed on a phone. */
const LONG_GROUP = 6;

/** PLT-19 FR-4: back to the last project opened, while it is viewable and not archived. */
function ContinueInProject() {
  const t = useTranslations('home');
  const [last, setLast] = useState<SwitcherProjectDto | null>(null);
  useEffect(() => {
    projectContextService.switcher().then(
      (result) => {
        setLast(result.items.find((item) => item.id === result.lastProjectId) ?? null);
      },
      () => undefined,
    );
  }, []);
  if (!last) return null;
  return (
    <Link
      href={`/projects/${last.id}`}
      className="flex min-h-14 items-center gap-3 rounded-xl border border-primary bg-background px-4 font-medium text-primary hover:bg-muted"
    >
      <FolderKanban aria-hidden className="size-5" />
      <span className="flex-1">
        {t('continueIn')}{' '}
        <bdi dir="ltr" className="font-mono">
          {last.code}
        </bdi>{' '}
        · <bdi>{last.name}</bdi>
      </span>
      <ChevronRight aria-hidden className="size-5 rtl:-scale-x-100" />
    </Link>
  );
}

function LinkCard({
  title,
  items,
}: {
  title: string;
  items: { href: string; label: string; Icon: typeof KeyRound }[];
}) {
  const id = useId();
  const long = items.length > LONG_GROUP;
  const [open, setOpen] = useState(false);
  return (
    <Card className="p-2">
      <h2 className="text-sm font-semibold text-muted-foreground">
        <span className={cn('block px-3 pb-1 pt-2', long && 'hidden sm:block')}>{title}</span>
        {long ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => {
              setOpen((current) => !current);
            }}
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-3 hover:bg-muted sm:hidden"
          >
            {title} ({items.length})
            <ChevronDown aria-hidden className={cn('size-5', open && 'rotate-180')} />
          </button>
        ) : null}
      </h2>
      <ul id={id} className={cn(long && !open && 'hidden sm:block')}>
        {items.map(({ href, label, Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex min-h-14 items-center gap-3 rounded-lg px-3 hover:bg-muted"
            >
              <Icon aria-hidden className="size-5 text-muted-foreground" />
              <span className="flex-1">{label}</span>
              <ChevronRight aria-hidden className="size-5 text-muted-foreground rtl:-scale-x-100" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
