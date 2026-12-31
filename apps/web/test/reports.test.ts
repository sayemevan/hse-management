import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DATE_PERIODS,
  inspectionHasReport,
  LIST_EXPORT_KEYS,
  LIST_REPORTS,
  permitHasReport,
  RECORD_REPORTS,
  REPORT_FAILURES,
  REPORT_LABEL_MESSAGES,
  REPORT_LABELS,
  REPORT_RUN_STATES,
  reportList,
  reportText,
  type ReportLabelGroup,
  safetyEventHasReport,
} from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { readReportAddress, reportHref } from '../src/modules/reports/report-address';
import { pollDelay } from '../src/modules/reports/use-report-run';

type Tree = { [key: string]: string | Tree };
const messages = (language: 'en' | 'ar') =>
  JSON.parse(readFileSync(join(__dirname, `../messages/${language}.json`), 'utf8')) as Tree;
const at = (tree: Tree, path: string) =>
  path.split('.').reduce<string | Tree | undefined>(
    (node, key) => (typeof node === 'object' ? node[key] : undefined),
    tree,
  );

describe('T-173 the names in report files', () => {
  it.each(['en', 'ar'] as const)('are the names the app shows (%s)', (language) => {
    const tree = messages(language);
    for (const [group, names] of Object.entries(REPORT_LABELS))
      for (const [value, name] of Object.entries(names)) {
        const path = `${REPORT_LABEL_MESSAGES[group as ReportLabelGroup]}.${value}`;
        expect({ path, text: at(tree, path) }).toEqual({
          path,
          text: (name as Record<'en' | 'ar', string>)[language],
        });
      }
  });
});

describe('PLT-45 the report pages', () => {
  it.each(['en', 'ar'] as const)('have a text for every state, failure and report (%s)', (language) => {
    const tree = messages(language);
    const paths = [
      ...REPORT_RUN_STATES.map((state) => `reports.state.${state}`),
      ...REPORT_FAILURES.map((failure) => `reports.failure.${failure}`),
      ...[...Object.values(RECORD_REPORTS), ...LIST_REPORTS, ...LIST_EXPORT_KEYS].map(
        (key) => `reports.names.${key.replace('.', '_')}`,
      ),
      ...LIST_REPORTS.flatMap((key) => [
        `reports.about.${key.replace('.', '_')}`,
        `reports.modules.${key.split('.')[0] ?? ''}`,
      ]),
      ...DATE_PERIODS.map((period) => `filters.period.${period}`),
      'notifications.types.report_ready',
      'notifications.types.report_failed',
    ];
    for (const path of paths) expect(typeof at(tree, path), path).toBe('string');
  });

  it('asks less often the longer it takes', () => {
    expect([0, 30_000, 300_000].map(pollDelay)).toEqual([2_000, 5_000, 15_000]);
  });

  it('offers a PDF only on records that are far enough', () => {
    expect(inspectionHasReport({ status: 'draft', cancelled: false })).toBe(false);
    expect(inspectionHasReport({ status: 'submitted', cancelled: false })).toBe(true);
    expect(permitHasReport({ status: 'draft', approvedAt: null })).toBe(false);
    expect(permitHasReport({ status: 'approved', approvedAt: 1 })).toBe(true);
    expect(safetyEventHasReport({ severity: null })).toBe(false);
    expect(safetyEventHasReport({ severity: 'high' })).toBe(true);
  });
});

describe('T-173 names in the other script', () => {
  it('are kept apart, so that a date after them stays whole', () => {
    expect(reportText('byAt', 'ar', { name: 'Sara Ahmed', at: '1 ديسمبر 2026' })).toBe(
      '\u200f\u2068Sara Ahmed\u2069، 1 ديسمبر 2026',
    );
    expect(reportText('byAt', 'en', { name: 'سارة', at: '1 Dec 2026' })).toBe(
      '\u200e\u2068سارة\u2069, 1 Dec 2026',
    );
    expect(reportList(['RMX-02-ACT-0001', 'مفتوح'], 'ar')).toBe(
      '\u200f\u2068RMX-02-ACT-0001\u2069، مفتوح',
    );
  });
  it('change nothing in one script', () => {
    expect(reportText('byAt', 'en', { name: 'Sara', at: '1 Dec 2026' })).toBe('Sara, 1 Dec 2026');
    expect(reportText('byAt', 'ar', { name: 'سارة', at: '1 ديسمبر' })).toBe('سارة، 1 ديسمبر');
  });
});

describe('O-336 the address of a report', () => {
  const [a, b, place] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const info = { period: true, company: false, projectIds: [a, b] };
  const read = (params: Record<string, string>, today = '2026-12-31', given = info) =>
    readReportAddress('actions.summary', given, params, today);

  it('starts with last month until the 7th, then with this month', () => {
    expect(read({}, '2026-12-07')).toMatchObject({
      period: 'last_month',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(read({}, '2026-12-08')).toMatchObject({ period: 'this_month', from: '2026-12-01' });
    expect(read({}, '2027-01-03')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('says why two dates can’t be used', () => {
    expect(read({ from: '2026-01-01', to: '' }).issue).toBe('missing');
    expect(read({ from: 'x', to: '2026-01-01' }).issue).toBe('missing');
    expect(read({ from: '2026-02-01', to: '2026-01-01' }).issue).toBe('endBeforeStart');
    expect(read({ from: '2025-01-01', to: '2026-01-01' }).issue).toBeNull();
    expect(read({ from: '2025-01-01', to: '2026-01-02' }).issue).toBe('tooLong');
  });

  it('leaves out values and projects that aren’t valid, and names them', () => {
    const address = read({
      priority: 'high,urgent',
      source: 'permit',
      projects: `${a},${crypto.randomUUID()}`,
      search: 'crane',
    });
    expect(address.values).toEqual({ source: 'permit', projects: a });
    expect(address.dropped).toEqual(['priority', 'projects']);
  });

  it('keeps a place only while the report covers one project', () => {
    expect(read({ place, projects: a })).toMatchObject({ onlyProject: a, values: { place } });
    expect(read({ place }).dropped).toEqual(['place']);
    expect(read({ place }, '2026-12-31', { ...info, projectIds: [b] }).onlyProject).toBe(b);
    expect(read({}, '2026-12-31', { ...info, company: true, projectIds: [b] }).onlyProject).toBeNull();
  });

  it('opens a report again with the filters of its file', () => {
    const run = {
      reportKey: 'actions.summary',
      recordId: null,
      filters: { priority: 'high' },
      projects: [{ id: a, code: 'A', name: 'A' }],
      from: '2026-01-01',
      to: '2026-01-31',
    };
    expect(reportHref(run)).toBe(
      `/reports/actions.summary?priority=high&from=2026-01-01&to=2026-01-31&projects=${a}`,
    );
    expect(reportHref({ ...run, reportKey: 'permits.record', recordId: b })).toBeNull();
  });
});

describe('US-070: the notification of a file', () => {
  it.each(['en', 'ar'] as const)('says which file is ready (%s)', (language) => {
    for (const path of ['notifications.types.report_ready', 'notifications.types.report_failed']) {
      const text = at(messages(language), path) as string;
      expect(text).toMatch(/xlsx \{[^{}]*Excel/);
      expect(text).toMatch(/other \{[^{}]*PDF/);
    }
  });
});
