'use client';

import {
  EMERGENCY_LIMITS,
  RESPONSE_ENTRY_KINDS,
  type ResponseDto,
  type ResponseEntryDto,
  type ResponseEntryKind,
  type ResponseEntryRequest,
} from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { FormDialog } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { fromLocalInput, toLocalInput } from './emergency-ui';
import { responsesService } from './emergency.service';

/** Entries by id; one is struck through as soon as any other corrects it. */
export function mergeEntries(
  current: readonly ResponseEntryDto[],
  incoming: readonly ResponseEntryDto[],
): ResponseEntryDto[] {
  const all = new Map([...current, ...incoming].map((e) => [e.id, e]));
  const corrected = new Set([...all.values()].flatMap((e) => (e.correctsId ? [e.correctsId] : [])));
  return [...all.values()]
    .map((e) => ({ ...e, corrected: e.corrected || corrected.has(e.id) }))
    .sort((a, b) => a.happenedAt - b.happenedAt || a.writtenAt - b.writtenAt);
}

const QUICK = RESPONSE_ENTRY_KINDS.filter((kind) => kind !== 'note');

/** US-110: seven one-tap buttons, a note, and the log, refreshed every 20 seconds while open. */
export function ResponseEntries({
  log,
  projectId,
  canWrite,
}: {
  log: ResponseDto;
  projectId: string;
  canWrite: boolean;
}) {
  const t = useTranslations('emergency.responses');
  const { dateTime } = useDateFormat();
  const ids = useId();
  const [entries, setEntries] = useState(log.entries);
  const [text, setText] = useState('');
  const [when, setWhen] = useState('');
  // Sent but not saved: kept with its id, so trying again never adds it twice.
  const [failed, setFailed] = useState<(ResponseEntryRequest & { tappedAt: number })[]>([]);
  const [sending, setSending] = useState(false);
  const [correcting, setCorrecting] = useState<ResponseEntryDto | null>(null);
  const merge = useCallback(
    (incoming: ResponseEntryDto[]) => setEntries((current) => mergeEntries(current, incoming)),
    [],
  );
  const last = Math.max(0, ...entries.map((e) => e.writtenAt));
  useEffect(() => {
    if (log.status !== 'open') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      responsesService.entries(projectId, log.id, last).then(merge, () => undefined);
    }, EMERGENCY_LIMITS.refreshMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [projectId, log.id, log.status, last, merge]);

  const send = (entry: ResponseEntryRequest & { tappedAt: number }, retry = false) => {
    const { tappedAt, ...body } = entry;
    setSending(true);
    setFailed((all) => all.filter((f) => f.id !== entry.id));
    return responsesService
      .addEntry(projectId, log.id, {
        ...body,
        // Tried again later: it still happened when it was tapped.
        ...(retry && body.happenedAt === undefined ? { happenedAt: tappedAt } : {}),
      })
      .then(
        (items) => {
          merge(items);
          return true;
        },
        () => {
          setFailed((all) => [...all, entry]);
          return false;
        },
      )
      .finally(() => setSending(false));
  };
  const tap = (kind: ResponseEntryKind) =>
    void send({ id: crypto.randomUUID(), kind, tappedAt: Date.now() });
  const write = () => {
    const happenedAt = fromLocalInput(when);
    const entry = {
      id: crypto.randomUUID(),
      kind: 'note' as const,
      text: text.trim(),
      ...(happenedAt === null ? {} : { happenedAt }),
      tappedAt: Date.now(),
    };
    setText('');
    setWhen('');
    void send(entry);
  };

  return (
    <section className="flex flex-col gap-4">
      {canWrite ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {QUICK.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => tap(kind)}
                className="min-h-14 rounded-xl border border-border bg-background px-3 font-semibold hover:bg-muted"
              >
                {t(`entry.${kind}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <FormField
              id={`${ids}-note`}
              label={t('noteLabel')}
              hint={<p className="text-sm text-muted-foreground">{t('noNames')}</p>}
            >
              <Textarea
                id={`${ids}-note`}
                rows={2}
                value={text}
                maxLength={EMERGENCY_LIMITS.entryMax}
                onChange={(e) => setText(e.target.value)}
              />
            </FormField>
            <div className="flex flex-wrap items-end gap-2">
              <FormField id={`${ids}-when`} label={t('entryTime')}>
                <Input
                  id={`${ids}-when`}
                  type="datetime-local"
                  dir="ltr"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
              </FormField>
              <Button disabled={!text.trim() || sending} onClick={write}>
                {t('addEntry')}
              </Button>
            </div>
          </div>
        </>
      ) : null}
      {failed.map((entry) => (
        <Alert key={entry.id} tone="danger">
          <p className="font-semibold">{t('notSaved')}</p>
          <p>{[t(`entry.${entry.kind}`), entry.text].filter(Boolean).join(' · ')}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="secondary" disabled={sending} onClick={() => void send(entry, true)}>
              {t('tryAgain')}
            </Button>
            {entry.kind === 'note' ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setText(entry.text ?? '');
                  setWhen(toLocalInput(entry.happenedAt ?? entry.tappedAt));
                  setFailed((all) => all.filter((f) => f.id !== entry.id));
                }}
              >
                {t('changeText')}
              </Button>
            ) : null}
          </div>
        </Alert>
      ))}
      <h3 className="text-lg font-semibold">{t('log')}</h3>
      {entries.length === 0 ? <p className="text-muted-foreground">{t('noEntries')}</p> : null}
      <ol className="flex flex-col divide-y divide-border rounded-xl border border-border">
        {(log.status === 'open' ? [...entries].reverse() : entries).map((entry) => (
          <li key={entry.id} className="flex flex-col gap-1 p-3">
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <span className={cn('font-semibold', entry.corrected && 'line-through')}>
                {t(`entry.${entry.kind}`)}
              </span>
              <bdi dir="ltr" className="text-sm tabular-nums">
                {dateTime(entry.happenedAt)}
              </bdi>
            </span>
            {entry.text ? (
              <p className={cn('whitespace-pre-line', entry.corrected && 'line-through')}>
                <bdi>{entry.text}</bdi>
              </p>
            ) : null}
            <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
              {entry.by ? <bdi>{entry.by.name}</bdi> : null}
              {entry.writtenAt - entry.happenedAt > EMERGENCY_LIMITS.lateEntryMs ? (
                <span>· {t('writtenAt', { time: dateTime(entry.writtenAt) })}</span>
              ) : null}
              {entry.corrected ? <span className="font-medium">· {t('corrected')}</span> : null}
              {entry.correctsId ? <span>· {t('correction')}</span> : null}
              {canWrite && !entry.corrected ? (
                <Button variant="link" size="sm" className="px-1" onClick={() => setCorrecting(entry)}>
                  {t('correct')}
                </Button>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
      {correcting ? (
        <CorrectDialog
          entry={correcting}
          logId={log.id}
          projectId={projectId}
          onClose={() => setCorrecting(null)}
          onSaved={(items) => {
            merge(items);
            setCorrecting(null);
          }}
        />
      ) : null}
    </section>
  );
}

function CorrectDialog({
  entry,
  logId,
  projectId,
  onClose,
  onSaved,
}: {
  entry: ResponseEntryDto;
  logId: string;
  projectId: string;
  onClose: () => void;
  onSaved: (items: ResponseEntryDto[]) => void;
}) {
  const t = useTranslations('emergency.responses');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<ResponseEntryKind>(entry.kind);
  const [text, setText] = useState(entry.text ?? '');
  const [when, setWhen] = useState(toLocalInput(entry.happenedAt));
  return (
    <FormDialog
      open
      title={t('correct')}
      error={error}
      saving={saving}
      submitLabel={t('correct')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const happenedAt =
          when === toLocalInput(entry.happenedAt) ? entry.happenedAt : fromLocalInput(when);
        if (happenedAt === null || (kind === 'note' && !text.trim())) {
          setError(t('entryMissing'));
          return;
        }
        run(
          responsesService.addEntry(projectId, logId, {
            id,
            kind,
            text: text.trim() || null,
            happenedAt,
            correctsId: entry.id,
          }),
          onSaved,
        );
      }}
    >
      <p>{t('correctBody')}</p>
      <FormField id={`${ids}-kind`} label={t('entryKind')}>
        <Select id={`${ids}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ResponseEntryKind)}>
          {RESPONSE_ENTRY_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`entry.${k}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-when`} label={t('entryTimeRequired')} required>
        <Input
          id={`${ids}-when`}
          type="datetime-local"
          dir="ltr"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-text`} label={t('noteLabel')} required={kind === 'note'}>
        <Textarea
          id={`${ids}-text`}
          rows={3}
          value={text}
          maxLength={EMERGENCY_LIMITS.entryMax}
          onChange={(e) => setText(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
