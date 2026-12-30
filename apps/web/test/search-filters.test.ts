import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { missingValues } from '../src/modules/filters/filter-defs';
import { matchParts } from '../src/modules/search/match-text';

const marked = (text: string, search: string) =>
  matchParts(text, search)
    .filter((part) => part.match)
    .map((part) => part.text);

describe('US-079: marking the match', () => {
  it('marks every word, in any case', () => {
    expect(marked('Lifting plan for the lifting crew', 'LIFTING crew')).toEqual(['Lifting', 'lifting', 'crew']);
  });
  it('marks the original Arabic spelling', () => {
    expect(marked('أحمد السيد', 'احمد')).toEqual(['أحمد']);
    expect(marked('مُحَمَّد علي', 'محمد')).toEqual(['مُحَمَّد']);
  });
  it('finds Arabic digits and record numbers', () => {
    expect(marked('RMX-02-PTW-0014', 'ptw-0014')).toEqual(['PTW-0014']);
    expect(marked('تصريح ١٤', '14')).toEqual(['١٤']);
  });
  it('keeps the whole text', () => {
    const text = '  Two  spaces 👷 and more ';
    expect(matchParts(text, 'spaces').map((part) => part.text).join('')).toBe(text);
    expect(matchParts(text, '')).toEqual([{ text, match: false }]);
  });
});

describe('US-081: values that no longer exist', () => {
  const options = [{ value: 'a', label: 'A' }];
  it('names a loaded filter with an unknown value, not one that still loads or is partial', () => {
    const def = { kind: 'select' as const, name: 'category', label: 'Category', options };
    expect(missingValues([def], { category: 'b' })).toEqual(['category']);
    expect(missingValues([def], { category: 'a' })).toEqual([]);
    expect(missingValues([{ ...def, options: null }], { category: 'b' })).toEqual([]);
    expect(missingValues([{ ...def, partial: true }], { category: 'b' })).toEqual([]);
  });
});

describe('messages', () => {
  const keys = (value: unknown, path = ''): string[] =>
    typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([name, item]) => keys(item, `${path}.${name}`))
      : [path];
  const read = (locale: string): unknown =>
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${locale}.json`), 'utf8'));
  it('has the same texts in both languages', () => {
    expect(keys(read('ar')).sort()).toEqual(keys(read('en')).sort());
  });
});
