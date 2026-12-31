'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

/** "Temporarily locked, 12 minutes left": counts down by itself and ends by itself (US-115). */
export function LockLeft({ until }: { until: number | null }) {
  const t = useTranslations('userAccess.security');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, [until]);
  if (until === null || until <= now) return null;
  return (
    <span className="inline-flex items-center gap-1 text-sm font-medium text-danger">
      <Lock aria-hidden className="size-4" />
      {t('lockedLeft', { minutes: Math.ceil((until - now) / 60_000) })}
    </span>
  );
}
