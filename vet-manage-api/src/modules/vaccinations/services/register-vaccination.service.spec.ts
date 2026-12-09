import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../common/errors/api-exception.js';
import { StaticVaccineCatalog } from '../catalog/vaccine-catalog.js';
import { RegisterVaccinationService } from './register-vaccination.service.js';

const NOW = new Date('2026-12-02T15:00:00.000Z'); // 10:00 en la clínica (America/Guayaquil)
const PATIENT_ID = '11111111-1111-4111-8111-111111111111';

const activePatient = {
  id: PATIENT_ID,
  name: 'Firulais',
  code: 'PAC-000001',
  status: 'ACTIVE',
  birthDate: new Date(Date.UTC(2024, 4, 10)), // 10-05-2024
  weightKg: 12.5,
  speciesName: 'Canino',
};

const valid = {
  applicationDate: '15-05-2026',
  vaccineId: 'static-rabia',
  lot: 'A123',
  dose: '1 ml',
};

function build(patient: Record<string, unknown> | null = activePatient) {
  const tx = { tag: 'tx' };
  const prisma = { $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) };
  const vaccinations = {
    lockPatient: vi.fn(async () => undefined),
    existsDuplicate: vi.fn(async () => false),
    create: vi.fn(async (data: Record<string, unknown>) => ({
      id: 'v-1',
      ...data,
      createdAt: new Date('2026-12-02T15:00:00.000Z'),
      appliedBy: { id: data.appliedById, person: { firstName: 'Valeria', lastName: 'Veterinaria QA' } },
    })),
  };
  const patients = { findById: vi.fn(async () => patient) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new RegisterVaccinationService(
    prisma as never,
    vaccinations as never,
    patients as never,
    new StaticVaccineCatalog(),
    audit as never,
  );
  return { service, tx, vaccinations, audit };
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

describe('RegisterVaccinationService (HU-21)', () => {
  // Positivos
  it('registra la vacunación con el laboratorio de la vacuna elegida y la audita (Esc. 1)', async () => {
    const ctx = build();

    const result = await ctx.service.register(PATIENT_ID, valid, 'u-vet');

    expect(result.message).toBe('Vacunación registrada exitosamente');
    expect(ctx.vaccinations.create).toHaveBeenCalledWith(
      {
        patientId: PATIENT_ID,
        productId: null,
        vaccineId: 'static-rabia',
        vaccineName: 'Rabia',
        laboratory: 'Zoetis',
        lot: 'A123',
        doseAmount: 1,
        doseUnit: 'ML',
        applicationDate: new Date(Date.UTC(2026, 4, 15)),
        nextDoseDate: null,
        observations: null,
        appliedById: 'u-vet',
      },
      ctx.tx,
    );
    expect(result.vaccination).toMatchObject({
      vaccineId: 'static-rabia',
      vaccineName: 'Rabia',
      laboratory: 'Zoetis',
      dose: '1 ml',
      applicationDate: '15-05-2026',
      nextDoseDate: null,
      appliedBy: { id: 'u-vet', fullName: 'Valeria Veterinaria QA' },
    });
    expect(ctx.audit.record).toHaveBeenCalledWith(ctx.tx, {
      actorId: 'u-vet',
      action: 'Registrar',
      module: 'Vacunaciones',
      affectedRecord: 'Rabia - Firulais (PAC-000001)',
    });
  });

  it('registra sin los campos opcionales (Esc. 2) y con ellos cuando llegan', async () => {
    const ctx = build();

    await ctx.service.register(PATIENT_ID, { ...valid, nextDoseDate: '', observations: '   ' }, 'u-tec');
    await ctx.service.register(PATIENT_ID, { ...valid, nextDoseDate: '15-05-2027', observations: ' Sin reacciones ' }, 'u-tec');

    expect(ctx.vaccinations.create.mock.calls[0][0]).toMatchObject({ nextDoseDate: null, observations: null });
    expect(ctx.vaccinations.create.mock.calls[1][0]).toMatchObject({
      nextDoseDate: new Date(Date.UTC(2027, 4, 15)),
      observations: 'Sin reacciones',
    });
  });

  it('el responsable es el usuario de la sesión, no un dato de la petición (Esc. 8)', async () => {
    const ctx = build();

    await ctx.service.register(PATIENT_ID, valid, 'u-tec');

    expect(ctx.vaccinations.create.mock.calls[0][0]).toMatchObject({ appliedById: 'u-tec' });
  });

  it.each([
    ['1 ml', 1, 'ML'],
    ['2,5 mg', 2.5, 'MG'],
    ['1 tableta', 1, 'TABLET'],
    ['2 tabletas', 2, 'TABLET'],
    ['1 DOSIS', 1, 'DOSE'],
    ['0.5ml', 0.5, 'ML'],
  ])('acepta la dosis «%s»', async (dose, amount, unit) => {
    const ctx = build();

    await ctx.service.register(PATIENT_ID, { ...valid, dose }, 'u-vet');

    expect(ctx.vaccinations.create.mock.calls[0][0]).toMatchObject({ doseAmount: amount, doseUnit: unit });
  });

  // Negativos
  it.each([['applicationDate'], ['vaccineId'], ['lot'], ['dose']])('rechaza sin %s y no guarda (Esc. 3)', async (field) => {
    const ctx = build();

    const error = await rejection(ctx.service.register(PATIENT_ID, { ...valid, [field]: '  ' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 400, message: 'Por favor, complete todos los campos obligatorios', errors: [field] });
    expect(ctx.vaccinations.create).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('indica todos los obligatorios vacíos a la vez', async () => {
    const error = await rejection(build().service.register(PATIENT_ID, {}, 'u-vet'));

    expect(error.errors).toEqual(['applicationDate', 'vaccineId', 'lot', 'dose']);
  });

  it('rechaza una fecha de aplicación futura (Esc. 4)', async () => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, applicationDate: '03-12-2026' }, 'u-vet'));

    expect(error).toMatchObject({
      statusCode: 400,
      message: 'La fecha de aplicación no puede ser posterior a la fecha actual',
      errors: ['applicationDate'],
    });
  });

  it.each([['inexistente', '31-02-2026'], ['con otro formato', '2026/05/15'], ['texto', 'ayer']])(
    'rechaza una fecha de aplicación %s',
    async (_, applicationDate) => {
      const error = await rejection(build().service.register(PATIENT_ID, { ...valid, applicationDate }, 'u-vet'));

      expect(error).toMatchObject({ message: 'Fecha de aplicación inválida', errors: ['applicationDate'] });
    },
  );

  it('rechaza una fecha de aplicación anterior al nacimiento del paciente', async () => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, applicationDate: '09-05-2024' }, 'u-vet'));

    expect(error.message).toBe('La fecha de aplicación no puede ser anterior a la fecha de nacimiento del paciente');
  });

  it.each([['igual', '15-05-2026'], ['anterior', '14-05-2026']])('rechaza una próxima vacuna %s a la aplicación (Esc. 5)', async (_, nextDoseDate) => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, nextDoseDate }, 'u-vet'));

    expect(error).toMatchObject({
      message: 'La fecha de la próxima vacuna debe ser posterior a la fecha de aplicación',
      errors: ['nextDoseDate'],
    });
  });

  it('rechaza una próxima vacuna con fecha inexistente', async () => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, nextDoseDate: '30-02-2027' }, 'u-vet'));

    expect(error).toMatchObject({ message: 'Fecha de la próxima vacuna inválida', errors: ['nextDoseDate'] });
  });

  it.each([['0 ml'], ['abc'], ['1'], ['-1 ml'], ['1 litro'], ['ml']])('rechaza la dosis «%s» (Esc. 6)', async (dose) => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, dose }, 'u-vet'));

    expect(error).toMatchObject({
      message: 'La dosis debe ser una cantidad mayor a cero con su unidad (ml, mg, tableta o dosis)',
      errors: ['dose'],
    });
  });

  it.each([['A 12#'], ['A_12'], ['Lote.1']])('rechaza el lote «%s» (Esc. 7)', async (lot) => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, lot }, 'u-vet'));

    expect(error).toMatchObject({ message: 'El lote solo admite letras, números y guiones, hasta 20 caracteres', errors: ['lot'] });
  });

  it('rechaza una vacuna que no está en el catálogo', async () => {
    const error = await rejection(build().service.register(PATIENT_ID, { ...valid, vaccineId: 'otra' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 400, message: 'La vacuna seleccionada no está disponible', errors: ['vaccineId'] });
  });

  it('responde 404 si el paciente no existe', async () => {
    const error = await rejection(build(null).service.register(PATIENT_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 404, message: 'Paciente no encontrado' });
  });

  it.each([['INACTIVE'], ['DEACTIVATED']])('responde 409 para un paciente %s', async (status) => {
    const ctx = build({ ...activePatient, status });

    const error = await rejection(ctx.service.register(PATIENT_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 409, message: 'Solo se pueden registrar vacunaciones de pacientes activos' });
    expect(ctx.vaccinations.create).not.toHaveBeenCalled();
  });

  it('si falla la auditoría, el registro falla (misma transacción)', async () => {
    const ctx = build();
    ctx.audit.record.mockRejectedValueOnce(new Error('fallo de auditoría'));

    await expect(ctx.service.register(PATIENT_ID, valid, 'u-vet')).rejects.toThrow('fallo de auditoría');
  });

  // Valor límite
  it.each([
    ['aplicación hoy', { applicationDate: '02-12-2026' }, true],
    ['aplicación mañana', { applicationDate: '03-12-2026' }, false],
    ['aplicación igual al nacimiento', { applicationDate: '10-05-2024' }, true],
    ['aplicación un día antes del nacimiento', { applicationDate: '09-05-2024' }, false],
    ['próxima vacuna un día después', { nextDoseDate: '16-05-2026' }, true],
    ['dosis 0,01 ml', { dose: '0,01 ml' }, true],
    ['dosis 9999.99 mg', { dose: '9999.99 mg' }, true],
    ['dosis 10000 ml', { dose: '10000 ml' }, false],
    ['dosis con 3 decimales', { dose: '1,005 ml' }, false],
    ['lote de 20', { lot: 'A'.repeat(19) + '-' }, true],
    ['lote de 21', { lot: 'A'.repeat(21) }, false],
    ['observaciones de 500', { observations: 'o'.repeat(500) }, true],
    ['observaciones de 501', { observations: 'o'.repeat(501) }, false],
  ])('%s: aceptado=%s', async (_, input, accepted) => {
    const outcome = build().service.register(PATIENT_ID, { ...valid, ...input }, 'u-vet');

    if (accepted) await expect(outcome).resolves.toBeDefined();
    else expect((await rejection(outcome)).statusCode).toBe(400);
  });

  // DEF-S3-47: la vacuna debe corresponder a la especie del paciente.
  it('rechaza una vacuna de otra especie (Triple felina a un canino) sin guardar', async () => {
    const ctx = build();

    const error = await rejection(ctx.service.register(PATIENT_ID, { ...valid, vaccineId: 'static-triple-felina' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 400, message: 'La vacuna seleccionada no corresponde a la especie del paciente', errors: ['vaccineId'] });
    expect(ctx.vaccinations.create).not.toHaveBeenCalled();
  });

  it('acepta una vacuna para cualquier especie (Rabia) y una de su especie para un felino', async () => {
    await expect(build().service.register(PATIENT_ID, { ...valid, vaccineId: 'static-rabia' }, 'u-vet')).resolves.toBeDefined();
    await expect(build({ ...activePatient, speciesName: 'Felino' }).service.register(PATIENT_ID, { ...valid, vaccineId: 'static-triple-felina' }, 'u-vet')).resolves.toBeDefined();
  });

  // DEF-S3-48: vacunación idéntica.
  it('rechaza con 409 una vacunación idéntica (misma vacuna, fecha y lote) sin guardar ni auditar', async () => {
    const ctx = build();
    ctx.vaccinations.existsDuplicate.mockResolvedValueOnce(true);

    const error = await rejection(ctx.service.register(PATIENT_ID, valid, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 409, message: 'Ya existe una vacunación con la misma vacuna, fecha de aplicación y lote para este paciente', code: 'VACCINATION_DUPLICATE' });
    expect(ctx.vaccinations.create).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('bloquea al paciente y busca el duplicado dentro de la transacción, antes de guardar', async () => {
    const ctx = build();

    await ctx.service.register(PATIENT_ID, valid, 'u-vet');

    expect(ctx.vaccinations.lockPatient).toHaveBeenCalledWith(PATIENT_ID, ctx.tx);
    expect(ctx.vaccinations.existsDuplicate).toHaveBeenCalledWith(
      { patientId: PATIENT_ID, vaccineId: 'static-rabia', applicationDate: new Date(Date.UTC(2026, 4, 15)), lot: 'A123' },
      ctx.tx,
    );
    const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
    expect(order(ctx.vaccinations.lockPatient)).toBeLessThan(order(ctx.vaccinations.existsDuplicate));
    expect(order(ctx.vaccinations.existsDuplicate)).toBeLessThan(order(ctx.vaccinations.create));
  });
});
