import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../../common/errors/api-exception.js';
import { ChangePatientStatusService, PATIENT_STATUS_MESSAGES } from './change-patient-status.service.js';

const PATIENT_ID = '11111111-1111-4111-8111-111111111111';
const ACTOR_ID = '22222222-2222-4222-8222-222222222222';

function build() {
  const tx = { name: 'tx' };
  const prisma = { $transaction: vi.fn(async (run: (client: unknown) => unknown) => run(tx)) };
  const patientRepository = {
    lockForUpdate: vi.fn(async () => undefined),
    findForStatusChange: vi.fn(async () => ({ id: PATIENT_ID, code: 'PAC-000001', name: 'Firulais', status: 'ACTIVE' })),
    countFuturePendingAppointments: vi.fn(async () => 0),
    updateStatus: vi.fn(async () => ({ id: PATIENT_ID, status: 'INACTIVE' })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new ChangePatientStatusService(prisma as never, patientRepository as never, audit as never);
  return { service, prisma, patientRepository, audit, tx };
}

async function expectError(promise: Promise<unknown>, status: number, message: string) {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ApiException);
  expect((error as ApiException).statusCode).toBe(status);
  expect((error as ApiException).message).toBe(message);
}

describe('ChangePatientStatusService.inactivate', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
  });

  it('inactiva un paciente activo y registra auditoría en la misma transacción', async () => {
    const result = await ctx.service.inactivate(PATIENT_ID, ACTOR_ID);

    expect(result).toEqual({ message: PATIENT_STATUS_MESSAGES.inactivated, patient: { id: PATIENT_ID, status: 'INACTIVE' } });
    expect(ctx.patientRepository.updateStatus).toHaveBeenCalledWith(PATIENT_ID, 'INACTIVE', ctx.tx);
    expect(ctx.audit.record).toHaveBeenCalledWith(ctx.tx, {
      actorId: ACTOR_ID,
      action: 'Inactivar',
      module: 'Pacientes',
      affectedRecord: 'Firulais (PAC-000001)',
      previousValue: { status: 'Activo' },
      newValue: { status: 'Inactivo' },
    });
  });

  it('bloquea la fila del paciente antes de leer su estado', async () => {
    await ctx.service.inactivate(PATIENT_ID, ACTOR_ID);

    expect(ctx.patientRepository.lockForUpdate).toHaveBeenCalledWith(PATIENT_ID, ctx.tx);
    expect(ctx.patientRepository.lockForUpdate.mock.invocationCallOrder[0]).toBeLessThan(ctx.patientRepository.findForStatusChange.mock.invocationCallOrder[0]);
  });

  it('responde 404 si el paciente no existe', async () => {
    ctx.patientRepository.findForStatusChange.mockResolvedValueOnce(null as never);

    await expectError(ctx.service.inactivate(PATIENT_ID, ACTOR_ID), 404, PATIENT_STATUS_MESSAGES.notFound);
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('responde 409 si el paciente ya está inactivo', async () => {
    ctx.patientRepository.findForStatusChange.mockResolvedValueOnce({ id: PATIENT_ID, code: 'PAC-000001', name: 'Firulais', status: 'INACTIVE' } as never);

    await expectError(ctx.service.inactivate(PATIENT_ID, ACTOR_ID), 409, PATIENT_STATUS_MESSAGES.alreadyInactive);
    expect(ctx.patientRepository.updateStatus).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('responde 409 si el paciente está dado de baja', async () => {
    ctx.patientRepository.findForStatusChange.mockResolvedValueOnce({ id: PATIENT_ID, code: 'PAC-000001', name: 'Firulais', status: 'DEACTIVATED' } as never);

    await expectError(ctx.service.inactivate(PATIENT_ID, ACTOR_ID), 409, PATIENT_STATUS_MESSAGES.deactivated);
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('responde 409 si tiene citas futuras pendientes y no audita', async () => {
    ctx.patientRepository.countFuturePendingAppointments.mockResolvedValueOnce(2);

    await expectError(ctx.service.inactivate(PATIENT_ID, ACTOR_ID), 409, PATIENT_STATUS_MESSAGES.futureAppointments);
    expect(ctx.patientRepository.updateStatus).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });

  it('responde 409 si tiene una cita en curso y no audita', async () => {
    ctx.patientRepository.countFuturePendingAppointments.mockResolvedValueOnce(1);

    await expectError(ctx.service.inactivate(PATIENT_ID, ACTOR_ID), 409, PATIENT_STATUS_MESSAGES.futureAppointments);
    expect(ctx.patientRepository.updateStatus).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });
});
