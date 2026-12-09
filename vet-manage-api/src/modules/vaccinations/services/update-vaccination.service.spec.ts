import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../common/errors/api-exception.js';
import { StaticVaccineCatalog } from '../catalog/vaccine-catalog.js';
import { UpdateVaccinationService } from './update-vaccination.service.js';

const NOW = new Date('2026-12-02T15:00:00.000Z'); // 10:00 en la clínica (America/Guayaquil)
const PATIENT_ID = '11111111-1111-4111-8111-111111111111';
const VACCINATION_ID = '22222222-2222-4222-8222-222222222222';

const activePatient = {
  id: PATIENT_ID,
  name: 'Firulais',
  code: 'PAC-000001',
  status: 'ACTIVE',
  birthDate: new Date(Date.UTC(2024, 4, 10)),
  weightKg: 12.5,
  speciesName: 'Felino', // admite Rabia y Triple felina
};

const current = {
  id: VACCINATION_ID,
  patientId: PATIENT_ID,
  vaccineId: 'static-rabia',
  vaccineName: 'Rabia',
  laboratory: 'Zoetis',
  lot: 'A123',
  doseAmount: 1,
  doseUnit: 'ML',
  applicationDate: new Date(Date.UTC(2026, 4, 15)),
  nextDoseDate: new Date(Date.UTC(2027, 4, 15)),
  observations: 'Sin reacciones',
  createdAt: new Date('2026-05-15T16:30:00.000Z'),
  appliedBy: { id: 'u-vet', person: { firstName: 'Valeria', lastName: 'Veterinaria QA' } },
};

const valid = {
  applicationDate: '15-05-2026',
  vaccineId: 'static-rabia',
  lot: 'B456',
  dose: '2,5 mg',
  nextDoseDate: '15-05-2027',
  observations: 'Sin reacciones',
};

function merged(data: Record<string, unknown>) {
  return { ...current, ...data, appliedBy: current.appliedBy };
}

