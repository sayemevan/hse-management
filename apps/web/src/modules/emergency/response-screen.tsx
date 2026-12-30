'use client';

import {
  ACCOUNTED_FOR,
  type AccountedFor,
  EMERGENCY_LIMITS,
  EXTERNAL_ROLES,
  type ExternalRole,
  type MissingPart,
  type PlaceSelection,
  PLAN_FOLLOWED,
  type PlanFollowed,
  type ProjectContactDto,
  RESPONSE_TYPES,
  type ResponseDto,
  type ResponseType,
  type SafetyEventFamily,
  type SafetyEventSummaryDto,
} from '@hse/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { PlacePicker } from '@/modules/projects/place-picker';
import { useCurrentProject } from '@/modules/projects/project-context';
import { REPORT_ROUTE } from '@/modules/safety-events/safety-event-offline';
import { safetyEventsService } from '@/modules/safety-events/safety-events.service';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { Row } from './drill-screen';
import { BackTo, CallList, fromLocalInput, MissingParts, partId, ResponseChip, toLocalInput } from './emergency-ui';
import { contactsService, responsesService } from './emergency.service';
import { ReasonDialog } from './reason-dialog';
import { Improvements, RecordFilesCard } from './record-parts';
import { ResponseEntries } from './response-entries';

