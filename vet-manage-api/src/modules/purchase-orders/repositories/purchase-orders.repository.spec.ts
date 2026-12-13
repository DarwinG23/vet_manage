import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';
import type { CreatePurchaseOrderData } from './purchase-orders.repository.js';
import { PurchaseOrdersRepository } from './purchase-orders.repository.js';

const SUPPLIER_ID = '123e4567-e89b-12d3-a456-426614174000';
const PRODUCT_ID = '123e4567-e89b-12d3-a456-426614174001';
const orderRecord = {
  id: '123e4567-e89b-12d3-a456-426614174002',
  number: 1,
  orderDate: new Date('2026-11-26T15:00:00.000Z'),
  status: 'PENDING',
  total: new Prisma.Decimal('12.50'),
  supplier: { id: SUPPLIER_ID, businessName: 'Proveedor', ruc: '0012345678001' },
  items: [],
};

function build(isActive = true) {
  const tx = {
    $queryRaw: vi.fn(async () => (isActive ? [{ isActive: true }] : [{ isActive: false }])),
    purchaseOrder: {
      create: vi.fn(async () => orderRecord),
      count: vi.fn(async () => 1),
    },
  };
  const prisma = {
    purchaseOrder: { count: vi.fn(async () => 0) },
    $transaction: vi.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx)),
  };
  return { repository: new PurchaseOrdersRepository(prisma as never), prisma, tx };
}

const createData: CreatePurchaseOrderData = {
  supplierId: SUPPLIER_ID,
  total: '12.50',
  items: [{ productId: PRODUCT_ID, quantity: 1, unitPrice: '12.50', subtotal: '12.50' }],
};

describe('PurchaseOrdersRepository supplier coordination (HU-26/HU-27)', () => {
  it('serializa la creación y verifica el proveedor activo dentro de la transacción', async () => {
    const ctx = build();

    await expect(ctx.repository.create(createData)).resolves.toEqual(orderRecord);

    expect(ctx.prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    expect(ctx.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(ctx.tx.purchaseOrder.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ supplierId: SUPPLIER_ID, status: 'PENDING' }),
    }));
  });

  it('no crea una orden si el proveedor se inactivó antes de adquirir el bloqueo', async () => {
    const ctx = build(false);

    await expect(ctx.repository.create(createData)).rejects.toMatchObject({
      statusCode: 409,
      message: 'El proveedor seleccionado está inactivo',
    });
    expect(ctx.tx.purchaseOrder.create).not.toHaveBeenCalled();
  });

  it('informa si el proveedor desapareció antes de crear la orden', async () => {
    const ctx = build();
    ctx.tx.$queryRaw.mockResolvedValue([]);

    await expect(ctx.repository.create(createData)).rejects.toMatchObject({
      statusCode: 404,
      message: 'El proveedor seleccionado no existe',
    });
    expect(ctx.tx.purchaseOrder.create).not.toHaveBeenCalled();
  });

  it('consulta PENDING y PARTIALLY_RECEIVED usando el mismo cliente transaccional cuando se proporciona', async () => {
    const ctx = build();
    const transactionClient = ctx.tx as unknown as Prisma.TransactionClient;

    await expect(ctx.repository.hasPendingOrders(SUPPLIER_ID, transactionClient)).resolves.toBe(true);

    expect(ctx.tx.purchaseOrder.count).toHaveBeenCalledWith({
      where: { supplierId: SUPPLIER_ID, status: { in: ['PENDING', 'PARTIALLY_RECEIVED'] } },
    });
    expect(ctx.prisma.purchaseOrder.count).not.toHaveBeenCalled();
  });

  it('permite consultar el indicador fuera de una transacción para los consumidores actuales', async () => {
    const ctx = build();
    ctx.prisma.purchaseOrder.count.mockResolvedValue(0);

    await expect(ctx.repository.hasPendingOrders(SUPPLIER_ID)).resolves.toBe(false);

    expect(ctx.prisma.purchaseOrder.count).toHaveBeenCalledWith({
      where: { supplierId: SUPPLIER_ID, status: { in: ['PENDING', 'PARTIALLY_RECEIVED'] } },
    });
    expect(ctx.tx.purchaseOrder.count).not.toHaveBeenCalled();
  });
});
