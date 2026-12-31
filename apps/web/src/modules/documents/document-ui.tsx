'use client';

import {
  type DocumentAccessOptionsDto,
  documentExpiryAllowed,
  type DocumentFileType,
  type DocumentFolderDto,
  type DocumentSummaryDto,
  documentDownloadName,
  DOCUMENT_LIMITS,
} from '@hse/shared';
import { FileSpreadsheet, FileText, Image as ImageIcon, Lock, X } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { SmallChip, useLocalized } from '@/modules/inspections/inspection-ui';
import { ExpiryBadge, todayIso } from '@/modules/workforce/workforce-ui';

import { documentHref, documentsService, type Library } from './documents.service';

const FILE_ICONS: Record<DocumentFileType, typeof FileText> = {
  pdf: FileText,
  word: FileText,
  excel: FileSpreadsheet,
  image: ImageIcon,
};

export function FileIcon({ type, className }: { type: DocumentFileType; className?: string }) {
  const Icon = FILE_ICONS[type];
  return <Icon aria-hidden className={className ?? 'size-6 shrink-0 text-muted-foreground'} />;
}

/** "2.4 MB": Western digits (O-10). */
export function useFileSize(): (bytes: number) => string {
  const t = useTranslations('documents');
  const locale = useLocale().startsWith('ar') ? 'ar' : 'en';
  return useCallback(
    (bytes) => {
      const big = bytes >= 1024 * 1024;
      const value = new Intl.NumberFormat(`${locale}-u-nu-latn`, {
        maximumFractionDigits: big ? 1 : 0,
      }).format(big ? bytes / 1024 / 1024 : Math.max(1, bytes / 1024));
      return t(big ? 'sizeMb' : 'sizeKb', { value });
    },
    [t, locale],
  );
}

export function RestrictedChip() {
  const t = useTranslations('documents');
  return <SmallChip icon={Lock}>{t('restricted')}</SmallChip>;
}

