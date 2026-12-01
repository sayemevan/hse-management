import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PermitScreen } from "@/modules/permits/permit-screen";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("permits.page"))("title") };
}

/** US-048 – US-052: the permit page. */
export default function Page() {
  return (
    <Suspense>
      <PermitScreen />
    </Suspense>
  );
}
