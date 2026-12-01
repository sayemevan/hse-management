import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ProjectPermitsScreen } from "@/modules/permits/project-permits-screen";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("permits.register"))("title") };
}

/** PLT-36: the project's Permits tab. */
export default function Page() {
  return (
    <Suspense>
      <ProjectPermitsScreen />
    </Suspense>
  );
}
