/** SQLite raises this for `json('…')`: a guard of the batch failed (T-58 pattern). */
export function isGuardFailure(error: unknown): boolean {
  const { message, cause } = (error ?? {}) as { message?: unknown; cause?: unknown };
  return [message, (cause as { message?: unknown } | undefined)?.message, cause].some(
    (text) => text !== undefined && /malformed JSON/i.test(String(text)),
  );
}
