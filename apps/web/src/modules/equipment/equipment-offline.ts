import { EQUIPMENT_PACK, type EquipmentPackDto } from '@hse/shared';

import { publicEnv } from '@/config/public-env';
import { syncAccessToken } from '@/modules/auth/auth-session';
import { readReference } from '@/modules/offline/device-store';
import { registerReferencePack } from '@/modules/offline/registry';

/** T-138: the project's equipment on the device, for starting an inspection offline. */
export async function readEquipmentPack(
  userId: string,
  projectId: string,
): Promise<EquipmentPackDto | null> {
  return (await readReference<EquipmentPackDto>(userId, EQUIPMENT_PACK, projectId))?.data ?? null;
}

export function registerEquipment(): void {
  registerReferencePack({
    key: EQUIPMENT_PACK,
    scope: 'project',
    async load(projectId, etag) {
      const token = await syncAccessToken().catch(() => null);
      if (!token) return 'unchanged';
      const headers: Record<string, string> = { authorization: `Bearer ${token}` };
      if (etag) headers['if-none-match'] = etag;
      const response = await fetch(
        `${publicEnv.apiBaseUrl}/projects/${projectId}/equipment/offline-pack`,
        {
          headers,
          credentials: 'same-origin',
        },
      );
      if (response.status === 304) return 'unchanged';
      // No longer allowed to see it: nothing stays on the device.
      if (response.status === 403 || response.status === 404)
        return { data: { items: [], generatedAt: 0 }, etag: null };
      if (!response.ok) return 'unchanged';
      const body = (await response.json()) as { data: EquipmentPackDto };
      return { data: body.data, etag: response.headers.get('ETag') };
    },
  });
}
