import {
  type FilterList,
  filterFields,
  LIST_EXPORT_KEYS,
  LIST_EXPORTS,
  type ListExportKey,
  type ReportDocument,
} from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { reportXlsx } from '../src/platform/reporting';
import {
  columnName,
  sheetNames,
  type ReportSheetInfo,
} from '../src/platform/reporting/report-xlsx';
import { readXlsx, unzip } from './support/xlsx';

const info = (more: Partial<ReportSheetInfo> = {}): ReportSheetInfo =>
  ({
    language: 'en',
    timeZone: 'Asia/Riyadh',
    companyName: 'Rimal & Sons',
    madeBy: 'Sara',
    madeAt: Date.parse('2026-02-28T21:30:00Z'),
    reference: 'ab12cd34',
    ...more,
  }) as ReportSheetInfo;

type Table = Extract<ReportDocument['blocks'][number], { kind: 'table' }>;
const documentOf = (table: Partial<Table>, more: Partial<ReportDocument> = {}): ReportDocument => ({
  title: 'Actions',
  reference: null,
  status: null,
  everyPage: [],
  projects: [{ code: 'RMX-02', name: 'Tower' }],
  period: null,
  filters: [],
  blocks: [
    {
      kind: 'table',
      title: 'Lines',
      columns: [{ key: 'note', label: 'Note', type: 'text' }],
      rows: [],
      empty: 'Nothing',
      ...table,
    },
  ],
  ...more,
});
const linesOf = async (table: Partial<Table>, more?: Partial<ReportSheetInfo>) => {
  const sheets = readXlsx(await reportXlsx(documentOf(table), info(more)));
  const lines = sheets[1];
  if (!lines) throw new Error('No sheet');
  return lines;
};
/** 2026-03-01 as Excel counts days. */
const MARCH_1 = 46_082;