function build(options: { patient?: Record<string, unknown> | null; vaccination?: Record<string, unknown> | null } = {}) {
  const tx = { tag: 'tx' };
  const prisma = { $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) };
  const vaccinations = {
    lockPatient: vi.fn(async () => undefined),
    existsDuplicate: vi.fn(async () => false),
    findByIdAndPatient: vi.fn(async () => (options.vaccination === undefined ? current : options.vaccination)),
    update: vi.fn(async (_id: string, data: Record<string, unknown>) => merged(data)),
    createChanges: vi.fn(async () => ({ count: 1 })),
  };
  const patients = { findById: vi.fn(async () => (options.patient === undefined ? activePatient : options.patient)) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new UpdateVaccinationService(
    prisma as never,
    vaccinations as never,
    patients as never,
    new StaticVaccineCatalog(),
    audit as never,
  );
  return { service, prisma, tx, vaccinations, audit };
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(ApiException);
  return error as ApiException;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('UpdateVaccinationService (HU-22)', () => {
  it('actualiza la vacunación, registra un cambio y la audita (Esc. 1)', async () => {
    const ctx = build();

    const result = await ctx.service.update(PATIENT_ID, VACCINATION_ID, valid, 'u-tec');

    expect(ctx.vaccinations.findByIdAndPatient).toHaveBeenCalledWith(VACCINATION_ID, PATIENT_ID, ctx.tx);
    expect(ctx.vaccinations.update).toHaveBeenCalledWith(
      VACCINATION_ID,
      {
        vaccineId: 'static-rabia',
        productId: null,
        vaccineName: 'Rabia',
        laboratory: 'Zoetis',
        lot: 'B456',
        doseAmount: 2.5,
        doseUnit: 'MG',
        applicationDate: new Date(Date.UTC(2026, 4, 15)),
        nextDoseDate: new Date(Date.UTC(2027, 4, 15)),
        observations: 'Sin reacciones',
      },
      ctx.tx,
    );
    expect(ctx.vaccinations.createChanges).toHaveBeenCalledWith([
      { vaccinationId: VACCINATION_ID, field: 'lot', previousValue: 'A123', newValue: 'B456', changedById: 'u-tec' },
      { vaccinationId: VACCINATION_ID, field: 'dose', previousValue: '1 ml', newValue: '2,5 mg', changedById: 'u-tec' },
    ], ctx.tx);
    expect(ctx.audit.record).toHaveBeenCalledWith(ctx.tx, {
      actorId: 'u-tec',
      action: 'Actualizar',
      module: 'Vacunaciones',
      affectedRecord: 'Rabia - Firulais (PAC-000001)',
      previousValue: { lot: 'A123', dose: '1 ml' },
      newValue: { lot: 'B456', dose: '2,5 mg' },
    });
    expect(result.message).toBe('Vacunación actualizada correctamente');
    expect(result.vaccination).toMatchObject({ id: VACCINATION_ID, lot: 'B456', dose: '2,5 mg' });
  });

  it('registra una entrada por campo y conserva los no modificados (Esc. 2)', async () => {
    const ctx = build();

    await ctx.service.update(PATIENT_ID, VACCINATION_ID, {
      applicationDate: '16-05-2026',
      vaccineId: 'static-triple-felina',
      lot: 'C789',
      dose: '1 ml',
      nextDoseDate: '',
      observations: '',
    }, 'u-vet');

    expect(ctx.vaccinations.createChanges.mock.calls[0][0]).toEqual([
      { vaccinationId: VACCINATION_ID, field: 'applicationDate', previousValue: '15-05-2026', newValue: '16-05-2026', changedById: 'u-vet' },
      { vaccinationId: VACCINATION_ID, field: 'vaccine', previousValue: 'Rabia', newValue: 'Triple felina', changedById: 'u-vet' },
      { vaccinationId: VACCINATION_ID, field: 'laboratory', previousValue: 'Zoetis', newValue: 'Boehringer Ingelheim', changedById: 'u-vet' },
      { vaccinationId: VACCINATION_ID, field: 'lot', previousValue: 'A123', newValue: 'C789', changedById: 'u-vet' },
      { vaccinationId: VACCINATION_ID, field: 'nextDoseDate', previousValue: '15-05-2027', newValue: null, changedById: 'u-vet' },
      { vaccinationId: VACCINATION_ID, field: 'observations', previousValue: 'Sin reacciones', newValue: null, changedById: 'u-vet' },
    ]);
  });

  it('no actualiza ni registra historial cuando no hay cambios reales (Esc. 8)', async () => {
    const ctx = build();

    const result = await ctx.service.update(PATIENT_ID, VACCINATION_ID, {
      applicationDate: '15-05-2026',
      vaccineId: 'static-rabia',
      lot: 'A123',
      dose: '1 ml',
      nextDoseDate: '15-05-2027',
      observations: ' Sin reacciones ',
    }, 'u-vet');

    expect(result.message).toBe('No se detectaron cambios para guardar');
    expect(result.vaccination).toMatchObject({ id: VACCINATION_ID, lot: 'A123' });
    expect(ctx.vaccinations.lockPatient).toHaveBeenCalledWith(PATIENT_ID, ctx.tx);
    expect(ctx.vaccinations.update).not.toHaveBeenCalled();
    expect(ctx.vaccinations.createChanges).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('responde 404 si la vacunación no existe o es de otro paciente', async () => {
    const error = await rejection(build({ vaccination: null }).service.update(PATIENT_ID, VACCINATION_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 404, message: 'Vacunación no encontrada' });
  });

  it('responde 404 si el paciente no existe', async () => {
    const error = await rejection(build({ patient: null }).service.update(PATIENT_ID, VACCINATION_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 404, message: 'Paciente no encontrado' });
  });

  it.each([
    ['INACTIVE'],
    ['DEACTIVATED'],
  ])('rechaza editar una vacunación de paciente %s (CP-509/CP-510)', async (status) => {
    const ctx = build({ patient: { ...activePatient, status } });

    const error = await rejection(ctx.service.update(PATIENT_ID, VACCINATION_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 409, message: 'Solo se pueden editar vacunaciones de pacientes activos', code: 'VACCINATION_PATIENT_NOT_ACTIVE' });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.vaccinations.update).not.toHaveBeenCalled();
  });

  it.each([['applicationDate'], ['vaccineId'], ['lot'], ['dose']])('rechaza sin %s y no escribe (Esc. 3)', async (field) => {
    const ctx = build();

    const error = await rejection(ctx.service.update(PATIENT_ID, VACCINATION_ID, { ...valid, [field]: '  ' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 400, message: 'Por favor, complete todos los campos obligatorios', errors: [field] });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([['03-12-2026'], ['31-02-2026']])('rechaza la fecha de aplicación %s (Esc. 8)', async (applicationDate) => {
    const error = await rejection(build().service.update(PATIENT_ID, VACCINATION_ID, { ...valid, applicationDate }, 'u-vet'));

    expect(error).toMatchObject({
      statusCode: 400,
      message: 'Las fechas ingresadas no son válidas',
      errors: ['applicationDate'],
    });
  });

  it.each([['15-05-2026'], ['14-05-2026']])('rechaza una próxima vacuna no posterior %s (Esc. 8)', async (nextDoseDate) => {
    const error = await rejection(build().service.update(PATIENT_ID, VACCINATION_ID, { ...valid, nextDoseDate }, 'u-vet'));

    expect(error).toMatchObject({
      statusCode: 400,
      message: 'Las fechas ingresadas no son válidas',
      errors: ['nextDoseDate'],
    });
  });

  it.each([['0 ml'], ['abc'], ['1']])('rechaza la dosis «%s» (Esc. 6)', async (dose) => {
    const error = await rejection(build().service.update(PATIENT_ID, VACCINATION_ID, { ...valid, dose }, 'u-vet'));

    expect(error).toMatchObject({
      message: 'La dosis debe ser una cantidad mayor a cero con su unidad (ml, mg, tableta o dosis)',
      errors: ['dose'],
    });
  });

  it('rechaza un lote con símbolos (Esc. 7)', async () => {
    const error = await rejection(build().service.update(PATIENT_ID, VACCINATION_ID, { ...valid, lot: 'A 12#' }, 'u-vet'));

    expect(error).toMatchObject({ message: 'El lote solo admite letras, números y guiones, hasta 20 caracteres', errors: ['lot'] });
  });

  it('rechaza una vacuna que no está en el catálogo', async () => {
    const error = await rejection(build().service.update(PATIENT_ID, VACCINATION_ID, { ...valid, vaccineId: 'otra' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 400, message: 'La vacuna seleccionada no está disponible', errors: ['vaccineId'] });
  });

  it('si falla la auditoría, no devuelve la actualización (misma transacción)', async () => {
    const ctx = build();
    ctx.audit.record.mockRejectedValueOnce(new Error('fallo de auditoría'));

    await expect(ctx.service.update(PATIENT_ID, VACCINATION_ID, valid, 'u-vet')).rejects.toThrow('fallo de auditoría');
  });

  // DEF-S3-47 y DEF-S3-48 también al editar.
  it('rechaza cambiar a una vacuna de otra especie', async () => {
    const ctx = build();

    await expect(ctx.service.update(PATIENT_ID, VACCINATION_ID, {
      applicationDate: '15-05-2026', vaccineId: 'static-parvovirus', lot: 'A123', dose: '1 ml',
    }, 'u-vet')).rejects.toMatchObject({ statusCode: 400, message: 'La vacuna seleccionada no corresponde a la especie del paciente' });
    expect(ctx.vaccinations.update).not.toHaveBeenCalled();
  });

  it('rechaza con 409 una edición que la deja idéntica a otra vacunación del paciente', async () => {
    const ctx = build();
    ctx.vaccinations.existsDuplicate.mockResolvedValueOnce(true);

    await expect(ctx.service.update(PATIENT_ID, VACCINATION_ID, {
      applicationDate: '16-05-2026', vaccineId: 'static-rabia', lot: 'A123', dose: '1 ml',
    }, 'u-vet')).rejects.toMatchObject({ statusCode: 409, code: 'VACCINATION_DUPLICATE' });
    expect(ctx.vaccinations.existsDuplicate).toHaveBeenCalledWith(expect.objectContaining({ excludeId: VACCINATION_ID }), ctx.tx);
    expect(ctx.vaccinations.update).not.toHaveBeenCalled();
  });

  it('rechaza editar una vacunación anulada (Esc. 10)', async () => {
    const ctx = build({ vaccination: { ...current, status: 'VOIDED', voidReason: 'Registro duplicado' } });

    const error = await rejection(ctx.service.update(PATIENT_ID, VACCINATION_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 409, message: 'No es posible editar una vacunación anulada', code: 'VACCINATION_VOIDED' });
    expect(ctx.vaccinations.lockPatient).toHaveBeenCalledWith(PATIENT_ID, ctx.tx);
    expect(ctx.vaccinations.update).not.toHaveBeenCalled();
  });
});
