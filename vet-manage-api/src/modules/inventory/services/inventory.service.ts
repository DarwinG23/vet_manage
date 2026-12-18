import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ApiException } from '../../../common/errors/api-exception.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { CreateCatalogItemDto } from '../dtos/create-catalog-item.dto.js';
import { CatalogReferenceDto } from '../dtos/catalog-reference.dto.js';
import { CreateProductDto } from '../dtos/create-product.dto.js';
import { UpdateProductDto } from '../dtos/update-product.dto.js';
import { RegisterBatchEntryDto } from '../dtos/register-batch-entry.dto.js';
import { validateBatchEntryInput } from './batch-entry-input.service.js';
import { validateBatchStockAdjustmentInput } from './batch-stock-adjustment-input.service.js';
import { validateCategoryVatRate } from './category-vat-input.service.js';
import type { ListProductsQueryDto } from '../dtos/list-products-query.dto.js';
import { findExpirationAlerts, getExpirationAlertCutoff, isExpirationDateExpired } from './expiration-alerts.service.js';
import { validateMinimumStockInput } from './minimum-stock-input.service.js';
import { validateProductInput } from './product-input.service.js';
import { sellableBatchWhere } from './sellable-stock.js';
import { lockProductsForStockChange, MinimumStockAlertsService } from '../../notifications/services/minimum-stock-alerts.service.js';

