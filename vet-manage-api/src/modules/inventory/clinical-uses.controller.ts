import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception.js';
import { success } from '../../common/errors/api-response.js';
import { RequirePermissions } from '../identity/decorators/require-permissions.decorator.js';
import type { AuthenticatedRequest } from '../identity/types/authenticated-request.js';
import { RegisterClinicalUseDto } from './dtos/register-clinical-use.dto.js';
import { ClinicalUsesService } from './services/clinical-uses.service.js';

// HU-07: salidas de inventario por productos utilizados durante una consulta.
@Controller('inventory/clinical-uses')
@RequirePermissions('inventory:register-clinical-use')
export class ClinicalUsesController {
  constructor(private readonly clinicalUses: ClinicalUsesService) {}

  @Get('consultations')
  async listConsultations() {
    return success(await this.clinicalUses.listConsultations());
  }

  @Post()
  async register(@Body() input: RegisterClinicalUseDto, @Req() request: AuthenticatedRequest) {
    if (!request.user) throw ApiException.unauthorized();
    return success(await this.clinicalUses.register(input, request.user.id), 'Salida por uso clínico registrada correctamente', 201);
  }
}
