import {
  renderChart,
  renderSwatch,
  reportDay,
  type ReportBlock,
  type ReportColumnType,
  type ReportDocument,
  reportText,
  reportTime,
  type ReportValue,
  reportValueText,
} from '@hse/shared';

import { REPORT_FONTS } from './report-fonts';

/** What the engine knows about a file beside its document. */
export interface ReportPrint {
  language: 'en' | 'ar';
  timeZone: string;
  companyName: string;
  /** A `data:` address, or null: the company name stands alone (US-069). */
  logo: string | null;
  madeBy: string;
  madeAt: number;
  /** The first 8 characters of the run id. */
  reference: string;
  /** `data:` addresses by file id; null = can't be read, absent = left out for size. */
  photos: ReadonlyMap<string, string | null>;
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? '',
  );

/** A CSS string: everything that could end it, or the style element, is written as a code. */
const cssText = (value: string) =>
  `"${value.replace(/["\\<>&\p{Cc}]/gu, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`;

/** Keeps a left-to-right code whole inside an Arabic line of a page margin. */
const isolated = (value: string) => `\u2066${value}\u2069`;

/** Record texts keep the direction of their own language. */
const text = (value: string) => `<bdi>${escape(value)}</bdi>`;
const code = (value: string) => `<bdi dir="ltr" class="code">${escape(value)}</bdi>`;

const WIDE_COLUMNS = 7;
const MADE_BY_MAX = 60;

function valueHtml(type: ReportColumnType, value: ReportValue, print: ReportPrint): string {
  const shown = reportValueText(type, value, print);
  if (value === null || value === '') return shown;
  if (type === 'reference' || type === 'number' || type === 'percent') return code(shown);
  return text(shown);
}

const isNumeric = (type: ReportColumnType) => type === 'number' || type === 'percent';

const isWide = (block: Extract<ReportBlock, { kind: 'table' }>) =>
  block.columns.length > WIDE_COLUMNS;
/** A register alone is landscape from its first page; only a mixed report turns for its wide table. */
const allWide = ({ blocks }: ReportDocument) =>
  blocks.some((block) => block.kind === 'table') &&
  blocks.every((block) => (block.kind === 'table' ? isWide(block) : block.kind !== 'chart'));

