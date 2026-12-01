"use client";

import {
  MY_RISK_ASSESSMENT_TABS,
  type MyRiskAssessmentsPageDto,
  type MyRiskAssessmentTab,
} from "@hse/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { cn } from "@/utils/cn";

import { AssessmentCard } from "./risk-assessment-ui";
import { riskAssessmentsService } from "./risk-assessments.service";

/** PLT-35: My risk assessments — Mine, To approve, Review due. */
export function MyRiskAssessmentsScreen() {
  const t = useTranslations("riskAssessments.mine");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("tab");
  const tab: MyRiskAssessmentTab = (
    MY_RISK_ASSESSMENT_TABS as readonly string[]
  ).includes(requested ?? "")
    ? (requested as MyRiskAssessmentTab)
    : "mine";
  const [page, setPage] = useState<MyRiskAssessmentsPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    riskAssessmentsService.mine(tab).then(
      (result) => {
        setPage(result);
        setError(null);
      },
      (failure: unknown) => {
        setError(errorMessage(failure));
      },
    );
  }, [tab, errorMessage]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <div className="flex flex-wrap gap-2" role="tablist">
        {MY_RISK_ASSESSMENT_TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => {
              setPage(null);
              router.replace(`/risk-assessments?tab=${name}`);
            }}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium",
              tab === name
                ? "border-primary bg-primary text-white"
                : "border-border hover:bg-muted",
            )}
          >
            {t(`tabs.${name}`)}
            {page ? (
              <span className="tabular-nums">{page.counts[name]}</span>
            ) : null}
          </button>
        ))}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        <div className="flex items-center gap-3" role="status">
          <Spinner />
          {tc("loading")}
        </div>
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t(`empty.${tab}`)}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {page.items.map((item) => (
            <AssessmentCard key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}
