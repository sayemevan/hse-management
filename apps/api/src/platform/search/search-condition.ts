import { searchWords } from '@hse/shared';
import { and, type SQL, sql, type SQLWrapper } from 'drizzle-orm';

/**
 * T-160: every word of the text is somewhere in the normalised key. `instr` and not `LIKE`, whose
 * patterns D1 limits to 50 bytes (about 24 Arabic letters). Undefined when there is no word.
 */
export function searchCondition(key: SQLWrapper, text: string | null | undefined): SQL | undefined {
  return and(...searchWords(text ?? '').map((word) => sql`instr(${key}, ${word}) > 0`));
}

const REPLACEMENTS: readonly (readonly [string, string])[] = (() => {
  const char = (code: number) => `char(${String(code)})`;
  const text = (value: string) => `'${value}'`;
  const marks = [0x64b, 0x64c, 0x64d, 0x64e, 0x64f, 0x650, 0x651, 0x652, 0x670, 0x640];
  const digits = Array.from({ length: 10 }, (_, digit) => digit);
  return [
    ...marks.map((code) => [char(code), "''"] as const),
    ...[0x623, 0x625, 0x622, 0x671].map((code) => [char(code), text('ا')] as const),
    [text('ى'), text('ي')],
    [text('ة'), text('ه')],
    [text('ؤ'), text('و')],
    [text('ئ'), text('ي')],
    ...digits.flatMap((digit) => [
      [char(0x660 + digit), text(String(digit))] as const,
      [char(0x6f0 + digit), text(String(digit))] as const,
    ]),
  ];
})();

/**
 * `normalizeSearchText` in SQL, for short lists without a stored key (user accounts). Constants
 * only, no bound parameter. `lower()` handles A–Z.
 */
export function normalizedColumn(column: SQLWrapper): SQL {
  const open = sql.raw('replace('.repeat(REPLACEMENTS.length));
  const close = sql.raw(REPLACEMENTS.map(([from, to]) => `, ${from}, ${to})`).join(''));
  return sql`${open}lower(coalesce(${column}, ''))${close}`;
}
