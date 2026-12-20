import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getBlobWithHeaders, getJson, patchJson, postJson } from '../../../infrastructure/api/http-client';
import type { InventoryCategory, ProductCreateDraft, ProductDetail, ProductDraft } from '../types';
import { inventoryApi } from './inventory-api';

vi.mock('../../../infrastructure/api/http-client', () => ({
  getBlobWithHeaders: vi.fn(),
  getJson: vi.fn(),
  patchJson: vi.fn(),
  postJson: vi.fn(),
}));

const categories: InventoryCategory[] = [
  { id: 'category-1', name: 'Accesorios', vatRate: '12.5' },
  { id: 'category-2', name: 'Alimentos', vatRate: null },
];

describe('inventoryApi.downloadExpiredBatchesReport (HU-14)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('descarga el PDF del endpoint de reportes de inventario', async () => {
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const confirmationId = '9e58ac27-bd74-48ec-8bec-92d72f9a48e2';
    vi.mocked(getBlobWithHeaders).mockResolvedValue({
      blob,
      headers: new Headers({ 'X-Expired-Batches-Confirmation-Id': confirmationId }),
    });

    await expect(inventoryApi.downloadExpiredBatchesReport()).resolves.toEqual({ kind: 'pdf', blob, confirmationId });
    expect(getBlobWithHeaders).toHaveBeenCalledWith('/inventory/reports/expired-batches');
  });

  it('interpreta el mensaje de respuesta cuando no hay lotes elegibles', async () => {
    vi.mocked(getBlobWithHeaders).mockResolvedValue({
      blob: new Blob([JSON.stringify({
        statusCode: 200,
        success: true,
        message: 'No hay lotes caducados con unidades disponibles',
        data: null,
      })], { type: 'application/json' }),
      headers: new Headers(),
    });

    await expect(inventoryApi.downloadExpiredBatchesReport()).resolves.toEqual({
      kind: 'empty', message: 'No hay lotes caducados con unidades disponibles',
    });
  });

  it('consulta el historial persistido de generaciones de reportes HU-14', async () => {
    const history = [{
      id: 'run-1', generatedAt: '2026-12-20T18:00:00.000Z', managerName: 'María Pérez', lotCount: 2, totalUnits: 12,
    }];
    vi.mocked(getJson).mockResolvedValue(history as never);

    await expect(inventoryApi.listExpiredBatchesReportHistory()).resolves.toEqual(history);
    expect(getJson).toHaveBeenCalledWith('/inventory/reports/expired-batches/history');
  });

  it('confirma el guardado y cancela una preparación sin registrarla', async () => {
    const confirmationId = '9e58ac27-bd74-48ec-8bec-92d72f9a48e2';
    vi.mocked(postJson).mockResolvedValue({ id: confirmationId } as never);

    await inventoryApi.confirmSavedExpiredBatchesReport(confirmationId);
    await inventoryApi.cancelPreparedExpiredBatchesReport(confirmationId);

    expect(postJson).toHaveBeenNthCalledWith(1, '/inventory/reports/expired-batches/history/confirm', { confirmationId });
    expect(postJson).toHaveBeenNthCalledWith(2, '/inventory/reports/expired-batches/history/cancel', { confirmationId });
  });
});

describe('inventoryApi HU-18a', () => {
  it('consulta las líneas de la venta y envía la clave de confirmación al registrar', () => {
    inventoryApi.getReturnableItems('venta/1');
    expect(getJson).toHaveBeenCalledWith('/inventory/sales/venta%2F1/returnable-items');
    const draft = { saleId: 'venta-1', saleDetailId: 'linea-1', quantity: 2, reason: 'Sin usar', condition: 'Apto para venta' as const };
    inventoryApi.registerSaleReturn(draft, 'clave-1');
    expect(postJson).toHaveBeenCalledWith('/inventory/sale-returns', draft, { 'Idempotency-Key': 'clave-1' });
  });
});

describe('inventoryApi HU-19a', () => {
  beforeEach(() => vi.clearAllMocks());

  it('envía el contrato de baja al endpoint existente sin elegir el usuario', () => {
    const draft = { batchId: 'batch-1', quantity: 3, reason: 'Daño' as const, observation: 'Envase roto' };
    inventoryApi.registerBatchWriteOff(draft);
    expect(postJson).toHaveBeenCalledWith('/inventory/write-offs', draft);
  });

  it('consulta la página y el lote del historial con parámetros codificados', () => {
    inventoryApi.listMovements(2, 'batch-1');
    expect(getJson).toHaveBeenCalledWith('/inventory/movements?page=2&pageSize=20&batchId=batch-1');
  });
});

