'use client';

import {
  TOOLBOX_TALK_FILE_KINDS,
  TOOLBOX_TALK_LIMITS,
  type PlaceSelection,
  type ToolboxTalkAttendeeDto,
  type ToolboxTalkDto,
  type ToolboxTalkFileKind,
  type ToolboxTalkQuestionDto,
  type ToolboxTalkRiskAssessmentOptionDto,
  zonedDateTimeInput,
  zonedIsoDate,
} from '@hse/shared';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileUp,
  Paperclip,
  PenLine,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { PersonSelect } from '@/modules/actions/person-select';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { PlacePicker } from '@/modules/projects/place-picker';
import { useCurrentProject } from '@/modules/projects/project-context';
import { SignatureImage, SignaturePad } from '@/modules/signatures/signature-pad';
import { FormDialog, openBlob } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { TalkStatusBadge, useTalkText } from './toolbox-talk-ui';
import { type ToolboxTalkWorkerOption, toolboxTalksService } from './toolbox-talks.service';

type Dialog =
  | { kind: 'header' }
  | { kind: 'addPerson' }
  | { kind: 'addUser' }
  | { kind: 'addVisitor' }
  | { kind: 'collect' }
  | { kind: 'conductor' }
  | { kind: 'unable'; attendee: ToolboxTalkAttendeeDto }
  | { kind: 'risk' }
  | { kind: 'file' }
  | { kind: 'cancel' }
  | { kind: 'addendum' }
  | { kind: 'action'; question: ToolboxTalkQuestionDto | null };

