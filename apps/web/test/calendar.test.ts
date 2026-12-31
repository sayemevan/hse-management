import { hijriDate, monthPage, weekOf } from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { dayOfKey, shownDay, stepped, todayFirst } from '../src/modules/calendar/calendar-view';

const TODAY = '2026-12-31';

describe('US-118 calendar', () => {
  it('knows the Umm al-Qura dates of 2026 and 2027 (O-382)', () => {
    const known = [
      ['2026-02-18', '1', 'Ramadan', '1447'],
      ['2026-03-20', '1', 'Shawwal', '1447'],
      ['2026-05-27', '10', 'Dhuʻl-Hijjah', '1447'],
      ['2026-06-16', '1', 'Muharram', '1448'],
      ['2027-02-08', '1', 'Ramadan', '1448'],
    ] as const;
    for (const [day, ...hijri] of known) {
      const { day: d, month, year } = hijriDate(day, 'en');
      expect([d, month, year], day).toEqual(hijri);
    }
    expect(hijriDate('2027-02-08', 'ar')).toEqual({ day: '1', month: 'رمضان', year: '1448' });
  });

  it('starts weeks on Saturday, Sunday and Monday', () => {
    expect(weekOf(TODAY, 6)).toEqual(weekOf('2026-12-26', 6));
    expect([6, 0, 1].map((start) => weekOf(TODAY, start)[0])).toEqual(['2026-12-26', '2026-12-27', '2026-12-28']);
    for (const start of [6, 0, 1])
      for (let month = 1; month <= 12; month += 1) {
        const first = `2027-${String(month).padStart(2, '0')}-01`;
        const page = monthPage(first, start);
        expect(page.length % 7).toBe(0);
        expect(page.length).toBeLessThanOrEqual(42);
        expect(page).toContain(first);
        expect(new Date(`${page[0] ?? ''}T00:00:00Z`).getUTCDay()).toBe(start);
        // No week that has nothing of the month.
        expect(page.slice(0, 7)).toContain(first);
        expect(page.slice(-7).some((day) => day.startsWith(first.slice(0, 7)))).toBe(true);
      }
  });

  it('steps by day, week and month, and stops five years away', () => {
    expect(stepped('2027-01-31', 'month', 1, TODAY)).toBe('2027-02-28');
    expect(stepped(TODAY, 'week', -1, TODAY)).toBe('2026-12-24');
    expect(stepped(TODAY, 'day', 1, TODAY)).toBe('2027-01-01');
    expect(stepped('2031-12-20', 'month', 1, TODAY)).toBeNull();
    expect(stepped('2021-12-31', 'day', -1, TODAY)).toBeNull();
  });

  it('shows today for a day that is none', () => {
    for (const value of [undefined, 'x', '2027-02-30', '2040-01-01', '2027-1-1'])
      expect(shownDay(value, TODAY)).toBe(TODAY);
    expect(shownDay('2027-02-28', TODAY)).toBe('2027-02-28');
  });

  it('follows the arrow keys the way the days run', () => {
    expect(dayOfKey(TODAY, 'ArrowRight', false)).toBe('2027-01-01');
    expect(dayOfKey(TODAY, 'ArrowRight', true)).toBe('2026-12-30');
    expect(dayOfKey(TODAY, 'ArrowLeft', true)).toBe('2027-01-01');
    expect(dayOfKey(TODAY, 'ArrowDown', true)).toBe('2027-01-07');
    expect(dayOfKey(TODAY, 'Tab', false)).toBeNull();
  });

  it('puts today first on the phone', () => {
    const week = weekOf(TODAY, 0);
    expect(todayFirst(week, TODAY)).toEqual([
      '2026-12-31', '2027-01-01', '2027-01-02', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30',
    ]);
    expect(todayFirst(week, '2027-05-01')).toEqual(week);
  });
});
