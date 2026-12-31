import { type AuditValue, type AuditValueRowDto, type AuditValueRule } from '@hse/shared';

/** Fields that hold a user's id: shown as that person's name. */
const PERSON_KEYS = new Set(['userId', 'ownerId', 'inspectorId', 'leadId']);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LONGEST_TEXT = 1_000;

type Stored = Record<string, unknown> & { _truncated?: boolean; preview?: string };

export interface ShownValues {
  hidden: boolean;
  truncated: boolean;
  values: AuditValueRowDto[];
  cut: string | null;
}

const NOTHING: ShownValues = { hidden: true, truncated: false, values: [], cut: null };

/**
 * T-181: what may be shown of an entry. The stored entry never changes; a value that isn't
 * allowed is left out here, on the server, and only the fact that it was written remains.
 */
export function shownValues(
  rule: AuditValueRule,
  oldValue: string | null,
  newValue: string | null,
  nameOf: (userId: string) => string | null,
): ShownValues {
  if (rule === 'hidden') return NOTHING;
  const before = parse(oldValue);
  const after = parse(newValue);
  // Unreadable JSON: nobody can say what is in it.
  if (!before || !after) return NOTHING;
  if (before._truncated || after._truncated) {
    return {
      hidden: false,
      truncated: true,
      values: [],
      cut: rule === 'open' ? [before.preview, after.preview].filter(Boolean).join('\n') : null,
    };
  }
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  // A key made from a record's id says nothing to a reader.
  const named = keys.filter((key) => !UUID.test(key));
  return {
    hidden: false,
    truncated: false,
    cut: null,
    values: named.map((key): AuditValueRowDto => {
      const allowed = rule === 'open' || rule.includes(key);
      const pair = allowed
        ? { before: toValue(key, before[key], nameOf), after: toValue(key, after[key], nameOf) }
        : null;
      return pair && pair.before !== undefined && pair.after !== undefined
        ? { key, before: pair.before, after: pair.after, masked: false }
        : { key, before: null, after: null, masked: true };
    }),
  };
}

export function personIdsIn(...stored: (string | null)[]): string[] {
  return stored.flatMap((text) =>
    Object.entries(parse(text) ?? {}).flatMap(([key, value]) =>
      PERSON_KEYS.has(key) && typeof value === 'string' ? [value] : [],
    ),
  );
}

function parse(text: string | null): Stored | null {
  if (text === null) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Stored)
      : {};
  } catch {
    return null;
  }
}

/** `undefined` = an internal id, which is shown as "changed". */
function toValue(
  key: string,
  value: unknown,
  nameOf: (userId: string) => string | null,
): AuditValue | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (PERSON_KEYS.has(key)) return nameOf(value) ?? undefined;
    return UUID.test(value) ? undefined : value.slice(0, LONGEST_TEXT);
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.some((item) => UUID.test(item)) ? undefined : value.slice(0, 100);
  }
  return JSON.stringify(value).slice(0, LONGEST_TEXT);
}
