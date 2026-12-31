'use client';

import {
  DOCUMENT_EXPIRY_MODES,
  type DocumentAccessOptionsDto,
  type DocumentExpiryMode,
  type DocumentDto,
  DOCUMENT_LIMITS,
  type DocumentOptionsDto,
  documentRecoveryEnds,
  type DocumentVersionDto,
} from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { FileButton } from '@/modules/equipment/equipment-ui';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { type AccessChoice, AccessFields, accessIncomplete, ExpiryField, expiryValid, FolderSelect, TagsField } from './document-ui';
import { DOCUMENT_ACCEPT } from './document-upload';
import { documentsService } from './documents.service';

interface DialogProps {
  document: DocumentDto;
  onClose: () => void;
  onSaved: (document: DocumentDto) => void;
}

/** US-075: everything but the file. */
export function EditDocumentDialog({ document, onClose, onSaved }: DialogProps) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const pick = useLocalized();
  const ids = useId();
  const [options, setOptions] = useState<DocumentOptionsDto | null>(null);
  const [title, setTitle] = useState(document.title);
  const [categoryId, setCategoryId] = useState(document.category.id);
  const [folder, setFolder] = useState(document.folder?.id ?? null);
  const [ownNumber, setOwnNumber] = useState(document.ownNumber ?? '');
  const [description, setDescription] = useState(document.description ?? '');
  const [tags, setTags] = useState(document.tags);
  const [expiresOn, setExpiresOn] = useState(document.expiresOn ?? '');
  const { error, saving, setError, run } = useSave();
  useEffect(() => {
    documentsService
      .options(document.projectId)
      .then(setOptions, (failure: unknown) => setError(errorMessage(failure)));
  }, [document.projectId, errorMessage, setError]);
  const categories = options?.categories ?? [];
  return (
    <FormDialog
      open
      title={t('edit')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (title.trim().length < DOCUMENT_LIMITS.titleMin) {
          setError(t('upload.titleMissing'));
          return;
        }
        if (!expiryValid(expiresOn)) {
          setError(t('expiry.checkDate'));
          return;
        }
        run(
          documentsService.update(document.projectId, document.id, {
            version: document.version,
            title,
            // Left out when unchanged, so a retired category stays on its documents.
            ...(categoryId === document.category.id ? {} : { categoryId }),
            ...(folder === (document.folder?.id ?? null) ? {} : { folderId: folder }),
            ownNumber,
            description,
            tags,
            expiresOn: expiresOn || null,
          }),
          onSaved,
        );
      }}
    >
      <FormField id={`${ids}-title`} label={t('fields.title')} required>
        <Input
          id={`${ids}-title`}
          dir="auto"
          value={title}
          maxLength={DOCUMENT_LIMITS.titleMax}
          onChange={(event) => setTitle(event.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-category`} label={t('fields.category')} required>
        <Select
          id={`${ids}-category`}
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
        >
          {categories.some((category) => category.id === document.category.id) ? null : (
            <option value={document.category.id}>
              {pick({ en: document.category.nameEn, ar: document.category.nameAr })}
            </option>
          )}
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {pick({ en: category.nameEn, ar: category.nameAr })}
            </option>
          ))}
        </Select>
      </FormField>
      {options && options.folders.length > 0 ? (
        <FormField id={`${ids}-folder`} label={t('fields.folder')}>
          <FolderSelect id={`${ids}-folder`} folders={options.folders} value={folder} onChange={setFolder} />
        </FormField>
      ) : null}
      <FormField id={`${ids}-number`} label={t('fields.ownNumber')}>
        <Input
          id={`${ids}-number`}
          dir="auto"
          value={ownNumber}
          maxLength={DOCUMENT_LIMITS.ownNumberMax}
          onChange={(event) => setOwnNumber(event.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-description`} label={t('fields.description')}>
        <Textarea
          id={`${ids}-description`}
          dir="auto"
          rows={3}
          value={description}
          maxLength={DOCUMENT_LIMITS.descriptionMax}
          onChange={(event) => setDescription(event.target.value)}
        />
      </FormField>
      <ExpiryField value={expiresOn} onChange={setExpiresOn} />
      <TagsField tags={tags} onChange={setTags} suggestions={options?.tags ?? []} />
    </FormDialog>
  );
}

