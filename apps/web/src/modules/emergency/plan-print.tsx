'use client';

import type { EmergencyPlanDto, ProjectContactDto } from '@hse/shared';
import { useTranslations } from 'next-intl';

import { useRoleName } from './emergency-ui';

/** US-107: on paper the contacts and assembly points come first and every scenario is open. */
export function PlanPrint({
  title,
  plan,
  contacts,
}: {
  title: string;
  plan: EmergencyPlanDto;
  contacts: readonly ProjectContactDto[];
}) {
  const t = useTranslations('emergency');
  const roleName = useRoleName();
  const text = { dir: plan.language === 'ar' ? 'rtl' : 'ltr', lang: plan.language } as const;
  const { content } = plan;
  return (
    <div className="hidden flex-col gap-5 print:flex">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <section>
        <h2 className="text-lg font-semibold">{t('contacts.title')}</h2>
        <table className="w-full text-start">
          <tbody>
            {contacts.map((c) => (
              <tr key={c.id} className="border-b border-border">
                <td className="py-1">{roleName(c)}</td>
                <td className="py-1">
                  <bdi>{c.name}</bdi>
                </td>
                <td className="py-1 font-semibold">
                  <bdi dir="ltr">{[c.phone, c.phoneAlt].filter(Boolean).join(' / ')}</bdi>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2 className="text-lg font-semibold">{t('plan.assemblyPoints')}</h2>
        <ul {...text} className="list-disc ps-5">
          {content.assemblyPoints.map((p) => (
            <li key={p.key}>
              <strong>{p.name}</strong> {[p.directions, p.placeName].filter(Boolean).join(' · ')}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-lg font-semibold">{t('plan.hospital')}</h2>
        <p {...text}>
          <strong>{content.hospital.name}</strong> {content.hospital.directions}{' '}
          {content.hospital.phone ? <bdi dir="ltr">{content.hospital.phone}</bdi> : null}
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold">{t('plan.alarm')}</h2>
        <p {...text} className="whitespace-pre-line">
          {content.alarm}
        </p>
      </section>
      {content.scenarios.map((s) => (
        <section key={s.key} {...text} className="break-inside-avoid">
          <h2 className="text-lg font-semibold">{s.title}</h2>
          <ol className="list-decimal ps-6">
            {s.steps.map((step, index) => (
              <li key={index}>
                {step.text}
                {step.who ? ` (${step.who})` : ''}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
