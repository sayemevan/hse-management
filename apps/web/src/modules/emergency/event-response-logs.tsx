'use client';

import type { ResponseSummaryDto } from '@hse/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { responsesService } from './emergency.service';

/** US-110: on a safety event, for readers of both. Nothing is shown to anyone else. */
export function EventResponseLogs({ projectId, eventId }: { projectId: string; eventId: string }) {
  const t = useTranslations('emergency.responses');
  const [logs, setLogs] = useState<ResponseSummaryDto[]>([]);
  useEffect(() => {
    const state = { gone: false };
    responsesService.list(projectId, { event: eventId }).then(
      (page) => {
        if (!state.gone) setLogs(page.items);
      },
      () => undefined,
    );
    return () => {
      state.gone = true;
    };
  }, [projectId, eventId]);
  if (logs.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {logs.map((log) => (
        <li key={log.id}>
          <Link
            href={`/projects/${projectId}/emergency/responses/${log.id}`}
            className="text-primary underline-offset-4 hover:underline"
          >
            {t('linkedLog')}{' '}
            <bdi dir="ltr" className="font-mono">
              {log.reference}
            </bdi>
          </Link>
        </li>
      ))}
    </ul>
  );
}
