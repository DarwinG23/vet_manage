import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';
import { ApiException } from '../../../common/errors/api-exception.js';
import { CATEGORY_VAT_MESSAGES } from './category-vat-input.service.js';
import { BATCH_ENTRY_MESSAGES } from './batch-entry-input.service.js';
import { InventoryService } from './inventory.service.js';

const PRODUCT_VERSION = '2026-11-19T00:00:00.000Z';

function createCategoryVatPrismaMock(initial: Array<{
  id: string;
  name: string;
  isActive: boolean;
  vatRate: string | null;
}>) {
  const categories = initial.map((category) => ({
    ...category,
    description: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    vatRate: category.vatRate === null ? null : new Prisma.Decimal(category.vatRate),
  }));
  const category = {
    updateMany: vi.fn(async ({ where, data }: {
      where: { id: string; isActive: boolean };
      data: { vatRate: Prisma.Decimal };
    }) => {
      const target = categories.find((item) => item.id === where.id && item.isActive === where.isActive);
      if (!target) return { count: 0 };
      target.vatRate = data.vatRate;
      return { count: 1 };
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      categories.find((item) => item.id === where.id) ?? null),
    findMany: vi.fn(async () => categories.filter((item) => item.isActive)),
  };
  const transaction = { category };

  return {
    categories,
    category,
    prisma: {
      category: { findMany: category.findMany },
      $transaction: vi.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    },
  };
}

function createPrismaMock() {
  const defaultProductDetail = {
    id: 'product-1', code: 'PR-001', name: 'Producto', description: null,
    unitPrice: new Prisma.Decimal('25.50'), stock: 10, minimumStock: null,
    category: { id: 'category-1', name: 'Alimentos' },
    brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'), batches: [],
  };
  const productFindFirst = vi.fn().mockResolvedValue(defaultProductDetail);
  const transactionProductFindFirst = vi.fn().mockResolvedValue(defaultProductDetail);
  const tx = {
    category: {
      upsert: vi.fn().mockResolvedValue({ id: 'category-1' }),
      findFirst: vi.fn().mockResolvedValue({ id: 'category-1', name: 'Alimentos' }),
      update: vi.fn().mockResolvedValue({ id: 'category-1', name: 'Nutrición', description: 'Nueva' }),
    },
    marca: {
      upsert: vi.fn().mockResolvedValue({ id: 'brand-1' }),
      findFirst: vi.fn().mockResolvedValue({ id: 'brand-1', name: 'Dog Chow' }),
      update: vi.fn().mockResolvedValue({ id: 'brand-1', name: 'Royal Canin', description: null }),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ code: 'PR-001' }]),
    product: {
      findFirst: transactionProductFindFirst,
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({
        id: 'product-1', code: 'PR-001', name: 'Producto', description: null,
        unitPrice: new Prisma.Decimal('25.50'), minimumStock: null, category: { id: 'category-1', name: 'Alimentos' },
        brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
      }),
      update: vi.fn().mockResolvedValue({
        id: 'product-1', code: 'PR-001', name: 'Producto actualizado', description: null,
        unitPrice: new Prisma.Decimal('30.00'), minimumStock: null, category: { id: 'category-1', name: 'Alimentos' },
        brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
      }),
    },
  };
  return {
    tx,
    prisma: {
      $transaction: vi.fn((callback) => callback(tx)),
      category: {
        create: vi.fn().mockImplementation(async ({ data }: { data: { name: string; description: string | null } }) => ({
          id: 'category-2', ...data, vatRate: null,
        })),
        findUnique: vi.fn().mockResolvedValue({ id: 'category-1', name: 'Alimentos', isActive: true }),
        update: vi.fn().mockResolvedValue({ id: 'category-1', name: 'Nutrición', description: 'Nueva' }),
      },
      marca: {
        create: vi.fn().mockImplementation(async ({ data }: { data: { name: string; description: string | null } }) => ({
          id: 'brand-2', ...data,
        })),
        findUnique: vi.fn().mockResolvedValue({ id: 'brand-1', name: 'Dog Chow', isActive: true }),
        update: vi.fn().mockResolvedValue({ id: 'brand-1', name: 'Royal Canin', description: null }),
      },
      product: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: productFindFirst,
        findUnique: vi.fn().mockResolvedValue(null),
      },
    },
    batch: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
}

