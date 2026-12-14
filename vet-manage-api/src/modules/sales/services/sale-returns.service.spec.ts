import { describe, expect, it, vi } from 'vitest';
import { SaleReturnsService } from './sale-returns.service.js';

const saleId = '123e4567-e89b-42d3-a456-426614174000';
const detailId = '123e4567-e89b-42d3-a456-426614174001';
const batchId = '123e4567-e89b-42d3-a456-426614174002';
const userId = '123e4567-e89b-42d3-a456-426614174003';

function setup() {
  const record = {
    id: '123e4567-e89b-42d3-a456-426614174004', saleDetailId: detailId, batchId,
    quantity: 2, reason: 'Producto no utilizado', condition: 'Apto para venta', userId,
    status: 'DEVUELTO', type: 'CLIENTE',
  };
  const tx = {
    $queryRaw: vi.fn()
      .mockResolvedValueOnce([{ status: 'PAID' }])
      .mockResolvedValue([{ id: batchId, product_id: 'product-id', available_quantity: 20 }]),
    saleDetail: { findFirst: vi.fn().mockResolvedValue({ batchId, quantity: 5, product: { category: { name: 'Accesorios' } } }) },
    productReturn: {
      aggregate: vi.fn().mockResolvedValue({ _sum: { quantity: 0 } }),
      findUnique: vi.fn().mockResolvedValue(null),
      createManyAndReturn: vi.fn().mockResolvedValue([record]),
    },
    batch: { findUnique: vi.fn().mockResolvedValue({ id: batchId, availableQuantity: 20, productId: 'product-id' }), update: vi.fn() },
    product: { update: vi.fn() },
    inventoryMovement: { create: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (operation: (transaction: typeof tx) => unknown) => operation(tx)) };
  return { service: new SaleReturnsService(prisma as never), tx };
}

describe('SaleReturnsService · HU-18b', () => {
  it('aumenta lote y producto aptos y registra el movimiento con saldos y usuario', async () => {
    const { service, tx } = setup();
    tx.batch.update.mockResolvedValue({ id: batchId, availableQuantity: 22, productId: 'product-id' });
    tx.product.update.mockResolvedValue({ id: 'product-id', stock: 22 });
    tx.inventoryMovement.create.mockResolvedValue({ id: 'movement-id' });

    await service.register({ saleId, saleDetailId: detailId, quantity: 2, reason: 'Producto no utilizado', condition: 'Apto para venta' }, userId);

    expect(tx.batch.update).toHaveBeenCalledWith({ where: { id: batchId }, data: { availableQuantity: { increment: 2 } } });
    expect(tx.product.update).toHaveBeenCalledWith({ where: { id: 'product-id' }, data: { stock: { increment: 2 } } });
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({ data: {
      batchId, type: 'DEVOLUCION_VENTA', quantity: 2, stockBefore: 20, stockAfter: 22,
      reason: 'Producto no utilizado', userId,
    } });
  });

  it('mantiene el lote y producto sin cambio cuando el artículo no está apto', async () => {
    const { service, tx } = setup();
    tx.inventoryMovement.create.mockResolvedValue({ id: 'movement-id' });

    await service.register({ saleId, saleDetailId: detailId, quantity: 2, reason: 'Producto dañado', condition: 'No apto para venta' }, userId);

    expect(tx.batch.update).not.toHaveBeenCalled();
    expect(tx.product.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      batchId, type: 'DEVOLUCION_VENTA', quantity: 2, stockBefore: 20, stockAfter: 20,
      reason: 'Producto dañado', userId,
    }) });
  });

  it('rechaza categorías distintas de Accesorios antes de crear registros', async () => {
    const { service, tx } = setup();
    tx.saleDetail.findFirst.mockResolvedValue({ batchId, quantity: 5, product: { category: { name: 'Alimentos' } } });

    await expect(service.register({
      saleId, saleDetailId: detailId, quantity: 1, reason: 'Devolución', condition: 'Apto para venta',
    }, userId)).rejects.toMatchObject({ message: 'Solo se permiten devoluciones de productos de la categoría Accesorios' });

    expect(tx.productReturn.createManyAndReturn).not.toHaveBeenCalled();
    expect(tx.batch.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });
});
