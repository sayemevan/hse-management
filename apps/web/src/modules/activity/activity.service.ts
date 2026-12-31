'use client';

import type { ActivityCenterOptionsDto, ActivityCenterPageDto } from '@hse/shared';
import { useEffect, useState } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';
import { authorizedRequest } from '@/modules/auth/auth-session';
import { useCompany } from '@/modules/tenant/tenant-provider';

/** US-119. */
export const activityService = {
  async list(filters: Record<string, string>, before: string | null): Promise<ActivityCenterPageDto> {
    const query = new URLSearchParams({ ...filters, ...(before ? { before } : {}) }).toString();
    return (
      await authorizedRequest<ActivityCenterPageDto>(query ? `/activity?${query}` : '/activity')
    ).data;
  },
  async options(): Promise<ActivityCenterOptionsDto> {
    return (await authorizedRequest<ActivityCenterOptionsDto>('/activity/options')).data;
  },
};

const known = new Map<string, boolean>();

/** Whether this person has an activity center, for the links to it; asked once per sign-in. */
export function useHasActivity(): boolean {
  const { user } = useAuth();
  const company = useCompany();
  const id = company ? (user?.id ?? null) : null;
  const [has, setHas] = useState(() => (id ? (known.get(id) ?? false) : false));
  useEffect(() => {
    if (!id) return;
    const effect = { cancelled: false };
    activityService.options().then(
      ({ groups }) => {
        known.set(id, groups.length > 0);
        if (!effect.cancelled) setHas(groups.length > 0);
      },
      () => undefined,
    );
    return () => {
      effect.cancelled = true;
    };
  }, [id]);
  return has;
}
