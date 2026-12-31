'use client';

import type { DocumentDownloadDto, DocumentDto, DocumentVersionDto } from '@hse/shared';
import { Bell, BellOff, Download, FileUp, Pencil, Trash2, Users } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { PanelDialog } from '@/modules/filters/panel-dialog';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useSync } from '@/modules/offline/sync-provider';
import { ExpiryBadge } from '@/modules/workforce/workforce-ui';
import { ApiClientError } from '@/services/api-client';
import { cn } from '@/utils/cn';

import { AccessDialog, DeleteDocumentDialog, EditDocumentDialog, NewVersionDialog } from './document-dialogs';
import { DocumentPreview } from './document-preview';
import { RestrictedChip, saveDocument, useFileSize, usePerson } from './document-ui';
import { documentsService, type Library, libraryHref } from './documents.service';

type Task = 'edit' | 'version' | 'access' | 'delete' | { reuse: DocumentVersionDto };

export function ProjectDocumentScreen() {
  const { id, documentId } = useParams<{ id: string; documentId: string }>();
  return <DocumentContent key={documentId} library={id} documentId={documentId} heading={2} />;
}

export function CompanyDocumentScreen() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className="mx-auto w-full max-w-5xl">
      <DocumentContent key={id} library={null} documentId={id} heading={1} />
    </div>
  );
}

/** US-077, US-078, US-111, US-112: one document with its preview and its versions. */
function DocumentContent({
  library,
  documentId,
  heading,
}: {
  library: Library;
  documentId: string;
  heading: 1 | 2;
}) {
  const t = useTranslations('documents');
  const errorMessage = useErrorMessage();
  const { online } = useSync();
  const loaded = useLoad(
    useCallback(() => documentsService.get(library, documentId), [library, documentId]),
    documentId,
  );
  const [changed, setChanged] = useState<DocumentDto | null>(null);
  const document = changed ?? (loaded.status === 'ready' ? loaded.value : null);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Link href={libraryHref(library)} className="text-sm text-primary hover:underline">
        {t('back')}
      </Link>
      {online ? null : <Alert tone="warning">{t('offline')}</Alert>}
      {document ? (
        <Loaded library={library} document={document} heading={heading} onChange={setChanged} />
      ) : loaded.status === 'error' ? (
        <Alert tone="danger">
          {loaded.error instanceof ApiClientError && loaded.error.status === 404
            ? t('notAvailable')
            : errorMessage(loaded.error)}
        </Alert>
      ) : (
        <Spinner />
      )}
    </div>
  );
}