describe('InventoryService', () => {
  describe('búsqueda de productos (HU-10)', () => {
    it('lista los productos activos con el formato del catálogo cuando no hay filtros', async () => {
      const { prisma } = createPrismaMock();
      const product = { id: 'product-1', unitPrice: new Prisma.Decimal('25.50') };
      prisma.product.findMany.mockResolvedValue([{ ...product, batches: [] }]);
      const service = new InventoryService(prisma as never);

      await expect(service.listProducts()).resolves.toEqual([{ ...product, unitPrice: '25.5', sellableStock: 0 }]);
      expect(prisma.product.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        include: {
          category: true,
          brand: true,
          batches: {
            where: { availableQuantity: { gt: 0 }, expirationDate: { gte: expect.any(Date) } },
            select: { availableQuantity: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
    });

    it('conserva las 5 unidades fisicas y solo cuenta las 2 unidades vendibles (HU-08b)', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(new Date('2026-12-13T17:30:00Z'));
        const { prisma } = createPrismaMock();
        const product = { id: 'product-1', unitPrice: new Prisma.Decimal('25.50'), stock: 5 };
        const batches = [
          { availableQuantity: 3, expirationDate: new Date('2026-12-12') },
          { availableQuantity: 1, expirationDate: new Date('2026-12-13') },
          { availableQuantity: 1, expirationDate: new Date('2026-12-14') },
          { availableQuantity: 0, expirationDate: new Date('2026-12-14') },
        ];
        prisma.product.findMany.mockImplementation(async ({ include }) => {
          const where = include.batches.where;
          return [{
            ...product,
            batches: batches.filter((batch) => batch.availableQuantity > where.availableQuantity.gt
              && batch.expirationDate >= where.expirationDate.gte),
          }];
        });
        const service = new InventoryService(prisma as never);

        await expect(service.listProducts()).resolves.toEqual([
          { id: 'product-1', unitPrice: '25.5', stock: 5, sellableStock: 2 },
        ]);
        expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
          include: expect.objectContaining({
            batches: {
              where: { availableQuantity: { gt: 0 }, expirationDate: { gte: new Date('2026-12-13') } },
              select: { availableQuantity: true },
            },
          }),
        }));
      } finally {
        vi.useRealTimers();
      }
    });

    it('admite la búsqueda existente por código o nombre de producto', async () => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await service.listProducts({ search: ' PR-001 ' });

      expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          isActive: true,
          OR: [
            { code: { contains: 'PR-001', mode: 'insensitive' } },
            { name: { contains: 'PR-001', mode: 'insensitive' } },
            { category: { name: { contains: 'PR-001', mode: 'insensitive' } } },
            { brand: { name: { contains: 'PR-001', mode: 'insensitive' } } },
            { batches: { some: { code: { equals: 'PR-001', mode: 'insensitive' } } } },
          ],
        },
      }));
    });

    it.each(['L-2026-001', 'l-2026-001'])('busca el código completo del lote %s', async (batchCode) => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await service.listProducts({ batchCode: ' ' + batchCode + ' ' });

      expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          isActive: true,
          batches: { some: { code: { equals: batchCode, mode: 'insensitive' } } },
        },
      }));
    });

    it.each(['Kong', 'KONG', 'kong'])('busca la marca %s sin distinguir mayúsculas', async (search) => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await service.listProducts({ search });

      expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { brand: { name: { contains: search, mode: 'insensitive' } } },
          ]),
        }),
      }));
    });

    it.each([
      ['15', { gte: new Prisma.Decimal('15'), lt: new Prisma.Decimal('16') }],
      ['15.30', new Prisma.Decimal('15.30')],
    ])('busca el precio %s desde el campo general y desde el filtro de precio', async (precio, filtro) => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await service.listProducts({ search: precio });
      expect(prisma.product.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ unitPrice: filtro }]),
        }),
      }));

      await service.listProducts({ unitPrice: precio });
      expect(prisma.product.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
        where: { isActive: true, unitPrice: filtro },
      }));
    });

    it.each([
      [{ name: ' Alimento ' }, { name: { contains: 'Alimento', mode: 'insensitive' } }],
      [{ categoryId: 'category-1' }, { categoryId: 'category-1' }],
      [{ brandId: 'brand-1' }, { brandId: 'brand-1' }],
      [{ brandName: ' Chow ' }, { brand: { name: { contains: 'Chow', mode: 'insensitive' } } }],
      [{ unitPrice: '25.50' }, { unitPrice: new Prisma.Decimal('25.50') }],
    ])('filtra productos activos mediante %j', async (consulta, filtro) => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await service.listProducts(consulta);

      expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { isActive: true, ...filtro },
      }));
    });

    it('combina los criterios y devuelve una lista vacía cuando no hay coincidencias', async () => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await expect(service.listProducts({
        name: 'Alimento',
        categoryId: 'category-1',
        brandId: 'brand-1',
        brandName: 'Chow',
        batchCode: 'L-2026-001',
        unitPrice: '25.50',
      })).resolves.toEqual([]);

      expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          isActive: true,
          name: { contains: 'Alimento', mode: 'insensitive' },
          categoryId: 'category-1',
          brandId: 'brand-1',
          brand: { name: { contains: 'Chow', mode: 'insensitive' } },
          batches: { some: { code: { equals: 'L-2026-001', mode: 'insensitive' } } },
          unitPrice: new Prisma.Decimal('25.50'),
        },
      }));
    });

    it('busca los caracteres comodín del nombre como texto literal', async () => {
      const { prisma } = createPrismaMock();
      const service = new InventoryService(prisma as never);

      await service.listProducts({ name: 'A_50%\\B' });

      expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { isActive: true, name: { contains: 'A\\_50\\%\\\\B', mode: 'insensitive' } },
      }));
    });
  });

  describe('consulta de existencias (HU-20)', () => {
    const productId = '123e4567-e89b-12d3-a456-426614174000';

    function createEntryAndReadState() {
      const product = {
        id: productId,
        code: 'PR-001',
        name: 'Alimento para perro',
        description: null,
        unitPrice: new Prisma.Decimal('25.50'),
        stock: 10,
        minimumStock: 10,
        category: { id: 'category-1', name: 'Alimentos' },
        brand: { id: 'brand-1', name: 'Dog Chow' },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        isActive: true,
      };
      const batches = [{
        id: 'batch-1',
        productId,
        code: 'L-2026-001',
        expirationDate: new Date('2027-10-23T00:00:00.000Z'),
        initialQuantity: 10,
        availableQuantity: 10,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      }];
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        product: {
          findFirst: vi.fn(async ({ where, select }: {
            where: { id: string; isActive?: boolean };
            select?: { id: boolean };
          }) => {
            if (where.id !== product.id || (where.isActive && !product.isActive)) return null;
            if (select) return { id: product.id };
            return { ...product, batches: [...batches] };
          }),
          findMany: vi.fn(async () => [{
            id: product.id, code: product.code, name: product.name, stock: product.stock,
            minimumStock: product.minimumStock, isActive: product.isActive,
          }]),
          update: vi.fn(async ({ data }: { where: { id: string }; data: { stock: { increment: number } } }) => {
            product.stock += data.stock.increment;
            return { id: product.id, code: product.code, name: product.name, stock: product.stock };
          }),
        },
        minimumStockAlert: { findFirst: vi.fn().mockResolvedValue(null) },
        batch: {
          create: vi.fn(async ({ data }: { data: {
            productId: string;
            code: string;
            expirationDate: Date;
            initialQuantity: number;
            availableQuantity: number;
          } }) => {
            const batch = {
              id: `batch-${batches.length + 1}`,
              ...data,
              createdAt: new Date('2026-01-02T00:00:00.000Z'),
              updatedAt: new Date('2026-01-02T00:00:00.000Z'),
            };
            batches.push(batch);
            return batch;
          }),
        },
      };
      return {
        product,
        batches,
        tx,
        prisma: { $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) },
      };
    }

    it('reflects a HU-02 entry on the next query using the shared persisted state', async () => {
      const { prisma, product, batches, tx } = createEntryAndReadState();
      const service = new InventoryService(prisma as never);
      const beforeRead = {
        stock: product.stock,
        minimumStock: product.minimumStock,
        quantities: batches.map(({ availableQuantity }) => availableQuantity),
      };

      const beforeEntry = await service.getProduct(productId);

      expect(beforeEntry.stock).toBe(10);
      expect(beforeEntry.minimumStock).toBe(10);
      expect(beforeEntry.batches).toHaveLength(1);
      expect({
        stock: product.stock,
        minimumStock: product.minimumStock,
        quantities: batches.map(({ availableQuantity }) => availableQuantity),
      }).toEqual(beforeRead);

      await service.registerBatchEntry({
        productId,
        code: 'L-2026-002',
        expirationDate: '2027-10-24',
        initialQuantity: 5,
      });

      const afterEntry = await service.getProduct(productId);

      expect(afterEntry.stock).toBe(15);
      expect(afterEntry.minimumStock).toBe(10);
      expect(afterEntry.batches.map(({ availableQuantity }) => availableQuantity)).toEqual([10, 5]);
      expect(afterEntry.batches.reduce((total, batch) => total + batch.availableQuantity, 0)).toBe(15);
      expect(tx.batch.create).toHaveBeenCalledTimes(1);
      expect(tx.product.update).toHaveBeenCalledTimes(1);
      expect(product.minimumStock).toBe(10);
    });

    it('identifies an expired lot without hiding its registered quantity', async () => {
      const { prisma, tx } = createPrismaMock();
      tx.product.findFirst.mockResolvedValue({
        id: productId, code: 'PR-001', name: 'Producto', description: null,
        unitPrice: new Prisma.Decimal('25.50'), stock: 5, minimumStock: null,
        category: { id: 'category-1', name: 'Alimentos' },
        brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
        batches: [{
          id: 'lot-expired', code: 'L-EXP', expirationDate: new Date('2026-11-18T00:00:00.000Z'), availableQuantity: 5,
        }],
      });
      const service = new InventoryService(prisma as never);
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-11-19T12:00:00.000Z'));
      try {
        const result = await service.getProduct(productId);

        expect(result.batches).toEqual([{
          id: 'lot-expired', code: 'L-EXP', expirationDate: '2026-11-18', availableQuantity: 5,
          expirationStatus: 'EXPIRED',
        }]);
        expect(result.stock).toBe(5);
        expect(tx.product.update).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it.each(['0', '0.01', '12', '15', '15.5', '15.25', '99.99', '100', '100.00'])('updates a category VAT rate of %s exactly', async (vatRate) => {
    const { prisma, category } = createCategoryVatPrismaMock([
      { id: 'category-1', name: 'Accesorios', isActive: true, vatRate: null },
    ]);
    const service = new InventoryService(prisma as never);

    const result = await service.updateCategoryVat('category-1', vatRate);

    expect(result.vatRate).toBe(new Prisma.Decimal(vatRate).toString());
    expect(category.updateMany).toHaveBeenCalledWith({
      where: { id: 'category-1', isActive: true },
      data: { vatRate: expect.any(Prisma.Decimal) },
    });
    expect(category.updateMany.mock.calls[0][0].data.vatRate.toFixed(2)).toBe(new Prisma.Decimal(vatRate).toFixed(2));
  });

  it.each([
    ['', CATEGORY_VAT_MESSAGES.required],
    [null, CATEGORY_VAT_MESSAGES.required],
    ['texto', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15,25', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15..5', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['-5', CATEGORY_VAT_MESSAGES.negative],
    ['100.01', CATEGORY_VAT_MESSAGES.overMaximum],
    ['101', CATEGORY_VAT_MESSAGES.overMaximum],
    ['15.000', CATEGORY_VAT_MESSAGES.precision],
    ['15.9999', CATEGORY_VAT_MESSAGES.precision],
    [12.5, CATEGORY_VAT_MESSAGES.invalidCharacters],
    [undefined, CATEGORY_VAT_MESSAGES.required],
  ] as const)(
    'rejects invalid VAT input %s without changing the stored rate',
    async (vatRate, message) => {
      const { prisma, categories } = createCategoryVatPrismaMock([
        { id: 'category-1', name: 'Accesorios', isActive: true, vatRate: '15.25' },
      ]);
      const service = new InventoryService(prisma as never);

      await expect(service.updateCategoryVat('category-1', vatRate)).rejects.toMatchObject({ statusCode: 400, message });

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(categories[0].vatRate?.toString()).toBe('15.25');
    },
  );

  it.each([
    { categories: [], id: 'missing' },
    { categories: [{ id: 'category-1', name: 'Accesorios', isActive: false, vatRate: '15.25' }], id: 'category-1' },
  ])('does not update a missing or inactive category', async ({ categories: initial, id }) => {
    const { prisma, category, categories } = createCategoryVatPrismaMock(initial);
    const service = new InventoryService(prisma as never);

    await expect(service.updateCategoryVat(id, '20')).rejects.toMatchObject({ statusCode: 404 });

    expect(category.updateMany).toHaveBeenCalledWith({
      where: { id, isActive: true },
      data: { vatRate: expect.any(Prisma.Decimal) },
    });
    if (categories.length === 0) {
      expect(categories).toHaveLength(0);
    } else {
      expect(categories[0].vatRate?.toString()).toBe('15.25');
    }
  });

  it('updates each category independently and returns unset VAT as null when listing categories', async () => {
    const { prisma, categories } = createCategoryVatPrismaMock([
      { id: 'category-1', name: 'Accesorios', isActive: true, vatRate: null },
      { id: 'category-2', name: 'Alimentos', isActive: true, vatRate: '8.5' },
    ]);
    const service = new InventoryService(prisma as never);

    await service.updateCategoryVat('category-1', '0.01');
    await service.updateCategoryVat('category-2', '99.99');

    expect(categories.map((category) => category.vatRate?.toString() ?? null)).toEqual(['0.01', '99.99']);
    expect(await service.listCategories()).toMatchObject([
      { id: 'category-1', vatRate: '0.01' },
      { id: 'category-2', vatRate: '99.99' },
    ]);
    expect(prisma.category.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });

    categories[1].vatRate = null;
    await expect(service.listCategories()).resolves.toMatchObject([
      { id: 'category-1', vatRate: '0.01' },
      { id: 'category-2', vatRate: null },
    ]);
  });

  it('uses existing category and brand identifiers when creating a product', async () => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    const result = await service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice: 25.5,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    });

    expect(result.unitPrice).toBe('25.5');
    expect(tx.category.findFirst).toHaveBeenCalledWith({ where: { id: 'category-1', isActive: true } });
    expect(tx.marca.findFirst).toHaveBeenCalledWith({ where: { id: 'brand-1', isActive: true } });
    expect(tx.category.upsert).not.toHaveBeenCalled();
    expect(tx.marca.upsert).not.toHaveBeenCalled();
  });

  it('does not auto-create catalog entries from names supplied in a product request', async () => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.createProduct({
      name: 'Producto', description: 'Descripción', unitPrice: 25.5,
      category: { name: 'Opción no registrada' }, brand: { name: 'Marca no registrada' },
    } as never)).rejects.toMatchObject({ statusCode: 400 });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.category.upsert).not.toHaveBeenCalled();
    expect(tx.marca.upsert).not.toHaveBeenCalled();
    expect(tx.product.create).not.toHaveBeenCalled();
  });

  it.each(['category', 'brand'] as const)('rejects an inactive or missing %s id instead of persisting a product', async (type) => {
    const { prisma, tx } = createPrismaMock();
    if (type === 'category') tx.category.findFirst.mockResolvedValueOnce(null as never);
    else tx.marca.findFirst.mockResolvedValueOnce(null as never);
    const service = new InventoryService(prisma as never);

    await expect(service.createProduct({
      name: 'Producto', unitPrice: 25.5,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).rejects.toMatchObject({ statusCode: 400, message: `La ${type === 'category' ? 'categoría' : 'marca'} seleccionada no existe` });
    expect(tx.product.create).not.toHaveBeenCalled();
  });

  it('generates the product code in the transaction and stores the optional stock minimum', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.$queryRaw.mockResolvedValueOnce([{ code: 'PR-042' }]);
    tx.product.create.mockResolvedValueOnce({
      id: 'product-1', code: 'PR-042', name: 'Producto', description: 'Descripción del producto',
      unitPrice: new Prisma.Decimal('25.50'), stock: 0, minimumStock: 10,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
    });
    const service = new InventoryService(prisma as never);

    const result = await service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice: 25.5,
      minimumStock: 10,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.product.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ code: 'PR-042', minimumStock: 10 }),
    }));
    expect(result).toMatchObject({ code: 'PR-042', minimumStock: 10 });
  });

  it('generates a code when omitted and keeps minimumStock unconfigured when omitted', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.$queryRaw.mockResolvedValueOnce([{ code: 'PR-043' }]);
    tx.product.create.mockResolvedValueOnce({
      id: 'product-1', code: 'PR-043', name: 'Producto', description: 'Descripción del producto',
      unitPrice: new Prisma.Decimal('25.50'), stock: 0, minimumStock: null,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
    });
    const service = new InventoryService(prisma as never);

    const result = await service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice: 25.5,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    });

    expect(tx.product.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ minimumStock: expect.anything() }),
    }));
    expect(result).toMatchObject({ code: 'PR-043', minimumStock: null });
  });

  it('allows a zero minimum stock when creating a product', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.$queryRaw.mockResolvedValueOnce([{ code: 'PR-044' }]);
    tx.product.create.mockResolvedValueOnce({
      id: 'product-1', code: 'PR-044', name: 'Producto', description: 'Descripción del producto',
      unitPrice: new Prisma.Decimal('25.50'), stock: 0, minimumStock: 0,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
    });
    const service = new InventoryService(prisma as never);

    const result = await service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice: 25.5,
      minimumStock: 0,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    });

    expect(tx.product.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ code: 'PR-044', minimumStock: 0 }),
    }));
    expect(result.minimumStock).toBe(0);
  });

  it.each([-1, 1.5, 'abc'])('rejects invalid initial minimum stock %s without creating a product', async (minimumStock) => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice: 25.5,
      minimumStock,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.product.create).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'El precio unitario debe ser mayor que cero'],
    [-5, 'El precio unitario debe ser mayor que cero'],
    [10.999, 'El precio unitario debe tener como máximo dos decimales'],
    [10_000_000_000, 'El precio unitario excede el máximo de 9999999999.99'],
  ])('rejects invalid product price %s with a precise server message', async (unitPrice, message) => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).rejects.toMatchObject({ statusCode: 400, message });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.product.create).not.toHaveBeenCalled();
  });

  it('translates a duplicate product code into a conflict', async () => {
    const duplicateError = {
      code: 'P2002',
      meta: { driverAdapterError: { cause: { constraint: { index: 'products_code_key' } } } },
    };
    const { prisma } = createPrismaMock();
    prisma.$transaction.mockRejectedValue(duplicateError);
    const service = new InventoryService(prisma as never);

    await expect(service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice: 25.5,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).rejects.toMatchObject({
      statusCode: 409,
      message: 'El código del producto ya está registrado',
    } satisfies Partial<ApiException>);
  });

  it('updates a category and trims its editable fields', async () => {
    const { prisma } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    const result = await service.updateCategory('category-1', { name: ' Nutrición ', description: ' Nueva ' });

    expect(result).toMatchObject({ name: 'Nutrición', description: 'Nueva' });
    expect(prisma.category.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'category-1' },
      data: { name: 'Nutrición', description: 'Nueva' },
    }));
  });

  it.each(['category', 'brand'] as const)('creates a trimmed %s name only when it contains 2 to 100 characters', async (type) => {
    const { prisma } = createPrismaMock();
    const service = new InventoryService(prisma as never);
    const input = { name: '  Nombre válido  ' };

    const created = type === 'category'
      ? await service.createCategory(input)
      : await service.createBrand(input);

    expect(created.name).toBe('Nombre válido');
    expect(type === 'category' ? prisma.category.create : prisma.marca.create)
      .toHaveBeenCalledWith({ data: { name: 'Nombre válido', description: null } });
  });

  it.each(['category', 'brand'] as const)('rejects a whitespace-only %s name with a required-field error before persistence', async (type) => {
    const { prisma } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(type === 'category'
      ? service.createCategory({ name: '   ' })
      : service.createBrand({ name: '   ' })).rejects.toMatchObject({
      statusCode: 400,
      message: `El nombre de la ${type === 'category' ? 'categoría' : 'marca'} es obligatorio`,
    });
    expect(prisma.category.create).not.toHaveBeenCalled();
    expect(prisma.marca.create).not.toHaveBeenCalled();
  });

  it('rejects catalog names below 2 or above 100 trimmed characters for both catalogs', async () => {
    for (const type of ['category', 'brand'] as const) {
      for (const [name, message] of [
        ['A', `El nombre de la ${type === 'category' ? 'categoría' : 'marca'} debe contener al menos 2 caracteres`],
        ['x'.repeat(101), `El nombre de la ${type === 'category' ? 'categoría' : 'marca'} no puede superar los 100 caracteres`],
      ]) {
        const { prisma } = createPrismaMock();
        const service = new InventoryService(prisma as never);
        await expect(type === 'category'
          ? service.createCategory({ name })
          : service.createBrand({ name })).rejects.toMatchObject({ statusCode: 400, message });
        expect(prisma.category.create).not.toHaveBeenCalled();
        expect(prisma.marca.create).not.toHaveBeenCalled();
      }
    }
  });

  it.each(['category', 'brand'] as const)('keeps the unique-name conflict behavior for a duplicate %s', async (type) => {
    const { prisma } = createPrismaMock();
    const duplicate = { code: 'P2002', meta: { target: ['name'] } };
    if (type === 'category') prisma.category.create.mockRejectedValue(duplicate);
    else prisma.marca.create.mockRejectedValue(duplicate);
    const service = new InventoryService(prisma as never);

    await expect(type === 'category'
      ? service.createCategory({ name: 'Alimentos' })
      : service.createBrand({ name: 'Dog Chow' })).rejects.toMatchObject({
      statusCode: 409,
      message: type === 'category' ? 'La categoría ya está registrada' : 'La marca ya está registrada',
    });
  });

  it('translates a duplicate brand name into a conflict', async () => {
    const { prisma } = createPrismaMock();
    prisma.marca.update.mockRejectedValue({ code: 'P2002', meta: { target: ['name'] } });
    const service = new InventoryService(prisma as never);

    await expect(service.updateBrand('brand-1', { name: 'Royal Canin' })).rejects.toMatchObject({
      statusCode: 409,
      message: 'La marca ya está registrada',
    });
  });

  it('translates a duplicate category name into a conflict', async () => {
    const { prisma } = createPrismaMock();
    prisma.category.update.mockRejectedValue({ code: 'P2002', meta: { target: ['name'] } });
    const service = new InventoryService(prisma as never);

    await expect(service.updateCategory('category-1', { name: 'Farmacia' })).rejects.toMatchObject({
      statusCode: 409,
      message: 'La categoría ya está registrada',
    });
  });

  it('rejects an empty category name before touching persistence', async () => {
    const { prisma } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.updateCategory('category-1', { name: ' ' })).rejects.toMatchObject({
      statusCode: 400,
      message: 'El nombre de la categoría es obligatorio',
    });
    expect(prisma.category.update).not.toHaveBeenCalled();
  });

  it('loads a product with its original fields and all current batch inventory', async () => {
    const { prisma, tx } = createPrismaMock();
    const referenceDate = new Date('2026-11-19T12:00:00.000Z');
    const batches = [
      { id: 'lot-1', code: 'L-2026-001', expirationDate: new Date('2026-12-19T00:00:00.000Z'), availableQuantity: 10 },
      { id: 'lot-2', code: 'L-2026-002', expirationDate: new Date('2027-01-19T00:00:00.000Z'), availableQuantity: 5 },
    ];
    tx.product.findFirst.mockResolvedValue({
      id: 'product-1', code: 'PR-001', name: 'Producto', description: 'Descripción',
      unitPrice: new Prisma.Decimal('25.50'), stock: 15, minimumStock: 10,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'), batches,
    });
    const service = new InventoryService(prisma as never);

    vi.useFakeTimers();
    vi.setSystemTime(referenceDate);
    try {
      const result = await service.getProduct('product-1');

      expect(result).toMatchObject({
        id: 'product-1', code: 'PR-001', name: 'Producto', description: 'Descripción',
        unitPrice: '25.5', stock: 15, minimumStock: 10,
        category: { id: 'category-1', name: 'Alimentos' },
        brand: { id: 'brand-1', name: 'Dog Chow' },
        batches: [
          { id: 'lot-1', code: 'L-2026-001', expirationDate: '2026-12-19', availableQuantity: 10, expirationStatus: 'NOT_EXPIRED' },
          { id: 'lot-2', code: 'L-2026-002', expirationDate: '2027-01-19', availableQuantity: 5, expirationStatus: 'NOT_EXPIRED' },
        ],
      });
      expect(result.batches.reduce((total, batch) => total + batch.availableQuantity, 0)).toBe(15);
      expect(prisma.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
      expect(tx.product.findFirst).toHaveBeenCalledWith({
        where: { id: 'product-1', isActive: true },
        include: {
          category: true,
          brand: true,
          batches: {
            select: { id: true, code: true, expirationDate: true, availableQuantity: true },
            orderBy: [{ expirationDate: 'asc' }, { code: 'asc' }],
          },
        },
      });
      expect(prisma.product.findFirst).not.toHaveBeenCalled();
      expect(tx.product.update).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns an active product with zero stock and includes a zero-quantity lot', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.findFirst.mockResolvedValue({
      id: 'product-1', code: 'PR-001', name: 'Producto', description: null,
      unitPrice: new Prisma.Decimal('25.50'), stock: 0, minimumStock: 0,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
      batches: [{ id: 'lot-empty', code: 'L-EMPTY', expirationDate: new Date('2027-01-01'), availableQuantity: 0 }],
    });
    const service = new InventoryService(prisma as never);

    const result = await service.getProduct('product-1');

    expect(result.stock).toBe(0);
    expect(result.minimumStock).toBe(0);
    expect(result.batches).toMatchObject([{ id: 'lot-empty', code: 'L-EMPTY', availableQuantity: 0 }]);
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it('returns an active product with no batches and an unconfigured minimum stock', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.findFirst.mockResolvedValue({
      id: 'product-1', code: 'PR-001', name: 'Producto', description: null,
      unitPrice: new Prisma.Decimal('25.50'), stock: 12, minimumStock: null,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'), batches: [],
    });
    const service = new InventoryService(prisma as never);

    const result = await service.getProduct('product-1');

    expect(result.stock).toBe(12);
    expect(result.minimumStock).toBeNull();
    expect(result.batches).toEqual([]);
  });

  it('does not mark a lot expiring today as expired and preserves its quantity', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.findFirst.mockResolvedValue({
      id: 'product-1', code: 'PR-001', name: 'Producto', description: null,
      unitPrice: new Prisma.Decimal('25.50'), stock: 5, minimumStock: 10,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
      batches: [{ id: 'lot-today', code: 'L-HOY', expirationDate: new Date('2026-11-19T00:00:00.000Z'), availableQuantity: 5 }],
    });
    const service = new InventoryService(prisma as never);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-19T12:00:00.000Z'));
    try {
      const result = await service.getProduct('product-1');

      expect(result.batches).toEqual([{
        id: 'lot-today', code: 'L-HOY', expirationDate: '2026-11-19', availableQuantity: 5,
        expirationStatus: 'NOT_EXPIRED',
      }]);
      expect(tx.product.update).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns 404 for a missing product without exposing persistence errors', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.findFirst.mockResolvedValue(null);
    const service = new InventoryService(prisma as never);

    await expect(service.getProduct('missing')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Producto no encontrado',
    });
  });

  it('returns not found for an invalid product id format', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.findFirst.mockRejectedValue({ code: 'P2023' });
    const service = new InventoryService(prisma as never);

    await expect(service.getProduct('not-a-uuid')).rejects.toMatchObject({ statusCode: 404, message: 'Producto no encontrado' });
    expect(tx.product.findFirst).toHaveBeenCalled();
  });

  it('updates a product and serializes its decimal price', async () => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    const result = await service.updateProduct('product-1', {
      name: 'Producto actualizado', description: 'Descripción actualizada', unitPrice: 30,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
      expectedUpdatedAt: PRODUCT_VERSION,
    });

    expect(result.unitPrice).toBe('30');
    expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'product-1', updatedAt: PRODUCT_VERSION },
      data: expect.objectContaining({ name: 'Producto actualizado', description: 'Descripción actualizada' }),
    }));
    expect(tx.product.update.mock.calls[0][0].data).not.toHaveProperty('code');
    expect(result.code).toBe('PR-001');
  });

  it('requires a product version before opening an update transaction', async () => {
    const { prisma } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.updateProduct('product-1', {
      name: 'Producto', description: 'Descripción', unitPrice: 20,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).rejects.toMatchObject({ statusCode: 400, message: 'La versión del producto es obligatoria' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('saves general product fields and minimumStock in the same transaction', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.update.mockResolvedValueOnce({
      id: 'product-1', code: 'PR-001', name: 'Producto actualizado', description: 'Descripción actualizada',
      unitPrice: new Prisma.Decimal('30.00'), stock: 10, minimumStock: 15,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
    });
    const service = new InventoryService(prisma as never);

    const result = await service.updateProduct('product-1', {
      name: 'Producto actualizado', description: 'Descripción actualizada', unitPrice: 30,
      category: { id: 'category-1' }, brand: { id: 'brand-1' }, minimumStock: 15,
      expectedUpdatedAt: PRODUCT_VERSION,
    });

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.product.update).toHaveBeenCalledOnce();
    expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'product-1', updatedAt: PRODUCT_VERSION },
      data: expect.objectContaining({
        name: 'Producto actualizado',
        unitPrice: new Prisma.Decimal('30'),
        minimumStock: 15,
      }),
    }));
    expect(result).toMatchObject({ unitPrice: '30', minimumStock: 15 });
  });

  it.each([-1, 1.5, 'abc'])('rejects invalid minimumStock %s in a combined product update before persistence', async (minimumStock) => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.updateProduct('product-1', {
      name: 'Producto', description: 'Descripción', unitPrice: 25.5,
      category: { id: 'category-1' }, brand: { id: 'brand-1' }, minimumStock,
      expectedUpdatedAt: PRODUCT_VERSION,
    })).rejects.toMatchObject({
      statusCode: 400,
      message: 'El stock mínimo debe ser un número entero mayor o igual a cero',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it('updates product fields and minimumStock with one transactional product update', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.update.mockResolvedValueOnce({
      id: 'product-1', code: 'PR-001', name: 'Producto actualizado', description: 'Descripción actualizada',
      unitPrice: new Prisma.Decimal('30.00'), stock: 10, minimumStock: 15,
      category: { id: 'category-1', name: 'Alimentos' },
      brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'),
    });
    const service = new InventoryService(prisma as never);

    const result = await service.updateProduct('product-1', {
      name: 'Producto actualizado', description: 'Descripción actualizada', unitPrice: 30,
      minimumStock: 15,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
      expectedUpdatedAt: PRODUCT_VERSION,
    });

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.product.update).toHaveBeenCalledOnce();
    expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'product-1', updatedAt: PRODUCT_VERSION },
      data: expect.objectContaining({
        name: 'Producto actualizado', unitPrice: new Prisma.Decimal('30'), minimumStock: 15,
      }),
    }));
    expect(result).toMatchObject({ unitPrice: '30', minimumStock: 15 });
  });

  it.each([-1, 1.5, 'abc'])('rejects invalid minimum stock %s in a product update before opening a transaction', async (minimumStock) => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.updateProduct('product-1', {
      name: 'Producto', description: 'Descripción', unitPrice: 25.5,
      minimumStock,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
      expectedUpdatedAt: PRODUCT_VERSION,
    })).rejects.toMatchObject({
      statusCode: 400,
      message: 'El stock mínimo debe ser un número entero mayor o igual a cero',
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it('rechaza la edición si otra sesión ya cambió la versión del producto', async () => {
    const { prisma, tx } = createPrismaMock();
    tx.product.update.mockRejectedValue({ code: 'P2025' });
    const service = new InventoryService({
      ...prisma, product: { ...prisma.product, findUnique: vi.fn().mockResolvedValue({ id: 'product-1' }) },
    } as never);
    const expectedUpdatedAt = '2026-11-19T00:00:00.000Z';

    await expect(service.updateProduct('product-1', {
      name: 'Nombre anterior', description: 'Descripción', unitPrice: 12,
      category: { id: 'category-1' }, brand: { id: 'brand-1' }, expectedUpdatedAt,
    })).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'product-1', updatedAt: expectedUpdatedAt },
    }));
  });

  it('rejects a non-positive price when updating a product', async () => {
    const { prisma } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.updateProduct('product-1', {
      name: 'Producto', description: 'Descripción del producto', unitPrice: 0,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
      expectedUpdatedAt: PRODUCT_VERSION,
    })).rejects.toMatchObject({ statusCode: 400, message: 'El precio unitario debe ser mayor que cero' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'El precio unitario debe ser mayor que cero'],
    [-5, 'El precio unitario debe ser mayor que cero'],
    [10.999, 'El precio unitario debe tener como máximo dos decimales'],
    [10_000_000_000, 'El precio unitario excede el máximo de 9999999999.99'],
  ])('rejects create price %s with the server validation message', async (unitPrice, message) => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await expect(service.createProduct({
      name: 'Producto', description: 'Descripción del producto', unitPrice,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).rejects.toMatchObject({ statusCode: 400, message });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.product.create).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('persists an empty optional description as null', async () => {
    const { prisma, tx } = createPrismaMock();
    const service = new InventoryService(prisma as never);

    await service.createProduct({
      name: 'Producto', description: ' ', unitPrice: 20,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    });
    expect(tx.product.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ description: null }) }));
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it('returns not found when updating a missing product', async () => {
    const { prisma } = createPrismaMock();
    prisma.$transaction.mockRejectedValue({ code: 'P2025' });
    const service = new InventoryService(prisma as never);

    await expect(service.updateProduct('missing', {
      name: 'Producto', description: 'Descripción del producto', unitPrice: 20,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
      expectedUpdatedAt: PRODUCT_VERSION,
    })).rejects.toMatchObject({ statusCode: 404, message: 'Producto no encontrado' });
  });

  it('queries current batches with positive availability and maps the current quantities into alerts', async () => {
    const referenceDate = new Date('2026-11-19T12:00:00.000Z');
    const batchFindMany = vi.fn().mockResolvedValue([{
      id: 'lot-1',
      code: 'L-2026-001',
      expirationDate: new Date('2026-12-19T00:00:00.000Z'),
      availableQuantity: 10,
      product: { name: 'Alimento para perro' },
    }]);
    const service = new InventoryService({ batch: { findMany: batchFindMany } } as never);

    await expect(service.listExpirationAlerts(referenceDate)).resolves.toMatchObject([{
      lotId: 'lot-1',
      productName: 'Alimento para perro',
      lotCode: 'L-2026-001',
      expirationDate: '2026-12-19',
      availableQuantity: 10,
      label: 'Próximo a caducar',
    }]);
    expect(batchFindMany).toHaveBeenCalledWith({
      where: {
        availableQuantity: { gt: 0 },
        expirationDate: { lte: new Date('2026-12-19T00:00:00.000Z') },
      },
      include: { product: { select: { name: true } } },
      orderBy: [{ expirationDate: 'asc' }, { code: 'asc' }],
    });
  });

  it('updates a batch expiry as a date-only value', async () => {
    const batchUpdate = vi.fn().mockResolvedValue({ id: 'lot-1', expirationDate: new Date('2027-01-03T00:00:00.000Z') });
    const service = new InventoryService({ batch: { update: batchUpdate } } as never);

    await expect(service.updateBatchExpiration('lot-1', '2027-01-03')).resolves.toEqual({
      lotId: 'lot-1', expirationDate: '2027-01-03',
    });
    expect(batchUpdate).toHaveBeenCalledWith({
      where: { id: 'lot-1' },
      data: { expirationDate: new Date('2027-01-03T00:00:00.000Z') },
      select: { id: true, expirationDate: true },
    });
  });

  it('rejects invalid expiry dates and returns not found for a missing batch', async () => {
    const batchUpdate = vi.fn().mockRejectedValue({ code: 'P2025' });
    const service = new InventoryService({ batch: { update: batchUpdate } } as never);

    await expect(service.updateBatchExpiration('lot-1', '2027-02-30'))
      .rejects.toMatchObject({ statusCode: 400, message: 'La fecha de caducidad no es válida' });
    expect(batchUpdate).not.toHaveBeenCalled();

    await expect(service.updateBatchExpiration('missing', '2027-01-03'))
      .rejects.toMatchObject({ statusCode: 404, message: 'Lote no encontrado' });
  });

  describe('registerBatchEntry (HU-02)', () => {
    const PRODUCT_ID = '123e4567-e89b-12d3-a456-426614174000';
    const entry = { productId: PRODUCT_ID, code: 'L-2026-001', expirationDate: '2027-10-23', initialQuantity: 50 };

    function createBatchMock() {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        product: {
          findFirst: vi.fn().mockResolvedValue({ id: PRODUCT_ID }),
          findMany: vi.fn().mockResolvedValue([]),
          update: vi.fn().mockResolvedValue({ id: PRODUCT_ID, code: 'PR-001', name: 'Alimento para perro', stock: 50 }),
        },
        batch: {
          create: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'batch-1', ...data })),
        },
      };
      return { tx, prisma: { $transaction: vi.fn((callback) => callback(tx)) } };
    }

    it('registers the batch and increments the product stock in one transaction', async () => {
      const { prisma, tx } = createBatchMock();
      const service = new InventoryService(prisma as never);

      const result = await service.registerBatchEntry(entry);

      expect(tx.batch.create).toHaveBeenCalledWith({
        data: {
          productId: PRODUCT_ID,
          code: 'L-2026-001',
          expirationDate: new Date(Date.UTC(2027, 9, 23)),
          initialQuantity: 50,
          availableQuantity: 50,
        },
      });
      expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: PRODUCT_ID },
        data: { stock: { increment: 50 } },
      }));
      expect(result.batch).toMatchObject({
        code: 'L-2026-001', expirationDate: '2027-10-23', initialQuantity: 50, availableQuantity: 50,
      });
      expect(result.product.stock).toBe(50);
    });

    it('keeps lot availability and product stock consistent for an 8-unit entry from zero', async () => {
      const { prisma, tx } = createBatchMock();
      tx.product.update.mockResolvedValue({ id: PRODUCT_ID, code: 'PR-001', name: 'Alimento para perro', stock: 8 });
      const service = new InventoryService(prisma as never);

      const result = await service.registerBatchEntry({ ...entry, initialQuantity: 8 });

      expect(result.batch).toMatchObject({ initialQuantity: 8, availableQuantity: 8 });
      expect(result.product.stock).toBe(8);
      expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({
        data: { stock: { increment: 8 } },
      }));
      expect(prisma.$transaction).toHaveBeenCalledOnce();
    });

    it('rejects invalid data without opening a transaction', async () => {
      const { prisma } = createBatchMock();
      const service = new InventoryService(prisma as never);

      await expect(service.registerBatchEntry({ ...entry, initialQuantity: 0 }))
        .rejects.toMatchObject({ statusCode: 400, message: 'La cantidad inicial debe ser mayor que cero' });
      await expect(service.registerBatchEntry({}))
        .rejects.toMatchObject({ statusCode: 400, message: 'Revisa los datos de la entrada de lote' });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects expired, current-day and impossible expiration dates before creating a batch or changing stock', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-12T15:00:00.000Z'));
      try {
        const { prisma, tx } = createBatchMock();
        const service = new InventoryService(prisma as never);
        const cases = [
          ['2026-12-11', BATCH_ENTRY_MESSAGES.expirationExpired],
          ['2026-12-12', BATCH_ENTRY_MESSAGES.expirationToday],
          ['2027-02-30', BATCH_ENTRY_MESSAGES.expirationInvalid],
        ] as const;

        for (const [expirationDate, message] of cases) {
          await expect(service.registerBatchEntry({ ...entry, expirationDate }))
            .rejects.toMatchObject({ statusCode: 400, message });
        }
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(tx.batch.create).not.toHaveBeenCalled();
        expect(tx.product.update).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not create the batch nor touch stock when the product does not exist', async () => {
      const { prisma, tx } = createBatchMock();
      tx.product.findFirst.mockResolvedValue(null);
      const service = new InventoryService(prisma as never);

      await expect(service.registerBatchEntry(entry))
        .rejects.toMatchObject({ statusCode: 404, message: 'El producto seleccionado no existe' });
      expect(tx.batch.create).not.toHaveBeenCalled();
      expect(tx.product.update).not.toHaveBeenCalled();
    });
  });

  describe('updateProductMinimumStock (HU-03)', () => {
    const PRODUCT_ID = '123e4567-e89b-12d3-a456-426614174000';

    function createMinimumStockMock(initial: number | null) {
      const product = { id: PRODUCT_ID, minimumStock: initial };
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        product: {
          findFirst: vi.fn(async ({ where }: { where: { id: string; isActive: boolean } }) =>
            where.id === PRODUCT_ID && where.isActive
              ? { id: PRODUCT_ID, minimumStock: product.minimumStock }
              : null),
          update: vi.fn(async ({ where, data }: { where: { id: string }; data: { minimumStock: number } }) => {
            if (where.id !== PRODUCT_ID) throw { code: 'P2025' };
            product.minimumStock = data.minimumStock;
            return { id: PRODUCT_ID, minimumStock: product.minimumStock };
          }),
          findMany: vi.fn().mockResolvedValue([]),
        },
      };
      return { product, tx, prisma: { $transaction: vi.fn((callback) => callback(tx)) } };
    }

    it('configura por primera vez el stock mínimo en una transacción y solo ese campo', async () => {
      const { prisma, tx, product } = createMinimumStockMock(null);
      const service = new InventoryService(prisma as never);

      await expect(service.updateProductMinimumStock(PRODUCT_ID, 10)).resolves.toEqual({
        id: PRODUCT_ID, minimumStock: 10, isFirstConfiguration: true,
      });
      expect(tx.product.update).toHaveBeenCalledWith({
        where: { id: PRODUCT_ID },
        data: { minimumStock: 10 },
        select: { id: true, minimumStock: true },
      });
      expect(product.minimumStock).toBe(10);
    });

    it('actualiza el stock mínimo existente y acepta 0 como umbral', async () => {
      const { prisma, tx } = createMinimumStockMock(10);
      const service = new InventoryService(prisma as never);

      await expect(service.updateProductMinimumStock(PRODUCT_ID, '0')).resolves.toEqual({
        id: PRODUCT_ID, minimumStock: 0, isFirstConfiguration: false,
      });
      expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({ data: { minimumStock: 0 } }));
    });

    it.each([
      ['vacío', ''],
      ['letras', 'abc'],
      ['símbolos', '$10'],
      ['decimal', 2.5],
      ['negativo', -5],
    ])('rechaza el valor %s sin abrir transacción ni persistir', async (_caso, value) => {
      const { prisma, tx, product } = createMinimumStockMock(10);
      const service = new InventoryService(prisma as never);

      await expect(service.updateProductMinimumStock(PRODUCT_ID, value))
        .rejects.toMatchObject({ statusCode: 400 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.product.update).not.toHaveBeenCalled();
      expect(product.minimumStock).toBe(10);
    });

    it('responde 404 si el producto no existe o está inactivo', async () => {
      const { prisma, tx } = createMinimumStockMock(10);
      const service = new InventoryService(prisma as never);

      await expect(service.updateProductMinimumStock('123e4567-e89b-12d3-a456-426614174999', 5))
        .rejects.toMatchObject({ statusCode: 404, message: 'Producto no encontrado' });
      expect(tx.product.update).not.toHaveBeenCalled();
    });

    it('devuelve el stock mínimo en el listado y en el detalle del producto', async () => {
      const { prisma, tx } = createPrismaMock();
      const product = {
        id: 'product-1', code: 'PR-001', name: 'Producto', description: null,
        unitPrice: new Prisma.Decimal('25.50'), stock: 10, minimumStock: 5,
        category: { id: 'category-1', name: 'Alimentos' },
        brand: { id: 'brand-1', name: 'Dog Chow' }, createdAt: new Date('2026-01-01'), batches: [],
      };
      prisma.product.findMany.mockResolvedValue([product]);
      tx.product.findFirst.mockResolvedValue({ ...product, minimumStock: null });
      const service = new InventoryService(prisma as never);

      await expect(service.listProducts()).resolves.toMatchObject([{ id: 'product-1', minimumStock: 5 }]);
      await expect(service.getProduct('product-1')).resolves.toMatchObject({ id: 'product-1', minimumStock: null });
    });
  });

  describe('adjustBatchStock (HU-11)', () => {
    const BATCH_ID = '123e4567-e89b-42d3-a456-426614174001';
    const PRODUCT_ID = '123e4567-e89b-42d3-a456-426614174000';
    const USER_ID = '123e4567-e89b-42d3-a456-426614174002';

    function createAdjustmentMock({ batchQuantity = 20, productStock = 30 } = {}) {
      const state = { batchQuantity, productStock };
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        batch: {
          findUnique: vi.fn(async () => ({ id: BATCH_ID, productId: PRODUCT_ID, availableQuantity: state.batchQuantity })),
          updateMany: vi.fn(async ({ where, data }: {
            where: { id: string; availableQuantity: number };
            data: { availableQuantity: number };
          }) => {
            if (where.id !== BATCH_ID || where.availableQuantity !== state.batchQuantity) return { count: 0 };
            state.batchQuantity = data.availableQuantity;
            return { count: 1 };
          }),
        },
        product: {
          findUnique: vi.fn(async () => ({ id: PRODUCT_ID, stock: state.productStock })),
          findMany: vi.fn().mockResolvedValue([]),
          updateMany: vi.fn(async ({ where, data }: {
            where: { id: string; stock?: { gte: number } };
            data: { stock: { increment?: number; decrement?: number } };
          }) => {
            if (where.id !== PRODUCT_ID || (where.stock?.gte !== undefined && state.productStock < where.stock.gte)) {
              return { count: 0 };
            }
            state.productStock += data.stock.increment ?? -(data.stock.decrement ?? 0);
            return { count: 1 };
          }),
        },
        inventoryMovement: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'movement-1',
            occurredAt: new Date('2026-11-26T12:00:00.000Z'),
            ...data,
          })),
        },
      };
      const prisma = {
        $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      };
      return { prisma, tx, state };
    }

    it('decreases the batch and aggregate product stock and records a signed movement atomically', async () => {
      const { prisma, tx, state } = createAdjustmentMock();
      const service = new InventoryService(prisma as never);

      const result = await service.adjustBatchStock(BATCH_ID, {
        newQuantity: 18,
        reason: ' Diferencia detectada en conteo físico ',
      }, USER_ID);

      expect(state).toEqual({ batchQuantity: 18, productStock: 28 });
      expect(tx.batch.updateMany).toHaveBeenCalledWith({
        where: { id: BATCH_ID, availableQuantity: 20 },
        data: { availableQuantity: 18 },
      });
      expect(tx.product.updateMany).toHaveBeenCalledWith({
        where: { id: PRODUCT_ID, stock: { gte: 2 } },
        data: { stock: { decrement: 2 } },
      });
      expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
        data: {
          batchId: BATCH_ID,
          type: 'AJUSTE',
          quantity: -2,
          stockBefore: 20,
          stockAfter: 18,
          reason: 'Diferencia detectada en conteo físico',
          userId: USER_ID,
        },
      });
      expect(result).toMatchObject({ type: 'AJUSTE', quantity: -2, stockBefore: 20, stockAfter: 18, productStock: 28 });
    });

    it('increases aggregate stock when the physical count is higher', async () => {
      const { prisma, tx, state } = createAdjustmentMock({ batchQuantity: 18, productStock: 28 });
      const service = new InventoryService(prisma as never);

      const result = await service.adjustBatchStock(BATCH_ID, { newQuantity: '20', reason: 'Conteo físico' }, USER_ID);

      expect(state).toEqual({ batchQuantity: 20, productStock: 30 });
      expect(tx.product.updateMany).toHaveBeenCalledWith({
        where: { id: PRODUCT_ID },
        data: { stock: { increment: 2 } },
      });
      expect(result).toMatchObject({ quantity: 2, stockBefore: 18, stockAfter: 20, productStock: 30 });
    });

    it('allows a zero balance and records a no-op adjustment without changing product stock', async () => {
      const { prisma, tx, state } = createAdjustmentMock({ batchQuantity: 10, productStock: 10 });
      const service = new InventoryService(prisma as never);

      const result = await service.adjustBatchStock(BATCH_ID, { newQuantity: 0, reason: 'Conteo sin unidades' }, USER_ID);
      const noOp = await service.adjustBatchStock(BATCH_ID, { newQuantity: 0, reason: 'Confirmación de saldo' }, USER_ID);

      expect(result).toMatchObject({ quantity: -10, stockBefore: 10, stockAfter: 0, productStock: 0 });
      expect(noOp).toMatchObject({ quantity: 0, stockBefore: 0, stockAfter: 0, productStock: 0 });
      expect(state).toEqual({ batchQuantity: 0, productStock: 0 });
      expect(tx.product.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.inventoryMovement.create).toHaveBeenCalledTimes(2);
    });

    it('rejects invalid quantity or missing reason before opening a transaction', async () => {
      const { prisma, tx } = createAdjustmentMock();
      const service = new InventoryService(prisma as never);

      await expect(service.adjustBatchStock(BATCH_ID, { newQuantity: -3, reason: 'Conteo' }, USER_ID))
        .rejects.toMatchObject({ statusCode: 400, message: 'El saldo no puede ser negativo; ingresa un número entero mayor o igual a cero' });
      await expect(service.adjustBatchStock(BATCH_ID, { newQuantity: 18, reason: ' ' }, USER_ID))
        .rejects.toMatchObject({ statusCode: 400, message: 'Debe ingresar el motivo del ajuste' });
      await expect(service.adjustBatchStock(BATCH_ID, null, USER_ID)).rejects.toMatchObject({ statusCode: 400 });

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.batch.updateMany).not.toHaveBeenCalled();
      expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it('does not change stock or create history when the lot is missing or has changed concurrently', async () => {
      const missing = createAdjustmentMock();
      missing.tx.batch.findUnique.mockResolvedValue(null);
      const missingService = new InventoryService(missing.prisma as never);
      await expect(missingService.adjustBatchStock(BATCH_ID, { newQuantity: 18, reason: 'Conteo' }, USER_ID))
        .rejects.toMatchObject({ statusCode: 404, message: 'Lote no encontrado' });
      expect(missing.tx.inventoryMovement.create).not.toHaveBeenCalled();

      const stale = createAdjustmentMock();
      stale.tx.batch.updateMany.mockResolvedValue({ count: 0 });
      const staleService = new InventoryService(stale.prisma as never);
      await expect(staleService.adjustBatchStock(BATCH_ID, { newQuantity: 18, reason: 'Conteo' }, USER_ID))
        .rejects.toMatchObject({ statusCode: 409 });
      expect(stale.tx.product.updateMany).not.toHaveBeenCalled();
      expect(stale.tx.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it('rejects a decrease that would make the aggregate product stock negative', async () => {
      const { prisma, tx } = createAdjustmentMock({ batchQuantity: 5, productStock: 1 });
      const service = new InventoryService(prisma as never);

      await expect(service.adjustBatchStock(BATCH_ID, { newQuantity: 0, reason: 'Conteo' }, USER_ID))
        .rejects.toMatchObject({ statusCode: 400, message: 'El stock total del producto no permite aplicar esta disminución' });
      expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    });
  });

  describe('listBatchMovements (HU-11)', () => {
    it('returns lot movements newest-first with the responsible user name', async () => {
      const occurredAt = new Date('2026-11-26T12:00:00.000Z');
      const movement = {
        id: 'movement-1', batchId: 'batch-1', type: 'AJUSTE', quantity: -2,
        stockBefore: 20, stockAfter: 18, reason: 'Conteo físico', occurredAt, userId: 'user-1',
      };
      const batchFindUnique = vi.fn().mockResolvedValue({ id: 'batch-1' });
      const movementFindMany = vi.fn().mockResolvedValue([movement]);
      const userFindMany = vi.fn().mockResolvedValue([{
        id: 'user-1', person: { firstName: 'Ana', lastName: 'Pérez', email: 'ana@example.com' },
      }]);
      const service = new InventoryService({
        batch: { findUnique: batchFindUnique },
        inventoryMovement: { findMany: movementFindMany },
        user: { findMany: userFindMany },
      } as never);

      await expect(service.listBatchMovements('batch-1')).resolves.toEqual([{
        ...movement,
        occurredAt: occurredAt.toISOString(),
        userName: 'Ana Pérez',
      }]);
      expect(movementFindMany).toHaveBeenCalledWith({
        where: { batchId: 'batch-1' },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      });
      expect(userFindMany).toHaveBeenCalledWith({
        where: { id: { in: ['user-1'] } },
        select: { id: true, person: { select: { firstName: true, lastName: true, email: true } } },
      });
    });

    it('returns not found when the requested lot does not exist', async () => {
      const movementFindMany = vi.fn();
      const service = new InventoryService({
        batch: { findUnique: vi.fn().mockResolvedValue(null) },
        inventoryMovement: { findMany: movementFindMany },
      } as never);

      await expect(service.listBatchMovements('missing')).rejects.toMatchObject({ statusCode: 404 });
      expect(movementFindMany).not.toHaveBeenCalled();
    });
  });
});