function contieneLiteral(valor: string) {
  // Escapa los comodines de LIKE para buscar el texto literal en PostgreSQL.
  return { contains: valor.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
}

function filtroPrecio(valor: string) {
  const precio = new Prisma.Decimal(valor);
  return valor.includes('.') ? precio : { gte: precio, lt: precio.plus(1) };
}

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);
  constructor(private readonly prisma: PrismaService) {}

  async listCategories() {
    const categories = await this.prisma.category.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
    return categories.map((category) => this.serializeCategoryVat(category));
  }

  createCategory(input: CreateCatalogItemDto) {
    return this.createCatalogItem('category', input);
  }

  updateCategory(id: string, input: CreateCatalogItemDto) {
    return this.updateCatalogItem('category', id, input);
  }

  async updateCategoryVat(id: string, value: unknown) {
    const validationError = validateCategoryVatRate(value);
    if (validationError) throw ApiException.badRequest(validationError);

    const vatRate = new Prisma.Decimal(value as string);

    const category = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.category.updateMany({
        where: { id, isActive: true },
        data: { vatRate },
      });
      if (updated.count !== 1) throw ApiException.notFound('Categoría no encontrada');

      const updatedCategory = await tx.category.findUnique({ where: { id } });
      if (!updatedCategory || !updatedCategory.isActive) throw ApiException.notFound('Categoría no encontrada');
      return updatedCategory;
    });

    return this.serializeCategoryVat(category);
  }

  listBrands() {
    return this.prisma.marca.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  createBrand(input: CreateCatalogItemDto) {
    return this.createCatalogItem('brand', input);
  }

  updateBrand(id: string, input: CreateCatalogItemDto) {
    return this.updateCatalogItem('brand', id, input);
  }

  async listProducts({
    search,
    name,
    categoryId,
    brandId,
    brandName,
    batchCode,
    unitPrice,
  }: ListProductsQueryDto = {}) {
    const busquedaNormalizada = search?.trim();
    const nombreNormalizado = name?.trim();
    const marcaNormalizada = brandName?.trim();
    const loteNormalizado = batchCode?.trim();
    const filtros: Prisma.ProductWhereInput = { isActive: true };

    if (busquedaNormalizada) {
      const texto = contieneLiteral(busquedaNormalizada);
      filtros.OR = [
        { code: texto },
        { name: texto },
        { category: { name: texto } },
        { brand: { name: texto } },
        { batches: { some: { code: { equals: busquedaNormalizada, mode: 'insensitive' } } } },
      ];
      if (/^\d{1,10}(?:\.\d{1,2})?$/.test(busquedaNormalizada)) {
        filtros.OR.push({ unitPrice: filtroPrecio(busquedaNormalizada) });
      }
    }
    if (nombreNormalizado) {
      filtros.name = contieneLiteral(nombreNormalizado);
    }
    if (categoryId !== undefined) {
      filtros.categoryId = categoryId;
    }
    if (brandId !== undefined) {
      filtros.brandId = brandId;
    }
    if (marcaNormalizada) {
      filtros.brand = { name: contieneLiteral(marcaNormalizada) };
    }
    if (loteNormalizado) {
      filtros.batches = { some: { code: { equals: loteNormalizado, mode: 'insensitive' } } };
    }
    if (unitPrice !== undefined) {
      filtros.unitPrice = filtroPrecio(unitPrice);
    }

    const productos = await this.prisma.product.findMany({
      where: filtros,
      include: {
        category: true,
        brand: true,
        batches: {
          where: sellableBatchWhere(new Date()),
          select: { availableQuantity: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return productos.map(({ batches, ...producto }) => this.serializeProduct({
      ...producto,
      sellableStock: batches.reduce((total, batch) => total + batch.availableQuantity, 0),
    }));
  }

  // HU-04: Product.stock es la existencia total que expone HU-20 y que los
  // movimientos mantienen sincronizada con los lotes. NULL significa que HU-03
  // aún no configuró un umbral, por lo que ese producto no genera alertas.
  async listLowStockAlerts() {
    const products = await this.prisma.product.findMany({
      where: { isActive: true, minimumStock: { not: null } },
      select: { id: true, code: true, name: true, stock: true, minimumStock: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });

    const seenProductIds = new Set<string>();
    return products.flatMap((product) => {
      if (product.minimumStock === null || product.stock > product.minimumStock || seenProductIds.has(product.id)) {
        return [];
      }

      seenProductIds.add(product.id);
      return [{
        id: product.id,
        code: product.code,
        name: product.name,
        availableStock: product.stock,
        minimumStock: product.minimumStock,
      }];
    });
  }

  reconcileMinimumStockAlerts() {
    return MinimumStockAlertsService.reconcile(this.prisma);
  }

  async listExpirationAlerts(referenceDate = new Date()) {
    const batches = await this.prisma.batch.findMany({
      where: {
        availableQuantity: { gt: 0 },
        expirationDate: { lte: getExpirationAlertCutoff(referenceDate) },
      },
      include: { product: { select: { name: true } } },
      orderBy: [{ expirationDate: 'asc' }, { code: 'asc' }],
    });

    return findExpirationAlerts(batches.map((batch) => ({
      lotId: batch.id,
      productName: batch.product.name,
      lotCode: batch.code,
      expirationDate: batch.expirationDate,
      availableQuantity: batch.availableQuantity,
    })), referenceDate);
  }

  async getBatch(id: string) {
    try {
      const batch = await this.prisma.batch.findUnique({
        where: { id },
        include: { product: { select: { id: true, code: true, name: true, stock: true } } },
      });
      if (!batch) throw ApiException.notFound('Lote no encontrado');

      return {
        id: batch.id,
        productId: batch.productId,
        code: batch.code,
        expirationDate: batch.expirationDate.toISOString().slice(0, 10),
        initialQuantity: batch.initialQuantity,
        availableQuantity: batch.availableQuantity,
        product: batch.product,
      };
    } catch (error) {
      if (this.isNotFoundError(error)) throw ApiException.notFound('Lote no encontrado');
      throw error;
    }
  }

  // HU-11: fija el nuevo saldo del lote y refleja la diferencia en el total del producto.
  // El movimiento y ambas existencias se guardan juntos para no dejar saldos parciales.
  async adjustBatchStock(id: string, input: unknown, userId: string) {
    const validation = validateBatchStockAdjustmentInput(input);
    if (!validation.valid) {
      const messages = Object.values(validation.errors);
      throw ApiException.badRequest(
        messages.length === 1 ? messages[0] : 'Revisa los datos del ajuste de existencias',
        messages,
      );
    }

    const { newQuantity, reason } = validation.value;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const batchReference = await tx.batch.findUnique({
          where: { id },
          select: { id: true, productId: true },
        });
        if (!batchReference) throw ApiException.notFound('Lote no encontrado');

        await lockProductsForStockChange(tx, [batchReference.productId]);

        const batch = await tx.batch.findUnique({
          where: { id },
          select: { id: true, productId: true, availableQuantity: true },
        });
        if (!batch) throw ApiException.notFound('Lote no encontrado');

        const product = await tx.product.findUnique({
          where: { id: batch.productId },
          select: { id: true, stock: true },
        });
        if (!product) throw ApiException.notFound('Producto del lote no encontrado');

        const stockBefore = batch.availableQuantity;
        const difference = newQuantity - stockBefore;
        const updatedBatch = await tx.batch.updateMany({
          where: { id, availableQuantity: stockBefore },
          data: { availableQuantity: newQuantity },
        });
        if (updatedBatch.count !== 1) {
          throw ApiException.conflict('El saldo del lote cambió mientras se procesaba el ajuste. Actualiza e inténtalo de nuevo.');
        }

        if (difference < 0) {
          const updatedProduct = await tx.product.updateMany({
            where: { id: product.id, stock: { gte: -difference } },
            data: { stock: { decrement: -difference } },
          });
          if (updatedProduct.count !== 1) {
            throw ApiException.badRequest('El stock total del producto no permite aplicar esta disminución');
          }
        } else if (difference > 0) {
          const updatedProduct = await tx.product.updateMany({
            where: { id: product.id },
            data: { stock: { increment: difference } },
          });
          if (updatedProduct.count !== 1) throw ApiException.notFound('Producto del lote no encontrado');
        }

        const movement = await tx.inventoryMovement.create({
          data: {
            batchId: id,
            type: 'AJUSTE',
            quantity: difference,
            stockBefore,
            stockAfter: newQuantity,
            reason,
            userId,
          },
        });
        const updatedProduct = await tx.product.findUnique({ where: { id: product.id }, select: { stock: true } });
        await MinimumStockAlertsService.evaluate(tx, [product.id]);

        return {
          id: movement.id,
          batchId: movement.batchId,
          type: movement.type,
          quantity: movement.quantity,
          stockBefore: movement.stockBefore,
          stockAfter: movement.stockAfter,
          reason: movement.reason,
          occurredAt: movement.occurredAt.toISOString(),
          userId: movement.userId,
          productStock: updatedProduct?.stock ?? product.stock + difference,
        };
      });
    } catch (error) {
      if (error instanceof ApiException) throw error;
      if (this.isNotFoundError(error)) throw ApiException.notFound('Lote no encontrado');
      throw error;
    }
  }

  async listBatchMovements(id: string) {
    try {
      const batch = await this.prisma.batch.findUnique({ where: { id }, select: { id: true } });
      if (!batch) throw ApiException.notFound('Lote no encontrado');

      const movements = await this.prisma.inventoryMovement.findMany({
        where: { batchId: id },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      });
      const userIds = [...new Set(movements.map(({ userId }) => userId))];
      const users = userIds.length === 0 ? [] : await this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, person: { select: { firstName: true, lastName: true, email: true } } },
      });
      const usersById = new Map(users.map((user) => [user.id, user]));

      return movements.map((movement) => {
        const person = usersById.get(movement.userId)?.person;
        const fullName = person ? `${person.firstName} ${person.lastName}`.trim() : '';
        return {
          id: movement.id,
          batchId: movement.batchId,
          type: movement.type,
          quantity: movement.quantity,
          stockBefore: movement.stockBefore,
          stockAfter: movement.stockAfter,
          reason: movement.reason,
          occurredAt: movement.occurredAt.toISOString(),
          userId: movement.userId,
          userName: fullName || person?.email || 'Usuario no disponible',
        };
      });
    } catch (error) {
      if (error instanceof ApiException) throw error;
      if (this.isNotFoundError(error)) throw ApiException.notFound('Lote no encontrado');
      throw error;
    }
  }

  async updateBatchExpiration(id: string, value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw ApiException.badRequest('La fecha de caducidad no es válida');
    }

    const [year, month, day] = value.split('-').map(Number);
    const expirationDate = new Date(Date.UTC(year, month - 1, day));
    if (expirationDate.toISOString().slice(0, 10) !== value) {
      throw ApiException.badRequest('La fecha de caducidad no es válida');
    }

    try {
      const batch = await this.prisma.batch.update({
        where: { id },
        data: { expirationDate },
        select: { id: true, expirationDate: true },
      });

      return { lotId: batch.id, expirationDate: batch.expirationDate.toISOString().slice(0, 10) };
    } catch (error) {
      if (this.isNotFoundError(error)) throw ApiException.notFound('Lote no encontrado');
      throw error;
    }
  }

  async getProduct(id: string) {
    try {
      const referenceDate = new Date();
      const product = await this.prisma.$transaction(
        (tx) => tx.product.findFirst({
          where: { id, isActive: true },
          include: {
            category: true,
            brand: true,
            batches: {
              select: { id: true, code: true, expirationDate: true, availableQuantity: true },
              orderBy: [{ expirationDate: 'asc' }, { code: 'asc' }],
            },
          },
        }),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
      if (!product) throw ApiException.notFound('Producto no encontrado');
      return this.serializeProduct({
        ...product,
        batches: product.batches.map((batch) => ({
          ...batch,
          expirationDate: batch.expirationDate.toISOString().slice(0, 10),
          expirationStatus: isExpirationDateExpired(batch.expirationDate, referenceDate) ? 'EXPIRED' as const : 'NOT_EXPIRED' as const,
        })),
      });
    } catch (error) {
      if (this.isNotFoundError(error)) throw ApiException.notFound('Producto no encontrado');
      throw error;
    }
  }

  async createProduct(input: CreateProductDto) {
    const validation = validateProductInput({
      name: input.name,
      description: input.description,
      unitPrice: input.unitPrice,
      category: input.category,
      brand: input.brand,
    });
    const minimumStockValidation = input.minimumStock === undefined
      ? undefined
      : validateMinimumStockInput(input.minimumStock);
    const validationErrors = [
      ...Object.values(validation.errors),
      ...(minimumStockValidation && !minimumStockValidation.valid ? [minimumStockValidation.error] : []),
    ];
    if (!validation.valid || (minimumStockValidation && !minimumStockValidation.valid)) {
      const onlySpecificValidationError = validationErrors.length === 1
        && (validation.errors.unitPrice !== undefined || minimumStockValidation?.valid === false);
      throw ApiException.badRequest(
        onlySpecificValidationError ? validationErrors[0] : 'Revisa los campos del producto',
        validationErrors,
      );
    }

    try {
      const product = await this.prisma.$transaction(async (tx) => {
        const categoryId = await this.resolveCatalogReference(tx, 'category', input.category);
        const brandId = await this.resolveCatalogReference(tx, 'brand', input.brand);
        const code = await this.generateProductCode(tx);

        const created = await tx.product.create({
          data: {
            code,
            name: input.name.trim(),
            description: input.description?.trim() || null,
            unitPrice: new Prisma.Decimal(input.unitPrice),
            ...(minimumStockValidation?.valid ? { minimumStock: minimumStockValidation.value } : {}),
            categoryId,
            brandId,
          },
          include: { category: true, brand: true },
        });
        if (minimumStockValidation?.valid) await MinimumStockAlertsService.evaluate(tx, [created.id]);
        return created;
      });

      return this.serializeProduct(product);
    } catch (error) {
      if (error instanceof ApiException) throw error;
      if (this.isUniqueConstraintError(error, ['products_code_key', 'code'])) {
        throw ApiException.conflict('El código del producto ya está registrado');
      }

      if (this.isUniqueConstraintError(error, ['categories_name_key', 'name'])) {
        throw ApiException.conflict('La categoría ya está registrada');
      }

      if (this.isUniqueConstraintError(error, ['brands_name_key', 'name'])) {
        throw ApiException.conflict('La marca ya está registrada');
      }

      this.logger.error('No se pudo registrar el producto', error);
      throw error;
    }
  }

  async updateProduct(id: string, input: UpdateProductDto) {
    if (!input.expectedUpdatedAt) {
      throw ApiException.badRequest('La versión del producto es obligatoria');
    }

    const validation = validateProductInput(input);
    const minimumStockValidation = input.minimumStock === undefined
      ? undefined
      : validateMinimumStockInput(input.minimumStock);
    const errors = [
      ...Object.values(validation.errors),
      ...(minimumStockValidation && !minimumStockValidation.valid ? [minimumStockValidation.error] : []),
    ];
    if (!validation.valid || (minimumStockValidation && !minimumStockValidation.valid)) {
      const onlySpecificValidationError = errors.length === 1
        && (validation.errors.unitPrice !== undefined || minimumStockValidation?.valid === false);
      const message = onlySpecificValidationError ? errors[0] : 'Revisa los campos del producto';
      throw ApiException.badRequest(message, errors);
    }

    try {
      const product = await this.prisma.$transaction(async (tx) => {
        const categoryId = await this.resolveCatalogReference(tx, 'category', input.category);
        const brandId = await this.resolveCatalogReference(tx, 'brand', input.brand);

        const updated = await tx.product.update({
          where: { id, updatedAt: input.expectedUpdatedAt },
          data: {
            name: input.name.trim(),
            description: input.description?.trim() || null,
            unitPrice: new Prisma.Decimal(input.unitPrice),
            ...(minimumStockValidation?.valid ? { minimumStock: minimumStockValidation.value } : {}),
            categoryId,
            brandId,
          },
          include: { category: true, brand: true },
        });
        if (minimumStockValidation?.valid) await MinimumStockAlertsService.evaluate(tx, [id]);
        return updated;
      });

      return this.serializeProduct(product);
    } catch (error) {
      if (error instanceof ApiException) throw error;
      if (this.isNotFoundError(error)) {
        if (this.isRecordNotFoundError(error)) {
          const existing = await this.prisma.product.findUnique({ where: { id }, select: { id: true } });
          if (existing) throw ApiException.conflict('El producto cambió desde que lo abriste. Recarga la página antes de guardar.');
        }
        throw ApiException.notFound('Producto no encontrado');
      }
      if (this.isUniqueConstraintError(error, ['products_code_key', 'code'])) {
        throw ApiException.conflict('El código del producto ya está registrado');
      }
      if (this.isUniqueConstraintError(error, ['categories_name_key', 'name'])) {
        throw ApiException.conflict('La categoría ya está registrada');
      }
      if (this.isUniqueConstraintError(error, ['brands_name_key', 'name'])) {
        throw ApiException.conflict('La marca ya está registrada');
      }
      this.logger.error('No se pudo actualizar el producto', error);
      throw error;
    }
  }

  // HU-03: configura o actualiza solo el stock mínimo del producto.
  async updateProductMinimumStock(id: string, value: unknown) {
    const validation = validateMinimumStockInput(value);
    if (!validation.valid) {
      throw ApiException.badRequest(validation.error);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingProduct = await tx.product.findFirst({
          where: { id, isActive: true },
          select: { id: true, minimumStock: true },
        });
        if (!existingProduct) throw ApiException.notFound('Producto no encontrado');

        await lockProductsForStockChange(tx, [id]);
        const product = await tx.product.findFirst({
          where: { id, isActive: true },
          select: { id: true, minimumStock: true },
        });
        if (!product) throw ApiException.notFound('Producto no encontrado');

        const updated = await tx.product.update({
          where: { id },
          data: { minimumStock: validation.value },
          select: { id: true, minimumStock: true },
        });

        await MinimumStockAlertsService.evaluate(tx, [id]);

        return { ...updated, isFirstConfiguration: product.minimumStock === null };
      });
    } catch (error) {
      if (error instanceof ApiException) throw error;
      if (this.isNotFoundError(error)) throw ApiException.notFound('Producto no encontrado');
      throw error;
    }
  }

  // HU-02: registra el lote y suma su cantidad al stock en una sola transacción.
  // Si algo falla, no se crea el lote ni cambian las existencias.
  async registerBatchEntry(input: RegisterBatchEntryDto) {
    const validation = validateBatchEntryInput(input);
    if (!validation.valid) {
      const messages = Object.values(validation.errors);
      throw ApiException.badRequest(
        messages.length === 1 ? messages[0] : 'Revisa los datos de la entrada de lote',
        messages,
      );
    }

    const { productId, code, expirationDate, initialQuantity } = validation.value;
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, isActive: true }, select: { id: true } });
      if (!product) throw ApiException.notFound('El producto seleccionado no existe');

      await lockProductsForStockChange(tx, [productId]);
      const currentProduct = await tx.product.findFirst({ where: { id: productId, isActive: true }, select: { id: true } });
      if (!currentProduct) throw ApiException.notFound('El producto seleccionado no existe');

      const batch = await tx.batch.create({
        data: { productId, code, expirationDate, initialQuantity, availableQuantity: initialQuantity },
      });
      const updated = await tx.product.update({
        where: { id: productId },
        data: { stock: { increment: initialQuantity } },
        select: { id: true, code: true, name: true, stock: true },
      });

      await MinimumStockAlertsService.evaluate(tx, [productId]);

      return {
        batch: { ...batch, expirationDate: batch.expirationDate.toISOString().slice(0, 10) },
        product: updated,
      };
    });
  }

  private async generateProductCode(tx: Prisma.TransactionClient): Promise<string> {
    const [generated] = await tx.$queryRaw<Array<{ code: string }>>`
      SELECT 'PR-' || LPAD(
        next_code.value::text,
        GREATEST(3, LENGTH(next_code.value::text)),
        '0'
      ) AS code
      FROM (SELECT nextval('"product_code_seq"'::regclass) AS value) AS next_code
    `;

    if (!generated || !/^PR-\d{3,}$/.test(generated.code)) {
      throw new Error('La secuencia no devolvió un código de producto válido');
    }

    return generated.code;
  }

  private async createCatalogItem(type: 'category' | 'brand', input: CreateCatalogItemDto) {
    const data = this.normalizeCatalogItem(type, input);
    try {
      return type === 'category'
        ? await this.prisma.category.create({ data })
        : await this.prisma.marca.create({ data });
    } catch (error) {
      if (this.isUniqueConstraintError(error, [`${type === 'category' ? 'categories' : 'brands'}_name_key`, 'name'])) {
        throw ApiException.conflict(`${type === 'category' ? 'La categoría' : 'La marca'} ya está registrada`);
      }

      throw error;
    }
  }

  private async updateCatalogItem(type: 'category' | 'brand', id: string, input: CreateCatalogItemDto) {
    const data = this.normalizeCatalogItem(type, input);

    let existing;
    try {
      existing = type === 'category'
        ? await this.prisma.category.findUnique({ where: { id } })
        : await this.prisma.marca.findUnique({ where: { id } });
    } catch (error) {
      if (this.isNotFoundError(error)) throw ApiException.notFound(`${type === 'category' ? 'Categoría' : 'Marca'} no encontrada`);
      throw error;
    }
    if (!existing || !existing.isActive) {
      throw ApiException.notFound(`${type === 'category' ? 'Categoría' : 'Marca'} no encontrada`);
    }

    try {
      return type === 'category'
        ? await this.prisma.category.update({ where: { id }, data })
        : await this.prisma.marca.update({ where: { id }, data });
    } catch (error) {
      if (this.isUniqueConstraintError(error, [`${type === 'category' ? 'categories' : 'brands'}_name_key`, 'name'])) {
        throw ApiException.conflict(`${type === 'category' ? 'La categoría' : 'La marca'} ya está registrada`);
      }
      throw error;
    }
  }

  private normalizeCatalogItem(type: 'category' | 'brand', input: CreateCatalogItemDto) {
    const label = type === 'category' ? 'categoría' : 'marca';
    const name = input.name.trim();
    const description = input.description?.trim() ?? '';
    if (!name) throw ApiException.badRequest(`El nombre de la ${label} es obligatorio`);
    if (name.length < 2) throw ApiException.badRequest(`El nombre de la ${label} debe contener al menos 2 caracteres`);
    if (name.length > 100) throw ApiException.badRequest(`El nombre de la ${label} no puede superar los 100 caracteres`);
    if (description.length > 500) {
      throw ApiException.badRequest('La descripción no puede superar los 500 caracteres');
    }
    return { name, description: description || null };
  }

  private async resolveCatalogReference(
    tx: Prisma.TransactionClient,
    type: 'category' | 'brand',
    reference: CatalogReferenceDto,
  ) {
    const item = type === 'category'
      ? await tx.category.findFirst({ where: { id: reference.id, isActive: true } })
      : await tx.marca.findFirst({ where: { id: reference.id, isActive: true } });
    if (!item) throw ApiException.badRequest(`La ${type === 'category' ? 'categoría' : 'marca'} seleccionada no existe`);
    return item.id;
  }

  private isUniqueConstraintError(error: unknown, targets: string[]) {
    if (!error || typeof error !== 'object') return false;
    const knownError = error as {
      code?: unknown;
      originalCode?: unknown;
      message?: unknown;
      constraint?: unknown;
      meta?: { target?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown; constraint?: unknown } } };
      cause?: unknown;
    };
    const cause = knownError.cause && typeof knownError.cause === 'object'
      ? knownError.cause as { originalCode?: unknown; constraint?: unknown }
      : undefined;
    const driverCause = knownError.meta?.driverAdapterError?.cause;
    const code = knownError.code ?? knownError.originalCode ?? cause?.originalCode ?? driverCause?.originalCode;
    if (code !== 'P2002' && code !== '23505') return false;
    const constraintTarget = knownError.meta?.target
      ?? knownError.constraint
      ?? cause?.constraint
      ?? driverCause?.constraint;
    const targetText = typeof constraintTarget === 'object' && constraintTarget !== null && 'index' in constraintTarget
      ? String(constraintTarget.index)
      : Array.isArray(constraintTarget) ? constraintTarget.join('_') : typeof constraintTarget === 'string' ? constraintTarget : '';
    return targets.some((target) => targetText === target || targetText.includes(target));
  }

  private isNotFoundError(error: unknown) {
    if (!error || typeof error !== 'object') return false;
    const knownError = error as {
      code?: unknown;
      originalCode?: unknown;
      message?: unknown;
      cause?: { code?: unknown; originalCode?: unknown };
      meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
    };
    const errorText = typeof knownError.message === 'string' ? knownError.message.toLowerCase() : '';
    return [knownError.code, knownError.originalCode, knownError.cause?.code,
      knownError.cause?.originalCode, knownError.meta?.driverAdapterError?.cause?.originalCode]
      .some((code) => code === 'P2025' || code === 'P2023')
      || errorText.includes('invalid input syntax for type uuid')
      || errorText.includes('invalid value for argument');
  }

  private isRecordNotFoundError(error: unknown) {
    if (typeof error !== 'object' || error === null) return false;
    const knownError = error as {
      code?: unknown;
      originalCode?: unknown;
      cause?: { code?: unknown; originalCode?: unknown };
      meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
    };
    return [knownError.code, knownError.originalCode, knownError.cause?.code,
      knownError.cause?.originalCode, knownError.meta?.driverAdapterError?.cause?.originalCode]
      .some((code) => code === 'P2025');
  }

  private serializeProduct<T extends { unitPrice: Prisma.Decimal }>(product: T): Omit<T, 'unitPrice'> & { unitPrice: string } {
    return {
      ...product,
      unitPrice: product.unitPrice.toString(),
    };
  }

  private serializeCategoryVat<T extends { vatRate: Prisma.Decimal | null }>(category: T): Omit<T, 'vatRate'> & { vatRate: string | null } {
    return {
      ...category,
      vatRate: category.vatRate?.toString() ?? null,
    };
  }
}
