'use client';

import type { PlatformCompanyDetailDto } from '@hse/shared';
import { ArrowLeft, Ban, CalendarPlus, History, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useLoad } from '@/modules/app/use-load';
import { sizeParts, useMoney } from '@/modules/billing/money';
import { PaymentStatusBadge } from '@/modules/billing/status-badges';

import { ExtendTrialDialog, LiftDialog, SuspendDialog } from './company-dialogs';
import { CompanyStates } from './company-status-badge';
import { platformCompaniesService } from './platform-companies.service';
import { usePlatformDate } from './use-platform-date';

/** Platform → Companies → a company (US-116, US-117): no work records, no list of its people. */
export function CompanyScreen({ id }: { id: string }) {
  const t = useTranslations('platformCompanies');
  const loaded = useLoad(
    useCallback(() => platformCompaniesService.detail(id), [id]),
    id,
  );
  const [changed, setChanged] = useState<PlatformCompanyDetailDto | null>(null);
  const company = changed ?? (loaded.status === 'ready' ? loaded.value : null);
  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/platform/companies"
        className="inline-flex items-center gap-2 self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t('back')}
      </Link>
      {company ? (
        <Details
          company={company}
          onChange={setChanged}
          onReload={() => {
            setChanged(null);
            loaded.reload();
          }}
        />
      ) : (
        <LoadStatus
          error={loaded.status === 'error' ? loaded.error : undefined}
          onRetry={loaded.reload}
        />
      )}
    </div>
  );
}

