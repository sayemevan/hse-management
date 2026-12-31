import {
  type ReportColumn,
  type ReportColumnType,
  type ReportDocument,
  reportText,
  type ReportTextKey,
  type ReportValue,
  reportValueText,
} from '@hse/shared';

import type { ReportPrint } from './report-html';
import { ZipWriter } from './zip';

// US-070: the tables of a report document as a workbook. Every text is written as text: nothing in
// a record can become a formula (T-168).

export type ReportSheetInfo = Omit<ReportPrint, 'logo' | 'photos'>;

/** Excel's limits. */
const CELL_TEXT = 32_767;
const SHEET_NAME = 31;
const DAY_MS = 86_400_000;
/** 1 March 1900: before it Excel counts a day that never was. */
const FIRST_DAY = Date.UTC(1900, 2, 1);
const EPOCH = Date.UTC(1899, 11, 30);
/** Rows turned into text at a time. */
const CHUNK = 500;

// ---- Cells -------------------------------------------------------------------------------------

/** The order of `cellXfs` below. */
const STYLE = {
  text: 0,
  /** Stays a text when someone edits the cell: `=1+1`. */
  typed: 1,
  reference: 2,
  typedReference: 3,
  number: 4,
  percent: 5,
  date: 6,
  datetime: 7,
  header: 8,
  title: 9,
  heading: 10,
  label: 11,
} as const;

const align = (more = '') => `<alignment vertical="top" wrapText="1"${more}/>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="16"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="12"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE5E7EB"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">${[
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">${align()}</xf>`,
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1" applyAlignment="1">${align()}</xf>`,
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">${align(' readingOrder="1"')}</xf>`,
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1" applyAlignment="1">${align(' readingOrder="1"')}</xf>`,
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>`,
  `<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>`,
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>`,
  `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>`,
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">${align()}</xf>`,
  `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
  `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">${align()}</xf>`,
].join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Without the characters that no XML file may hold, and half of a pair. */
function clean(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '') // eslint-disable-line no-control-regex
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
}

function xmlText(text: string): string {
  return (
    clean(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/\r\n?/g, '\n')
  );
}

/** Excel reads `_x000D_` in a cell as a character; a text that says so stays what it says. */
const cellText = (text: string): string => {
  const kept = text.length > CELL_TEXT ? `${text.slice(0, CELL_TEXT - 1)}…` : text;
  return xmlText(kept).replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_');
};