/** US-110: one response log, while it runs and after it is closed. */
export function ResponseScreen() {
  const t = useTranslations('emergency.responses');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { dateTime } = useDateFormat();
  const { project } = useCurrentProject();
  const { responseId } = useParams<{ responseId: string }>();
  const [log, setLog] = useState<ResponseDto | null>(null);
  const [contacts, setContacts] = useState<ProjectContactDto[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'edit' | 'error' | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const { error, saving, run } = useSave();
  useEffect(() => {
    responsesService.get(project.id, responseId).then(setLog, (failure: unknown) => setFailed(errorMessage(failure)));
    contactsService.list(project.id).then(
      (items) => setContacts(items.filter((c) => c.group === 'external')),
      () => undefined,
    );
  }, [project.id, responseId, errorMessage]);
  const change = useCallback((next: ResponseDto) => {
    setLog(next);
    setDialog(null);
  }, []);
  if (!log) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner />;
  const open = log.status === 'open';
  const canWrite = log.can.write && open && !readOnly;
  const canClose = log.can.close && open && !readOnly;
  const label = ({ part, key }: MissingPart) => {
    const seq = log.improvements.find((i) => i.id === key)?.seq;
    return [t(`missingParts.${part as 'outcome'}`), seq ? t('improvementNo', { seq }) : null]
      .filter(Boolean)
      .join(' · ');
  };
  return (
    <div className="flex flex-col gap-5">
      <BackTo href={`/projects/${project.id}/emergency/responses`}>{t('back')}</BackTo>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="font-mono text-muted-foreground">
            {log.reference}
          </bdi>
          <ResponseChip item={log} />
        </div>
        <h2 className="text-xl font-semibold">
          <bdi>{log.title}</bdi>
        </h2>
        <p className="text-sm text-muted-foreground">
          {[t(`type.${log.type}`), t('startedAt', { date: dateTime(log.startedAt) }), log.placeName, log.startedBy?.name]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {error && dialog === null ? <Alert tone="danger">{error}</Alert> : null}
      {!open ? (
        <Alert tone="info">
          {t('closedBy', { name: log.closedBy?.name ?? '', date: dateTime(log.closedAt) })}
          {log.closeReason ? <p>{log.closeReason}</p> : null}
        </Alert>
      ) : null}
      {open && contacts.length > 0 ? <CallList contacts={contacts} /> : null}
      <ResponseEntries key={`entries-${log.id}`} log={log} projectId={project.id} canWrite={canWrite} />

      {canWrite ? (
        <SummaryForm
          key={`summary-${log.id}`}
          log={log}
          projectId={project.id}
          onSaved={change}
          onDirty={setUnsaved}
          onEdit={() => setDialog('edit')}
        />
      ) : (
        <Summary log={log} />
      )}
      <Improvements
        projectId={project.id}
        recordId={log.id}
        service={responsesService}
        canEdit={canWrite}
        canRaise={log.can.raiseActions && canWrite}
        items={log.improvements}
        onChange={change}
      />
      <RecordFilesCard
        projectId={project.id}
        recordId={log.id}
        service={responsesService}
        canEdit={canWrite}
        files={log.files}
        onChange={change}
      />
      {canClose ? (
        <>
          <MissingParts title={t('missingTitle')} parts={log.incomplete} label={label} />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={saving || unsaved || log.incomplete.length > 0}
              onClick={() =>
                run(
                  responsesService.transition(project.id, log.id, {
                    transition: 'close',
                    kind: 'completed',
                    version: log.version,
                  }),
                  change,
                )
              }
            >
              {t('close')}
            </Button>
            <Button variant="ghost" onClick={() => setDialog('error')}>
              {t('closeKind.started_in_error')}
            </Button>
            {unsaved ? <span className="text-sm">{t('saveFirst')}</span> : null}
          </div>
        </>
      ) : null}
      {dialog === 'edit' ? (
        <DetailsDialog log={log} projectId={project.id} onClose={() => setDialog(null)} onSaved={change} />
      ) : null}
      {dialog === 'error' ? (
        <ReasonDialog
          title={t('closeKind.started_in_error')}
          label={t('errorReason')}
          min={EMERGENCY_LIMITS.reasonMin}
          max={EMERGENCY_LIMITS.reasonMax}
          error={error}
          saving={saving}
          onClose={() => setDialog(null)}
          onSubmit={(reason) =>
            run(
              responsesService.transition(project.id, log.id, {
                transition: 'close',
                kind: 'started_in_error',
                version: log.version,
                reason,
              }),
              change,
            )
          }
        />
      ) : null}
    </div>
  );
}

function DetailsDialog({
  log,
  projectId,
  onClose,
  onSaved,
}: {
  log: ResponseDto;
  projectId: string;
  onClose: () => void;
  onSaved: (log: ResponseDto) => void;
}) {
  const t = useTranslations('emergency.responses');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [type, setType] = useState<ResponseType>(log.type);
  const [title, setTitle] = useState(log.title);
  const [started, setStarted] = useState(toLocalInput(log.startedAt));
  const [place, setPlace] = useState<PlaceSelection>(log.place);
  return (
    <FormDialog
      open
      title={t('editDetails')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const startedAt =
          started === toLocalInput(log.startedAt) ? log.startedAt : fromLocalInput(started);
        if (title.trim().length < EMERGENCY_LIMITS.titleMin || startedAt === null) {
          setError(t('startMissing'));
          return;
        }
        run(
          responsesService.update(projectId, log.id, {
            version: log.version,
            type,
            title: title.trim(),
            startedAt,
            place: place.areaId
              ? {
                  areaId: place.areaId,
                  locationId: place.locationId ?? null,
                  workZoneId: place.workZoneId ?? null,
                }
              : null,
          }),
          onSaved,
        );
      }}
    >
      <FormField id={`${ids}-type`} label={t('typeLabel')} required>
        <Select id={`${ids}-type`} value={type} onChange={(e) => setType(e.target.value as ResponseType)}>
          {RESPONSE_TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`type.${x}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-title`} label={t('titleLabel')} required>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={EMERGENCY_LIMITS.titleMax}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-started`} label={t('startTime')} required>
        <Input
          id={`${ids}-started`}
          type="datetime-local"
          dir="ltr"
          value={started}
          onChange={(e) => setStarted(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-place`} label={t('place')}>
        <PlacePicker
          id={`${ids}-place`}
          projectId={projectId}
          value={place}
          onChange={setPlace}
          {...(log.placeName ? { inactiveLabel: log.placeName } : {})}
        />
      </FormField>
    </FormDialog>
  );
}