function Details({
  company,
  onChange,
  onReload,
}: {
  company: PlatformCompanyDetailDto;
  onChange: (company: PlatformCompanyDetailDto) => void;
  onReload: () => void;
}) {
  const t = useTranslations('platformCompanies');
  const ts = useTranslations('subscription');
  const date = usePlatformDate();
  const deadline = (time: number | null) => date(time, company.timeZone);
  const money = useMoney();
  const [dialog, setDialog] = useState<'suspend' | 'lift' | 'extend' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const suspended = company.status === 'suspended';
  const { usage, limits, trial, trialEndsAt } = company;
  const close = () => {
    setDialog(null);
    // A refused change usually means that the page is old.
    onReload();
  };
  const done = (text: string) => (next: PlatformCompanyDetailDto) => {
    setDialog(null);
    onChange(next);
    setNotice(text);
  };
  const size = (bytes: number) => {
    const { unit, value } = sizeParts(bytes);
    return ts(unit, { value });
  };
  const count = (used: number, limit: number | null) =>
    limit === null ? ts('unlimited', { used }) : ts('of', { used, limit });

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">
          <bdi>{company.name}</bdi>
        </h1>
        <bdi dir="ltr" className="self-start text-muted-foreground">
          {company.slug}
        </bdi>
        <CompanyStates status={company.status} state={company.state} />
      </div>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {trial.blocked === null && trialEndsAt !== null ? (
          <Button onClick={() => setDialog('extend')}>
            <CalendarPlus aria-hidden className="size-5" />
            {t('extend.open')}
          </Button>
        ) : null}
        {suspended ? (
          <Button onClick={() => setDialog('lift')}>
            <RotateCcw aria-hidden className="size-5" />
            {t('lift.action')}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => setDialog('suspend')}>
            <Ban aria-hidden className="size-5" />
            {t('suspend.action')}
          </Button>
        )}
        <Link
          href={`/platform/audit-log?company=${company.id}`}
          className={buttonVariants({ variant: 'ghost' })}
        >
          <History aria-hidden className="size-5" />
          {t('auditLog')}
        </Link>
      </div>
      {trial.blocked ? (
        <p className="text-sm text-muted-foreground">{t(`extend.blocked.${trial.blocked}`)}</p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t('sections.subscription')}>
          <p className="text-sm text-muted-foreground">
            {t('zoneNote', { zone: `\u2066${company.timeZone}\u2069` })}
          </p>
          <dl className="flex flex-col gap-2">
            <Line label={t('columns.plan')}>
              {company.billingCycle
                ? `${company.planName} · ${ts(`pay.cycles.${company.billingCycle}`)}`
                : company.planName}
            </Line>
            <Line label={ts('trialEnds')}>{deadline(trialEndsAt)}</Line>
            {company.currentPeriodEnd !== null ? (
              <Line label={ts('periodEnds')}>{deadline(company.currentPeriodEnd)}</Line>
            ) : null}
            {company.state === 'grace' ? (
              <Line label={ts('graceEnds')}>{deadline(company.graceEndsAt)}</Line>
            ) : null}
            {company.state === 'read_only' ? (
              <Line label={ts('readOnlySince')}>{deadline(company.readOnlySince)}</Line>
            ) : null}
            <Line label={ts('users')}>{count(usage.users, limits.users)}</Line>
            <Line label={ts('projects')}>{count(usage.projects, limits.projects)}</Line>
            <Line label={ts('storage')}>
              {ts('of', { used: size(usage.storageBytes), limit: size(limits.storageBytes) })}
            </Line>
          </dl>
        </Section>
        <Section title={t('sections.contact')}>
          <dl className="flex flex-col gap-2">
            <Line label={t('city')}>
              {[company.city, company.countryCode].filter(Boolean).join(' · ') || '—'}
            </Line>
            <Line label={t('email')}>
              <bdi dir="ltr">{company.contactEmail ?? '—'}</bdi>
            </Line>
            <Line label={t('phone')}>
              <bdi dir="ltr">{company.contactPhone ?? '—'}</bdi>
            </Line>
            <Line label={t('timeZone')}>
              <bdi dir="ltr">{company.timeZone}</bdi>
            </Line>
            <Line label={t('created')}>{date(company.createdAt)}</Line>
          </dl>
          <h3 className="mt-2 font-medium">{t('administrators')}</h3>
          <ul className="flex flex-col gap-1">
            {company.administrators.map((person) => (
              <li key={person.id} className="break-all">
                <bdi>{person.fullName}</bdi>{' '}
                <bdi dir="ltr" className="text-sm text-muted-foreground">
                  {person.email}
                </bdi>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t('sections.payments')} empty={company.payments.length === 0}>
          <ul className="divide-y divide-border">
            {company.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center gap-2 py-2">
                <Link
                  href={`/platform/payments/${payment.id}`}
                  className="flex-1 font-medium text-primary underline-offset-4 hover:underline"
                >
                  {money(payment.amount)}
                </Link>
                <span className="text-sm text-muted-foreground">{date(payment.submittedAt)}</span>
                <PaymentStatusBadge status={payment.status} />
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t('sections.extensions')} empty={company.extensions.length === 0}>
          <ul className="divide-y divide-border">
            {company.extensions.map((extension) => (
              <li key={extension.id} className="flex flex-col gap-0.5 py-2">
                <span className="font-medium">
                  {t('extensionLine', { days: extension.days, date: deadline(extension.newEnd) })}
                </span>
                <bdi className="break-words">{extension.reason}</bdi>
                <By name={extension.createdByName} at={date(extension.createdAt)} />
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t('sections.suspensions')} empty={company.suspensions.length === 0}>
          <ul className="divide-y divide-border">
            {company.suspensions.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 py-2">
                <bdi className="font-medium break-words">{item.reason}</bdi>
                <By name={item.suspendedByName} at={date(item.suspendedAt)} />
                <span className="text-sm text-muted-foreground">
                  {t(item.reasonSent ? 'reasonSent' : 'reasonNotSent')}
                </span>
                {item.liftedAt !== null ? (
                  <span className="mt-1 flex flex-col">
                    <span className="text-sm font-medium">{t('lifted')}</span>
                    <By name={item.liftedByName} at={date(item.liftedAt)} />
                    {item.liftNote ? <bdi className="break-words">{item.liftNote}</bdi> : null}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      {dialog === 'suspend' ? (
        <SuspendDialog company={company} onClose={close} onDone={done(t('suspend.done'))} />
      ) : null}
      {dialog === 'lift' ? (
        <LiftDialog company={company} onClose={close} onDone={done(t('lift.done'))} />
      ) : null}
      {dialog === 'extend' && trialEndsAt !== null ? (
        <ExtendTrialDialog
          company={company}
          trialEndsAt={trialEndsAt}
          onClose={close}
          onDone={done(t('extend.done'))}
        />
      ) : null}
    </>
  );
}

function By({ name, at }: { name: string | null; at: string }) {
  return (
    <span className="text-sm text-muted-foreground">
      {name ? (
        <>
          <bdi>{name}</bdi>
          {' · '}
        </>
      ) : null}
      {at}
    </span>
  );
}

function Section({
  title,
  empty = false,
  children,
}: {
  title: string;
  empty?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('platformCompanies');
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {empty ? <p className="text-muted-foreground">{t('nothing')}</p> : children}
    </Card>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:gap-4">
      <dt className="text-sm text-muted-foreground sm:w-36 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
