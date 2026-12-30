'use client';

import type { DeletedDocumentDto, DeletedDocumentPageDto, RestoredDocumentDto } from '@hse/shared';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Spinner } from '@/components/ui/spinner';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { SmallChip } from '@/modules/inspections/inspection-ui';

import { usePerson } from './document-ui';
import { deletedDocumentsService } from './documents.service';

/** The days left get a warning below this many (US-112). */
const SOON_DAYS = 7;

/** US-112: deleted documents of both libraries, for `documents.restore`. */
export function DeletedDocumentsScreen() {
  const t = useTranslations('documents.deleted');
  const td = useTranslations('documents');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const person = usePerson();
  const readOnly = useReadOnly();
  const { date } = useDateFormat();
  const [page, setPage] = useState<DeletedDocumentPageDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [asking, setAsking] = useState<DeletedDocumentDto | null>(null);
  const [restored, setRestored] = useState<(RestoredDocumentDto & { title: string }) | null>(null);
  const { error, saving, run } = useSave();
  useEffect(() => {
    deletedDocumentsService
      .list(0)
      .then(setPage, (failure: unknown) => setFailed(errorMessage(failure)));
  }, [version, errorMessage]);
  const shownError = error ?? failed;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <Link href="/documents" className="text-sm text-primary hover:underline">
        {td('back')}
      </Link>
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-muted-foreground">{t('intro')}</p>
      {shownError ? <Alert tone="danger">{shownError}</Alert> : null}
      {restored ? (
        <Alert tone="success">
          <Link href={restored.href} className="font-medium underline">
            {t('restored', { title: restored.title })}
          </Link>
          {restored.droppedOwnNumber ? <p>{t('droppedNumber', { number: restored.droppedOwnNumber })}</p> : null}
          {restored.movedToTop ? <p>{t('movedToTop')}</p> : null}
        </Alert>
      ) : null}
      {!page ? (
        failed ? null : (
          <Spinner />
        )
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {page.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm text-muted-foreground">
                    <bdi dir="ltr" className="font-mono">
                      {item.reference}
                    </bdi>{' '}
                    · <bdi>{item.projectName ?? td('companyTitle')}</bdi>
                  </span>
                  <bdi className="break-words font-medium">{item.title}</bdi>
                  <span className="text-sm">
                    {t.rich('by', {
                      name: () => <bdi>{person(item.deletedBy)}</bdi>,
                      date: () => <bdi dir="ltr">{date(item.deletedAt)}</bdi>,
                      reason: () => <bdi className="break-words">{item.reason}</bdi>,
                    })}
                  </span>
                  <span>
                    {item.filesRemoved || item.daysLeft === 0 ? (
                      <SmallChip icon={TriangleAlert}>{t('filesRemoved')}</SmallChip>
                    ) : item.daysLeft < SOON_DAYS ? (
                      <SmallChip icon={TriangleAlert} tone="warning">
                        {t('daysLeft', { count: item.daysLeft })}
                      </SmallChip>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {t('daysLeft', { count: item.daysLeft })}
                      </span>
                    )}
                  </span>
                </span>
                {item.canRestore && !readOnly ? (
                  <Button
                    variant="secondary"
                    disabled={saving}
                    aria-label={t('restoreNamed', { title: item.title })}
                    onClick={() => setAsking(item)}
                  >
                    {t('restore')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {page.items.length < page.total ? (
            <Button
              variant="secondary"
              onClick={() => {
                deletedDocumentsService.list(page.items.length).then(
                  (next) => setPage({ ...next, items: [...page.items, ...next.items] }),
                  (failure: unknown) => setFailed(errorMessage(failure)),
                );
              }}
            >
              {td('more')}
            </Button>
          ) : null}
        </>
      )}
      <ConfirmDialog
        open={asking !== null}
        title={t('restoreTitle')}
        body={t('restoreBody', { title: asking?.title ?? '' })}
        confirmLabel={t('restore')}
        cancelLabel={tc('cancel')}
        confirmDisabled={saving}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          if (!asking) return;
          run(deletedDocumentsService.restore(asking.id), (result) => {
            setRestored({ ...result, title: asking.title });
            setVersion((current) => current + 1);
          });
          setAsking(null);
        }}
      />
    </div>
  );
}