function summaryOf(log: ResponseDto) {
  return {
    endedAt: toLocalInput(log.endedAt),
    answered: log.services !== null,
    services: log.services ?? [],
    evacuated: log.evacuated === null ? '' : String(log.evacuated),
    accountedFor: log.accountedFor ?? '',
    planFollowed: log.planFollowed ?? '',
    planNote: log.planNote ?? '',
    outcome: log.outcome ?? '',
    lessons: log.lessons ?? '',
    eventId: log.safetyEvent?.id ?? '',
    noEvent: log.noEventReason !== null,
    noEventReason: log.noEventReason ?? '',
  };
}

/** The report form's kind for each type of emergency; the reporter can change it. */
const FAMILY: Record<ResponseType, SafetyEventFamily> = {
  fire: 'incident',
  medical: 'incident',
  spill: 'incident',
  collapse: 'incident',
  rescue: 'incident',
  weather: 'near_miss',
  other: 'incident',
};

function SummaryForm({
  log,
  projectId,
  onSaved,
  onDirty,
  onEdit,
}: {
  log: ResponseDto;
  projectId: string;
  onSaved: (log: ResponseDto) => void;
  onDirty: (dirty: boolean) => void;
  onEdit: () => void;
}) {
  const t = useTranslations('emergency.responses');
  const tr = useTranslations('emergency.contacts.roles');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [form, setForm] = useState(() => summaryOf(log));
  const [saved, setSaved] = useState(form);
  const [events, setEvents] = useState<SafetyEventSummaryDto[]>([]);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => {
    safetyEventsService.list(projectId, { limit: 50 }).then(
      (page) => setEvents(page.items),
      () => undefined,
    );
  }, [projectId]);
  const set = (changes: Partial<typeof form>) => setForm((f) => ({ ...f, ...changes }));
  // Linked to an event this reader may not see: it stays linked, unless they choose another.
  const hiddenEvent = log.safetyEvent !== null && log.safetyEvent.id === '';
  const reportHref = `${REPORT_ROUTE}?${new URLSearchParams({
    project: projectId,
    family: FAMILY[log.type],
    at: String(log.startedAt),
    ...(log.place.areaId ? { area: log.place.areaId } : {}),
    ...(log.place.locationId ? { location: log.place.locationId } : {}),
  }).toString()}`;
  const save = () => {
    const evacuated = form.evacuated.trim() ? Number(form.evacuated) : null;
    const typedEnd =
      form.endedAt === toLocalInput(log.endedAt) ? log.endedAt : fromLocalInput(form.endedAt);
    // The field has no seconds: an end in the minute of the start is not before it.
    const endedAt =
      typedEnd !== null && form.endedAt === toLocalInput(log.startedAt)
        ? Math.max(typedEnd, log.startedAt)
        : typedEnd;
    if (endedAt !== null && endedAt < log.startedAt) return setError(t('endProblem'));
    if (
      evacuated !== null &&
      !(Number.isInteger(evacuated) && evacuated >= 0 && evacuated <= EMERGENCY_LIMITS.evacuatedMax)
    )
      return setError(t('evacuatedProblem'));
    if (form.noEvent && form.noEventReason.trim().length < EMERGENCY_LIMITS.reasonMin)
      return setError(t('noEventProblem'));
    const link =
      hiddenEvent && !form.eventId && !form.noEvent
        ? {}
        : {
            safetyEventId: form.noEvent ? null : form.eventId || null,
            noEventReason: form.noEvent ? form.noEventReason.trim() : null,
          };
    run(
      responsesService.update(projectId, log.id, {
        version: log.version,
        endedAt,
        services: form.answered ? form.services : null,
        evacuated,
        accountedFor: (form.accountedFor || null) as AccountedFor | null,
        planFollowed: (form.planFollowed || null) as PlanFollowed | null,
        planNote: form.planNote,
        outcome: form.outcome,
        lessons: form.lessons,
        ...link,
      }),
      (next) => {
        const now = summaryOf(next);
        setForm(now);
        setSaved(now);
        onSaved(next);
      },
    );
  };
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{t('summary')}</h3>
        <Button variant="secondary" size="sm" onClick={onEdit}>
          {t('editDetails')}
        </Button>
      </div>
      <div id={partId('ended_at')} className="scroll-mt-32">
        <FormField id={`${ids}-ended`} label={t('endedAt')} required>
          <div className="flex gap-2">
            <Input
              id={`${ids}-ended`}
              type="datetime-local"
              dir="ltr"
              value={form.endedAt}
              onChange={(e) => set({ endedAt: e.target.value })}
            />
            <Button variant="secondary" onClick={() => set({ endedAt: toLocalInput(Date.now()) })}>
              {t('now')}
            </Button>
          </div>
        </FormField>
      </div>
      <fieldset id={partId('services')} className="flex scroll-mt-32 flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('services')}</legend>
        <Checkbox
          id={`${ids}-none`}
          label={t('noServices')}
          checked={form.answered && form.services.length === 0}
          onChange={(e) => set({ answered: e.target.checked, services: [] })}
        />
        {EXTERNAL_ROLES.map((role) => (
          <Checkbox
            key={role}
            id={`${ids}-${role}`}
            label={tr(role)}
            checked={form.services.includes(role)}
            onChange={(e) => {
              const services: ExternalRole[] = e.target.checked
                ? [...form.services, role]
                : form.services.filter((s) => s !== role);
              set({ services, answered: services.length > 0 });
            }}
          />
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${ids}-evacuated`} label={t('evacuated')}>
          <Input
            id={`${ids}-evacuated`}
            type="number"
            inputMode="numeric"
            dir="ltr"
            min={0}
            value={form.evacuated}
            onChange={(e) => set({ evacuated: e.target.value })}
          />
        </FormField>
        <div id={partId('accounted_for')} className="scroll-mt-32">
          <FormField id={`${ids}-accounted`} label={t('accountedFor')} required>
            <Select
              id={`${ids}-accounted`}
              value={form.accountedFor}
              onChange={(e) => set({ accountedFor: e.target.value as AccountedFor | '' })}
            >
              <option value="">{t('choose')}</option>
              {ACCOUNTED_FOR.map((x) => (
                <option key={x} value={x}>
                  {t(`accounted.${x}`)}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <div id={partId('plan_followed')} className="scroll-mt-32">
          <FormField id={`${ids}-plan`} label={t('planFollowed')} required>
            <Select
              id={`${ids}-plan`}
              value={form.planFollowed}
              onChange={(e) => set({ planFollowed: e.target.value as PlanFollowed | '' })}
            >
              <option value="">{t('choose')}</option>
              {PLAN_FOLLOWED.map((x) => (
                <option key={x} value={x}>
                  {t(`followed.${x}`)}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <div id={partId('plan_note')} className="scroll-mt-32">
          <FormField
            id={`${ids}-plan-note`}
            label={t('planNote')}
            required={form.planFollowed !== '' && form.planFollowed !== 'yes'}
          >
            <Textarea
              id={`${ids}-plan-note`}
              rows={2}
              value={form.planNote}
              maxLength={EMERGENCY_LIMITS.longReasonMax}
              onChange={(e) => set({ planNote: e.target.value })}
            />
          </FormField>
        </div>
      </div>
      <div id={partId('outcome')} className="scroll-mt-32">
        <FormField id={`${ids}-outcome`} label={t('outcome')} required>
          <Textarea
            id={`${ids}-outcome`}
            rows={4}
            value={form.outcome}
            maxLength={EMERGENCY_LIMITS.textMax}
            onChange={(e) => set({ outcome: e.target.value })}
          />
        </FormField>
      </div>
      <FormField id={`${ids}-lessons`} label={t('lessons')}>
        <Textarea
          id={`${ids}-lessons`}
          rows={3}
          value={form.lessons}
          maxLength={EMERGENCY_LIMITS.textMax}
          onChange={(e) => set({ lessons: e.target.value })}
        />
      </FormField>
      <fieldset id={partId('safety_event')} className="flex scroll-mt-32 flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">{t('safetyEvent')}</legend>
        {hiddenEvent ? <p>{t('linkedHidden')}</p> : null}
        {!form.noEvent ? (
          <Select
            aria-label={t('safetyEvent')}
            value={form.eventId}
            onChange={(e) => set({ eventId: e.target.value })}
          >
            <option value="">{t('chooseEvent')}</option>
            {log.safetyEvent?.id && !events.some((x) => x.id === log.safetyEvent?.id) ? (
              <option value={log.safetyEvent.id}>
                {[log.safetyEvent.reference, log.safetyEvent.title].filter(Boolean).join(' · ')}
              </option>
            ) : null}
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {[event.reference, event.title].filter(Boolean).join(' · ')}
              </option>
            ))}
          </Select>
        ) : null}
        <Checkbox
          id={`${ids}-no-event`}
          label={t('noEvent')}
          checked={form.noEvent}
          onChange={(e) => set({ noEvent: e.target.checked, eventId: e.target.checked ? '' : form.eventId })}
        />
        {form.noEvent ? (
          <FormField id={`${ids}-no-event-reason`} label={t('noEventReason')} required>
            <Input
              id={`${ids}-no-event-reason`}
              value={form.noEventReason}
              maxLength={EMERGENCY_LIMITS.reasonMax}
              onChange={(e) => set({ noEventReason: e.target.value })}
            />
          </FormField>
        ) : !form.eventId && !hiddenEvent ? (
          <Link href={reportHref} className={buttonVariants({ variant: 'secondary', className: 'self-start' })}>
            {t('reportEvent')}
          </Link>
        ) : null}
      </fieldset>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button className="self-start" disabled={saving || !dirty} onClick={save}>
        {t('saveSummary')}
      </Button>
    </Card>
  );
}

function Summary({ log }: { log: ResponseDto }) {
  const t = useTranslations('emergency.responses');
  const tr = useTranslations('emergency.contacts.roles');
  const { dateTime } = useDateFormat();
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h3 className="text-lg font-semibold">{t('summary')}</h3>
      <dl className="grid gap-4 sm:grid-cols-2">
        {log.endedAt !== null ? <Row label={t('endedAt')}>{dateTime(log.endedAt)}</Row> : null}
        {log.services ? (
          <Row label={t('services')}>
            {log.services.length === 0 ? t('noServices') : log.services.map((s) => tr(s)).join(' · ')}
          </Row>
        ) : null}
        {log.evacuated !== null ? <Row label={t('evacuated')}>{log.evacuated}</Row> : null}
        {log.accountedFor ? <Row label={t('accountedFor')}>{t(`accounted.${log.accountedFor}`)}</Row> : null}
        {log.planFollowed ? <Row label={t('planFollowed')}>{t(`followed.${log.planFollowed}`)}</Row> : null}
        {log.planNote ? (
          <Row label={t('planNote')}>
            <bdi>{log.planNote}</bdi>
          </Row>
        ) : null}
        {log.planRevision !== null ? (
          <Row label={t('planRevision')}>{t('revision', { revision: log.planRevision })}</Row>
        ) : null}
        {log.outcome ? (
          <Row label={t('outcome')}>
            <bdi>{log.outcome}</bdi>
          </Row>
        ) : null}
        {log.lessons ? (
          <Row label={t('lessons')}>
            <bdi>{log.lessons}</bdi>
          </Row>
        ) : null}
        {log.safetyEvent ? (
          <Row label={t('safetyEvent')}>
            {log.safetyEvent.href ? (
              <Link href={log.safetyEvent.href} className="text-primary hover:underline">
                <bdi dir="ltr" className="font-mono">
                  {log.safetyEvent.reference}
                </bdi>{' '}
                · <bdi>{log.safetyEvent.title}</bdi>
              </Link>
            ) : (
              t('linkedHidden')
            )}
          </Row>
        ) : null}
        {log.noEventReason ? (
          <Row label={t('noEvent')}>
            <bdi>{log.noEventReason}</bdi>
          </Row>
        ) : null}
      </dl>
    </Card>
  );
}
