import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getJson } from '../../../infrastructure/api/http-client';
import { notificationsApi } from './notifications-api';

vi.mock('../../../infrastructure/api/http-client', () => ({
  getJson: vi.fn().mockResolvedValue([]),
  patchJson: vi.fn(),
}));

describe('notificationsApi.list', () => {
  beforeEach(() => vi.clearAllMocks());

  it('serializes the read filter and page parameters', async () => {
    await notificationsApi.list({ readStatus: 'READ', skip: 50, take: 50 });

    expect(getJson).toHaveBeenCalledWith('/notifications?readStatus=READ&skip=50&take=50');
  });

  it('keeps unreadOnly calls compatible and defaults to all notifications', async () => {
    await notificationsApi.list(true);
    expect(getJson).toHaveBeenLastCalledWith('/notifications?unreadOnly=true');

    await notificationsApi.list();
    expect(getJson).toHaveBeenLastCalledWith('/notifications');
  });
});
