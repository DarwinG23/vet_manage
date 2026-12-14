import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJson } from './http-client';
import { sessionToken } from './session-token';

describe('HTTP session failures · HU-24', () => {
  afterEach(() => {
    sessionToken.clear();
    vi.unstubAllGlobals();
  });

  it('hides the authenticated session when central identity returns unavailable', async () => {
    const unavailable = vi.fn();
    const unsubscribe = sessionToken.onUnavailable(unavailable);
    sessionToken.set('access-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      success: false, statusCode: 503, message: 'El servicio de usuarios no está disponible. Intente más tarde',
      code: 'USER_SERVICE_UNAVAILABLE',
    }), { status: 503, headers: { 'Content-Type': 'application/json' } })));

    await expect(getJson('/inventory/products')).rejects.toMatchObject({ status: 503, code: 'USER_SERVICE_UNAVAILABLE' });
    expect(unavailable).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('fails closed and marks the session unavailable when the API cannot be reached', async () => {
    const unavailable = vi.fn();
    const unsubscribe = sessionToken.onUnavailable(unavailable);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(getJson('/inventory/products')).rejects.toMatchObject({
      status: 503, message: 'El servicio de usuarios no está disponible. Intente más tarde',
    });
    expect(unavailable).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('shows the central service message when login or session validation returns a server error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      success: false, statusCode: 500, message: 'Error interno del servidor',
    }), { status: 500, headers: { 'Content-Type': 'application/json' } })));

    await expect(getJson('/auth/me')).rejects.toMatchObject({
      status: 503, code: 'USER_SERVICE_UNAVAILABLE',
      message: 'El servicio de usuarios no está disponible. Intente más tarde',
    });
  });
});
