import { describe, expect, it, vi } from 'vitest';
import { StaticVaccineCatalog } from '../catalog/vaccine-catalog.js';
import { ListVaccinesService } from './list-vaccines.service.js';

const build = (patient: Record<string, unknown> | null) =>
  new ListVaccinesService(new StaticVaccineCatalog(), { findById: vi.fn(async () => patient) } as never);

describe('ListVaccinesService (DEF-S3-47)', () => {
  it('sin paciente devuelve todas las vacunas', async () => {
    expect((await build(null).list()).length).toBe(7);
  });

  it('para un canino no ofrece vacunas felinas', async () => {
    const names = (await build({ speciesName: 'Canino' }).list('p1')).map((vaccine) => vaccine.name);

    expect(names).toContain('Rabia');
    expect(names).toContain('Séxtuple canina');
    expect(names).not.toContain('Triple felina');
    expect(names).not.toContain('Leucemia felina');
  });

  it('para un equino solo ofrece las vacunas de cualquier especie', async () => {
    expect((await build({ speciesName: 'Equino' }).list('p1')).map((vaccine) => vaccine.name)).toEqual(['Rabia']);
  });

  it('responde 404 si el paciente no existe', async () => {
    await expect(build(null).list('p1')).rejects.toMatchObject({ statusCode: 404 });
  });
});