function Loaded({
  library,
  document,
  heading,
  onChange,
}: {
  library: Library;
  document: DocumentDto;
  heading: 1 | 2;
  onChange: (document: DocumentDto) => void;
}) {
  const t = useTranslations('documents');
  const tv = useTranslations('documents.versions');
  const pick = useLocalized();
  const person = usePerson();
  const size = useFileSize();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const readOnly = useReadOnly();
  const { dateTime, calendarDate } = useDateFormat();
  const [task, setTask] = useState<Task | null>(null);
  const [old, setOld] = useState<DocumentVersionDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saves, setSaves] = useState(0);
  const { error, saving, run } = useSave();

  const current = document.versions[0];
  const asked = Number(params.get('version') ?? 0);
  const shown = document.versions.find((version) => version.number === asked) ?? current;
  if (!shown || !current) return null;
  const editable = !readOnly && !document.locked;
  const update = editable && document.can.update;
  const manage = editable && document.can.manage;

  const show = (version: DocumentVersionDto) => {
    router.replace(version.id === current.id ? pathname : `${pathname}?version=${String(version.number)}`);
    window.scrollTo({ top: 0 });
  };
  const save = (version: DocumentVersionDto) => {
    setOld(null);
    run(saveDocument(library, document, version), () => setSaves((count) => count + 1));
  };
  const download = (version: DocumentVersionDto) => {
    if (version.id === current.id) save(version);
    else setOld(version);
  };
  const saved = (next: DocumentDto) => {
    setTask(null);
    onChange(next);
    setNotice(t('saved'));
    if (next.versionId !== document.versionId) router.replace(pathname);
  };
  const Heading = heading === 1 ? 'h1' : 'h2';

  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <bdi dir="ltr" className="font-mono">
            {document.reference}
          </bdi>
          {document.ownNumber ? <bdi>{document.ownNumber}</bdi> : null}
          {document.access === 'restricted' ? <RestrictedChip /> : null}
          {document.expiresOn ? (
            <ExpiryBadge state={document.expiryState} expiresOn={document.expiresOn} />
          ) : null}
        </span>
        <Heading className={cn('break-words font-semibold', heading === 1 ? 'text-2xl' : 'text-xl')}>
          <bdi>{document.title}</bdi>
        </Heading>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <p role="status" className={notice ? 'text-sm' : 'sr-only'}>
        {notice}
      </p>
      {document.locked ? <Alert tone="info">{t('locked')}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={saving} onClick={() => download(shown)}>
          <Download aria-hidden className="size-5" />
          {t('downloadFile', { type: t(`types.${shown.fileType}`), size: size(shown.sizeBytes) })}
        </Button>
        {update ? (
          <Button variant="secondary" onClick={() => setTask('version')}>
            <FileUp aria-hidden className="size-5" />
            {tv('new')}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          disabled={saving}
          aria-pressed={document.following}
          onClick={() =>
            run(documentsService.follow(library, document.id, !document.following), () => {
              onChange({ ...document, following: !document.following });
              setNotice(t(document.following ? 'unfollowed' : 'followed'));
            })
          }
        >
          {document.following ? <BellOff aria-hidden className="size-5" /> : <Bell aria-hidden className="size-5" />}
          {t(document.following ? 'unfollow' : 'follow')}
        </Button>
        {update ? (
          <Button variant="secondary" onClick={() => setTask('edit')}>
            <Pencil aria-hidden className="size-5" />
            {t('edit')}
          </Button>
        ) : null}
        {manage ? (
          <>
            <Button variant="secondary" onClick={() => setTask('access')}>
              <Users aria-hidden className="size-5" />
              {t('access.title')}
            </Button>
            <Button variant="ghost" className="text-danger" onClick={() => setTask('delete')}>
              <Trash2 aria-hidden className="size-5" />
              {t('delete.button')}
            </Button>
          </>
        ) : null}
      </div>

      {shown.id !== current.id ? (
        <Alert tone="warning">
          {tv('oldBanner', { number: shown.number, current: current.number })}{' '}
          <button type="button" className="font-medium underline" onClick={() => show(current)}>
            {tv('showCurrent')}
          </button>
        </Alert>
      ) : null}
      {document.expiryState === 'expired' ? (
        <Alert tone="danger">
          {t('expiry.expiredOn', { date: calendarDate(document.expiresOn) })}
        </Alert>
      ) : null}
      <DocumentPreview key={shown.id} document={document} version={shown} />

      <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-border p-4 sm:grid-cols-2">
        <Fact label={t('fields.category')}>
          {pick({ en: document.category.nameEn, ar: document.category.nameAr })}
        </Fact>
        <Fact label={t('fields.folder')}>
          {document.folder ? (
            <Link href={`${libraryHref(library)}?folder=${document.folder.id}`} className="text-primary underline">
              <bdi>{document.folder.name}</bdi>
            </Link>
          ) : (
            t('topLevel')
          )}
        </Fact>
        <Fact label={t('fields.version')}>
          <bdi dir="ltr">{current.number}</bdi> · {t(`types.${current.fileType}`)} ·{' '}
          <bdi>{size(current.sizeBytes)}</bdi>
        </Fact>
        <Fact label={t('fields.uploaded')}>
          <bdi>{person(document.createdBy)}</bdi> · <bdi>{dateTime(document.createdAt)}</bdi>
        </Fact>
        {document.expiresOn ? (
          <Fact label={t('expiry.field')}>
            <bdi>{calendarDate(document.expiresOn)}</bdi>
          </Fact>
        ) : null}
        {document.tags.length > 0 ? (
          <Fact label={t('fields.tags')}>
            <span className="flex flex-wrap gap-2">
              {document.tags.map((tag) => (
                <Link
                  key={tag}
                  href={`${libraryHref(library)}?tag=${encodeURIComponent(tag)}`}
                  className="rounded-full bg-muted px-3 py-1 text-sm hover:bg-border"
                >
                  <bdi>{tag}</bdi>
                </Link>
              ))}
            </span>
          </Fact>
        ) : null}
        {document.description ? (
          <Fact label={t('fields.description')} wide>
            <span dir="auto" className="block whitespace-pre-wrap break-words">
              {document.description}
            </span>
          </Fact>
        ) : null}
        {document.restriction && document.access === 'restricted' ? (
          <Fact label={t('access.title')} wide>
            <Restriction document={document} />
          </Fact>
        ) : null}
      </dl>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold">{tv('title')}</h3>
        <ol reversed className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {document.versions.map((version) => {
            const isCurrent = version.id === current.id;
            return (
              <li key={version.id} className="flex flex-col gap-2 p-4">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {t('versionNumber', { number: version.number })}
                  <span className="rounded-full bg-muted px-2 text-xs font-medium">
                    {isCurrent ? tv('current') : tv('old')}
                  </span>
                </span>
                {version.reusedFrom ? <span>{tv('reusedFrom', { number: version.reusedFrom })}</span> : null}
                {version.note ? (
                  <span dir="auto" className="whitespace-pre-wrap break-words">
                    {version.note}
                  </span>
                ) : null}
                <span className="text-sm text-muted-foreground">
                  <bdi>{person(version.createdBy)}</bdi> · <bdi>{dateTime(version.createdAt)}</bdi> ·{' '}
                  {t(`types.${version.fileType}`)} · <bdi>{size(version.sizeBytes)}</bdi> ·{' '}
                  <bdi className="break-all">{version.fileName}</bdi>
                </span>
                <span className="flex flex-wrap gap-1">
                  {version.id === shown.id ? null : (
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={tv('previewNumber', { number: version.number })}
                      onClick={() => show(version)}
                    >
                      {tv('preview')}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    aria-label={tv('downloadNumber', { number: version.number })}
                    onClick={() => download(version)}
                  >
                    {t('download')}
                  </Button>
                  {update && !isCurrent ? (
                    <Button variant="ghost" size="sm" onClick={() => setTask({ reuse: version })}>
                      {tv('reuse')}
                    </Button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
      </section>
      {document.can.manage ? (
        <Downloads key={`${document.id}-${String(saves)}`} library={library} documentId={document.id} />
      ) : null}

      {task === 'edit' ? (
        <EditDocumentDialog document={document} onClose={() => setTask(null)} onSaved={saved} />
      ) : null}
      {task === 'access' ? (
        <AccessDialog document={document} onClose={() => setTask(null)} onSaved={saved} />
      ) : null}
      {task === 'version' || (typeof task === 'object' && task) ? (
        <NewVersionDialog
          document={document}
          reuse={typeof task === 'object' ? task.reuse : null}
          onClose={() => setTask(null)}
          onSaved={saved}
        />
      ) : null}
      {task === 'delete' ? (
        <DeleteDocumentDialog
          document={document}
          onClose={() => setTask(null)}
          onDeleted={() => router.replace(libraryHref(library))}
        />
      ) : null}
      {old ? (
        <PanelDialog
          title={tv('oldTitle')}
          onClose={() => setOld(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => save(old)}>
                {tv('downloadOld', { number: old.number })}
              </Button>
              <Button onClick={() => save(current)}>{tv('downloadCurrent')}</Button>
            </>
          }
        >
          <p>{tv('oldQuestion', { number: old.number, current: current.number })}</p>
        </PanelDialog>
      ) : null}
    </>
  );
}

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', wide ? 'sm:col-span-2' : '')}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Restriction({ document }: { document: DocumentDto }) {
  const t = useTranslations('documents.access');
  const roles = useTranslations('roles');
  const restriction = document.restriction;
  if (!restriction) return null;
  return (
    <span className="flex flex-col gap-1">
      {restriction.roles.length === 0 && restriction.people.length === 0 ? <span>{t('managersOnly')}</span> : null}
      {restriction.roles.length > 0 ? (
        <span>{restriction.roles.map((role) => roles(role as 'worker')).join(t('separator'))}</span>
      ) : null}
      {restriction.people.length > 0 ? (
        <ul>
          {restriction.people.map((person) => (
            <li key={person.id}>
              <bdi>{person.name}</bdi>
              {person.hasLibraryAccess ? null : (
                <span className="ms-2 text-sm text-muted-foreground">
                  {t(document.projectId ? 'gone' : 'goneCompany')}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <span className="text-sm text-muted-foreground">
        {t('always')} <bdi>{document.managers.join(t('separator'))}</bdi>
      </span>
    </span>
  );
}

/** US-078: who downloaded which version, the last 12 months; read when it is opened. */
function Downloads({ library, documentId }: { library: Library; documentId: string }) {
  const t = useTranslations('documents.downloads');
  const td = useTranslations('documents');
  const person = usePerson();
  const errorMessage = useErrorMessage();
  const { dateTime } = useDateFormat();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DocumentDownloadDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || rows) return;
    documentsService
      .downloads(library, documentId)
      .then(setRows, (failure: unknown) => setError(errorMessage(failure)));
  }, [open, rows, library, documentId, errorMessage]);
  return (
    <details
      className="rounded-xl border border-border p-4"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium">{t('title')}</summary>
      <div className="mt-3 flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{t('hint')}</p>
        {error ? (
          <Alert tone="danger">{error}</Alert>
        ) : !rows ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <p>{t('empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                <bdi>{person(row.person)}</bdi>
                <span className="text-sm text-muted-foreground">
                  {row.versionNumber ? td('versionNumber', { number: row.versionNumber }) : null}
                  {' · '}
                  <bdi>{dateTime(row.at)}</bdi>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
