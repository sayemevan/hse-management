'use client';

import { useCallback, useState } from 'react';

import { useErrorMessage } from '@/modules/i18n/use-error-message';

/** One write at a time: its progress, its translated error, and what to do with the answer. */
export function useSave() {
  const errorMessage = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const run = useCallback(
    <T,>(call: Promise<T>, done: (value: T) => void) => {
      setSaving(true);
      setError(null);
      call
        .then(done, (failure: unknown) => setError(errorMessage(failure)))
        .finally(() => setSaving(false));
    },
    [errorMessage],
  );
  return { error, saving, setError, run };
}