function table(block: Extract<ReportBlock, { kind: 'table' }>, print: ReportPrint): string {
  if (block.rows.length === 0)
    return `<h2>${text(block.title)}</h2><p class="empty">${text(block.empty)}</p>`;
  const total = block.columns.reduce((sum, column) => sum + (column.weight ?? 1), 0);
  const widths = block.columns
    .map((column) => `<col style="width:${(((column.weight ?? 1) / total) * 100).toFixed(2)}%">`)
    .join('');
  const cell = (type: ReportColumnType) => (isNumeric(type) ? ' class="n"' : '');
  const head = block.columns
    .map((column) => `<th scope="col"${cell(column.type)}>${text(column.label)}</th>`)
    .join('');
  const rows = block.rows
    .map(
      (row) =>
        `<tr>${block.columns
          .map(
            (column, index) =>
              `<td${cell(column.type)}>${valueHtml(column.type, row[index] ?? null, print)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');
  const wide = isWide(block) ? ' class="wide"' : '';
  return `<section${wide}><h2>${text(block.title)}</h2><table class="d"><colgroup>${widths}</colgroup><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></section>`;
}

function chart(
  block: Extract<ReportBlock, { kind: 'chart' }>,
  id: string,
  print: ReportPrint,
): string {
  // Nothing to draw: say so, as an empty table does.
  if (block.series.every((series) => series.values.every((value) => value === 0)))
    return `<h2>${text(block.title)}</h2><p class="empty">${text(reportText('noRecords', print.language))}</p>`;
  const legend =
    block.series.length > 1
      ? `<div class="legend">${block.series
          .map((series, index) => `<span>${renderSwatch(index, `${id}s${String(index)}`)} ${text(series.name)}</span>`)
          .join('')}</div>`
      : '';
  const drawing = renderChart({
    form: block.form,
    id,
    labels: block.labels,
    series: block.series,
    ...(block.stacked === undefined ? {} : { stacked: block.stacked }),
    rtl: print.language === 'ar',
    width: 680,
    summary: block.title,
  });
  return `<figure><figcaption>${text(block.title)}</figcaption>${legend}${drawing}</figure>`;
}

function photos(block: Extract<ReportBlock, { kind: 'photos' }>, print: ReportPrint): string {
  let leftOut = block.leftOut;
  const shown = block.items.flatMap(({ fileId, caption }) => {
    const data = print.photos.get(fileId);
    if (data === undefined) {
      leftOut += 1;
      return [];
    }
    const image =
      data === null
        ? `<div class="missing">${text(reportText('photoMissing', print.language))}</div>`
        : `<img src="${escape(data)}" alt="${escape(caption)}">`;
    return [`<figure class="photo">${image}<figcaption>${text(caption)}</figcaption></figure>`];
  });
  const note =
    leftOut > 0
      ? `<p class="empty">${text(reportText('photosLeftOut', print.language, { count: leftOut }))}</p>`
      : '';
  return `${shown.length > 0 ? `<div class="photos">${shown.join('')}</div>` : ''}${note}`;
}

function blockHtml(block: ReportBlock, index: number, print: ReportPrint): string {
  switch (block.kind) {
    case 'heading':
      return `<h2>${text(block.text)}</h2>`;
    case 'text':
      return `<p class="${block.tone === 'note' ? 'note' : 'text'}">${text(block.text)}</p>`;
    case 'figures':
      return `<div class="fig">${block.items
        .map((item) => `<div>${text(item.label)}<b>${valueHtml(item.type, item.value, print)}</b></div>`)
        .join('')}</div>`;
    case 'details':
      return `<dl>${block.items
        .map((item) => `<dt>${text(item.label)}</dt><dd>${valueHtml(item.type, item.value, print)}</dd>`)
        .join('')}</dl>`;
    case 'table':
      return table(block, print);
    case 'chart':
      return chart(block, `c${String(index)}`, print);
    case 'photos':
      return photos(block, print);
  }
}

/** Project and period lines at the top, so that a printed page explains itself (US-069 FR-2). */
function scopeLines(document: ReportDocument, print: ReportPrint): string {
  const say = (key: Parameters<typeof reportText>[0]) => reportText(key, print.language);
  const lines: [string, string][] = [];
  if (document.period)
    lines.push([
      say('period'),
      [document.period.from, document.period.to]
        .map((day) => text(reportDay(day, print.language)))
        .join(' – '),
    ]);
  if (document.filters)
    lines.push([
      say('filters'),
      document.filters.length > 0
        ? document.filters.map((f) => `${text(f.label)}: ${text(f.value)}`).join(' · ')
        : text(say('noFilters')),
    ]);
  if (document.projects.length > 0)
    lines.push([
      say(document.projects.length === 1 ? 'project' : 'projects'),
      document.projects.map((p) => `${code(p.code)} ${text(p.name)}`).join(' · '),
    ]);
  else if (document.filters) lines.push([say('covers'), text(say('wholeCompany'))]);
  if (document.status) lines.push([say('status'), `<strong>${text(document.status)}</strong>`]);
  return `<dl>${lines.map(([label, value]) => `<dt>${text(label)}</dt><dd>${value}</dd>`).join('')}</dl>`;
}

function headerScope(document: ReportDocument, print: ReportPrint): string {
  if (document.reference) return code(document.reference);
  const [first] = document.projects;
  if (!first) return '';
  return document.projects.length === 1
    ? `${code(first.code)}<br>${text(first.name)}`
    : text(reportText('projectCount', print.language, { count: document.projects.length }));
}

/**
 * T-166, T-167: the page the browser turns into a PDF. It holds everything it needs; the policy in
 * its head forbids scripts and any address outside itself, and every value is escaped.
 */
export function reportHtml(document: ReportDocument, print: ReportPrint): string {
  const { language } = print;
  const rtl = language === 'ar';
  const [start, end] = rtl ? ['right', 'left'] : ['left', 'right'];
  const direction = rtl ? 'rtl' : 'ltr';
  const name =
    print.madeBy.length > MADE_BY_MAX ? `${print.madeBy.slice(0, MADE_BY_MAX - 1)}…` : print.madeBy;
  const madeBy = reportText('madeBy', language, {
    name,
    at: reportTime(print.madeAt, language, print.timeZone),
    zone: isolated(print.timeZone),
  });
  const reference = reportText('report', language, { reference: isolated(print.reference) });
  const margin = `direction:${direction};font:7.5pt "IBM Plex Sans","IBM Plex Sans Arabic";color:#4b5563`;
  const warning = document.everyPage.join(' · ');
  const top = warning
    ? `@top-center{content:${cssText(warning)};width:100%;text-align:center;direction:${direction};font:600 9pt "IBM Plex Sans","IBM Plex Sans Arabic";color:#111827;border:1pt solid #111827;height:8mm;margin:6mm 0 4mm;vertical-align:middle}`
    : '';
  const page = `${top}
@bottom-${start}{content:${cssText(madeBy)};width:62%;text-align:${start};${margin}}
@bottom-${end}{content:${cssText(`${reference}  ·  ${reportText('page', language)} `)} counter(page) ${cssText(` ${reportText('pageOf', language)} `)} counter(pages);width:38%;text-align:${end};${margin}}`;
  const fonts = REPORT_FONTS.map(
    (font) =>
      `@font-face{font-family:"${font.family}";font-weight:${String(font.weight)};src:url(data:font/woff2;base64,${font.data}) format("woff2")}`,
  ).join('\n');
  const logo = print.logo ? `<img class="logo" src="${escape(print.logo)}" alt="">` : '';
  const title = document.reference ? `${document.reference} ${document.title}` : document.title;
  return `<!doctype html>
<html lang="${language}" dir="${direction}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<title>${escape(title)}</title><style>${fonts}
@page{size:A4 portrait;margin:${warning ? '22mm' : '14mm'} 13mm 18mm;${page}}
@page wide{size:A4 landscape}
${STYLE}</style></head><body${allWide(document) ? ' class="wide"' : ''}>
<header>${logo}<div><div class="c">${text(print.companyName)}</div><h1>${text(document.title)}</h1></div><div class="s">${headerScope(document, print)}</div></header>
${scopeLines(document, print)}
${document.blocks.map((block, index) => blockHtml(block, index, print)).join('\n')}
</body></html>`;
}

const STYLE = `*{box-sizing:border-box}
body{margin:0;font:9pt/1.5 "IBM Plex Sans","IBM Plex Sans Arabic";color:#111827;-webkit-print-color-adjust:exact;print-color-adjust:exact;overflow-wrap:anywhere}
header{display:flex;align-items:center;gap:10pt;border-bottom:1.5pt solid #1d4ed8;padding-bottom:8pt}
.logo{max-width:42mm;max-height:16mm;object-fit:contain}
header .c{font-weight:600}h1{margin:0;font-size:17pt;line-height:1.3}
header .s{margin-inline-start:auto;text-align:end;max-width:40%}
.code{white-space:nowrap}
dl{display:grid;grid-template-columns:42mm 1fr;gap:1.5pt 10pt;margin:8pt 0}dt{color:#4b5563}dd{margin:0;white-space:pre-line}
.fig{display:grid;grid-template-columns:repeat(4,1fr);gap:6pt;margin:10pt 0}
.fig div{border:.75pt solid #d1d5db;border-radius:4pt;padding:5pt 8pt;break-inside:avoid}.fig b{display:block;font-size:16pt;line-height:1.3;font-weight:600}
strong{font-weight:600}
.text{white-space:pre-line;margin:4pt 0}.empty{color:#4b5563;margin:4pt 0}
.note{background:#f3f4f6;border-inline-start:3pt solid #6b7280;padding:5pt 8pt;margin:8pt 0;white-space:pre-line}
h2{font-size:11.5pt;margin:14pt 0 5pt;break-after:avoid;font-weight:600}h2+p,h2+dl{break-before:avoid;margin-top:0}
figure{margin:12pt 0;break-inside:avoid}figcaption{font-weight:600;font-size:10.5pt}figure svg{max-width:100%;height:auto}
.legend{display:flex;gap:14pt;margin:3pt 0}.legend svg{vertical-align:-2px}
.photos{display:grid;grid-template-columns:1fr 1fr;gap:8pt;margin:6pt 0}
.photo{margin:0}.photo img{display:block;width:100%;max-height:78mm;object-fit:contain;object-position:start;background:#f3f4f6}
.photo figcaption{font-weight:400;font-size:8pt;margin-top:2pt}.missing{border:.75pt dashed #6b7280;padding:14pt;text-align:center;color:#4b5563}
.wide{page:wide}
table.d{width:100%;border-collapse:collapse;font-size:8pt;table-layout:fixed}
.d th{background:#e5e7eb;text-align:start;font-weight:600;padding:4pt;vertical-align:bottom}
.d td{padding:3.5pt 4pt;border-bottom:.5pt solid #d1d5db;vertical-align:top;white-space:pre-line}.d .n{text-align:end}
.d tr{break-inside:avoid}.d thead{display:table-header-group}.d .code{white-space:normal}
`;
