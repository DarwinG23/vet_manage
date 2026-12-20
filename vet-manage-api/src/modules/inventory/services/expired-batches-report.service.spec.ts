import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpiredBatchesReportService } from './expired-batches-report.service.js';

const NOW = new Date('2026-12-04T18:30:00.000Z');

function createPrisma(lots: Array<Record<string, unknown>>) {
  return {
    batch: { findMany: vi.fn().mockResolvedValue(lots) },
    expiredBatchesReportRun: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue({ person: { firstName: 'María', lastName: 'Pérez' } }),
    },
  };
}

function createRedis() {
  const entries = new Map<string, string>();
  return {
    entries,
    set: vi.fn(async (key: string, value: string) => {
      entries.set(key, value);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => entries.get(key) ?? null),
    del: vi.fn(async (key: string) => Number(entries.delete(key))),
  };
}

describe('ExpiredBatchesReportService HU-14', () => {
  beforeEach(() => vi.useFakeTimers().setSystemTime(NOW));
  afterEach(() => vi.useRealTimers());

  it('genera PDF con lotes caducados ordenados, datos de producto y totales sin modificar existencias', async () => {
    const prisma = createPrisma([
      {
        code: 'L-001', expirationDate: new Date('2026-11-20T00:00:00.000Z'), availableQuantity: 5,
        product: { name: 'Alimento para perro', category: { name: 'Alimentos' } },
      },
      {
        code: 'L-002', expirationDate: new Date('2026-11-30T00:00:00.000Z'), availableQuantity: 3,
        product: { name: 'Shampoo dermatológico', category: { name: 'Higiene' } },
      },
    ]);
    const redis = createRedis();
    const service = new ExpiredBatchesReportService(prisma as never, redis as never);

    const report = await service.generate('manager-1', NOW);

    expect(report?.filename).toBe('reporte-lotes-caducados-2026-12-04.pdf');
    expect(report?.pdf.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    const pdfText = report?.pdf.toString('latin1') ?? '';
    expect(pdfText).toContain(`<${toWinAnsiHex('VetManage')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('Reporte de lotes caducados')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('FECHA Y HORA DE GENERACIÓN')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('04/12/2026, 13:30')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('GERENTE')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('María Pérez')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('Página 1 de 1')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('Alimento para perro')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('Alimentos')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('L-001')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('20/11/2026')}>`);
    expect(pdfText.indexOf(`<${toWinAnsiHex('20/11/2026')}>`)).toBeLessThan(
      pdfText.indexOf(`<${toWinAnsiHex('30/11/2026')}>`),
    );
    expect(pdfText).toContain(`<${toWinAnsiHex('5')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('Total de lotes caducados: 2')}>`);
    expect(pdfText).toContain(`<${toWinAnsiHex('Total de unidades caducadas: 8')}>`);
    expect(prisma.batch.findMany).toHaveBeenCalledWith({
      where: {
        availableQuantity: { gt: 0 },
        expirationDate: { lt: new Date('2026-12-04T00:00:00.000Z') },
      },
      select: {
        code: true,
        expirationDate: true,
        availableQuantity: true,
        product: { select: { name: true, category: { select: { name: true } } } },
      },
      orderBy: [{ expirationDate: 'asc' }, { code: 'asc' }],
    });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'manager-1' },
      select: { person: { select: { firstName: true, lastName: true } } },
    });
    expect(prisma.expiredBatchesReportRun.createMany).not.toHaveBeenCalled();
    expect(report?.confirmationId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(redis.set).toHaveBeenCalledWith(
      `expired-batches-report:pending:${report?.confirmationId}`,
      JSON.stringify({ managerId: 'manager-1', generatedAt: NOW.toISOString(), lotCount: 2, totalUnits: 8 }),
      'EX',
      900,
    );
    expect(prisma.batch).not.toHaveProperty('update');
    expect(prisma.product).toBeUndefined();
  });

  it('no genera un PDF ni consulta el nombre del gerente cuando no hay lotes elegibles', async () => {
    const prisma = createPrisma([]);
    const redis = createRedis();
    const service = new ExpiredBatchesReportService(prisma as never, redis as never);

    await expect(service.generate('manager-1', NOW)).resolves.toBeNull();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.expiredBatchesReportRun.createMany).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('no genera el PDF si el usuario responsable no se encuentra', async () => {
    const prisma = createPrisma([{
      code: 'L-001', expirationDate: new Date('2026-11-20T00:00:00.000Z'), availableQuantity: 5,
      product: { name: 'Alimento para perro', category: { name: 'Alimentos' } },
    }]);
    prisma.user.findUnique.mockResolvedValue(null);
    const service = new ExpiredBatchesReportService(prisma as never, createRedis() as never);

    await expect(service.generate('missing-manager', NOW)).rejects.toMatchObject({
      statusCode: 404,
      message: 'No se encontró el gerente que genera el reporte',
    });
  });

  it('consulta las generaciones más recientes con el nombre del gerente y los totales', async () => {
    const prisma = createPrisma([]);
    prisma.expiredBatchesReportRun.findMany.mockResolvedValue([{
      id: 'run-1',
      generatedAt: NOW,
      lotCount: 3,
      totalUnits: 171,
      manager: { person: { firstName: 'María', lastName: 'Pérez' } },
    }]);
    const service = new ExpiredBatchesReportService(prisma as never, createRedis() as never);

    await expect(service.listHistory()).resolves.toEqual([{
      id: 'run-1',
      generatedAt: NOW.toISOString(),
      managerName: 'María Pérez',
      lotCount: 3,
      totalUnits: 171,
    }]);
    expect(prisma.expiredBatchesReportRun.findMany).toHaveBeenCalledWith({
      take: 50,
      orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      include: { manager: { select: { person: { select: { firstName: true, lastName: true } } } } },
    });
  });

  it('guarda en el historial únicamente cuando se confirma el reporte preparado', async () => {
    const prisma = createPrisma([]);
    const redis = createRedis();
    const confirmationId = '9e58ac27-bd74-48ec-8bec-92d72f9a48e2';
    redis.entries.set(`expired-batches-report:pending:${confirmationId}`, JSON.stringify({
      managerId: 'manager-1', generatedAt: NOW.toISOString(), lotCount: 2, totalUnits: 8,
    }));
    const service = new ExpiredBatchesReportService(prisma as never, redis as never);

    await expect(service.confirmSavedReport('manager-1', confirmationId)).resolves.toEqual({ id: confirmationId });

    expect(prisma.expiredBatchesReportRun.createMany).toHaveBeenCalledWith({
      data: [{
        id: confirmationId, managerId: 'manager-1', generatedAt: NOW, lotCount: 2, totalUnits: 8,
      }],
      skipDuplicates: true,
    });
    expect(redis.del).toHaveBeenCalledWith(`expired-batches-report:pending:${confirmationId}`);
  });

  it('cancelar una preparación elimina la confirmación pendiente sin crear historial', async () => {
    const prisma = createPrisma([]);
    const redis = createRedis();
    const confirmationId = '9e58ac27-bd74-48ec-8bec-92d72f9a48e2';
    redis.entries.set(`expired-batches-report:pending:${confirmationId}`, JSON.stringify({ managerId: 'manager-1' }));
    const service = new ExpiredBatchesReportService(prisma as never, redis as never);

    await service.cancelPreparedReport('manager-1', confirmationId);

    expect(redis.entries.has(`expired-batches-report:pending:${confirmationId}`)).toBe(false);
    expect(prisma.expiredBatchesReportRun.createMany).not.toHaveBeenCalled();
  });

  it('no permite confirmar una preparación generada por otro usuario', async () => {
    const prisma = createPrisma([]);
    const redis = createRedis();
    const confirmationId = '9e58ac27-bd74-48ec-8bec-92d72f9a48e2';
    redis.entries.set(`expired-batches-report:pending:${confirmationId}`, JSON.stringify({ managerId: 'manager-1' }));
    const service = new ExpiredBatchesReportService(prisma as never, redis as never);

    await expect(service.confirmSavedReport('manager-2', confirmationId)).rejects.toMatchObject({ statusCode: 403 });
    expect(prisma.expiredBatchesReportRun.createMany).not.toHaveBeenCalled();
  });
});

function toWinAnsiHex(value: string) {
  const special: Record<number, number> = { 0x00ed: 0xed, 0x00e9: 0xe9 };
  return Array.from(value).map((character) => {
    const point = character.codePointAt(0) ?? 0x3f;
    return (special[point] ?? (point <= 0xff ? point : 0x3f)).toString(16).padStart(2, '0');
  }).join('').toUpperCase();
}