describe('inventoryApi.getProduct (HU-20)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requests the existing detail endpoint and returns the unwrapped product inventory contract', async () => {
    const detail: ProductDetail = {
      updatedAt: '2026-11-19T00:00:00.000Z',
      id: 'product-1',
      code: 'PR-001',
      name: 'Alimento para perro',
      description: null,
      unitPrice: '25.50',
      stock: 15,
      minimumStock: 10,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' },
      createdAt: '2026-11-19T00:00:00.000Z',
      batches: [
        {
          id: 'batch-1', code: 'L-001', expirationDate: '2027-01-01',
          availableQuantity: 10, expirationStatus: 'NOT_EXPIRED',
        },
        {
          id: 'batch-2', code: 'L-002', expirationDate: '2026-11-18',
          availableQuantity: 5, expirationStatus: 'EXPIRED',
        },
      ],
    };
    vi.mocked(getJson).mockResolvedValue(detail as never);

    await expect(inventoryApi.getProduct('product-1')).resolves.toEqual(detail);
    expect(getJson).toHaveBeenCalledWith('/inventory/products/product-1');
  });
});

describe('inventoryApi batch stock adjustment (HU-11)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads movement history for the selected lot', async () => {
    const movements = [{
      id: 'movement-1', batchId: 'batch-1', type: 'AJUSTE' as const, quantity: -2,
      stockBefore: 20, stockAfter: 18, reason: 'Conteo físico', occurredAt: '2026-11-26T12:00:00.000Z',
      userId: 'user-1', userName: 'Ana Pérez',
    }];
    vi.mocked(getJson).mockResolvedValue(movements as never);

    await expect(inventoryApi.listBatchMovements('batch-1')).resolves.toEqual(movements);
    expect(getJson).toHaveBeenCalledWith('/inventory/batches/batch-1/movements');
  });

  it('posts the new lot balance and required reason to the adjustment endpoint', async () => {
    const result = {
      id: 'movement-1', batchId: 'batch-1', type: 'AJUSTE' as const, quantity: -2,
      stockBefore: 20, stockAfter: 18, reason: 'Conteo físico', occurredAt: '2026-11-26T12:00:00.000Z',
      userId: 'user-1', productStock: 28,
    };
    vi.mocked(postJson).mockResolvedValue(result as never);
    const draft = { newQuantity: 18, reason: 'Conteo físico' };

    await expect(inventoryApi.adjustBatchStock('batch-1', draft)).resolves.toEqual(result);
    expect(postJson).toHaveBeenCalledWith('/inventory/batches/batch-1/adjustments', draft);
  });
});

describe('inventoryApi VAT contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads category VAT values, including an unconfigured null', async () => {
    vi.mocked(getJson).mockResolvedValue(categories as never);

    await expect(inventoryApi.listCategories()).resolves.toEqual(categories);
    expect(getJson).toHaveBeenCalledWith('/inventory/categories');
  });

  it('patches the category VAT with its UUID and a decimal string', async () => {
    vi.mocked(patchJson).mockResolvedValue(categories[0] as never);

    await inventoryApi.updateCategoryVat('category-1', '12.50');

    expect(patchJson).toHaveBeenCalledWith('/inventory/categories/category-1/vat', { vatRate: '12.50' });
  });
});

describe('inventoryApi product contracts (HU-01, HU-09, DEF-009, DEF-010)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a product without sending a code and returns the server-generated code', async () => {
    const draft: ProductCreateDraft = {
      name: 'Alimento para perro',
      description: 'Saco de 15 kg',
      unitPrice: '25.50',
      category: { id: 'category-1' },
      brand: { id: 'brand-1' },
      minimumStock: 0,
    };
    const created = {
      id: 'product-1', code: 'PR-042', name: draft.name, description: draft.description,
      unitPrice: draft.unitPrice, stock: 0, minimumStock: 0,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: '2026-12-09T00:00:00.000Z',
    };
    vi.mocked(postJson).mockResolvedValue(created as never);

    await expect(inventoryApi.createProduct(draft)).resolves.toMatchObject({ code: 'PR-042', minimumStock: 0 });
    expect(postJson).toHaveBeenCalledWith('/inventory/products', draft);
    expect(draft).not.toHaveProperty('code');
  });

  it('does not send an editable code in the existing product update request (HU-09)', () => {
    const draft: ProductDraft = {
      name: 'Alimento actualizado', description: 'Saco de 15 kg', unitPrice: '30.00',
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
      minimumStock: 15,
    };

    const expectedUpdatedAt = '2026-11-19T00:00:00.000Z';
    inventoryApi.updateProduct('product-1', draft, expectedUpdatedAt);

    expect(patchJson).toHaveBeenCalledWith('/inventory/products/product-1', { ...draft, expectedUpdatedAt });
    expect(draft).not.toHaveProperty('code');
  });
});

