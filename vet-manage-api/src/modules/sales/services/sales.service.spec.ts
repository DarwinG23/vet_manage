import { describe, expect, it, vi } from 'vitest';
import { SalesService } from './sales.service.js';

const input = { items: [{ productId: 'product', quantity: 8 }] };
const product = {
  id: 'product', name: 'Antiparasitario X', stock: 15, unitPrice: '10',
  batches: [{ id: 'earlier', availableQuantity: 5 }, { id: 'later', availableQuantity: 10 }],
};

function setup() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    product: {
      findFirst: vi.fn().mockResolvedValue(product),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    batch: { updateManyAndReturn: vi.fn().mockResolvedValueOnce([{ availableQuantity: 0 }]).mockResolvedValueOnce([{ availableQuantity: 7 }]) },
    sale: {
      create: vi.fn().mockResolvedValue({ id: 'sale' }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'sale', total: '80', occurredAt: new Date(), details: [] }),
      findMany: vi.fn(),
    },
    saleDetail: { create: vi.fn() },
  };
  const prisma = { $transaction: vi.fn((run: (transaction: typeof tx) => unknown) => run(tx)), sale: tx.sale };
  return { service: new SalesService(prisma as never), prisma, tx };
}

describe('SalesService FEFO', () => {
  it('uses stable lot order, persists one balance per allocation and deducts physical stock once', async () => {
    const { service, tx } = setup();
    await expect(service.create(input, 'cashier')).resolves.toMatchObject({ total: '80' });
    expect(tx.product.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      include: { batches: { where: { availableQuantity: { gt: 0 }, expirationDate: { gte: expect.any(Date) } },
        orderBy: [{ expirationDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] } },
    }));
    expect(tx.batch.updateManyAndReturn.mock.calls.map(([args]) => [args.where.id, args.data.availableQuantity.decrement])).toEqual([['earlier', 5], ['later', 3]]);
    expect(tx.product.updateMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: { stock: { decrement: 8 } } }));
    expect(tx.saleDetail.create.mock.calls.map(([{ data }]) => [data.quantity, data.subtotal.toString(), data.inventoryMovement.create])).toEqual([
      [5, '50', expect.objectContaining({ batchId: 'earlier', stockBefore: 5, stockAfter: 0, userId: 'cashier' })],
      [3, '30', expect.objectContaining({ batchId: 'later', stockBefore: 10, stockAfter: 7, userId: 'cashier' })],
    ]);
  });

  it('reports sellable stock rather than physical stock and does not retry validation failures', async () => {
    const { service, tx, prisma } = setup();
    tx.product.findFirst.mockResolvedValue({ ...product, batches: [{ id: 'eligible', availableQuantity: 2 }] });
    await expect(service.create(input, 'cashier')).rejects.toMatchObject({
      message: 'Stock insuficiente: solo hay 2 unidades disponibles de Antiparasitario X',
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.batch.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('rejects inconsistent physical stock before making deductions', async () => {
    const { service, tx } = setup();
    tx.product.findFirst.mockResolvedValue({ ...product, stock: 7 });
    await expect(service.create(input, 'cashier')).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.batch.updateManyAndReturn).not.toHaveBeenCalled();
    expect(tx.sale.create).not.toHaveBeenCalled();
  });

  it('restarts from fresh reads without skipping a stale lot and caps retries at three', async () => {
    const { service, tx, prisma } = setup();
    tx.batch.updateManyAndReturn.mockReset().mockResolvedValue([]);
    await expect(service.create(input, 'cashier')).rejects.toMatchObject({ statusCode: 409 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(tx.product.findFirst).toHaveBeenCalledTimes(3);
    expect(tx.batch.updateManyAndReturn.mock.calls.map(([args]) => args.where.id)).toEqual(['earlier', 'earlier', 'earlier']);
    expect(tx.sale.create).not.toHaveBeenCalled();
  });

  it('retries PostgreSQL serialization failures wrapped by the Prisma adapter', async () => {
    const { service, tx, prisma } = setup();
    const serializationFailure = Object.assign(new Error('Prisma adapter query error'), {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { originalCode: '40001' } } },
    });
    tx.$queryRaw.mockRejectedValueOnce(serializationFailure);

    await expect(service.create(input, 'cashier')).resolves.toMatchObject({ total: '80' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('exposes linked balances and cashier without misrepresenting legacy balances', async () => {
    const { service, tx } = setup();
    const detail = { id: 'detail', productId: 'product', product, batch: { code: 'LOT' }, quantity: 5, appliedUnitPrice: '10', subtotal: '50' };
    tx.sale.findMany.mockResolvedValue([
      { id: 'new', total: '50', occurredAt: new Date(), details: [{ ...detail, inventoryMovement: {
        stockBefore: 5, stockAfter: 0, user: { person: { firstName: 'Ana', lastName: 'Lopez' } },
      } }] },
      { id: 'old', total: '50', occurredAt: new Date(), details: [{ ...detail, inventoryMovement: null }] },
    ]);
    const [current, historical] = await service.list();
    expect(current).toMatchObject({ cashier: 'Ana Lopez', items: [{ stockBefore: 5, stockAfter: 0 }] });
    expect(historical).toMatchObject({ cashier: 'No disponible', items: [{ stockBefore: null, stockAfter: null }] });
  });
});
