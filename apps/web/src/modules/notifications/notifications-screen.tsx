'use client';

import {
  daysBetween,
  NOTIFICATION_CATEGORIES,
  notificationCategoryName,
  type NotificationDto,
} from '@hse/shared';
import { Settings } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { TabList } from '@/components/ui/tab-list';
import { useSave } from '@/modules/app/use-save';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions } from '@/modules/filters/filter-defs';
import { useUrlFilters } from '@/modules/filters/use-url-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';

import { NotificationList } from './notification-list';
import { type NotificationFilters, notificationsService } from './notifications.service';

const FILTERS = ['category', 'project', 'from', 'to', 'hidden'] as const;
const VIEW = ['unread'] as const;
const YEAR_DAYS = 366;

/** The projects this person may view (also the calendar). */
export const projectOptions = async () =>
  (await notificationsService.projects()).map(({ id, code, name }) => ({
    value: id,
    label: `${code} · ${name}`,
  }));

/** PLT-17, US-071: the full history, All / Unread, with filters in the address, 25 at a time. */
export function NotificationsScreen() {
  const t = useTranslations('notifications');
  const ts = useTranslations('notificationSettings');
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const filters = useUrlFilters(FILTERS);
  const view = useUrlFilters(VIEW);
  const unreadOnly = view.values.unread === 'true';
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    items: NotificationDto[];
    next: string | null;
  } | null>(null);
  const [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const marking = useSave();
  const more = useSave();
  const projects = useOptions(projectOptions);

  const { from, to } = filters.values;
  const tooLong = Boolean(from && to && daysBetween(from, to) > YEAR_DAYS);
  const key = `${filters.key}#${String(unreadOnly)}#${String(version)}`;
  const current = loaded?.key === key ? loaded : null;
  const error = failed?.key === key ? failed.text : null;
  const fetchPage = useCallback(
    (before: string | null) =>
      notificationsService.list({
        unread: unreadOnly,
        before,
        filters: filters.values as NotificationFilters,
      }),
    [unreadOnly, filters.values],
  );
  useEffect(() => {
    if (tooLong) return;
    const state = { gone: false };
    fetchPage(null).then(
      (page) => {
        if (!state.gone) setLoaded({ key, items: page.items, next: page.nextBefore });
      },
      (failure: unknown) => {
        if (!state.gone) setFailed({ key, text: errorMessage(failure) });
      },
    );
    return () => {
      state.gone = true;
    };
  }, [fetchPage, key, tooLong, errorMessage]);

  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'multi',
        name: 'category',
        label: t('category'),
        options: NOTIFICATION_CATEGORIES.map((category) => ({
          value: category,
          label: notificationCategoryName(category, locale),
        })),
      },
      { kind: 'select', name: 'project', label: t('project'), options: projects },
      { kind: 'dates', label: t('period'), from: 'from', to: 'to' },
      { kind: 'check', name: 'hidden', label: t('alsoHidden') },
    ],
    [t, locale, projects],
  );
  const filtered = Object.keys(filters.values).length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/profile/notifications" className={buttonVariants({ variant: 'secondary' })}>
            <Settings aria-hidden className="size-5" />
            {ts('link')}
          </Link>
          <Button
            variant="secondary"
            disabled={marking.saving || tooLong}
            onClick={() => {
              marking.run(
                notificationsService.markAllRead(filters.values as NotificationFilters),
                (marked) => {
                  setNotice(t('marked', { count: marked }));
                  setVersion((value) => value + 1);
                },
              );
            }}
          >
            {t(filtered ? 'markFilteredRead' : 'markAllRead')}
          </Button>
        </div>
      </div>
      <TabList
        label={t('title')}
        tabs={[
          { value: 'all', label: t('all') },
          { value: 'unread', label: t('unread') },
        ]}
        value={unreadOnly ? 'unread' : 'all'}
        onChange={(value) => {
          view.set({ unread: value === 'unread' ? 'true' : null });
        }}
      />
      <FilterBar filters={filters} defs={defs} />
      <p role="status" className={notice ? 'text-sm' : 'sr-only'}>
        {notice}
      </p>
      {marking.error ? <Alert tone="danger">{marking.error}</Alert> : null}
      {tooLong ? <Alert tone="warning">{t('periodTooLong')}</Alert> : null}
      {error ? (
        <Alert tone="danger">
          <div className="flex flex-col items-start gap-2">
            {error}
            <Button variant="secondary" size="sm" onClick={() => setVersion((value) => value + 1)}>
              {t('retry')}
            </Button>
          </div>
        </Alert>
      ) : null}
      {tooLong || error ? null : (
        <Card className="p-0">
          {!current ? (
            <div className="flex justify-center p-6" role="status">
              <Spinner />
            </div>
          ) : filtered && current.items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <p className="text-muted-foreground">{t('noMatch')}</p>
              <Button variant="secondary" onClick={filters.clear}>
                {t('clearFilters')}
              </Button>
            </div>
          ) : (
            <NotificationList
              items={current.items}
              onUnread={(id) => {
                setLoaded({
                  ...current,
                  items: current.items.map((item) =>
                    item.id === id ? { ...item, readAt: null } : item,
                  ),
                });
              }}
            />
          )}
        </Card>
      )}
      {more.error ? <Alert tone="danger">{more.error}</Alert> : null}
      {current?.next ? (
        <Button
          variant="secondary"
          disabled={more.saving}
          onClick={() => {
            more.run(fetchPage(current.next), (page) => {
              setLoaded((value) =>
                value?.key === key
                  ? { key, items: [...value.items, ...page.items], next: page.nextBefore }
                  : value,
              );
            });
          }}
        >
          {more.saving ? <Spinner /> : null}
          {t('loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
