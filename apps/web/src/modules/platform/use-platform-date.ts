'use client';

import { useFormatter } from 'next-intl';
import { useCallback } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';

/**
 * Formats an epoch-ms timestamp in the reviewer's time zone (or the browser's). A company's
 * deadlines end with a day in its own zone, so its screens pass that zone.
 */
export function usePlatformDate(): (time: number | null, ofCompany?: string) => string {
  const format = useFormatter();
  const { user } = useAuth();
  const own = user?.timeZone ?? undefined;
  return useCallback(
    (time, ofCompany) => {
      if (time === null) return '—';
      const timeZone = ofCompany ?? own;
      return format.dateTime(time, {
        dateStyle: 'medium',
        timeStyle: 'short',
        ...(timeZone ? { timeZone } : {}),
      });
    },
    [format, own],
  );
}
