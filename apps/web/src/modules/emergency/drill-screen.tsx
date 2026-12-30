'use client';

import {
  DRILL_CHECKS,
  DRILL_RESULTS,
  type DrillCheck,
  type DrillDto,
  drillNeedsTimes,
  type DrillResult,
  drillTimesIssue,
  EMERGENCY_LIMITS,
  evacuationMinutes,
  type MissingPart,
} from '@hse/shared';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { useCurrentProject } from '@/modules/projects/project-context';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { DrillFormDialog } from './drill-form';
import { BackTo, DrillChips, fromLocalInput, MissingParts, partId, toLocalInput } from './emergency-ui';
import { drillsService } from './emergency.service';
import { ReasonDialog } from './reason-dialog';
import { Improvements, RecordFilesCard } from './record-parts';
import { RollCall } from './roll-call';

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line">{children}</dd>
    </div>
  );
}

/** US-109: one drill, from its plan to its closed record. */
export function DrillScreen() {
  const t = useTranslations('emergency.drills');
  const tf = useTranslations('emergency.drills.form');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { dateTime } = useDateFormat();
  const { project } = useCurrentProject();
  const { drillId } = useParams<{ drillId: string }>();
  const [drill, setDrill] = useState<DrillDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'edit' | 'hold' | 'cancel' | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const { error, saving, run } = useSave();
  useEffect(() => {
    drillsService.get(project.id, drillId).then(setDrill, (failure: unknown) => setFailed(errorMessage(failure)));
  }, [project.id, drillId, errorMessage]);
  // Answers to quick taps can arrive out of order: an older one never replaces a newer one.
  const change = useCallback((next: DrillDto) => {
    setDrill((current) => (current && current.version > next.version ? current : next));
    setDialog(null);
  }, []);
  if (!drill) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner />;

  const canRun = drill.can.run && drill.status === 'held' && !readOnly;
  const transitions = readOnly ? [] : drill.transitions;
  const manage = project.myPermissions.includes('projects.emergency.manage');
  const nameOf = (key?: string) =>
    drill.participants?.find((p) => p.id === key)?.name ??
    (drill.improvements.some((i) => i.id === key)
      ? t('improvementNo', { seq: drill.improvements.find((i) => i.id === key)?.seq ?? 0 })
      : null);
  const label = ({ part, key }: MissingPart) =>
    [t(`missingParts.${part as 'result'}`), nameOf(key)].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-5">
      <BackTo href={`/projects/${project.id}/emergency/drills`}>{t('back')}</BackTo>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="font-mono text-muted-foreground">
            {drill.reference}
          </bdi>
          <DrillChips drill={drill} />
        </div>
        <h2 className="text-xl font-semibold">
          <bdi>{drill.title}</bdi>
        </h2>
      </div>
      {error && dialog === null ? <Alert tone="danger">{error}</Alert> : null}
      {drill.cancelled ? <Alert tone="warning">{t('cancelledBecause', { reason: drill.cancelReason ?? '' })}</Alert> : null}
      {drill.status === 'closed' ? (
        <Alert tone="success">
          {t('closedBy', { name: drill.closedBy?.name ?? '', date: dateTime(drill.closedAt) })}
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {transitions.includes('hold') ? <Button onClick={() => setDialog('hold')}>{t('hold')}</Button> : null}
        {drill.can.edit && !readOnly ? (
          <Button variant="secondary" onClick={() => setDialog('edit')}>
            {tf('edit')}
          </Button>
        ) : null}
        {transitions.includes('cancel') ? (
          <Button variant="ghost" onClick={() => setDialog('cancel')}>
            {t('cancel')}
          </Button>
        ) : null}
      </div>
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Row label={tf('type')}>{t(`type.${drill.type}`)}</Row>
          {drill.plannedAt !== null ? <Row label={tf('plannedAt')}>{dateTime(drill.plannedAt)}</Row> : null}
          {drill.heldAt !== null ? <Row label={tf('heldAt')}>{dateTime(drill.heldAt)}</Row> : null}
          {drill.scenario ? (
            <Row label={tf('scenario')}>
              <bdi>{drill.scenario.title}</bdi>
            </Row>
          ) : null}
          {drill.assemblyPoints.length > 0 ? (
            <Row label={tf('assemblyPoints')}>
              <bdi>{drill.assemblyPoints.map((p) => p.name).join(' · ')}</bdi>
            </Row>
          ) : null}
          {drill.placeName ? (
            <Row label={tf('place')}>
              <bdi>{drill.placeName}</bdi>
            </Row>
          ) : null}
          {drill.coordinator ? (
            <Row label={tf('coordinator')}>
              <bdi>{drill.coordinator.name}</bdi>
            </Row>
          ) : null}
          {drill.observers.length > 0 ? (
            <Row label={t('observers')}>
              <bdi>{drill.observers.map((o) => o.name).join(' · ')}</bdi>
            </Row>
          ) : null}
          {drill.objectives ? (
            <Row label={tf('objectives')}>
              <bdi>{drill.objectives}</bdi>
            </Row>
          ) : null}
        </dl>
      </Card>

      {drill.status !== 'planned' ? (
        <>
          <RollCall drill={drill} projectId={project.id} canRun={canRun} onChange={change} />
          {canRun ? (
            <ResultsForm key={drill.id} drill={drill} projectId={project.id} onSaved={change} onDirty={setUnsaved} />
          ) : (
            <Results drill={drill} />
          )}
          <Improvements
            projectId={project.id}
            recordId={drill.id}
            service={drillsService}
            canEdit={canRun}
            canRaise={drill.can.raiseActions && canRun}
            items={drill.improvements}
            onChange={change}
          />
          <RecordFilesCard
            projectId={project.id}
            recordId={drill.id}
            service={drillsService}
            canEdit={canRun}
            files={drill.files}
            onChange={change}
          />
        </>
      ) : null}
      {drill.status === 'held' && canRun ? (
        <>
          <MissingParts title={t('missingTitle')} parts={drill.incomplete} label={label} />
          {transitions.includes('close') ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                disabled={saving || unsaved || drill.incomplete.length > 0}
                onClick={() =>
                  run(
                    drillsService.transition(project.id, drill.id, {
                      transition: 'close',
                      version: drill.version,
                    }),
                    change,
                  )
                }
              >
                {t('close')}
              </Button>
              {unsaved ? <span className="text-sm">{t('saveFirst')}</span> : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('managerCloses')}</p>
          )}
        </>
      ) : null}

      {dialog === 'edit' ? (
        <DrillFormDialog
          projectId={project.id}
          mode={drill.status === 'planned' ? 'plan' : 'record'}
          drill={drill}
          canManage={manage}
          onClose={() => setDialog(null)}
          onSaved={change}
        />
      ) : null}
      {dialog === 'hold' ? (
        <HoldDialog
          drill={drill}
          error={error}
          saving={saving}
          onClose={() => setDialog(null)}
          onSubmit={(heldAt) =>
            run(
              drillsService.transition(project.id, drill.id, {
                transition: 'hold',
                version: drill.version,
                heldAt,
              }),
              change,
            )
          }
        />
      ) : null}
      {dialog === 'cancel' ? (
        <ReasonDialog
          title={t('cancel')}
          label={t('cancelReason')}
          min={EMERGENCY_LIMITS.reasonMin}
          max={EMERGENCY_LIMITS.reasonMax}
          tone="danger"
          error={error}
          saving={saving}
          onClose={() => setDialog(null)}
          onSubmit={(reason) =>
            run(
              drillsService.transition(project.id, drill.id, {
                transition: 'cancel',
                version: drill.version,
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

function HoldDialog({
  drill,
  error,
  saving,
  onClose,
  onSubmit,
}: {
  drill: DrillDto;
  error: string | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (heldAt: number) => void;
}) {
  const t = useTranslations('emergency.drills');
  const tc = useTranslations('common');
  const id = useId();
  const [when, setWhen] = useState(() => toLocalInput(Math.min(drill.plannedAt ?? Date.now(), Date.now())));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={t('hold')}
      error={problem ?? error}
      saving={saving}
      submitLabel={t('hold')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const at = fromLocalInput(when);
        if (at === null || at > Date.now()) {
          setProblem(t('form.problems.future'));
          return;
        }
        setProblem(null);
        onSubmit(at);
      }}
    >
      <p>{t('holdBody')}</p>
      <FormField id={id} label={t('form.heldAt')} required>
        <Input id={id} type="datetime-local" dir="ltr" value={when} onChange={(e) => setWhen(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

const TIMES = ['alarmAt', 'accountedAt', 'endedAt'] as const;
const CHECKS = ['alarmHeard', 'routesClear', 'equipmentWorked'] as const;
const PART_OF = { alarmAt: 'alarm_at', accountedAt: 'accounted_at', endedAt: 'ended_at' } as const;

function resultsOf(drill: DrillDto) {
  return {
    alarmAt: toLocalInput(drill.alarmAt),
    accountedAt: toLocalInput(drill.accountedAt),
    endedAt: toLocalInput(drill.endedAt),
    alarmHeard: drill.alarmHeard ?? '',
    routesClear: drill.routesClear ?? '',
    equipmentWorked: drill.equipmentWorked ?? '',
    countsAsEvacuation: drill.countsAsEvacuation,
    result: drill.result ?? '',
    wentWell: drill.wentWell ?? '',
    wentBadly: drill.wentBadly ?? '',
  };
}

function ResultsForm({
  drill,
  projectId,
  onSaved,
  onDirty,
}: {
  drill: DrillDto;
  projectId: string;
  onSaved: (drill: DrillDto) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const t = useTranslations('emergency.drills');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [form, setForm] = useState(() => resultsOf(drill));
  const [saved, setSaved] = useState(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const set = (changes: Partial<typeof form>) => setForm((f) => ({ ...f, ...changes }));
  // An untouched time keeps its seconds: the field only shows minutes.
  const timeOf = (name: (typeof TIMES)[number]) =>
    form[name] === toLocalInput(drill[name]) ? drill[name] : fromLocalInput(form[name]);
  const minutes = evacuationMinutes(timeOf('alarmAt'), timeOf('accountedAt'));
  const needsTimes = drillNeedsTimes(drill.type, form.countsAsEvacuation);

  const save = () => {
    const times = { alarmAt: timeOf('alarmAt'), accountedAt: timeOf('accountedAt'), endedAt: timeOf('endedAt') };
    const issue = drillTimesIssue({ heldAt: drill.heldAt ?? 0, ...times });
    if (issue) {
      setError(t(`timeProblems.${issue.message}`, { field: t(issue.path) }));
      return;
    }
    run(
      drillsService.update(projectId, drill.id, {
        version: drill.version,
        ...times,
        alarmHeard: (form.alarmHeard || null) as DrillCheck | null,
        routesClear: (form.routesClear || null) as DrillCheck | null,
        equipmentWorked: (form.equipmentWorked || null) as DrillCheck | null,
        countsAsEvacuation: form.countsAsEvacuation,
        result: (form.result || null) as DrillResult | null,
        wentWell: form.wentWell,
        wentBadly: form.wentBadly,
      }),
      (next) => {
        const now = resultsOf(next);
        setForm(now);
        setSaved(now);
        onSaved(next);
      },
    );
  };
  return (
    <Card className="flex flex-col gap-4 p-4">
      <h3 className="text-lg font-semibold">{t('results')}</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        {TIMES.map((name) => (
          <div key={name} id={partId(PART_OF[name])} className="scroll-mt-32">
            <FormField id={`${ids}-${name}`} label={t(name)} required={name === 'endedAt' || needsTimes}>
              <div className="flex flex-col gap-1">
                <Input
                  id={`${ids}-${name}`}
                  type="datetime-local"
                  dir="ltr"
                  value={form[name]}
                  onChange={(e) => set({ [name]: e.target.value })}
                />
                <Button variant="ghost" size="sm" onClick={() => set({ [name]: toLocalInput(Date.now()) })}>
                  {t('now')}
                </Button>
              </div>
            </FormField>
          </div>
        ))}
      </div>
      {minutes !== null ? <p className="font-medium">{t('evacuationTime', { count: minutes })}</p> : null}
      {drill.type !== 'evacuation' ? (
        <Checkbox
          id={`${ids}-counts`}
          label={t('countsAsEvacuation')}
          checked={form.countsAsEvacuation}
          onChange={(e) => set({ countsAsEvacuation: e.target.checked })}
        />
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        {CHECKS.map((name) => (
          <FormField key={name} id={`${ids}-${name}`} label={t(name)}>
            <Select
              id={`${ids}-${name}`}
              value={form[name]}
              onChange={(e) => set({ [name]: e.target.value })}
            >
              <option value="">—</option>
              {DRILL_CHECKS.map((c) => (
                <option key={c} value={c}>
                  {t(name === 'equipmentWorked' && c === 'not_tested' ? 'check.not_used' : `check.${c}`)}
                </option>
              ))}
            </Select>
          </FormField>
        ))}
      </div>
      <div id={partId('result')} className="scroll-mt-32">
        <FormField id={`${ids}-result`} label={t('overall')} required>
          <Select id={`${ids}-result`} value={form.result} onChange={(e) => set({ result: e.target.value as DrillResult | '' })}>
            <option value="">{t('chooseResult')}</option>
            {DRILL_RESULTS.map((r) => (
              <option key={r} value={r}>
                {t(`result.${r}`)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <div id={partId('findings')} className="grid scroll-mt-32 gap-4 sm:grid-cols-2">
        {(['wentWell', 'wentBadly'] as const).map((name) => (
          <FormField key={name} id={`${ids}-${name}`} label={t(name)}>
            <Textarea
              id={`${ids}-${name}`}
              rows={4}
              value={form[name]}
              maxLength={EMERGENCY_LIMITS.textMax}
              onChange={(e) => set({ [name]: e.target.value })}
            />
          </FormField>
        ))}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button className="self-start" disabled={saving || !dirty} onClick={save}>
        {t('saveResults')}
      </Button>
    </Card>
  );
}

function Results({ drill }: { drill: DrillDto }) {
  const t = useTranslations('emergency.drills');
  const { dateTime } = useDateFormat();
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h3 className="text-lg font-semibold">{t('results')}</h3>
      <dl className="grid gap-4 sm:grid-cols-2">
        {drill.result ? <Row label={t('overall')}>{t(`result.${drill.result}`)}</Row> : null}
        {drill.evacuationMinutes !== null ? (
          <Row label={t('evacuationLabel')}>{t('minutes', { count: drill.evacuationMinutes })}</Row>
        ) : null}
        {TIMES.map((name) =>
          drill[name] !== null ? (
            <Row key={name} label={t(name)}>
              {dateTime(drill[name])}
            </Row>
          ) : null,
        )}
        {CHECKS.map((name) => {
          const value = drill[name];
          return value ? (
            <Row key={name} label={t(name)}>
              {t(name === 'equipmentWorked' && value === 'not_tested' ? 'check.not_used' : `check.${value}`)}
            </Row>
          ) : null;
        })}
        {drill.countsAsEvacuation ? <Row label={t('countsLabel')}>{t('check.yes')}</Row> : null}
        {drill.wentWell ? (
          <Row label={t('wentWell')}>
            <bdi>{drill.wentWell}</bdi>
          </Row>
        ) : null}
        {drill.wentBadly ? (
          <Row label={t('wentBadly')}>
            <bdi>{drill.wentBadly}</bdi>
          </Row>
        ) : null}
      </dl>
    </Card>
  );
}
