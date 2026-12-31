'use client';

import type { CalendarDaysDto, CalendarEntriesDto, CalendarScope } from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';

export interface CalendarAsk {
  from: string;
  to: string;
  scope: CalendarScope;
  type?: string;
  project?: string;
}

const text = (ask: CalendarAsk, more: Record<string, number>) =>
  new URLSearchParams(
    Object.entries({ ...ask, ...more }).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, String(value)]],
    ),
  ).toString();

/** US-118. */
export const calendarService = {
  async days(ask: CalendarAsk, lines: number): Promise<CalendarDaysDto> {
    return (await authorizedRequest<CalendarDaysDto>(`/calendar/days?${text(ask, { lines })}`)).data;
  },
  async entries(ask: CalendarAsk, page = 1): Promise<CalendarEntriesDto> {
    return (await authorizedRequest<CalendarEntriesDto>(`/calendar/entries?${text(ask, { page })}`)).data;
  },
};
