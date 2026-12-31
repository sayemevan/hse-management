'use client';

import { useTranslations } from 'next-intl';

import { Button } from './button';

/** Previous and next page, when there is more than one. */
export function PageNav({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  const t = useTranslations('users');
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={t('pages')} className="flex items-center gap-3">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {t('previous')}
      </Button>
      <span className="text-sm text-muted-foreground">{t('pageOf', { page, total: totalPages })}</span>
      <Button
        variant="secondary"
        size="sm"
        disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        {t('next')}
      </Button>
    </nav>
  );
}
