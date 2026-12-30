'use client';

import {
  EMERGENCY_LIMITS,
  type EmergencyPlanDto,
  isUnchangedOutline,
  PLAN_LANGUAGES,
  type PlanAssemblyPointDto,
  type PlanContent,
  type PlanLanguage,
  type PlanScenario,
  SCENARIO_KINDS,
  SCENARIO_OUTLINES,
  type ScenarioKind,
} from '@hse/shared';
import { ArrowDown, ArrowUp, LocateFixed, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { PlacePicker } from '@/modules/projects/place-picker';

import { partId } from './emergency-ui';
import { planService } from './emergency.service';

const L = EMERGENCY_LIMITS;

interface Draft {
  language: PlanLanguage;
  content: Omit<PlanContent, 'assemblyPoints'> & { assemblyPoints: PlanAssemblyPointDto[] };
  changeNote: string;
  fire: string;
  evacuation: string;
}
const draftOf = (plan: EmergencyPlanDto): Draft => ({
  language: plan.language,
  content: plan.content,
  changeNote: plan.changeNote ?? '',
  fire: String(plan.fireIntervalMonths),
  evacuation: String(plan.evacuationIntervalMonths),
});

function swap<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** US-107: saves on request; nothing is lost without a warning. */
export function PlanEditor({
  projectId,
  plan,
  onSaved,
  onDirty,
}: {
  projectId: string;
  plan: EmergencyPlanDto;
  onSaved: (plan: EmergencyPlanDto) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const t = useTranslations('emergency.plan');
  const te = useTranslations('emergency.plan.editor');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [draft, setDraft] = useState(() => draftOf(plan));
  const [saved, setSaved] = useState(() => JSON.stringify(draftOf(plan)));
  const [outline, setOutline] = useState<ScenarioKind | ''>('');
  const dirty = JSON.stringify(draft) !== saved;
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, onDirty]);

  const { content } = draft;
  const dir = draft.language === 'ar' ? 'rtl' : 'ltr';
  const text = { dir, lang: draft.language } as const;
  const setContent = (changes: Partial<Draft['content']>) =>
    setDraft((d) => ({ ...d, content: { ...d.content, ...changes } }));
  const setPoint = (key: string, changes: Partial<PlanAssemblyPointDto>) =>
    setContent({
      assemblyPoints: content.assemblyPoints.map((p) => (p.key === key ? { ...p, ...changes } : p)),
    });
  const setScenario = (key: string, changes: Partial<PlanScenario>) =>
    setContent({ scenarios: content.scenarios.map((s) => (s.key === key ? { ...s, ...changes } : s)) });

  const save = () => {
    const fire = Number(draft.fire);
    const evacuation = Number(draft.evacuation);
    if (![fire, evacuation].every((n) => Number.isInteger(n) && n >= L.intervalMin && n <= L.intervalMax)) {
      setError(te('intervalProblem'));
      return;
    }
    const sent = JSON.stringify(draft);
    run(
      planService.save(projectId, plan.id, {
        version: plan.version,
        language: draft.language,
        content: {
          ...content,
          assemblyPoints: content.assemblyPoints.map(({ placeName: _name, ...point }) => point),
        },
        changeNote: draft.changeNote,
        fireIntervalMonths: fire,
        evacuationIntervalMonths: evacuation,
      }),
      (next) => {
        setSaved(sent);
        onSaved(next);
      },
    );
  };

  const locate = (key: string) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setPoint(key, { latitude: coords.latitude, longitude: coords.longitude }),
      () => setError(te('locationFailed')),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const addScenario = () => {
    const kind = outline || 'other';
    const seed = kind === 'other' ? null : SCENARIO_OUTLINES[kind][draft.language];
    setContent({
      scenarios: [
        ...content.scenarios,
        {
          key: crypto.randomUUID(),
          kind,
          title: seed?.title ?? '',
          steps: seed ? seed.steps.map((s) => ({ ...s })) : [{ text: '', who: null }],
          confirmed: false,
        },
      ],
    });
    setOutline('');
  };

  return (
    <div className="flex flex-col gap-6 pb-24">
      <FormField id={`${ids}-language`} label={te('language')} hint={<p className="text-sm text-muted-foreground">{te('languageHint')}</p>}>
        <Select
          id={`${ids}-language`}
          value={draft.language}
          onChange={(e) => setDraft((d) => ({ ...d, language: e.target.value as PlanLanguage }))}
        >
          {PLAN_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {te(`languages.${l}`)}
            </option>
          ))}
        </Select>
      </FormField>

      <div id={partId('alarm')} className="scroll-mt-32">
        <FormField id={`${ids}-alarm`} label={t('alarm')} required hint={<p className="text-sm text-muted-foreground">{te('alarmHint')}</p>}>
          <Textarea
            id={`${ids}-alarm`}
            {...text}
            rows={4}
            value={content.alarm}
            maxLength={L.alarmMax}
            onChange={(e) => setContent({ alarm: e.target.value })}
          />
        </FormField>
      </div>

      <section id={partId('assembly_points')} className="flex scroll-mt-32 flex-col gap-3">
        <h3 className="text-lg font-semibold">{t('assemblyPoints')}</h3>
        {content.assemblyPoints.map((point, index) => (
          <div
            key={point.key}
            id={partId('assembly_point_name', point.key)}
            className="flex scroll-mt-32 flex-col gap-3 rounded-xl border border-border p-4"
          >
            <FormField id={`${point.key}-name`} label={te('pointName')} required>
              <Input
                id={`${point.key}-name`}
                {...text}
                value={point.name}
                maxLength={L.pointNameMax}
                onChange={(e) => setPoint(point.key, { name: e.target.value })}
              />
            </FormField>
            <FormField id={`${point.key}-directions`} label={te('directions')}>
              <Textarea
                id={`${point.key}-directions`}
                {...text}
                rows={2}
                value={point.directions ?? ''}
                maxLength={L.pointDirectionsMax}
                onChange={(e) => setPoint(point.key, { directions: e.target.value || null })}
              />
            </FormField>
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">{te('place')}</span>
              <PlacePicker
                projectId={projectId}
                value={point.place ?? {}}
                {...(point.placeName ? { inactiveLabel: point.placeName } : {})}
                onChange={(place) =>
                  setPoint(point.key, {
                    place: place.areaId
                      ? {
                          areaId: place.areaId,
                          locationId: place.locationId ?? null,
                          workZoneId: place.workZoneId ?? null,
                        }
                      : null,
                  })
                }
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => locate(point.key)}>
                <LocateFixed aria-hidden className="size-4" />
                {te('useLocation')}
              </Button>
              {point.latitude !== null && point.longitude !== null ? (
                <>
                  <bdi dir="ltr" className="text-sm tabular-nums">
                    {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
                  </bdi>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setPoint(point.key, { latitude: null, longitude: null })}
                  >
                    {te('clearLocation')}
                  </Button>
                </>
              ) : null}
              <span className="ms-auto">
                <RowButtons
                  index={index}
                  count={content.assemblyPoints.length}
                  name={point.name || te('pointNo', { number: index + 1 })}
                  onMove={(to) => setContent({ assemblyPoints: swap(content.assemblyPoints, index, to) })}
                  onRemove={() =>
                    setContent({ assemblyPoints: content.assemblyPoints.filter((p) => p.key !== point.key) })
                  }
                />
              </span>
            </div>
          </div>
        ))}
        {content.assemblyPoints.length < L.assemblyPointsMax ? (
          <Button
            variant="secondary"
            className="self-start"
            onClick={() =>
              setContent({
                assemblyPoints: [
                  ...content.assemblyPoints,
                  {
                    key: crypto.randomUUID(),
                    name: '',
                    directions: null,
                    place: null,
                    placeName: null,
                    latitude: null,
                    longitude: null,
                  },
                ],
              })
            }
          >
            <Plus aria-hidden className="size-5" />
            {te('addPoint')}
          </Button>
        ) : null}
      </section>

      <section id={partId('hospital')} className="flex scroll-mt-32 flex-col gap-3">
        <h3 className="text-lg font-semibold">{t('hospital')}</h3>
        <FormField id={`${ids}-hospital`} label={te('hospitalName')} required>
          <Input
            id={`${ids}-hospital`}
            {...text}
            value={content.hospital.name}
            maxLength={L.nameMax}
            onChange={(e) => setContent({ hospital: { ...content.hospital, name: e.target.value } })}
          />
        </FormField>
        <FormField id={`${ids}-hospital-directions`} label={te('hospitalDirections')} required>
          <Textarea
            id={`${ids}-hospital-directions`}
            {...text}
            rows={2}
            value={content.hospital.directions}
            maxLength={L.pointDirectionsMax}
            onChange={(e) => setContent({ hospital: { ...content.hospital, directions: e.target.value } })}
          />
        </FormField>
        <FormField id={`${ids}-hospital-phone`} label={te('hospitalPhone')}>
          <Input
            id={`${ids}-hospital-phone`}
            type="tel"
            dir="ltr"
            value={content.hospital.phone ?? ''}
            onChange={(e) => setContent({ hospital: { ...content.hospital, phone: e.target.value || null } })}
          />
        </FormField>
      </section>

      <section id={partId('scenarios')} className="flex scroll-mt-32 flex-col gap-3">
        <h3 className="text-lg font-semibold">{t('scenarios')}</h3>
        {content.scenarios.map((scenario, index) => (
          <ScenarioFields
            key={scenario.key}
            scenario={scenario}
            index={index}
            count={content.scenarios.length}
            language={draft.language}
            onChange={(changes) => setScenario(scenario.key, changes)}
            onMove={(to) => setContent({ scenarios: swap(content.scenarios, index, to) })}
            onRemove={() => setContent({ scenarios: content.scenarios.filter((s) => s.key !== scenario.key) })}
          />
        ))}
        {content.scenarios.length < L.scenariosMax ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <FormField id={`${ids}-outline`} label={te('outline')}>
              <Select id={`${ids}-outline`} value={outline} onChange={(e) => setOutline(e.target.value as ScenarioKind | '')}>
                <option value="">{te('blankScenario')}</option>
                {SCENARIO_KINDS.filter((k) => k !== 'other').map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`kinds.${kind}`)}
                  </option>
                ))}
              </Select>
            </FormField>
            <Button variant="secondary" onClick={addScenario}>
              <Plus aria-hidden className="size-5" />
              {te('addScenario')}
            </Button>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">{te('intervals')}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['fire', 'evacuation'] as const).map((type) => (
            <FormField key={type} id={`${ids}-${type}`} label={te(`interval.${type}`)} required>
              <Input
                id={`${ids}-${type}`}
                type="number"
                inputMode="numeric"
                dir="ltr"
                min={L.intervalMin}
                max={L.intervalMax}
                value={draft[type]}
                onChange={(e) => setDraft((d) => ({ ...d, [type]: e.target.value }))}
              />
            </FormField>
          ))}
        </div>
      </section>

      <FormField id={`${ids}-scope`} label={t('scope')}>
        <Textarea
          id={`${ids}-scope`}
          {...text}
          rows={3}
          value={content.scope ?? ''}
          maxLength={L.scopeMax}
          onChange={(e) => setContent({ scope: e.target.value || null })}
        />
      </FormField>
      {plan.revision > 0 ? (
        <div id={partId('change_note')} className="scroll-mt-32">
          <FormField id={`${ids}-change`} label={t('changeNote')} required>
            <Textarea
              id={`${ids}-change`}
              rows={3}
              value={draft.changeNote}
              maxLength={L.longReasonMax}
              onChange={(e) => setDraft((d) => ({ ...d, changeNote: e.target.value }))}
            />
          </FormField>
        </div>
      ) : null}

      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-background py-3">
        <Button disabled={saving || !dirty} onClick={save}>
          {tc('save')}
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {dirty ? te('unsaved') : te('allSaved')}
        </span>
      </div>
    </div>
  );
}

