import { PrismaPg } from '@prisma/adapter-pg';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/infrastructure/database/prisma/prisma.service.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';
import { InventoryController } from '../../src/modules/inventory/inventory.controller.js';
import { InventoryService } from '../../src/modules/inventory/services/inventory.service.js';
import { InventoryMovementsService } from '../../src/modules/inventory/services/inventory-movements.service.js';
import { NotificationsController } from '../../src/modules/notifications/notifications.controller.js';
import { NotificationsService } from '../../src/modules/notifications/services/notifications.service.js';
import { MinimumStockAlertsService } from '../../src/modules/notifications/services/minimum-stock-alerts.service.js';

// Only an explicitly named test database is ever used by this suite.
const connectionString = process.env.INVENTORY_TEST_DATABASE_URL;

describe.skipIf(!connectionString)('HU-31 minimum stock alerts with PostgreSQL', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let categoryId: string;
  let brandId: string;
  let managerUserId: string;
  let warehouseUserId: string;
  const userIds: string[] = [];
  const personIds: string[] = [];
  const createdRolePermissionLinks: Array<{ roleId: string; permissionId: string }> = [];
  const productIds: string[] = [];
  const batchIds: string[] = [];
  const prefix = `HU31-${randomUUID()}`;

  beforeAll(async () => {
    if (!connectionString || !new URL(connectionString).pathname.toLowerCase().includes('test')) {
      throw new Error('INVENTORY_TEST_DATABASE_URL debe apuntar a una base de pruebas');
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
    await db.$connect();

    const currentType = await db.notificationType.findUnique({ where: { code: 'LOW_STOCK' } });
    const type = currentType ?? await db.notificationType.create({
      data: {
        code: 'LOW_STOCK',
        name: 'Stock mínimo',
        description: 'Notificación de prueba para HU-31.',
        rolesDestino: ['manager', 'warehouse_keeper'],
        isActive: true,
      },
    });
    if (!type?.isActive || !['manager', 'warehouse_keeper'].every((role) => type.rolesDestino.includes(role))) {
      throw new Error('La migración HU-31 debe registrar el tipo LOW_STOCK en la base de pruebas');
    }

    const ensureRole = async (name: string, displayName: string) => {
      const existing = await db.role.findUnique({ where: { name } });
      if (existing) {
        if (!existing.isActive) throw new Error(`El rol ${name} debe estar activo en la base de pruebas`);
        return existing;
      }
      return db.role.create({ data: { name, displayName, isSystem: true, category: 'STAFF' } });
    };
    const managerRole = await ensureRole('manager', 'Gerente');
    const warehouseRole = await ensureRole('warehouse_keeper', 'Bodeguero');
    const requiredRolePermissions = [
      { action: 'read', displayName: 'Leer inventario', roles: [managerRole, warehouseRole] },
      { action: 'adjust-stock', displayName: 'Ajustar existencias', roles: [managerRole, warehouseRole] },
      { action: 'manage-products', displayName: 'Gestionar productos', roles: [managerRole, warehouseRole] },
      { action: 'register-entry', displayName: 'Registrar entradas', roles: [warehouseRole] },
    ];
    for (const { action, displayName, roles } of requiredRolePermissions) {
      const existingPermission = await db.permission.findUnique({
        where: { permission_module_action_key: { module: 'inventory', action } },
      });
      const permission = existingPermission ?? await db.permission.create({
        data: { module: 'inventory', action, displayName },
      });
      if (!permission?.isActive) throw new Error(`La base aislada debe tener activo inventory:${action}`);

      for (const role of roles) {
        const existingLink = await db.rolePermission.findUnique({
          where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        });
        if (!existingLink) {
          await db.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
          createdRolePermissionLinks.push({ roleId: role.id, permissionId: permission.id });
        }
      }
    }

    categoryId = (await db.category.create({ data: { name: `${prefix}-category` } })).id;
    brandId = (await db.marca.create({ data: { name: `${prefix}-brand` } })).id;

    const createRecipient = async (roleId: string, firstName: string) => {
      const person = await db.person.create({
        data: {
          identification: randomUUID().replaceAll('-', '').slice(0, 10),
          firstName,
          lastName: 'HU31',
          email: `${prefix}-${firstName}@test.local`,
          user: { create: { userRoles: { create: { roleId } } } },
        },
        include: { user: true },
      });
      if (!person.user) throw new Error(`No se pudo crear el usuario de prueba ${firstName}`);
      personIds.push(person.id);
      userIds.push(person.user.id);
      return person.user.id;
    };

    managerUserId = await createRecipient(managerRole.id, 'Gerente');
    warehouseUserId = await createRecipient(warehouseRole.id, 'Bodeguero');

    const access = new AccessService(db as PrismaService);
    const moduleRef = await Test.createTestingModule({
      controllers: [InventoryController, NotificationsController],
      providers: [
        InventoryService,
        NotificationsService,
        { provide: PrismaService, useValue: db },
        { provide: AccessService, useValue: access },
        {
          provide: TokenService,
          useValue: {
            verify: async (token: string) => token === 'manager'
              ? managerUserId
              : token === 'warehouse' ? warehouseUserId : null,
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  beforeEach(async () => {
    const product = await db.product.create({
      data: {
        code: randomUUID(),
        name: `${prefix}-product-${productIds.length}`,
        unitPrice: '1.00',
        stock: 2,
        minimumStock: 1,
        categoryId,
        brandId,
      },
    });
    productIds.push(product.id);
  });

  afterEach(async () => {
    const ids = productIds.splice(0);
    if (ids.length === 0) return;
    const alerts = await db.minimumStockAlert.findMany({ where: { productId: { in: ids } }, select: { id: true } });
    const alertIds = alerts.map(({ id }) => id);
    await db.notification.deleteMany({ where: { minimumStockAlertId: { in: alertIds } } });
    await db.minimumStockAlert.deleteMany({ where: { productId: { in: ids } } });
    await db.inventoryMovement.deleteMany({ where: { batch: { productId: { in: ids } } } });
    await db.batch.deleteMany({ where: { productId: { in: ids } } });
    await db.product.deleteMany({ where: { id: { in: ids } } });
    batchIds.splice(0);
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await app?.close();
      if (userIds.length > 0) await db.user.deleteMany({ where: { id: { in: userIds } } });
      if (personIds.length > 0) await db.person.deleteMany({ where: { id: { in: personIds } } });
      for (const link of createdRolePermissionLinks) {
        await db.rolePermission.delete({ where: { roleId_permissionId: link } });
      }
      if (categoryId) await db.category.delete({ where: { id: categoryId } });
      if (brandId) await db.marca.delete({ where: { id: brandId } });
    } finally {
      await db.$disconnect();
    }
  });

  it('persists one active alert and preserves a new cycle after resolution', async () => {
    const productId = productIds[0];
    await db.product.update({ where: { id: productId }, data: { stock: 1 } });
    await db.$transaction((tx) => MinimumStockAlertsService.evaluate(tx, [productId]));
    await db.$transaction((tx) => MinimumStockAlertsService.evaluate(tx, [productId]));

    let alerts = await db.minimumStockAlert.findMany({ where: { productId }, orderBy: { generatedAt: 'asc' } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      productCode: expect.any(String),
      productName: expect.any(String),
      stockAtGeneration: 1,
      minimumStockAtGeneration: 1,
      recipientCount: 2,
      resolvedAt: null,
    });
    let notifications = await db.notification.findMany({
      where: { minimumStockAlertId: alerts[0].id },
      select: { id: true, userId: true, leida: true, fechaLectura: true },
    });
    expect(notifications.map(({ userId }) => userId).sort()).toEqual([managerUserId, warehouseUserId].sort());
    expect(notifications.every(({ leida, fechaLectura }) => !leida && fechaLectura === null)).toBe(true);

    const managerNotification = notifications.find(({ userId }) => userId === managerUserId)!;
    await db.notification.update({
      where: { id: managerNotification.id },
      data: { leida: true, fechaLectura: new Date() },
    });

    await db.product.update({ where: { id: productId }, data: { stock: 2 } });
    await db.$transaction((tx) => MinimumStockAlertsService.evaluate(tx, [productId]));
    await db.product.update({ where: { id: productId }, data: { stock: 1 } });
    await db.$transaction((tx) => MinimumStockAlertsService.evaluate(tx, [productId]));

    alerts = await db.minimumStockAlert.findMany({ where: { productId }, orderBy: { generatedAt: 'asc' } });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].resolvedAt).toEqual(expect.any(Date));
    expect(alerts[1].resolvedAt).toBeNull();
    expect(alerts[1].stockAtGeneration).toBe(1);
    notifications = await db.notification.findMany({
      where: { minimumStockAlertId: alerts[0].id },
      select: { userId: true, leida: true, fechaLectura: true },
    });
    expect(notifications.find(({ userId }) => userId === managerUserId)).toMatchObject({ leida: true, fechaLectura: expect.any(Date) });
    expect(notifications.find(({ userId }) => userId === warehouseUserId)).toMatchObject({ leida: false, fechaLectura: null });
    const newCycleNotifications = await db.notification.findMany({
      where: { minimumStockAlertId: alerts[1].id },
      select: { userId: true, leida: true, fechaLectura: true },
    });
    expect(newCycleNotifications).toHaveLength(2);
    expect(newCycleNotifications.every(({ leida, fechaLectura }) => !leida && fechaLectura === null)).toBe(true);
  });

  it('reconciles legacy low-stock products through the authorized HTTP API exactly once', async () => {
    const productId = productIds[0];
    await db.product.update({ where: { id: productId }, data: { stock: 1 } });

    const reconcile = () => request(app.getHttpServer())
      .post('/inventory/minimum-stock-alerts/reconcile')
      .set('Authorization', 'Bearer manager');
    const first = await reconcile().expect(200);
    expect(first.body.data).toEqual({ evaluatedProducts: 1, createdAlerts: 1 });
    await expect(reconcile().then(({ body }) => body.data)).resolves.toEqual({ evaluatedProducts: 1, createdAlerts: 0 });

    const [alerts, notifications] = await Promise.all([
      db.minimumStockAlert.findMany({ where: { productId }, orderBy: { generatedAt: 'asc' } }),
      db.notification.findMany({ where: { tipoEntidad: 'PRODUCT', entidadId: productId } }),
    ]);
    expect(alerts).toHaveLength(1);
    expect(Date.now() - alerts[0].generatedAt.getTime()).toBeLessThan(10_000);
    expect(notifications.map(({ userId }) => userId).sort()).toEqual([managerUserId, warehouseUserId].sort());

    const hu04 = await request(app.getHttpServer())
      .get('/inventory/low-stock-alerts')
      .set('Authorization', 'Bearer manager')
      .expect(200);
    expect(hu04.body.data).toContainEqual(expect.objectContaining({ id: productId, availableStock: 1, minimumStock: 1 }));

    const managerList = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', 'Bearer manager')
      .expect(200);
    expect(managerList.body.data).toContainEqual(expect.objectContaining({
      leida: false,
      minimumStockAlert: expect.objectContaining({
        status: 'ACTIVE',
        stockAtGeneration: 1,
        minimumStockAtGeneration: 1,
      }),
    }));
  });

  it('runs a full HTTP stock cycle: notification, read, no duplicate, resolve, and a new cycle', async () => {
    const productId = productIds[0];
    await request(app.getHttpServer()).get('/notifications').set('Authorization', 'Bearer expired').expect(401);
    const batch = await db.batch.create({
      data: {
        productId,
        code: `${prefix}-cycle`,
        expirationDate: new Date('2099-12-31'),
        initialQuantity: 2,
        availableQuantity: 2,
      },
    });

    const adjust = (batchId: string, newQuantity: number) => request(app.getHttpServer())
      .post(`/inventory/batches/${batchId}/adjustments`)
      .set('Authorization', 'Bearer manager')
      .send({ newQuantity, reason: 'Conteo físico' });
    const listFor = (token: 'manager' | 'warehouse') => request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`);

    await adjust(batch.id, 1).expect(201);
    const hu04 = await request(app.getHttpServer())
      .get('/inventory/low-stock-alerts')
      .set('Authorization', 'Bearer manager')
      .expect(200);
    expect(hu04.body.data).toContainEqual(expect.objectContaining({ id: productId, availableStock: 1, minimumStock: 1 }));

    const managerFirst = await listFor('manager').expect(200);
    const warehouseFirst = await listFor('warehouse').expect(200);
    expect(managerFirst.body.data).toHaveLength(1);
    expect(warehouseFirst.body.data).toHaveLength(1);
    const firstNotificationId = managerFirst.body.data[0].id as string;
    expect(managerFirst.body.data[0].minimumStockAlert.status).toBe('ACTIVE');

    await request(app.getHttpServer())
      .patch(`/notifications/${firstNotificationId}/read`)
      .set('Authorization', 'Bearer manager')
      .expect(200);
    expect(await db.minimumStockAlert.count({ where: { productId, resolvedAt: null } })).toBe(1);

    await adjust(batch.id, 0).expect(201);
    expect(await db.minimumStockAlert.count({ where: { productId } })).toBe(1);
    expect((await listFor('manager').expect(200)).body.data).toHaveLength(1);

    const replenish = await request(app.getHttpServer())
      .post('/inventory/batches')
      .set('Authorization', 'Bearer warehouse')
      .send({ productId, code: `${prefix}-R`, expirationDate: '2099-12-31', initialQuantity: 2 })
      .expect(201);
    const replenishedBatchId = replenish.body.data.batch.id as string;
    expect((await listFor('manager').expect(200)).body.data[0].minimumStockAlert.status).toBe('RESOLVED');

    await adjust(replenishedBatchId, 1).expect(201);
    const managerNewCycle = await listFor('manager').expect(200);
    const warehouseNewCycle = await listFor('warehouse').expect(200);
    expect(managerNewCycle.body.data).toHaveLength(2);
    expect(warehouseNewCycle.body.data).toHaveLength(2);
    expect(managerNewCycle.body.data[0]).toMatchObject({
      leida: false,
      minimumStockAlert: { status: 'ACTIVE', stockAtGeneration: 1 },
    });
    expect(managerNewCycle.body.data[1]).toMatchObject({
      leida: true,
      minimumStockAlert: { status: 'RESOLVED', stockAtGeneration: 1 },
    });
    const relatedRecord = await request(app.getHttpServer())
      .get(`/notifications/${managerNewCycle.body.data[0].id}/related-record`)
      .set('Authorization', 'Bearer manager')
      .expect(200);
    expect(relatedRecord.body.data).toMatchObject({ tipoEntidad: 'PRODUCT', entidadId: productId });
    expect(relatedRecord.body.data.route).toBe(`/inventory/products/${productId}`);

    await adjust(replenishedBatchId, 0).expect(201);
    expect(await db.minimumStockAlert.count({ where: { productId } })).toBe(2);
    expect((await listFor('manager').expect(200)).body.data).toHaveLength(2);
    const [managerUnread, warehouseUnread] = await Promise.all([
      request(app.getHttpServer()).get('/notifications/unread-count').set('Authorization', 'Bearer manager').expect(200),
      request(app.getHttpServer()).get('/notifications/unread-count').set('Authorization', 'Bearer warehouse').expect(200),
    ]);
    expect(managerUnread.body.data).toEqual({ unreadCount: 1 });
    expect(warehouseUnread.body.data).toEqual({ unreadCount: 2 });
  });

  it('serializes simultaneous stock exits so PostgreSQL retains exactly one active alert', async () => {
    const productId = productIds[0];
    await db.product.update({ where: { id: productId }, data: { stock: 2 } });
    const first = await db.batch.create({
      data: { productId, code: `${prefix}-A`, expirationDate: new Date('2099-12-31'), initialQuantity: 1, availableQuantity: 1 },
    });
    const second = await db.batch.create({
      data: { productId, code: `${prefix}-B`, expirationDate: new Date('2099-12-31'), initialQuantity: 1, availableQuantity: 1 },
    });
    batchIds.push(first.id, second.id);

    const movements = new InventoryMovementsService(db as PrismaService);
    await Promise.all([
      movements.registerWriteOff({ batchId: first.id, quantity: 1, reason: 'Daño' }, warehouseUserId),
      movements.registerWriteOff({ batchId: second.id, quantity: 1, reason: 'Daño' }, warehouseUserId),
    ]);

    const [product, activeCount, alertCount, movementCount] = await Promise.all([
      db.product.findUniqueOrThrow({ where: { id: productId }, select: { stock: true } }),
      db.minimumStockAlert.count({ where: { productId, resolvedAt: null } }),
      db.minimumStockAlert.count({ where: { productId } }),
      db.inventoryMovement.count({ where: { batch: { productId } } }),
    ]);
    expect(product.stock).toBe(0);
    expect(activeCount).toBe(1);
    expect(alertCount).toBe(1);
    expect(movementCount).toBe(2);
    const alert = await db.minimumStockAlert.findFirstOrThrow({ where: { productId } });
    const notifications = await db.notification.findMany({
      where: { minimumStockAlertId: alert.id },
      select: { userId: true },
    });
    expect(notifications.map(({ userId }) => userId).sort()).toEqual([managerUserId, warehouseUserId].sort());
  });

  it('rolls back the stock movement if alert configuration is invalid', async () => {
    const productId = productIds[0];
    const batch = await db.batch.create({
      data: { productId, code: `${prefix}-failure`, expirationDate: new Date('2099-12-31'), initialQuantity: 2, availableQuantity: 2 },
    });
    batchIds.push(batch.id);
    await db.product.update({ where: { id: productId }, data: { stock: 1 } });
    const type = await db.notificationType.findUniqueOrThrow({ where: { code: 'LOW_STOCK' } });

    try {
      await db.notificationType.update({ where: { id: type.id }, data: { isActive: false } });
      const movements = new InventoryMovementsService(db as PrismaService);
      await expect(movements.registerWriteOff({ batchId: batch.id, quantity: 1, reason: 'Daño' }, warehouseUserId))
        .rejects.toMatchObject({ statusCode: 500, code: 'MINIMUM_STOCK_ALERT_CONFIGURATION_ERROR' });
      await expect(db.product.findUniqueOrThrow({ where: { id: productId }, select: { stock: true } }))
        .resolves.toMatchObject({ stock: 1 });
      await expect(db.inventoryMovement.count({ where: { batchId: batch.id } })).resolves.toBe(0);
      await expect(db.batch.findUniqueOrThrow({ where: { id: batch.id }, select: { availableQuantity: true } }))
        .resolves.toMatchObject({ availableQuantity: 2 });
    } finally {
      await db.notificationType.update({ where: { id: type.id }, data: { isActive: true } });
    }
  });
});
