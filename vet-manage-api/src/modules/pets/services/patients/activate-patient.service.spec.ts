import { describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { ActivatePatientService, PATIENT_ACTIVATION_MESSAGES } from './activate-patient.service.js';

const PATIENT_ID = '11111111-1111-4111-8111-111111111111';

const inactivePatient = (clientStatus = 'ACTIVE') => ({
  id: PATIENT_ID, name: 'Nube Inactiva', code: 'PAC-000011', status: 'INACTIVE', client: { status: clientStatus },
});

function build(patient: Record<string, unknown> | null = inactivePatient()) {
  const tx = { tag: 'tx' };
  const prisma = { $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) };
  const patients = {
    lockForUpdate: vi.fn(async () => undefined),
    findForStatusChange: vi.fn(async () => patient),
    updateStatus: vi.fn(async () => undefined),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new ActivatePatientService(prisma as never, patients as never, audit as never);
  return { service, tx, patients, audit };
}

describe('ActivatePatientService (HU-11)', () => {
  // Positivos
  it('activa un paciente inactivo y audita la fecha y el usuario en la misma transacción', async () => {
    const ctx = build();

    const result = await ctx.service.activate(PATIENT_ID, 'u-recep');

    expect(result).toEqual({ message: 'Paciente activado exitosamente', patient: { id: PATIENT_ID, status: 'ACTIVE' } });
    expect(ctx.patients.updateStatus).toHaveBeenCalledWith(PATIENT_ID, 'ACTIVE', ctx.tx);
    expect(ctx.audit.record).toHaveBeenCalledWith(ctx.tx, {
      actorId: 'u-recep',
      action: 'Activar',
      module: 'Pacientes',
      affectedRecord: 'Nube Inactiva (PAC-000011)',
      previousValue: { status: 'Inactivo' },
      newValue: { status: 'Activo' },
    });
  });

  it('solo cambia el estado: no toca otros datos del paciente (Esc. 3)', async () => {
    const ctx = build();

    await ctx.service.activate(PATIENT_ID, 'u-ger');

    expect(ctx.patients.updateStatus).toHaveBeenCalledTimes(1);
    expect(ctx.patients.updateStatus.mock.calls[0]).toEqual([PATIENT_ID, 'ACTIVE', ctx.tx]);
  });

  // DEF-S3-37: igual que HU-10, un estado redundante responde 409.
  it('un paciente ya activo responde 409 sin escribir ni auditar', async () => {
    const ctx = build({ id: PATIENT_ID, name: 'Firulais', code: 'PAC-000001', status: 'ACTIVE', client: { status: 'ACTIVE' } });

    await expect(ctx.service.activate(PATIENT_ID, 'u-ger')).rejects.toMatchObject({
      statusCode: 409,
      message: PATIENT_ACTIVATION_MESSAGES.alreadyActive,
      code: 'PATIENT_ALREADY_ACTIVE',
    });
    expect(ctx.patients.updateStatus).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  // DEF-S3-39: la fila se bloquea antes de leer el estado, dentro de la misma transacción.
  it('bloquea la fila del paciente antes de leer su estado', async () => {
    const ctx = build();

    await ctx.service.activate(PATIENT_ID, 'u-ger');

    expect(ctx.patients.lockForUpdate).toHaveBeenCalledWith(PATIENT_ID, ctx.tx);
    expect(ctx.patients.lockForUpdate.mock.invocationCallOrder[0]).toBeLessThan(ctx.patients.findForStatusChange.mock.invocationCallOrder[0]);
  });

  // Negativos
  it('rechaza un paciente dado de baja con 400 sin escribir ni auditar (Esc. 4)', async () => {
    const ctx = build({ id: PATIENT_ID, name: 'Nube Baja', code: 'PAC-000012', status: 'DEACTIVATED' });

    const error = await ctx.service.activate(PATIENT_ID, 'u-recep').catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(ApiException);
    expect(error).toMatchObject({ statusCode: 400, message: 'No se puede activar un paciente dado de baja', code: 'PATIENT_STATUS_DEACTIVATED' });
    expect(ctx.patients.updateStatus).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('responde 404 si el paciente no existe', async () => {
    const ctx = build(null);

    await expect(ctx.service.activate(PATIENT_ID, 'u-recep')).rejects.toMatchObject({ statusCode: 404, message: 'Paciente no encontrado' });
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('si falla la auditoría, la activación falla (misma transacción)', async () => {
    const ctx = build();
    ctx.audit.record.mockRejectedValueOnce(new Error('fallo de auditoría'));

    await expect(ctx.service.activate(PATIENT_ID, 'u-recep')).rejects.toThrow('fallo de auditoría');
  });

  // DEF-S3-35 y DEF-S3-36: el cliente debe estar activo.
  it.each([
    ['dado de baja', 'DEACTIVATED', 'No se puede activar un paciente cuyo cliente está dado de baja', 'PATIENT_CLIENT_DEACTIVATED'],
    ['inactivo', 'INACTIVE', 'Active primero al cliente para poder activar a su paciente', 'PATIENT_CLIENT_INACTIVE'],
  ])('rechaza activar si el cliente está %s (409) sin escribir ni auditar', async (_, clientStatus, message, code) => {
    const ctx = build(inactivePatient(clientStatus));

    await expect(ctx.service.activate(PATIENT_ID, 'u-recep')).rejects.toMatchObject({ statusCode: 409, message, code });
    expect(ctx.patients.updateStatus).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });
});
