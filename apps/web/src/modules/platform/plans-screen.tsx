'use client';

import { ErrorCode, planPricesRequestSchema, type PlatformPlanDto } from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { sizeParts, useMoney } from '@/modules/billing/money';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { ApiClientError } from '@/services/api-client';

import { platformCompaniesService } from './platform-companies.service';

const VAT = 0.15;
const loadPlans = () => platformCompaniesService.plans();

/** Platform → Plans (US-085): prices per month and year, without VAT. */
export function PlansScreen() {
  const t = useTranslations('platformPlans');
  const plans = useLoad(loadPlans, 'plans');
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      {plans.status !== 'ready' ? (
        <LoadStatus
          error={plans.status === 'error' ? plans.error : undefined}
          onRetry={plans.reload}
        />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-3">
          {plans.value.map((plan) => (
            <li key={plan.code}>
              <PlanCard initial={plan} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const asText = (price: number | null) => (price === null ? '' : price.toFixed(2));

function PlanCard({ initial }: { initial: PlatformPlanDto }) {
  const t = useTranslations('platformPlans');
  const ts = useTranslations('subscription');
  const errorMessage = useErrorMessage();
  const money = useMoney();
  const [plan, setPlan] = useState(initial);
  const [monthly, setMonthly] = useState(asText(initial.monthlyPrice));
  const [annual, setAnnual] = useState(asText(initial.annualPrice));
  const [errors, setErrors] = useState<{ monthlyPrice?: true; annualPrice?: true }>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const storage = sizeParts(plan.limits.storageBytes);
  const month = Number(monthly);
  const year = Number(annual);
  const changed = monthly !== asText(plan.monthlyPrice) || annual !== asText(plan.annualPrice);

  const show = (next: PlatformPlanDto) => {
    setPlan(next);
    setMonthly(asText(next.monthlyPrice));
    setAnnual(asText(next.annualPrice));
  };
  const save = async () => {
    const parsed = planPricesRequestSchema.safeParse({
      monthlyPrice: monthly.trim() || null,
      annualPrice: annual.trim() || null,
      updatedAt: plan.updatedAt,
    });
    setErrors(
      parsed.success
        ? {}
        : Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), true])),
    );
    if (!parsed.success) return;
    setSaving(true);
    setNotice(null);
    try {
      show(await platformCompaniesService.setPrices(plan.code, parsed.data));
      setNotice({ tone: 'success', text: t('saved') });
    } catch (error) {
      setNotice({ tone: 'danger', text: errorMessage(error) });
      if (error instanceof ApiClientError && error.code === ErrorCode.PLAN_CHANGED) {
        const fresh = await loadPlans().catch(() => []);
        const next = fresh.find((item) => item.code === plan.code);
        if (next) show(next);
      }
    } finally {
      setSaving(false);
    }
  };
  const priceField = (
    name: 'monthlyPrice' | 'annualPrice',
    value: string,
    onChange: (value: string) => void,
  ) => {
    const id = `${plan.code}-${name}`;
    const amount = Number(value);
    return (
      <FormField
        id={id}
        label={t(name)}
        error={errors[name] ? t('invalid') : null}
        hint={
          <p className="text-sm text-muted-foreground">
            {value.trim() === '' || !(amount > 0)
              ? t('notSet')
              : t('withVat', { price: money(Math.round(amount * (1 + VAT) * 100) / 100) })}
          </p>
        }
      >
        <Input
          id={id}
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          maxLength={10}
          value={value}
          invalid={errors[name] === true}
          aria-describedby={errors[name] ? `${id}-error` : undefined}
          onChange={(event) => {
            onChange(event.target.value);
            setErrors({});
          }}
        />
      </FormField>
    );
  };

  return (
    <Card className="flex h-full flex-col gap-4">
      <h2 className="text-lg font-semibold">{plan.name}</h2>
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
      {priceField('monthlyPrice', monthly, setMonthly)}
      {priceField('annualPrice', annual, setAnnual)}
      {month > 0 && year > month * 12 ? <Alert tone="warning">{t('yearHigher')}</Alert> : null}
      <dl className="flex flex-col gap-1 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{ts('users')}</dt>
          <dd>{plan.limits.users ?? t('unlimited')}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{ts('projects')}</dt>
          <dd>{plan.limits.projects ?? t('unlimited')}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{ts('storage')}</dt>
          <dd>{ts(storage.unit, { value: storage.value })}</dd>
        </div>
      </dl>
      <Button className="mt-auto" disabled={saving || !changed} onClick={() => void save()}>
        {saving ? <Spinner /> : null}
        {t('save')}
      </Button>
    </Card>
  );
}
