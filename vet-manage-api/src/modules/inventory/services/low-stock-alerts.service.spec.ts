import { describe, expect, it, vi } from 'vitest';
import { InventoryService } from './inventory.service.js';

type ProductFixture = {
  id: string;
  code: string;
  name: string;
  stock: number;
  minimumStock: number | null;
  isActive?: boolean;
  batches?: Array<{ availableQuantity: number }>;
};

function createService(products: ProductFixture[]) {
  const findMany = vi.fn(async () => products);
  const prisma = {
    product: {
      findMany,
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    batch: { update: vi.fn(), create: vi.fn() },
    inventoryMovement: { create: vi.fn() },
  };
  return { service: new InventoryService(prisma as never), prisma, findMany };
}

function product(overrides: Partial<ProductFixture> = {}): ProductFixture {
  return {
    id: 'product-1', code: 'PR-001', name: 'Alimento para perro', stock: 8, minimumStock: 10,
    ...overrides,
  };
}

describe('InventoryService.listLowStockAlerts (HU-04)', () => {
  it.each([
    ['escenario oficial 1: por debajo del mínimo', 8, 10, true],
    ['escenario oficial 2: igual al mínimo', 10, 10, true],
    ['escenario oficial 3: por encima del mínimo', 15, 10, false],
  ])('%s', async (_scenario, stock, minimumStock, isAlert) => {
    const { service } = createService([product({ stock, minimumStock })]);

    const alerts = await service.listLowStockAlerts();

    expect(alerts).toHaveLength(isAlert ? 1 : 0);
    if (isAlert) {
      expect(alerts[0]).toEqual({
        id: 'product-1', code: 'PR-001', name: 'Alimento para perro',
        availableStock: stock, minimumStock,
      });
    }
  });

  it('escenario oficial 4: devuelve dos alertas independientes sin mezclar productos', async () => {
    const { service } = createService([
      product({ stock: 8, minimumStock: 10 }),
      product({ id: 'product-2', code: 'PR-002', name: 'Arena para gato', stock: 3, minimumStock: 5 }),
      product({ id: 'product-3', code: 'PR-003', name: 'Producto suficiente', stock: 15, minimumStock: 10 }),
    ]);

    const alerts = await service.listLowStockAlerts();

    expect(alerts).toEqual([
      { id: 'product-1', code: 'PR-001', name: 'Alimento para perro', availableStock: 8, minimumStock: 10 },
      { id: 'product-2', code: 'PR-002', name: 'Arena para gato', availableStock: 3, minimumStock: 5 },
    ]);
  });

  it('incluye stock cero cuando el mínimo es positivo', async () => {
    const { service } = createService([product({ stock: 0, minimumStock: 4 })]);

    await expect(service.listLowStockAlerts()).resolves.toMatchObject([
      { availableStock: 0, minimumStock: 4 },
    ]);
  });

  it('aplica la comparación inclusiva cuando el mínimo es cero', async () => {
    const { service } = createService([
      product({ stock: 0, minimumStock: 0 }),
      product({ id: 'product-2', code: 'PR-002', stock: 1, minimumStock: 0 }),
    ]);

    await expect(service.listLowStockAlerts()).resolves.toMatchObject([
      { id: 'product-1', availableStock: 0, minimumStock: 0 },
    ]);
  });

  it('excluye productos con el mínimo no configurado (NULL), nunca lo interpreta como cero', async () => {
    const { service } = createService([product({ stock: 0, minimumStock: null })]);

    await expect(service.listLowStockAlerts()).resolves.toEqual([]);
  });

  it('usa el stock disponible agregado de un producto con varios lotes sin duplicarlo por lote', async () => {
    const { service, findMany } = createService([
      product({ stock: 8, minimumStock: 10, batches: [{ availableQuantity: 3 }, { availableQuantity: 5 }] }),
    ]);

    await expect(service.listLowStockAlerts()).resolves.toEqual([
      { id: 'product-1', code: 'PR-001', name: 'Alimento para perro', availableStock: 8, minimumStock: 10 },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { isActive: true, minimumStock: { not: null } },
      select: { id: true, code: true, name: true, stock: true, minimumStock: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
  });

  it('devuelve una lista vacía para inventario vacío y para productos válidos sin alertas', async () => {
    const emptyInventory = createService([]);
    const sufficientInventory = createService([product({ stock: 15, minimumStock: 10 })]);

    await expect(emptyInventory.service.listLowStockAlerts()).resolves.toEqual([]);
    await expect(sufficientInventory.service.listLowStockAlerts()).resolves.toEqual([]);
  });

  it('evita entradas repetidas para el mismo identificador real de producto', async () => {
    const fixture = product();
    const { service } = createService([fixture, { ...fixture }]);

    await expect(service.listLowStockAlerts()).resolves.toHaveLength(1);
  });

  it('propaga el fallo de consulta y no modifica productos, lotes ni movimientos', async () => {
    const databaseError = new Error('database unavailable');
    const { service, prisma, findMany } = createService([]);
    findMany.mockRejectedValueOnce(databaseError);

    await expect(service.listLowStockAlerts()).rejects.toBe(databaseError);
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
    expect(prisma.product.create).not.toHaveBeenCalled();
    expect(prisma.batch.update).not.toHaveBeenCalled();
    expect(prisma.batch.create).not.toHaveBeenCalled();
    expect(prisma.inventoryMovement.create).not.toHaveBeenCalled();
  });
});
