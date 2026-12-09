import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeactivatePatientService, PATIENT_DEACTIVATION_MESSAGES } from './deactivate-patient.service.js';

const PATIENT_ID = '11111111-1111-4111-8111-111111111111';
const ACTOR_ID = '22222222-2222-4222-8222-222222222222';

describe('DeactivatePatientService', () => {
  const tx = {
    $queryRaw: vi.fn(),
    patient: { findUnique: vi.fn(), update: vi.fn() },
    cita: { count: vi.fn() },
    user: { findUnique: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (cb: any) => cb(tx)) };
  const audit = { record: vi.fn() };

  let service: DeactivatePatientService;

  beforeEach(() => {
    vi.clearAllMocks();
    tx.user.findUnique.mockResolvedValue({ person: { firstName: 'Ana', lastName: 'Vet' } });
    service = new DeactivatePatientService(prisma as any, audit as any);
  });

  it('deactivates ACTIVE patient and audits', async () => {
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'ACTIVE' });
    tx.cita.count.mockResolvedValue(0);
    tx.patient.update.mockResolvedValue({});

    const result = await service.execute(PATIENT_ID, 'Fallecimiento', ACTOR_ID);

    expect(result.message).toBe(PATIENT_DEACTIVATION_MESSAGES.deactivatedOk);
    expect(tx.patient.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: PATIENT_ID },
      data: expect.objectContaining({ status: 'DEACTIVATED', deactivationReason: 'Fallecimiento', deactivatedById: ACTOR_ID }),
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'Dar de baja',
      module: 'Pacientes',
      affectedRecord: 'Luna (PAC-000001)',
      previousValue: { status: 'Activo' },
      newValue: { status: 'De baja', reason: 'Fallecimiento' },
    }));
  });

  it('deactivates INACTIVE patient', async () => {
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'INACTIVE' });
    tx.cita.count.mockResolvedValue(0);
    tx.patient.update.mockResolvedValue({});

    await service.execute(PATIENT_ID, 'Traslado', ACTOR_ID);
    expect(tx.patient.update).toHaveBeenCalled();
  });

  it('rejects missing reason', async () => {
    await expect(service.execute(PATIENT_ID, '   ', ACTOR_ID)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects reason > 500', async () => {
    await expect(service.execute(PATIENT_ID, 'a'.repeat(501), ACTOR_ID)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('accepts reason length 1 and 500', async () => {
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'ACTIVE' });
    tx.cita.count.mockResolvedValue(0);
    tx.patient.update.mockResolvedValue({});
    await expect(service.execute(PATIENT_ID, 'a', ACTOR_ID)).resolves.toBeTruthy();

    vi.clearAllMocks();
    tx.user.findUnique.mockResolvedValue({ person: { firstName: 'Ana', lastName: 'Vet' } });
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'ACTIVE' });
    tx.cita.count.mockResolvedValue(0);
    tx.patient.update.mockResolvedValue({});
    await expect(service.execute(PATIENT_ID, 'b'.repeat(500), ACTOR_ID)).resolves.toBeTruthy();
  });

  it('rejects not found', async () => {
    tx.patient.findUnique.mockResolvedValue(null);
    await expect(service.execute(PATIENT_ID, 'Motivo', ACTOR_ID)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects already deactivated', async () => {
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'DEACTIVATED' });
    await expect(service.execute(PATIENT_ID, 'Motivo', ACTOR_ID)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('blocks when future pending appointments exist', async () => {
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'ACTIVE' });
    tx.cita.count.mockResolvedValue(2);
    await expect(service.execute(PATIENT_ID, 'Motivo', ACTOR_ID)).rejects.toMatchObject({
      statusCode: 409,
      message: PATIENT_DEACTIVATION_MESSAGES.hasFutureAppointments,
    });
    expect(tx.patient.update).not.toHaveBeenCalled();
  });

  it('blocks when an in-progress appointment exists', async () => {
    tx.patient.findUnique.mockResolvedValue({ id: PATIENT_ID, name: 'Luna', code: 'PAC-000001', status: 'ACTIVE' });
    tx.cita.count.mockResolvedValue(1);

    await expect(service.execute(PATIENT_ID, 'Motivo', ACTOR_ID)).rejects.toMatchObject({
      statusCode: 409,
      message: PATIENT_DEACTIVATION_MESSAGES.hasFutureAppointments,
    });
    expect(tx.cita.count).toHaveBeenCalledWith({
      where: {
        pacienteId: PATIENT_ID,
        OR: [
          { estado: { in: ['PROGRAMADA', 'CONFIRMADA'] }, fechaHora: { gte: expect.any(Date) } },
          { estado: 'EN_CURSO' },
        ],
      },
    });
    expect(tx.patient.update).not.toHaveBeenCalled();
  });
});
