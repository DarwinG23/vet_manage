import { describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../common/errors/api-exception.js';
import { MinimumStockAlertsService } from './minimum-stock-alerts.service.js';

const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '11111111-1111-4111-8111-111111111111';

function setup(options: { stock?: number; minimumStock?: number | null; recipients?: Array<{ id: string }>; configured?: boolean } = {}) {
  const product = {
    id: PRODUCT_ID,
    code: 'PR-001',
    name: 'Alimento para perro',
    stock: options.stock ?? 5,
    minimumStock: options.minimumStock === undefined ? 5 : options.minimumStock,
    isActive: true,
  };
  let activeAlert: { id: string } | null = null;
  const alerts: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    product: { findMany: vi.fn(async () => [product]) },
    minimumStockAlert: {
      findFirst: vi.fn(async () => activeAlert),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const alert = { id: `alert-${alerts.length + 1}`, ...data };
        alerts.push(alert);
        activeAlert = { id: alert.id as string };
        return { id: alert.id };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: { resolvedAt: Date } }) => {
        const alert = alerts.find(({ id }) => id === where.id);
        if (alert) alert.resolvedAt = data.resolvedAt;
        activeAlert = null;
        return { count: alert ? 1 : 0 };
      }),
    },
    notificationType: {
      findUnique: vi.fn(async () => options.configured === false
        ? null
        : { id: 'type-low-stock', isActive: true, rolesDestino: ['manager', 'warehouse_keeper'] }),
    },
    user: { findMany: vi.fn(async () => options.recipients ?? [{ id: USER_ID }]) },
    notification: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        notifications.push(...data);
        return { count: data.length };
      }),
    },
  };
  return { tx, product, alerts, notifications };
}

describe('MinimumStockAlertsService (HU-31)', () => {
  it('reconciles pre-existing low-stock products once and is idempotent', async () => {
    const { tx, alerts, notifications } = setup({ stock: 5, minimumStock: 5 });
    const prisma = {
      product: { findMany: vi.fn().mockResolvedValue([{ id: PRODUCT_ID }]) },
      $transaction: vi.fn(async (callback: (transaction: unknown) => Promise<number>) => callback(tx)),
    };

    await expect(MinimumStockAlertsService.reconcile(prisma as never)).resolves.toEqual({
      evaluatedProducts: 1,
      createdAlerts: 1,
    });
    await expect(MinimumStockAlertsService.reconcile(prisma as never)).resolves.toEqual({
      evaluatedProducts: 1,
      createdAlerts: 0,
    });

    expect(alerts).toHaveLength(1);
    expect(notifications).toHaveLength(1);
    expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isActive: true, minimumStock: { not: null } },
      orderBy: { id: 'asc' },
    }));
  });

  it('preserves a PostgreSQL serialization failure nested by the Prisma adapter for caller retry', async () => {
    const { tx } = setup();
    const serializationFailure = Object.assign(new Error('Prisma adapter query error'), {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { originalCode: '40001' } } },
    });
    tx.$queryRaw.mockRejectedValueOnce(serializationFailure);

    await expect(MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]))
      .rejects.toBe(serializationFailure);
  });

  it('creates one alert at the exact threshold and captures product, stock, minimum and date', async () => {
    const { tx, alerts, notifications } = setup({ stock: 5, minimumStock: 5 });

    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      productId: PRODUCT_ID,
      productCode: 'PR-001',
      productName: 'Alimento para perro',
      stockAtGeneration: 5,
      minimumStockAtGeneration: 5,
      recipientCount: 1,
      generatedAt: expect.any(Date),
    });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      userId: USER_ID,
      minimumStockAlertId: 'alert-1',
      tipoEntidad: 'PRODUCT',
      entidadId: PRODUCT_ID,
      titulo: 'Stock mínimo alcanzado',
      mensaje: expect.stringContaining('5 unidades al generar'),
      detalle: expect.stringContaining('El stock actual puede ser distinto'),
    });
  });

  it('creates an alert below the minimum but does not notify an unauthorized or absent recipient', async () => {
    const { tx, alerts, notifications } = setup({ stock: 0, minimumStock: 5, recipients: [] });

    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].recipientCount).toBe(0);
    expect(notifications).toHaveLength(0);
    expect(tx.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'ACTIVE',
        userRoles: expect.objectContaining({ some: expect.objectContaining({
          role: expect.objectContaining({
            name: { in: ['manager', 'warehouse_keeper'] },
            isActive: true,
          }),
        }) }),
      }),
    }));
  });

  it('does not duplicate an active alert while stock remains low', async () => {
    const { tx, alerts, notifications } = setup({ stock: 4 });

    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);
    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);

    expect(alerts).toHaveLength(1);
    expect(notifications).toHaveLength(1);
  });

  it('resolves only above the minimum and creates a new cycle after stock falls again', async () => {
    const { tx, product, alerts, notifications } = setup({ stock: 5 });
    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);

    product.stock = 5;
    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);
    expect(tx.minimumStockAlert.updateMany).not.toHaveBeenCalled();

    product.stock = 6;
    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);
    expect(tx.minimumStockAlert.updateMany).toHaveBeenCalledOnce();
    expect(alerts[0].resolvedAt).toEqual(expect.any(Date));

    product.stock = 4;
    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);
    expect(alerts).toHaveLength(2);
    expect(notifications).toHaveLength(2);
    expect(alerts[1]).toMatchObject({ stockAtGeneration: 4, minimumStockAtGeneration: 5 });
  });

  it('does not create an alert when the product has no configured minimum', async () => {
    const { tx, alerts, notifications } = setup({ minimumStock: null });

    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID]);

    expect(alerts).toHaveLength(0);
    expect(notifications).toHaveLength(0);
  });

  it('rolls back through a controlled error when the required notification type is missing', async () => {
    const { tx, alerts } = setup({ configured: false });

    await expect(MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID])).rejects.toMatchObject({
      statusCode: 500,
      code: 'MINIMUM_STOCK_ALERT_CONFIGURATION_ERROR',
    } satisfies Partial<ApiException>);
    expect(alerts).toHaveLength(0);
  });

  it('returns a controlled generation failure if writing a recipient notification fails', async () => {
    const { tx } = setup();
    tx.notification.createMany.mockRejectedValue(new Error('database write failed'));

    await expect(MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID])).rejects.toMatchObject({
      statusCode: 500,
      code: 'MINIMUM_STOCK_ALERT_FAILED',
      message: expect.stringContaining('El movimiento de inventario fue revertido'),
    });
  });

  it('locks affected product rows in deterministic order before evaluating them', async () => {
    const { tx } = setup();
    const other = '11111111-1111-4111-8111-111111111119';
    await MinimumStockAlertsService.evaluate(tx as never, [PRODUCT_ID, other, PRODUCT_ID]);

    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [other, PRODUCT_ID] } },
      orderBy: { id: 'asc' },
    }));
  });
});