describe('inventoryApi.updateProductMinimumStock (HU-03)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('envía el nuevo stock mínimo al endpoint dedicado del producto', async () => {
    vi.mocked(patchJson).mockResolvedValue({ id: 'product-1', minimumStock: 10 } as never);

    await expect(inventoryApi.updateProductMinimumStock('product-1', 10)).resolves.toEqual({
      id: 'product-1',
      minimumStock: 10,
    });
    expect(patchJson).toHaveBeenCalledWith('/inventory/products/product-1/minimum-stock', { minimumStock: 10 });
  });

  it('permite guardar 0 como umbral configurado', async () => {
    vi.mocked(patchJson).mockResolvedValue({ id: 'product-1', minimumStock: 0 } as never);

    await inventoryApi.updateProductMinimumStock('product-1', 0);

    expect(patchJson).toHaveBeenCalledWith('/inventory/products/product-1/minimum-stock', { minimumStock: 0 });
  });
});

describe('inventoryApi.listProducts', () => {
  beforeEach(() => vi.clearAllMocks());

  it('construye una consulta con texto, categoría y marca sin perder caracteres', () => {
    inventoryApi.listProducts(' Dog & Chow ', {
      categoryId: 'category-1', brandId: 'brand-1', batchCode: ' L-2026-001 ',
    });

    expect(getJson).toHaveBeenCalledWith(
      '/inventory/products?search=Dog+%26+Chow&categoryId=category-1&brandId=brand-1&batchCode=L-2026-001',
    );
  });

  it('consulta el catálogo completo cuando se limpian los filtros', () => {
    inventoryApi.listProducts(' ', { categoryId: '', brandId: '' });

    expect(getJson).toHaveBeenCalledWith('/inventory/products');
  });
});

describe('inventoryApi.listLowStockAlerts (HU-04)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('consulta el endpoint de alertas y conserva el contrato de existencias', async () => {
    const alerts = [{
      id: 'product-1', code: 'PR-001', name: 'Alimento para perro', availableStock: 8, minimumStock: 10,
    }];
    vi.mocked(getJson).mockResolvedValue(alerts as never);

    await expect(inventoryApi.listLowStockAlerts()).resolves.toEqual(alerts);
    expect(getJson).toHaveBeenCalledWith('/inventory/low-stock-alerts');
  });

  it('elimina entradas repetidas y no presenta productos por encima del mínimo', async () => {
    const alert = { id: 'product-1', code: 'PR-001', name: 'Alimento', availableStock: 10, minimumStock: 10 };
    vi.mocked(getJson).mockResolvedValue([
      alert,
      { ...alert },
      { id: 'product-2', code: 'PR-002', name: 'Arena', availableStock: 15, minimumStock: 10 },
    ] as never);

    await expect(inventoryApi.listLowStockAlerts()).resolves.toEqual([alert]);
  });

  it.each([
    ['una respuesta que no es una lista', null],
    ['un producto sin identificador', [{ code: 'PR-001', name: 'Alimento', availableStock: 8, minimumStock: 10 }]],
    ['stock mínimo no configurado', [{ id: 'product-1', code: 'PR-001', name: 'Alimento', availableStock: 0, minimumStock: null }]],
    ['una cantidad negativa', [{ id: 'product-1', code: 'PR-001', name: 'Alimento', availableStock: -1, minimumStock: 10 }]],
  ])('rechaza de forma segura %s', async (_description, response) => {
    vi.mocked(getJson).mockResolvedValue(response as never);

    await expect(inventoryApi.listLowStockAlerts()).rejects.toThrow('La respuesta de alertas de stock no es válida');
  });
});

describe('inventoryApi promotions (HU-13)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('envía únicamente los campos permitidos por CreatePromotionDto', async () => {
    const promotion = {
      id: 'promotion-1', batchId: 'batch-1', percentage: '10', startDate: '2026-11-01',
      endDate: '2026-11-20', promotionalPrice: '18.00',
    };
    vi.mocked(postJson).mockResolvedValue(promotion as never);
    const draft = { batchId: 'batch-1', percentage: '10', startDate: '2026-11-01', endDate: '2026-11-20' };

    await expect(inventoryApi.createPromotion(draft)).resolves.toEqual(promotion);
    expect(postJson).toHaveBeenCalledWith('/inventory/promotions', draft);
    expect(draft).not.toHaveProperty('promotionalPrice');
  });

  it('consulta promociones por lote en la ruta autenticada existente', async () => {
    const promotions = [{
      id: 'promotion-1', batchId: 'batch-1', percentage: '10', startDate: '2026-11-01',
      endDate: '2026-11-20', promotionalPrice: '18.00',
    }];
    vi.mocked(getJson).mockResolvedValue(promotions as never);

    await expect(inventoryApi.listBatchPromotions('batch-1')).resolves.toEqual(promotions);
    expect(getJson).toHaveBeenCalledWith('/inventory/batches/batch-1/promotions');
  });
});
