import { PrismaPg } from '@prisma/adapter-pg';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { PurchaseOrdersRepository } from '../../src/modules/purchase-orders/repositories/purchase-orders.repository.js';
import { PurchaseOrdersService } from '../../src/modules/purchase-orders/services/purchase-orders.service.js';
import { SuppliersRepository } from '../../src/modules/suppliers/repositories/suppliers.repository.js';
import { SuppliersService } from '../../src/modules/suppliers/services/suppliers.service.js';

// Opt-in only. Never fall back to the application's DATABASE_URL.
const connectionString = process.env.SUPPLIER_TEST_DATABASE_URL;

describe.skipIf(!connectionString)('HU-26 supplier status changes with isolated PostgreSQL', () => {
  let prisma: PrismaClient;
  let suppliers: SuppliersService;
  let purchaseOrders: PurchaseOrdersService;
  let supplierId: string;
  let productId: string;
  let categoryId: string;
  let brandId: string;
  const prefix = `HU26-${randomUUID()}`;

  beforeAll(async () => {
    if (!connectionString || !new URL(connectionString).pathname.toLowerCase().includes('test')) {
      throw new Error('SUPPLIER_TEST_DATABASE_URL debe apuntar a una base de pruebas aislada');
    }

    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
    await prisma.$connect();
    const supplierRepository = new SuppliersRepository(prisma as never);
    const purchaseOrdersRepository = new PurchaseOrdersRepository(prisma as never);
    purchaseOrders = new PurchaseOrdersService(purchaseOrdersRepository);
    suppliers = new SuppliersService(supplierRepository, purchaseOrders);
    categoryId = (await prisma.category.create({ data: { name: `${prefix}-category` } })).id;
    brandId = (await prisma.marca.create({ data: { name: `${prefix}-brand` } })).id;
  });

  beforeEach(async () => {
    const supplier = await prisma.supplier.create({
      data: {
        businessName: `${prefix}-supplier`,
        ruc: randomInt(0, 1_000_000_000_000).toString().padStart(13, '0'),
      },
    });
    supplierId = supplier.id;
    const product = await prisma.product.create({
      data: {
        code: `${prefix}-${randomUUID()}`,
        name: `${prefix}-product`,
        unitPrice: '10.00',
        categoryId,
        brandId,
      },
    });
    productId = product.id;
  });

  afterEach(async () => {
    if (supplierId) await prisma.purchaseOrder.deleteMany({ where: { supplierId } });
    if (productId) await prisma.product.delete({ where: { id: productId } });
    if (supplierId) await prisma.supplier.delete({ where: { id: supplierId } });
    supplierId = '';
    productId = '';
  });

  afterAll(async () => {
    if (!prisma) return;
    if (categoryId) await prisma.category.delete({ where: { id: categoryId } });
    if (brandId) await prisma.marca.delete({ where: { id: brandId } });
    await prisma.$disconnect();
  });

  async function createOrder() {
    return purchaseOrders.create({
      supplierId,
      items: [{ productId, quantity: 2, unitPrice: '10.00' }],
    });
  }

  async function waitForSupplierLockWaiters(expected: number) {
    const deadline = Date.now() + 5_000;
    do {
      const [activity] = await prisma.$queryRaw<Array<{ waiters: number }>>`
        SELECT COUNT(*)::int AS "waiters"
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock'
          AND query ILIKE '%suppliers%'
      `;
      if (activity.waiters >= expected) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    throw new Error(`Se esperaban ${expected} solicitudes bloqueadas sobre suppliers en PostgreSQL`);
  }

  it('permite desactivar sin órdenes y conserva todos los campos del proveedor', async () => {
    const before = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

    const result = await suppliers.deactivate(supplierId);

    expect(result).toMatchObject({
      id: before.id,
      businessName: before.businessName,
      ruc: before.ruc,
      isActive: false,
    });
    await expect(createOrder()).rejects.toMatchObject({
      statusCode: 409,
      message: 'El proveedor seleccionado está inactivo',
    });
    await expect(prisma.purchaseOrder.count({ where: { supplierId } })).resolves.toBe(0);
    await expect(prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } })).resolves.toMatchObject({
      id: before.id,
      businessName: before.businessName,
      ruc: before.ruc,
      isActive: false,
    });
  });

  it.each(['PENDING', 'PARTIALLY_RECEIVED'] as const)(
    'rechaza desactivar cuando existe una orden %s', async (status) => {
      const order = await createOrder();
      if (status === 'PARTIALLY_RECEIVED') {
        await prisma.purchaseOrderItem.updateMany({ where: { purchaseOrderId: order.id }, data: { receivedQuantity: 1 } });
        await prisma.purchaseOrder.update({ where: { id: order.id }, data: { status } });
      }

      await expect(suppliers.deactivate(supplierId)).rejects.toMatchObject({
        statusCode: 409,
        code: 'SUPPLIER_HAS_PENDING_ORDERS',
      });
      await expect(prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } }))
        .resolves.toMatchObject({ isActive: true });
      await expect(prisma.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } }))
        .resolves.toMatchObject({ supplierId, status });
    },
  );

  it('permite desactivar con órdenes recibidas y conserva el proveedor y el historial de órdenes', async () => {
    const order = await createOrder();
    await prisma.purchaseOrderItem.updateMany({ where: { purchaseOrderId: order.id }, data: { receivedQuantity: 2 } });
    await prisma.purchaseOrder.update({ where: { id: order.id }, data: { status: 'RECEIVED' } });
    const supplierBefore = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

    await expect(suppliers.deactivate(supplierId)).resolves.toMatchObject({
      id: supplierId,
      businessName: supplierBefore.businessName,
      ruc: supplierBefore.ruc,
      isActive: false,
    });
    await expect(prisma.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } }))
      .resolves.toMatchObject({ supplierId, status: 'RECEIVED' });
  });

  it('rechaza un proveedor inexistente y una repetición sobre un proveedor inactivo sin actualizarlo', async () => {
    await expect(suppliers.deactivate('123e4567-e89b-12d3-a456-426614174099')).rejects.toMatchObject({ statusCode: 404 });
    await suppliers.deactivate(supplierId);
    const inactiveBefore = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

    await expect(suppliers.deactivate(supplierId)).rejects.toMatchObject({
      statusCode: 409,
      code: 'SUPPLIER_ALREADY_INACTIVE',
    });
    await expect(prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } }))
      .resolves.toEqual(inactiveBefore);
  });

  it('reactiva conservando los datos y el historial, y permite seleccionar el proveedor en HU-27', async () => {
    const receivedOrder = await createOrder();
    await prisma.purchaseOrderItem.updateMany({
      where: { purchaseOrderId: receivedOrder.id },
      data: { receivedQuantity: 2 },
    });
    await prisma.purchaseOrder.update({ where: { id: receivedOrder.id }, data: { status: 'RECEIVED' } });
    const before = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    await prisma.supplier.update({ where: { id: supplierId }, data: { isActive: false } });

    await expect(suppliers.activate(supplierId)).resolves.toMatchObject({
      id: supplierId,
      businessName: before.businessName,
      ruc: before.ruc,
      isActive: true,
    });
    await expect(createOrder()).resolves.toMatchObject({
      status: 'PENDING',
      supplier: { id: supplierId, businessName: before.businessName, ruc: before.ruc },
    });
    await expect(prisma.purchaseOrder.findUniqueOrThrow({ where: { id: receivedOrder.id } }))
      .resolves.toMatchObject({ supplierId, status: 'RECEIVED' });
  });

  it('serializa dos activaciones simultáneas: una activa y la repetida recibe conflicto', async () => {
    await prisma.supplier.update({ where: { id: supplierId }, data: { isActive: false } });

    const results = await Promise.allSettled([
      suppliers.activate(supplierId),
      suppliers.activate(supplierId),
    ]);
    const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      status: 'rejected',
      reason: { statusCode: 409, code: 'SUPPLIER_ALREADY_ACTIVE' },
    });
    expect(supplier).toMatchObject({
      id: supplierId,
      businessName: `${prefix}-supplier`,
      isActive: true,
    });
  });

  it('serializa la creación de una orden con la desactivación concurrente', async () => {
    let releaseLock!: () => void;
    let signalLockAcquired!: () => void;
    const lockAcquired = new Promise<void>((resolve) => { signalLockAcquired = resolve; });
    const releaseSignal = new Promise<void>((resolve) => { releaseLock = resolve; });
    const blocker = prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "suppliers" WHERE "id" = ${supplierId}::uuid FOR NO KEY UPDATE
      `);
      signalLockAcquired();
      await releaseSignal;
    });
    await lockAcquired;

    const resultsPromise = Promise.allSettled([
      suppliers.deactivate(supplierId),
      createOrder(),
    ]);
    let lockWaitError: unknown;
    try {
      await waitForSupplierLockWaiters(2);
    } catch (cause) {
      lockWaitError = cause;
    } finally {
      releaseLock();
    }
    await blocker;
    const results = await resultsPromise;
    if (lockWaitError) throw lockWaitError;

    const deactivation = results[0];
    const orderCreation = results[1];
    const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    const pendingOrders = await prisma.purchaseOrder.count({
      where: { supplierId, status: { in: ['PENDING', 'PARTIALLY_RECEIVED'] } },
    });

    expect([deactivation.status, orderCreation.status].sort()).toEqual(['fulfilled', 'rejected']);
    if (deactivation.status === 'fulfilled') {
      expect(orderCreation).toMatchObject({
        status: 'rejected',
        reason: { statusCode: 409, message: 'El proveedor seleccionado está inactivo' },
      });
      expect(supplier.isActive).toBe(false);
      expect(pendingOrders).toBe(0);
    } else {
      expect(deactivation).toMatchObject({
        status: 'rejected',
        reason: { statusCode: 409, code: 'SUPPLIER_HAS_PENDING_ORDERS' },
      });
      expect(orderCreation.status).toBe('fulfilled');
      expect(supplier.isActive).toBe(true);
      expect(pendingOrders).toBe(1);
    }
  });
});