function RowButtons({
  index,
  count,
  name,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  name: string;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('emergency.plan.editor');
  return (
    <span className="flex">
      <Button variant="ghost" size="icon" disabled={index === 0} aria-label={t('moveUp', { name })} onClick={() => onMove(index - 1)}>
        <ArrowUp aria-hidden className="size-5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        disabled={index === count - 1}
        aria-label={t('moveDown', { name })}
        onClick={() => onMove(index + 1)}
      >
        <ArrowDown aria-hidden className="size-5" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t('remove', { name })} onClick={onRemove}>
        <Trash2 aria-hidden className="size-5" />
      </Button>
    </span>
  );
}

function ScenarioFields({
  scenario,
  index,
  count,
  language,
  onChange,
  onMove,
  onRemove,
}: {
  scenario: PlanScenario;
  index: number;
  count: number;
  language: PlanLanguage;
  onChange: (changes: Partial<PlanScenario>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('emergency.plan.editor');
  const text = { dir: language === 'ar' ? 'rtl' : 'ltr', lang: language } as const;
  const name = scenario.title || t('scenarioNo', { number: index + 1 });
  const setSteps = (steps: PlanScenario['steps']) => onChange({ steps });
  return (
    <div
      id={partId('scenario_title', scenario.key)}
      className="flex scroll-mt-32 flex-col gap-3 rounded-xl border border-border p-4"
    >
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <FormField id={`${scenario.key}-title`} label={t('scenarioTitle')} required>
            <Input
              id={`${scenario.key}-title`}
              {...text}
              value={scenario.title}
              maxLength={L.scenarioTitleMax}
              onChange={(e) => onChange({ title: e.target.value })}
            />
          </FormField>
        </div>
        <RowButtons index={index} count={count} name={name} onMove={onMove} onRemove={onRemove} />
      </div>
      <ol id={partId('scenario_steps', scenario.key)} className="flex scroll-mt-32 flex-col gap-3">
        {scenario.steps.map((step, stepIndex) => (
          <li key={stepIndex} className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{t('stepNo', { number: stepIndex + 1 })}</span>
              <RowButtons
                index={stepIndex}
                count={scenario.steps.length}
                name={t('stepNo', { number: stepIndex + 1 })}
                onMove={(to) => setSteps(swap(scenario.steps, stepIndex, to))}
                onRemove={() => setSteps(scenario.steps.filter((_, i) => i !== stepIndex))}
              />
            </div>
            <Textarea
              {...text}
              rows={2}
              aria-label={t('stepText', { number: stepIndex + 1 })}
              value={step.text}
              maxLength={L.stepMax}
              onChange={(e) =>
                setSteps(scenario.steps.map((s, i) => (i === stepIndex ? { ...s, text: e.target.value } : s)))
              }
            />
            <Input
              {...text}
              aria-label={t('stepWho', { number: stepIndex + 1 })}
              placeholder={t('who')}
              value={step.who ?? ''}
              maxLength={L.whoMax}
              onChange={(e) =>
                setSteps(
                  scenario.steps.map((s, i) => (i === stepIndex ? { ...s, who: e.target.value || null } : s)),
                )
              }
            />
          </li>
        ))}
      </ol>
      {scenario.steps.length < L.stepsMax ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => setSteps([...scenario.steps, { text: '', who: null }])}
        >
          <Plus aria-hidden className="size-4" />
          {t('addStep')}
        </Button>
      ) : null}
      {isUnchangedOutline(scenario) ? (
        <div id={partId('outline_unconfirmed', scenario.key)} className="flex scroll-mt-32 flex-col gap-2">
          {scenario.confirmed ? null : <Alert tone="warning">{t('outlineWarning')}</Alert>}
          <Checkbox
            id={`${scenario.key}-confirmed`}
            label={t('outlineConfirmed')}
            checked={scenario.confirmed}
            onChange={(e) => onChange({ confirmed: e.target.checked })}
          />
        </div>
      ) : null}
    </div>
  );
}
