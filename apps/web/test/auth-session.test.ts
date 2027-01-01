import { ErrorCode } from '@hse/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearAccessToken, restoreAccessToken } from '../src/modules/auth/auth-session';

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refused = (status: number, code: ErrorCode) =>
  answer(status, { success: false, error: { code, message: 'x' }, requestId: 'r' });
const token = () =>
  answer(200, { success: true, data: { accessToken: 't', accessTokenExpiresAt: Date.now() + 900_000 } });

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
});

describe('opening the app (US-001, T-7)', () => {
  it('waits and tries again when refreshing is limited, instead of ending the session', async () => {
    const fetch = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(refused(429, ErrorCode.RATE_LIMITED))
      .mockResolvedValueOnce(refused(429, ErrorCode.RATE_LIMITED))
      .mockResolvedValueOnce(token());
    vi.stubGlobal('fetch', fetch);
    await expect(restoreAccessToken(1)).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('gives up after a while', async () => {
    const fetch = vi.fn(() => Promise.resolve(refused(429, ErrorCode.RATE_LIMITED)));
    vi.stubGlobal('fetch', fetch);
    await expect(restoreAccessToken(1)).rejects.toMatchObject({ code: ErrorCode.RATE_LIMITED });
    expect(fetch).toHaveBeenCalledTimes(13);
  });

  it('asks once when the session is really over', async () => {
    const fetch = vi.fn(() => Promise.resolve(refused(401, ErrorCode.SESSION_EXPIRED)));
    vi.stubGlobal('fetch', fetch);
    await expect(restoreAccessToken(1)).resolves.toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
