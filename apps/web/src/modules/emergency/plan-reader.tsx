'use client';

import type { EmergencyPlanDto, PlanLanguage } from '@hse/shared';
import { ChevronDown, Hospital, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { AssemblyPoints } from './emergency-ui';

/** US-107: assembly points first, then the scenarios, one open at a time, in large steps. */
export function PlanReader({
  content,
  language,
  name,
}: {
  content: EmergencyPlanDto['content'];
  language: PlanLanguage;
  /** Groups the scenarios so opening one closes the other. */
  name: string;
}) {
  const t = useTranslations('emergency.plan');
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const text = { dir, lang: language } as const;
  return (
    <div className="flex flex-col gap-6">
      {content.assemblyPoints.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">{t('assemblyPoints')}</h3>
          <AssemblyPoints points={content.assemblyPoints} language={language} />
        </section>
      ) : null}
      {content.alarm ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold">{t('alarm')}</h3>
          <p {...text} className="whitespace-pre-line text-lg">
            {content.alarm}
          </p>
        </section>
      ) : null}
      {content.scenarios.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">{t('scenarios')}</h3>
          {content.scenarios.map((scenario) => (
            <details key={scenario.key} name={name} className="group rounded-xl border border-border">
              <summary {...text} className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-lg font-semibold">
                {scenario.title}
                <ChevronDown aria-hidden className="size-6 shrink-0 group-open:rotate-180" />
              </summary>
              <ol {...text} className="flex flex-col gap-4 px-4 pb-4">
                {scenario.steps.map((step, index) => (
                  <li key={index} className="flex gap-3 text-lg">
                    <span
                      aria-hidden
                      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-semibold tabular-nums text-white"
                    >
                      {index + 1}
                    </span>
                    <span className="flex flex-col pt-1">
                      <span className="whitespace-pre-line">{step.text}</span>
                      {step.who ? <span className="text-base text-muted-foreground">{step.who}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            </details>
          ))}
        </section>
      ) : null}
      <HospitalCard hospital={content.hospital} language={language} />
      {content.scope ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold">{t('scope')}</h3>
          <p {...text} className="whitespace-pre-line">
            {content.scope}
          </p>
        </section>
      ) : null}
    </div>
  );
}

export function HospitalCard({
  hospital,
  language,
}: {
  hospital: EmergencyPlanDto['content']['hospital'];
  language?: PlanLanguage | undefined;
}) {
  const t = useTranslations('emergency');
  if (!hospital.name) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-lg font-semibold">{t('plan.hospital')}</h3>
      <div className="flex gap-3 rounded-xl border border-border p-4">
        <Hospital aria-hidden className="mt-1 size-6 shrink-0" />
        <span className="flex flex-col gap-1" {...(language ? { lang: language } : {})}>
          <bdi className="font-semibold">{hospital.name}</bdi>
          <bdi className="whitespace-pre-line">{hospital.directions}</bdi>
          {hospital.phone ? (
            <a
              href={`tel:${hospital.phone}`}
              aria-label={t('contacts.callLabel', { name: hospital.name, phone: hospital.phone })}
              className="inline-flex min-h-14 items-center gap-2 text-lg font-semibold text-primary"
            >
              <Phone aria-hidden className="size-5" />
              <bdi dir="ltr">{hospital.phone}</bdi>
            </a>
          ) : null}
        </span>
      </div>
    </section>
  );
}
