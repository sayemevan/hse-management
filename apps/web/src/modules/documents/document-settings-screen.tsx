'use client';

import { type DocumentCategoryDto, DOCUMENT_LIMITS } from '@hse/shared';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { documentCategoriesService } from './documents.service';

/** US-076 (O-311): the company's document categories. */
export function DocumentSettingsScreen() {
  const t = useTranslations('documents.settings');
  const td = useTranslations('documents');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const [categories, setCategories] = useState<DocumentCategoryDto[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [editing, setEditing] = useState<DocumentCategoryDto | 'new' | null>(null);
  const { error, saving, run } = useSave();
  const load = useCallback(() => {
    documentCategoriesService
      .list()
      .then(setCategories, (failure: unknown) => setFailed(errorMessage(failure)));
  }, [errorMessage]);
  useEffect(load, [load]);

  if (!categories) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner />;
  const move = (category: DocumentCategoryDto, position: number) =>
    run(
      documentCategoriesService.update(category.id, {
        nameEn: category.nameEn,
        nameAr: category.nameAr,
        position,
      }),
      load,
    );
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {!readOnly && categories.length < DOCUMENT_LIMITS.categoriesMax ? (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t('intro')}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
        {categories.map((category, index) => {
          const name = pick({ en: category.nameEn, ar: category.nameAr });
          return (
            <li
              key={category.id}
              className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex flex-col">
                <span className="font-medium">
                  <bdi>{name}</bdi>
                  {category.status === 'retired' ? (
                    <span className="ms-2 text-sm font-normal text-muted-foreground">{t('retired')}</span>
                  ) : null}
                </span>
                <span className="text-sm text-muted-foreground">{td('count', { count: category.documents })}</span>
              </span>
              {!readOnly ? (
                <span className="flex flex-wrap gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={saving || index === 0}
                    aria-label={t('moveUp', { name })}
                    onClick={() => move(category, index)}
                  >
                    <ArrowUp aria-hidden className="size-5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={saving || index === categories.length - 1}
                    aria-label={t('moveDown', { name })}
                    onClick={() => move(category, index + 2)}
                  >
                    <ArrowDown aria-hidden className="size-5" />
                  </Button>
                  <Button variant="secondary" onClick={() => setEditing(category)}>
                    {tc('edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={saving}
                    onClick={() =>
                      run(
                        documentCategoriesService.setStatus(
                          category.id,
                          category.status === 'active' ? 'retired' : 'active',
                        ),
                        load,
                      )
                    }
                  >
                    {category.status === 'active' ? t('retire') : t('reactivate')}
                  </Button>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {editing ? (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function CategoryDialog({
  category,
  onClose,
  onSaved,
}: {
  category: DocumentCategoryDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('documents.settings');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [en, setEn] = useState(category?.nameEn ?? '');
  const [ar, setAr] = useState(category?.nameAr ?? '');
  return (
    <FormDialog
      open
      title={category ? t('edit') : t('new')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const names = [en.trim(), ar.trim()].filter(Boolean);
        if (names.length === 0 || names.some((name) => name.length < DOCUMENT_LIMITS.categoryNameMin)) {
          setError(t('missing'));
          return;
        }
        const body = { nameEn: en, nameAr: ar };
        run(
          category
            ? documentCategoriesService.update(category.id, body)
            : documentCategoriesService.create(body),
          onSaved,
        );
      }}
    >
      <FormField id={`${ids}-en`} label={t('nameEn')}>
        <Input
          id={`${ids}-en`}
          dir="ltr"
          value={en}
          maxLength={DOCUMENT_LIMITS.categoryNameMax}
          onChange={(event) => setEn(event.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-ar`} label={t('nameAr')}>
        <Input
          id={`${ids}-ar`}
          dir="rtl"
          value={ar}
          maxLength={DOCUMENT_LIMITS.categoryNameMax}
          onChange={(event) => setAr(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
