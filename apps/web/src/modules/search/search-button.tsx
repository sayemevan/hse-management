'use client';

import { type SearchDto, type SearchResultDto } from '@hse/shared';
import { History, Search, X } from 'lucide-react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/auth-provider';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useSync } from '@/modules/offline/sync-provider';
import { cn } from '@/utils/cn';

import { forgetSearches, recentSearches, rememberSearch } from './recent-searches';
import { isAbort, searchEverything, searchHref } from './search.service';
import { isSearchable, ResultBody, useUnavailableText } from './search-ui';

const DELAY = 300;

/** US-079: the search button of every signed-in page; `/` opens it when no field is active. */
export function SearchButton({
  className,
  shortcut = false,
}: {
  className?: string;
  /** Listens to `/`; one button of the page does. */
  shortcut?: boolean;
}) {
  const t = useTranslations('search');
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const { id } = useParams<{ id?: string }>();
  const projectId = pathname.startsWith('/projects/') && id ? id : null;

  useEffect(() => {
    if (!shortcut) return;
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const active = event.target instanceof HTMLElement ? event.target : null;
      if (active?.closest('input, textarea, select, [contenteditable="true"], dialog')) return;
      if (document.querySelector('dialog[open]') || !window.matchMedia('(min-width: 640px)').matches) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [shortcut]);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts={shortcut ? '/' : undefined}
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg hover:bg-muted',
          className,
        )}
      >
        <Search aria-hidden className="size-5" />
        <span className="sr-only">{t('open')}</span>
      </button>
      {open ? <SearchPanel projectId={projectId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

interface Option {
  id: string;
  /** Where it leads; a recent search fills the field instead. */
  href?: string;
  recent?: string;
  body: ReactNode;
}
interface OptionGroup {
  key: string;
  label: string;
  options: Option[];
}

function SearchPanel({ projectId, onClose }: { projectId: string | null; onClose: () => void }) {
  const t = useTranslations('search');
  const errorMessage = useErrorMessage();
  const unavailable = useUnavailableText();
  const router = useRouter();
  const { user } = useAuth();
  const { online } = useSync();
  const userId = user?.id ?? '';
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [inProject, setInProject] = useState(projectId !== null);
  const [recent, setRecent] = useState(() => recentSearches(userId));
  const [found, setFound] = useState<{ key: string; result: SearchDto } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState<string | null>(null);

  const search = text.trim();
  const project = inProject ? projectId : null;
  const key = `${search}#${project ?? ''}#${String(attempt)}`;
  const searchable = isSearchable(search);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => {
    if (!searchable || !online) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      searchEverything({ q: search, project }, request.signal).then(
        (result) => {
          // A late answer never replaces a newer one (US-079 FR-4).
          if (!request.signal.aborted) setFound({ key, result });
        },
        (failure: unknown) => {
          if (!isAbort(failure) && !request.signal.aborted) setFailed({ key, message: errorMessage(failure) });
        },
      );
    }, DELAY);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [searchable, online, search, project, key, errorMessage]);

  const result = searchable && found?.key === key ? found.result : null;
  const error = searchable && failed?.key === key ? failed.message : null;
  const optionOf = (item: SearchResultDto): Option => ({
    id: `${id}-${item.type}-${item.id}`,
    href: item.href,
    body: <ResultBody item={item} search={search} />,
  });
  const groups: OptionGroup[] = !searchable
    ? search === '' && recent.length > 0
      ? [
          {
            key: 'recent',
            label: t('recent'),
            options: recent.map((item, index) => ({
              id: `${id}-recent-${String(index)}`,
              recent: item,
              body: (
                <span className="flex items-center gap-3">
                  <History aria-hidden className="size-5 text-muted-foreground" />
                  <span dir="auto">{item}</span>
                </span>
              ),
            })),
          },
        ]
      : []
    : result
      ? [
          ...(result.exact ? [{ key: 'exact', label: t('exact'), options: [optionOf(result.exact)] }] : []),
          ...result.groups
            .map((group) => ({
              key: group.type as string,
              label: t(`types.${group.type}`),
              options: [
                ...group.items.filter((item) => item.id !== result.exact?.id).map(optionOf),
                ...(group.more
                  ? [
                      {
                        id: `${id}-all-${group.type}`,
                        href: searchHref({ q: search, type: group.type, project }),
                        body: (
                          <span className="font-medium text-primary">
                            {t('showAll', { type: t(`types.${group.type}`) })}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ],
            }))
            .filter((group) => group.options.length > 0),
        ]
      : [];
  const options = groups.flatMap((group) => group.options);
  const current = options.find((option) => option.id === active) ?? null;
  const count = result
    ? result.groups.reduce((sum, group) => sum + group.items.length, 0) +
      (result.exact && !result.groups.some((group) => group.items.some((item) => item.id === result.exact?.id))
        ? 1
        : 0)
    : 0;

  const go = (href: string) => {
    if (search) rememberSearch(userId, search);
    onClose();
    router.push(href);
  };
  const choose = (option: Option) => {
    setActive(null);
    if (option.recent !== undefined) setText(option.recent);
    else if (option.href) go(option.href);
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (current) choose(current);
      else if (result?.exact) go(result.exact.href);
      else if (searchable) go(searchHref({ q: search, project }));
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || options.length === 0) return;
    event.preventDefault();
    const at = current ? options.indexOf(current) : -1;
    const next =
      options[at === -1 ? (step === 1 ? 0 : options.length - 1) : (at + step + options.length) % options.length];
    if (!next) return;
    setActive(next.id);
    document.getElementById(next.id)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <dialog
      ref={dialog}
      aria-label={t('open')}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-background p-0 text-start text-foreground backdrop:bg-black/40 sm:mx-auto sm:mt-16 sm:h-fit sm:max-h-[80dvh] sm:max-w-2xl sm:rounded-xl sm:border sm:border-border sm:shadow-xl"
    >
      <div className="flex h-dvh flex-col sm:h-fit sm:max-h-[80dvh]">
        <div className="flex items-center gap-2 border-b border-border p-2">
          <Input
            type="search"
            role="combobox"
            autoFocus
            dir="auto"
            aria-label={t('label')}
            aria-expanded={options.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={current?.id}
            autoComplete="off"
            maxLength={100}
            placeholder={t('placeholder')}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setActive(null);
            }}
            onKeyDown={keyDown}
          />
          <button
            type="button"
            aria-label={t('close')}
            onClick={onClose}
            className="inline-flex size-12 shrink-0 items-center justify-center rounded-lg hover:bg-muted"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 *:shrink-0">
          {projectId ? (
            <Checkbox
              id={`${id}-project`}
              label={t('onlyProject')}
              checked={inProject}
              onChange={(event) => setInProject(event.target.checked)}
            />
          ) : null}
          <p role="status" className="sr-only">
            {result ? t('count', { count }) : null}
          </p>
          {!online ? <Alert tone="warning">{t('offline')}</Alert> : null}
          {error ? (
            <Alert tone="danger">
              {error}{' '}
              <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>
                {t('retry')}
              </button>
            </Alert>
          ) : null}
          {result && result.unavailable.length > 0 ? (
            <Alert tone="warning">
              {unavailable(result.unavailable)}{' '}
              <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>
                {t('retry')}
              </button>
            </Alert>
          ) : null}
          {!searchable && !(search === '' && recent.length > 0) ? (
            <p className="text-sm text-muted-foreground">{t('hint')}</p>
          ) : null}
          {searchable && online && !result && !error ? <Spinner label={t('searching')} /> : null}
          {result && count === 0 && result.unavailable.length === 0 ? (
            <NothingFound search={search} project={project !== null} />
          ) : null}
          <div id={`${id}-list`} role="listbox" aria-label={t('results')} className="flex flex-col gap-4">
            {groups.map((group) => (
              <div key={group.key} role="group" aria-labelledby={`${id}-g-${group.key}`} className="flex flex-col">
                <div className="flex items-center justify-between">
                  <span
                    id={`${id}-g-${group.key}`}
                    className="px-2 pb-1 text-sm font-semibold text-muted-foreground"
                  >
                    {group.label}
                  </span>
                </div>
                {group.options.map((option) => (
                  <div
                    key={option.id}
                    id={option.id}
                    role="option"
                    aria-selected={option.id === active}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(option)}
                    className={cn(
                      'min-h-12 cursor-pointer content-center rounded-lg p-2 hover:bg-muted',
                      option.id === active ? 'bg-muted outline-2 -outline-offset-2 outline-primary' : '',
                    )}
                  >
                    {option.body}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {search === '' && recent.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                forgetSearches(userId);
                setRecent([]);
              }}
              className="min-h-10 self-start px-2 text-sm text-primary underline"
            >
              {t('clearRecent')}
            </button>
          ) : null}
          {searchable && result && count > 0 ? (
            <button
              type="button"
              onClick={() => go(searchHref({ q: search, project }))}
              className="min-h-12 self-start px-2 font-medium text-primary underline"
            >
              {t('allResults')}
            </button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}

export function NothingFound({ search, project }: { search: string; project: boolean }) {
  const t = useTranslations('search');
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">
        {search ? t.rich('nothing', { text: () => <bdi className="break-words">{search}</bdi> }) : t('nothingFiltered')}
      </p>
      <ul className="list-disc ps-6 text-sm text-muted-foreground">
        <li>{t('hints.number')}</li>
        <li>{t('hints.word')}</li>
        {project ? <li>{t('hints.project')}</li> : null}
      </ul>
    </div>
  );
}