/** US-086 – US-090: one toolbox talk — topic, attendance, signatures, notes, files, closing. */
export function ToolboxTalkScreen() {
  const t = useTranslations('toolboxTalks.page');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const { talkId } = useParams<{ talkId: string }>();
  const text = useTalkText();
  const { dateTime, calendarDate } = useDateFormat();
  const [talk, setTalk] = useState<ToolboxTalkDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  useEffect(() => {
    toolboxTalksService.get(project.id, talkId).then(setTalk, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [project.id, talkId, errorMessage]);

  const run = useCallback(
    (call: () => Promise<ToolboxTalkDto>, after?: () => void) => {
      setBusy(true);
      setError(null);
      call()
        .then(
          (next) => {
            setTalk(next);
            after?.();
          },
          (failure: unknown) => {
            setError(errorMessage(failure));
          },
        )
        .finally(() => {
          setBusy(false);
        });
    },
    [errorMessage],
  );

  if (!talk) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;

  const editor = talk.access.editor && !readOnly;
  const running = talk.status === 'in_progress' && !talk.cancelled;
  const signing = running && editor;
  const present = talk.attendees.filter((a) => a.attendance === 'present');
  const unsigned = present.filter((a) => !a.signature);
  const close = () => {
    setDialog(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link href={`/projects/${project.id}/toolbox-talks`} className="text-sm text-primary hover:underline">
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="font-mono text-muted-foreground">
            {talk.reference}
          </bdi>
          <TalkStatusBadge status={talk.status} cancelled={talk.cancelled} />
        </div>
        <h2 className="text-xl font-semibold">{text(talk.topicTitle)}</h2>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className="text-muted-foreground">{t('when')}</dt>
            <dd>
              <bdi dir="ltr">{dateTime(talk.startsAt)}</bdi>
              {talk.durationMinutes ? ` · ${t('minutes', { count: talk.durationMinutes })}` : ''}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted-foreground">{t('conductor')}</dt>
            <dd>{talk.conductor?.name ?? '—'}</dd>
          </div>
          {talk.placeName ? (
            <div className="flex gap-2">
              <dt className="text-muted-foreground">{t('place')}</dt>
              <dd>
                <bdi>{talk.placeName}</bdi>
              </dd>
            </div>
          ) : null}
          {talk.crewText ? (
            <div className="flex gap-2">
              <dt className="text-muted-foreground">{t('crew')}</dt>
              <dd>
                <bdi>{talk.crewText}</bdi>
              </dd>
            </div>
          ) : null}
        </dl>
        {talk.cancelled ? <Alert tone="warning">{t('cancelledNote', { reason: talk.cancelReason ?? '' })}</Alert> : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {/* Workflow */}
      <div className="flex flex-wrap gap-2">
        {editor && talk.status !== 'completed' && !talk.cancelled ? (
          <Button variant="secondary" onClick={() => setDialog({ kind: 'header' })}>
            {t('editHeader')}
          </Button>
        ) : null}
        {talk.transitions.includes('start') && !readOnly ? (
          <Button
            disabled={busy}
            onClick={() => {
              run(() => toolboxTalksService.transition(project.id, talk.id, { to: 'start', version: talk.version }));
            }}
          >
            {t('start')}
          </Button>
        ) : null}
        {talk.transitions.includes('complete') && !readOnly ? (
          <Button
            disabled={busy || talk.readiness.length > 0}
            onClick={() => {
              run(() => toolboxTalksService.transition(project.id, talk.id, { to: 'complete', version: talk.version }));
            }}
          >
            <CheckCircle2 aria-hidden className="size-5" />
            {t('complete')}
          </Button>
        ) : null}
        {talk.access.canConfirm && !readOnly ? (
          <Button disabled={busy} onClick={() => run(() => toolboxTalksService.confirm(project.id, talk.id))}>
            <ClipboardCheck aria-hidden className="size-5" />
            {t('confirmMine')}
          </Button>
        ) : null}
        {talk.transitions.includes('cancel') && !readOnly ? (
          <Button variant="secondary" onClick={() => setDialog({ kind: 'cancel' })}>
            {t('cancel')}
          </Button>
        ) : null}
      </div>
      {running && talk.readiness.length > 0 ? (
        <Card className="flex flex-col gap-2 p-4">
          <h3 className="font-semibold">{t('missingTitle')}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {talk.readiness.map((issue) => (
              <li key={issue.part} className="flex items-center gap-2">
                <AlertTriangle aria-hidden className="size-4 text-warning" />
                {t(`missing.${issue.part}`, { count: issue.count ?? 0 })}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Key points */}
      <Card className="flex flex-col gap-3 p-4">
        <h3 className="font-semibold">{t('keyPoints')}</h3>
        <ul className="flex flex-col gap-2">
          {talk.topicPoints.map((point, index) => {
            const covered = talk.coveredPoints.includes(index);
            return (
              <li key={index}>
                {editor && talk.status !== 'completed' ? (
                  <Checkbox
                    id={`point-${String(index)}`}
                    label={text(point)}
                    checked={covered}
                    disabled={busy}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...talk.coveredPoints, index]
                        : talk.coveredPoints.filter((i) => i !== index);
                      run(() => toolboxTalksService.update(project.id, talk.id, { version: talk.version, coveredPoints: next }));
                    }}
                  />
                ) : (
                  <span className="flex items-start gap-2">
                    {covered ? (
                      <CheckCircle2 aria-label={t('covered')} className="mt-0.5 size-4 shrink-0 text-success" />
                    ) : (
                      <span aria-hidden className="mt-0.5 size-4 shrink-0" />
                    )}
                    {text(point)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {talk.additionalTopics.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('additional')} <bdi>{talk.additionalTopics.join(' · ')}</bdi>
          </p>
        ) : null}
      </Card>

      {/* Attendance */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-2 font-semibold">
            <Users aria-hidden className="size-5" />
            {t('attendance', { present: talk.present, absent: talk.absent, expected: talk.expected })}
          </h3>
          {signing && unsigned.length > 0 && !talk.paperRegister ? (
            <Button onClick={() => setDialog({ kind: 'collect' })}>
              <PenLine aria-hidden className="size-5" />
              {t('collect', { count: unsigned.length })}
            </Button>
          ) : null}
        </div>
        {editor && talk.status !== 'completed' && !talk.cancelled ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => run(() => toolboxTalksService.addAttendees(project.id, talk.id, { loadCrew: {} }))}
            >
              {t('loadCrew')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'addPerson' })}>
              <UserPlus aria-hidden className="size-4" />
              {t('addPerson')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'addUser' })}>
              {t('addUser')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'addVisitor' })}>
              {t('addVisitor')}
            </Button>
            {talk.expected > 0 ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => run(() => toolboxTalksService.markExpected(project.id, talk.id, 'present'))}
                >
                  {t('markPresent')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => run(() => toolboxTalksService.markExpected(project.id, talk.id, 'absent'))}
                >
                  {t('markAbsent')}
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
        {talk.attendees.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noAttendees')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {talk.attendees.map((a) => (
              <AttendeeRow
                key={a.id}
                attendee={a}
                talk={talk}
                editable={editor && talk.status !== 'completed' && !talk.cancelled}
                signing={signing}
                busy={busy}
                onChange={(body) => run(() => toolboxTalksService.updateAttendee(project.id, talk.id, a.id, body))}
                onRemove={() => run(() => toolboxTalksService.removeAttendee(project.id, talk.id, a.id))}
                onUnable={() => setDialog({ kind: 'unable', attendee: a })}
                onClear={(signatureId) => run(() => toolboxTalksService.clearSignature(project.id, talk.id, signatureId))}
              />
            ))}
          </ul>
        )}
        {/* Conductor signature */}
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <span className="text-sm font-medium">{t('conductorSignature')}</span>
          {talk.conductorSignature ? (
            <span className="flex flex-wrap items-center gap-3 text-sm">
              {talk.conductorSignature.imageUrl ? (
                <SignatureImage
                  alt={t('signatureOf', { name: talk.conductor?.name ?? '' })}
                  load={() => toolboxTalksService.signatureImage(project.id, talk.id, talk.conductorSignature?.id ?? '')}
                />
              ) : (
                <span>{t('confirmedByConductor')}</span>
              )}
              <bdi dir="ltr" className="text-muted-foreground">
                {dateTime(talk.conductorSignature.signedAt)}
              </bdi>
              {running && talk.access.conductor && !readOnly ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    run(() => toolboxTalksService.clearSignature(project.id, talk.id, talk.conductorSignature?.id ?? ''))
                  }
                >
                  {t('clear')}
                </Button>
              ) : null}
            </span>
          ) : running && talk.access.conductor && !readOnly ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setDialog({ kind: 'conductor' })}>
                <PenLine aria-hidden className="size-4" />
                {t('signAsConductor')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => run(() => toolboxTalksService.conductorConfirm(project.id, talk.id))}
              >
                {t('confirmAsConductor')}
              </Button>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">{t('notSigned')}</span>
          )}
        </div>
      </Card>

      {/* Notes and questions */}
      <NotesCard talk={talk} editable={editor && talk.status !== 'completed' && !talk.cancelled} busy={busy} onSave={(body) => run(() => toolboxTalksService.update(project.id, talk.id, { version: talk.version, ...body }))} onAction={(question) => setDialog({ kind: 'action', question })} canRaise={talk.access.raiseAction && !readOnly} />

      {/* Risk assessments */}
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{t('riskAssessments')}</h3>
          {editor && talk.status !== 'completed' && !talk.cancelled ? (
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'risk' })}>
              {t('change')}
            </Button>
          ) : null}
        </div>
        {talk.riskAssessments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noRiskAssessments')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {talk.riskAssessments.map((ra) => (
              <li key={ra.revisionId}>
                <Link href={`/projects/${project.id}/risk-assessments/${ra.revisionId}`} className="text-primary hover:underline">
                  <bdi dir="ltr" className="font-mono">
                    {ra.reference}
                  </bdi>{' '}
                  · <bdi>{ra.title}</bdi>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Files */}
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-2 font-semibold">
            <Paperclip aria-hidden className="size-5" />
            {t('files')}
          </h3>
          {editor && talk.status !== 'completed' && !talk.cancelled ? (
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'file' })}>
              <FileUp aria-hidden className="size-4" />
              {t('addFile')}
            </Button>
          ) : null}
        </div>
        {talk.files.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noFiles')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {talk.files.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => {
                    void openBlob(() => toolboxTalksService.file(project.id, talk.id, file.id));
                  }}
                >
                  <bdi>{file.caption ?? file.fileName}</bdi>
                </button>
                <span className="text-muted-foreground">{t(`fileKind.${file.kind}`)}</span>
                {editor && talk.status !== 'completed' && !talk.cancelled ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('removeFile')}
                    disabled={busy}
                    onClick={() => run(() => toolboxTalksService.removeFile(project.id, talk.id, file.id))}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Actions and addenda */}
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{t('actions')}</h3>
          {talk.access.raiseAction && !readOnly ? (
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'action', question: null })}>
              {t('raiseAction')}
            </Button>
          ) : null}
        </div>
        {talk.actions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noActions')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {talk.actions.map((action) => (
              <li key={action.id}>
                <Link href={`/projects/${project.id}/actions/${action.id}`} className="text-primary hover:underline">
                  <bdi dir="ltr" className="font-mono">
                    {action.reference}
                  </bdi>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {talk.status === 'completed' ? (
        <Card className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">{t('addenda')}</h3>
            {talk.access.manage && !readOnly ? (
              <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'addendum' })}>
                {t('addAddendum')}
              </Button>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {t('completedBy', { name: talk.completedBy?.name ?? '—' })} ·{' '}
            <bdi dir="ltr">{dateTime(talk.completedAt)}</bdi>
          </p>
          {talk.addenda.map((addendum, index) => (
            <p key={index} className="rounded-lg bg-muted p-3 text-sm">
              <bdi>{addendum.text}</bdi>
              <span className="block text-xs text-muted-foreground">
                {addendum.by?.name ?? '—'} · <bdi dir="ltr">{dateTime(addendum.at)}</bdi>
              </span>
            </p>
          ))}
        </Card>
      ) : null}

      {/* Dialogs */}
      {dialog?.kind === 'header' ? (
        <HeaderDialog
          talk={talk}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(body) => run(() => toolboxTalksService.update(project.id, talk.id, { version: talk.version, ...body }), close)}
        />
      ) : null}
      {dialog?.kind === 'addPerson' ? (
        <AddPersonDialog
          projectId={project.id}
          date={talk.date}
          taken={talk.attendees.flatMap((a) => (a.workforceMemberId ? [a.workforceMemberId] : []))}
          busy={busy}
          error={error}
          onClose={close}
          onPick={(memberId) =>
            run(() => toolboxTalksService.addAttendees(project.id, talk.id, { workforceMemberId: memberId }), close)
          }
        />
      ) : null}
      {dialog?.kind === 'addUser' ? (
        <AddUserDialog
          projectId={project.id}
          busy={busy}
          error={error}
          onClose={close}
          onPick={(userId) => run(() => toolboxTalksService.addAttendees(project.id, talk.id, { userId }), close)}
        />
      ) : null}
      {dialog?.kind === 'addVisitor' ? (
        <TextDialog
          title={t('addVisitor')}
          fields={[
            { key: 'name', label: t('visitorName'), required: true, max: 120 },
            { key: 'company', label: t('visitorCompany'), max: 120 },
          ]}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(values) =>
            run(
              () =>
                toolboxTalksService.addAttendees(project.id, talk.id, {
                  visitor: { name: values.name ?? '', company: values.company || null },
                }),
              close,
            )
          }
        />
      ) : null}
      {dialog?.kind === 'unable' ? (
        <TextDialog
          title={t('unableTitle', { name: dialog.attendee.name })}
          fields={[{ key: 'reason', label: t('unableReason'), required: true, max: TOOLBOX_TALK_LIMITS.unableReasonMax, multiline: true }]}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(values) =>
            run(() => toolboxTalksService.unable(project.id, talk.id, dialog.attendee.id, values.reason ?? ''), close)
          }
        />
      ) : null}
      {dialog?.kind === 'collect' ? (
        <CollectDialog
          talk={talk}
          onClose={close}
          onSigned={(next) => {
            setTalk(next);
          }}
        />
      ) : null}
      {dialog?.kind === 'conductor' ? (
        <PadDialog
          title={t('signAsConductor')}
          label={t('signHere', { name: talk.conductor?.name ?? '' })}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(png) => run(() => toolboxTalksService.sign(project.id, talk.id, png, { role: 'conductor' }), close)}
        />
      ) : null}
      {dialog?.kind === 'risk' ? (
        <RiskDialog
          talk={talk}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(ids) => run(() => toolboxTalksService.setRiskAssessments(project.id, talk.id, ids), close)}
        />
      ) : null}
      {dialog?.kind === 'file' ? (
        <FileDialog
          busy={busy}
          error={error}
          onClose={close}
          onSave={(file, kind, caption) => run(() => toolboxTalksService.addFile(project.id, talk.id, file, kind, caption), close)}
        />
      ) : null}
      {dialog?.kind === 'cancel' ? (
        <TextDialog
          title={t('cancelTitle')}
          fields={[{ key: 'reason', label: t('cancelReason'), required: true, max: 500, multiline: true }]}
          tone="danger"
          busy={busy}
          error={error}
          onClose={close}
          onSave={(values) =>
            run(
              () =>
                toolboxTalksService.transition(project.id, talk.id, {
                  to: 'cancel',
                  version: talk.version,
                  reason: values.reason ?? '',
                }),
              close,
            )
          }
        />
      ) : null}
      {dialog?.kind === 'addendum' ? (
        <TextDialog
          title={t('addAddendum')}
          fields={[{ key: 'text', label: t('addendumText'), required: true, max: 1000, multiline: true }]}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(values) => run(() => toolboxTalksService.addendum(project.id, talk.id, values.text ?? ''), close)}
        />
      ) : null}
      {dialog?.kind === 'action' ? (
        <ActionDialog
          projectId={project.id}
          timeZone={talk.timeZone}
          question={dialog.question}
          busy={busy}
          error={error}
          onClose={close}
          onSave={(body) => run(() => toolboxTalksService.raiseAction(project.id, talk.id, body), close)}
        />
      ) : null}
      <p className="text-xs text-muted-foreground">
        {t('dateNote', { date: calendarDate(talk.date) })}
      </p>
    </div>
  );
}

