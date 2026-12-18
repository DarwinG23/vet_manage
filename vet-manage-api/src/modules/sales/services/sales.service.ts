import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ApiException } from '../../../common/errors/api-exception.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { sellableBatchWhere } from '../../inventory/services/sellable-stock.js';
import { isRetryableTransactionConflict, lockProductsForStockChange, MinimumStockAlertsService } from '../../notifications/services/minimum-stock-alerts.service.js';
import { validateSaleInput } from './sale-input.service.js';

const saleInclude = {
  details: { include: { product: true, batch: true, inventoryMovement: {
    include: { user: { select: { person: { select: { firstName: true, lastName: true } } } } },
  } } },
} satisfies Prisma.SaleInclude;

class StaleSaleStock extends Error {}

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: unknown, cashierId: string) {
    const validation = validateSaleInput(input);
    if (!validation.valid) throw ApiException.badRequest(validation.message);

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => this.confirm(tx, validation.items, cashierId), {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (!(error instanceof StaleSaleStock) &&
          !isRetryableTransactionConflict(error)) throw error;
      }
    }
    throw ApiException.conflict('El stock cambio durante la venta. Intenta confirmar nuevamente.');
  }

  private async confirm(tx: Prisma.TransactionClient, items: Array<{ productId: string; quantity: number }>, cashierId: string) {
      const eligible = sellableBatchWhere(new Date());
      const lines: Array<{
        productId: string;
        batchId: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        subtotal: Prisma.Decimal;
        stockBefore: number;
        stockAfter: number;
      }> = [];
      let total = new Prisma.Decimal(0);

      for (const requested of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
        await lockProductsForStockChange(tx, [requested.productId]);
        const product = await tx.product.findFirst({
          where: { id: requested.productId, isActive: true },
          include: { batches: { where: eligible, orderBy: [{ expirationDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] } },
        });
        if (!product) throw ApiException.notFound('Producto no encontrado');

        const sellable = product.batches.reduce((sum, batch) => sum + batch.availableQuantity, 0);
        if (sellable < requested.quantity) {
          throw ApiException.badRequest(`Stock insuficiente: solo hay ${sellable} unidades disponibles de ${product.name}`);
        }
        if (product.stock < requested.quantity) {
          throw ApiException.conflict(`El stock fisico de ${product.name} no coincide con las existencias vendibles`);
        }

        const unitPrice = new Prisma.Decimal(product.unitPrice);
        let remaining = requested.quantity;
        for (const batch of product.batches) {
          if (remaining === 0) break;
          const quantity = Math.min(remaining, batch.availableQuantity);
          const [updated] = await tx.batch.updateManyAndReturn({
            where: { ...eligible, id: batch.id, availableQuantity: batch.availableQuantity },
            data: { availableQuantity: { decrement: quantity } },
            select: { availableQuantity: true },
          });
          if (!updated) throw new StaleSaleStock();
          const subtotal = unitPrice.mul(quantity);
          lines.push({ productId: product.id, batchId: batch.id, quantity, unitPrice, subtotal,
            stockBefore: updated.availableQuantity + quantity, stockAfter: updated.availableQuantity });
          total = total.plus(subtotal);
          remaining -= quantity;
        }
        const updatedProduct = await tx.product.updateMany({
          where: { id: product.id, isActive: true, stock: { gte: requested.quantity } },
          data: { stock: { decrement: requested.quantity } },
        });
        if (updatedProduct.count !== 1) throw new StaleSaleStock();
      }

      const sale = await tx.sale.create({ data: { status: 'PAID', subtotal: total, discount: new Prisma.Decimal(0), total } });
      for (const line of lines) {
        await tx.saleDetail.create({ data: {
        saleId: sale.id,
        productId: line.productId,
        batchId: line.batchId,
        quantity: line.quantity,
        appliedUnitPrice: line.unitPrice,
        discountPercentage: new Prisma.Decimal(0),
        subtotal: line.subtotal,
          inventoryMovement: { create: {
        batchId: line.batchId,
        type: 'VENTA',
        quantity: line.quantity,
        stockBefore: line.stockBefore,
        stockAfter: line.stockAfter,
        reason: 'Venta registrada',
        userId: cashierId,
          } },
        } });
      }
      await MinimumStockAlertsService.evaluate(tx, [...new Set(lines.map(({ productId }) => productId))]);
      return this.serializeSale(await tx.sale.findUniqueOrThrow({
        where: { id: sale.id },
        include: saleInclude,
      }));
  }

  async list() {
    const sales = await this.prisma.sale.findMany({
      take: 50,
      orderBy: { occurredAt: 'desc' },
      include: saleInclude,
    });
    return sales.map((sale) => this.serializeSale(sale));
  }

  private serializeSale(sale: Prisma.SaleGetPayload<{ include: typeof saleInclude }>) {
    const cashier = sale.details.find((item) => item.inventoryMovement)?.inventoryMovement?.user.person;
    return {
      id: sale.id,
      total: sale.total.toString(),
      createdAt: sale.occurredAt.toISOString(),
      cashier: cashier ? `${cashier.firstName} ${cashier.lastName}` : 'No disponible',
      items: sale.details.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.product.name,
        batchCode: item.batch.code,
        quantity: item.quantity,
        unitPrice: item.appliedUnitPrice.toString(),
        subtotal: item.subtotal.toString(),
        stockBefore: item.inventoryMovement?.stockBefore ?? null,
        stockAfter: item.inventoryMovement?.stockAfter ?? null,
      })),
    };
  }
}
