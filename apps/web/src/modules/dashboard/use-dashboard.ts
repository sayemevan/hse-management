'use client';

import { DASHBOARD_LIMITS } from '@hse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';
import { useSync } from '@/modules/offline/sync-provider';

/**
 * The last answer of each dashboard, while the app is open. Going back shows it at once, so the
 * page keeps its place (US-065), and then loads again. The key holds the user.
 */
const answers = new Map<string, unknown>();

export interface DashboardState<T> {
  /** The numbers to show; they may be from before. */
  value: T | null;
  error: unknown;
  loading: boolean;
  online: boolean;
  refresh: () => void;
}

/** Loads on opening, on Refresh, and when the reader comes back after 5 minutes (O-350). */
export function useDashboard<T>(load: () => Promise<T>, name: string): DashboardState<T> {
  const { user } = useAuth();
  const { online } = useSync();
  const key = `${user?.id ?? ''}:${name}`;
  const [version, setVersion] = useState(0);
  const [done, setDone] = useState<{ key: string; error: unknown } | null>(null);
  const loadedAt = useRef(0);
  const run = `${key}#${String(version)}`;

  useEffect(() => {
    if (!online) return;
    const effect = { cancelled: false };
    loadedAt.current = Date.now();
    load().then(
      (value) => {
        answers.set(key, value);
        if (!effect.cancelled) setDone({ key: run, error: null });
      },
      (error: unknown) => {
        if (!effect.cancelled) setDone({ key: run, error });
      },
    );
    return () => {
      effect.cancelled = true;
    };
  }, [load, key, run, online]);

  const refresh = useCallback(() => {
    setVersion((current) => current + 1);
  }, []);
  useEffect(() => {
    const back = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - loadedAt.current > DASHBOARD_LIMITS.refreshMinutes * 60_000
      )
        refresh();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
    };
  }, [refresh]);

  const finished = done?.key === run;
  return {
    value: (answers.get(key) as T | undefined) ?? null,
    error: finished ? done.error : null,
    loading: online && !finished,
    online,
    refresh,
  };
}
