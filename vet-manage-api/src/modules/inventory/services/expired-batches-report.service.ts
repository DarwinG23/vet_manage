import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-exception.js';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { createExpiredBatchesPdf, type ExpiredBatchReportRow } from './expired-batches-report.pdf.js';

export const EXPIRED_BATCHES_REPORT_EMPTY_MESSAGE = 'No hay lotes caducados con unidades disponibles';
export const EXPIRED_BATCHES_REPORT_COMPANY_NAME = 'VetManage';

const REPORT_TIME_ZONE = 'America/Guayaquil';

export type ExpiredBatchesReportFile = { filename: string; pdf: Buffer };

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
  constructor(private readonly prisma: PrismaService) {}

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
    const filename = `reporte-lotes-caducados-${generatedAt.toISOString().slice(0, 10)}.pdf`;

    return { filename, pdf };
  }
}
