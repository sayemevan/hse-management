/**
 * T-172: the platform's two chart forms, drawn as SVG text. The same drawing is used on screen and
 * in the PDF reports. Every text is escaped here, so the result may be inserted into a page.
 */
export interface ChartSeries {
  name: string;
  values: readonly number[];
}

export interface ChartInput {
  form: 'bars' | 'columns';
  /** Unique on the page: names the fill patterns. */
  id: string;
  labels: readonly string[];
  /** One series for bars, up to three for columns. */
  series: readonly ChartSeries[];
  /** Columns on top of each other (parts of a whole) instead of side by side. */
  stacked?: boolean;
  /** Arabic: columns and bars run from right to left. */
  rtl?: boolean;
  /** Width in px; text keeps its size, so draw at the width that is shown. */
  width?: number;
  /** The whole chart in one sentence, for screen readers. */
  summary: string;
}

const INK = '#111827';
const AXIS = '#6b7280';
const FONT = 12;
const HATCH_LIGHT = '#93b4e8';
const BLUE = '#1d4ed8';
/** Widest a column or bar gets, and the gap between touching marks. */
const MARK_MAX = 24;
const GAP = 2;

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? '',
  );
const n = (value: number) => String(Math.round(value * 10) / 10);

/** The fill of a series: solid, hatched, dark. They differ without colour too. */
function fillOf(index: number, id: string): string {
  return [BLUE, `url(#${id}-hatch)`, INK][index % 3] ?? BLUE;
}

function defs(id: string): string {
  return `<defs><pattern id="${id}-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${HATCH_LIGHT}"/><rect width="2" height="6" fill="${BLUE}"/></pattern></defs>`;
}

