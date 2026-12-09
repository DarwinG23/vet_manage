import { describe, expect, it, vi } from 'vitest';
import { FindPatientSummaryService } from './find-patient-summary.service.js';

describe('FindPatientSummaryService (HU-21)', () => {
  it('devuelve los datos mínimos del paciente con el peso como número', async () => {
    const birthDate = new Date(Date.UTC(2024, 4, 10));
    const repository = { findSummary: vi.fn(async () => ({ id: 'p1', name: 'Firulais', code: 'PAC-000001', status: 'ACTIVE', birthDate, weightKg: '12.50', species: { name: 'Canino' } })) };

    const summary = await new FindPatientSummaryService(repository as never).findById('p1');

    expect(summary).toEqual({ id: 'p1', name: 'Firulais', code: 'PAC-000001', status: 'ACTIVE', birthDate, weightKg: 12.5, speciesName: 'Canino' });
  });

  it('devuelve null si el paciente no existe', async () => {
    const repository = { findSummary: vi.fn(async () => null) };

    await expect(new FindPatientSummaryService(repository as never).findById('x')).resolves.toBeNull();
  });
});
