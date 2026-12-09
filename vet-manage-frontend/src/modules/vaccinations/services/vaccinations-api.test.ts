import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getJson, postJson, putJson } from '../../../infrastructure/api/http-client';
import { vaccinationsApi } from './vaccinations-api';

vi.mock('../../../infrastructure/api/http-client', () => ({ getJson: vi.fn(), postJson: vi.fn(), putJson: vi.fn() }));

describe('vaccinationsApi (HU-21/HU-22)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('consulta las vacunas disponibles', async () => {
    await vaccinationsApi.listVaccines();
    expect(getJson).toHaveBeenCalledWith('/vaccinations/vaccines');
  });

  it('lista y registra las vacunaciones del paciente bajo /pets/:id/vaccinations', async () => {
    await vaccinationsApi.listByPatient('pt-1');
    await vaccinationsApi.register('pt-1', { applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'A123', dose: '1 ml' });

    expect(getJson).toHaveBeenCalledWith('/pets/pt-1/vaccinations');
    expect(postJson).toHaveBeenCalledWith('/pets/pt-1/vaccinations', {
      applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'A123', dose: '1 ml',
    });
  });

  it('actualiza una vacunación y consulta su historial', async () => {
    await vaccinationsApi.update('pt-1', 'v-1', {
      applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'B456', dose: '1 ml',
    });
    await vaccinationsApi.listChanges('pt-1', 'v-1');

    expect(putJson).toHaveBeenCalledWith('/pets/pt-1/vaccinations/v-1', {
      applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'B456', dose: '1 ml',
    });
    expect(getJson).toHaveBeenCalledWith('/pets/pt-1/vaccinations/v-1/changes');
  });

  it('pide solo las vacunas de la especie del paciente (DEF-S3-47)', async () => {
    await vaccinationsApi.listVaccines('pt-1');
    expect(getJson).toHaveBeenCalledWith('/vaccinations/vaccines?patientId=pt-1');
  });
});
