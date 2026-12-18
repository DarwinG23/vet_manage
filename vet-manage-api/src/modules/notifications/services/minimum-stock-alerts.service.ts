import { Logger } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ApiException } from '../../../common/errors/api-exception.js';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';

const NOTIFICATION_TYPE_CODE = 'LOW_STOCK';
const TARGET_ROLES = ['manager', 'warehouse_keeper'] as const;
const logger = new Logger('MinimumStockAlertsService');

type Transaction = Prisma.TransactionClient;

const RETRYABLE_TRANSACTION_CODES = new Set(['P2034', '40001', '40P01']);

/** Prisma adapters may wrap PostgreSQL serialization/deadlock codes several levels deep. */
export function isRetryableTransactionConflict(error: unknown) {
  const pending: unknown[] = [error];
  const inspected = new Set<object>();

  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current !== 'object' || current === null || inspected.has(current)) continue;
    inspected.add(current);

    const record = current as Record<string, unknown>;
    for (const key of ['code', 'originalCode', 'sqlState']) {
      if (typeof record[key] === 'string' && RETRYABLE_TRANSACTION_CODES.has(record[key] as string)) return true;
    }

    for (const key of ['cause', 'meta', 'driverAdapterError', 'originalError']) {
      if (record[key] !== undefined) pending.push(record[key]);
    }
  }

  return false;
}

/** Locks product rows in a stable order before any related lot balances are changed. */
export async function lockProductsForStockChange(tx: Transaction, productIds: string[]) {
  try {
    for (const productId of [...new Set(productIds)].sort()) {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "products" WHERE "id" = ${productId}::uuid FOR UPDATE
      `);
    }
  } catch (error) {
    if (isRetryableTransactionConflict(error)) throw error;
    throw new ApiException(
      'No se pudo reservar el producto para actualizar sus existencias. No se guardó ningún movimiento.',
      500,
      [],
      'INVENTORY_PRODUCT_LOCK_FAILED',
    );
  }
}

/**
 * Evaluates HU-31 against Product.stock inside the transaction that changed the
 * inventory. Alert status is global; read status remains on each Notification.
 */
export class MinimumStockAlertsService {
  /**
   * Explicitly reconciles products with a configured minimum. This is not run
   * during startup: callers must request it through an authorized operation.
   * Re-running it is safe because evaluate() creates only missing active cycles.
   */
  static async reconcile(prisma: PrismaService) {
    const products = await prisma.product.findMany({
      where: { isActive: true, minimumStock: { not: null } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    const batchSize = 50;
    let createdAlerts = 0;
    for (let offset = 0; offset < products.length; offset += batchSize) {
      const productIds = products.slice(offset, offset + batchSize).map(({ id }) => id);
      createdAlerts += await prisma.$transaction((tx) => this.evaluate(tx, productIds));
    }

    return { evaluatedProducts: products.length, createdAlerts };
  }

  static async evaluate(tx: Transaction, productIds: string[]) {
    const ids = [...new Set(productIds)].sort();
    if (ids.length === 0) return 0;

    try {
      await lockProductsForStockChange(tx, ids);
      const products = await tx.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, code: true, name: true, stock: true, minimumStock: true, isActive: true },
        orderBy: { id: 'asc' },
      });
      let createdAlerts = 0;

      for (const product of products) {
        const activeAlert = await tx.minimumStockAlert.findFirst({
          where: { productId: product.id, resolvedAt: null },
          select: { id: true },
        });

        if (product.minimumStock === null || product.stock > product.minimumStock) {
          if (activeAlert) {
            await tx.minimumStockAlert.updateMany({
              where: { id: activeAlert.id, resolvedAt: null },
              data: { resolvedAt: new Date() },
            });
          }
          continue;
        }

        if (activeAlert) continue;

        const type = await tx.notificationType.findUnique({
          where: { code: NOTIFICATION_TYPE_CODE },
          select: { id: true, isActive: true, rolesDestino: true },
        });
        if (!type?.isActive || !TARGET_ROLES.every((role) => type.rolesDestino.includes(role))) {
          throw new ApiException(
            'No se pudo generar la alerta de stock mínimo por una configuración inválida. El movimiento fue revertido.',
            500,
            [],
            'MINIMUM_STOCK_ALERT_CONFIGURATION_ERROR',
          );
        }

        const generatedAt = new Date();
        const recipients = await tx.user.findMany({
          where: {
            status: 'ACTIVE',
            userRoles: {
              some: {
                OR: [{ expiresAt: null }, { expiresAt: { gt: generatedAt } }],
                role: {
                  name: { in: [...TARGET_ROLES] },
                  isActive: true,
                  rolePermissions: {
                    some: {
                      permission: { module: 'inventory', action: 'read', isActive: true },
                    },
                  },
                },
              },
            },
          },
          select: { id: true },
        });

        const alert = await tx.minimumStockAlert.create({
          data: {
            productId: product.id,
            productCode: product.code,
            productName: product.name,
            stockAtGeneration: product.stock,
            minimumStockAtGeneration: product.minimumStock,
            recipientCount: recipients.length,
            generatedAt,
          },
          select: { id: true },
        });

        // A committed alert with recipientCount=0 is the explicit no-recipient case.
        if (recipients.length === 0) {
          logger.warn(`Alerta ${alert.id} de ${product.code} guardada sin destinatarios autorizados`);
          createdAlerts += 1;
          continue;
        }

        const message = `${product.name} (${product.code}) tiene ${product.stock} unidades al generar esta alerta; el mínimo configurado era ${product.minimumStock}.`;
        await tx.notification.createMany({
          data: recipients.map(({ id: userId }) => ({
            userId,
            typeId: type.id,
            minimumStockAlertId: alert.id,
            tipoEntidad: 'PRODUCT',
            entidadId: product.id,
            titulo: 'Stock mínimo alcanzado',
            mensaje: message,
            detalle: `Existencias al generar: ${product.stock}. Mínimo al generar: ${product.minimumStock}. El stock actual puede ser distinto.`,
            prioridad: 'ALTA',
            fechaEmitida: generatedAt,
          })),
        });
        createdAlerts += 1;
      }

      return createdAlerts;
    } catch (error) {
      if (error instanceof ApiException) throw error;

      // Preserve PostgreSQL serialization failures so Serializable callers can retry.
      if (isRetryableTransactionConflict(error)) throw error;

      throw new ApiException(
        'No se pudo completar la alerta de stock mínimo. El movimiento de inventario fue revertido.',
        500,
        [],
        'MINIMUM_STOCK_ALERT_FAILED',
      );
    }
  }
}
