import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-exception.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { CreatePurchaseOrderDto } from '../dtos/create-purchase-order.dto.js';
import type { ListPurchaseOrdersQueryDto } from '../dtos/list-purchase-orders-query.dto.js';
import type {
  PurchaseOrderListResponseDto,
  PurchaseOrderReceiptResponseDto,
  PurchaseOrderResponseDto,
  PurchaseOrderSummaryDto,
} from '../dtos/purchase-order-response.dto.js';
import type { RegisterPurchaseOrderReceiptDto } from '../dtos/register-purchase-order-receipt.dto.js';
import {
  PurchaseOrdersRepository,
  type PurchaseOrderReceiptRecord,
  type PurchaseOrderRecord,
  type PurchaseOrderSummaryRecord,
} from '../repositories/purchase-orders.repository.js';
import {
  PURCHASE_ORDER_MESSAGES as M,
  centsToDecimalString,
  formatPurchaseOrderCode,
  validatePurchaseOrderInput,
} from './purchase-order-input.js';
import {
  PURCHASE_ORDER_RECEIPT_MESSAGES as RM,
  validatePurchaseOrderReceiptInput,
} from './purchase-order-receipt-input.js';

@Injectable()
export class PurchaseOrdersService {
  constructor(private readonly repository: PurchaseOrdersRepository) {}

  // HU-27: crea la orden en estado «Pendiente» con número único, fecha y total calculado.
  async create(input: CreatePurchaseOrderDto): Promise<PurchaseOrderResponseDto> {
    const validation = validatePurchaseOrderInput(input);
    if (!validation.valid) throw this.invalid(validation.errors);
    const order = validation.value;

    const supplier = await this.repository.findSupplier(order.supplierId);
    if (!supplier) throw ApiException.notFound(M.supplierNotFound);
    if (!supplier.isActive) throw ApiException.conflict(M.supplierInactive);

    const available = await this.repository.findActiveProductIds(order.items.map(({ productId }) => productId));
    const unavailable = order.items
      .map((item, index) => (available.has(item.productId) ? null : M.productUnavailable(index + 1)))
      .filter((message): message is string => message !== null);
    if (unavailable.length > 0) throw this.invalid(unavailable);

    const created = await this.repository.create({
      supplierId: order.supplierId,
      total: centsToDecimalString(order.totalCents),
      items: order.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: centsToDecimalString(item.unitPriceCents),
        subtotal: centsToDecimalString(item.subtotalCents),
      })),
    });
    return this.toResponse(created);
  }

  async list(query: ListPurchaseOrdersQueryDto): Promise<PurchaseOrderListResponseDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { orders, total } = await this.repository.findMany({
      page,
      pageSize,
      supplierId: query.supplierId,
      status: query.status,
    });
    return {
      items: orders.map((order) => this.toSummary(order)),
      page,
      pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
    };
  }

  async findById(id: string): Promise<PurchaseOrderResponseDto> {
    const order = await this.repository.findById(id);
    if (!order) throw ApiException.notFound('Orden de compra no encontrada');
    return this.toResponse(order);
  }

  // HU-28: registra una recepción (parcial o completa) y devuelve la orden actualizada.
  async registerReceipt(
    orderId: string,
    input: RegisterPurchaseOrderReceiptDto,
    userId: string,
  ): Promise<PurchaseOrderResponseDto> {
    const validation = validatePurchaseOrderReceiptInput(input);
    if (!validation.valid) throw this.invalidReceipt(validation.errors);

    const order = await this.repository.findReceivableOrder(orderId);
    if (!order) throw ApiException.notFound(RM.orderNotFound);
    if (order.status === 'RECEIVED') throw ApiException.conflict(RM.alreadyReceived);
    if (order.status !== 'PENDING' && order.status !== 'PARTIALLY_RECEIVED') {
      throw ApiException.conflict(RM.orderNotReceivable);
    }

    // HU-28, escenario 4: cada cantidad debe ser mayor que cero y no superar lo pendiente.
    const errors: string[] = [];
    validation.value.lines.forEach((line, index) => {
      const item = order.items.find(({ id }) => id === line.purchaseOrderItemId);
      if (!item) {
        errors.push(RM.itemNotInOrder(index + 1));
        return;
      }
      const pending = item.quantity - item.receivedQuantity;
      if (line.quantity > pending) errors.push(RM.exceedsPending(index + 1, pending));
    });
    if (errors.length > 0) throw this.invalidReceipt(errors);

    await this.repository.registerReceipt(
      orderId,
      userId,
      formatPurchaseOrderCode(order.number),
      validation.value.lines.map((line) => ({
        purchaseOrderItemId: line.purchaseOrderItemId,
        quantity: line.quantity,
        batchCode: line.batchCode,
        expirationDate: line.expirationDate,
      })),
    );
    return this.findById(orderId);
  }

  // HU-28: historial de recepciones para conservar la trazabilidad.
  async listReceipts(orderId: string): Promise<PurchaseOrderReceiptResponseDto[]> {
    const order = await this.repository.findReceivableOrder(orderId);
    if (!order) throw ApiException.notFound(RM.orderNotFound);

    const receipts = await this.repository.findReceipts(orderId);
    return receipts.map((receipt) => this.toReceiptResponse(receipt));
  }

  // Consulta para HU-26: un proveedor con órdenes pendientes no debe desactivarse.
  hasPendingOrders(supplierId: string, tx?: Prisma.TransactionClient): Promise<boolean> {
    return tx
      ? this.repository.hasPendingOrders(supplierId, tx)
      : this.repository.hasPendingOrders(supplierId);
  }

  private invalid(errors: string[]) {
    return ApiException.badRequest(errors.length === 1 ? errors[0] : M.invalid, errors);
  }

  private invalidReceipt(errors: string[]) {
    return ApiException.badRequest(errors.length === 1 ? errors[0] : RM.invalid, errors);
  }

  private toResponse(order: PurchaseOrderRecord): PurchaseOrderResponseDto {
    return {
      id: order.id,
      number: order.number,
      code: formatPurchaseOrderCode(order.number),
      orderDate: order.orderDate.toISOString(),
      status: order.status,
      total: order.total.toFixed(2),
      supplier: order.supplier,
      items: order.items.map((item) => ({
        id: item.id,
        product: item.product,
        quantity: item.quantity,
        receivedQuantity: item.receivedQuantity,
        pendingQuantity: Math.max(0, item.quantity - item.receivedQuantity),
        unitPrice: item.unitPrice.toFixed(2),
        subtotal: item.subtotal.toFixed(2),
      })),
    };
  }

  private toReceiptResponse(receipt: PurchaseOrderReceiptRecord): PurchaseOrderReceiptResponseDto {
    return {
      id: receipt.id,
      receivedAt: receipt.receivedAt.toISOString(),
      user: {
        id: receipt.user.id,
        firstName: receipt.user.person.firstName,
        lastName: receipt.user.person.lastName,
      },
      items: receipt.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        product: item.purchaseOrderItem.product,
        batch: {
          id: item.batch.id,
          code: item.batch.code,
          expirationDate: item.batch.expirationDate.toISOString().slice(0, 10),
        },
      })),
    };
  }

  private toSummary(order: PurchaseOrderSummaryRecord): PurchaseOrderSummaryDto {
    return {
      id: order.id,
      number: order.number,
      code: formatPurchaseOrderCode(order.number),
      orderDate: order.orderDate.toISOString(),
      status: order.status,
      total: order.total.toFixed(2),
      supplier: order.supplier,
      itemsCount: order._count.items,
    };
  }
}
