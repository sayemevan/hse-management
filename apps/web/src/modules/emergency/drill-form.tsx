'use client';

import {
  addIsoMonths,
  DRILL_TYPES,
  type DrillDto,
  type DrillOptionsDto,
  type DrillType,
  EMERGENCY_LIMITS,
  type PlaceSelection,
} from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { useAuth } from '@/modules/auth/auth-provider';
import { PlacePicker } from '@/modules/projects/place-picker';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';

import { fromLocalInput, toLocalInput } from './emergency-ui';
import { drillsService } from './emergency.service';

/** US-109: plan a drill, record one that was held, or change the plan before it is held. */
export function DrillFormDialog({
  projectId,
  mode,
  drill,
  canManage,
  onClose,
  onSaved,
}: {
  projectId: string;
  mode: 'plan' | 'record';
  drill: DrillDto | null;
  /** Only managers choose who coordinates and observes. */
  canManage: boolean;
  onClose: () => void;
  onSaved: (drill: DrillDto) => void;
}) {
  const t = useTranslations('emergency.drills.form');
  const td = useTranslations('emergency.drills');
  const tc = useTranslations('common');
  const ids = useId();
  const { user } = useAuth();
  const { error, saving, setError, run } = useSave();
  const [now] = useState(() => Date.now());
  const [options, setOptions] = useState<DrillOptionsDto | null>(null);
  const [type, setType] = useState<DrillType>(drill?.type ?? 'fire');
  const [title, setTitle] = useState(drill?.title ?? '');
  const [when, setWhen] = useState(
    toLocalInput(drill ? (mode === 'plan' ? drill.plannedAt : drill.heldAt) : mode === 'record' ? now : null),
  );
  const [announced, setAnnounced] = useState(drill?.announced ?? true);
  const [scenario, setScenario] = useState(drill?.scenario?.key ?? '');
  const [points, setPoints] = useState<string[]>(drill?.assemblyPoints.map((p) => p.key) ?? []);
  const [place, setPlace] = useState<PlaceSelection>(drill?.place ?? {});
  const [coordinator, setCoordinator] = useState(drill?.coordinator?.id ?? user?.id ?? '');
  const [observers, setObservers] = useState<string[]>(drill?.observers.map((o) => o.id) ?? []);
  const [objectives, setObjectives] = useState(drill?.objectives ?? '');
  useEffect(() => {
    drillsService.options(projectId).then(setOptions, () => setError(t('optionsFailed')));
  }, [projectId, setError, t]);

  const submit = () => {
    if (title.trim().length < EMERGENCY_LIMITS.titleMin) return setError(t('problems.title'));
    const at = fromLocalInput(when);
    if (at === null) return setError(t('problems.when'));
    if (mode === 'plan' && at < now && at !== drill?.plannedAt) return setError(t('problems.past'));
    if (mode === 'record' && at > Date.now() + EMERGENCY_LIMITS.futureToleranceMs)
      return setError(t('problems.future'));
    const details = {
      type,
      title: title.trim(),
      scenarioKey: scenario || null,
      place: place.areaId
        ? {
            areaId: place.areaId,
            locationId: place.locationId ?? null,
            workZoneId: place.workZoneId ?? null,
          }
        : null,
      assemblyPointKeys: points,
      objectives,
      ...(canManage && coordinator ? { coordinatorId: coordinator, observerIds: observers } : {}),
    };
    run(
      drill
        ? drillsService.update(projectId, drill.id, {
            ...details,
            version: drill.version,
            ...(mode === 'plan' ? { plannedAt: at, announced } : { heldAt: at }),
          })
        : drillsService.create(
            projectId,
            mode === 'plan'
              ? { mode, ...details, plannedAt: at, announced }
              : { mode, ...details, heldAt: at },
          ),
      onSaved,
    );
  };

  // Someone who may no longer record stays on the drill until they are replaced.
  const users = options?.users ?? [];
  const known = (id: string) => users.some((u) => u.id === id);
  const coordinators = [
    ...users,
    ...(drill?.coordinator && !known(drill.coordinator.id) ? [drill.coordinator] : []),
  ];
  return (
    <FormDialog
      open
      title={drill ? t('edit') : t(mode)}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      {!options ? <Spinner /> : null}
      <FormField id={`${ids}-type`} label={t('type')} required>
        <Select id={`${ids}-type`} value={type} onChange={(e) => setType(e.target.value as DrillType)}>
          {DRILL_TYPES.map((x) => (
            <option key={x} value={x}>
              {td(`type.${x}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-title`} label={t('title')} required>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={EMERGENCY_LIMITS.titleMax}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-when`} label={mode === 'plan' ? t('plannedAt') : t('heldAt')} required>
        <Input
          id={`${ids}-when`}
          type="datetime-local"
          dir="ltr"
          max={
            mode === 'plan'
              ? `${addIsoMonths(todayIso(), EMERGENCY_LIMITS.drillAheadMonths)}T23:59`
              : toLocalInput(now)
          }
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </FormField>
      {mode === 'plan' ? (
        <div className="flex flex-col gap-1">
          <Checkbox
            id={`${ids}-announced`}
            label={t('announced')}
            checked={announced}
            onChange={(e) => setAnnounced(e.target.checked)}
          />
          {announced ? null : <p className="text-sm text-muted-foreground">{t('unannouncedHint')}</p>}
        </div>
      ) : null}
      {options && !options.hasPlan ? <Alert tone="info">{t('noPlan')}</Alert> : null}
      {options && options.scenarios.length > 0 ? (
        <FormField id={`${ids}-scenario`} label={t('scenario')}>
          <Select id={`${ids}-scenario`} value={scenario} onChange={(e) => setScenario(e.target.value)}>
            <option value="">{t('noScenario')}</option>
            {drill?.scenario && !options.scenarios.some((s) => s.key === drill.scenario?.key) ? (
              <option value={drill.scenario.key}>{drill.scenario.title}</option>
            ) : null}
            {options.scenarios.map((s) => (
              <option key={s.key} value={s.key}>
                {s.title}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      {options && options.assemblyPoints.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t('assemblyPoints')}</legend>
          {options.assemblyPoints.map((p) => (
            <Checkbox
              key={p.key}
              id={`${ids}-${p.key}`}
              label={p.name}
              checked={points.includes(p.key)}
              onChange={(e) =>
                setPoints((all) => (e.target.checked ? [...all, p.key] : all.filter((x) => x !== p.key)))
              }
            />
          ))}
        </fieldset>
      ) : null}
      <FormField id={`${ids}-place`} label={t('place')}>
        <PlacePicker
          id={`${ids}-place`}
          projectId={projectId}
          value={place}
          onChange={setPlace}
          {...(drill?.placeName ? { inactiveLabel: drill.placeName } : {})}
        />
      </FormField>
      {canManage && options ? (
        <>
          <FormField id={`${ids}-coordinator`} label={t('coordinator')} required>
            <Select
              id={`${ids}-coordinator`}
              value={coordinator}
              onChange={(e) => {
                setCoordinator(e.target.value);
                setObservers((all) => all.filter((x) => x !== e.target.value));
              }}
            >
              {coordinators.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </FormField>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">
              {t('observers', { max: EMERGENCY_LIMITS.observersMax })}
            </legend>
            {users
              .filter((u) => u.id !== coordinator)
              .map((u) => (
                <Checkbox
                  key={u.id}
                  id={`${ids}-o-${u.id}`}
                  label={u.name}
                  checked={observers.includes(u.id)}
                  disabled={!observers.includes(u.id) && observers.length >= EMERGENCY_LIMITS.observersMax}
                  onChange={(e) =>
                    setObservers((all) => (e.target.checked ? [...all, u.id] : all.filter((x) => x !== u.id)))
                  }
                />
              ))}
          </fieldset>
        </>
      ) : null}
      <FormField id={`${ids}-objectives`} label={t('objectives')}>
        <Textarea
          id={`${ids}-objectives`}
          rows={3}
          value={objectives}
          maxLength={EMERGENCY_LIMITS.objectivesMax}
          onChange={(e) => setObjectives(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
