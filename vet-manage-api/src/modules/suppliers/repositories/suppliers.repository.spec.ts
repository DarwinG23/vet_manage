import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';
import { SuppliersRepository } from './suppliers.repository.js';

const now = new Date('2026-11-20T10:00:00.000Z');
const sample = {
  id: '123e4567-e89b-12d3-a456-426614174000',
  businessName: 'Distribuidora Vet',
  ruc: '0012345678001',
  isActive: true,
  createdAt: now,
  updatedAt: now,
};

function build() {
  const supplier = {
    create: vi.fn(async () => sample),
    findMany: vi.fn(async () => [sample]),
    findUnique: vi.fn(async () => sample),
    update: vi.fn(async () => sample),
    count: vi.fn(async () => 1),
  };
  const tx = {
    supplier,
    $queryRaw: vi.fn(async () => [{ id: sample.id, isActive: true }]),
  };
  const prisma = {
    supplier,
    $transaction: vi.fn(async (
      operation: Promise<unknown>[] | ((client: typeof tx) => Promise<unknown>),
    ) => Array.isArray(operation) ? Promise.all(operation) : operation(tx)),
  };
  return { repository: new SuppliersRepository(prisma as never), prisma, supplier, tx };
}

describe('SuppliersRepository', () => {
  it('crea explícitamente el proveedor con estado activo', async () => {
    const ctx = build();

    await ctx.repository.create({ businessName: sample.businessName, ruc: sample.ruc });

    expect(ctx.prisma.supplier.create).toHaveBeenCalledWith({
      data: { businessName: sample.businessName, ruc: sample.ruc, isActive: true },
      select: { id: true, businessName: true, ruc: true, isActive: true, createdAt: true, updatedAt: true },
    });
  });

  it('lista con paginación, búsqueda, estado y conteo en una transacción Prisma', async () => {
    const ctx = build();

    await ctx.repository.findSuppliers({ page: 3, pageSize: 5, search: '  Vet  ', status: 'INACTIVE' });

    const expectedWhere = {
      isActive: false,
      OR: [
        { businessName: { contains: 'Vet', mode: 'insensitive' } },
        { ruc: { contains: 'Vet', mode: 'insensitive' } },
      ],
    };
    expect(ctx.prisma.supplier.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expectedWhere,
      skip: 10,
      take: 5,
    }));
    expect(ctx.prisma.supplier.count).toHaveBeenCalledWith({ where: expectedWhere });
    expect(ctx.prisma.$transaction).toHaveBeenCalledOnce();
  });

  it('consulta por identificador y por RUC usando selectores mínimos', async () => {
    const ctx = build();

    await ctx.repository.findById(sample.id);
    await ctx.repository.findByRuc(sample.ruc);

    expect(ctx.prisma.supplier.findUnique).toHaveBeenNthCalledWith(1, {
      where: { id: sample.id },
      select: { id: true, businessName: true, ruc: true, isActive: true, createdAt: true, updatedAt: true },
    });
    expect(ctx.prisma.supplier.findUnique).toHaveBeenNthCalledWith(2, {
      where: { ruc: sample.ruc },
      select: { id: true },
    });
  });

  it('actualiza por UUID explícito y no permite que el repositorio reciba datos de estado arbitrarios', async () => {
    const ctx = build();

    await ctx.repository.update(sample.id, { businessName: 'Actualizado' });

    expect(ctx.prisma.supplier.update).toHaveBeenCalledWith({
      where: { id: sample.id },
      data: { businessName: 'Actualizado' },
      select: { id: true, businessName: true, ruc: true, isActive: true, createdAt: true, updatedAt: true },
    });
  });

  it('desactiva en una transacción y comparte el bloqueo con la comprobación de órdenes', async () => {
    const ctx = build();
    const inactiveSupplier = { ...sample, isActive: false };
    ctx.supplier.update.mockResolvedValue(inactiveSupplier);
    const hasPendingOrders = vi.fn(async (_tx: Prisma.TransactionClient) => false);

    await expect(ctx.repository.deactivate(sample.id, hasPendingOrders)).resolves.toEqual(inactiveSupplier);

    expect(ctx.prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    expect(ctx.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(hasPendingOrders).toHaveBeenCalledWith(ctx.tx);
    expect(ctx.supplier.update).toHaveBeenCalledWith({
      where: { id: sample.id },
      data: { isActive: false },
      select: { id: true, businessName: true, ruc: true, isActive: true, createdAt: true, updatedAt: true },
    });
  });

  it('rechaza proveedores inexistentes o inactivos sin consultar órdenes ni actualizarlos', async () => {
    const missing = build();
    missing.tx.$queryRaw.mockResolvedValue([]);
    const pendingCheck = vi.fn(async () => false);
    await expect(missing.repository.deactivate(sample.id, pendingCheck)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Proveedor no encontrado',
    });
    expect(pendingCheck).not.toHaveBeenCalled();
    expect(missing.supplier.update).not.toHaveBeenCalled();

    const inactive = build();
    inactive.tx.$queryRaw.mockResolvedValue([{ id: sample.id, isActive: false }]);
    await expect(inactive.repository.deactivate(sample.id, pendingCheck)).rejects.toMatchObject({
      statusCode: 409,
      code: 'SUPPLIER_ALREADY_INACTIVE',
    });
    expect(pendingCheck).not.toHaveBeenCalled();
    expect(inactive.supplier.update).not.toHaveBeenCalled();
  });

  it('rechaza órdenes pendientes y conserva intacto el proveedor', async () => {
    const ctx = build();
    const hasPendingOrders = vi.fn(async () => true);

    await expect(ctx.repository.deactivate(sample.id, hasPendingOrders)).rejects.toMatchObject({
      statusCode: 409,
      code: 'SUPPLIER_HAS_PENDING_ORDERS',
      message: 'No se puede desactivar el proveedor porque tiene órdenes pendientes o parcialmente recibidas.',
    });
    expect(ctx.supplier.update).not.toHaveBeenCalled();
  });

  it('activa proveedor inactivo bajo bloqueo transaccional y conserva sus demás campos', async () => {
    const ctx = build();
    ctx.tx.$queryRaw.mockResolvedValue([{ id: sample.id, isActive: false }]);
    ctx.supplier.update.mockResolvedValue(sample);

    await expect(ctx.repository.activate(sample.id)).resolves.toEqual(sample);

    expect(ctx.prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    expect(ctx.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(ctx.supplier.update).toHaveBeenCalledWith({
      where: { id: sample.id },
      data: { isActive: true },
      select: { id: true, businessName: true, ruc: true, isActive: true, createdAt: true, updatedAt: true },
    });
  });

  it('rechaza activar un proveedor inexistente o ya activo sin actualizarlo', async () => {
    const missing = build();
    missing.tx.$queryRaw.mockResolvedValue([]);
    await expect(missing.repository.activate(sample.id)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Proveedor no encontrado',
    });
    expect(missing.supplier.update).not.toHaveBeenCalled();

    const active = build();
    await expect(active.repository.activate(sample.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'SUPPLIER_ALREADY_ACTIVE',
      message: 'El proveedor ya está activo',
    });
    expect(active.supplier.update).not.toHaveBeenCalled();
  });
});
