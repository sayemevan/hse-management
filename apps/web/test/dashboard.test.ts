import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  companyDashboardQuerySchema,
  DASHBOARD_FIGURES,
  DASHBOARD_ITEM_KINDS,
  DASHBOARD_MODULES,
  OVERVIEW_STATUSES,
  renderChart,
  UPCOMING_KINDS,
} from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { statusesOf, statusParam } from '../src/modules/dashboard/overview-status';

const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

describe('T-172 charts', () => {
  const base = { id: 'c1', labels: ['Jan', 'Feb'], summary: 'Events' } as const;

  it('escapes every text', () => {
    const evil = '<img src=x onerror="alert(1)">';
    for (const form of ['bars', 'columns'] as const) {
      const svg = renderChart({ ...base, form, labels: [evil], series: [{ name: evil, values: [1] }], summary: evil });
      expect(svg).not.toContain('<img');
      expect(svg).toContain('&lt;img');
    }
    expect(() => renderChart({ ...base, id: 'a"b', form: 'bars', series: [] })).toThrow();
  });

  it('draws no mark for zero, and never a broken number', () => {
    for (const width of [40, 320, 900])
      for (const rtl of [true, false])
        for (const stacked of [true, false]) {
          const svg = renderChart({
            ...base,
            form: 'columns',
            width,
            rtl,
            stacked,
            series: [
              { name: 'a', values: [0, 3] },
              { name: 'b', values: [0, 1] },
            ],
          });
          expect(svg).not.toMatch(/NaN|Infinity|undefined/);
          expect(svg.match(/<path/g)).toHaveLength(2);
        }
    expect(renderChart({ ...base, form: 'bars', labels: [], series: [] })).not.toMatch(/NaN|Infinity/);
  });

  it('runs from right to left in Arabic', () => {
    const at = (rtl: boolean) => {
      const svg = renderChart({ ...base, form: 'columns', rtl, series: [{ name: 'a', values: [1, 1] }] });
      return Number(/<text x="([\d.]+)"[^>]*>Jan/.exec(svg)?.[1]);
    };
    expect(at(true)).toBeGreaterThan(at(false));
  });
});

describe('US-064 projects overview address', () => {
  it('reads statuses and leaves out unknown ones', () => {
    expect(statusesOf(null)).toEqual(['active', 'on_hold']);
    expect(statusesOf('all')).toEqual(OVERVIEW_STATUSES);
    expect(statusesOf('completed,archived')).toEqual(['completed']);
    expect(statusesOf('archived')).toEqual(['active', 'on_hold']);
  });
  it('writes what the API reads', () => {
    for (const statuses of [OVERVIEW_STATUSES, ['completed'], ['active', 'on_hold']] as const) {
      const status = statusParam(statuses);
      expect(companyDashboardQuerySchema.parse(status ? { status } : {}).status).toEqual(statuses);
      expect(statusesOf(status)).toEqual(statuses);
    }
  });
});

describe('texts and links', () => {
  const messages = (['en', 'ar'] as const).map(
    (locale) => JSON.parse(read(`messages/${locale}.json`)) as { dashboard: Record<string, Record<string, string>> },
  );
  it('names everything the API can answer, in both languages', () => {
    for (const { dashboard } of messages) {
      expect(Object.keys(dashboard.figure ?? {}).sort()).toEqual(Object.keys(DASHBOARD_FIGURES).sort());
      expect(Object.keys(dashboard.item ?? {}).sort()).toEqual([...DASHBOARD_ITEM_KINDS].sort());
      expect(Object.keys(dashboard.list ?? {}).sort()).toEqual([...DASHBOARD_ITEM_KINDS].sort());
      expect(Object.keys(dashboard.upcomingKind ?? {}).sort()).toEqual([...UPCOMING_KINDS].sort());
      expect(Object.keys(dashboard.module ?? {}).sort()).toEqual([...DASHBOARD_MODULES].sort());
    }
  });
  it('keeps every link of the old home screen', () => {
    // The settings links are a list of their own since Sprint 19 (US-085).
    const home = read('src/modules/app/home-screen.tsx') + read('src/modules/app/settings-links.ts');
    for (const href of [
      '/projects', '/inspections', '/safety-events/report', '/safety-events', '/risk-assessments',
      '/permits', '/toolbox-talks', '/me/ppe', '/equipment', '/documents', '/workforce', '/profile',
      '/company', '/me/workforce', '/profile/change-password', '/profile/sessions', '/settings/users',
      '/settings/roles', '/settings/company', '/settings/preferences', '/settings/subscription',
      '/settings/risk-matrix', '/settings/documents', '/settings/environment', '/settings/equipment',
      '/settings/ppe', '/settings/toolbox-talks', '/settings/permits', '/settings/risk-assessments',
      '/settings/safety-events', '/settings/inspection-templates', '/settings/workforce-lists',
      '/platform/registrations', '/platform/payments', '/platform/subscriptions',
    ])
      expect(home, href).toMatch(new RegExp(`href[:=] ?['"]${href}['"]`));
  });
  it('has the same keys in both languages', () => {
    const keys = (value: unknown, path = ''): string[] =>
      typeof value === 'object' && value !== null
        ? Object.entries(value).flatMap(([key, item]) => keys(item, `${path}.${key}`))
        : [path];
    const [en, ar] = messages.map((item) => keys(item).sort());
    expect(ar).toEqual(en);
    expect(readdirSync(join(__dirname, '../messages')).filter((file) => file.endsWith('.json'))).toHaveLength(2);
  });
});
