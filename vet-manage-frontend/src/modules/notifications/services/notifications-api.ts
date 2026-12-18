import { getJson, patchJson } from '../../../infrastructure/api/http-client';
import type { Notification, NotificationListOptions, RelatedRecord } from '../types';

export const notificationsApi = {
  list(options: boolean | NotificationListOptions = false) {
    const query = new URLSearchParams();
    if (typeof options === 'boolean') {
      if (options) query.set('unreadOnly', 'true');
    } else {
      if (options.readStatus) query.set('readStatus', options.readStatus);
      if (options.skip !== undefined) query.set('skip', String(options.skip));
      if (options.take !== undefined) query.set('take', String(options.take));
    }
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    return getJson<Notification[]>(`/notifications${suffix}`);
  },
  unreadCount() {
    return getJson<{ unreadCount: number }>('/notifications/unread-count');
  },
  markAsRead(id: string) {
    return patchJson<Notification, Record<string, never>>(`/notifications/${id}/read`, {});
  },
  relatedRecord(id: string) {
    return getJson<RelatedRecord>(`/notifications/${id}/related-record`);
  },
};
