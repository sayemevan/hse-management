import { EMERGENCY_PACK, type EmergencyPackDto } from '@hse/shared';

import { publicEnv } from '@/config/public-env';
import { syncAccessToken } from '@/modules/auth/auth-session';
import { readReference } from '@/modules/offline/device-store';
import { registerReferencePack } from '@/modules/offline/registry';

export const EMERGENCY_ROUTE = '/emergency';

/** T-149: contacts, assembly points, the hospital and the approved plan, with when they were saved. */
export async function readEmergencyPack(
  userId: string,
  projectId: string,
): Promise<{ data: EmergencyPackDto; fetchedAt: number } | null> {
  const row = await readReference<EmergencyPackDto>(userId, EMERGENCY_PACK, projectId);
  // `generatedAt: 0` marks a project whose emergency page this user may no longer see.
  return row && row.data.generatedAt > 0 ? { data: row.data, fetchedAt: row.fetchedAt } : null;
}

export function registerEmergency(): void {
  registerReferencePack({
    key: EMERGENCY_PACK,
    scope: 'project',
    async load(projectId, etag) {
      const token = await syncAccessToken().catch(() => null);
      if (!token) return 'unchanged';
      const headers: Record<string, string> = { authorization: `Bearer ${token}` };
      if (etag) headers['if-none-match'] = etag;
      const response = await fetch(
        `${publicEnv.apiBaseUrl}/projects/${projectId}/emergency/offline-pack`,
        { headers, credentials: 'same-origin' },
      );
      if (response.status === 304) return 'unchanged';
      // No longer allowed to see it: nothing stays on the device.
      if (response.status === 403 || response.status === 404) {
        const empty: EmergencyPackDto = { contacts: [], plan: null, generatedAt: 0 };
        return { data: empty, etag: null };
      }
      if (!response.ok) return 'unchanged';
      const body = (await response.json()) as { data: EmergencyPackDto };
      return { data: body.data, etag: response.headers.get('ETag') };
    },
  });
}
