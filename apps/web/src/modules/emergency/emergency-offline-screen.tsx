'use client';

import type { EmergencyPackDto } from '@hse/shared';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/auth-provider';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { type KeptPack, listKeptPacks, refreshModulePacks } from '@/modules/offline/offline-profile';
import { useSync } from '@/modules/offline/sync-provider';

import { readEmergencyPack } from './emergency-offline';
import { AlarmNote, CallList } from './emergency-ui';
import { PlanReader } from './plan-reader';

const WARN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** T-149: the emergency information kept on this device, readable without a connection. */
export function EmergencyOfflineScreen() {
  const t = useTranslations('emergency');
  const { user } = useAuth();
  const { online } = useSync();
  const { dateTime } = useDateFormat();
  const id = useId();
  const asked = useSearchParams().get('project');
  const [projects, setProjects] = useState<KeptPack[] | null>(null);
  const [chosen, setChosen] = useState(asked ?? '');
  const [pack, setPack] = useState<{
    projectId: string;
    value: { data: EmergencyPackDto; fetchedAt: number } | null;
    old: boolean;
  } | null>(null);
  const userId = user?.id ?? null;
  const projectId = chosen || (projects?.length === 1 ? (projects[0]?.projectId ?? '') : '');

  useEffect(() => {
    if (!userId) return;
    listKeptPacks(userId).then(setProjects, () => setProjects([]));
  }, [userId]);
  useEffect(() => {
    if (!userId || !projectId) return;
    const state = { gone: false };
    const read = async () => {
      const value = await readEmergencyPack(userId, projectId).catch(() => null);
      if (!state.gone)
        setPack({ projectId, value, old: value !== null && Date.now() - value.fetchedAt > WARN_AFTER_MS });
    };
    void (async () => {
      // What is on the device first; then a fresh copy when there is a connection.
      await read();
      if (!online) return;
      await refreshModulePacks(userId, projectId, { force: true }).catch(() => undefined);
      await read();
    })();
    return () => {
      state.gone = true;
    };
  }, [userId, projectId, online]);

  if (!userId || projects === null) return <Spinner />;
  const shown = pack?.projectId === projectId ? pack : null;
  const project = projects.find((p) => p.projectId === projectId);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t('offline.title')}</h1>
      <AlarmNote />
      {projects.length === 0 && !projectId ? <Alert tone="warning">{t('offline.none')}</Alert> : null}
      {projects.length > 1 ? (
        <FormField id={id} label={t('offline.project')}>
          <Select id={id} value={projectId} onChange={(e) => setChosen(e.target.value)}>
            <option value="">{t('offline.choose')}</option>
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                {p.code} · {p.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : project ? (
        <p className="font-medium">
          <bdi dir="ltr">{project.code}</bdi> · <bdi>{project.name}</bdi>
        </p>
      ) : null}
      {projectId && !shown ? <Spinner /> : null}
      {shown && !shown.value ? <Alert tone="warning">{t('offline.missing')}</Alert> : null}
      {shown?.value ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t('offline.savedOn', { date: dateTime(shown.value.fetchedAt) })}
          </p>
          {shown.old ? <Alert tone="warning">{t('offline.old')}</Alert> : null}
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">{t('contacts.title')}</h2>
            {shown.value.data.contacts.length > 0 ? (
              <CallList contacts={shown.value.data.contacts} />
            ) : (
              <p>{t('contacts.emptyReader')}</p>
            )}
          </section>
          {shown.value.data.plan ? (
            <PlanReader
              content={shown.value.data.plan.content}
              language={shown.value.data.plan.language}
              name="offline-scenario"
            />
          ) : (
            <Alert tone="warning">{t('noPlan')}</Alert>
          )}
        </>
      ) : null}
    </div>
  );
}