/** The person's name, or "former user". */
export function usePerson(): (person: { name: string } | null) => string {
  const t = useTranslations('documents');
  return useCallback((person) => person?.name ?? t('formerUser'), [t]);
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Saves a version with the name that says which one it is (US-078). */
export async function saveDocument(
  library: Library,
  document: { id: string; reference: string; title: string },
  version: { id: string; number: number },
): Promise<void> {
  const blob = await documentsService.content(library, document.id, version.id, true);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = documentDownloadName(
    document.reference,
    document.title,
    version.number,
    `file.${EXTENSIONS[blob.type] ?? 'pdf'}`,
  );
  window.document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function DocumentCard({
  item,
  library,
  showFolder,
  selection,
  menu,
}: {
  item: DocumentSummaryDto;
  library: Library;
  /** With a search or filter the list covers all folders (US-075). */
  showFolder: boolean;
  selection?: { checked: boolean; onChange: (checked: boolean) => void } | undefined;
  menu?: ReactNode;
}) {
  const t = useTranslations('documents');
  const pick = useLocalized();
  const person = usePerson();
  const size = useFileSize();
  const { date } = useDateFormat();
  return (
    <li className="flex items-start gap-1 rounded-xl border border-border bg-background p-2">
      {selection ? (
        <span className="self-center ps-2">
          <input
            type="checkbox"
            aria-label={t('select', { title: item.title })}
            checked={selection.checked}
            onChange={(event) => selection.onChange(event.target.checked)}
            className="size-6 accent-primary"
          />
        </span>
      ) : null}
      <Link
        href={documentHref(library, item.id)}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2 hover:bg-muted"
      >
        <FileIcon type={item.fileType} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <bdi dir="ltr" className="font-mono">
              {item.reference}
            </bdi>
            {item.ownNumber ? <bdi>{item.ownNumber}</bdi> : null}
            {item.access === 'restricted' ? <RestrictedChip /> : null}
            {item.expiresOn ? (
              <ExpiryBadge state={item.expiryState} expiresOn={item.expiresOn} />
            ) : null}
          </span>
          <bdi className="break-words font-medium">{item.title}</bdi>
          <span className="text-sm text-muted-foreground">
            {pick({ en: item.category.nameEn, ar: item.category.nameAr })} ·{' '}
            {t(`types.${item.fileType}`)} · <bdi>{size(item.sizeBytes)}</bdi> ·{' '}
            {t('versionNumber', { number: item.versionNumber })}
          </span>
          <span className="text-sm text-muted-foreground">
            {t.rich('byOn', {
              name: () => <bdi>{person(item.versionBy)}</bdi>,
              date: () => <bdi dir="ltr">{date(item.versionAt)}</bdi>,
            })}
            {showFolder ? (
              <>
                {' · '}
                {t('inFolder')} <bdi>{item.folder?.name ?? t('topLevel')}</bdi>
              </>
            ) : null}
          </span>
        </span>
      </Link>
      {menu}
    </li>
  );
}

/** US-074: complete, and not a wrong year; empty is fine. */
export const expiryValid = (value: string) => value === '' || documentExpiryAllowed(value);

/** The last day the document is valid; a date that has passed is allowed, with a warning. */
export function ExpiryField({
  value,
  onChange,
  required = false,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations('documents.expiry');
  const id = useId();
  const [today] = useState(todayIso);
  return (
    <FormField
      id={id}
      label={t('field')}
      required={required}
      hint={<p className="text-sm text-muted-foreground">{t('hint')}</p>}
    >
      <Input
        id={id}
        type="date"
        dir="ltr"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && expiryValid(value) && value < today ? (
        <p role="status" className="text-sm text-warning-foreground">
          {t('past')}
        </p>
      ) : null}
    </FormField>
  );
}

/** Folders with their path, in tree order. */
export function folderPaths(
  folders: readonly DocumentFolderDto[],
): { id: string; path: string; depth: number }[] {
  const below = (parentId: string | null, prefix: string, depth: number): ReturnType<typeof folderPaths> =>
    folders
      .filter((folder) => folder.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((folder) => {
        const path = prefix ? `${prefix} / ${folder.name}` : folder.name;
        return [{ id: folder.id, path, depth }, ...below(folder.id, path, depth + 1)];
      });
  return below(null, '', 1);
}

export function FolderSelect({
  id,
  folders,
  value,
  onChange,
  exclude,
}: {
  id: string;
  folders: readonly DocumentFolderDto[];
  value: string | null;
  onChange: (id: string | null) => void;
  exclude?: (folder: { id: string; depth: number }) => boolean;
}) {
  const t = useTranslations('documents');
  return (
    <Select id={id} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">{t('topLevel')}</option>
      {folderPaths(folders)
        .filter((folder) => !exclude?.(folder))
        .map((folder) => (
          <option key={folder.id} value={folder.id}>
            {folder.path}
          </option>
        ))}
    </Select>
  );
}

/** US-075: up to ten tags; tags used before are suggested. */
export function TagsField({
  tags,
  onChange,
  suggestions,
}: {
  tags: readonly string[];
  onChange: (tags: string[]) => void;
  suggestions: readonly string[];
}) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const id = useId();
  const [text, setText] = useState('');
  const full = tags.length >= DOCUMENT_LIMITS.tagsMax;
  const add = () => {
    const tag = text.trim();
    if (tag.length < DOCUMENT_LIMITS.tagMin || full) return;
    if (!tags.some((known) => known.toLocaleLowerCase('en') === tag.toLocaleLowerCase('en')))
      onChange([...tags, tag]);
    setText('');
  };
  return (
    <FormField
      id={id}
      label={t('fields.tags')}
      hint={<p className="text-sm text-muted-foreground">{t('tagsHint', { max: DOCUMENT_LIMITS.tagsMax })}</p>}
    >
      {tags.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                aria-label={t('removeTag', { tag })}
                onClick={() => onChange(tags.filter((known) => known !== tag))}
                className="inline-flex min-h-10 items-center gap-2 rounded-full bg-muted px-3 text-sm hover:bg-border"
              >
                <bdi>{tag}</bdi>
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <Input
          id={id}
          dir="auto"
          list={`${id}-known`}
          value={text}
          disabled={full}
          maxLength={DOCUMENT_LIMITS.tagMax}
          onChange={(event) => setText(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            add();
          }}
        />
        <Button variant="secondary" disabled={full} onClick={add}>
          {tc('add')}
        </Button>
      </div>
      <datalist id={`${id}-known`}>
        {suggestions
          .filter((tag) => !tags.includes(tag))
          .map((tag) => (
            <option key={tag} value={tag} />
          ))}
      </datalist>
    </FormField>
  );
}

export interface AccessChoice {
  access: 'open' | 'restricted';
  roles: string[];
  userIds: string[];
  managersOnly: boolean;
}
export const OPEN_ACCESS: AccessChoice = {
  access: 'open',
  roles: [],
  userIds: [],
  managersOnly: false,
};
/** US-112 FR-3: restricted to nobody has to be said on purpose. */
export const accessIncomplete = (choice: AccessChoice) =>
  choice.access === 'restricted' &&
  choice.roles.length === 0 &&
  choice.userIds.length === 0 &&
  !choice.managersOnly;

/** Who can see this: everyone in the library, or roles and named people (O-316). */
export function AccessFields({
  choice,
  onChange,
  options,
  known = [],
}: {
  choice: AccessChoice;
  onChange: (choice: AccessChoice) => void;
  options: DocumentAccessOptionsDto | null;
  /** People already listed; one may have left the project. */
  known?: readonly { id: string; name: string; hasLibraryAccess: boolean }[];
}) {
  const t = useTranslations('documents.access');
  const roles = useTranslations('roles');
  const id = useId();
  const nameOf = (userId: string) =>
    options?.people.find((person) => person.id === userId)?.name ??
    known.find((person) => person.id === userId)?.name ??
    '…';
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-sm font-medium">{t('title')}</legend>
      {(['open', 'restricted'] as const).map((access) => (
        <label key={access} className="flex min-h-10 items-center gap-3">
          <input
            type="radio"
            name={`${id}-access`}
            checked={choice.access === access}
            onChange={() => onChange({ ...choice, access })}
            className="size-5 accent-primary"
          />
          {t(access)}
        </label>
      ))}
      {choice.access === 'restricted' ? (
        <div className="flex flex-col gap-4 border-s-2 border-border ps-4">
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium">{t('roles')}</legend>
            <div className="grid sm:grid-cols-2">
              {(options?.roles ?? []).map((role) => (
                <Checkbox
                  key={role}
                  id={`${id}-${role}`}
                  label={roles(role as 'worker')}
                  checked={choice.roles.includes(role)}
                  onChange={(event) =>
                    onChange({
                      ...choice,
                      managersOnly: false,
                      roles: event.target.checked
                        ? [...choice.roles, role]
                        : choice.roles.filter((item) => item !== role),
                    })
                  }
                />
              ))}
            </div>
          </fieldset>
          <FormField id={`${id}-people`} label={t('people')}>
            {choice.userIds.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {choice.userIds.map((userId) => {
                  const name = nameOf(userId);
                  const gone = known.some((person) => person.id === userId && !person.hasLibraryAccess);
                  return (
                    <li key={userId} className="flex items-center justify-between gap-2">
                      <span>
                        <bdi>{name}</bdi>
                        {gone ? (
                          <span className="ms-2 text-sm text-muted-foreground">{t('gone')}</span>
                        ) : null}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('removePerson', { name })}
                        onClick={() =>
                          onChange({ ...choice, userIds: choice.userIds.filter((item) => item !== userId) })
                        }
                      >
                        <X aria-hidden className="size-5" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <Select
              id={`${id}-people`}
              value=""
              disabled={choice.userIds.length >= DOCUMENT_LIMITS.accessPeopleMax}
              onChange={(event) => {
                if (event.target.value)
                  onChange({
                    ...choice,
                    managersOnly: false,
                    userIds: [...choice.userIds, event.target.value],
                  });
              }}
            >
              <option value="">{t('addPerson')}</option>
              {(options?.people ?? [])
                .filter((person) => !choice.userIds.includes(person.id))
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
            </Select>
          </FormField>
          {choice.roles.length === 0 && choice.userIds.length === 0 ? (
            <Checkbox
              id={`${id}-managers`}
              label={t('managersOnly')}
              checked={choice.managersOnly}
              onChange={(event) => onChange({ ...choice, managersOnly: event.target.checked })}
            />
          ) : null}
          <p className="text-sm text-muted-foreground">
            {t('always')}{' '}
            {options && options.managers.length > 0 ? <bdi>{options.managers.join(t('separator'))}</bdi> : null}
          </p>
        </div>
      ) : null}
    </fieldset>
  );
}
