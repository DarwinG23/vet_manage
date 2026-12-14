import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';

describe('AuthController · HU-24', () => {
  it('reports identity unavailable when the session profile cannot be validated', async () => {
    const controller = new AuthController(
      {} as never, {} as never,
      { getSessionProfile: vi.fn().mockRejectedValue(new Error('identity unavailable')) } as never,
      {} as never, {} as never,
    );

    await expect(controller.me({ user: { id: 'user-1', personId: 'person-1' } } as never))
      .rejects.toMatchObject({ statusCode: 503, message: 'El servicio de usuarios no está disponible. Intente más tarde' });
  });
});
