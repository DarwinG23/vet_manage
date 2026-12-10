import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';
import { InventoryController } from '../../src/modules/inventory/inventory.controller.js';
import { JwtAuthGuard } from '../../src/modules/identity/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../src/modules/identity/guards/permissions.guard.js';
import { InventoryService } from '../../src/modules/inventory/services/inventory.service.js';

const PRODUCT_ID = '123e4567-e89b-42d3-a456-426614174000';
const CATEGORY_ID = '123e4567-e89b-42d3-a456-426614174001';
const BRAND_ID = '123e4567-e89b-42d3-a456-426614174002';
const EXPECTED_UPDATED_AT = '2026-11-19T00:00:00.000Z';

describe('product code HTTP contract (e2e, mocked service)', () => {
  let app: INestApplication;
  let permissions = new Set(['inventory:manage-products']);
  const createProduct = vi.fn();
  const updateProduct = vi.fn();
  const tokens = { verify: vi.fn(async () => 'user-1') };
  const access = {
    findActiveUser: vi.fn(async () => ({ id: 'user-1' })),
    getPermissionKeys: vi.fn(async () => permissions),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InventoryController],
      providers: [
        { provide: InventoryService, useValue: { createProduct, updateProduct } },
        JwtAuthGuard,
        PermissionsGuard,
        { provide: TokenService, useValue: tokens },
        { provide: AccessService, useValue: access },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    permissions = new Set(['inventory:manage-products']);
    createProduct.mockResolvedValue({ id: PRODUCT_ID, code: 'PR-042', name: 'Producto', unitPrice: '10' });
    updateProduct.mockResolvedValue({ id: PRODUCT_ID, code: 'PR-001', name: 'Producto actualizado', unitPrice: '12' });
  });

  afterAll(async () => {
    await app?.close();
  });

  const productFields = {
    name: 'Producto',
    unitPrice: 10,
    category: { id: CATEGORY_ID },
    brand: { id: BRAND_ID },
  };

  it('rejects a direct PATCH that attempts to change the product code', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/inventory/products/${PRODUCT_ID}`)
      .set('Authorization', 'Bearer t')
      .send({ ...productFields, expectedUpdatedAt: EXPECTED_UPDATED_AT, code: 'PR-999' })
      .expect(400);

    expect(JSON.stringify(response.body)).toContain('code');
    expect(updateProduct).not.toHaveBeenCalled();
  });

  it('updates valid fields without code and returns the original server-owned code', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/inventory/products/${PRODUCT_ID}`)
      .set('Authorization', 'Bearer t')
      .send({ ...productFields, expectedUpdatedAt: EXPECTED_UPDATED_AT, name: 'Producto actualizado' })
      .expect(200);

    expect(updateProduct).toHaveBeenCalledWith(PRODUCT_ID, expect.objectContaining({
      name: 'Producto actualizado', expectedUpdatedAt: EXPECTED_UPDATED_AT,
    }));
    expect(updateProduct.mock.calls[0][1]).not.toHaveProperty('code');
    expect(response.body.data.code).toBe('PR-001');
  });

  it('rejects the combined product and minimum-stock PATCH without inventory:manage-products', async () => {
    permissions = new Set(['inventory:read']);

    await request(app.getHttpServer())
      .patch(`/inventory/products/${PRODUCT_ID}`)
      .set('Authorization', 'Bearer t')
      .send({ ...productFields, expectedUpdatedAt: EXPECTED_UPDATED_AT, minimumStock: 0 })
      .expect(403);

    expect(updateProduct).not.toHaveBeenCalled();
  });

  it('generates and returns the code on product creation without accepting a manual code', async () => {
    const response = await request(app.getHttpServer())
      .post('/inventory/products')
      .set('Authorization', 'Bearer t')
      .send(productFields)
      .expect(201);

    expect(createProduct).toHaveBeenCalledWith(expect.objectContaining({ name: 'Producto' }));
    expect(createProduct.mock.calls[0][0]).not.toHaveProperty('code');
    expect(response.body.data.code).toBe('PR-042');
  });
});
