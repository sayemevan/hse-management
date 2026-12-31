import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { CalendarScreen } from '@/modules/calendar/calendar-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('calendar'))('title') };
}

/** US-118: the calendar. */
export default function Page() {
  return (
    <Suspense>
      <CalendarScreen />
    </Suspense>
  );
}
