import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { MyPermitsScreen } from "@/modules/permits/my-permits-screen";
import { CompanyOnly } from "@/modules/tenant/company-only";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("permits.mine"))("title") };
}

/** PLT-36: My permits. */
export default function Page() {
  return (
    <CompanyOnly>
      <Suspense>
        <MyPermitsScreen />
      </Suspense>
    </CompanyOnly>
  );
}
