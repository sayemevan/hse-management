import {
  drillReadiness,
  drillTimesIssue,
  EMPTY_PLAN_CONTENT,
  evacuationMinutes,
  isSignificantSpill,
  nextDrillDue,
  planReadiness,
  type ResponseEntryDto,
  responseReadiness,
  SCENARIO_OUTLINES,
  wasteDateIssue,
} from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { mergeEntries } from '../src/modules/emergency/response-entries';

const parts = (issues: { part: string }[]) => issues.map((i) => i.part);

describe('T-142 isSignificantSpill', () => {
  it('is decided by where the spill reached', () => {
    expect(isSignificantSpill({ reached: ['hard_surface', 'soil'] })).toBe(false);
    expect(isSignificantSpill({ reached: ['soil', 'drain'] })).toBe(true);
    expect(isSignificantSpill({ reached: ['outside_site'] })).toBe(true);
    expect(isSignificantSpill(null)).toBe(false);
  });
});

describe('O-291 wasteDateIssue', () => {
  it('accepts today and 90 days back', () => {
    expect(wasteDateIssue('2026-12-30', '2026-12-30')).toBeNull();
    expect(wasteDateIssue('2026-12-31', '2026-12-30')).toBe('future');
    expect(wasteDateIssue('2026-10-01', '2026-12-30')).toBeNull();
    expect(wasteDateIssue('2026-09-30', '2026-12-30')).toBe('tooOld');
  });
});

describe('US-107 planReadiness', () => {
  it('names every part of an empty plan', () => {
    expect(parts(planReadiness({ revision: 0, content: EMPTY_PLAN_CONTENT, changeNote: null }))).toEqual([
      'alarm',
      'assembly_points',
      'hospital',
      'scenarios',
    ]);
  });
  it('asks to confirm an outline that was not changed', () => {
    const outline = SCENARIO_OUTLINES.fire.en;
    const scenario = {
      key: 'a',
      kind: 'fire' as const,
      title: outline.title,
      steps: outline.steps.map((s) => ({ ...s })),
      confirmed: false,
    };
    const check = (changes: Partial<typeof scenario>) =>
      parts(
        planReadiness({
          revision: 0,
          changeNote: null,
          content: { ...EMPTY_PLAN_CONTENT, scenarios: [{ ...scenario, ...changes }] },
        }),
      );
    expect(check({})).toContain('outline_unconfirmed');
    expect(check({ confirmed: true })).not.toContain('outline_unconfirmed');
    expect(check({ steps: scenario.steps.slice(1) })).not.toContain('outline_unconfirmed');
  });
});

describe('US-109 drills', () => {
  const minute = 60_000;
  it('counts the evacuation time in minutes', () => {
    expect(evacuationMinutes(0, 6 * minute)).toBe(6);
    expect(evacuationMinutes(minute, 0)).toBeNull();
    expect(evacuationMinutes(null, 0)).toBeNull();
  });
  it('wants the times in order and within a day', () => {
    const times = { heldAt: 0, alarmAt: minute, accountedAt: 5 * minute, endedAt: 9 * minute };
    expect(drillTimesIssue(times)).toBeNull();
    expect(drillTimesIssue({ ...times, accountedAt: 0 })).toEqual({ path: 'accountedAt', message: 'outOfOrder' });
    expect(drillTimesIssue({ ...times, endedAt: 25 * 60 * minute })?.message).toBe('tooLong');
  });
  it('wants a marked roll call, a note for each missing person and an answer to each improvement', () => {
    const drill = {
      type: 'medical' as const,
      countsAsEvacuation: false,
      alarmAt: null,
      accountedAt: null,
      endedAt: 1,
      result: 'needs_improvement' as const,
      wentWell: 'Quick',
      wentBadly: null,
      participants: [
        { id: 'a', kind: 'workforce' as const, result: 'missing' as const, note: null },
        { id: 'b', kind: 'workforce' as const, result: 'not_marked' as const, note: null },
      ],
      improvements: [],
    };
    expect(parts(drillReadiness(drill))).toEqual(['not_marked', 'missing_note', 'improvements']);
    expect(parts(drillReadiness({ ...drill, countsAsEvacuation: true }))).toContain('alarm_at');
    expect(
      drillReadiness({
        ...drill,
        participants: [{ id: 'a', kind: 'workforce', result: 'missing', note: 'At the gate' }],
        improvements: [{ id: 'i', noActionReason: 'Fixed at once', liveActions: 0 }],
      }),
    ).toEqual([]);
  });
  it('is due after the last drill, else after the first approval', () => {
    const due = { intervalMonths: 6, firstApprovedOn: '2026-01-31' };
    expect(nextDrillDue({ ...due, lastHeldOn: null })).toBe('2026-07-31');
    expect(nextDrillDue({ ...due, lastHeldOn: '2026-08-31' })).toBe('2027-02-28');
  });
});

describe('US-110 response log', () => {
  it('takes "no services came" as an answer', () => {
    const log = {
      endedAt: 1,
      services: [],
      accountedFor: 'yes' as const,
      planFollowed: 'yes' as const,
      planNote: null,
      outcome: 'Fire put out with one extinguisher',
      safetyEventId: null,
      noEventReason: 'False alarm',
      improvements: [],
    };
    expect(responseReadiness(log)).toEqual([]);
    expect(parts(responseReadiness({ ...log, services: null, planFollowed: 'partly' }))).toEqual([
      'services',
      'plan_note',
    ]);
  });
  it('merges entries by id, in order, and marks a corrected one', () => {
    const entry = (id: string, at: number, correctsId: string | null = null): ResponseEntryDto =>
      ({ id, kind: 'note', text: id, happenedAt: at, writtenAt: at, by: null, correctsId, corrected: false }) as ResponseEntryDto;
    const merged = mergeEntries([entry('a', 1), entry('c', 3)], [entry('b', 2, 'a'), entry('c', 3)]);
    expect(merged.map((e) => [e.id, e.corrected])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
    ]);
  });
});
