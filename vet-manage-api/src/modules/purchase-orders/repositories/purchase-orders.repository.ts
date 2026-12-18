import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-exception.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import type { PurchaseOrderStatusFilter } from '../dtos/list-purchase-orders-query.dto.js';
import { PURCHASE_ORDER_MESSAGES as M } from '../services/purchase-order-input.js';
import { lockProductsForStockChange, MinimumStockAlertsService } from '../../notifications/services/minimum-stock-alerts.service.js';

const supplierSelection = { id: true, businessName: true, ruc: true } as const;

const orderSelection = {
  id: true,
  number: true,
  orderDate: true,
  status: true,
  total: true,
  supplier: { select: supplierSelection },
  items: {
    select: {
      id: true,
      quantity: true,
      receivedQuantity: true,
      unitPrice: true,
      subtotal: true,
      product: { select: { id: true, code: true, name: true } },
    },
    orderBy: { product: { name: 'asc' } },
  },
} as const satisfies Prisma.PurchaseOrderSelect;

// HU-28: datos mínimos de la orden para validar y registrar una recepción.
const receivableOrderSelection = {
  id: true,
  number: true,
  status: true,
  items: {
    select: {
      id: true,
      quantity: true,
      receivedQuantity: true,
      product: { select: { id: true, name: true, isActive: true } },
    },
  },
} as const satisfies Prisma.PurchaseOrderSelect;

const receiptSelection = {
  id: true,
  receivedAt: true,
  user: { select: { id: true, person: { select: { firstName: true, lastName: true } } } },
  items: {
    select: {
      id: true,
      quantity: true,
      batch: { select: { id: true, code: true, expirationDate: true } },
      purchaseOrderItem: {
        select: { id: true, product: { select: { id: true, code: true, name: true } } },
      },
    },
    orderBy: { purchaseOrderItem: { product: { name: 'asc' } } },
  },
} as const satisfies Prisma.PurchaseOrderReceiptSelect;

const summarySelection = {
  id: true,
  number: true,
  orderDate: true,
  status: true,
  total: true,
  supplier: { select: supplierSelection },
  _count: { select: { items: true } },
} as const satisfies Prisma.PurchaseOrderSelect;

export type PurchaseOrderRecord = Prisma.PurchaseOrderGetPayload<{ select: typeof orderSelection }>;
export type PurchaseOrderSummaryRecord = Prisma.PurchaseOrderGetPayload<{ select: typeof summarySelection }>;
export type ReceivableOrderRecord = Prisma.PurchaseOrderGetPayload<{
  select: typeof receivableOrderSelection;
}>;
export type PurchaseOrderReceiptRecord = Prisma.PurchaseOrderReceiptGetPayload<{
  select: typeof receiptSelection;
}>;

export type CreatePurchaseOrderData = {
  supplierId: string;
  total: string;
  items: { productId: string; quantity: number; unitPrice: string; subtotal: string }[];
};

export type ListPurchaseOrdersInput = {
  page: number;
  pageSize: number;
  supplierId?: string;
  status?: PurchaseOrderStatusFilter;
};

export type RegisterReceiptLine = {
  purchaseOrderItemId: string;
  quantity: number;
  batchCode: string;
  expirationDate: Date;
};

