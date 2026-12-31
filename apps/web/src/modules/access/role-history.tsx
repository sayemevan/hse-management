'use client';

import type { RoleHistoryItemDto } from '@hse/shared';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useLoad } from '@/modules/app/use-load';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';

import { accessService } from './access.service';
import { usePermissionName } from './use-permission-name';

/** US-084: who changed the role's permissions, from the audit log. */
export function RoleHistory({ code }: { code: string }) {
  const t = useTranslations('rolesAdmin.history');
  const errorMessage = useErrorMessage();
  const { dateTime } = useDateFormat();
  const permission = usePermissionName();
  const first = useLoad(
    useCallback(() => accessService.roleHistory(code, null), [code]),
    code,
  );
  const [more, setMore] = useState<{ items: RoleHistoryItemDto[]; next: string | null } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (first.status !== 'ready')
    return (
      <LoadStatus
        error={first.status === 'error' ? first.error : undefined}
        onRetry={first.reload}
      />
    );
  const items = [...first.value.items, ...(more?.items ?? [])];
  const next = more ? more.next : first.value.nextBefore;
  if (items.length === 0)
    return (
      <Card>
        <p className="text-muted-foreground">{t('empty')}</p>
      </Card>
    );

  const loadMore = async () => {
    setBusy(true);
    setError(null);
    try {
      const page = await accessService.roleHistory(code, next);
      setMore((current) => ({
        items: [...(current?.items ?? []), ...page.items],
        next: page.nextBefore,
      }));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const changes = (codes: readonly string[], kind: 'added' | 'removed') => {
    const Icon = kind === 'added' ? Plus : Minus;
    return codes.length > 0 ? (
      <div>
        <p className="flex items-center gap-1 text-sm font-medium">
          <Icon aria-hidden className="size-4" />
          {t(kind)}
        </p>
        <ul className="list-disc ps-6 text-sm">
          {codes.map((item) => (
            <li key={item}>{permission(item)}</li>
          ))}
        </ul>
      </div>
    ) : null;
  };

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id}>
            <Card className="flex flex-col gap-2 p-4">
              <p>
                <span className="font-semibold">
                  <bdi>{item.actorName ?? t('system')}</bdi>
                </span>{' '}
                <span className="text-sm text-muted-foreground">{dateTime(item.at)}</span>
              </p>
              {item.reset ? <p className="text-sm">{t('reset')}</p> : null}
              {changes(item.added, 'added')}
              {changes(item.removed, 'removed')}
            </Card>
          </li>
        ))}
      </ul>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {next ? (
        <Button variant="secondary" className="self-start" disabled={busy} onClick={() => void loadMore()}>
          {t('more')}
        </Button>
      ) : null}
    </div>
  );
}
