import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { success } from '../../common/errors/api-response.js';
import { PERMISSIONS_METADATA } from '../identity/decorators/require-permissions.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../identity/guards/permissions.guard.js';
import { EXPIRED_BATCHES_REPORT_EMPTY_MESSAGE } from './services/expired-batches-report.service.js';
import { ExpiredBatchesReportController } from './expired-batches-report.controller.js';

describe('ExpiredBatchesReportController HU-14', () => {
  it('protege el reporte con JWT y permiso de reportes de inventario', () => {
    const handler = Object.getOwnPropertyDescriptor(ExpiredBatchesReportController.prototype, 'generateExpiredBatchesReport')?.value;
    expect(Reflect.getMetadata(PERMISSIONS_METADATA, handler)).toEqual(['inventory:read-reports']);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([JwtAuthGuard, PermissionsGuard]);
  });

  it('devuelve el mensaje oficial y no un PDF cuando el reporte está vacío', async () => {
    const generate = vi.fn().mockResolvedValue(null);
    const controller = new ExpiredBatchesReportController({ generate } as never);
    const response = createResponse();

    await controller.generateExpiredBatchesReport({ user: { id: 'manager-1' } } as never, response as never);

    expect(generate).toHaveBeenCalledWith('manager-1');
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(success(null, EXPIRED_BATCHES_REPORT_EMPTY_MESSAGE));
    expect(response.send).not.toHaveBeenCalled();
  });

  it('descarga el PDF con tipo, nombre de archivo y sin caché', async () => {
    const pdf = Buffer.from('%PDF-1.4 test');
    const generate = vi.fn().mockResolvedValue({ filename: 'reporte-lotes-caducados-2026-12-04.pdf', pdf });
    const controller = new ExpiredBatchesReportController({ generate } as never);
    const response = createResponse();

    await controller.generateExpiredBatchesReport({ user: { id: 'manager-1' } } as never, response as never);

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.set).toHaveBeenCalledWith({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="reporte-lotes-caducados-2026-12-04.pdf"',
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
    });
    expect(response.send).toHaveBeenCalledWith(pdf);
  });
});

function createResponse() {
  const response = {
    status: vi.fn(),
    set: vi.fn(),
    json: vi.fn(),
    send: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.set.mockReturnValue(response);
  return response;
}
