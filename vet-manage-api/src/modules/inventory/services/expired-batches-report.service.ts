import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApiException } from '../../../common/errors/api-exception.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { RedisService } from '../../../infrastructure/redis/redis.service.js';
import { createExpiredBatchesPdf, type ExpiredBatchReportRow } from './expired-batches-report.pdf.js';

export const EXPIRED_BATCHES_REPORT_EMPTY_MESSAGE = 'No hay lotes caducados con unidades disponibles';
export const EXPIRED_BATCHES_REPORT_COMPANY_NAME = 'VetManage';

const REPORT_TIME_ZONE = 'America/Guayaquil';
const PENDING_REPORT_TTL_SECONDS = 15 * 60;
const PENDING_REPORT_KEY_PREFIX = 'expired-batches-report:pending:';

export type ExpiredBatchesReportFile = { filename: string; pdf: Buffer; confirmationId: string };
export type ExpiredBatchesReportHistoryItem = {
  id: string;
  generatedAt: string;
  managerName: string;
  lotCount: number;
  totalUnits: number;
};

function startOfUtcDay(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function formatDate(value: Date) {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${day}/${month}/${year}`;
}

function formatGenerationTimestamp(value: Date) {
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: REPORT_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(value);
}

@Injectable()
export class ExpiredBatchesReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async generate(managerId: string, generatedAt = new Date()): Promise<ExpiredBatchesReportFile | null> {
    const lots = await this.prisma.batch.findMany({
      where: {
        availableQuantity: { gt: 0 },
        expirationDate: { lt: startOfUtcDay(generatedAt) },
      },
      select: {
        code: true,
        expirationDate: true,
        availableQuantity: true,
        product: {
          select: {
            name: true,
            category: { select: { name: true } },
          },
        },
      },
      orderBy: [{ expirationDate: 'asc' }, { code: 'asc' }],
    });

    if (lots.length === 0) return null;

    const manager = await this.prisma.user.findUnique({
      where: { id: managerId },
      select: { person: { select: { firstName: true, lastName: true } } },
    });
    if (!manager) throw ApiException.notFound('No se encontró el gerente que genera el reporte');
    const managerName = [manager.person.firstName, manager.person.lastName].filter(Boolean).join(' ').trim();
    const rows: ExpiredBatchReportRow[] = lots.map((lot) => ({
      productName: lot.product.name,
      categoryName: lot.product.category.name,
      batchCode: lot.code,
      expirationDate: formatDate(lot.expirationDate),
      expiredUnits: lot.availableQuantity,
    }));
    const pdf = createExpiredBatchesPdf({
      companyName: EXPIRED_BATCHES_REPORT_COMPANY_NAME,
      generatedAt: formatGenerationTimestamp(generatedAt),
      managerName,
      rows,
    });
    const totalUnits = rows.reduce((total, row) => total + row.expiredUnits, 0);
    const confirmationId = randomUUID();
    await this.redis.set(
      this.pendingReportKey(confirmationId),
      JSON.stringify({ managerId, generatedAt: generatedAt.toISOString(), lotCount: rows.length, totalUnits }),
      'EX',
      PENDING_REPORT_TTL_SECONDS,
    );
    const filename = `reporte-lotes-caducados-${generatedAt.toISOString().slice(0, 10)}.pdf`;

    return { filename, pdf, confirmationId };
  }

  async confirmSavedReport(managerId: string, confirmationId: string) {
    const key = this.pendingReportKey(confirmationId);
    const pendingValue = await this.redis.get(key);
    if (!pendingValue) throw ApiException.notFound('La preparación del reporte expiró o ya fue descartada');

    const pending = JSON.parse(pendingValue) as {
      managerId: string;
      generatedAt: string;
      lotCount: number;
      totalUnits: number;
    };
    if (pending.managerId !== managerId) throw ApiException.forbidden('Solo quien generó el reporte puede confirmarlo');

    await this.prisma.expiredBatchesReportRun.createMany({
      data: [{
        id: confirmationId,
        managerId,
        generatedAt: new Date(pending.generatedAt),
        lotCount: pending.lotCount,
        totalUnits: pending.totalUnits,
      }],
      skipDuplicates: true,
    });
    await this.redis.del(key);
    return { id: confirmationId };
  }

  async cancelPreparedReport(managerId: string, confirmationId: string) {
    const key = this.pendingReportKey(confirmationId);
    const pendingValue = await this.redis.get(key);
    if (!pendingValue) return;

    const pending = JSON.parse(pendingValue) as { managerId: string };
    if (pending.managerId !== managerId) throw ApiException.forbidden('Solo quien generó el reporte puede descartarlo');
    await this.redis.del(key);
  }

  async listHistory(): Promise<ExpiredBatchesReportHistoryItem[]> {
    const reports = await this.prisma.expiredBatchesReportRun.findMany({
      take: 50,
      orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      include: { manager: { select: { person: { select: { firstName: true, lastName: true } } } },
      },
    });
    return reports.map((report) => ({
      id: report.id,
      generatedAt: report.generatedAt.toISOString(),
      managerName: `${report.manager.person.firstName} ${report.manager.person.lastName}`.trim(),
      lotCount: report.lotCount,
      totalUnits: report.totalUnits,
    }));
  }

  private pendingReportKey(confirmationId: string) {
    return `${PENDING_REPORT_KEY_PREFIX}${confirmationId}`;
  }
}
