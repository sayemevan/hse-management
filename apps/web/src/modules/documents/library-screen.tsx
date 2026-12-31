'use client';

import {
  DOCUMENT_ACCESS,
  DOCUMENT_EXPIRY_FILTERS,
  DOCUMENT_FILE_TYPES,
  DOCUMENT_LIMITS,
  DOCUMENT_SORTS,
  type DocumentFolderDto,
  type DocumentOptionsDto,
  type DocumentPageDto,
} from '@hse/shared';
import { Folder, FolderInput, FolderPlus, Siren, ClipboardList, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FilterBar } from '@/modules/filters/filter-bar';
import type { FilterDef } from '@/modules/filters/filter-defs';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useSync } from '@/modules/offline/sync-provider';
import { useCurrentProject } from '@/modules/projects/project-context';
import { FormDialog, RowMenu } from '@/modules/workforce/workforce-ui';

import { DocumentCard, FolderSelect, folderPaths, saveDocument } from './document-ui';
import { UploadDialog } from './document-upload';
import { documentsService, foldersService, type Library } from './documents.service';

/** PLT-43: the project's Documents tab. */
export function ProjectDocumentsScreen() {
  const t = useTranslations('documents');
  const { project } = useCurrentProject();
  if (
    !project.myPermissions.includes('projects.documents.view') &&
    !project.myPermissions.includes('projects.documents.manage')
  )
    return <p className="text-muted-foreground">{t('noAccess')}</p>;
  return (
    <div className="flex flex-col gap-4">
      <LibraryContent key={project.id} library={project.id} heading={2} />
    </div>
  );
}

/** O-309: the company library. */
export function CompanyDocumentsScreen() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <LibraryContent library={null} heading={1} />
    </div>
  );
}

type FolderTask =
  | { kind: 'new' }
  | { kind: 'rename' | 'move' | 'delete'; folder: DocumentFolderDto };

