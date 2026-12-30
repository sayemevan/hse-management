'use client';

import { PPE_LIMITS, type PpeCategoryDto, type PpeItemDto } from '@hse/shared';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { usePpeName } from './ppe-ui';
import { ppeSettingsService } from './ppe.service';

/** US-091: PPE categories and the item catalogue (seeded, editable, retire). */
export function PpeSettingsScreen() {
  const t = useTranslations('ppe.settings');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const name = usePpeName();
  const [categories, setCategories] = useState<PpeCategoryDto[] | null>(null);
  const [items, setItems] = useState<PpeItemDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<PpeCategoryDto | 'new' | null>(null);
  const [editingItem, setEditingItem] = useState<{ item: PpeItemDto | null; categoryId: string } | null>(null);

  const load = useCallback(() => {
    Promise.all([ppeSettingsService.categories(), ppeSettingsService.items()]).then(
      ([c, i]) => {
        setCategories(c);
        setItems(i);
      },
      (failure: unknown) => {
        setError(errorMessage(failure));
      },
    );
  }, [errorMessage]);
  useEffect(load, [load]);

  const act = (call: () => Promise<unknown>) => {
    call().then(load, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {!readOnly ? (
          <Button onClick={() => setEditingCategory('new')}>
            <Plus aria-hidden className="size-5" />
            {t('newCategory')}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t('intro')}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!categories ? (
        <Spinner />
      ) : (
        categories.map((category) => (
          <Card key={category.id} className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {name(category)}
                {category.status === 'retired' ? <span className="ms-2 text-sm font-normal text-muted-foreground">{t('retired')}</span> : null}
              </h2>
              {!readOnly ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditingItem({ item: null, categoryId: category.id })}>
                    {t('newItem')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditingCategory(category)}>
                    {t('rename')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => act(() => ppeSettingsService.setCategoryStatus(category.id, category.status === 'active' ? 'retired' : 'active'))}
                  >
                    {category.status === 'active' ? t('retire') : t('reactivate')}
                  </Button>
                </div>
              ) : null}
            </div>
            <ul className="flex flex-col divide-y divide-border">
              {items
                .filter((i) => i.categoryId === category.id)
                .map((item) => (
                  <li key={item.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium">
                        {name(item)}
                        {item.status === 'retired' ? <span className="ms-2 text-sm font-normal text-muted-foreground">{t('retired')}</span> : null}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        {item.sizes.length > 0 ? <bdi dir="ltr">{item.sizes.join(', ')}</bdi> : t('oneSize')}
                        {' · '}
                        {item.serviceLifeDays ? t('life', { count: item.serviceLifeDays }) : t('noLife')}
                        {item.reusable ? ` · ${t('reusable')}` : ''}
                        {item.standard ? (
                          <>
                            {' · '}
                            <bdi dir="ltr">{item.standard}</bdi>
                          </>
                        ) : null}
                      </span>
                    </div>
                    {!readOnly ? (
                      <div className="flex gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setEditingItem({ item, categoryId: category.id })}>
                          {t('edit')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => act(() => ppeSettingsService.setItemStatus(item.id, item.status === 'active' ? 'retired' : 'active'))}
                        >
                          {item.status === 'active' ? t('retire') : t('reactivate')}
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
            </ul>
          </Card>
        ))
      )}
      {editingCategory ? (
        <CategoryDialog
          category={editingCategory === 'new' ? null : editingCategory}
          onClose={() => setEditingCategory(null)}
          onSaved={() => {
            setEditingCategory(null);
            load();
          }}
        />
      ) : null}
      {editingItem && categories ? (
        <ItemDialog
          item={editingItem.item}
          categoryId={editingItem.categoryId}
          categories={categories}
          onClose={() => setEditingItem(null)}
          onSaved={() => {
            setEditingItem(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function CategoryDialog({ category, onClose, onSaved }: { category: PpeCategoryDto | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('ppe.settings');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const ids = useId();
  const [en, setEn] = useState(category?.nameEn ?? '');
  const [ar, setAr] = useState(category?.nameAr ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <FormDialog
      open
      title={category ? t('rename') : t('newCategory')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        const body = { nameEn: en.trim(), nameAr: ar.trim() };
        (category ? ppeSettingsService.updateCategory(category.id, body) : ppeSettingsService.createCategory(body))
          .then(onSaved, (failure: unknown) => {
            setError(errorMessage(failure));
          })
          .finally(() => {
            setSaving(false);
          });
      }}
    >
      <FormField id={`${ids}-en`} label={t('nameEn')} required>
        <Input id={`${ids}-en`} dir="ltr" value={en} maxLength={PPE_LIMITS.categoryNameMax} onChange={(e) => setEn(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-ar`} label={t('nameAr')} required>
        <Input id={`${ids}-ar`} dir="rtl" value={ar} maxLength={PPE_LIMITS.categoryNameMax} onChange={(e) => setAr(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

function ItemDialog({
  item,
  categoryId,
  categories,
  onClose,
  onSaved,
}: {
  item: PpeItemDto | null;
  categoryId: string;
  categories: PpeCategoryDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('ppe.settings');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const name = usePpeName();
  const ids = useId();
  const [category, setCategory] = useState(item?.categoryId ?? categoryId);
  const [en, setEn] = useState(item?.nameEn ?? '');
  const [ar, setAr] = useState(item?.nameAr ?? '');
  const [standard, setStandard] = useState(item?.standard ?? '');
  const [sizes, setSizes] = useState((item?.sizes ?? []).join(', '));
  const [life, setLife] = useState(item?.serviceLifeDays ? String(item.serviceLifeDays) : '');
  const [notice, setNotice] = useState(String(item?.noticeDays ?? PPE_LIMITS.noticeDaysDefault));
  const [reusable, setReusable] = useState(item?.reusable ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <FormDialog
      open
      title={item ? t('edit') : t('newItem')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        const body = {
          categoryId: category,
          nameEn: en.trim(),
          nameAr: ar.trim(),
          standard: standard.trim() || null,
          sizes: sizes
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          serviceLifeDays: Number(life) || null,
          noticeDays: Number(notice) || 0,
          reusable,
        };
        (item ? ppeSettingsService.updateItem(item.id, body) : ppeSettingsService.createItem(body))
          .then(onSaved, (failure: unknown) => {
            setError(errorMessage(failure));
          })
          .finally(() => {
            setSaving(false);
          });
      }}
    >
      <FormField id={`${ids}-cat`} label={t('category')}>
        <Select id={`${ids}-cat`} value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories
            .filter((c) => c.status === 'active' || c.id === category)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {name(c)}
              </option>
            ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-en`} label={t('nameEn')} required>
        <Input id={`${ids}-en`} dir="ltr" value={en} maxLength={PPE_LIMITS.itemNameMax} onChange={(e) => setEn(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-ar`} label={t('nameAr')} required>
        <Input id={`${ids}-ar`} dir="rtl" value={ar} maxLength={PPE_LIMITS.itemNameMax} onChange={(e) => setAr(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-sizes`} label={t('sizes')} hint={item && item.sizesInUse.length > 0 ? t('sizesInUse', { sizes: item.sizesInUse.join(', ') }) : t('sizesHint')}>
        <Input id={`${ids}-sizes`} dir="ltr" value={sizes} onChange={(e) => setSizes(e.target.value)} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-life`} label={t('serviceLife')} hint={t('serviceLifeHint')}>
          <Input id={`${ids}-life`} type="number" dir="ltr" value={life} onChange={(e) => setLife(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-notice`} label={t('notice')}>
          <Input id={`${ids}-notice`} type="number" dir="ltr" value={notice} onChange={(e) => setNotice(e.target.value)} />
        </FormField>
      </div>
      <FormField id={`${ids}-std`} label={t('standard')}>
        <Input id={`${ids}-std`} dir="ltr" value={standard} maxLength={PPE_LIMITS.standardMax} onChange={(e) => setStandard(e.target.value)} />
      </FormField>
      <Checkbox id={`${ids}-reusable`} label={t('reusableLabel')} checked={reusable} onChange={(e) => setReusable(e.target.checked)} />
    </FormDialog>
  );
}
