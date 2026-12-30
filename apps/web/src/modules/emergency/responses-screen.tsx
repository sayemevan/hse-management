'use client';

import {
  EMERGENCY_LIMITS,
  type ProjectContactDto,
  RESPONSE_STATUSES,
  RESPONSE_TYPES,
  type ResponsePageDto,
  type ResponseType,
} from '@hse/shared';
import { Siren } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { cn } from '@/utils/cn';

import { BackTo, CallList, ResponseCard } from './emergency-ui';
import { contactsService, responsesService } from './emergency.service';

/** US-110: the logs, and starting one (`?new=true`). */
export function ResponsesScreen() {
  const t = useTranslations('emergency.responses');
  const te = useTranslations('emergency');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { project } = useCurrentProject();
  const status = params.get('status') ?? '';
  const [more, setMore] = useState<{ status: string; pages: ResponsePageDto[] }>({ status: '', pages: [] });
  const starting = params.get('new') === 'true' && !readOnly;
  const loaded = useLoad(
    useCallback(() => responsesService.list(project.id, { status }), [project.id, status]),
    `${project.id}?${status}`,
  );
  const first = loaded.status === 'ready' ? loaded.value : null;
  const items = first ? [first, ...(more.status === status ? more.pages : [])].flatMap((p) => p.items) : [];
  if (starting)
    return (
      <StartResponse
        projectId={project.id}
        onCancel={() => router.replace(pathname)}
        onStarted={(id) => router.replace(`${pathname}/${id}`)}
      />
    );
  return (
    <div className="flex flex-col gap-4">
      <BackTo href={`/projects/${project.id}/emergency`}>{te('back')}</BackTo>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        {first?.canStart && !readOnly ? (
          <Button variant="danger" onClick={() => router.push(`${pathname}?new=true`)}>
            <Siren aria-hidden className="size-5" />
            {t('start')}
          </Button>
        ) : null}
      </div>
      <div role="group" aria-label={t('show')} className="flex flex-wrap gap-2">
        {(['', ...RESPONSE_STATUSES] as const).map((value) => (
          <Button
            key={value}
            size="sm"
            variant={status === value ? 'primary' : 'secondary'}
            aria-pressed={status === value}
            onClick={() => router.replace(value ? `${pathname}?status=${value}` : pathname)}
          >
            {value ? t(`status.${value}`) : t('all')}
          </Button>
        ))}
      </div>
      {loaded.status === 'error' ? <Alert tone="danger">{errorMessage(loaded.error)}</Alert> : null}
      {loaded.status === 'loading' ? <Spinner /> : null}
      {first && items.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      <ul className="grid gap-3 lg:grid-cols-2">
        {items.map((item) => (
          <li key={item.id}>
            <ResponseCard item={item} projectId={project.id} />
          </li>
        ))}
      </ul>
      {first && items.length < first.total ? (
        <Button
          variant="secondary"
          onClick={() => {
            void responsesService.list(project.id, { status, offset: items.length }).then(
              (page) =>
                setMore((m) => ({ status, pages: m.status === status ? [...m.pages, page] : [page] })),
              () => undefined,
            );
          }}
        >
          {te('more')}
        </Button>
      ) : null}
    </div>
  );
}

/** As little as possible: the alarm and the call come first, then a type and a title. */
function StartResponse({
  projectId,
  onCancel,
  onStarted,
}: {
  projectId: string;
  onCancel: () => void;
  onStarted: (id: string) => void;
}) {
  const t = useTranslations('emergency.responses');
  const tc = useTranslations('common');
  const id = useId();
  const { error, saving, setError, run } = useSave();
  const [contacts, setContacts] = useState<ProjectContactDto[]>([]);
  const [type, setType] = useState<ResponseType | null>(null);
  const [title, setTitle] = useState('');
  useEffect(() => {
    contactsService.list(projectId).then(
      (items) => setContacts(items.filter((c) => c.group === 'external')),
      () => undefined,
    );
  }, [projectId]);
  return (
    <form
      noValidate
      className="flex max-w-3xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!type || title.trim().length < EMERGENCY_LIMITS.titleMin) {
          setError(t('startMissing'));
          return;
        }
        run(responsesService.start(projectId, { type, title: title.trim() }), (log) => onStarted(log.id));
      }}
    >
      <h2 className="text-xl font-semibold">{t('start')}</h2>
      <Alert tone="danger" className="text-base font-semibold">
        {t('callFirst')}
      </Alert>
      {contacts.length > 0 ? <CallList contacts={contacts} /> : null}
      <div role="radiogroup" aria-label={t('typeLabel')} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {RESPONSE_TYPES.map((x) => (
          <button
            key={x}
            type="button"
            role="radio"
            aria-checked={type === x}
            onClick={() => setType(x)}
            className={cn(
              'min-h-14 rounded-xl border px-3 font-semibold',
              type === x ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
            )}
          >
            {t(`type.${x}`)}
          </button>
        ))}
      </div>
      <FormField id={id} label={t('titleLabel')} required>
        <Input id={id} value={title} maxLength={EMERGENCY_LIMITS.titleMax} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" disabled={saving}>
          {t('startNow')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {tc('cancel')}
        </Button>
      </div>
    </form>
  );
}
