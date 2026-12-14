import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionToken } from './session-token';

describe('session refresh · HU-24', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reports central identity outage distinctly from an expired refresh session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
    await expect(sessionToken.refresh()).rejects.toThrow('El servicio de usuarios no está disponible. Intente más tarde');
  });

  it('returns no session for an absent or expired refresh cookie', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    await expect(sessionToken.refresh()).resolves.toBeNull();
  });

  it('notifies the auth provider to remove protected data when identity later becomes unavailable', () => {
    const listener = vi.fn();
    const unsubscribe = sessionToken.onUnavailable(listener);
    sessionToken.unavailable();
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });
});
