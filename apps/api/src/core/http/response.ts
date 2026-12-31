import type { ApiSuccess, ResponseMeta } from '@hse/shared';
import type { Context } from 'hono';

const DEFAULT_MESSAGE = 'OK';

interface SuccessOptions {
  message?: string;
  meta?: ResponseMeta;
}

function envelope<TData>(data: TData, options: SuccessOptions): ApiSuccess<TData> {
  return {
    success: true,
    message: options.message ?? DEFAULT_MESSAGE,
    data,
    ...(options.meta ? { meta: options.meta } : {}),
  };
}

/** 200 with the standard success envelope (API Rules: success, message, data, meta). */
export function ok<TData>(c: Context, data: TData, options: SuccessOptions = {}) {
  return c.json(envelope(data, options), 200);
}

/** 201 for a created resource. */
export function created<TData>(c: Context, data: TData, options: SuccessOptions = {}) {
  return c.json(envelope(data, { message: 'Created', ...options }), 201);
}

/** 202 when work was accepted but its outcome is not revealed (e.g. "check your email"). */
export function accepted<TData>(c: Context, data: TData, options: SuccessOptions = {}) {
  return c.json(envelope(data, { message: 'Accepted', ...options }), 202);
}

/** An ASCII name for old software and the full name in UTF-8 (RFC 6266). */
export function contentDisposition(kind: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]+/g, '_').replace(/["\\%]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
