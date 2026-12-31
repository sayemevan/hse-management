'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { useAuth } from '@/modules/auth/auth-provider';
import { hasPermission, RequirePermission } from '@/modules/auth/require-permission';

import { SETTINGS_GROUPS, SETTINGS_LINKS } from './settings-links';

const PERMISSIONS = SETTINGS_LINKS.map((link) => link.permission);

/** Settings (US-085): only the pages the reader may open; with none, "no access". */
export function SettingsScreen() {
  return (
    <RequirePermission permission={PERMISSIONS}>
      <Groups />
    </RequirePermission>
  );
}

function Groups() {
  const t = useTranslations('settingsPage');
  const home = useTranslations('home');
  const { user } = useAuth();
  const links = SETTINGS_LINKS.filter((link) => hasPermission(user, link.permission));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      {SETTINGS_GROUPS.filter((group) => links.some((link) => link.group === group)).map((group) => (
        <section key={group} aria-labelledby={`settings-${group}`} className="flex flex-col gap-3">
          <h2 id={`settings-${group}`} className="text-lg font-semibold">
            {t(`groups.${group}`)}
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {links
              .filter((link) => link.group === group)
              .map(({ href, label, Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="flex h-full items-center gap-4 rounded-xl border border-border bg-background p-4 shadow-sm hover:bg-muted"
                  >
                    <Icon aria-hidden className="size-6 shrink-0 text-primary" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold">{home(label)}</span>
                      <span className="text-sm text-muted-foreground">{t(`about.${label}`)}</span>
                    </span>
                    <ChevronRight
                      aria-hidden
                      className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100"
                    />
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
