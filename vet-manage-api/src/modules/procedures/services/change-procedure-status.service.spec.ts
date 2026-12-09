import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS_METADATA } from '../../identity/decorators/require-permissions.decorator.js';
import { ProceduresController } from '../routes/procedures.controller.js';
import { ChangeProcedureStatusService, PROCEDURE_STATUS_MESSAGES } from './change-procedure-status.service.js';

function build(
  isActive = true,
  options: { linkedServiceIds?: string[]; futureAppointment?: boolean } = {},
) {
  const existing = {
    id: 'proc-1',
    procedureTypeId: 'pt-1',
    name: 'Castración Felina',
    description: null,
    basePrice: '50.00',
    prerequisites: 'Ayuno',
    requiresHospitalization: false,
    isActive,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    procedureType: { id: 'pt-1', name: 'Cirugía', isActive: true },
    supplies: [],
  };
  const tx = {
    procedure: {
      findUnique: vi.fn().mockResolvedValue(existing),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => ({ ...existing, id: where.id, isActive: !existing.isActive, updatedAt: new Date() })),
    },
    servicio: {
      findMany: vi.fn().mockResolvedValue(
        (options.linkedServiceIds ?? []).map((id) => ({ id, procedureId: 'proc-1' })),
      ),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    cita: {
      findFirst: vi.fn().mockResolvedValue(
        options.futureAppointment ? { id: 'cita-1' } : null,
      ),
    },
  };
  const proceduresRepository = {
    updateStatus: vi.fn(async (id: string, value: boolean) => ({ ...existing, id, isActive: value, updatedAt: new Date() })),
  };
  const prisma = { $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new ChangeProcedureStatusService(proceduresRepository as never, prisma as never, audit as never);
  return { service, proceduresRepository, audit, tx, existing };
}

describe('ChangeProcedureStatusService (HU-40)', () => {
  it('inactiva un procedimiento activo y audita en la misma transacción', async () => {
    const { service, proceduresRepository, audit, tx } = build(true);

    const result = await service.execute('proc-1', false, 'u-admin');

    expect(result.message).toBe('Procedimiento inactivado correctamente');
    expect(result.procedure).toMatchObject({ id: 'proc-1', name: 'Castración Felina', isActive: false });
    expect(tx.procedure.updateMany).toHaveBeenCalledWith({ where: { id: 'proc-1', isActive: true }, data: { isActive: false } });
    expect(tx.servicio.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { estado: false },
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, {
      actorId: 'u-admin',
      action: 'Inactivar',
      module: 'Procedimientos',
      affectedRecord: 'Castración Felina (Cirugía)',
      previousValue: { status: 'Activo' },
      newValue: { status: 'Inactivo' },
    });
  });

  it('activa un procedimiento inactivo y audita', async () => {
    const { service, proceduresRepository, audit, tx } = build(false);

    const result = await service.execute('proc-1', true, 'u-admin');

    expect(result.message).toBe('Procedimiento activado correctamente');
    expect(result.procedure.isActive).toBe(true);
    expect(tx.procedure.updateMany).toHaveBeenCalledWith({ where: { id: 'proc-1', isActive: false }, data: { isActive: true } });
    expect(tx.servicio.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { estado: true },
    }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'Activar',
      previousValue: { status: 'Inactivo' },
      newValue: { status: 'Activo' },
    }));
  });

  it.each([[true, PROCEDURE_STATUS_MESSAGES.activated], [false, PROCEDURE_STATUS_MESSAGES.inactivated]])(
    'no escribe ni audita si el procedimiento ya tiene isActive=%s',
    async (isActive, message) => {
      const { service, proceduresRepository, audit, tx, existing } = build(isActive);

      const result = await service.execute('proc-1', isActive, 'u-admin');

      expect(result).toEqual({ message, procedure: existing });
      expect(tx.procedure.updateMany).not.toHaveBeenCalled();
      expect(tx.servicio.updateMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('impide activar un procedimiento cuyo tipo está inactivo', async () => {
    const { service, proceduresRepository, audit, tx } = build(false);
    tx.procedure.findUnique.mockResolvedValue({
      id: 'proc-1',
      name: 'Curación QA',
      isActive: false,
      procedureType: { id: 'pt-1', name: 'Tipo QA Inactivo', isActive: false },
    });

    await expect(service.execute('proc-1', true, 'u-admin')).rejects.toMatchObject({
      statusCode: 409,
      message: PROCEDURE_STATUS_MESSAGES.inactiveType,
    });
    expect(tx.procedure.updateMany).not.toHaveBeenCalled();
    expect(tx.servicio.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('impide inactivar un procedimiento con citas futuras en un servicio huérfano de nombre canónico', async () => {
    const { service, proceduresRepository, audit, tx } = build(true, { futureAppointment: true });
    tx.servicio.findMany.mockResolvedValue([{ id: 'orphan-service', procedureId: null }]);

    await expect(service.execute('proc-1', false, 'u-admin')).rejects.toMatchObject({
      statusCode: 409,
      message: 'Existen citas programadas a futuro para este procedimiento. Cancélalas o reasígnalas antes de inactivarlo',
    });
    expect(tx.cita.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ servicioId: { in: ['orphan-service'] } }),
    }));
    expect(tx.procedure.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('no duplica el cambio cuando una solicitud concurrente pierde la carrera', async () => {
    const { service, audit, tx, existing } = build(false);
    tx.procedure.updateMany.mockResolvedValue({ count: 0 });
    tx.procedure.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce({ ...existing, isActive: true });

    const result = await service.execute('proc-1', true, 'u-admin');

    expect(result).toEqual({ message: PROCEDURE_STATUS_MESSAGES.activated, procedure: { ...existing, isActive: true } });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('impide inactivar un procedimiento con citas futuras programadas en la agenda', async () => {
    const { service, proceduresRepository, audit, tx } = build(true, {
      linkedServiceIds: ['servicio-1'],
      futureAppointment: true,
    });

    await expect(service.execute('proc-1', false, 'u-admin')).rejects.toMatchObject({
      statusCode: 409,
      message: 'Existen citas programadas a futuro para este procedimiento. Cancélalas o reasígnalas antes de inactivarlo',
    });
    expect(tx.procedure.updateMany).not.toHaveBeenCalled();
    expect(tx.servicio.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('responde 404 si el procedimiento no existe', async () => {
    const { service, proceduresRepository, audit, tx } = build();
    tx.procedure.findUnique.mockResolvedValue(null);

    await expect(service.execute('proc-x', false, 'u-admin')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Procedimiento no encontrado',
    });
    expect(tx.procedure.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('ProceduresController status change (HU-40)', () => {
  const procedure = { id: 'proc-1', name: 'Castración Felina', isActive: false };

  function controller() {
    const changeStatusService = { execute: vi.fn(async () => ({ message: 'Procedimiento inactivado correctamente', procedure })) };
    const instance = new ProceduresController({} as never, {} as never, changeStatusService as never);
    return { instance, changeStatusService };
  }

  it('exige el permiso procedures:deactivate en las rutas de cambio de estado', () => {
    const changeStatusMethod = Object.getOwnPropertyDescriptor(ProceduresController.prototype, 'changeStatus')?.value;
    const deactivateMethod = Object.getOwnPropertyDescriptor(ProceduresController.prototype, 'deactivate')?.value;
    const activateMethod = Object.getOwnPropertyDescriptor(ProceduresController.prototype, 'activate')?.value;

    expect(Reflect.getMetadata(PERMISSIONS_METADATA, changeStatusMethod as object)).toEqual(['procedures:deactivate']);
    expect(Reflect.getMetadata(PERMISSIONS_METADATA, deactivateMethod as object)).toEqual(['procedures:deactivate']);
    expect(Reflect.getMetadata(PERMISSIONS_METADATA, activateMethod as object)).toEqual(['procedures:deactivate']);
  });

  it('delega con el usuario autenticado y responde con el procedimiento y el mensaje', async () => {
    const { instance, changeStatusService } = controller();

    const result = await instance.changeStatus('proc-1', { isActive: false }, { user: { id: 'u-admin' } } as never);

    expect(changeStatusService.execute).toHaveBeenCalledWith('proc-1', false, 'u-admin');
    expect(result).toMatchObject({ success: true, message: 'Procedimiento inactivado correctamente', data: procedure });
  });

  it('rechaza la petición sin usuario autenticado', async () => {
    const { instance, changeStatusService } = controller();

    await expect(instance.changeStatus('proc-1', { isActive: true }, {} as never)).rejects.toMatchObject({ statusCode: 401 });
    expect(changeStatusService.execute).not.toHaveBeenCalled();
  });
});
