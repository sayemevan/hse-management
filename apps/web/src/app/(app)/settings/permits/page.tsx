import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { RequirePermission } from "@/modules/auth/require-permission";
import { PermitTemplatesScreen } from "@/modules/permits/templates-screen";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("permits.templates"))("title") };
}

/** US-047: permit templates. */
export default function Page() {
  return (
    <RequirePermission permission="permits.settings.manage">
      <PermitTemplatesScreen />
    </RequirePermission>
  );
}
