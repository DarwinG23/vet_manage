import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { PATIENT_MESSAGES } from './patient-rules.js';
import { UpdatePatientService } from './update-patient.service.js';

const NOW = new Date('2026-12-02T15:00:00.000Z'); // 10:00 en la clínica (America/Guayaquil)
const PATIENT_ID = '11111111-1111-4111-8111-111111111111';
const DOG = '22222222-2222-4222-8222-222222222222';
const CAT = '33333333-3333-4333-8333-333333333333';
const MESTIZO_DOG = '44444444-4444-4444-8444-444444444444';
const LABRADOR = '55555555-5555-4555-8555-555555555555';
const PERSA_CAT = '66666666-6666-4666-8666-666666666666';

const species: Record<string, { id: string; name: string; isActive: boolean }> = {
  [DOG]: { id: DOG, name: 'Canino', isActive: true },
  [CAT]: { id: CAT, name: 'Felino', isActive: true },
};
const breeds: Record<string, { id: string; name: string; isActive: boolean; speciesId: string }> = {
  [MESTIZO_DOG]: { id: MESTIZO_DOG, name: 'Mestizo', isActive: true, speciesId: DOG },
  [LABRADOR]: { id: LABRADOR, name: 'Labrador', isActive: true, speciesId: DOG },
  [PERSA_CAT]: { id: PERSA_CAT, name: 'Persa', isActive: true, speciesId: CAT },
};

function currentPatient(overrides: Record<string, unknown> = {}) {
  return {
    id: PATIENT_ID,
    code: 'PAC-000001',
    name: 'Firulais',
    gender: 'MALE',
    birthDate: new Date(Date.UTC(2022, 0, 10)),
    weightKg: 10,
    heightCm: 40,
    reproductiveStatus: 'NOT_STERILIZED',
    color: 'Café',
    status: 'ACTIVE',
    createdAt: new Date('2026-11-01T12:00:00.000Z'),
    client: { status: 'ACTIVE', person: { identification: '1105017030', firstName: 'Pedro', lastName: 'Castillo' } },
    speciesId: DOG,
    breedId: MESTIZO_DOG,
    species: { id: DOG, name: 'Canino', isActive: true },
    breed: { id: MESTIZO_DOG, name: 'Mestizo', isActive: true, speciesId: DOG },
    ...overrides,
  };
}

