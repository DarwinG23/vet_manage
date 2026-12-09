import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';
import { ProcedureAgendaPublisher, type PublishableProcedure } from './procedure-agenda-publisher.service.js';

const basePrice = new Prisma.Decimal('75');
const procedure = (overrides: Partial<PublishableProcedure> = {}): PublishableProcedure => ({
  id: 'procedure-1',
  name: 'Castración Felina',
  basePrice,
  requiresHospitalization: false,
  isActive: true,
  procedureType: { name: 'Cirugía' },
  ...overrides,
});

function makeTx() {
  return {
    sucursal: { findMany: vi.fn(async () => [{ id: 'branch-1' }, { id: 'branch-2' }]) },
    servicio: {
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(async () => ({ id: 'service-1', estado: true, tarifas: [] })),
      update: vi.fn(async () => ({ id: 'service-1', estado: true, tarifas: [] })),
    },
    tarifa: { createMany: vi.fn(async () => ({ count: 2 })) },
  };
}

describe('ProcedureAgendaPublisher', () => {
  const branchFindMany = vi.fn();
  const procedureFindMany = vi.fn();
  const transaction = vi.fn();
  const prisma = {
    sucursal: { findMany: branchFindMany },
    procedure: { findMany: procedureFindMany },
    $transaction: transaction,
  };
  let publisher: ProcedureAgendaPublisher;

  beforeEach(() => {
    vi.resetAllMocks();
    branchFindMany.mockResolvedValue([{ id: 'branch-1' }, { id: 'branch-2' }]);
    procedureFindMany.mockResolvedValue([]);
    transaction.mockImplementation(async (run: (client: unknown) => unknown) => run(makeTx()));
    publisher = new ProcedureAgendaPublisher(prisma as never);
  });

  it('publica un procedimiento como servicio con tarifas en sucursales activas', async () => {
    const tx = makeTx();

    await publisher.publish(tx as never, procedure());

    expect(tx.servicio.upsert).toHaveBeenCalledWith({
      where: { procedureId: 'procedure-1' },
      create: {
        nombre: 'Castración Felina (Cirugía)',
        duracionMaximaMin: 60,
        estado: true,
        procedureId: 'procedure-1',
      },
      update: {},
      select: { id: true, estado: true, tarifas: { where: { estado: true }, select: { sucursalId: true } } },
    });
    expect(tx.tarifa.createMany).toHaveBeenCalledWith({
      data: [
        { servicioId: 'service-1', sucursalId: 'branch-1', importe: basePrice, estado: true },
        { servicioId: 'service-1', sucursalId: 'branch-2', importe: basePrice, estado: true },
      ],
    });
  });

  it('adopta un servicio huérfano con el nombre canónico en lugar de duplicarlo', async () => {
    const tx = makeTx();
    const orphan = {
      id: 'orphan-service',
      estado: true,
      tarifas: [{ sucursalId: 'branch-1' }],
    };
    tx.servicio.findFirst.mockResolvedValue(orphan);
    tx.servicio.update.mockResolvedValue(orphan);

    await publisher.publish(tx as never, procedure());

    expect(tx.servicio.findFirst).toHaveBeenCalledWith({
      where: { nombre: 'Castración Felina (Cirugía)', procedureId: null },
      select: {
        id: true,
        estado: true,
        tarifas: { where: { estado: true }, select: { sucursalId: true } },
      },
    });
    expect(tx.servicio.update).toHaveBeenCalledWith({
      where: { id: 'orphan-service' },
      data: { procedureId: 'procedure-1', duracionMaximaMin: 60 },
      select: {
        id: true,
        estado: true,
        tarifas: { where: { estado: true }, select: { sucursalId: true } },
      },
    });
    expect(tx.servicio.upsert).not.toHaveBeenCalled();
    expect(tx.tarifa.createMany).toHaveBeenCalledWith({
      data: [{ servicioId: 'orphan-service', sucursalId: 'branch-2', importe: basePrice, estado: true }],
    });
  });

  it('usa 120 minutos y un nombre único cuando requiere hospitalización', async () => {
    const tx = makeTx();
    tx.servicio.findUnique
      .mockResolvedValueOnce({ id: 'existing-service' })
      .mockResolvedValueOnce(null);

    await publisher.publish(tx as never, procedure({
      id: 'procedure-2',
      name: 'Osteosíntesis',
      requiresHospitalization: true,
    }));

    expect(tx.servicio.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        nombre: 'Osteosíntesis (Cirugía) #2',
        duracionMaximaMin: 120,
      }),
    }));
  });

  it('publica procedimientos inactivos con servicio inactivo', async () => {
    const tx = makeTx();

    await publisher.publish(tx as never, procedure({ isActive: false }));

    expect(tx.servicio.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ estado: false }),
    }));
    expect(tx.tarifa.createMany).toHaveBeenCalled();
  });

  it('no crea tarifas si todavía no hay sucursales activas', async () => {
    const tx = makeTx();
    tx.sucursal.findMany.mockResolvedValue([]);

    await publisher.publish(tx as never, procedure());

    expect(tx.servicio.upsert).toHaveBeenCalled();
    expect(tx.tarifa.createMany).not.toHaveBeenCalled();
  });

  it('sincroniza estado y tarifas faltantes de un servicio ya vinculado', async () => {
    const tx = makeTx();
    procedureFindMany.mockResolvedValue([{
      ...procedure(),
      servicio: {
        id: 'service-1',
        estado: false,
        tarifas: [{ sucursalId: 'branch-1' }],
      },
    }]);
    transaction.mockImplementation(async (run: (client: unknown) => unknown) => run(tx));

    await publisher.ensureAll();

    expect(tx.servicio.update).toHaveBeenCalledWith({
      where: { id: 'service-1' },
      data: { estado: true },
    });
    expect(tx.servicio.upsert).not.toHaveBeenCalled();
    expect(tx.tarifa.createMany).toHaveBeenCalledWith({
      data: [{ servicioId: 'service-1', sucursalId: 'branch-2', importe: basePrice, estado: true }],
    });
  });

  it('crea el servicio faltante al sincronizar el catálogo', async () => {
    const tx = makeTx();
    procedureFindMany.mockResolvedValue([{ ...procedure(), servicio: null }]);
    transaction.mockImplementation(async (run: (client: unknown) => unknown) => run(tx));

    await publisher.ensureAll();

    expect(tx.servicio.upsert).toHaveBeenCalled();
    expect(tx.tarifa.createMany).toHaveBeenCalled();
  });

  it('no abre transacción cuando todo está sincronizado', async () => {
    procedureFindMany.mockResolvedValue([{
      ...procedure(),
      servicio: {
        id: 'service-1',
        estado: true,
        tarifas: [{ sucursalId: 'branch-1' }, { sucursalId: 'branch-2' }],
      },
    }]);

    await publisher.ensureAll();

    expect(transaction).not.toHaveBeenCalled();
  });

  it('trunca nombres que exceden la columna de servicios', () => {
    const name = 'A'.repeat(150);
    const typeName = 'B'.repeat(50);

    expect(publisher.serviceName(name, typeName, 1)).toHaveLength(150);
    expect(publisher.serviceName(name, typeName, 2)).toHaveLength(150);
    expect(publisher.serviceName(name, typeName, 2).endsWith(' #2')).toBe(true);
  });
});
