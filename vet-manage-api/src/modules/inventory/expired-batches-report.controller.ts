import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { success } from '../../common/errors/api-response.js';
import { ApiException } from '../../common/errors/api-exception.js';
import { RequirePermissions } from '../identity/decorators/require-permissions.decorator.js';
import type { AuthenticatedRequest } from '../identity/types/authenticated-request.js';
import {
  EXPIRED_BATCHES_REPORT_EMPTY_MESSAGE,
  ExpiredBatchesReportService,
} from './services/expired-batches-report.service.js';

@Controller('inventory/reports')
export class ExpiredBatchesReportController {
  constructor(private readonly reports: ExpiredBatchesReportService) {}

  @Get('expired-batches')
  @RequirePermissions('inventory:read-reports')
  async generateExpiredBatchesReport(
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    if (!request.user) throw ApiException.unauthorized();

    const report = await this.reports.generate(request.user.id);
    if (!report) {
      response.status(200).json(success(null, EXPIRED_BATCHES_REPORT_EMPTY_MESSAGE));
      return;
    }

    response.status(200).set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${report.filename}"`,
      'Content-Length': String(report.pdf.length),
      'Cache-Control': 'no-store',
    }).send(report.pdf);
  }
}
