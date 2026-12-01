import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { RiskAssessmentScreen } from "@/modules/risk-assessments/assessment-screen";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("riskAssessments.page"))("title") };
}

/** US-059 – US-063: the risk assessment page. */
export default function Page() {
  return (
    <Suspense>
      <RiskAssessmentScreen />
    </Suspense>
  );
}