function AttendeeRow({
  attendee: a,
  talk,
  editable,
  signing,
  busy,
  onChange,
  onRemove,
  onUnable,
  onClear,
}: {
  attendee: ToolboxTalkAttendeeDto;
  talk: ToolboxTalkDto;
  editable: boolean;
  signing: boolean;
  busy: boolean;
  onChange: (body: { attendance?: 'present' | 'absent'; arrivedLate?: boolean }) => void;
  onRemove: () => void;
  onUnable: () => void;
  onClear: (signatureId: string) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const { project } = useCurrentProject();
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">
          <bdi>{a.name}</bdi>
          {a.employeeId ? (
            <bdi dir="ltr" className="ms-2 font-mono text-xs text-muted-foreground">
              {a.employeeId}
            </bdi>
          ) : null}
        </span>
        <span className="text-xs text-muted-foreground">
          {t(`kind.${a.kind}`)}
          {a.company ? (
            <>
              {' · '}
              <bdi>{a.company}</bdi>
            </>
          ) : null}
          {a.arrivedLate ? ` · ${t('late')}` : ''}
        </span>
        {a.warnings.map((w, i) => (
          <span key={i} className="inline-flex items-center gap-1 text-xs text-warning-foreground">
            <AlertTriangle aria-hidden className="size-3.5" />
            {w.kind === 'status' ? t('warning.status', { status: w.status ?? '' }) : t(`warning.${w.kind}`)}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1 text-sm',
            a.attendance === 'present' ? 'text-success' : a.attendance === 'absent' ? 'text-muted-foreground' : '',
          )}
        >
          {a.attendance === 'present' ? <CheckCircle2 aria-hidden className="size-4" /> : a.attendance === 'absent' ? <XCircle aria-hidden className="size-4" /> : null}
          {t(`attendanceState.${a.attendance}`)}
        </span>
        {a.signature ? (
          <span className="inline-flex items-center gap-2 text-sm">
            {a.signature.imageUrl ? (
              <SignatureImage
                alt={t('signatureOf', { name: a.name })}
                load={() => toolboxTalksService.signatureImage(project.id, talk.id, a.signature?.id ?? '')}
              />
            ) : (
              <span>{t(`method.${a.signature.method}`)}</span>
            )}
            {signing ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onClear(a.signature?.id ?? '')}>
                {t('clear')}
              </Button>
            ) : null}
          </span>
        ) : a.attendance === 'present' && talk.status === 'in_progress' && !talk.paperRegister ? (
          <span className="text-sm text-warning-foreground">{t('notSigned')}</span>
        ) : null}
        {editable && !a.signature ? (
          <>
            {a.attendance !== 'present' ? (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => onChange({ attendance: 'present' })}>
                {t('present')}
              </Button>
            ) : (
              <>
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => onChange({ attendance: 'absent' })}>
                  {t('absent')}
                </Button>
                {!a.arrivedLate ? (
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => onChange({ arrivedLate: true })}>
                    {t('markLate')}
                  </Button>
                ) : null}
                {signing && !talk.paperRegister ? (
                  <Button variant="ghost" size="sm" onClick={onUnable}>
                    {t('unable')}
                  </Button>
                ) : null}
              </>
            )}
            <Button variant="ghost" size="sm" aria-label={t('remove', { name: a.name })} disabled={busy} onClick={onRemove}>
              <Trash2 aria-hidden className="size-4" />
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

