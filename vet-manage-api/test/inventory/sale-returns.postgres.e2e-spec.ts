import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import { ROLES } from '../../src/config/roles.catalog.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/infrastructure/database/prisma/prisma.service.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';
import { SaleReturnsController } from '../../src/modules/sales/sale-returns.controller.js';
import { SaleReturnsService } from '../../src/modules/sales/services/sale-returns.service.js';
import { SalesService } from '../../src/modules/sales/services/sales.service.js';

const url = process.env.INVENTORY_TEST_DATABASE_URL;

describe.skipIf(!url)('HU-18 · HTTP y PostgreSQL', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let productId: string;
  let batchId: string;
  let userId: string;
  let personId: string;
  let brandId: string;
  let createdCategoryId: string | undefined;
  const saleIds: string[] = [];
  const prefix = 'HU18a-' + randomUUID();

  beforeAll(async () => {
    if (!url || !new URL(url).pathname.includes('test')) throw new Error('Se requiere una base de pruebas');
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const existing = await db.category.findUnique({ where: { name: 'Accesorios' } });
    const category = existing ?? await db.category.create({ data: { name: 'Accesorios' } });
    if (!existing) createdCategoryId = category.id;
    brandId = (await db.marca.create({ data: { name: prefix } })).id;
    const product = await db.product.create({ data: {
      code: randomUUID(), name: 'Collar para perro', stock: 20, unitPrice: 10, brandId, categoryId: category.id,
      batches: { create: { code: 'L-001', initialQuantity: 20, availableQuantity: 20, expirationDate: new Date('2030-12-31') } },
    }, include: { batches: true } });
    productId = product.id;
    batchId = product.batches[0].id;
    const person = await db.person.create({ data: {
      identification: randomUUID().slice(0, 10), firstName: 'Bodeguero', lastName: 'Prueba',
      email: prefix + '@test.local', user: { create: {} },
    }, include: { user: true } });
    personId = person.id;
    userId = person.user!.id;

    const module = await Test.createTestingModule({
      controllers: [SaleReturnsController],
      providers: [
        SaleReturnsService, SalesService, { provide: PrismaService, useValue: db },
        { provide: TokenService, useValue: { verify: async (token: string) => token } },
        { provide: AccessService, useValue: {
          findActiveUser: async (role: string) => ({ id: role === 'warehouse_keeper' ? userId : role }),
          getPermissionKeys: async (id: string) => new Set(ROLES.find(r => r.name === (id === userId ? 'warehouse_keeper' : id))?.permissions),
        } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (!db) return;
    if (batchId) {
      await db.productReturn.deleteMany({ where: { batchId } });
      await db.inventoryMovement.deleteMany({ where: { batchId } });
    }
    await db.sale.deleteMany({ where: { id: { in: saleIds } } });
    if (batchId) await db.batch.delete({ where: { id: batchId } });
    if (productId) await db.product.delete({ where: { id: productId } });
    if (brandId) await db.marca.delete({ where: { id: brandId } });
    if (createdCategoryId) await db.category.delete({ where: { id: createdCategoryId } });
    if (userId) await db.user.delete({ where: { id: userId } });
    if (personId) await db.person.delete({ where: { id: personId } });
    await db.$disconnect();
  });

  async function sale(quantity: number, status: 'PAID' | 'PENDING' = 'PAID') {
    const value = await db.sale.create({ data: {
      status, subtotal: quantity * 10, total: quantity * 10,
      details: { create: { productId, batchId, quantity, appliedUnitPrice: 10, subtotal: quantity * 10 } },
    }, include: { details: true } });
    saleIds.push(value.id);
    return { saleId: value.id, saleDetailId: value.details[0].id };
  }

  const draft = { quantity: 2, condition: 'Apto para venta', reason: 'Producto no utilizado' };
  const register = (input: object, role = 'warehouse_keeper') => request(app.getHttpServer())
    .post('/api/v1/inventory/sale-returns').set('Authorization', 'Bearer ' + role).send(input);
  const lines = (id: string, role = 'warehouse_keeper') => request(app.getHttpServer())
    .get('/api/v1/inventory/sales/' + id + '/returnable-items').set('Authorization', 'Bearer ' + role);

  it('E1 · registra una parcial, su motivo y su responsable contra la línea y el lote vendidos', async () => {
    const item = await sale(5);
    const other = await sale(5);
    const response = await register({ ...draft, ...item }).expect(201);
    expect(response.body).toMatchObject({ message: 'Devolución registrada correctamente', data: { remainingQuantity: 3 } });
    expect(await db.productReturn.findUniqueOrThrow({ where: { id: response.body.data.id } })).toMatchObject({
      saleDetailId: item.saleDetailId, batchId, userId, quantity: 2, reason: draft.reason,
      condition: draft.condition, status: 'DEVUELTO', type: 'CLIENTE',
    });
    expect((await lines(item.saleId).expect(200)).body.data.items).toMatchObject([{
      saleDetailId: item.saleDetailId, productId, batchId, batchCode: 'L-001',
      soldQuantity: 5, returnedQuantity: 2, remainingQuantity: 3,
    }]);
    expect((await lines(other.saleId)).body.data.items[0].remainingQuantity).toBe(5);
  });

  it('HU-18b · devuelve a stock solo los accesorios aptos y registra saldos y responsable', async () => {
    const item = await sale(2);
    const before = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    const response = await register({ ...item, ...draft }).expect(201);
    const after = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    const movement = await db.inventoryMovement.findFirstOrThrow({ where: { batchId, type: 'DEVOLUCION_VENTA' }, orderBy: { occurredAt: 'desc' } });
    expect(after.availableQuantity).toBe(before.availableQuantity + 2);
    expect(movement).toMatchObject({ quantity: 2, stockBefore: before.availableQuantity, stockAfter: after.availableQuantity, reason: draft.reason, userId });
    expect(response.body.data.condition).toBe('Apto para venta');
  });

  it('HU-18b · registra un accesorio no apto sin aumentar existencias', async () => {
    const item = await sale(1);
    const before = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    await register({ ...item, ...draft, quantity: 1, condition: 'No apto para venta', reason: 'Producto dañado' }).expect(201);
    const after = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    const movement = await db.inventoryMovement.findFirstOrThrow({ where: { batchId, type: 'DEVOLUCION_VENTA' }, orderBy: { occurredAt: 'desc' } });
    expect(after.availableQuantity).toBe(before.availableQuantity);
    expect(movement).toMatchObject({ quantity: 1, stockBefore: before.availableQuantity, stockAfter: before.availableQuantity, reason: 'Producto dañado', userId });
  });

  it('HU-18b · rechaza otras categorías sin cambiar lote ni registrar devolución o movimiento', async () => {
    const category = await db.category.create({ data: { name: prefix + '-Alimentos' } });
    const product = await db.product.create({ data: {
      code: randomUUID(), name: 'Alimento', stock: 4, unitPrice: 5, brandId, categoryId: category.id,
      batches: { create: { code: 'L-OTRO', initialQuantity: 4, availableQuantity: 4, expirationDate: new Date('2030-12-31') } },
    }, include: { batches: true } });
    const batch = product.batches[0];
    const originalSale = await db.sale.create({ data: {
      status: 'PAID', subtotal: 10, total: 10,
      details: { create: { productId: product.id, batchId: batch.id, quantity: 2, appliedUnitPrice: 5, subtotal: 10 } },
    }, include: { details: true } });
    saleIds.push(originalSale.id);
    const original = { saleId: originalSale.id, saleDetailId: originalSale.details[0].id };
    await register({ ...original, ...draft }).expect(400).then(response => {
      expect(response.body.message).toBe('Solo se permiten devoluciones de productos de la categoría Accesorios');
    });
    expect((await db.batch.findUniqueOrThrow({ where: { id: batch.id } })).availableQuantity).toBe(4);
    expect(await db.productReturn.count({ where: { saleDetailId: original.saleDetailId } })).toBe(0);
    expect(await db.inventoryMovement.count({ where: { batchId: batch.id } })).toBe(0);
    await db.batch.delete({ where: { id: batch.id } });
    await db.product.delete({ where: { id: product.id } });
    await db.category.delete({ where: { id: category.id } });
  });

  it('E2 y E9 · admite el total y rechaza otro registro al agotarse el saldo', async () => {
    const item = await sale(3);
    const response = await register({ ...item, ...draft, quantity: 3, reason: 'Devolución del cliente' }).expect(201);
    expect(response.body.data.remainingQuantity).toBe(0);
    expect((await register({ ...item, ...draft, quantity: 1 }).expect(409)).body.message)
      .toBe('No existen unidades pendientes de devolución');
    expect(await db.productReturn.count({ where: { saleDetailId: item.saleDetailId } })).toBe(1);
  });

  it('E5 · distingue exceso y parciales válidas sucesivas hasta el límite exacto', async () => {
    const item = await sale(5);
    await register({ ...item, ...draft, quantity: 3 }).expect(201);
    expect((await register({ ...item, ...draft, quantity: 3 }).expect(409)).body.message)
      .toBe('La cantidad supera las unidades pendientes de devolución');
    for (const remainingQuantity of [1, 0]) {
      const result = await register({ ...item, ...draft, quantity: 1 }).expect(201);
      expect(result.body.data.remainingQuantity).toBe(remainingQuantity);
    }
  });

  it('cuenta devoluciones de cliente completadas, incluso las anteriores a esta migración', async () => {
    const item = await sale(5);
    const legacy = { saleDetailId: item.saleDetailId, batchId, quantity: 2, reason: 'Anterior' };
    await db.productReturn.createMany({ data: [
      { ...legacy, status: 'DEVUELTO', type: 'CLIENTE' },
      { ...legacy, status: 'RECHAZADO', type: 'CLIENTE' },
      { ...legacy, status: 'EN_PROCESO', type: 'CLIENTE' },
      { ...legacy, status: 'DEVUELTO', type: 'VETERINARIA' },
    ] });
    expect((await lines(item.saleId)).body.data.items[0].remainingQuantity).toBe(3);
    await register({ ...item, ...draft, quantity: 3 }).expect(201);
  });

  it('E6 · una venta pendiente o inexistente impide tanto la consulta como el registro', async () => {
    const item = await sale(5, 'PENDING');
    for (const saleId of [item.saleId, randomUUID()]) {
      expect((await register({ ...item, ...draft, saleId }).expect(400)).body.message).toBe('Debe seleccionar una venta confirmada');
      expect((await lines(saleId).expect(400)).body.message).toBe('Debe seleccionar una venta confirmada');
    }
    expect(await db.productReturn.count({ where: { saleDetailId: item.saleDetailId } })).toBe(0);
  });

  it('E7 y E8 · informa los campos inválidos y conserva las existencias y los registros', async () => {
    const item = await sale(5);
    const stock = (await db.batch.findUniqueOrThrow({ where: { id: batchId } })).availableQuantity;
    const movements = await db.inventoryMovement.count({ where: { batchId } });
    const incomplete = await register({ ...item, quantity: 0, reason: ' ' }).expect(400);
    expect(incomplete.body.errors).toEqual(expect.arrayContaining([
      'La cantidad debe ser un número entero mayor que cero', 'Debe indicar el motivo de la devolución', 'Debe seleccionar el estado del producto',
    ]));
    await register({ ...item, ...draft, quantity: -2 }).expect(400);
    await register({ ...item, ...draft, quantity: 1.5 }).expect(400);
    const { saleDetailId } = await sale(5);
    await register({ ...item, ...draft, saleDetailId }).expect(400);
    await register({ ...item, ...draft, userId: randomUUID() }).expect(400);
    expect(await db.productReturn.count({ where: { saleDetailId: { in: [saleDetailId, item.saleDetailId] } } })).toBe(0);
    expect((await db.batch.findUniqueOrThrow({ where: { id: batchId } })).availableQuantity).toBe(stock);
    expect(await db.inventoryMovement.count({ where: { batchId } })).toBe(movements);
  });

  it('dos confirmaciones simultáneas por la última unidad solo registran una devolución', async () => {
    const item = await sale(1);
    const body = { ...item, ...draft, quantity: 1 };
    const results = await Promise.all([register(body), register(body)]);
    expect(results.map(r => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(results.find(r => r.status === 409)?.body.message).toBe('No existen unidades pendientes de devolución');
    expect(await db.productReturn.count({ where: { saleDetailId: item.saleDetailId } })).toBe(1);
  });

  it('reintentar la misma parcial no consume saldo por segunda vez', async () => {
    const item = await sale(5);
    const key = randomUUID();
    const body = { ...item, ...draft };
    const first = await register(body).set('Idempotency-Key', key).expect(201);
    const retry = await register(body).set('Idempotency-Key', key).expect(201);
    expect(retry.body.data).toEqual(first.body.data);
    await register({ ...body, quantity: 1 }).set('Idempotency-Key', key).expect(409);
    expect((await lines(item.saleId)).body.data.items[0].remainingQuantity).toBe(3);
    const next = await register(body).set('Idempotency-Key', randomUUID()).expect(201);
    expect(next.body.data.remainingQuantity).toBe(1);
  });

  it('protege ambas rutas por sesión y permiso', async () => {
    const item = await sale(3);
    await request(app.getHttpServer()).post('/api/v1/inventory/sale-returns').send({ ...item, ...draft }).expect(401);
    await request(app.getHttpServer()).get('/api/v1/inventory/sales/' + item.saleId + '/returnable-items').expect(401);
    for (const role of ['cashier', 'manager', 'veterinarian']) {
      await register({ ...item, ...draft }, role).expect(403);
      await lines(item.saleId, role).expect(403);
    }
    expect(await db.productReturn.count({ where: { saleDetailId: item.saleDetailId } })).toBe(0);
  });

  it('una venta registrada por HU-08a entrega la línea y lote para registrar su devolución', async () => {
    const original = await app.get(SalesService).create({ items: [{ productId, quantity: 2 }] }, userId);
    saleIds.push(original.id);
    const { items } = (await lines(original.id).expect(200)).body.data;
    expect(items).toMatchObject([{ saleDetailId: original.items[0].id, productId, batchId, remainingQuantity: 2 }]);
    const result = await register({
      ...draft, saleId: original.id, saleDetailId: items[0].saleDetailId,
      condition: 'No apto para venta', reason: 'Producto dañado',
    }).expect(201);
    expect(result.body.data).toMatchObject({ condition: 'No apto para venta', reason: 'Producto dañado', remainingQuantity: 0 });
  });
});