describe('US-070 the Excel file', () => {
  it('names every part it has', async () => {
    const files = unzip(await reportXlsx(documentOf({}), info()));
    const types = files.get('[Content_Types].xml') ?? '';
    for (const name of files.keys())
      if (!name.endsWith('.rels') && name !== '[Content_Types].xml')
        expect(types).toContain(`PartName="/${name}"`);
    const links = files.get('xl/_rels/workbook.xml.rels') ?? '';
    for (const [, target = ''] of links.matchAll(/Target="([^"]+)"/g))
      expect(files.has(`xl/${target}`), target).toBe(true);
  });

  it('keeps every text a text', async () => {
    const texts = [
      '=1+1',
      '+966',
      '-5',
      '@SUM(A1)',
      '\t=1',
      '<b>&"x"',
      'line\r\nnext',
      '_x000D_',
      ' a ',
    ];
    const { rows, xml } = await linesOf({ rows: texts.map((text) => [text]) });
    expect(rows.slice(1).map((row) => row.A)).toEqual([
      ...texts.slice(0, 6),
      'line\nnext',
      '_x005F_x000D_',
      ' a ',
    ]);
    expect(xml).not.toContain('<f>');
    // The first five keep their quote prefix.
    expect(xml.match(/ s="1" /g)).toHaveLength(5);
  });

  it('leaves out what Excel refuses and cuts at its limit', async () => {
    const { rows } = await linesOf({
      rows: [
        ['a\u0000b\u0007c\ufffe'],
        ['x\ud83d'],
        ['😀'],
        ['y'.repeat(32_767)],
        ['y'.repeat(32_768)],
      ],
    });
    expect(rows.slice(1, 4).map((row) => row.A)).toEqual(['abc', 'x', '😀']);
    expect(rows[4]?.A).toHaveLength(32_767);
    expect(rows[5]?.A).toBe(`${'y'.repeat(32_766)}…`);
  });

  it('writes numbers and days that Excel can sort, in the clock of the company', async () => {
    const { rows } = await linesOf({
      columns: [
        { key: 'n', label: 'N', type: 'number' },
        { key: 'p', label: 'P', type: 'percent' },
        { key: 'd', label: 'D', type: 'date' },
        { key: 't', label: 'T', type: 'datetime' },
        { key: 'i', label: 'I', type: 'date' },
      ],
      rows: [
        // Midnight in Riyadh is 21:00 UTC of the day before.
        [
          0,
          50,
          '2026-03-01',
          Date.parse('2026-02-28T21:00:00Z'),
          Date.parse('2026-02-28T21:00:00Z'),
        ],
        [
          1.5,
          100,
          '2026-02-28',
          Date.parse('2026-02-28T09:00:00Z'),
          Date.parse('2026-02-28T20:59:59Z'),
        ],
        [null, null, null, null, null],
      ],
    });
    expect(rows[1]).toEqual({
      A: 0,
      B: 0.5,
      C: MARCH_1,
      D: MARCH_1,
      E: MARCH_1,
    });
    expect(rows[2]).toEqual({
      A: 1.5,
      B: 1,
      C: MARCH_1 - 1,
      D: MARCH_1 - 0.5,
      E: MARCH_1 - 1,
    });
    expect(rows[3]).toEqual({});
  });

  it('fixes the header with filters; Arabic runs right to left', async () => {
    const rows = [['a'], ['b']];
    const { xml } = await linesOf({ rows });
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('<autoFilter ref="A1:A3"/>');
    expect(xml).not.toContain('rightToLeft');
    for (const sheet of readXlsx(await reportXlsx(documentOf({ rows }), info({ language: 'ar' }))))
      expect(sheet.xml).toContain('rightToLeft="1"');
  });

  it('says on the first sheet what the file is', async () => {
    const [about] = readXlsx(
      await reportXlsx(
        documentOf(
          {},
          {
            period: { from: '2026-02-01', to: '2026-03-01' },
            filters: [{ label: 'Status', value: 'Open' }],
          },
        ),
        info(),
      ),
    );
    const lines = (about?.rows ?? []).map((row) => Object.values(row));
    expect(lines).toContainEqual(['Actions']);
    expect(lines).toContainEqual(['Project', 'Tower', 'RMX-02']);
    expect(lines).toContainEqual(['Status', 'Open']);
    expect(lines.some(([, value]) => value === MARCH_1)).toBe(true);
    expect(lines.some(([, value]) => value === 'Rimal & Sons')).toBe(true);
    expect(lines.some(([, , zone]) => zone === 'Asia/Riyadh')).toBe(true);
  });

  it('writes the numbers of a chart', async () => {
    const sheets = readXlsx(
      await reportXlsx(
        documentOf(
          {},
          {
            blocks: [
              {
                kind: 'chart',
                title: 'By month',
                labels: ['Jan', 'Feb'],
                series: [{ name: 'Opened', values: [3, 0] }],
              } as unknown as ReportDocument['blocks'][number],
            ],
          },
        ),
        info(),
      ),
    );
    expect(sheets[1]?.rows.slice(1)).toEqual([
      { A: 'Jan', B: 3 },
      { A: 'Feb', B: 0 },
    ]);
  });

  it('gives sheets names Excel takes, and columns their letters', () => {
    const long = 'A very long title of a table in a report';
    const names = sheetNames(['a/b:c', 'A B C', "'x'", 'History', '', long, long]);
    expect(names.slice(0, 5)).toEqual(['a b c', 'A B C (2)', 'x', 'History (2)', 'Sheet']);
    expect(names.every((name) => name.length <= 31)).toBe(true);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });
});

describe('US-070 the filters of a list', () => {
  const lists: Record<ListExportKey, FilterList | null> = {
    'actions.list': 'actions',
    'inspections.list': 'inspections',
    'permits.list': 'permits',
    'safety_events.list': 'safety_events',
    'risk_assessments.list': 'risk_assessments',
    'toolbox_talks.list': 'toolbox_talks',
    'waste.register': 'waste',
    // This list has filters of its own.
    'drills.register': null,
    'equipment.list': 'equipment',
    'equipment.register': 'equipment',
    'workforce.list': 'workforce',
    'projects.list': 'projects',
  };
  it.each(LIST_EXPORT_KEYS)('%s takes every filter the app sends', (key) => {
    const list = lists[key];
    if (!list) return;
    const known = Object.keys(LIST_EXPORTS[key].shape);
    // A period is sent as its days.
    const sent = filterFields(list).filter((name) => name !== 'period');
    // Of the company's register; the list of a project ignores them and the button leaves them out.
    const ignored = key === 'equipment.list' ? ['project', 'unassigned', 'retired'] : [];
    expect(sent.filter((name) => !known.includes(name))).toEqual(ignored);
  });
});
