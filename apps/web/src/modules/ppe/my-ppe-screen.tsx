'use client';

import type { MyPpeDto } from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useErrorMessage } from '@/modules/i18n/use-error-message';

import { IssueLine } from './ppe-ui';
import { ppeService } from './ppe.service';

/** US-094: the items issued to me, across projects, read-only. */
export function MyPpeScreen() {
  const t = useTranslations('ppe.mine');
  const errorMessage = useErrorMessage();
  const [page, setPage] = useState<MyPpeDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ppeService.mine().then(setPage, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [errorMessage]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        error ? null : <Spinner />
      ) : !page.linked ? (
        <p className="text-muted-foreground">{t('notLinked')}</p>
      ) : (
        <>
          <Card className="flex flex-col gap-3 p-4">
            <h2 className="font-semibold">{t('current')}</h2>
            {page.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('none')}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {page.items.map((issue) => (
                  <li key={issue.id} className="flex flex-col gap-1 py-3">
                    <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                      {issue.projectCode}
                    </bdi>
                    <IssueLine issue={issue} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {page.history.length > 0 ? (
            <Card className="flex flex-col gap-3 p-4">
              <h2 className="font-semibold">{t('history')}</h2>
              <ul className="flex flex-col divide-y divide-border">
                {page.history.map((issue) => (
                  <li key={issue.id} className="flex flex-col gap-1 py-3">
                    <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                      {issue.projectCode}
                    </bdi>
                    <IssueLine issue={issue} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
