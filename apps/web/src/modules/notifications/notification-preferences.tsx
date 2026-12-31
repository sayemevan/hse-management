'use client';

import {
  EMAIL_CHOICES,
  type EmailChoice,
  NOTIFICATION_CATEGORIES,
  notificationCategoryName,
  type NotificationPreferenceDto,
  type NotificationPreferencesRequest,
} from '@hse/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useId, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/select';
import { useLoad } from '@/modules/app/use-load';
import { useSave } from '@/modules/app/use-save';
import { ReadOnlyHint } from '@/modules/billing/read-only-hint';
import { useReadOnly } from '@/modules/billing/use-subscription-state';

import { CategoryIcon } from './notification-category';
import { notificationPreferencesService, type PreferenceScope } from './notifications.service';

/** PLT-48: one card per category; each choice is saved at once. For a person and a company. */
export function NotificationPreferences({ scope }: { scope: PreferenceScope }) {
  const t = useTranslations('notificationSettings');
  const readOnly = useReadOnly();
  // One's own choices work in a read-only company too.
  const locked = scope === 'company' && readOnly;
  const loaded = useLoad(
    useCallback(() => notificationPreferencesService.get(scope), [scope]),
    scope,
  );
  const [changed, setChanged] = useState<NotificationPreferenceDto[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { error, saving, run } = useSave();
  const rows = changed ?? (loaded.status === 'ready' ? loaded.value : null);
  if (!rows)
    return (
      <LoadStatus
        error={loaded.status === 'error' ? loaded.error : undefined}
        onRetry={loaded.reload}
      />
    );
  const save = (items: NotificationPreferencesRequest['items'], text: string) => {
    setNotice(null);
    run(notificationPreferencesService.save(scope, items), (next) => {
      setChanged(next);
      setNotice(text);
    });
  };
  const own = rows.some((row) => row.source === scope);
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <p role="status" className={notice ? 'text-sm' : 'sr-only'}>
        {notice}
      </p>
      {scope === 'company' ? <ReadOnlyHint /> : null}
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.category}>
            <CategoryCard
              row={row}
              scope={scope}
              disabled={locked || saving}
              onChange={(change) => save([{ category: row.category, ...change }], t('saved'))}
            />
          </li>
        ))}
      </ul>
      {own ? (
        <Button
          variant="secondary"
          className="self-start"
          disabled={locked || saving}
          onClick={() =>
            save(
              NOTIFICATION_CATEGORIES.map((category) => ({ category, inApp: null, email: null })),
              t('restored'),
            )
          }
        >
          {t(scope === 'own' ? 'backToCompany' : 'backToPlatform')}
        </Button>
      ) : null}
    </div>
  );
}

function CategoryCard({
  row,
  scope,
  disabled,
  onChange,
}: {
  row: NotificationPreferenceDto;
  scope: PreferenceScope;
  disabled: boolean;
  onChange: (change: { inApp: boolean } | { email: EmailChoice }) => void;
}) {
  const t = useTranslations('notificationSettings');
  const locale = useLocale();
  const id = useId();
  const name = notificationCategoryName(row.category, locale);
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-1">
        <h3 id={`${id}-name`} className="flex flex-wrap items-center gap-2 font-semibold">
          <CategoryIcon category={row.category} className="size-5 shrink-0 text-muted-foreground" />
          {name}
          {row.source === scope ? null : (
            <span className="rounded-full bg-muted px-2 text-xs font-medium">
              {t(scope === 'own' ? 'companyDefault' : 'platformDefault')}
            </span>
          )}
        </h3>
        <p className="text-sm text-muted-foreground">{t(`about.${row.category}`)}</p>
      </div>
      <div role="group" aria-labelledby={`${id}-name`} className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {row.canTurnOff ? (
          <Checkbox
            id={`${id}-app`}
            label={t('inApp')}
            checked={row.inApp}
            disabled={disabled}
            onChange={(event) => onChange({ inApp: event.target.checked })}
          />
        ) : (
          <p className="flex min-h-12 items-center text-sm text-muted-foreground">
            {t('alwaysInApp')}
          </p>
        )}
        {row.email ? (
          <label className="flex flex-col gap-1 text-sm">
            {t('email')}
            <Select
              value={row.email}
              disabled={disabled}
              onChange={(event) => onChange({ email: event.target.value as EmailChoice })}
            >
              {EMAIL_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {t(`choices.${choice}`)}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <p className="flex min-h-12 items-center text-sm text-muted-foreground">
            {t('ownEmails')}
          </p>
        )}
      </div>
    </Card>
  );
}
