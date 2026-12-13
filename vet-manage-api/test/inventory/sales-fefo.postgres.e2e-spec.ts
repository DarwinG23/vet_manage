import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import type { PrismaService } from '../../src/infrastructure/database/prisma/prisma.service.js';
import { InventoryService } from '../../src/modules/inventory/services/inventory.service.js';
import { SaleReturnsService } from '../../src/modules/sales/services/sale-returns.service.js';
import { SalesService } from '../../src/modules/sales/services/sales.service.js';

const connectionString = process.env.INVENTORY_TEST_DATABASE_URL;

function utcDate(offset: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
}

describe.skipIf(!connectionString)('HU-08b FEFO sales with PostgreSQL', () => {
  const prefix = `HU08b-${randomUUID()}`;
  const productIds: string[] = [];
  const personIds: string[] = [];
  const userIds: string[] = [];
  let db: PrismaClient;
  let sales: SalesService;
  let returns: SaleReturnsService;
  let categoryId: string;
  let createdCategoryId: string | undefined;
  let brandId: string;

  beforeAll(async () => {
    if (!connectionString || !new URL(connectionString).pathname.toLowerCase().includes('test')) {
      throw new Error('INVENTORY_TEST_DATABASE_URL must point to a test database');
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
    await db.$connect();
    sales = new SalesService(db as PrismaService);
    returns = new SaleReturnsService(db as PrismaService);

    const existing = await db.category.findUnique({ where: { name: 'Accesorios' } });
    const category = existing ?? await db.category.create({ data: { name: 'Accesorios' } });
    categoryId = category.id;
    if (!existing) createdCategoryId = categoryId;
    brandId = (await db.marca.create({ data: { name: prefix } })).id;

    for (const firstName of ['Ana', 'Luis']) {
      const person = await db.person.create({
        data: {
          identification: randomUUID().slice(0, 10),
          firstName,
          lastName: 'FEFO',
          email: `${prefix}-${firstName}@test.local`,
          user: { create: {} },
        },
        include: { user: true },
      });
      personIds.push(person.id);
      userIds.push(person.user!.id);
    }
  });

  afterAll(async () => {
    if (!db) return;
    try {
      const productId = { in: productIds };
      await db.productReturn.deleteMany({ where: { batch: { productId } } });
      await db.inventoryMovement.deleteMany({ where: { batch: { productId } } });
      await db.sale.deleteMany({ where: { details: { some: { productId } } } });
      await db.batch.deleteMany({ where: { productId } });
      await db.product.deleteMany({ where: { id: productId } });
      if (brandId) await db.marca.delete({ where: { id: brandId } });
      if (createdCategoryId) await db.category.delete({ where: { id: createdCategoryId } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      await db.person.deleteMany({ where: { id: { in: personIds } } });
    } finally {
      await db.$disconnect();
    }
  });

  async function fixture(lots: Array<{ units: number; expiresIn: number }>, name = 'Collar FEFO', id = randomUUID()) {
    const product = await db.product.create({
      data: {
        id, code: id, name, brandId, categoryId, unitPrice: 10,
        stock: lots.reduce((sum, lot) => sum + lot.units, 0),
        batches: {
          create: lots.map(({ units, expiresIn }, index) => ({
            code: `L-${index + 1}`, initialQuantity: units, availableQuantity: units,
            expirationDate: utcDate(expiresIn),
          })),
        },
      },
      include: { batches: { orderBy: { code: 'asc' } } },
    });
    productIds.push(product.id);
    return product;
  }

  const sell = (productId: string, quantity: number, cashierId = userIds[0]) =>
    sales.create({ items: [{ productId, quantity }] }, cashierId);

  async function inventory(ids: string[]) {
    const productId = { in: ids };
    return {
      products: await db.product.findMany({ where: { id: productId }, orderBy: { id: 'asc' } }),
      batches: await db.batch.findMany({ where: { productId }, orderBy: { id: 'asc' } }),
      movements: await db.inventoryMovement.findMany({ where: { batch: { productId } }, orderBy: { id: 'asc' } }),
    };
  }

  async function assertAllocation(
    saleId: string,
    productId: string,
    userId: string,
    allocations: Array<{ batchId: string; quantity: number; stockBefore: number; stockAfter: number }>,
  ) {
    const details = await db.saleDetail.findMany({ where: { saleId } });
    expect(details).toHaveLength(allocations.length);
    const { movements } = await inventory([productId]);
    expect(movements).toHaveLength(allocations.length);
    for (const { batchId, quantity, stockBefore, stockAfter } of allocations) {
      const detail = details.find((row) => row.batchId === batchId);
      expect(detail).toMatchObject({ productId, batchId, quantity });
      expect(detail?.appliedUnitPrice.toNumber()).toBe(10);
      expect(detail?.subtotal.toNumber()).toBe(quantity * 10);
      expect(movements.find((row) => row.batchId === batchId)).toMatchObject({
        saleDetailId: detail!.id, batchId, userId, type: 'VENTA', quantity, stockBefore, stockAfter,
      });
    }
  }

  it('4.1 splits 8 units as 5 + 3, records both linked movements and preserves the price in history', async () => {
    // Create the later-expiring lot first so insertion order is not FEFO order.
    const product = await fixture([{ units: 10, expiresIn: 20 }, { units: 5, expiresIn: 10 }]);
    const [later, earlier] = product.batches;
    const sale = await sell(product.id, 8);
    const saved = await db.sale.findUniqueOrThrow({ where: { id: sale.id } });
    expect(saved.status).toBe('PAID');
    expect(saved.subtotal.toNumber()).toBe(80);
    expect(saved.total.toNumber()).toBe(80);
    expect(sale).toMatchObject({ total: '80', createdAt: saved.occurredAt.toISOString(), cashier: expect.stringMatching(/\S/) });
    expect(sale.items).toHaveLength(2);
    expect(sale.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: product.id, batchCode: earlier.code, quantity: 5, unitPrice: '10', subtotal: '50', stockBefore: 5, stockAfter: 0 }),
      expect.objectContaining({ productId: product.id, batchCode: later.code, quantity: 3, unitPrice: '10', subtotal: '30', stockBefore: 10, stockAfter: 7 }),
    ]));
    await assertAllocation(sale.id, product.id, userIds[0], [
      { batchId: earlier.id, quantity: 5, stockBefore: 5, stockAfter: 0 },
      { batchId: later.id, quantity: 3, stockBefore: 10, stockAfter: 7 },
    ]);
    const { products, batches } = await inventory([product.id]);
    expect(products[0].stock).toBe(7);
    expect(batches).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: earlier.id, availableQuantity: 0 }),
      expect.objectContaining({ id: later.id, availableQuantity: 7 }),
    ]));

    await db.product.update({ where: { id: product.id }, data: { unitPrice: 25 } });
    const historical = (await sales.list()).find((row) => row.id === sale.id);
    expect(historical).toMatchObject({ total: sale.total, createdAt: sale.createdAt, cashier: sale.cashier });
    expect(historical?.items).toHaveLength(2);
    expect(historical?.items).toEqual(expect.arrayContaining(sale.items));
  });

  it('4.1 lists legacy details with null lot balances, even when an unlinked movement exists', async () => {
    const product = await fixture([{ units: 2, expiresIn: 10 }]);
    const [lot] = product.batches;
    const legacy = await db.sale.create({ data: {
      subtotal: 10, total: 10,
      details: { create: { productId: product.id, batchId: lot.id, quantity: 1, appliedUnitPrice: 10, subtotal: 10 } },
    }, include: { details: true } });
    await db.inventoryMovement.create({ data: {
      batchId: lot.id, userId: userIds[0], type: 'VENTA', quantity: 1, stockBefore: 20, stockAfter: 19,
    } });
    const historical = (await sales.list()).find((row) => row.id === legacy.id);
    expect(historical).toMatchObject({
      cashier: expect.any(String),
      items: [{ id: legacy.details[0].id, batchCode: lot.code, stockBefore: null, stockAfter: null }],
    });
  });

  it('4.2 reports only the 2 sellable units and leaves no writes when 4 are requested', async () => {
    const product = await fixture([{ units: 3, expiresIn: -1 }, { units: 2, expiresIn: 10 }], 'Antiparasitario X');
    const catalog = new InventoryService(db as PrismaService);
    const listed = (await catalog.listProducts({ search: product.code })).find((row) => row.id === product.id);
    expect(listed).toMatchObject({ stock: 5, sellableStock: 2 });
    const before = await inventory([product.id]);
    const saleCount = await db.sale.count();

    await expect(sell(product.id, 4)).rejects.toMatchObject({
      statusCode: 400, message: 'Stock insuficiente: solo hay 2 unidades disponibles de Antiparasitario X',
    });
    expect(await inventory([product.id])).toEqual(before);
    expect(await db.sale.count()).toBe(saleCount);
    expect(await db.saleDetail.count({ where: { productId: product.id } })).toBe(0);
  });

  it('4.2 skips an expired lot that could fill the order and sells a lot expiring today first', async () => {
    const product = await fixture([{ units: 10, expiresIn: -1 }, { units: 2, expiresIn: 0 }, { units: 2, expiresIn: 10 }]);
    const [expired, today, later] = product.batches;
    const sale = await sell(product.id, 3);

    await assertAllocation(sale.id, product.id, userIds[0], [
      { batchId: today.id, quantity: 2, stockBefore: 2, stockAfter: 0 },
      { batchId: later.id, quantity: 1, stockBefore: 2, stockAfter: 1 },
    ]);
    const { products, batches } = await inventory([product.id]);
    expect(products[0].stock).toBe(11);
    expect(batches.find((batch) => batch.id === expired.id)).toEqual(expired);
    expect(batches.find((batch) => batch.id === today.id)?.availableQuantity).toBe(0);
    expect(batches.find((batch) => batch.id === later.id)?.availableQuantity).toBe(1);
  });

  it('4.3 rolls back the whole cart when its second product has insufficient stock', async () => {
    // The first line also sorts first in the transaction's product ID order.
    const [firstId, secondId] = [randomUUID(), randomUUID()].sort();
    const first = await fixture([{ units: 5, expiresIn: 10 }], 'Con stock', firstId);
    const second = await fixture([{ units: 1, expiresIn: 10 }], 'Sin stock suficiente', secondId);
    const ids = [first.id, second.id];
    const before = await inventory(ids);
    const saleCount = await db.sale.count();

    await expect(sales.create({ items: ids.map((productId) => ({ productId, quantity: 2 })) }, userIds[0]))
      .rejects.toMatchObject({ statusCode: 400, message: `Stock insuficiente: solo hay 1 unidades disponibles de ${second.name}` });
    expect(await inventory(ids)).toEqual(before);
    expect(await db.sale.count()).toBe(saleCount);
    expect(await db.saleDetail.count({ where: { productId: { in: ids } } })).toBe(0);
  });

  it('4.3 commits only one complete allocation when two sales compete for the same lots', async () => {
    const product = await fixture([{ units: 2, expiresIn: 10 }, { units: 3, expiresIn: 20 }]);
    const [earlier, later] = product.batches;
    const saleCount = await db.sale.count();
    const results = await Promise.allSettled(userIds.map((userId) => sell(product.id, 4, userId)));
    const winner = results.findIndex((result) => result.status === 'fulfilled');
    const committed = results[winner];
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results[1 - winner]).toMatchObject({
      status: 'rejected', reason: { statusCode: 400, message: `Stock insuficiente: solo hay 1 unidades disponibles de ${product.name}` },
    });
    if (committed.status !== 'fulfilled') throw new Error('Expected one committed sale');

    await assertAllocation(committed.value.id, product.id, userIds[winner], [
      { batchId: earlier.id, quantity: 2, stockBefore: 2, stockAfter: 0 },
      { batchId: later.id, quantity: 2, stockBefore: 3, stockAfter: 1 },
    ]);
    const { products, batches } = await inventory([product.id]);
    expect(products[0].stock).toBe(1);
    expect(batches.find((batch) => batch.id === earlier.id)?.availableQuantity).toBe(0);
    expect(batches.find((batch) => batch.id === later.id)?.availableQuantity).toBe(1);
    expect(await db.sale.count()).toBe(saleCount + 1);
    expect(await db.saleDetail.count({ where: { productId: product.id } })).toBe(2);
  });

  it('4.4 returns each selected lot independently without changing the existing inventory policy', async () => {
    const product = await fixture([{ units: 5, expiresIn: 10 }, { units: 10, expiresIn: 20 }]);
    const [earlier, later] = product.batches;
    const sale = await sell(product.id, 8);
    const available = await returns.getReturnableItems(sale.id);
    expect(available.items).toHaveLength(2);
    const firstId = available.items.find((item) => item.batchId === earlier.id)!.saleDetailId;
    const secondId = available.items.find((item) => item.batchId === later.id)!.saleDetailId;
    const before = await inventory([product.id]);
    const input = { saleId: sale.id, reason: 'Producto no utilizado', condition: 'Apto para venta' };
    const register = (saleDetailId: string, quantity: number) =>
      returns.register({ ...input, saleDetailId, quantity }, userIds[1]);

    await expect(register(secondId, 2)).resolves.toMatchObject({ batchId: later.id, saleDetailId: secondId, remainingQuantity: 1 });
    await expect(register(secondId, 2)).rejects.toMatchObject({
      statusCode: 409, message: 'La cantidad supera las unidades pendientes de devolución',
    });
    await expect(register(firstId, 5)).resolves.toMatchObject({ batchId: earlier.id, saleDetailId: firstId, remainingQuantity: 0 });
    const { items } = await returns.getReturnableItems(sale.id);
    expect(items).toHaveLength(2);
    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ saleDetailId: firstId, batchId: earlier.id, soldQuantity: 5, returnedQuantity: 5, remainingQuantity: 0 }),
      expect.objectContaining({ saleDetailId: secondId, batchId: later.id, soldQuantity: 3, returnedQuantity: 2, remainingQuantity: 1 }),
    ]));

    const records = await db.productReturn.findMany({ where: { saleDetailId: { in: [firstId, secondId] } } });
    expect(records).toHaveLength(2);
    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({ saleDetailId: firstId, batchId: earlier.id, quantity: 5, type: 'CLIENTE', status: 'DEVUELTO' }),
      expect.objectContaining({ saleDetailId: secondId, batchId: later.id, quantity: 2, type: 'CLIENTE', status: 'DEVUELTO' }),
    ]));
    expect(await inventory([product.id])).toEqual(before);
  });
});