function NotesCard({
  talk,
  editable,
  busy,
  canRaise,
  onSave,
  onAction,
}: {
  talk: ToolboxTalkDto;
  editable: boolean;
  busy: boolean;
  canRaise: boolean;
  onSave: (body: {
    discussionNotes: string | null;
    questions: { key: string; text: string; state: 'answered' | 'follow_up'; answer: string | null }[];
  }) => void;
  onAction: (question: ToolboxTalkQuestionDto) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const [notes, setNotes] = useState(talk.discussionNotes ?? '');
  const [questions, setQuestions] = useState(talk.questions);
  const ids = useId();
  useEffect(() => {
    setNotes(talk.discussionNotes ?? '');
    setQuestions(talk.questions);
  }, [talk.discussionNotes, talk.questions]);
  const dirty =
    notes !== (talk.discussionNotes ?? '') || JSON.stringify(questions) !== JSON.stringify(talk.questions);
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h3 className="font-semibold">{t('notes')}</h3>
      {editable ? (
        <Textarea
          aria-label={t('notes')}
          rows={4}
          value={notes}
          maxLength={TOOLBOX_TALK_LIMITS.notesMax}
          onChange={(e) => setNotes(e.target.value)}
        />
      ) : talk.discussionNotes ? (
        <p className="whitespace-pre-wrap text-sm">
          <bdi>{talk.discussionNotes}</bdi>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('noNotes')}</p>
      )}
      <h4 className="text-sm font-semibold">{t('questions')}</h4>
      <ul className="flex flex-col gap-3">
        {questions.map((q, index) => (
          <li key={q.key} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            {editable ? (
              <>
                <Input
                  aria-label={t('question')}
                  value={q.text}
                  maxLength={500}
                  onChange={(e) => {
                    setQuestions(questions.map((x, i) => (i === index ? { ...x, text: e.target.value } : x)));
                  }}
                />
                <Textarea
                  aria-label={t('answer')}
                  rows={2}
                  placeholder={t('answer')}
                  value={q.answer ?? ''}
                  onChange={(e) => {
                    setQuestions(questions.map((x, i) => (i === index ? { ...x, answer: e.target.value || null } : x)));
                  }}
                />
                <Select
                  id={`${ids}-state-${q.key}`}
                  aria-label={t('questionState')}
                  value={q.state}
                  onChange={(e) => {
                    const state = e.target.value === 'follow_up' ? 'follow_up' : 'answered';
                    setQuestions(questions.map((x, i) => (i === index ? { ...x, state } : x)));
                  }}
                >
                  <option value="answered">{t('state.answered')}</option>
                  <option value="follow_up">{t('state.follow_up')}</option>
                </Select>
              </>
            ) : (
              <>
                <span className="font-medium">
                  <bdi>{q.text}</bdi>
                </span>
                {q.answer ? (
                  <span className="text-sm">
                    <bdi>{q.answer}</bdi>
                  </span>
                ) : null}
                <span className="text-xs text-muted-foreground">{t(`state.${q.state}`)}</span>
              </>
            )}
            {q.action ? (
              <span className="text-sm">
                {t('actionLinked')}{' '}
                <bdi dir="ltr" className="font-mono">
                  {q.action.reference}
                </bdi>
              </span>
            ) : q.state === 'follow_up' && canRaise && talk.questions.some((x) => x.key === q.key) ? (
              <div>
                <Button variant="secondary" size="sm" onClick={() => onAction(q)}>
                  {t('raiseAction')}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={questions.length >= TOOLBOX_TALK_LIMITS.questionsMax}
            onClick={() => {
              setQuestions([
                ...questions,
                { key: crypto.randomUUID().slice(0, 8), text: '', state: 'answered', answer: null, action: null },
              ]);
            }}
          >
            {t('addQuestion')}
          </Button>
          <Button
            size="sm"
            disabled={busy || !dirty}
            onClick={() => {
              onSave({
                discussionNotes: notes.trim() || null,
                questions: questions
                  .filter((q) => q.text.trim())
                  .map((q) => ({ key: q.key, text: q.text.trim(), state: q.state, answer: q.answer?.trim() || null })),
              });
            }}
          >
            {t('saveNotes')}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** US-089: signature collection — one present attendee after another, on one device. */
function CollectDialog({
  talk,
  onClose,
  onSigned,
}: {
  talk: ToolboxTalkDto;
  onClose: () => void;
  onSigned: (talk: ToolboxTalkDto) => void;
}) {
  const t = useTranslations('toolboxTalks.collect');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const queue = talk.attendees.filter((a) => a.attendance === 'present' && !a.signature);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [png, setPng] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [padKey, setPadKey] = useState(0);
  const current = queue.find((a) => !skipped.includes(a.id));
  const next = () => {
    setPng(null);
    setPadKey((k) => k + 1);
  };
  return (
    <FormDialog
      open
      title={t('title', { left: queue.length })}
      error={error}
      saving={busy}
      submitLabel={current ? t('save') : t('close')}
      cancelLabel={t('done')}
      onClose={onClose}
      onSubmit={() => {
        if (!current) {
          onClose();
          return;
        }
        if (!png) {
          setError(t('draw'));
          return;
        }
        setBusy(true);
        setError(null);
        toolboxTalksService
          .sign(project.id, talk.id, png, { attendeeId: current.id })
          .then(
            (result) => {
              onSigned(result);
              next();
            },
            (failure: unknown) => {
              setError(errorMessage(failure));
            },
          )
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      {current ? (
        <>
          <p className="text-lg font-semibold">
            <bdi>{current.name}</bdi>
            {current.employeeId ? (
              <bdi dir="ltr" className="ms-2 font-mono text-sm text-muted-foreground">
                {current.employeeId}
              </bdi>
            ) : null}
          </p>
          <p className="text-sm text-muted-foreground">{t('statement')}</p>
          <SignaturePad key={padKey} label={t('signHere')} onChange={setPng} />
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSkipped([...skipped, current.id]);
                next();
              }}
            >
              {t('skip')}
            </Button>
          </div>
        </>
      ) : (
        <p>{t('allDone')}</p>
      )}
    </FormDialog>
  );
}

function PadDialog({
  title,
  label,
  busy,
  error,
  onClose,
  onSave,
}: {
  title: string;
  label: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (png: Blob) => void;
}) {
  const t = useTranslations('toolboxTalks.collect');
  const tc = useTranslations('common');
  const [png, setPng] = useState<Blob | null>(null);
  const [local, setLocal] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={title}
      error={local ?? error}
      saving={busy}
      submitLabel={t('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (!png) {
          setLocal(t('draw'));
          return;
        }
        setLocal(null);
        onSave(png);
      }}
    >
      <SignaturePad label={label} onChange={setPng} />
    </FormDialog>
  );
}

function HeaderDialog({
  talk,
  busy,
  error,
  onClose,
  onSave,
}: {
  talk: ToolboxTalkDto;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: {
    date: string;
    startTime: string;
    durationMinutes: number | null;
    crewText: string | null;
    shift: 'day' | 'night' | 'other' | null;
    place: PlaceSelection;
  }) => void;
}) {
  const t = useTranslations('toolboxTalks.new');
  const tp = useTranslations('toolboxTalks.page');
  const tc = useTranslations('common');
  const ids = useId();
  const [date, setDate] = useState(talk.date);
  const [time, setTime] = useState(() => zonedDateTimeInput(talk.startsAt, talk.timeZone).slice(11, 16));
  const [duration, setDuration] = useState(talk.durationMinutes ? String(talk.durationMinutes) : '');
  const [crew, setCrew] = useState(talk.crewText ?? '');
  const [shift, setShift] = useState(talk.shift ?? '');
  const [place, setPlace] = useState<PlaceSelection>({
    areaId: talk.areaId,
    locationId: talk.locationId,
    workZoneId: talk.workZoneId,
  });
  return (
    <FormDialog
      open
      title={tp('editHeader')}
      error={error}
      saving={busy}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        onSave({
          date,
          startTime: time,
          durationMinutes: Number(duration) || null,
          crewText: crew.trim() || null,
          shift: shift === 'day' || shift === 'night' || shift === 'other' ? shift : null,
          place,
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id={`${ids}-date`} label={t('date')} required>
          <Input id={`${ids}-date`} type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-time`} label={t('time')} required>
          <Input id={`${ids}-time`} type="time" dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-duration`} label={t('duration')}>
          <Input id={`${ids}-duration`} type="number" dir="ltr" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </FormField>
      </div>
      <FormField id={`${ids}-place`} label={tp('place')}>
        <PlacePicker id={`${ids}-place`} projectId={talk.projectId} value={place} onChange={setPlace} />
      </FormField>
      <FormField id={`${ids}-shift`} label={tp('shift')}>
        <Select id={`${ids}-shift`} value={shift} onChange={(e) => setShift(e.target.value as typeof shift)}>
          <option value="">—</option>
          {(['day', 'night', 'other'] as const).map((s) => (
            <option key={s} value={s}>
              {tp(`shifts.${s}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-crew`} label={tp('crew')}>
        <Input id={`${ids}-crew`} value={crew} maxLength={TOOLBOX_TALK_LIMITS.crewTextMax} onChange={(e) => setCrew(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

function AddPersonDialog({
  projectId,
  date,
  taken,
  busy,
  error,
  onClose,
  onPick,
}: {
  projectId: string;
  date: string;
  taken: string[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPick: (memberId: string) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const tc = useTranslations('common');
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<ToolboxTalkWorkerOption[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      toolboxTalksService.workforce(projectId, date, search.trim()).then(setOptions, () => {
        setOptions([]);
      });
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [projectId, date, search]);
  return (
    <FormDialog
      open
      title={t('addPerson')}
      error={error}
      saving={busy}
      submitLabel={t('add')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (picked) onPick(picked);
      }}
    >
      <Input aria-label={t('searchPeople')} placeholder={t('searchPeople')} value={search} onChange={(e) => setSearch(e.target.value)} />
      {options === null ? (
        <Spinner />
      ) : (
        <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
          {options
            .filter((o) => !taken.includes(o.id))
            .map((o) => (
              <li key={o.id}>
                <label
                  className={cn(
                    'flex cursor-pointer flex-col gap-1 rounded-lg border p-3',
                    picked === o.id ? 'border-primary bg-primary/5' : 'border-border',
                  )}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input type="radio" name="tbt-person" checked={picked === o.id} onChange={() => setPicked(o.id)} />
                    <bdi>{o.name}</bdi>
                    {o.employeeId ? (
                      <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                        {o.employeeId}
                      </bdi>
                    ) : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <bdi>{o.employer}</bdi>
                  </span>
                  {o.warnings.map((w, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-xs text-warning-foreground">
                      <AlertTriangle aria-hidden className="size-3.5" />
                      {w.kind === 'status' ? t('warning.status', { status: w.status ?? '' }) : t(`warning.${w.kind}`)}
                    </span>
                  ))}
                </label>
              </li>
            ))}
        </ul>
      )}
    </FormDialog>
  );
}

function AddUserDialog({
  projectId,
  busy,
  error,
  onClose,
  onPick,
}: {
  projectId: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPick: (userId: string) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const tc = useTranslations('common');
  const ids = useId();
  const [userId, setUserId] = useState('');
  return (
    <FormDialog
      open
      title={t('addUser')}
      error={error}
      saving={busy}
      submitLabel={t('add')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (userId) onPick(userId);
      }}
    >
      <FormField id={`${ids}-user`} label={t('user')} required>
        <PersonSelect id={`${ids}-user`} projectId={projectId} value={userId} onChange={(id) => setUserId(id)} />
      </FormField>
    </FormDialog>
  );
}

function RiskDialog({
  talk,
  busy,
  error,
  onClose,
  onSave,
}: {
  talk: ToolboxTalkDto;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const tc = useTranslations('common');
  const { project } = useCurrentProject();
  const [options, setOptions] = useState<ToolboxTalkRiskAssessmentOptionDto[] | null>(null);
  const [picked, setPicked] = useState<string[]>(talk.riskAssessments.map((r) => r.revisionId));
  useEffect(() => {
    toolboxTalksService.riskAssessments(project.id).then(setOptions, () => {
      setOptions([]);
    });
  }, [project.id]);
  return (
    <FormDialog
      open
      title={t('riskAssessments')}
      error={error}
      saving={busy}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        onSave(picked);
      }}
    >
      {options === null ? (
        <Spinner />
      ) : options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noApprovedRa')}</p>
      ) : (
        options.map((o) => (
          <Checkbox
            key={o.revisionId}
            id={`ra-${o.revisionId}`}
            label={`${o.reference} · ${o.title}`}
            checked={picked.includes(o.revisionId)}
            onChange={(e) => {
              setPicked(e.target.checked ? [...picked, o.revisionId] : picked.filter((x) => x !== o.revisionId));
            }}
          />
        ))
      )}
    </FormDialog>
  );
}

function FileDialog({
  busy,
  error,
  onClose,
  onSave,
}: {
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (file: File, kind: ToolboxTalkFileKind, caption: string) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const tc = useTranslations('common');
  const ids = useId();
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<ToolboxTalkFileKind>('photo');
  const [caption, setCaption] = useState('');
  return (
    <FormDialog
      open
      title={t('addFile')}
      error={error}
      saving={busy}
      submitLabel={t('upload')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (file) onSave(file, kind, caption);
      }}
    >
      <FormField id={`${ids}-kind`} label={t('fileKindLabel')}>
        <Select id={`${ids}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ToolboxTalkFileKind)}>
          {TOOLBOX_TALK_FILE_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`fileKind.${k}`)}
            </option>
          ))}
        </Select>
      </FormField>
      {kind === 'paper_register' ? <Alert tone="info">{t('paperNote')}</Alert> : null}
      <FormField id={`${ids}-file`} label={t('file')} required>
        <Input
          id={`${ids}-file`}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </FormField>
      <FormField id={`${ids}-caption`} label={t('caption')}>
        <Input id={`${ids}-caption`} value={caption} maxLength={TOOLBOX_TALK_LIMITS.captionMax} onChange={(e) => setCaption(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

function ActionDialog({
  projectId,
  timeZone,
  question,
  busy,
  error,
  onClose,
  onSave,
}: {
  projectId: string;
  timeZone: string;
  question: ToolboxTalkQuestionDto | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: { title: string; ownerId: string; dueOn: string; questionKey?: string }) => void;
}) {
  const t = useTranslations('toolboxTalks.page');
  const tc = useTranslations('common');
  const ids = useId();
  const [title, setTitle] = useState(question?.text.slice(0, 150) ?? '');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState(() => zonedIsoDate(Date.now() + 7 * 86_400_000, timeZone));
  const [local, setLocal] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={t('raiseAction')}
      error={local ?? error}
      saving={busy}
      submitLabel={t('raiseAction')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (title.trim().length < 5 || !owner) {
          setLocal(t('actionMissing'));
          return;
        }
        onSave({ title: title.trim(), ownerId: owner, dueOn: due, ...(question ? { questionKey: question.key } : {}) });
      }}
    >
      <FormField id={`${ids}-title`} label={t('actionTitle')} required>
        <Input id={`${ids}-title`} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-owner`} label={t('actionOwner')} required>
        <PersonSelect id={`${ids}-owner`} projectId={projectId} value={owner} onChange={(id) => setOwner(id)} />
      </FormField>
      <FormField id={`${ids}-due`} label={t('actionDue')} required>
        <Input id={`${ids}-due`} type="date" dir="ltr" value={due} onChange={(e) => setDue(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

/** A small dialog of text fields (visitor, reasons, addendum). */
export function TextDialog({
  title,
  fields,
  tone,
  busy,
  error,
  onClose,
  onSave,
}: {
  title: string;
  fields: { key: string; label: string; required?: boolean; max: number; multiline?: boolean }[];
  tone?: 'primary' | 'danger';
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (values: Record<string, string>) => void;
}) {
  const tc = useTranslations('common');
  const ids = useId();
  const [values, setValues] = useState<Record<string, string>>({});
  const [local, setLocal] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={title}
      tone={tone}
      error={local ?? error}
      saving={busy}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const missing = fields.find((f) => f.required && (values[f.key] ?? '').trim().length < 2);
        if (missing) {
          setLocal(tc('required'));
          return;
        }
        setLocal(null);
        onSave(Object.fromEntries(fields.map((f) => [f.key, (values[f.key] ?? '').trim()])));
      }}
    >
      {fields.map((f) => (
        <FormField key={f.key} id={`${ids}-${f.key}`} label={f.label} required={f.required}>
          {f.multiline ? (
            <Textarea
              id={`${ids}-${f.key}`}
              rows={3}
              maxLength={f.max}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          ) : (
            <Input
              id={`${ids}-${f.key}`}
              maxLength={f.max}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          )}
        </FormField>
      ))}
    </FormDialog>
  );
}