@Injectable()
export class PurchaseOrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findSupplier(id: string): Promise<{ id: string; isActive: boolean } | null> {
    return this.prisma.supplier.findUnique({ where: { id }, select: { id: true, isActive: true } });
  }

  async findActiveProductIds(ids: string[]): Promise<Set<string>> {
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
    return new Set(products.map(({ id }) => id));
  }

  // Crea la orden y sus productos en una sola operación. Solo escribe en las tablas
  // de órdenes: las existencias se actualizan al registrar la recepción, no aquí.
  create(data: CreatePurchaseOrderData): Promise<PurchaseOrderRecord> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize order creation with supplier deactivation and re-read the
      // active flag only after acquiring the shared row lock.
      const [supplier] = await tx.$queryRaw<Array<{ isActive: boolean }>>(
        Prisma.sql`SELECT "is_active" AS "isActive"
          FROM "suppliers"
          WHERE "id" = ${data.supplierId}::uuid
          FOR NO KEY UPDATE`,
      );
      if (!supplier) throw ApiException.notFound(M.supplierNotFound);
      if (!supplier.isActive) throw ApiException.conflict(M.supplierInactive);

      return tx.purchaseOrder.create({
        data: {
          supplierId: data.supplierId,
          status: 'PENDING',
          total: new Prisma.Decimal(data.total),
          items: {
            create: data.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: new Prisma.Decimal(item.unitPrice),
              subtotal: new Prisma.Decimal(item.subtotal),
            })),
          },
        },
        select: orderSelection,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  findById(id: string): Promise<PurchaseOrderRecord | null> {
    return this.prisma.purchaseOrder.findUnique({ where: { id }, select: orderSelection });
  }

  async findMany(query: ListPurchaseOrdersInput): Promise<{ orders: PurchaseOrderSummaryRecord[]; total: number }> {
    const where = {
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.status ? { status: query.status } : {}),
    } satisfies Prisma.PurchaseOrderWhereInput;

    const [orders, total] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.findMany({
        where,
        select: summarySelection,
        orderBy: { number: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return { orders, total };
  }

  // HU-28: orden con lo pendiente de cada producto para validar la recepción.
  findReceivableOrder(id: string): Promise<ReceivableOrderRecord | null> {
    return this.prisma.purchaseOrder.findUnique({ where: { id }, select: receivableOrderSelection });
  }

  // HU-28: registra la recepción completa en una transacción: lote, existencias,
  // movimiento de entrada, cantidades recibidas y estado de la orden se confirman juntos.
  async registerReceipt(
    orderId: string,
    userId: string,
    orderCode: string,
    lines: RegisterReceiptLine[],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "purchase_orders" WHERE "id" = ${orderId}::uuid FOR UPDATE
      `);
      const initialOrder = await tx.purchaseOrder.findUnique({
        where: { id: orderId },
        select: receivableOrderSelection,
      });
      if (!initialOrder) throw ApiException.notFound('Orden de compra no encontrada');

      await lockProductsForStockChange(tx, initialOrder.items.map(({ product }) => product.id));

      const order = await tx.purchaseOrder.findUnique({
        where: { id: orderId },
        select: receivableOrderSelection,
      });
      if (!order) throw ApiException.notFound('Orden de compra no encontrada');
      if (order.status === 'RECEIVED') throw ApiException.conflict('La orden de compra ya fue recibida');
      if (order.status !== 'PENDING' && order.status !== 'PARTIALLY_RECEIVED') {
        throw ApiException.conflict('La orden de compra no admite recepciones en su estado actual');
      }

      const receipt = await tx.purchaseOrderReceipt.create({
        data: { purchaseOrderId: orderId, userId },
        select: { id: true },
      });

      for (const line of lines) {
        const item = order.items.find(({ id }) => id === line.purchaseOrderItemId);
        if (!item) throw ApiException.badRequest('El producto no pertenece a la orden');
        if (!item.product.isActive) {
          throw ApiException.conflict(`El producto ${item.product.name} está inactivo y no se puede recibir`);
        }

        // El UPDATE condicional evita que dos recepciones simultáneas superen lo pendiente.
        const updatedItem = await tx.purchaseOrderItem.updateMany({
          where: {
            id: item.id,
            receivedQuantity: { lte: item.quantity - line.quantity },
          },
          data: { receivedQuantity: { increment: line.quantity } },
        });
        if (updatedItem.count !== 1) {
          throw ApiException.conflict(
            'La cantidad pendiente cambió mientras se procesaba la recepción. Actualiza e inténtalo de nuevo.',
          );
        }

        const batch = await tx.batch.create({
          data: {
            productId: item.product.id,
            code: line.batchCode,
            expirationDate: line.expirationDate,
            initialQuantity: line.quantity,
            availableQuantity: line.quantity,
          },
          select: { id: true, code: true },
        });

        await tx.product.update({
          where: { id: item.product.id },
          data: { stock: { increment: line.quantity } },
          select: { id: true },
        });

        const receiptItem = await tx.purchaseOrderReceiptItem.create({
          data: {
            receiptId: receipt.id,
            purchaseOrderItemId: item.id,
            batchId: batch.id,
            quantity: line.quantity,
          },
          select: { id: true },
        });

        await tx.inventoryMovement.create({
          data: {
            batchId: batch.id,
            type: 'ENTRADA',
            quantity: line.quantity,
            stockBefore: 0,
            stockAfter: line.quantity,
            reason: `Recepción de la orden de compra ${orderCode}`,
            observation: `Lote ${batch.code}`,
            userId,
            purchaseOrderReceiptItemId: receiptItem.id,
          },
          select: { id: true },
        });
      }

      const items = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: orderId },
        select: { quantity: true, receivedQuantity: true },
      });
      const status = items.every(({ quantity, receivedQuantity }) => receivedQuantity >= quantity)
        ? 'RECEIVED'
        : 'PARTIALLY_RECEIVED';
      await tx.purchaseOrder.update({ where: { id: orderId }, data: { status }, select: { id: true } });
      await MinimumStockAlertsService.evaluate(tx, [...new Set(lines.map(({ purchaseOrderItemId }) =>
        order.items.find(({ id }) => id === purchaseOrderItemId)!.product.id))]);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  // HU-28: historial de recepciones de la orden para conservar la trazabilidad.
  findReceipts(orderId: string): Promise<PurchaseOrderReceiptRecord[]> {
    return this.prisma.purchaseOrderReceipt.findMany({
      where: { purchaseOrderId: orderId },
      select: receiptSelection,
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    });
  }

  // Integración pedida por HU-26 para bloquear la desactivación de proveedores con órdenes pendientes.
  // Una orden parcialmente recibida sigue teniendo cantidades por recibir.
  async hasPendingOrders(supplierId: string, tx?: Prisma.TransactionClient): Promise<boolean> {
    const where = {
      supplierId,
      status: { in: ['PENDING', 'PARTIALLY_RECEIVED'] },
    } satisfies Prisma.PurchaseOrderWhereInput;
    const count = tx
      ? await tx.purchaseOrder.count({ where })
      : await this.prisma.purchaseOrder.count({ where });
    return count > 0;
  }
}