/** US-111: a new file, or the file of an old version again. */
export function NewVersionDialog({
  document,
  reuse,
  onClose,
  onSaved,
}: DialogProps & { reuse: DocumentVersionDto | null }) {
  const t = useTranslations('documents.versions');
  const tc = useTranslations('common');
  const ids = useId();
  const te = useTranslations('documents.expiry');
  const { calendarDate } = useDateFormat();
  const [file, setFile] = useState<File | null>(null);
  // US-074: with a date on the document, somebody has to say what holds for the new version.
  const [mode, setMode] = useState<DocumentExpiryMode | null>(null);
  const [expiresOn, setExpiresOn] = useState('');
  const [note, setNote] = useState('');
  const { error, saving, setError, run } = useSave();
  const submit = () => {
    const text = note.trim();
    if (!reuse && !file) {
      setError(t('fileMissing'));
      return;
    }
    if (reuse ? text.length > 0 && text.length < DOCUMENT_LIMITS.noteMin : text.length < DOCUMENT_LIMITS.noteMin) {
      setError(t('noteMissing', { min: DOCUMENT_LIMITS.noteMin }));
      return;
    }
    if (document.expiresOn && !mode) {
      setError(te('choose'));
      return;
    }
    if (mode === 'set' && !expiresOn) {
      setError(te('missing'));
      return;
    }
    if (!expiryValid(expiresOn)) {
      setError(te('checkDate'));
      return;
    }
    const expiry =
      mode === 'keep' || mode === 'none'
        ? { mode }
        : expiresOn
          ? { mode: 'set' as const, on: expiresOn }
          : undefined;
    if (reuse)
      run(
        documentsService.reuseVersion(document.projectId, document.id, {
          version: document.version,
          reuse: reuse.id,
          note: text || null,
          ...(expiry ? { expiry } : {}),
        }),
        onSaved,
      );
    else if (file)
      run(
        documentsService.addVersion(document.projectId, document.id, file, {
          version: document.version,
          note: text,
          ...(expiry ? { expiry } : {}),
        }),
        onSaved,
      );
  };
  return (
    <FormDialog
      open
      title={reuse ? t('reuseTitle', { number: reuse.number }) : t('new')}
      error={error}
      saving={saving}
      submitLabel={reuse ? t('reuse') : t('add')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      {reuse ? (
        <p>{t('reuseBody', { number: reuse.number, next: document.versionNumber + 1 })}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <FileButton
            label={file ? t('changeFile') : t('chooseFile')}
            accept={DOCUMENT_ACCEPT}
            onFile={setFile}
            disabled={saving}
          />
          {file ? <bdi className="break-all text-sm text-muted-foreground">{file.name}</bdi> : null}
        </div>
      )}
      {document.expiresOn ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">{te('field')}</legend>
          {DOCUMENT_EXPIRY_MODES.map((option) => (
            <label key={option} className="flex min-h-12 items-center gap-3">
              <input
                type="radio"
                name={`${ids}-expiry`}
                checked={mode === option}
                onChange={() => setMode(option)}
                className="size-5 accent-primary"
              />
              {te(`modes.${option}`, { date: calendarDate(document.expiresOn) })}
            </label>
          ))}
        </fieldset>
      ) : null}
      {!document.expiresOn || mode === 'set' ? (
        <ExpiryField value={expiresOn} onChange={setExpiresOn} required={mode === 'set'} />
      ) : null}
      <FormField id={`${ids}-note`} label={reuse ? t('noteOptional') : t('note')} required={!reuse}>
        <Textarea
          id={`${ids}-note`}
          dir="auto"
          rows={3}
          value={note}
          maxLength={DOCUMENT_LIMITS.noteMax}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

/** US-112: who can see this document, every version of it. */
export function AccessDialog({ document, onClose, onSaved }: DialogProps) {
  const t = useTranslations('documents.access');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const known = document.restriction?.people ?? [];
  const [options, setOptions] = useState<DocumentAccessOptionsDto | null>(null);
  const [choice, setChoice] = useState<AccessChoice>({
    access: document.access,
    roles: document.restriction?.roles ?? [],
    userIds: known.map((person) => person.id),
    managersOnly:
      document.access === 'restricted' &&
      (document.restriction?.roles.length ?? 0) === 0 &&
      known.length === 0,
  });
  const [incomplete, setIncomplete] = useState(false);
  const { error, saving, setError, run } = useSave();
  useEffect(() => {
    documentsService
      .accessOptions(document.projectId, document.id)
      .then(setOptions, (failure: unknown) => setError(errorMessage(failure)));
  }, [document.projectId, document.id, errorMessage, setError]);
  return (
    <FormDialog
      open
      title={t('title')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        // Next to the buttons: the top of this long form is out of sight.
        setIncomplete(accessIncomplete(choice));
        if (accessIncomplete(choice)) return;
        run(
          documentsService.setAccess(document.projectId, document.id, {
            version: document.version,
            ...choice,
            ...(choice.access === 'open' ? { roles: [], userIds: [], managersOnly: false } : {}),
          }),
          onSaved,
        );
      }}
    >
      {options ? <AccessFields choice={choice} onChange={setChoice} options={options} known={known} /> : <Spinner />}
      <p className="text-sm text-muted-foreground">{t('allVersions')}</p>
      {incomplete && accessIncomplete(choice) ? <Alert tone="danger">{t('empty')}</Alert> : null}
    </FormDialog>
  );
}

/** US-112: with a reason; the confirmation says until when it can be restored. */
export function DeleteDocumentDialog({
  document,
  onClose,
  onDeleted,
}: {
  document: DocumentDto;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('documents.delete');
  const tc = useTranslations('common');
  const { date } = useDateFormat();
  const ids = useId();
  const [until] = useState(() => documentRecoveryEnds(Date.now()));
  const [reason, setReason] = useState('');
  const { error, saving, setError, run } = useSave();
  return (
    <FormDialog
      open
      title={t('title', { ref: document.reference })}
      error={error}
      saving={saving}
      submitLabel={t('submit')}
      cancelLabel={tc('cancel')}
      tone="danger"
      onClose={onClose}
      onSubmit={() => {
        if (reason.trim().length < DOCUMENT_LIMITS.reasonMin) {
          setError(t('reasonMissing', { min: DOCUMENT_LIMITS.reasonMin }));
          return;
        }
        run(
          documentsService.remove(document.projectId, document.id, document.version, reason),
          onDeleted,
        );
      }}
    >
      <Alert tone="warning">{t('body', { date: `\u2066${date(until)}\u2069` })}</Alert>
      <FormField id={`${ids}-reason`} label={t('reason')} required>
        <Textarea
          id={`${ids}-reason`}
          dir="auto"
          rows={3}
          value={reason}
          maxLength={DOCUMENT_LIMITS.reasonMax}
          onChange={(event) => setReason(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