function build(current: ReturnType<typeof currentPatient> | null = currentPatient()) {
  const tx = { tag: 'tx' };
  const prisma = { $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) };
  const patients = {
    lockForUpdate: vi.fn(async () => undefined),
    findForUpdate: vi.fn(async () => current),
    update: vi.fn(async (_id: string, data: Record<string, unknown>) => {
      const sp = data.speciesId ? species[data.speciesId as string] : current!.species;
      const br = data.breedId ? breeds[data.breedId as string] : current!.breed;
      return { ...current!, ...data, species: { id: sp.id, name: sp.name }, breed: { id: br.id, name: br.name } };
    }),
  };
  const speciesRepository = { findById: vi.fn(async (id: string) => species[id] ?? null) };
  const breedRepository = { findById: vi.fn(async (id: string) => breeds[id] ?? null) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new UpdatePatientService(
    prisma as never,
    patients as never,
    speciesRepository as never,
    breedRepository as never,
    audit as never,
  );
  return { service, tx, prisma, patients, audit };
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

describe('UpdatePatientService (HU-08)', () => {
  // Positivos
  it('actualiza el nombre, conserva cliente y código y audita solo el campo cambiado', async () => {
    const ctx = build();

    const result = await ctx.service.execute(PATIENT_ID, { name: '  Firulais Jr. ' }, 'u-recep');

    expect(result.message).toBe('Datos del paciente actualizados exitosamente');
    expect(result.patient).toMatchObject({ name: 'Firulais Jr.', code: 'PAC-000001', client: { identification: '1105017030' } });
    expect(ctx.patients.update).toHaveBeenCalledWith(PATIENT_ID, { name: 'Firulais Jr.' }, ctx.tx);
    expect(ctx.audit.record).toHaveBeenCalledWith(ctx.tx, {
      actorId: 'u-recep',
      action: 'Actualizar',
      module: 'Pacientes',
      affectedRecord: 'Firulais Jr. (PAC-000001)',
      previousValue: { name: 'Firulais' },
      newValue: { name: 'Firulais Jr.' },
    });
  });

  it('actualiza solo peso, talla y estado reproductivo (Esc. 3)', async () => {
    const ctx = build();

    await ctx.service.execute(PATIENT_ID, { weightKg: '12.5', heightCm: 45, reproductiveStatus: 'STERILIZED' }, 'u-vet');

    expect(ctx.patients.update).toHaveBeenCalledWith(
      PATIENT_ID,
      { weightKg: 12.5, heightCm: 45, reproductiveStatus: 'STERILIZED' },
      ctx.tx,
    );
    expect(ctx.audit.record.mock.calls[0][1]).toMatchObject({
      previousValue: { weightKg: 10, heightCm: 40, reproductiveStatus: 'NOT_STERILIZED' },
      newValue: { weightKg: 12.5, heightCm: 45, reproductiveStatus: 'STERILIZED' },
    });
  });

  it.each([['vacío', ''], ['nulo', null]])('permite dejar el color %s (campo opcional, Esc. 4)', async (_, color) => {
    const ctx = build();

    await ctx.service.execute(PATIENT_ID, { color }, 'u-ger');

    expect(ctx.patients.update).toHaveBeenCalledWith(PATIENT_ID, { color: null }, ctx.tx);
  });

  it('edita un paciente inactivo sin cambiar su estado', async () => {
    const ctx = build(currentPatient({ status: 'INACTIVE' }));

    const result = await ctx.service.execute(PATIENT_ID, { weightKg: 11 }, 'u-recep');

    expect(result.patient.status).toBe('INACTIVE');
    expect(ctx.patients.update.mock.calls[0][1]).not.toHaveProperty('status');
  });

  it('cambia especie y raza y audita sus nombres', async () => {
    const ctx = build();

    await ctx.service.execute(PATIENT_ID, { speciesId: CAT, breedId: PERSA_CAT }, 'u-vet');

    expect(ctx.patients.update).toHaveBeenCalledWith(PATIENT_ID, { speciesId: CAT, breedId: PERSA_CAT }, ctx.tx);
    expect(ctx.audit.record.mock.calls[0][1]).toMatchObject({
      previousValue: { species: 'Canino', breed: 'Mestizo' },
      newValue: { species: 'Felino', breed: 'Persa' },
    });
  });

  it('conserva la raza actual aunque se haya inactivado si solo cambia otro campo', async () => {
    const ctx = build(currentPatient({ breed: { id: MESTIZO_DOG, name: 'Mestizo', isActive: false, speciesId: DOG } }));

    await expect(ctx.service.execute(PATIENT_ID, { weightKg: 11, breedId: MESTIZO_DOG }, 'u-vet')).resolves.toBeDefined();
    expect(ctx.patients.update).toHaveBeenCalledWith(PATIENT_ID, { weightKg: 11 }, ctx.tx);
  });

  it('sin cambios responde 200 sin escribir ni auditar', async () => {
    const ctx = build();

    const result = await ctx.service.execute(PATIENT_ID, { name: 'Firulais', weightKg: 10, birthDate: '10-01-2022', color: 'Café' }, 'u-vet');

    expect(result.message).toBe(PATIENT_MESSAGES.updated);
    expect(ctx.patients.update).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  // Negativos
  it.each([['name', ''], ['name', '   '], ['weightKg', ''], ['speciesId', null]])(
    'rechaza el obligatorio %s vacío (%j) sin escribir',
    async (field, value) => {
      const ctx = build();

      const error = await rejection(ctx.service.execute(PATIENT_ID, { [field]: value }, 'u-vet'));

      expect(error).toMatchObject({ statusCode: 400, message: 'Por favor, complete todos los campos obligatorios', errors: [field] });
      expect(ctx.patients.update).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['inexistente', '31-02-2024', 'Fecha de nacimiento inválida'],
    ['futura', '03-12-2026', 'La fecha de nacimiento no puede ser posterior a la fecha actual'],
    ['con formato incorrecto', '2024/01/10', 'Fecha de nacimiento inválida'],
  ])(
    'rechaza una fecha de nacimiento %s con un mensaje según el error',
    async (_, birthDate, message) => {
      const ctx = build();

      const error = await rejection(ctx.service.execute(PATIENT_ID, { birthDate }, 'u-vet'));

      expect(error).toMatchObject({ statusCode: 400, message, errors: ['birthDate'] });
      expect(ctx.patients.update).not.toHaveBeenCalled();
    },
  );

  it.each([['cero', 0], ['negativo', -1], ['no numérico', 'abc']])(
    'rechaza un peso %s indicando el campo y sin aplicar el nombre (sin cambios parciales)',
    async (_, weightKg) => {
      const ctx = build();

      const error = await rejection(ctx.service.execute(PATIENT_ID, { name: 'Nuevo', weightKg }, 'u-vet'));

      expect(error).toMatchObject({ statusCode: 400, message: PATIENT_MESSAGES.invalidMeasures, errors: ['weightKg'] });
      expect(ctx.patients.update).not.toHaveBeenCalled();
      expect(ctx.audit.record).not.toHaveBeenCalled();
    },
  );

  it('indica peso y talla cuando ambos son inválidos', async () => {
    const ctx = build();

    const error = await rejection(ctx.service.execute(PATIENT_ID, { weightKg: 0, heightCm: -3 }, 'u-vet'));

    expect(error.errors).toEqual(['weightKg', 'heightCm']);
  });

  it.each([
    ['una especie inexistente', { speciesId: '77777777-7777-4777-8777-777777777777', breedId: PERSA_CAT }, 404, PATIENT_MESSAGES.speciesNotFound],
    ['una raza inexistente', { breedId: '88888888-8888-4888-8888-888888888888' }, 404, PATIENT_MESSAGES.breedNotFound],
    ['una raza de otra especie', { breedId: PERSA_CAT }, 400, PATIENT_MESSAGES.breedMismatch],
    ['otra especie conservando la raza anterior', { speciesId: CAT }, 400, PATIENT_MESSAGES.breedMismatch],
    ['un id que no es UUID', { breedId: 'abc' }, 400, PATIENT_MESSAGES.invalidId],
  ])('rechaza %s', async (_, input, status, message) => {
    const ctx = build();

    const error = await rejection(ctx.service.execute(PATIENT_ID, input, 'u-vet'));

    expect(error).toMatchObject({ statusCode: status, message });
    expect(ctx.patients.update).not.toHaveBeenCalled();
  });

  it('rechaza una raza nueva inactiva (409)', async () => {
    breeds[LABRADOR].isActive = false;
    const ctx = build();

    const error = await rejection(ctx.service.execute(PATIENT_ID, { breedId: LABRADOR }, 'u-vet'));

    breeds[LABRADOR].isActive = true;
    expect(error).toMatchObject({ statusCode: 409, message: PATIENT_MESSAGES.breedInactive });
  });

  it.each([
    ['sexo', { gender: 'OTRO' }, PATIENT_MESSAGES.invalidGender],
    ['estado reproductivo', { reproductiveStatus: 'CASTRADO' }, PATIENT_MESSAGES.invalidReproductiveStatus],
  ])('rechaza un %s inválido', async (_, input, message) => {
    const ctx = build();

    expect((await rejection(ctx.service.execute(PATIENT_ID, input, 'u-vet'))).message).toBe(message);
  });

  it('responde 404 si el paciente no existe', async () => {
    const ctx = build(null);

    const error = await rejection(ctx.service.execute(PATIENT_ID, { name: 'X' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 404, message: 'Paciente no encontrado' });
  });

  it('responde 409 para un paciente dado de baja sin validar ni escribir', async () => {
    const ctx = build(currentPatient({ status: 'DEACTIVATED' }));

    const error = await rejection(ctx.service.execute(PATIENT_ID, { name: 'X' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 409, message: 'No se puede editar un paciente dado de baja' });
    expect(ctx.patients.update).not.toHaveBeenCalled();
  });

  it('si falla la auditoría, la actualización falla (misma transacción)', async () => {
    const ctx = build();
    ctx.audit.record.mockRejectedValueOnce(new Error('fallo de auditoría'));

    await expect(ctx.service.execute(PATIENT_ID, { name: 'Otro' }, 'u-vet')).rejects.toThrow('fallo de auditoría');
  });

  // Valor límite
  // DEF-S3-22: límites realistas de peso (1500 kg) y talla (300 cm).
  it('acepta peso 0,01 y 1500 kg y talla 300 cm', async () => {
    const ctx = build();

    await ctx.service.execute(PATIENT_ID, { weightKg: 0.01 }, 'u-vet');
    await ctx.service.execute(PATIENT_ID, { weightKg: 1500, heightCm: 300 }, 'u-vet');

    expect(ctx.patients.update).toHaveBeenNthCalledWith(1, PATIENT_ID, { weightKg: 0.01 }, ctx.tx);
    expect(ctx.patients.update).toHaveBeenNthCalledWith(2, PATIENT_ID, { weightKg: 1500, heightCm: 300 }, ctx.tx);
  });

  it.each([
    ['peso de 1500,01 kg', { weightKg: 1500.01 }, PATIENT_MESSAGES.weightTooLarge, 'weightKg'],
    ['talla de 300,01 cm', { heightCm: 300.01 }, PATIENT_MESSAGES.heightTooLarge, 'heightCm'],
    ['talla de 9999,99 cm', { heightCm: 9999.99 }, PATIENT_MESSAGES.heightTooLarge, 'heightCm'],
  ])('rechaza un %s sin guardar', async (_, input, message, field) => {
    const ctx = build();

    const error = await rejection(ctx.service.execute(PATIENT_ID, input, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 400, message, errors: [field] });
    expect(ctx.patients.update).not.toHaveBeenCalled();
  });

  // DEF-S3-27: nombre y color sin símbolos.
  it.each([
    ['nombre con @@', { name: 'Luna@@' }, PATIENT_MESSAGES.invalidNameCharacters],
    ['nombre que empieza con punto', { name: '.Luna' }, PATIENT_MESSAGES.invalidNameCharacters],
    ['color con @@', { color: 'Blanco@@' }, PATIENT_MESSAGES.invalidColorCharacters],
    ['color con números', { color: 'Blanco 2' }, PATIENT_MESSAGES.invalidColorCharacters],
  ])('rechaza un %s', async (_, input, message) => {
    const ctx = build();

    expect((await rejection(ctx.service.execute(PATIENT_ID, input, 'u-vet'))).message).toBe(message);
    expect(ctx.patients.update).not.toHaveBeenCalled();
  });

  it.each([
    ['Firulais Jr.'], ["O'Malley"], ['Ñata-2'], ['Luna'],
  ])('acepta el nombre «%s»', async (name) => {
    await expect(build().service.execute(PATIENT_ID, { name }, 'u-vet')).resolves.toBeDefined();
  });

  it.each([['Café con blanco'], ['Negro/blanco'], ['Atigrado, gris']])('acepta el color «%s»', async (color) => {
    await expect(build().service.execute(PATIENT_ID, { color }, 'u-vet')).resolves.toBeDefined();
  });

  // DEF-S3-24: edad máxima de 50 años (hoy es 02-12-2026 en la clínica).
  it.each([
    ['exactamente 50 años', '02-12-1976', true],
    ['50 años y un día', '01-12-1976', false, 'La fecha de nacimiento supera la edad máxima permitida de 50 años'],
    ['01-01-1900', '01-01-1900', false,
      'La fecha de nacimiento supera la edad máxima permitida de 50 años (el paciente tendría 126 años)'],
  ])('fecha de nacimiento de %s: aceptada=%s', async (_, birthDate, accepted, message?: string) => {
    const outcome = build().service.execute(PATIENT_ID, { birthDate }, 'u-vet');

    if (accepted) await expect(outcome).resolves.toBeDefined();
    else expect(await rejection(outcome)).toMatchObject({ message, errors: ['birthDate'] });
  });

  it.each([
    ['nombre de 100', { name: 'n'.repeat(100) }, true],
    ['nombre de 101', { name: 'n'.repeat(101) }, false],
    ['color de 50', { color: 'c'.repeat(50) }, true],
    ['color de 51', { color: 'c'.repeat(51) }, false],
    ['nacimiento hoy', { birthDate: '02-12-2026' }, true],
    ['nacimiento mañana', { birthDate: '03-12-2026' }, false],
  ])('%s caracteres/fecha: aceptado=%s', async (_, input, accepted) => {
    const ctx = build();

    const outcome = ctx.service.execute(PATIENT_ID, input, 'u-vet');

    if (accepted) await expect(outcome).resolves.toBeDefined();
    else expect((await rejection(outcome)).statusCode).toBe(400);
  });

  // DEF-S3-23: un paciente de un cliente dado de baja no se edita.
  it('responde 409 si el cliente del paciente está dado de baja, sin escribir ni auditar', async () => {
    const ctx = build(currentPatient({ client: { status: 'DEACTIVATED', person: { identification: '1105018145', firstName: 'Hugo', lastName: 'Vivanco' } } }));

    const error = await rejection(ctx.service.execute(PATIENT_ID, { name: 'Sombra' }, 'u-vet'));

    expect(error).toMatchObject({ statusCode: 409, message: 'No se puede editar un paciente cuyo cliente está dado de baja', code: 'PATIENT_CLIENT_DEACTIVATED' });
    expect(ctx.patients.update).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('permite editar un paciente de un cliente inactivo', async () => {
    const ctx = build(currentPatient({ client: { status: 'INACTIVE', person: { identification: '1105017774', firstName: 'Rosa', lastName: 'Jaramillo' } } }));

    await expect(ctx.service.execute(PATIENT_ID, { weightKg: 11 }, 'u-recep')).resolves.toMatchObject({ patient: { client: { status: 'INACTIVE' } } });
  });

  // DEF-S3-29: la fila se bloquea antes de leerla; la segunda petición simultánea ve el cambio y no audita.
  it('bloquea la fila del paciente antes de leerla, dentro de la transacción', async () => {
    const ctx = build();

    await ctx.service.execute(PATIENT_ID, { weightKg: 13 }, 'u-vet');

    expect(ctx.patients.lockForUpdate).toHaveBeenCalledWith(PATIENT_ID, ctx.tx);
    expect(ctx.patients.lockForUpdate.mock.invocationCallOrder[0]).toBeLessThan(ctx.patients.findForUpdate.mock.invocationCallOrder[0]);
  });

  it('una segunda actualización idéntica, ya aplicada, no escribe ni audita', async () => {
    const ctx = build(currentPatient({ weightKg: 13 }));

    await ctx.service.execute(PATIENT_ID, { weightKg: 13 }, 'u-vet');

    expect(ctx.patients.update).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });
});
