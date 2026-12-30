'use client';

import {
  type AddParticipantsRequest,
  type DrillCrewDto,
  type DrillDto,
  type DrillParticipantDto,
  EMERGENCY_LIMITS,
  type RollCallResult,
} from '@hse/shared';
import { AlertTriangle, Check, CircleDashed, UserPlus, Users, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { PersonSelect } from '@/modules/actions/person-select';
import { useSave } from '@/modules/app/use-save';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { FormDialog } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { partId } from './emergency-ui';
import { drillsService } from './emergency.service';

type Adding = 'crew' | 'worker' | 'user' | 'visitor' | 'headcount';
const PAGE = 50;

/** US-109: for one hand on a phone — a counter that stays visible and large buttons per person. */
export function RollCall({
  drill,
  projectId,
  canRun,
  onChange,
}: {
  drill: DrillDto;
  projectId: string;
  canRun: boolean;
  onChange: (drill: DrillDto) => void;
}) {
  const t = useTranslations('emergency.rollCall');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { error, saving, setError, run } = useSave();
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [confirmRest, setConfirmRest] = useState(false);
  // Taps show at once and stay until the server has answered them.
  const [pending, setPending] = useState<Record<string, RollCallResult>>({});
  const people = drill.participants;
  if (people === null)
    return (
      <Card className="flex flex-col gap-2 p-4">
        <h3 className="text-lg font-semibold">{t('title')}</h3>
        <p>{t('counter', { tookPart: drill.tookPart, missing: drill.missing, open: drill.counts.notMarked })}</p>
        {drill.headcount > 0 ? <p>{t('headcount', { count: drill.headcount })}</p> : null}
      </Card>
    );
  const resultOf = (p: DrillParticipantDto) => pending[p.id] ?? p.result;
  const named = people.filter((p) => p.kind !== 'headcount');
  const groups = people.filter((p) => p.kind === 'headcount');
  const count = (result: RollCallResult) => named.filter((p) => resultOf(p) === result).length;
  const needle = search.trim().toLocaleLowerCase();
  const matching = named.filter(
    (p) =>
      (!onlyOpen || resultOf(p) === 'not_marked') &&
      (!needle ||
        [p.name, p.altName, p.employeeId, p.company].some((v) => v?.toLocaleLowerCase().includes(needle))),
  );
  const mark = (p: DrillParticipantDto, result: RollCallResult) => {
    setPending((all) => ({ ...all, [p.id]: result }));
    setError(null);
    drillsService
      .updateParticipant(projectId, drill.id, p.id, { result })
      .then(onChange, (failure: unknown) => setError(errorMessage(failure)))
      .finally(() =>
        setPending(({ [p.id]: latest, ...rest }) =>
          latest === undefined || latest === result ? rest : { ...rest, [p.id]: latest },
        ),
      );
  };
  const missing = count('missing');
  const open = count('not_marked');
  const full = named.length >= EMERGENCY_LIMITS.participantsMax;

  return (
    <Card id={partId('participants')} className="flex scroll-mt-32 flex-col gap-4 p-4">
      <h3 className="text-lg font-semibold">{t('title')}</h3>
      {error && !adding ? <Alert tone="danger">{error}</Alert> : null}
      {canRun ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={full} onClick={() => setAdding('crew')}>
            <Users aria-hidden className="size-5" />
            {t('loadCrew')}
          </Button>
          <Button variant="secondary" disabled={full} onClick={() => setAdding('worker')}>
            <UserPlus aria-hidden className="size-5" />
            {t('addWorker')}
          </Button>
          <Button variant="secondary" disabled={full} onClick={() => setAdding('user')}>
            {t('addUser')}
          </Button>
          <Button variant="secondary" disabled={full} onClick={() => setAdding('visitor')}>
            {t('addVisitor')}
          </Button>
          <Button
            variant="secondary"
            disabled={groups.length >= EMERGENCY_LIMITS.headcountRowsMax}
            onClick={() => setAdding('headcount')}
          >
            {t('addHeadcount')}
          </Button>
        </div>
      ) : null}
      {named.length > 0 ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="search"
            aria-label={t('search')}
            placeholder={t('search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button
            variant={onlyOpen ? 'primary' : 'secondary'}
            aria-pressed={onlyOpen}
            onClick={() => setOnlyOpen(!onlyOpen)}
          >
            {t('onlyOpen')}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">{t('empty')}</p>
      )}
      <ul className="flex flex-col gap-3">
        {matching.slice(0, shown).map((p) => {
          const result = resultOf(p);
          return (
            <li
              key={p.id}
              id={partId('missing_note', p.id)}
              className="flex scroll-mt-32 flex-col gap-2 rounded-xl border border-border p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <bdi className="font-medium">{p.name}</bdi>
                  {p.employeeId ? (
                    <bdi dir="ltr" className="font-mono text-sm text-muted-foreground">
                      {p.employeeId}
                    </bdi>
                  ) : null}
                  <bdi className="text-sm text-muted-foreground">
                    {[p.company, p.jobPosition].filter(Boolean).join(' · ')}
                  </bdi>
                </span>
                {canRun ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('removePerson', { name: p.name })}
                    onClick={() => run(drillsService.removeParticipant(projectId, drill.id, p.id), onChange)}
                  >
                    <X aria-hidden className="size-5" />
                  </Button>
                ) : null}
              </div>
              {canRun ? (
                <div className="grid grid-cols-3 gap-2">
                  {(['took_part', 'missing', 'excused'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={result === value}
                      onClick={() => mark(p, value)}
                      className={cn(
                        'inline-flex min-h-14 items-center justify-center gap-1 rounded-xl border px-1 text-sm font-semibold sm:px-3 sm:text-base',
                        result !== value && 'border-border hover:bg-muted',
                        result === value && value === 'took_part' && 'border-success bg-success text-white',
                        result === value && value === 'missing' && 'border-danger bg-danger text-white',
                        result === value && value === 'excused' && 'border-primary bg-primary text-white',
                      )}
                    >
                      {value === 'took_part' ? <Check aria-hidden className="size-4 shrink-0" /> : null}
                      {value === 'missing' ? <AlertTriangle aria-hidden className="size-4 shrink-0" /> : null}
                      {t(`result.${value}`)}
                    </button>
                  ))}
                </div>
              ) : (
                <span>{t(`result.${result}`)}</span>
              )}
              {canRun && (result === 'missing' || p.note) ? (
                <NoteField
                  key={p.note ?? ''}
                  participant={p}
                  missing={result === 'missing'}
                  onSave={(note) =>
                    run(drillsService.updateParticipant(projectId, drill.id, p.id, { note }), onChange)
                  }
                />
              ) : p.note ? (
                <p className="text-sm">
                  <bdi>{p.note}</bdi>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {matching.length > shown ? (
        <Button variant="secondary" onClick={() => setShown(shown + PAGE)}>
          {t('showMore', { count: matching.length - shown })}
        </Button>
      ) : null}
      {canRun && open > 0 ? (
        <Button variant="secondary" disabled={saving} onClick={() => setConfirmRest(true)}>
          {t('markRest', { count: open })}
        </Button>
      ) : null}
      {groups.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {groups.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-3">
              <span>
                <bdi className="font-medium">{g.name}</bdi> · {t('headcount', { count: g.count ?? 0 })}
              </span>
              {canRun ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('removePerson', { name: g.name })}
                  onClick={() => run(drillsService.removeParticipant(projectId, drill.id, g.id), onChange)}
                >
                  <X aria-hidden className="size-5" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div
        id={partId('not_marked')}
        role="status"
        className="sticky bottom-0 z-10 -mx-4 -mb-4 rounded-b-xl flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-background px-4 py-3 font-semibold"
      >
        <span className="inline-flex items-center gap-1">
          <Check aria-hidden className="size-5 text-success" />
          {t('tookPartCount', { count: count('took_part') })}
        </span>
        <span className={cn('inline-flex items-center gap-1', missing > 0 && 'text-danger')}>
          <AlertTriangle aria-hidden className="size-5" />
          {t('missingCount', { count: missing })}
        </span>
        <span className="inline-flex items-center gap-1">
          <CircleDashed aria-hidden className="size-5" />
          {t('openCount', { count: open })}
        </span>
      </div>
      {confirmRest ? (
        <ConfirmDialog
          open
          title={t('markRest', { count: open })}
          body={t('markRestBody')}
          confirmLabel={t('result.took_part')}
          cancelLabel={tc('cancel')}
          confirmDisabled={saving}
          onConfirm={() =>
            run(drillsService.markRest(projectId, drill.id), (next) => {
              setConfirmRest(false);
              onChange(next);
            })
          }
          onCancel={() => setConfirmRest(false)}
        />
      ) : null}
      {adding ? (
        <AddDialog
          kind={adding}
          drill={drill}
          projectId={projectId}
          error={error}
          saving={saving}
          onProblem={setError}
          onClose={() => {
            setAdding(null);
            setError(null);
          }}
          onSubmit={(body) =>
            run(drillsService.addParticipants(projectId, drill.id, body), (next) => {
              setAdding(null);
              onChange(next);
            })
          }
        />
      ) : null}
    </Card>
  );
}

function NoteField({
  participant,
  missing,
  onSave,
}: {
  participant: DrillParticipantDto;
  missing: boolean;
  onSave: (note: string) => void;
}) {
  const t = useTranslations('emergency.rollCall');
  const [note, setNote] = useState(participant.note ?? '');
  return (
    <div className="flex gap-2">
      <Input
        aria-label={missing ? t('howFound', { name: participant.name }) : t('note')}
        placeholder={missing ? t('howFoundHint') : t('note')}
        value={note}
        maxLength={EMERGENCY_LIMITS.participantNoteMax}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button
        variant="secondary"
        disabled={note.trim() === (participant.note ?? '')}
        onClick={() => onSave(note.trim())}
      >
        {t('saveNote')}
      </Button>
    </div>
  );
}

function AddDialog({
  kind,
  drill,
  projectId,
  error,
  saving,
  onProblem,
  onClose,
  onSubmit,
}: {
  kind: Adding;
  drill: DrillDto;
  projectId: string;
  error: string | null;
  saving: boolean;
  onProblem: (problem: string) => void;
  onClose: () => void;
  onSubmit: (body: AddParticipantsRequest) => void;
}) {
  const t = useTranslations('emergency.rollCall');
  const tc = useTranslations('common');
  const ids = useId();
  const [crew, setCrew] = useState<DrillCrewDto | null>(null);
  const [search, setSearch] = useState('');
  const [employer, setEmployer] = useState('');
  const [position, setPosition] = useState('');
  const [picked, setPicked] = useState('');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [count, setCount] = useState('');
  const lookup = kind === 'crew' || kind === 'worker';
  useEffect(() => {
    if (!lookup) return;
    const state = { gone: false };
    const timer = window.setTimeout(() => {
      drillsService.crew(projectId, drill.id, search.trim()).then(
        (found) => {
          if (!state.gone) setCrew(found);
        },
        () => undefined,
      );
    }, 250);
    return () => {
      state.gone = true;
      window.clearTimeout(timer);
    };
  }, [lookup, projectId, drill.id, search]);
  const titles = {
    crew: t('loadCrew'),
    worker: t('addWorker'),
    user: t('addUser'),
    visitor: t('addVisitor'),
    headcount: t('addHeadcount'),
  };
  const submit = () => {
    const nameOk = name.trim().length >= EMERGENCY_LIMITS.nameMin;
    if (kind === 'crew')
      onSubmit({
        loadCrew: {
          ...(employer ? { employer } : {}),
          ...(position ? { jobPositionId: position } : {}),
        },
      });
    else if (kind === 'worker') {
      if (picked) onSubmit({ workforceMemberId: picked });
      else onProblem(t('problems.person'));
    } else if (kind === 'user') {
      if (picked) onSubmit({ userId: picked });
      else onProblem(t('problems.person'));
    } else if (kind === 'visitor') {
      if (nameOk) onSubmit({ visitor: { name, company } });
      else onProblem(t('problems.name'));
    } else {
      const n = Number(count);
      if (nameOk && Number.isInteger(n) && n >= 1 && n <= EMERGENCY_LIMITS.headcountMax)
        onSubmit({ headcount: { name, count: n } });
      else onProblem(t('problems.headcount'));
    }
  };
  return (
    <FormDialog
      open
      title={titles[kind]}
      error={error}
      saving={saving}
      submitLabel={kind === 'crew' ? t('load') : tc('add')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      {kind === 'crew' ? (
        <>
          <p>{t('loadCrewHint')}</p>
          <FormField id={`${ids}-employer`} label={t('employer')}>
            <Select id={`${ids}-employer`} value={employer} onChange={(e) => setEmployer(e.target.value)}>
              <option value="">{t('anyEmployer')}</option>
              {(crew?.employers ?? []).map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id={`${ids}-position`} label={t('position')}>
            <Select id={`${ids}-position`} value={position} onChange={(e) => setPosition(e.target.value)}>
              <option value="">{t('anyPosition')}</option>
              {(crew?.positions ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </FormField>
        </>
      ) : null}
      {kind === 'worker' ? (
        <>
          <Input
            type="search"
            aria-label={t('searchWorkers')}
            placeholder={t('searchWorkers')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {(crew?.workers ?? []).map((w) => (
              <li key={w.id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-border p-3">
                  <input
                    type="radio"
                    name={`${ids}-worker`}
                    checked={picked === w.id}
                    onChange={() => setPicked(w.id)}
                  />
                  <span className="flex flex-col">
                    <bdi className="font-medium">{w.name}</bdi>
                    <span className="text-sm text-muted-foreground">
                      <bdi>{w.employer}</bdi>
                      {w.employeeId ? (
                        <>
                          {' · '}
                          <bdi dir="ltr">{w.employeeId}</bdi>
                        </>
                      ) : null}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {kind === 'user' ? (
        <FormField id={`${ids}-user`} label={t('user')} required>
          <PersonSelect id={`${ids}-user`} projectId={projectId} value={picked} onChange={(id) => setPicked(id)} />
        </FormField>
      ) : null}
      {kind === 'visitor' || kind === 'headcount' ? (
        <FormField id={`${ids}-name`} label={kind === 'visitor' ? t('visitorName') : t('groupName')} required>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={EMERGENCY_LIMITS.nameMax}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
      ) : null}
      {kind === 'visitor' ? (
        <FormField id={`${ids}-company`} label={t('company')}>
          <Input
            id={`${ids}-company`}
            value={company}
            maxLength={EMERGENCY_LIMITS.nameMax}
            onChange={(e) => setCompany(e.target.value)}
          />
        </FormField>
      ) : null}
      {kind === 'headcount' ? (
        <FormField id={`${ids}-count`} label={t('number')} required>
          <Input
            id={`${ids}-count`}
            type="number"
            inputMode="numeric"
            dir="ltr"
            min={1}
            max={EMERGENCY_LIMITS.headcountMax}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </FormField>
      ) : null}
    </FormDialog>
  );
}
