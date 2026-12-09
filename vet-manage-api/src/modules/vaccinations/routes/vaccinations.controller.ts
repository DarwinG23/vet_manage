import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-exception.js';
import { success } from '../../../common/errors/api-response.js';
import { RequirePermissions } from '../../identity/decorators/require-permissions.decorator.js';
import type { AuthenticatedRequest } from '../../identity/types/authenticated-request.js';
import { RegisterVaccinationDto } from '../dtos/register-vaccination.dto.js';
import { UpdateVaccinationDto } from '../dtos/update-vaccination.dto.js';
import { ListPatientVaccinationsService } from '../services/list-patient-vaccinations.service.js';
import { ListVaccinationChangesService } from '../services/list-vaccination-changes.service.js';
import { ListVaccinesService } from '../services/list-vaccines.service.js';
import { RegisterVaccinationService } from '../services/register-vaccination.service.js';
import { UpdateVaccinationService } from '../services/update-vaccination.service.js';
import { VACCINATION_MESSAGES } from '../services/vaccination-rules.js';

// Vacunaciones (HU-21/HU-22): Veterinario y Técnico Veterinario.
@Controller()
export class VaccinationsController {
  constructor(
    private readonly registerVaccination: RegisterVaccinationService,
    private readonly listPatientVaccinations: ListPatientVaccinationsService,
    private readonly listVaccines: ListVaccinesService,
    private readonly updateVaccination: UpdateVaccinationService,
    private readonly listVaccinationChanges: ListVaccinationChangesService,
  ) {}

  @Get('vaccinations/vaccines')
  @RequirePermissions('vaccinations:create')
  // Con ?patientId= solo devuelve las vacunas de la especie del paciente (DEF-S3-47).
  async vaccines(@Query('patientId', new ParseUUIDPipe({ optional: true })) patientId?: string) {
    return success(await this.listVaccines.list(patientId));
  }

  @Get('pets/:patientId/vaccinations')
  @RequirePermissions('vaccinations:read')
  async list(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return success(await this.listPatientVaccinations.list(patientId), VACCINATION_MESSAGES.listed);
  }

  @Post('pets/:patientId/vaccinations')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('vaccinations:create')
  async register(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: RegisterVaccinationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw ApiException.unauthorized();
    const { message, vaccination } = await this.registerVaccination.register(patientId, dto, request.user.id);
    return success(vaccination, message, 201);
  }

  @Put('pets/:patientId/vaccinations/:vaccinationId')
  @RequirePermissions('vaccinations:update')
  async update(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('vaccinationId', ParseUUIDPipe) vaccinationId: string,
    @Body() dto: UpdateVaccinationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw ApiException.unauthorized();
    const { message, vaccination } = await this.updateVaccination.update(patientId, vaccinationId, dto, request.user.id);
    return success(vaccination, message);
  }

  @Get('pets/:patientId/vaccinations/:vaccinationId/changes')
  @RequirePermissions('vaccinations:read')
  async changes(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('vaccinationId', ParseUUIDPipe) vaccinationId: string,
  ) {
    return success(
      await this.listVaccinationChanges.list(patientId, vaccinationId),
      VACCINATION_MESSAGES.changesListed,
    );
  }
}
