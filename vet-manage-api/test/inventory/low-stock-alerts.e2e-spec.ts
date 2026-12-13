import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import configuration from '../../src/config/configuration.js';
import { InventoryModule } from '../../src/modules/inventory/inventory.module.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma/prisma.service.js';

type ProductFixture = {
  id: string;
  code: string;
  name: string;
  stock: number;
  minimumStock: number | null;
  isActive: boolean;
};

describe('GET /inventory/low-stock-alerts (HU-04, HTTP integration with mocked Prisma)', () => {
  let app: INestApplication;
  let permissions: Set<string>;
  let products: ProductFixture[];

  const tokens = { verify: vi.fn(async () => 'user-1') };
  const access = {
    findActiveUser: vi.fn(async () => ({ id: 'user-1' })),
    getPermissionKeys: vi.fn(async () => permissions),
  };
  const productFindMany = vi.fn(async ({ where }: {
    where: { isActive: boolean; minimumStock: { not: null } };
  }) => products.filter((item) => item.isActive && item.minimumStock !== where.minimumStock.not));
  const transactionProduct = {
    findFirst: vi.fn(async ({ where }: { where: { id: string; isActive: boolean } }) => {
      const item = products.find((product) => product.id === where.id && product.isActive === where.isActive);
      return item ? { id: item.id, minimumStock: item.minimumStock } : null;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { minimumStock: number } }) => {
      const item = products.find((product) => product.id === where.id && product.isActive);
      if (!item) throw { code: 'P2025' };
      item.minimumStock = data.minimumStock;
      return { id: item.id, minimumStock: item.minimumStock };
    }),
  };
  const prisma = {
    product: {
      findMany: productFindMany,
      findFirst: transactionProduct.findFirst,
      update: transactionProduct.update,
    },
    $transaction: vi.fn(async (callback: (tx: { product: typeof transactionProduct }) => Promise<unknown>) =>
      callback({ product: transactionProduct })),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://user:pass@localhost:5432/vet_manage';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'secret-for-testing-only-at-least-32-chars-long';
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, load: [configuration] }), InventoryModule],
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
    vi.clearAllMocks();
    permissions = new Set(['inventory:read', 'inventory:manage-products']);
    products = [
      { id: 'product-1', code: 'PR-001', name: 'Alimento para perro', stock: 8, minimumStock: 10, isActive: true },
      { id: 'product-2', code: 'PR-002', name: 'Arena para gato', stock: 15, minimumStock: 10, isActive: true },
    ];
  });

  afterAll(async () => {
    await app?.close();
  });

  function getAlerts() {
    return request(app.getHttpServer()).get('/inventory/low-stock-alerts').set('Authorization', 'Bearer t');
  }

  it('devuelve las alertas actuales en el contrato estándar y excluye stock superior', async () => {
    const response = await getAlerts().expect(200);

    expect(response.body).toMatchObject({
      success: true,
      data: [{ id: 'product-1', code: 'PR-001', name: 'Alimento para perro', availableStock: 8, minimumStock: 10 }],
    });
    expect(productFindMany).toHaveBeenCalledOnce();
    expect(transactionProduct.update).not.toHaveBeenCalled();
  });

  it('permite al usuario con inventory:read, permiso ya asignado a Gerente y Bodeguero', async () => {
    permissions = new Set(['inventory:read']);
    await getAlerts().expect(200);
  });

  it('devuelve 401 sin sesión y 403 sin inventory:read', async () => {
    await request(app.getHttpServer()).get('/inventory/low-stock-alerts').expect(401);

    permissions = new Set(['inventory:register-entry']);
    await getAlerts().expect(403);
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it('devuelve 200 con lista vacía cuando no hay alertas', async () => {
    products = products.map((item) => ({ ...item, stock: 15 }));

    const response = await getAlerts().expect(200);

    expect(response.body.success).toBe(true);
    expect(response.body.message).toBe('No hay productos con alertas de stock bajo');
    expect(response.body.data).toEqual([]);
  });

  it('refleja el cambio de stock mínimo de HU-03 en la consulta siguiente', async () => {
    products[0].minimumStock = null;
    expect((await getAlerts().expect(200)).body.data).toEqual([]);

    await request(app.getHttpServer())
      .patch('/inventory/products/product-1/minimum-stock')
      .set('Authorization', 'Bearer t')
      .send({ minimumStock: 8 })
      .expect(200);

    expect((await getAlerts().expect(200)).body.data).toMatchObject([
      { id: 'product-1', availableStock: 8, minimumStock: 8 },
    ]);
  });

  it('relee existencias vigentes en cada consulta sin registrar movimientos', async () => {
    expect((await getAlerts().expect(200)).body.data[0].availableStock).toBe(8);
    products[0].stock = 10;
    expect((await getAlerts().expect(200)).body.data[0].availableStock).toBe(10);
    expect(transactionProduct.update).not.toHaveBeenCalled();
  });

  it('oculta detalles internos si falla la consulta de base de datos', async () => {
    productFindMany.mockRejectedValueOnce(new Error('sensitive SQL connection details'));

    const response = await getAlerts().expect(500);

    expect(response.body.message).toBe('Error interno del servidor');
    expect(JSON.stringify(response.body)).not.toContain('sensitive SQL');
  });
});
