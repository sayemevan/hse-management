import type {
  NotificationDto,
  NotificationOpenDto,
  NotificationPageDto,
  NotificationPreferenceDto,
  NotificationPreferencesRequest,
  NotificationProjectDto,
} from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';

/** The filters of the notification center, as they stand in the address (US-071). */
export type NotificationFilters = Partial<
  Record<'category' | 'project' | 'from' | 'to' | 'hidden', string>
>;

const CHANGED = 'hse:notifications-changed';

/** The bell counts again as soon as something was read or marked. */
export function onNotificationsChanged(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

async function write(path: string, body?: unknown): Promise<unknown> {
  const { data } = await authorizedRequest(`/notifications${path}`, {
    method: 'POST',
    ...(body === undefined ? {} : { body }),
  });
  window.dispatchEvent(new Event(CHANGED));
  return data;
}

/** PLT-17, US-071: the signed-in user's own notifications. */
export const notificationsService = {
  async list(
    options: { unread?: boolean; before?: string | null; filters?: NotificationFilters } = {},
  ) {
    const query = new URLSearchParams({ limit: '25', ...options.filters });
    if (options.unread) query.set('unread', 'true');
    if (options.before) query.set('before', options.before);
    return (await authorizedRequest<NotificationPageDto>(`/notifications?${query.toString()}`))
      .data;
  },

  /** The latest ones, unread urgent ones first. */
  async bell(): Promise<NotificationDto[]> {
    return (await authorizedRequest<{ items: NotificationDto[] }>('/notifications/bell')).data
      .items;
  },

  async unreadCount(): Promise<number> {
    return (await authorizedRequest<{ count: number }>('/notifications/unread-count')).data.count;
  },

  async projects(): Promise<NotificationProjectDto[]> {
    return (await authorizedRequest<NotificationProjectDto[]>('/notifications/projects')).data;
  },

  async markUnread(id: string): Promise<void> {
    await write(`/${encodeURIComponent(id)}/unread`);
  },

  /** Within the filters; answers how many were marked. */
  async markAllRead({ category, hidden, ...rest }: NotificationFilters = {}): Promise<number> {
    const body = {
      ...rest,
      ...(category ? { category: category.split(',') } : {}),
      ...(hidden === 'true' ? { hidden: true } : {}),
    };
    return ((await write('/read-all', body)) as { marked: number }).marked;
  },

  async open(id: string): Promise<NotificationOpenDto> {
    return (
      await authorizedRequest<NotificationOpenDto>(`/notifications/${encodeURIComponent(id)}/open`)
    ).data;
  },
};

/** PLT-48: one's own choices, and the company's defaults. */
export const notificationPreferencesService = {
  async get(scope: PreferenceScope): Promise<NotificationPreferenceDto[]> {
    return (await authorizedRequest<NotificationPreferenceDto[]>(PREFERENCE_PATHS[scope])).data;
  },
  async save(
    scope: PreferenceScope,
    items: NotificationPreferencesRequest['items'],
  ): Promise<NotificationPreferenceDto[]> {
    return (
      await authorizedRequest<NotificationPreferenceDto[]>(PREFERENCE_PATHS[scope], {
        method: 'PUT',
        body: { items },
      })
    ).data;
  },
};

export type PreferenceScope = 'own' | 'company';
const PREFERENCE_PATHS: Record<PreferenceScope, string> = {
  own: '/me/notification-preferences',
  company: '/company/notification-defaults',
};
