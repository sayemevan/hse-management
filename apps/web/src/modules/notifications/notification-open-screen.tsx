'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { useLoad } from '@/modules/app/use-load';
import { ApiClientError } from '@/services/api-client';

import { notificationsService } from './notifications.service';

/** US-072: the links in emails. Access is checked now, not when the email was written (T-41). */
export function NotificationOpenScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const opened = useLoad(
    useCallback(() => notificationsService.open(id), [id]),
    id,
  );
  const gone =
    opened.status === 'error' &&
    opened.error instanceof ApiClientError &&
    [404, 422].includes(opened.error.status);
  const target =
    opened.status === 'ready'
      ? opened.value.access
        ? (opened.value.route ?? '/notifications')
        : '/notifications/no-access'
      : gone
        ? '/notifications/no-access'
        : null;
  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);
  return (
    <LoadStatus
      error={opened.status === 'error' && !gone ? opened.error : undefined}
      onRetry={opened.reload}
    />
  );
}
