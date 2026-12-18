import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import configuration from '../../src/config/configuration.js';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/infrastructure/database/prisma/prisma.service.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';
import { PurchaseOrdersModule } from '../../src/modules/purchase-orders/purchase-orders.module.js';

const SUPPLIER = '123e4567-e89b-12d3-a456-426614174000';
const DOG_FOOD = '123e4567-e89b-12d3-a456-426614174001';
const SHAMPOO = '123e4567-e89b-12d3-a456-426614174002';
const ORDER = '123e4567-e89b-12d3-a456-426614174100';
const ITEM_1 = '123e4567-e89b-12d3-a456-426614174101';
const ITEM_2 = '123e4567-e89b-12d3-a456-426614174102';

type Item = { id: string; quantity: number; receivedQuantity: number; unitPrice: Prisma.Decimal; subtotal: Prisma.Decimal };
type Order = {
  id: string; number: number; orderDate: Date; supplierId: string;
  status: 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED'; total: Prisma.Decimal; items: Item[];
};

describe('Recepción de órdenes de compra (HU-28, e2e)', () => {
  let app: INestApplication;
  let permissions: Set<string>;
  let orders: Order[];
  let products: Array<{ id: string; code: string; name: string; stock: number; minimumStock: number | null; isActive: boolean }>;
  let batches: Array<{ id: string; productId: string; code: string; expirationDate: Date; initialQuantity: number; availableQuantity: number }>;
  let movements: Array<Record<string, unknown>>;
  let receipts: Array<{
    id: string; purchaseOrderId: string; receivedAt: Date; userId: string;
    items: Array<{ id: string; purchaseOrderItemId: string; batchId: string; quantity: number }>;
  }>;
  let sequence: number;

  const tokens = { verify: vi.fn(async () => 'user-1') };
  const access = {
    findActiveUser: vi.fn(async () => ({ id: 'user-1' })),
    getPermissionKeys: vi.fn(async () => permissions),
  };

  const supplierRef = { id: SUPPLIER, businessName: 'Distribuidora Vet', ruc: '0012345678001' };
  const productRef = (id: string) => {
    const { code, name, isActive } = products.find((p) => p.id === id)!;
    return { id, code, name, isActive };
  };
  const toOrderRecord = (order: Order) => ({
    ...order,
    supplier: supplierRef,
    items: order.items.map((item) => {
      const productId = item.id === ITEM_1 ? DOG_FOOD : SHAMPOO;
      return { ...item, product: productRef(productId) };
    }),
    _count: { items: order.items.length },
  });
  const receiptRecord = (receipt: (typeof receipts)[number]) => ({
    id: receipt.id,
    receivedAt: receipt.receivedAt,
    user: { id: receipt.userId, person: { firstName: 'Elena', lastName: 'Bodega' } },
    items: receipt.items.map((item) => {
      const orderItem = orders[0].items.find(({ id }) => id === item.purchaseOrderItemId)!;
      const productId = orderItem.id === ITEM_1 ? DOG_FOOD : SHAMPOO;
      const batch = batches.find(({ id }) => id === item.batchId)!;
      return {
        id: item.id,
        quantity: item.quantity,
        batch: { id: batch.id, code: batch.code, expirationDate: batch.expirationDate },
        purchaseOrderItem: { id: orderItem.id, product: productRef(productId) },
      };
    }),
  });

  const prisma = {
    purchaseOrder: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const order = orders.find(({ id }) => id === where.id);
        return order ? toOrderRecord(order) : null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { status: Order['status'] } }) => {
        const order = orders.find(({ id }) => id === where.id)!;
        order.status = data.status;
        return { id: order.id };
      }),
    },
    purchaseOrderItem: {
      updateMany: vi.fn(async ({ where, data }: {
        where: { id: string; receivedQuantity: { lte: number } };
        data: { receivedQuantity: { increment: number } };
      }) => {
        const item = orders.flatMap(({ items }) => items).find(({ id }) => id === where.id);
        if (!item || item.receivedQuantity > where.receivedQuantity.lte) return { count: 0 };
        item.receivedQuantity += data.receivedQuantity.increment;
        return { count: 1 };
      }),
      findMany: vi.fn(async ({ where }: { where: { purchaseOrderId: string } }) => {
        const order = orders.find(({ id }) => id === where.purchaseOrderId)!;
        return order.items.map(({ quantity, receivedQuantity }) => ({ quantity, receivedQuantity }));
      }),
    },
    purchaseOrderReceipt: {
      create: vi.fn(async ({ data }: { data: { purchaseOrderId: string; userId: string } }) => {
        const receipt = { id: `receipt-${receipts.length + 1}`, receivedAt: new Date(), userId: data.userId, purchaseOrderId: data.purchaseOrderId, items: [] };
        receipts.push(receipt);
        return { id: receipt.id, receivedAt: receipt.receivedAt };
      }),
      findMany: vi.fn(async ({ where }: { where: { purchaseOrderId: string } }) => {
        return receipts
          .filter(({ purchaseOrderId }) => purchaseOrderId === where.purchaseOrderId)
          .map(receiptRecord);
      }),
    },
    purchaseOrderReceiptItem: {
      create: vi.fn(async ({ data }: { data: { receiptId: string; purchaseOrderItemId: string; batchId: string; quantity: number } }) => {
        const receipt = receipts.find(({ id }) => id === data.receiptId)!;
        const item = { id: `receipt-item-${++sequence}`, ...data };
        receipt.items.push(item);
        return { id: item.id };
      }),
    },
    batch: {
      create: vi.fn(async ({ data }: { data: Omit<(typeof batches)[number], 'id'> }) => {
        const batch = { id: `batch-${batches.length + 1}`, ...data };
        batches.push(batch);
        return { id: batch.id, code: batch.code };
      }),
    },
    product: {
      findMany: vi.fn(async () => products),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { stock: { increment: number } } }) => {
        const product = products.find(({ id }) => id === where.id)!;
        product.stock += data.stock.increment;
        return { id: product.id, stock: product.stock };
      }),
    },
    inventoryMovement: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const movement = { id: `movement-${movements.length + 1}`, ...data };
        movements.push(movement);
        return movement;
      }),
    },
    minimumStockAlert: { findFirst: vi.fn().mockResolvedValue(null) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(async (operation: unknown) => {
      if (typeof operation === 'function') return operation(prisma);
      return Promise.all(operation as Promise<unknown>[]);
    }),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://user:pass@localhost:5432/vet_manage';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'secret-for-testing-only-at-least-32-chars-long';
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, load: [configuration] }), PurchaseOrdersModule],
    })
      .overrideProvider(PrismaService).useValue(prisma)
      .overrideProvider(TokenService).useValue(tokens)
      .overrideProvider(AccessService).useValue(access)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    sequence = 0;
    products = [
      { id: DOG_FOOD, code: 'PR-001', name: 'Alimento para perro', stock: 40, minimumStock: null, isActive: true },
      { id: SHAMPOO, code: 'PR-002', name: 'Shampoo', stock: 5, minimumStock: null, isActive: true },
    ];
    orders = [{
      id: ORDER,
      number: 1,
      orderDate: new Date('2026-11-26T15:00:00.000Z'),
      supplierId: SUPPLIER,
      status: 'PENDING',
      total: new Prisma.Decimal('137.30'),
      items: [
        { id: ITEM_1, quantity: 10, receivedQuantity: 0, unitPrice: new Prisma.Decimal('12.50'), subtotal: new Prisma.Decimal('125.00') },
        { id: ITEM_2, quantity: 3, receivedQuantity: 0, unitPrice: new Prisma.Decimal('4.10'), subtotal: new Prisma.Decimal('12.30') },
      ],
    }];
    batches = [];
    movements = [];
    receipts = [];
    permissions = new Set(['purchase-orders:read', 'purchase-orders:receive']);
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  const receive = (body: unknown) =>
    request(app.getHttpServer())
      .post(`/purchase-orders/${ORDER}/receipts`)
      .set('Authorization', 'Bearer t')
      .send(body as object);
  const get = (path: string) => request(app.getHttpServer()).get(path).set('Authorization', 'Bearer t');
  const line = (purchaseOrderItemId: string, quantity: number, batchCode = 'L-2026-001') => ({
    purchaseOrderItemId, quantity, batchCode, expirationDate: '2027-06-30',
  });
  const stocks = () => products.map(({ stock }) => stock);

  it('escenario 1: recibir una orden completa actualiza existencias, registra entradas y la marca Recibida', async () => {
    const res = await receive({ items: [line(ITEM_1, 10), line(ITEM_2, 3, 'L-2026-002')] }).expect(201);

    expect(res.body.message).toBe('Recepción registrada correctamente');
    expect(res.body.data.status).toBe('RECEIVED');
    expect(res.body.data.items.map(({ receivedQuantity, pendingQuantity }: Item & { pendingQuantity: number }) => [receivedQuantity, pendingQuantity]))
      .toEqual([[10, 0], [3, 0]]);
    expect(stocks()).toEqual([50, 8]);
    expect(batches.map(({ initialQuantity, availableQuantity }) => [initialQuantity, availableQuantity])).toEqual([[10, 10], [3, 3]]);
    expect(movements).toHaveLength(2);
    expect(movements[0]).toMatchObject({ type: 'ENTRADA', quantity: 10, reason: 'Recepción de la orden de compra OC-000001' });
    expect(movements[0].purchaseOrderReceiptItemId).toBeTruthy();
    expect(receipts[0].items).toHaveLength(2);
  });

  it('escenario 2: registrar una recepción parcial actualiza el stock solo con lo recibido y la marca Parcialmente recibida', async () => {
    const res = await receive({ items: [line(ITEM_1, 4), line(ITEM_2, 1, 'L-2026-002')] }).expect(201);

    expect(res.body.data.status).toBe('PARTIALLY_RECEIVED');
    expect(res.body.data.items.map(({ receivedQuantity, pendingQuantity }: Item & { pendingQuantity: number }) => [receivedQuantity, pendingQuantity]))
      .toEqual([[4, 6], [1, 2]]);
    expect(stocks()).toEqual([44, 6]);
    expect(movements.map(({ quantity }) => quantity)).toEqual([4, 1]);
  });

  it('escenario 3: completar una recepción parcial deja la orden Recibida', async () => {
    await receive({ items: [line(ITEM_1, 4), line(ITEM_2, 1, 'L-2026-002')] }).expect(201);
    const res = await receive({ items: [line(ITEM_1, 6), line(ITEM_2, 2, 'L-2026-003')] }).expect(201);

    expect(res.body.data.status).toBe('RECEIVED');
    expect(res.body.data.items.map(({ pendingQuantity }: { pendingQuantity: number }) => pendingQuantity)).toEqual([0, 0]);
    expect(stocks()).toEqual([50, 8]);
    expect(receipts).toHaveLength(2);
  });

  it('escenario 4: rechaza cantidades iguales o menores que cero y superiores a lo pendiente, indicando lo pendiente', async () => {
    for (const quantity of [0, -2]) {
      const res = await receive({ items: [line(ITEM_1, quantity)] }).expect(400);
      expect(res.body.message).toBe('Producto 1: la cantidad recibida debe ser un número entero mayor que cero');
    }

    const res = await receive({ items: [line(ITEM_1, 11)] }).expect(400);
    expect(res.body.message).toBe('Producto 1: la cantidad recibida supera lo pendiente (quedan 10 unidades por recibir)');

    expect(stocks()).toEqual([40, 5]);
    expect(movements).toHaveLength(0);
    expect(receipts).toHaveLength(0);
    expect(orders[0].status).toBe('PENDING');
  });

  it('escenario 5: exige los datos del lote y no confirma la recepción mientras falten', async () => {
    const noBatch = await receive({ items: [line(ITEM_1, 2)] .map(({ batchCode: _batchCode, ...rest }) => rest) }).expect(400);
    expect(noBatch.body.message).toBe('Producto 1: debe ingresar el código del lote');

    const noExpiration = await receive({
      items: [{ purchaseOrderItemId: ITEM_1, quantity: 2, batchCode: 'L-1' }],
    }).expect(400);
    expect(noExpiration.body.message).toBe('Producto 1: debe ingresar la fecha de caducidad');

    const invalidDate = await receive({
      items: [{ purchaseOrderItemId: ITEM_1, quantity: 2, batchCode: 'L-1', expirationDate: '2027-02-30' }],
    }).expect(400);
    expect(invalidDate.body.message).toBe('Producto 1: la fecha de caducidad no es válida');

    expect(stocks()).toEqual([40, 5]);
    expect(movements).toHaveLength(0);
    expect(receipts).toHaveLength(0);
  });

  it('consulta las recepciones registradas y conserva lote, cantidad y usuario', async () => {
    await receive({ items: [line(ITEM_1, 4)] }).expect(201);

    const res = await get(`/purchase-orders/${ORDER}/receipts`).expect(200);

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      user: { id: 'user-1', firstName: 'Elena', lastName: 'Bodega' },
      items: [{
        quantity: 4,
        product: { id: DOG_FOOD, code: 'PR-001', name: 'Alimento para perro' },
        batch: { code: 'L-2026-001', expirationDate: '2027-06-30' },
      }],
    });
  });

  it('requiere sesión (401) y el permiso de recepción (403)', async () => {
    await request(app.getHttpServer()).post(`/purchase-orders/${ORDER}/receipts`).send({ items: [] }).expect(401);

    permissions = new Set(['purchase-orders:read']);
    await receive({ items: [line(ITEM_1, 1)] }).expect(403);
    expect(receipts).toHaveLength(0);
  });
});
