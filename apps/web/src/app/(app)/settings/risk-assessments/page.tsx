import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { RequirePermission } from "@/modules/auth/require-permission";
import { HazardTypesScreen } from "@/modules/risk-assessments/hazard-types-screen";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations("riskAssessments.settings"))("title"),
  };
}

/** O-189: hazard types. */
export default function Page() {
  return (
    <RequirePermission permission="risk_assessments.settings.manage">
      <HazardTypesScreen />
    </RequirePermission>
  );
}
