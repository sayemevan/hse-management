'use client';

import type { EmergencyOverviewDto } from '@hse/shared';
import { AlertTriangle, Siren } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';

import { ContactsSection } from './contacts-section';
import { AlarmNote, AssemblyPoints, DrillCard, NextDrills } from './emergency-ui';
import { emergencyService } from './emergency.service';
import { HospitalCard } from './plan-reader';

function Part({
  title,
  link,
  href,
  children,
}: {
  title: string;
  link: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{title}</h3>
        <Link href={href} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          {link}
        </Link>
      </div>
      {children}
    </Card>
  );
}

/** PLT-42: Call, assembly points, plan, drills, equipment and response logs, in this order. */
export function EmergencyScreen() {
  const t = useTranslations('emergency');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const loaded = useLoad(
    useCallback(() => emergencyService.overview(project.id), [project.id]),
    project.id,
  );
  if (loaded.status === 'loading') return <Spinner />;
  if (loaded.status === 'error')
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert tone="danger">{errorMessage(loaded.error)}</Alert>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={loaded.reload}>
            {tc('retry')}
          </Button>
          <Link href={`/emergency?project=${project.id}`} className={buttonVariants({ variant: 'danger' })}>
            {t('offline.open')}
          </Link>
        </div>
      </div>
    );
  return <Overview key={project.id} initial={loaded.value} projectId={project.id} />;
}

function Overview({ initial, projectId }: { initial: EmergencyOverviewDto; projectId: string }) {
  const t = useTranslations('emergency');
  const readOnly = useReadOnly();
  const { calendarDate, date } = useDateFormat();
  const [contacts, setContacts] = useState(initial.contacts);
  const { access, plan, openPlan, equipment, responses, drills } = initial;
  const base = `/projects/${projectId}/emergency`;
  return (
    <div className="flex flex-col gap-6">
      {responses?.open.map((item) => (
        <Link
          key={item.id}
          href={`${base}/responses/${item.id}`}
          className="flex min-h-14 items-center gap-3 rounded-xl border-2 border-danger bg-danger-surface p-4 font-semibold text-danger-foreground"
        >
          <Siren aria-hidden className="size-6 shrink-0" />
          <span>
            {t('inProgress')}{' '}
            <bdi dir="ltr" className="font-mono">
              {item.reference}
            </bdi>{' '}
            · <bdi>{item.title}</bdi>
          </span>
        </Link>
      ))}
      <AlarmNote />
      <ContactsSection
        projectId={projectId}
        contacts={contacts}
        canManage={access.manage && !readOnly}
        onChange={setContacts}
      />
      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">{t('plan.assemblyPoints')}</h3>
        {initial.assemblyPoints.length > 0 ? (
          <AssemblyPoints points={initial.assemblyPoints} />
        ) : (
          <p className="text-muted-foreground">{t('noAssemblyPoints')}</p>
        )}
      </section>
      {initial.hospital ? <HospitalCard hospital={initial.hospital} /> : null}

      <Part title={t('plan.title')} link={plan ? t('openPlan') : t('seePlan')} href={`${base}/plan`}>
        {plan ? (
          <>
            <p>{t('planApproved', { revision: plan.revision, date: date(plan.approvedAt) })}</p>
            {plan.reviewOverdue ? (
              <p className="flex items-center gap-2 font-medium text-danger">
                <AlertTriangle aria-hidden className="size-5" />
                {t('reviewOverdue', { date: calendarDate(plan.reviewOn) })}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('reviewOn', { date: calendarDate(plan.reviewOn) })}
              </p>
            )}
          </>
        ) : (
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle aria-hidden className="size-5 text-warning" />
            {t('noPlan')}
          </p>
        )}
        {openPlan ? (
          <p className="text-sm">
            {t(openPlan.status === 'submitted' ? 'planWaiting' : 'planDraft', { revision: openPlan.revision })}
          </p>
        ) : null}
      </Part>

      <Part title={t('drills.title')} link={t('allDrills')} href={`${base}/drills`}>
        <NextDrills next={drills.next} />
        {drills.planned > 0 ? <p>{t('plannedDrills', { count: drills.planned })}</p> : null}
        {drills.last ? (
          <>
            <p className="text-sm text-muted-foreground">{t('lastDrill')}</p>
            <DrillCard drill={drills.last} projectId={projectId} />
          </>
        ) : (
          <p className="text-muted-foreground">{t('noDrills')}</p>
        )}
      </Part>

      {equipment ? (
        <Part title={t('equipment.title')} link={t('allEquipment')} href={`${base}/equipment`}>
          <p>{t('equipment.counts', { ...equipment })}</p>
        </Part>
      ) : null}

      {responses || access.record ? (
        <Part title={t('responses.title')} link={t('allResponses')} href={`${base}/responses`}>
          {responses ? <p>{t('responses.count', { count: responses.total })}</p> : null}
          {access.record && !readOnly ? (
            <Link href={`${base}/responses?new=true`} className={buttonVariants({ variant: 'danger' })}>
              <Siren aria-hidden className="size-5" />
              {t('responses.start')}
            </Link>
          ) : null}
        </Part>
      ) : null}
    </div>
  );
}