/** `A`, `Z`, `AA`. */
export function columnName(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

/** Days since 1900 as Excel counts them, in the company's clock; null when Excel has no such day. */
function serialOf(utcWallTime: number): number | null {
  return Number.isFinite(utcWallTime) && utcWallTime >= FIRST_DAY
    ? (utcWallTime - EPOCH) / DAY_MS
    : null;
}

/** An instant as the clock on the wall shows it. The offset is the same for a quarter of an hour. */
export function wallClock(timeZone: string): (epochMs: number) => number {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const offsets = new Map<number, number>();
  const quarter = 900_000;
  return (epochMs) => {
    const key = Math.floor(epochMs / quarter);
    let offset = offsets.get(key);
    if (offset === undefined) {
      const at = key * quarter;
      const part = Object.fromEntries(
        format.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
      );
      offset =
        Date.UTC(
          part.year ?? 0,
          (part.month ?? 1) - 1,
          part.day,
          part.hour,
          part.minute,
          part.second,
        ) - at;
      offsets.set(key, offset);
    }
    return epochMs + offset;
  };
}

interface Cell {
  type: ReportColumnType;
  value: ReportValue;
  style?: number;
}

class SheetText {
  private readonly wall: (epochMs: number) => number;

  constructor(private readonly info: ReportSheetInfo) {
    this.wall = wallClock(info.timeZone);
  }

  /** What people see, to choose the width of a column. */
  shown({ type, value }: Cell): string {
    if (value === null) return '';
    if (type === 'date') return '2026-01-01';
    if (type === 'datetime') return '2026-01-01 00:00';
    return String(value);
  }

  private words(at: string, value: string, type: ReportColumnType, style?: number): string {
    const typed = /^[=+\-@\t]/.test(value);
    const usual =
      type === 'reference'
        ? typed
          ? STYLE.typedReference
          : STYLE.reference
        : typed
          ? STYLE.typed
          : STYLE.text;
    return `<c r="${at}" s="${String(style ?? usual)}" t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
  }

  cell(at: string, { type, value, style }: Cell): string {
    if (value === null || value === '') return '';
    const number = (serial: number, usual: number) =>
      `<c r="${at}" s="${String(style ?? usual)}"><v>${String(serial)}</v></c>`;
    if (type === 'date' || type === 'datetime') {
      const serial = serialOf(
        typeof value === 'number' ? this.wall(value) : Date.parse(`${value}T00:00:00Z`),
      );
      if (serial !== null)
        return type === 'date'
          ? number(Math.floor(serial), STYLE.date)
          : number(serial, STYLE.datetime);
      return this.words(at, reportValueText(type, value, this.info), type, style);
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return '';
      return type === 'percent' ? number(value / 100, STYLE.percent) : number(value, STYLE.number);
    }
    return this.words(at, value, type, style);
  }

  row(index: number, cells: readonly Cell[]): string {
    const at = String(index);
    return `<row r="${at}">${cells.map((cell, column) => this.cell(`${columnName(column)}${at}`, cell)).join('')}</row>`;
  }
}

// ---- Sheets ------------------------------------------------------------------------------------

interface Sheet {
  name: string;
  widths: number[];
  /** The first row is fixed and has filters. */
  table: { columns: number; rows: number } | null;
  /** Written while they are read, a part at a time. */
  rows: Iterable<string>;
}

const width = (length: number, most: number) => Math.min(most, Math.max(10, length + 2));

/** Header and first rows decide; a very long text wraps. */
function tableSheet(
  text: SheetText,
  name: string,
  columns: readonly Pick<ReportColumn, 'label' | 'type'>[],
  rows: readonly (readonly ReportValue[])[],
): Sheet {
  const sample = rows.slice(0, 200);
  return {
    name,
    widths: columns.map(({ label, type }, index) =>
      width(
        Math.max(
          // Room for the filter's arrow.
          label.length + 3,
          ...sample.map((row) => text.shown({ type, value: row[index] ?? null }).length),
        ),
        50,
      ),
    ),
    table: { columns: columns.length, rows: rows.length + 1 },
    rows: tableRows(text, columns, rows),
  };
}

function* tableRows(
  text: SheetText,
  columns: readonly Pick<ReportColumn, 'label' | 'type'>[],
  rows: readonly (readonly ReportValue[])[],
): Iterable<string> {
  yield text.row(
    1,
    columns.map(({ label }) => ({ type: 'text', value: label, style: STYLE.header })),
  );
  for (let start = 0; start < rows.length; start += CHUNK)
    yield rows
      .slice(start, start + CHUNK)
      .map((row, index) =>
        text.row(
          start + index + 2,
          columns.map(({ type }, column) => ({ type, value: row[column] ?? null })),
        ),
      )
      .join('');
}

/** What the file is, what it covers, and every block that isn't a table. */
function aboutSheet(text: SheetText, document: ReportDocument, info: ReportSheetInfo): Sheet {
  const say = (key: ReportTextKey, values?: Record<string, string | number>) =>
    reportText(key, info.language, values);
  const rows: Cell[][] = [];
  const line = (label: string, ...values: Omit<Cell, 'style'>[]) =>
    rows.push([{ type: 'text', value: label, style: STYLE.label }, ...values]);
  const words = (value: string): Cell => ({ type: 'text', value });

  rows.push([{ type: 'text', value: document.title, style: STYLE.title }], []);
  line(say('company'), words(info.companyName));
  if (document.projects.length === 0) line(say('covers'), words(document.covers ?? say('wholeCompany')));
  document.projects.forEach(({ code, name }, index) => {
    line(
      index > 0 ? '' : say(document.projects.length === 1 ? 'project' : 'projects'),
      words(name),
      { type: 'reference', value: code },
    );
  });
  if (document.period) {
    line(say('periodFrom'), { type: 'date', value: document.period.from });
    line(say('periodTo'), { type: 'date', value: document.period.to });
  }
  if (document.filters?.length)
    for (const { label, value } of document.filters) line(label, words(value));
  else line(say('filters'), words(say('noFilters')));
  line(say('madeByName'), words(info.madeBy));
  line(say('madeOn'), { type: 'datetime', value: info.madeAt }, words(info.timeZone));
  line(say('reportNumber'), { type: 'reference', value: info.reference });

  for (const block of document.blocks) {
    if (block.kind === 'heading')
      rows.push([], [{ type: 'text', value: block.text, style: STYLE.heading }]);
    else if (block.kind === 'text') rows.push([], [{ type: 'text', value: block.text }]);
    else if (block.kind === 'figures' || block.kind === 'details') {
      rows.push([]);
      for (const { label, value, type } of block.items) line(label, { type, value });
    }
  }
  return {
    name: say('sheetAbout'),
    widths: [36, 50, 24],
    table: null,
    rows: rows.flatMap((cells, index) => (cells.length > 0 ? [text.row(index + 1, cells)] : [])),
  };
}

/** Excel refuses some characters, more than 31 of them, and the same name twice. */
export function sheetNames(titles: readonly string[]): string[] {
  const used = new Set<string>();
  return titles.map((title) => {
    const plain =
      clean(title)
        .replace(/[[\]:*?/\\]+/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^['\s]+|['\s]+$/g, '') || 'Sheet';
    for (let copy = 1; ; copy++) {
      const end = copy === 1 ? '' : ` (${String(copy)})`;
      const name = `${clean(plain.slice(0, SHEET_NAME - end.length)).replace(/['\s]+$/, '')}${end}`;
      const key = name.toLowerCase();
      // "History" is Excel's own.
      if (used.has(key) || key === 'history') continue;
      used.add(key);
      return name;
    }
  });
}

function* sheetXml(sheet: Sheet, rightToLeft: boolean, first: boolean): Iterable<string> {
  const view = `<sheetView${rightToLeft ? ' rightToLeft="1"' : ''}${first ? ' tabSelected="1"' : ''} workbookViewId="0"`;
  yield `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews>${
    sheet.table
      ? `${view}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>`
      : `${view}/>`
  }</sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${sheet.widths
    .map(
      (value, index) =>
        `<col min="${String(index + 1)}" max="${String(index + 1)}" width="${String(value)}" customWidth="1"/>`,
    )
    .join('')}</cols><sheetData>`;
  yield* sheet.rows;
  const range =
    sheet.table &&
    `A1:${columnName(sheet.table.columns - 1)}${String(sheet.table.rows)}`;
  yield `</sheetData>${range ? `<autoFilter ref="${range}"/>` : ''}</worksheet>`;
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** A sheet "About", one sheet per table, and the numbers of each chart (US-070). */
export async function reportXlsx(
  document: ReportDocument,
  info: ReportSheetInfo,
): Promise<Uint8Array<ArrayBuffer>> {
  const text = new SheetText(info);
  const sheets: Sheet[] = [aboutSheet(text, document, info)];
  for (const block of document.blocks) {
    if (block.kind === 'table')
      sheets.push(tableSheet(text, block.title, block.columns, block.rows));
    else if (block.kind === 'chart')
      sheets.push(
        tableSheet(
          text,
          block.title,
          [
            { label: reportText('name', info.language), type: 'text' },
            ...block.series.map(({ name }) => ({ label: name, type: 'number' as const })),
          ],
          block.labels.map((label, index) => [
            label,
            ...block.series.map(({ values }) => values[index] ?? null),
          ]),
        ),
      );
  }
  const names = sheetNames(sheets.map(({ name }) => name));
  const files = sheets.map((_, index) => `worksheets/sheet${String(index + 1)}.xml`);
  const rightToLeft = info.language === 'ar';

  const zip = new ZipWriter();
  await zip.add('[Content_Types].xml', [
    `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${files.map((file) => `<Override PartName="/xl/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  ]);
  await zip.add('_rels/.rels', [
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${PACKAGE}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  ]);
  const made = new Date(info.madeAt).toISOString().replace(/\.\d+Z$/, 'Z');
  await zip.add('docProps/core.xml', [
    `${HEAD}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(document.title)}</dc:title><dc:creator>${xmlText(info.companyName)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${made}</dcterms:created></cp:coreProperties>`,
  ]);
  await zip.add('xl/workbook.xml', [
    `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${names.map((name, index) => `<sheet name="${xmlText(name)}" sheetId="${String(index + 1)}" r:id="rId${String(index + 1)}"/>`).join('')}</sheets></workbook>`,
  ]);
  await zip.add('xl/_rels/workbook.xml.rels', [
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${files.map((file, index) => `<Relationship Id="rId${String(index + 1)}" Type="${REL}/worksheet" Target="${file}"/>`).join('')}<Relationship Id="rId${String(files.length + 1)}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
  ]);
  await zip.add('xl/styles.xml', [STYLES]);
  for (const [index, sheet] of sheets.entries())
    await zip.add(`xl/${files[index] ?? ''}`, sheetXml(sheet, rightToLeft, index === 0));
  return zip.finish();
}
