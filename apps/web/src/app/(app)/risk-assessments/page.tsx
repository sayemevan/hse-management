import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { MyRiskAssessmentsScreen } from "@/modules/risk-assessments/my-assessments-screen";
import { CompanyOnly } from "@/modules/tenant/company-only";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("riskAssessments.mine"))("title") };
}

/** PLT-35: My risk assessments. */
export default function Page() {
  return (
    <CompanyOnly>
      <Suspense>
        <MyRiskAssessmentsScreen />
      </Suspense>
    </CompanyOnly>
  );
}