function LibraryContent({ library, heading }: { library: Library; heading: 1 | 2 }) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { online } = useSync();
  const pick = useLocalized();
  const pathname = usePathname();
  const folderId = useSearchParams().get('folder');
  const filters = useListFilters('documents', {
    projectId: library,
    // A link to a folder opens the folder, not the last filters.
    asAddressed: folderId !== null,
  });
  const [options, setOptions] = useState<DocumentOptionsDto | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; page: DocumentPageDto } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [task, setTask] = useState<FolderTask | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const key = `${filters.key}#${folderId ?? ''}#${String(version)}`;
  const page = loaded?.key === key ? loaded.page : null;
  const flat = Object.keys(filters.query).some((name) => name !== 'sort');
  const { ready, query } = filters;
  const fetchPage = useCallback(
    (offset: number) => documentsService.list(library, { folder: folderId, ...query, offset }),
    [library, folderId, query],
  );
  useEffect(() => {
    if (!ready) return;
    const state = { gone: false };
    fetchPage(0).then(
      (next) => {
        if (state.gone) return;
        setLoaded({ key, page: next });
        setError(null);
      },
      (failure: unknown) => {
        if (!state.gone) setError(errorMessage(failure));
      },
    );
    return () => {
      state.gone = true;
    };
  }, [ready, fetchPage, key, errorMessage]);
  useEffect(() => {
    documentsService.options(library).then(setOptions, () => undefined);
  }, [library, version]);
  const refresh = (text: string | null) => {
    setNotice(text);
    setSelected(null);
    setVersion((current) => current + 1);
  };

  const defs = useMemo((): FilterDef[] => {
    const categories = options
      ? [...options.categories, ...options.retiredCategories].map((category) => ({
          value: category.id,
          label: pick({ en: category.nameEn, ar: category.nameAr }),
        }))
      : null;
    return [
      { kind: 'select', name: 'category', label: t('fields.category'), options: categories },
      {
        kind: 'select',
        name: 'type',
        label: t('fields.type'),
        options: DOCUMENT_FILE_TYPES.map((type) => ({ value: type, label: t(`types.${type}`) })),
      },
      {
        kind: 'select',
        name: 'tag',
        label: t('fields.tag'),
        options: options?.tags.map((tag) => ({ value: tag, label: tag })) ?? null,
        // Written in another case it is the same tag for the API.
        partial: true,
      },
      {
        kind: 'select',
        name: 'uploader',
        label: t('fields.uploader'),
        options: options?.uploaders.map((person) => ({ value: person.id, label: person.name })) ?? null,
        partial: true,
      },
      { kind: 'dates', label: t('fields.date'), from: 'from', to: 'to', period: true },
      {
        kind: 'select',
        name: 'access',
        label: t('fields.access'),
        options: DOCUMENT_ACCESS.map((access) => ({ value: access, label: t(`accessShort.${access}`) })),
      },
      {
        kind: 'select',
        name: 'expiry',
        label: t('expiry.label'),
        options: DOCUMENT_EXPIRY_FILTERS.map((expiry) => ({
          value: expiry,
          label: t(`expiry.${expiry}`),
        })),
      },
    ];
  }, [options, pick, t]);

  const can = page?.access ?? options?.access;
  const upload = Boolean(can?.upload) && !readOnly;
  const manage = Boolean(can?.manage) && !readOnly;
  const folderHref = (id: string | null) => (id ? `${pathname}?folder=${id}` : pathname);
  const Heading = heading === 1 ? 'h1' : 'h2';

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Heading className={heading === 1 ? 'text-2xl font-semibold' : 'text-xl font-semibold'}>
          {library ? t('title') : t('companyTitle')}
        </Heading>
        <div className="flex flex-wrap gap-2">
          {library === null && can?.restore ? (
            <Link href="/documents/deleted" className={buttonVariants({ variant: 'secondary' })}>
              <Trash2 aria-hidden className="size-5" />
              {t('deleted.title')}
            </Link>
          ) : null}
          {manage ? (
            <Button variant="secondary" onClick={() => setTask({ kind: 'new' })}>
              <FolderPlus aria-hidden className="size-5" />
              {t('folders.new')}
            </Button>
          ) : null}
          {upload ? (
            <Button disabled={!options} onClick={() => setUploading(true)}>
              <Upload aria-hidden className="size-5" />
              {t('upload.button')}
            </Button>
          ) : null}
        </div>
      </div>
      {online ? null : <Alert tone="warning">{t('offline')}</Alert>}
      <FilterBar filters={filters} defs={defs} searchLabel={t('search')} />
      <p role="status" className={notice ? 'text-sm' : 'sr-only'}>
        {notice}
      </p>
      {!flat ? (
        <nav aria-label={t('path')} className="flex flex-wrap items-center gap-1 text-sm">
          {folderId ? (
            <Link href={folderHref(null)} className="min-h-10 content-center text-primary underline-offset-4 hover:underline">
              {t('title')}
            </Link>
          ) : null}
          {(page?.path ?? []).map((step, index, all) => (
            <span key={step.id} className="flex items-center gap-1">
              <span aria-hidden>/</span>
              {index === all.length - 1 ? (
                <bdi aria-current="page" className="font-medium">
                  {step.name}
                </bdi>
              ) : (
                <Link href={folderHref(step.id)} className="min-h-10 content-center text-primary underline-offset-4 hover:underline">
                  <bdi>{step.name}</bdi>
                </Link>
              )}
            </span>
          ))}
        </nav>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select
          aria-label={t('sortLabel')}
          className="w-auto"
          value={filters.values.sort ?? 'newest'}
          onChange={(event) =>
            filters.set({ sort: event.target.value === 'newest' ? null : event.target.value })
          }
        >
          {DOCUMENT_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`sort.${sort}`)}
            </option>
          ))}
        </Select>
        {manage && page && page.items.length > 0 && (options?.folders.length ?? 0) > 0 ? (
          selected ? (
            <span className="flex flex-wrap items-center gap-2">
              <span aria-live="polite" className="text-sm">
                {t('selected', { count: selected.size })}
              </span>
              <Button size="sm" disabled={selected.size === 0} onClick={() => setMoving(true)}>
                {t('move')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                {tc('cancel')}
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setSelected(new Set())}>
              <FolderInput aria-hidden className="size-5" />
              {t('moveSeveral')}
            </Button>
          )
        ) : null}
      </div>
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <Alert tone="danger">{error}</Alert>
          <Button variant="secondary" onClick={() => refresh(null)}>
            {tc('retry')}
          </Button>
        </div>
      ) : null}
      {!page ? (
        error ? null : (
          <Spinner />
        )
      ) : (
        <>
          {page.folders.length > 0 ? (
            <ul aria-label={t('folders.title')} className="grid gap-2 sm:grid-cols-2">
              {page.folders.map((folder) => (
                <li key={folder.id} className="flex items-center rounded-xl border border-border">
                  <Link
                    href={folderHref(folder.id)}
                    className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-4 hover:bg-muted"
                  >
                    <Folder aria-hidden className="size-6 shrink-0 text-muted-foreground" />
                    <bdi className="min-w-0 flex-1 break-words font-medium">{folder.name}</bdi>
                    <span className="text-sm text-muted-foreground">
                      {t('count', { count: folder.documents })}
                    </span>
                  </Link>
                  {manage ? (
                    <RowMenu
                      label={t('folders.menu', { name: folder.name })}
                      items={[
                        { label: t('folders.rename'), onSelect: () => setTask({ kind: 'rename', folder }) },
                        { label: t('folders.move'), onSelect: () => setTask({ kind: 'move', folder }) },
                        {
                          label: t('folders.delete'),
                          danger: true,
                          onSelect: () => setTask({ kind: 'delete', folder }),
                        },
                      ]}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {page.items.length === 0 ? (
            <p className="text-muted-foreground">
              {flat ? t('noMatch') : folderId || page.folders.length > 0 ? t('emptyFolder') : t('empty')}
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {t('count', { count: page.total })}
              </p>
              <ul className="flex flex-col gap-2">
                {page.items.map((item) => (
                  <DocumentCard
                    key={item.id}
                    item={item}
                    library={library}
                    showFolder={flat}
                    selection={
                      selected
                        ? {
                            checked: selected.has(item.id),
                            onChange: (checked) => {
                              const next = new Set(selected);
                              if (checked && next.size < DOCUMENT_LIMITS.moveMax) next.add(item.id);
                              else next.delete(item.id);
                              setSelected(next);
                            },
                          }
                        : undefined
                    }
                    menu={
                      selected ? undefined : (
                        <RowMenu
                          label={t('menu', { title: item.title })}
                          items={[
                            {
                              label: t('download'),
                              onSelect: () => {
                                saveDocument(library, item, {
                                  id: item.versionId,
                                  number: item.versionNumber,
                                }).catch((failure: unknown) => setError(errorMessage(failure)));
                              },
                            },
                          ]}
                        />
                      )
                    }
                  />
                ))}
              </ul>
              {page.items.length < page.total ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    fetchPage(page.items.length).then(
                      (next) =>
                        setLoaded({ key, page: { ...next, items: [...page.items, ...next.items] } }),
                      (failure: unknown) => setError(errorMessage(failure)),
                    );
                  }}
                >
                  {t('more')}
                </Button>
              ) : null}
            </>
          )}
        </>
      )}
      {library && options && !flat && !folderId ? <Elsewhere options={options} /> : null}
      {uploading && options ? (
        <UploadDialog
          library={library}
          options={options}
          folderId={flat ? null : folderId}
          onClose={(added) => {
            setUploading(false);
            if (added > 0) refresh(t('upload.done', { count: added }));
          }}
        />
      ) : null}
      {task ? (
        <FolderDialog
          library={library}
          task={task}
          parentId={flat ? null : folderId}
          folders={options?.folders ?? []}
          onClose={() => setTask(null)}
          onSaved={() => {
            setTask(null);
            refresh(t('saved'));
          }}
        />
      ) : null}
      {moving && selected ? (
        <MoveDialog
          library={library}
          ids={[...selected]}
          folders={options?.folders ?? []}
          onClose={() => setMoving(false)}
          onMoved={() => {
            setMoving(false);
            refresh(t('moved', { count: selected.size }));
          }}
        />
      ) : null}
    </>
  );
}

/** O-310: documents that other modules keep, each only for readers who may open them. */
function Elsewhere({ options }: { options: DocumentOptionsDto }) {
  const t = useTranslations('documents.elsewhere');
  const { emergencyPlan, riskAssessments } = options.elsewhere;
  if (!emergencyPlan && !riskAssessments) return null;
  const linkClass = 'flex min-h-14 items-center gap-3 rounded-xl border border-border px-4 hover:bg-muted';
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-semibold">{t('title')}</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {emergencyPlan ? (
          <Link href={emergencyPlan.href} className={linkClass}>
            <Siren aria-hidden className="size-5 text-muted-foreground" />
            {t('plan', { revision: emergencyPlan.revision })}
          </Link>
        ) : null}
        {riskAssessments ? (
          <Link href={riskAssessments.href} className={linkClass}>
            <ClipboardList aria-hidden className="size-5 text-muted-foreground" />
            {t('riskAssessments', { count: riskAssessments.approved })}
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function FolderDialog({
  library,
  task,
  parentId,
  folders,
  onClose,
  onSaved,
}: {
  library: Library;
  task: FolderTask;
  parentId: string | null;
  folders: readonly DocumentFolderDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('documents.folders');
  const tc = useTranslations('common');
  const id = useId();
  const folder = task.kind === 'new' ? null : task.folder;
  const [name, setName] = useState(folder?.name ?? '');
  const [target, setTarget] = useState(folder?.parentId ?? null);
  const { error, saving, setError, run } = useSave();

  if (task.kind === 'delete')
    return (
      <ConfirmDialog
        open
        title={t('deleteTitle')}
        body={t('deleteBody', { name: folder?.name ?? '' })}
        confirmLabel={t('delete')}
        cancelLabel={tc('cancel')}
        tone="danger"
        confirmDisabled={saving}
        onCancel={onClose}
        onConfirm={() => run(foldersService.remove(library, folder?.id ?? ''), onSaved)}
      >
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </ConfirmDialog>
    );

  // A folder can't go into itself or below itself, and three levels is the end.
  const paths = folderPaths(folders);
  const own = paths.find((path) => path.id === folder?.id);
  const inside = (candidate: string): boolean => {
    let step: string | null = candidate;
    while (step) {
      if (step === folder?.id) return true;
      step = folders.find((item) => item.id === step)?.parentId ?? null;
    }
    return false;
  };
  const below = own
    ? Math.max(0, ...paths.filter((path) => inside(path.id)).map((path) => path.depth - own.depth))
    : 0;

  return (
    <FormDialog
      open
      title={t(task.kind)}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (task.kind === 'move') {
          run(foldersService.update(library, folder?.id ?? '', { parentId: target }), onSaved);
          return;
        }
        if (!name.trim()) {
          setError(t('nameMissing'));
          return;
        }
        run(
          folder
            ? foldersService.update(library, folder.id, { name })
            : foldersService.create(library, name, parentId),
          onSaved,
        );
      }}
    >
      {task.kind === 'move' ? (
        <FormField id={id} label={t('moveTo')}>
          <FolderSelect
            id={id}
            folders={folders}
            value={target}
            onChange={setTarget}
            exclude={(item) => inside(item.id) || item.depth + 1 + below > DOCUMENT_LIMITS.folderDepth}
          />
        </FormField>
      ) : (
        <FormField id={id} label={t('name')} required>
          <Input
            id={id}
            dir="auto"
            value={name}
            maxLength={DOCUMENT_LIMITS.folderNameMax}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
      )}
    </FormDialog>
  );
}

function MoveDialog({
  library,
  ids,
  folders,
  onClose,
  onMoved,
}: {
  library: Library;
  ids: string[];
  folders: readonly DocumentFolderDto[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const id = useId();
  const [target, setTarget] = useState<string | null>(null);
  const { error, saving, run } = useSave();
  return (
    <FormDialog
      open
      title={t('moveTitle', { count: ids.length })}
      error={error}
      saving={saving}
      submitLabel={t('move')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => run(documentsService.move(library, ids, target), onMoved)}
    >
      <FormField id={id} label={t('folders.moveTo')}>
        <FolderSelect id={id} folders={folders} value={target} onChange={setTarget} />
      </FormField>
    </FormDialog>
  );
}

