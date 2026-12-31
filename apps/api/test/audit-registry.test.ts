import { AUDIT_GROUPS, auditActionsOf, auditGroupOf, auditValueRule } from '@hse/shared';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { AUDIT_ACTIONS } from '../src/platform/audit-log';

const messages = (language: 'en' | 'ar') =>
  (
    JSON.parse(
      readFileSync(new URL(`../../web/messages/${language}.json`, import.meta.url), 'utf8'),
    ) as { auditLog: { actions: Record<string, unknown>; groups: Record<string, string> } }
  ).auditLog;

describe('audit registry (T-181)', () => {
  it('decides every action exactly once, and knows no other', () => {
    const registered = AUDIT_GROUPS.flatMap(auditActionsOf);
    expect([...registered].sort()).toEqual([...AUDIT_ACTIONS].sort());
  });

  it('hides an action nobody has decided on', () => {
    expect(auditGroupOf('something.new')).toBeNull();
    expect(auditValueRule('something.new')).toBe('hidden');
    // A name every object has is no action either.
    expect(auditValueRule('constructor')).toBe('hidden');
  });

  it.each(['en', 'ar'] as const)('names every group and action in %s', (language) => {
    const { actions, groups } = messages(language);
    const missing = AUDIT_ACTIONS.filter((action) => {
      const name = actions[action.replaceAll('.', '_')];
      return typeof name !== 'string' || name.trim() === '';
    });
    expect(missing).toEqual([]);
    expect(AUDIT_GROUPS.filter((group) => !groups[group])).toEqual([]);
  });
});
