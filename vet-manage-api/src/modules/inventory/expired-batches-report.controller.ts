import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { success } from '../../common/errors/api-response.js';
import { ApiException } from '../../common/errors/api-exception.js';
import { RequirePermissions } from '../identity/decorators/require-permissions.decorator.js';
import type { AuthenticatedRequest } from '../identity/types/authenticated-request.js';
import { ConfirmExpiredBatchesReportDto } from './dtos/confirm-expired-batches-report.dto.js';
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
      'X-Expired-Batches-Confirmation-Id': report.confirmationId,
    }).send(report.pdf);
  }

  @Get('expired-batches/history')
  @RequirePermissions('inventory:read-reports')
  async listHistory() {
    return success(await this.reports.listHistory());
  }

  @Post('expired-batches/history/confirm')
  @RequirePermissions('inventory:read-reports')
  async confirmSavedReport(
    @Req() request: AuthenticatedRequest,
    @Body() input: ConfirmExpiredBatchesReportDto,
  ) {
    if (!request.user) throw ApiException.unauthorized();
    return success(await this.reports.confirmSavedReport(request.user.id, input.confirmationId));
  }

  @Post('expired-batches/history/cancel')
  @RequirePermissions('inventory:read-reports')
  async cancelPreparedReport(
    @Req() request: AuthenticatedRequest,
    @Body() input: ConfirmExpiredBatchesReportDto,
  ) {
    if (!request.user) throw ApiException.unauthorized();
    await this.reports.cancelPreparedReport(request.user.id, input.confirmationId);
    return success(null, 'Preparación cancelada');
  }
}
