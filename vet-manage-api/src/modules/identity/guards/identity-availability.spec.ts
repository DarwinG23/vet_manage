import { describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { PermissionsGuard } from './permissions.guard.js';

const unavailable = 'El servicio de usuarios no está disponible. Intente más tarde';

describe('Identity availability · HU-24', () => {
  it('fails closed with 503 when the active user lookup is unavailable', async () => {
    const guard = new JwtAuthGuard(
      { verify: vi.fn().mockResolvedValue('user-1') } as never,
      { findActiveUser: vi.fn().mockRejectedValue(new Error('identity unavailable')) } as never,
    );
    const context = { switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer valid' } }) }) } as never;

    await expect(guard.canActivate(context)).rejects.toMatchObject({ statusCode: 503, message: unavailable });
  });

  it('fails closed with 503 when central permission lookup is unavailable', async () => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(['inventory:read']) } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector, { getPermissionKeys: vi.fn().mockRejectedValue(new Error('identity unavailable')) } as never);
    const context = {
      getHandler: vi.fn(), getClass: vi.fn(),
      switchToHttp: () => ({ getRequest: () => ({ user: { id: 'user-1' } }) }),
    } as never;

    await expect(guard.canActivate(context)).rejects.toMatchObject({ statusCode: 503, message: unavailable });
  });
});
