'use client';

import {
  type DocumentAccessOptionsDto,
  DOCUMENT_FILE_RULES,
  DOCUMENT_LIMITS,
  type DocumentOptionsDto,
  type DocumentSummaryDto,
  titleFromFileName,
} from '@hse/shared';
import { CircleAlert, CircleCheck, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { PanelDialog } from '@/modules/filters/panel-dialog';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useUnsavedChanges } from '@/modules/offline/unsaved-changes';

import {
  AccessFields,
  accessIncomplete,
  ExpiryField,
  expiryValid,
  FolderSelect,
  OPEN_ACCESS,
  TagsField,
  useFileSize,
} from './document-ui';
import { checksumOf, documentHref, documentsService, type Library } from './documents.service';

/** Extensions too: phones and Windows often give Word and Excel files no type. */
export const DOCUMENT_ACCEPT = [
  ...DOCUMENT_FILE_RULES.contentTypes,
  '.pdf',
  '.docx',
  '.xlsx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
].join(',');

interface Row {
  key: number;
  file: File;
  title: string;
  state: 'waiting' | 'sending' | 'done' | 'failed';
  error: string | null;
  /** The same file is already in this library. */
  same: DocumentSummaryDto | null;
  saved: { id: string; reference: string } | null;
}

/** US-075: one form for up to ten files; each becomes its own document. */
export function UploadDialog({
  library,
  options,
  folderId,
  onClose,
}: {
  library: Library;
  options: DocumentOptionsDto;
  folderId: string | null;
  /** `added`: how many documents there are now that weren't before. */
  onClose: (added: number) => void;
}) {
  const t = useTranslations('documents.upload');
  const td = useTranslations('documents');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const pick = useLocalized();
  const size = useFileSize();
  const ids = useId();
  const nextKey = useRef(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [folder, setFolder] = useState(folderId);
  const [ownNumber, setOwnNumber] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [expiresOn, setExpiresOn] = useState('');
  const [access, setAccess] = useState(OPEN_ACCESS);
  const [accessOptions, setAccessOptions] = useState<DocumentAccessOptionsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { manage } = options.access;
  const done = rows.filter((row) => row.state === 'done').length;
  const open = rows.filter((row) => row.state !== 'done');
  useUnsavedChanges(sending || open.length > 0);

  useEffect(() => {
    if (!manage || access.access !== 'restricted' || accessOptions) return;
    documentsService
      .accessOptions(library, null)
      .then(setAccessOptions, (failure: unknown) => setError(errorMessage(failure)));
  }, [manage, access.access, accessOptions, library, errorMessage]);
  useEffect(() => {
    if (!sending) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [sending]);

  const change = (key: number, next: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...next } : row)));

  const addFiles = (files: readonly File[]) => {
    setError(null);
    const room = DOCUMENT_LIMITS.filesPerUpload - rows.length;
    if (files.length > room) setError(t('tooMany', { max: DOCUMENT_LIMITS.filesPerUpload }));
    const added = files.slice(0, Math.max(0, room)).map((file): Row => {
      nextKey.current += 1;
      const tooLarge = file.size > DOCUMENT_FILE_RULES.maxBytes;
      return {
        key: nextKey.current,
        file,
        title: titleFromFileName(file.name),
        state: tooLarge ? 'failed' : 'waiting',
        error: tooLarge ? t('tooLarge', { max: DOCUMENT_FILE_RULES.maxBytes / 1024 / 1024 }) : null,
        same: null,
        saved: null,
      };
    });
    setRows((current) => [...current, ...added]);
    for (const row of added) {
      if (row.state === 'failed') continue;
      void (async () => {
        const checksum = await checksumOf(row.file);
        if (!checksum) return;
        const found = await documentsService.list(library, { checksum, limit: 1 }).catch(() => null);
        if (found?.items[0]) change(row.key, { same: found.items[0] });
      })();
    }
  };

  const problem = (): string | null => {
    if (open.length === 0) return t('noFile');
    if (open.some((row) => row.title.trim().length < DOCUMENT_LIMITS.titleMin)) return t('titleMissing');
    if (!categoryId) return t('categoryMissing');
    if (!expiryValid(expiresOn)) return td('expiry.checkDate');
    if (accessIncomplete(access)) return td('access.empty');
    return null;
  };

  const send = async (chosen: readonly Row[]) => {
    const found = problem();
    setError(found);
    if (found) return;
    setSending(true);
    let failed = 0;
    // One after another: a failed file keeps its reason, the others stay (US-075).
    for (const row of chosen) {
      if (row.file.size > DOCUMENT_FILE_RULES.maxBytes) {
        failed += 1;
        continue;
      }
      change(row.key, { state: 'sending', error: null });
      try {
        const saved = await documentsService.create(library, row.file, {
          title: row.title,
          categoryId,
          folderId: folder,
          ownNumber: rows.length === 1 ? ownNumber : null,
          description,
          tags,
          expiresOn: expiresOn || null,
          ...access,
        });
        change(row.key, { state: 'done', saved: { id: saved.id, reference: saved.reference } });
      } catch (failure) {
        failed += 1;
        change(row.key, { state: 'failed', error: errorMessage(failure) });
      }
    }
    setSending(false);
    if (failed === 0 && chosen.length === open.length) onClose(rows.length);
  };

  const close = () => {
    if (sending) setLeaving(true);
    else onClose(done);
  };
  const current = rows.findIndex((row) => row.state === 'sending');

  return (
    <PanelDialog
      title={t('title')}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {done > 0 && !sending ? td('close') : tc('cancel')}
          </Button>
          <Button disabled={sending || open.length === 0} onClick={() => void send(open)}>
            {sending ? <Spinner /> : null}
            {t('submit', { count: open.length })}
          </Button>
        </>
      }
    >
      <p role="status" className={sending ? '' : 'sr-only'}>
        {sending ? t('progress', { current: current + 1, total: rows.length }) : null}
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <label
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (!sending) addFiles([...event.dataTransfer.files]);
        }}
        className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border p-4 text-center focus-within:outline-2 hover:bg-muted"
      >
        <Upload aria-hidden className="size-6 text-muted-foreground" />
        <span className="font-medium">{rows.length > 0 ? t('addMore') : t('choose')}</span>
        <span className="text-sm text-muted-foreground">
          {t('rules', {
            size: DOCUMENT_FILE_RULES.maxBytes / 1024 / 1024,
            count: DOCUMENT_LIMITS.filesPerUpload,
          })}
        </span>
        <input
          type="file"
          multiple
          accept={DOCUMENT_ACCEPT}
          disabled={sending}
          className="sr-only"
          onChange={(event) => {
            addFiles([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
      </label>
      {rows.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-col gap-2 rounded-xl border border-border p-3">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                  <bdi className="break-all">{row.file.name}</bdi> · <bdi>{size(row.file.size)}</bdi>
                </span>
                {row.state === 'sending' ? <Spinner /> : null}
                {row.state !== 'done' && !sending ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('removeFile', { name: row.file.name })}
                    onClick={() => setRows((all) => all.filter((item) => item.key !== row.key))}
                  >
                    <X aria-hidden className="size-5" />
                  </Button>
                ) : null}
              </span>
              {row.saved ? (
                <span className="flex items-center gap-2 text-sm">
                  <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
                  <Link href={documentHref(library, row.saved.id)} className="text-primary underline">
                    <bdi dir="ltr">{row.saved.reference}</bdi> · <bdi>{row.title}</bdi>
                  </Link>
                </span>
              ) : (
                <FormField id={`${ids}-title-${String(row.key)}`} label={td('fields.title')} required>
                  <Input
                    id={`${ids}-title-${String(row.key)}`}
                    dir="auto"
                    value={row.title}
                    disabled={sending}
                    maxLength={DOCUMENT_LIMITS.titleMax}
                    onChange={(event) => change(row.key, { title: event.target.value })}
                  />
                </FormField>
              )}
              {row.same && row.state !== 'done' ? (
                <Alert tone="warning">
                  {t.rich('same', {
                    document: () => (
                      <Link
                        href={documentHref(library, row.same?.id ?? '')}
                        target="_blank"
                        className="underline"
                      >
                        <bdi dir="ltr">{row.same?.reference}</bdi> <bdi>{row.same?.title}</bdi>
                      </Link>
                    ),
                  })}
                </Alert>
              ) : null}
              {row.error ? (
                <span className="flex flex-wrap items-center gap-2 text-sm text-danger" role="alert">
                  <CircleAlert aria-hidden className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1">{row.error}</span>
                  {row.file.size <= DOCUMENT_FILE_RULES.maxBytes ? (
                    <Button variant="secondary" size="sm" disabled={sending} onClick={() => void send([row])}>
                      {tc('retry')}
                    </Button>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <FormField id={`${ids}-category`} label={td('fields.category')} required>
        <Select
          id={`${ids}-category`}
          value={categoryId}
          disabled={sending}
          onChange={(event) => setCategoryId(event.target.value)}
        >
          <option value="">{td('chooseCategory')}</option>
          {options.categories.map((category) => (
            <option key={category.id} value={category.id}>
              {pick({ en: category.nameEn, ar: category.nameAr })}
            </option>
          ))}
        </Select>
      </FormField>
      {options.folders.length > 0 ? (
        <FormField id={`${ids}-folder`} label={td('fields.folder')}>
          <FolderSelect id={`${ids}-folder`} folders={options.folders} value={folder} onChange={setFolder} />
        </FormField>
      ) : null}
      {rows.length <= 1 ? (
        <FormField id={`${ids}-number`} label={td('fields.ownNumber')}>
          <Input
            id={`${ids}-number`}
            dir="auto"
            value={ownNumber}
            maxLength={DOCUMENT_LIMITS.ownNumberMax}
            onChange={(event) => setOwnNumber(event.target.value)}
          />
        </FormField>
      ) : null}
      <FormField id={`${ids}-description`} label={td('fields.description')}>
        <Textarea
          id={`${ids}-description`}
          dir="auto"
          rows={3}
          value={description}
          maxLength={DOCUMENT_LIMITS.descriptionMax}
          onChange={(event) => setDescription(event.target.value)}
        />
      </FormField>
      <ExpiryField value={expiresOn} disabled={sending} onChange={setExpiresOn} />
      <TagsField tags={tags} onChange={setTags} suggestions={options.tags} />
      {manage ? <AccessFields choice={access} onChange={setAccess} options={accessOptions} /> : null}
      <ConfirmDialog
        open={leaving}
        title={t('leaveTitle')}
        body={t('leaveBody')}
        confirmLabel={t('leave')}
        cancelLabel={t('stay')}
        tone="danger"
        onCancel={() => setLeaving(false)}
        onConfirm={() => onClose(done)}
      />
    </PanelDialog>
  );
}
