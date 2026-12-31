'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

/** A permission by its name; one that no longer exists by its code (US-084 FR-3). */
export function usePermissionName(): (code: string) => string {
  const t = useTranslations('permissions');
  return useCallback(
    (code) => {
      const key = `${code}.label` as 'projects.view.label';
      return t.has(key) ? t(key) : code;
    },
    [t],
  );
}