function svg(width: number, height: number, summary: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escape(summary)}" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}" direction="ltr" font-size="${String(FONT)}" fill="${INK}">${body}</svg>`;
}

const text = (x: number, y: number, anchor: 'start' | 'middle' | 'end', value: string) =>
  `<text x="${n(x)}" y="${n(y)}" text-anchor="${anchor}">${escape(value)}</text>`;

/** About how wide a text is drawn; Arabic and Latin letters average a little over half the size. */
const widthOf = (value: string) => value.length * FONT * 0.58;

/** A name that is too long for its place ends in "…"; the tip and the table have all of it. */
function fitted(value: string, width: number): string {
  if (widthOf(value) <= width) return value;
  return `${value.slice(0, Math.max(1, Math.floor(width / (FONT * 0.58)) - 1)).trimEnd()}…`;
}

/** Rounded at the end away from the baseline only. */
function column(x: number, y: number, w: number, h: number, round: boolean, fill: string, tip: string): string {
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `<path d="M${n(x)} ${n(y + h)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}H${n(x + w - r)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)}V${n(y + h)}Z" fill="${fill}"><title>${escape(tip)}</title></path>`;
}

function columns(input: ChartInput): string {
  const { labels, series, id, stacked = false, rtl = false } = input;
  const width = input.width ?? 680;
  const top = 18;
  const base = 150;
  const count = Math.max(1, labels.length);
  const band = width / count;
  const at = (index: number) => (rtl ? width - (index + 1) * band : index * band);
  const valueOf = (item: ChartSeries, index: number) => item.values[index] ?? 0;
  const totals = labels.map((_, index) => series.reduce((sum, item) => sum + valueOf(item, index), 0));
  const max = Math.max(1, ...(stacked ? totals : series.flatMap((item) => [...item.values])));
  const scale = (value: number) => (value / max) * (base - top);
  const side = stacked ? 1 : Math.max(1, series.length);
  const mark = Math.min(MARK_MAX, (band * 0.7 - GAP * (side - 1)) / side);
  const every = Math.max(1, Math.ceil((Math.max(0, ...labels.map(widthOf)) + 4) / band));
  const body = labels.map((label, index) => {
    const middle = at(index) + band / 2;
    const parts: string[] = [];
    if (stacked) {
      let y = base;
      const shown = series.map((item, k) => ({ item, k, value: valueOf(item, index) })).filter(({ value }) => value > 0);
      shown.forEach(({ item, k, value }, position) => {
        const height = scale(value);
        const gap = position < shown.length - 1 && height > GAP * 2 ? GAP : 0;
        y -= height;
        parts.push(
          column(middle - mark / 2, y + gap, mark, height - gap, position === shown.length - 1, fillOf(k, id), `${label} · ${item.name}: ${String(value)}`),
        );
      });
      parts.push(text(middle, y - 5, 'middle', String(totals[index] ?? 0)));
    } else {
      const start = middle - (mark * side + GAP * (side - 1)) / 2;
      series.forEach((item, k) => {
        const value = valueOf(item, index);
        const x = start + (rtl ? side - 1 - k : k) * (mark + GAP);
        const height = scale(value);
        if (value > 0)
          parts.push(column(x, base - height, mark, height, true, fillOf(k, id), `${label} · ${item.name}: ${String(value)}`));
        parts.push(text(x + mark / 2, base - height - 5, 'middle', String(value)));
      });
    }
    // Counted from the newest month, which always keeps its name.
    if ((labels.length - 1 - index) % every === 0) {
      // The outer names move inwards, so that the edge doesn't cut them.
      const half = Math.min(widthOf(label), width) / 2;
      const x = Math.min(width - half, Math.max(half, middle));
      parts.push(text(x, base + 16, 'middle', label));
    }
    return parts.join('');
  });
  const axis = `<line x1="0" x2="${n(width)}" y1="${String(base)}" y2="${String(base)}" stroke="${AXIS}"/>`;
  return svg(width, base + 24, input.summary, `${defs(id)}${body.join('')}${axis}`);
}

function bars(input: ChartInput): string {
  const { labels, series, rtl = false } = input;
  const width = input.width ?? 680;
  const values = series[0]?.values ?? [];
  const max = Math.max(1, ...values);
  const row = 28;
  const names = Math.min(width * 0.45, Math.max(0, ...labels.map(widthOf)) + 10);
  const room = width - names - 44;
  const thick = 14;
  const body = labels.map((label, index) => {
    const value = values[index] ?? 0;
    const y = index * row;
    const length = Math.max(value > 0 ? 3 : 0, (value / max) * room);
    const x = rtl ? width - names - length : names;
    const r = Math.min(4, length);
    const top = y + (row - thick) / 2;
    const inner = rtl ? x + length : x;
    const outer = rtl ? x : x + length;
    const inward = rtl ? r : -r;
    const bar = `<path d="M${n(inner)} ${n(top)}H${n(outer + inward)}Q${n(outer)} ${n(top)} ${n(outer)} ${n(top + r)}V${n(top + thick - r)}Q${n(outer)} ${n(top + thick)} ${n(outer + inward)} ${n(top + thick)}H${n(inner)}Z" fill="${BLUE}"><title>${escape(`${label}: ${String(value)}`)}</title></path>`;
    const line = y + row / 2 + 4;
    return [
      text(rtl ? width : 0, line, rtl ? 'end' : 'start', fitted(label, names - 6)),
      length > 0 ? bar : '',
      text(rtl ? outer - 6 : outer + 6, line, rtl ? 'end' : 'start', String(value)),
    ].join('');
  });
  return svg(width, Math.max(1, labels.length) * row, input.summary, body.join(''));
}

export function renderChart(input: ChartInput): string {
  if (!/^[A-Za-z][\w-]*$/.test(input.id)) throw new Error('invalid chart id');
  return input.form === 'bars' ? bars(input) : columns(input);
}

/** The swatch of a series in the legend. */
export function renderSwatch(index: number, id: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" aria-hidden="true">${defs(id)}<rect width="12" height="12" rx="2" fill="${fillOf(index, id)}"/></svg>`;
}
