'use client';

import { SAVED_FILTER_LIMITS, type SavedFilterDto } from '@hse/shared';
import { Bookmark, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useSave } from '@/modules/app/use-save';
import { useErrorMessage } from '@/modules/i18n/use-error-message';

import { savedFiltersChanged, savedFiltersOf } from './filter-memory';
import { savedFiltersService } from './filters.service';
import { PanelDialog } from './panel-dialog';
import type { ListFilters } from './use-list-filters';

const same = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([name, value]) => b[name] === value);

/** US-081: the Saved filters menu of a list. */
export function SavedFiltersButton({
  filters,
  labelOf,
}: {
  filters: ListFilters;
  labelOf: (name: string) => string;
}) {
  const t = useTranslations('filters.saved');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Bookmark aria-hidden className="size-5" />
        {t('title')}
      </Button>
      {open ? <SavedFiltersDialog filters={filters} labelOf={labelOf} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SavedFiltersDialog({
  filters,
  labelOf,
  onClose,
}: {
  filters: ListFilters;
  labelOf: (name: string) => string;
  onClose: () => void;
}) {
  const t = useTranslations('filters.saved');
  const tf = useTranslations('filters');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { list, projectId, values, appliedId, setAppliedId } = filters;
  const [saved, setSaved] = useState<SavedFilterDto[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [naming, setNaming] = useState<SavedFilterDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<SavedFilterDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { error, saving, run } = useSave();

  useEffect(() => {
    savedFiltersOf(list, projectId).then(
      (next) => {
        setSaved(next);
        setFailed(null);
      },
      (failure: unknown) => setFailed(errorMessage(failure)),
    );
  }, [list, projectId, version, errorMessage]);

  const changed = (text: string) => {
    savedFiltersChanged(list);
    setVersion((current) => current + 1);
    setNotice(text);
  };
  const chosen = saved?.find((filter) => filter.id === appliedId) ?? null;
  const modified = chosen !== null && !same(chosen.params, values);
  const nothing = Object.keys(values).length === 0 || same(values, { filter: 'all' });
  const full = (saved?.length ?? 0) >= SAVED_FILTER_LIMITS.perList;

  if (naming)
    return (
      <NameDialog
        filter={naming === 'new' ? null : naming}
        filters={filters}
        onClose={() => setNaming(null)}
        onSaved={(filter) => {
          if (naming === 'new') setAppliedId(filter.id);
          setNaming(null);
          changed(t('done', { name: filter.name }));
        }}
      />
    );
  return (
    <PanelDialog title={t('title')} onClose={onClose}>
      {error ?? failed ? <Alert tone="danger">{error ?? failed}</Alert> : null}
      <p role="status" className={notice ? 'text-sm' : 'sr-only'}>
        {notice}
      </p>
      {chosen && modified ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
          <p>{t('modified', { name: chosen.name })}</p>
          <Button
            disabled={saving}
            onClick={() =>
              run(savedFiltersService.update(chosen.id, { params: values, projectId }), () =>
                changed(t('done', { name: chosen.name })),
              )
            }
          >
            {t('update')}
          </Button>
        </div>
      ) : null}
      {full ? (
        <p className="text-sm text-muted-foreground">{t('full', { max: SAVED_FILTER_LIMITS.perList })}</p>
      ) : (
        <div className="flex flex-col gap-1">
          <Button variant={modified ? 'secondary' : 'primary'} disabled={nothing} onClick={() => setNaming('new')}>
            {modified ? t('saveAsNew') : t('saveCurrent')}
          </Button>
          {nothing ? <p className="text-sm text-muted-foreground">{t('nothing')}</p> : null}
        </div>
      )}
      {!saved ? (
        failed ? null : (
          <Spinner />
        )
      ) : saved.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {saved.map((filter) => {
            const current = same(filter.params, values);
            return (
              <li key={filter.id} className="flex flex-col gap-1 p-2">
                <button
                  type="button"
                  aria-current={current || undefined}
                  onClick={() => {
                    filters.apply(filter);
                    onClose();
                  }}
                  className="flex min-h-12 items-center gap-2 rounded-lg px-2 text-start font-medium hover:bg-muted"
                >
                  <bdi className="min-w-0 flex-1 break-words">{filter.name}</bdi>
                  {filter.isDefault ? (
                    <span className="rounded-full bg-muted px-2 text-xs">{t('default')}</span>
                  ) : null}
                  {current ? (
                    <>
                      <Check aria-hidden className="size-5 text-primary" />
                      <span className="sr-only">{t('current')}</span>
                    </>
                  ) : null}
                </button>
                {filter.dropped.length > 0 ? (
                  <p className="px-2 text-sm text-muted-foreground">
                    {tf('dropped', { names: filter.dropped.map(labelOf).join(tf('separator')) })}
                  </p>
                ) : null}
                <span className="flex flex-wrap">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('renameNamed', { name: filter.name })}
                    onClick={() => setNaming(filter)}
                  >
                    {t('rename')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    aria-label={t(filter.isDefault ? 'removeDefaultNamed' : 'setDefaultNamed', {
                      name: filter.name,
                    })}
                    onClick={() =>
                      run(savedFiltersService.update(filter.id, { isDefault: !filter.isDefault }), () =>
                        changed(t('done', { name: filter.name })),
                      )
                    }
                  >
                    {t(filter.isDefault ? 'removeDefault' : 'setDefault')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger"
                    aria-label={t('deleteNamed', { name: filter.name })}
                    onClick={() => setDeleting(filter)}
                  >
                    {t('delete')}
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        body={t('deleteBody', { name: deleting?.name ?? '' })}
        confirmLabel={t('delete')}
        cancelLabel={tc('cancel')}
        tone="danger"
        confirmDisabled={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          run(savedFiltersService.remove(deleting.id), () => {
            if (deleting.id === appliedId) setAppliedId(null);
            changed(t('deleted', { name: deleting.name }));
          });
          setDeleting(null);
        }}
      />
    </PanelDialog>
  );
}

function NameDialog({
  filter,
  filters,
  onClose,
  onSaved,
}: {
  filter: SavedFilterDto | null;
  filters: ListFilters;
  onClose: () => void;
  onSaved: (filter: SavedFilterDto) => void;
}) {
  const t = useTranslations('filters.saved');
  const tc = useTranslations('common');
  const id = useId();
  const [name, setName] = useState(filter?.name ?? '');
  const [isDefault, setIsDefault] = useState(false);
  const { error, saving, setError, run } = useSave();
  const submit = () => {
    if (name.trim().length < SAVED_FILTER_LIMITS.nameMin) {
      setError(t('nameMissing'));
      return;
    }
    run(
      filter
        ? savedFiltersService.update(filter.id, { name })
        : savedFiltersService.create({
            list: filters.list,
            projectId: filters.projectId,
            name,
            params: filters.values,
            isDefault,
          }),
      onSaved,
    );
  };
  return (
    <PanelDialog
      title={filter ? t('rename') : t('saveCurrent')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button type="submit" form={`${id}-form`} disabled={saving}>
            {tc('save')}
          </Button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <FormField id={`${id}-name`} label={t('name')} required>
          <Input
            id={`${id}-name`}
            dir="auto"
            data-autofocus
            value={name}
            maxLength={SAVED_FILTER_LIMITS.nameMax}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        {filter ? null : (
          <Checkbox
            id={`${id}-default`}
            label={t('useAsDefault')}
            checked={isDefault}
            onChange={(event) => setIsDefault(event.target.checked)}
          />
        )}
      </form>
    </PanelDialog>
  );
}
