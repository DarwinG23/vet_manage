import { describe, expect, it, vi } from 'vitest';
import { VaccinationRepository } from './vaccination.repository.js';

describe('VaccinationRepository.lockPatient (DEF-S3-48)', () => {
  // pg_advisory_xact_lock devuelve void y Prisma no puede deserializar esa columna en $queryRaw:
  // la consulta debe llamarla desde FROM y devolver un valor legible.
  it('llama al bloqueo desde FROM para no devolver una columna void', async () => {
    const queryRaw = vi.fn(async () => [{ locked: 1 }]);
    const tx = { $queryRaw: queryRaw };

    await new VaccinationRepository({} as never).lockPatient('p1', tx as never);

    const [strings, key] = queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, string];
    expect(strings.join('?')).toBe('SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(?))');
    expect(key).toBe('vaccinations:p1');
  });
});
