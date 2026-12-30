'use client';

import {
  addIsoMonths,
  EMERGENCY_FILE_RULES,
  EMERGENCY_LIMITS,
  type EmergencyPlanDto,
  type EmergencyPlanPageDto,
  type MissingPart,
  PLAN_LANGUAGES,
  type PlanLanguage,
  planReviewIssue,
  type ProjectContactDto,
} from '@hse/shared';
import { AlertTriangle, Printer } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { RecordFiles } from '@/modules/app/record-files';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FileButton } from '@/modules/equipment/equipment-ui';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';

import { BackTo, MissingParts } from './emergency-ui';
import { contactsService, planService } from './emergency.service';
import { PlanEditor } from './plan-editor';
import { PlanPrint } from './plan-print';
import { PlanReader } from './plan-reader';
import { ReasonDialog } from './reason-dialog';

/** US-107: the plan in force, the revision being written, and the earlier ones. */
export function EmergencyPlanScreen() {
  const t = useTranslations('emergency.plan');
  const te = useTranslations('emergency');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const locale = useLocale();
  const { date } = useDateFormat();
  const { project } = useCurrentProject();
  const languageId = useId();
  const [page, setPage] = useState<EmergencyPlanPageDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [view, setView] = useState<'approved' | 'open'>('approved');
  const [earlier, setEarlier] = useState<EmergencyPlanDto | null>(null);
  const [language, setLanguage] = useState<PlanLanguage>(locale.startsWith('ar') ? 'ar' : 'en');
  const { error, saving, run } = useSave();
  const load = useCallback(() => {
    planService.page(project.id).then(setPage, (failure: unknown) => setFailed(errorMessage(failure)));
  }, [project.id, errorMessage]);
  useEffect(load, [load]);

  if (!page) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner />;
  const showOpen = page.open !== null && (view === 'open' || page.approved === null);
  const plan = earlier ?? (showOpen ? page.open : page.approved);
  const start = () =>
    run(planService.create(project.id, page.approved ? undefined : language), (open) => {
      setEarlier(null);
      setView('open');
      setPage({ ...page, open, canCreate: false });
    });
  const changed = (next: EmergencyPlanDto) => {
    if (next.status === 'approved') {
      setView('approved');
      load();
    } else setPage((current) => (current ? { ...current, open: next } : current));
  };

  return (
    <div className="flex flex-col gap-5">
      <BackTo href={`/projects/${project.id}/emergency`}>{te('back')}</BackTo>
      <h2 className="text-xl font-semibold print:hidden">{t('title')}</h2>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {earlier ? (
        <Button variant="secondary" className="self-start print:hidden" onClick={() => setEarlier(null)}>
          {t('backToCurrent')}
        </Button>
      ) : page.approved && page.open ? (
        <div role="group" aria-label={t('title')} className="flex flex-wrap gap-2 print:hidden">
          {(['approved', 'open'] as const).map((which) => (
            <Button
              key={which}
              size="sm"
              variant={showOpen === (which === 'open') ? 'primary' : 'secondary'}
              aria-pressed={showOpen === (which === 'open')}
              onClick={() => setView(which)}
            >
              {t(which === 'open' ? 'openRevision' : 'inForce', {
                revision: (which === 'open' ? page.open : page.approved)?.revision ?? 0,
              })}
            </Button>
          ))}
        </div>
      ) : null}
      {!plan ? <Alert tone="warning">{te('noPlan')}</Alert> : null}
      {plan ? (
        <Revision
          key={plan.id}
          plan={plan}
          projectId={project.id}
          projectName={`${project.code} · ${project.name}`}
          readOnly={readOnly || earlier !== null}
          onChange={changed}
          onDiscarded={(next) => {
            setView('approved');
            setPage(next);
          }}
        />
      ) : null}
      {page.canCreate && !readOnly && !earlier ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end print:hidden">
          {page.approved ? null : (
            <FormField id={languageId} label={t('editor.language')}>
              <Select id={languageId} value={language} onChange={(e) => setLanguage(e.target.value as PlanLanguage)}>
                {PLAN_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {t(`editor.languages.${l}`)}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          <Button variant={page.approved ? 'secondary' : 'primary'} disabled={saving} onClick={start}>
            {page.approved ? t('newRevision') : t('write')}
          </Button>
        </div>
      ) : null}
      {page.earlier.length > 0 ? (
        <details className="rounded-xl border border-border p-4 print:hidden">
          <summary className="cursor-pointer font-medium">{t('earlier')}</summary>
          <ul className="mt-3 flex flex-col gap-1">
            {page.earlier.map((item) => (
              <li key={item.id}>
                <Button
                  variant="link"
                  className="px-0"
                  onClick={() => run(planService.get(project.id, item.id), setEarlier)}
                >
                  {t('earlierItem', {
                    revision: item.revision,
                    from: date(item.approvedAt),
                    to: date(item.supersededAt),
                  })}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function Revision({
  plan,
  projectId,
  projectName,
  readOnly,
  onChange,
  onDiscarded,
}: {
  plan: EmergencyPlanDto;
  projectId: string;
  projectName: string;
  readOnly: boolean;
  onChange: (plan: EmergencyPlanDto) => void;
  onDiscarded: (page: EmergencyPlanPageDto) => void;
}) {
  const t = useTranslations('emergency.plan');
  const tc = useTranslations('common');
  const { date, dateTime, calendarDate } = useDateFormat();
  const { error, saving, run } = useSave();
  const [dialog, setDialog] = useState<'return' | 'approve' | 'confirm' | 'discard' | null>(null);
  const [dirty, setDirty] = useState(false);
  const [contacts, setContacts] = useState<ProjectContactDto[]>([]);
  useEffect(() => {
    contactsService.list(projectId).then(setContacts, () => undefined);
  }, [projectId]);
  const can = plan.can;
  const editing = can.edit && !readOnly;
  const act = (body: Parameters<typeof planService.transition>[2]) =>
    run(planService.transition(projectId, plan.id, body), (next) => {
      setDialog(null);
      onChange(next);
    });
  const missingLabel = ({ part, key }: MissingPart) => {
    const row =
      plan.content.scenarios.find((s) => s.key === key)?.title ??
      plan.content.assemblyPoints.find((p) => p.key === key)?.name;
    return row ? `${t(`missing.${part as 'alarm'}`)} · ${row}` : t(`missing.${part as 'alarm'}`);
  };

  return (
    <>
      <div className="flex flex-col gap-5 print:hidden">
        <Card className="flex flex-col gap-2 p-4">
          <p className="font-medium">
            {t(`state.${plan.status}`, { revision: plan.revision })}
            {plan.approvedAt !== null
              ? ` · ${t('approvedBy', { name: plan.approvedBy?.name ?? '', date: date(plan.approvedAt) })}`
              : ''}
          </p>
          {plan.selfApproved ? <p className="text-sm">{t('selfApproved')}</p> : null}
          {plan.status === 'submitted' ? (
            <p className="text-sm">
              {t('submittedBy', { name: plan.submittedBy?.name ?? '', date: dateTime(plan.submittedAt) })}
            </p>
          ) : null}
          {plan.status === 'approved' && plan.reviewOn ? (
            <p className={plan.reviewOverdue ? 'flex items-center gap-2 font-medium text-danger' : 'text-sm'}>
              {plan.reviewOverdue ? <AlertTriangle aria-hidden className="size-5" /> : null}
              {t(plan.reviewOverdue ? 'reviewOverdue' : 'reviewOn', { date: calendarDate(plan.reviewOn) })}
            </p>
          ) : null}
          {plan.changeNote && !editing ? (
            <p className="whitespace-pre-line text-sm">
              {t('changeNote')}: <bdi>{plan.changeNote}</bdi>
            </p>
          ) : null}
        </Card>
        {plan.returnReason && plan.status === 'draft' ? (
          <Alert tone="warning">{t('returned', { reason: plan.returnReason })}</Alert>
        ) : null}
        {error && dialog === null ? <Alert tone="danger">{error}</Alert> : null}
        {plan.status === 'draft' ? (
          <MissingParts title={t('missingTitle')} parts={plan.missing} label={missingLabel} />
        ) : null}
        {can.approveBlockedAsAuthor && !readOnly ? <Alert tone="info">{t('blockedAsAuthor')}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {can.submit && !readOnly ? (
            <Button
              disabled={saving || dirty || plan.missing.length > 0}
              onClick={() => act({ transition: 'submit', version: plan.version })}
            >
              {t('submit')}
            </Button>
          ) : null}
          {can.approve && !readOnly ? <Button onClick={() => setDialog('approve')}>{t('approve')}</Button> : null}
          {can.return && !readOnly ? (
            <Button variant="secondary" onClick={() => setDialog('return')}>
              {t('return')}
            </Button>
          ) : null}
          {can.withdraw && !readOnly ? (
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => act({ transition: 'withdraw', version: plan.version })}
            >
              {t('withdraw')}
            </Button>
          ) : null}
          {can.confirm && !readOnly ? (
            <Button variant="secondary" onClick={() => setDialog('confirm')}>
              {t('confirm')}
            </Button>
          ) : null}
          {can.discard && !readOnly ? (
            <Button variant="ghost" onClick={() => setDialog('discard')}>
              {t('discard')}
            </Button>
          ) : null}
          {editing ? null : (
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer aria-hidden className="size-5" />
              {t('print')}
            </Button>
          )}
        </div>

        {editing ? (
          <PlanEditor projectId={projectId} plan={plan} onSaved={onChange} onDirty={setDirty} />
        ) : (
          <PlanReader content={plan.content} language={plan.language} name={`plan-${plan.id}`} />
        )}

        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">{t('files')}</h3>
          <RecordFiles
            files={plan.files}
            load={(id) => planService.file(projectId, plan.id, id)}
            onRemove={
              editing
                ? (id) => run(planService.removeFile(projectId, plan.id, id), onChange)
                : undefined
            }
            empty={t('noFiles')}
          />
          {editing && plan.files.length < EMERGENCY_LIMITS.planFilesMax ? (
            <FileButton
              label={t('addFile')}
              accept={EMERGENCY_FILE_RULES.contentTypes.join(',')}
              disabled={saving}
              onFile={(file) => run(planService.addFile(projectId, plan.id, file), onChange)}
            />
          ) : null}
        </section>
      </div>
      <PlanPrint title={`${t('title')} · ${projectName} · ${t('rev', { revision: plan.revision })}`} plan={plan} contacts={contacts} />

      {dialog === 'approve' || dialog === 'confirm' ? (
        <ReviewDialog
          kind={dialog}
          error={error}
          saving={saving}
          onClose={() => setDialog(null)}
          onSubmit={(reviewOn, note) =>
            dialog === 'approve'
              ? act({ transition: 'approve', version: plan.version, reviewOn })
              : run(planService.confirm(projectId, plan.id, { version: plan.version, reviewOn, note }), (next) => {
                  setDialog(null);
                  onChange(next);
                })
          }
        />
      ) : null}
      {dialog === 'return' ? (
        <ReasonDialog
          title={t('return')}
          label={t('returnReason')}
          min={EMERGENCY_LIMITS.longReasonMin}
          max={EMERGENCY_LIMITS.longReasonMax}
          error={error}
          saving={saving}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => act({ transition: 'return', version: plan.version, reason })}
        />
      ) : null}
      {dialog === 'discard' ? (
        <ConfirmDialog
          open
          tone="danger"
          title={t('discard')}
          body={error ?? t('discardBody')}
          confirmLabel={t('discard')}
          cancelLabel={tc('cancel')}
          confirmDisabled={saving}
          onConfirm={() => run(planService.discard(projectId, plan.id), onDiscarded)}
          onCancel={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}

function ReviewDialog({
  kind,
  error,
  saving,
  onClose,
  onSubmit,
}: {
  kind: 'approve' | 'confirm';
  error: string | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (reviewOn: string, note: string) => void;
}) {
  const t = useTranslations('emergency.plan');
  const tc = useTranslations('common');
  const ids = useId();
  const [today] = useState(todayIso);
  const [reviewOn, setReviewOn] = useState(addIsoMonths(today, EMERGENCY_LIMITS.reviewMonthsDefault));
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={t(kind)}
      error={problem ?? error}
      saving={saving}
      submitLabel={t(kind)}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (!reviewOn || planReviewIssue(reviewOn, today)) {
          setProblem(t('reviewProblem'));
          return;
        }
        if (kind === 'confirm' && note.trim().length < EMERGENCY_LIMITS.longReasonMin) {
          setProblem(t('noteProblem'));
          return;
        }
        setProblem(null);
        onSubmit(reviewOn, note.trim());
      }}
    >
      <p>{t(`${kind}Body`)}</p>
      <FormField id={`${ids}-review`} label={t('nextReview')} required>
        <Input
          id={`${ids}-review`}
          type="date"
          dir="ltr"
          min={addIsoMonths(today, EMERGENCY_LIMITS.reviewMonthsMin)}
          max={addIsoMonths(today, EMERGENCY_LIMITS.reviewMonthsMax)}
          value={reviewOn}
          onChange={(e) => setReviewOn(e.target.value)}
        />
      </FormField>
      {kind === 'confirm' ? (
        <FormField id={`${ids}-note`} label={t('confirmNote')} required>
          <Textarea
            id={`${ids}-note`}
            rows={3}
            value={note}
            maxLength={EMERGENCY_LIMITS.longReasonMax}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
      ) : null}
    </FormDialog>
  );
}
