import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ProjectRiskAssessmentsScreen } from "@/modules/risk-assessments/project-assessments-screen";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations("riskAssessments.register"))("title"),
  };
}

/** PLT-35: the project's Risk assessments tab. */
export default function Page() {
  return (
    <Suspense>
      <ProjectRiskAssessmentsScreen />
    </Suspense>
  );
}
