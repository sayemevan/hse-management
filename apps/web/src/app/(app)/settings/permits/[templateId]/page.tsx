import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { RequirePermission } from "@/modules/auth/require-permission";
import { PermitTemplateEditorScreen } from "@/modules/permits/template-editor-screen";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("permits.editor"))("title") };
}

/** US-047: one permit template. */
export default function Page() {
  return (
    <RequirePermission permission="permits.settings.manage">
      <PermitTemplateEditorScreen />
    </RequirePermission>
  );
}
