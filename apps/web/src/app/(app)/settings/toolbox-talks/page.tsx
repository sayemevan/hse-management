import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { RequirePermission } from '@/modules/auth/require-permission';
import { ToolboxTalkTopicsScreen } from '@/modules/toolbox-talks/topics-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('toolboxTalks.topics'))('title') };
}

/** US-086: the toolbox talk topic library. */
export default function Page() {
  return (
    <RequirePermission permission="toolbox_talks.settings.manage">
      <ToolboxTalkTopicsScreen />
    </RequirePermission>
  );
}
