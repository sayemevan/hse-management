import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { COMPANY_ROLES, defaultPermissionsOf } from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { SETTINGS_LINKS } from '../src/modules/app/settings-links';

const root = join(__dirname, '../src/app/(app)/settings');
const pages = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => ({
    href: `/settings/${entry.name}`,
    // What the page itself asks for.
    permission: /<RequirePermission permission="([^"]+)"/.exec(
      readFileSync(join(root, entry.name, 'page.tsx'), 'utf8'),
    )?.[1],
  }))
  // Everybody may read the matrix (PLT-34); the settings show it to those who may change it.
  .map((page) =>
    page.href === '/settings/risk-matrix' ? { ...page, permission: 'risk.matrix.manage' } : page,
  );

describe('US-085 settings', () => {
  it('links every settings page, with the right that the page asks for', () => {
    const links = SETTINGS_LINKS.map(({ href, permission }) => ({ href, permission }));
    const byHref = (a: { href: string }, b: { href: string }) => a.href.localeCompare(b.href);
    expect([...links].sort(byHref)).toEqual([...pages].sort(byHref));
  });

  it('shows each of the 13 roles exactly the pages it can open', () => {
    for (const role of COMPANY_ROLES) {
      const rights = new Set(defaultPermissionsOf(role));
      const shown = SETTINGS_LINKS.filter((link) => rights.has(link.permission)).map((l) => l.href);
      const open = pages.filter((page) => rights.has(page.permission ?? '')).map((p) => p.href);
      expect([...shown].sort(), role).toEqual([...open].sort());
    }
  });
});
