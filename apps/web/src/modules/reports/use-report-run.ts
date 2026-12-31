'use client';

import type { CreateReportRunRequest, ReportRunDto } from '@hse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { reportsService } from './reports.service';

export const isFinished = (run: ReportRunDto) => run.state === 'ready' || run.state === 'failed';

/** Every 2 seconds at first, then slower: most reports are ready within seconds. */
export function pollDelay(waitedMs: number): number {
  if (waitedMs < 20_000) return 2_000;
  return waitedMs < 120_000 ? 5_000 : 15_000;
}

export interface ReportRequest {
  run: ReportRunDto | null;
  /** Asked for, and not finished yet. */
  busy: boolean;
  /** Longer than half a minute: the person may leave. */
  slow: boolean;
  /** The request itself failed. */
  error: unknown;
  ask: (body: CreateReportRunRequest) => void;
}

/** Asks for one file and follows it until it is ready, as long as the page is open (US-069). */
export function useReportRun(): ReportRequest {
  const [run, setRun] = useState<ReportRunDto | null>(null);
  const [asking, setAsking] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const last = useRef<{ body: string; key: string } | null>(null);

  const ask = useCallback((body: CreateReportRunRequest) => {
    // Without an answer the same key goes out again; after an answer a new file is meant.
    const text = JSON.stringify(body);
    if (last.current?.body !== text) last.current = { body: text, key: crypto.randomUUID() };
    setAsking(true);
    setError(null);
    setRun(null);
    setSlow(false);
    reportsService
      .create(body, last.current.key)
      .then(
        (created) => {
          last.current = null;
          setRun(created);
        },
        (failure: unknown) => {
          setError(failure);
        },
      )
      .finally(() => {
        setAsking(false);
      });
  }, []);

  const waiting = run && !isFinished(run) ? run.id : null;
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const effect = { cancelled: false };
    let timer = 0;
    const next = () => {
      const waited = Date.now() - started;
      if (waited > 30_000) setSlow(true);
      timer = window.setTimeout(() => {
        reportsService.run(waiting).then(
          (current) => {
            if (effect.cancelled) return;
            if (isFinished(current)) setRun(current);
            else next();
          },
          () => {
            // A short loss of the connection: ask again.
            if (!effect.cancelled) next();
          },
        );
      }, pollDelay(waited));
    };
    next();
    return () => {
      effect.cancelled = true;
      window.clearTimeout(timer);
    };
  }, [waiting]);

  return { run, busy: asking || waiting !== null, slow, error, ask };
}
