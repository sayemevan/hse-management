import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { SettingsScreen } from '@/modules/app/settings-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('settingsPage'))('title') };
}

/** US-085: the settings pages the reader may open. */
export default function SettingsPage() {
  return <SettingsScreen />;
}
