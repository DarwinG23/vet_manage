import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../audit/audit.catalog.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { FindPatientSummaryService } from '../../pets/services/patients/find-patient-summary.service.js';
import { VACCINE_CATALOG, type VaccineCatalog } from '../catalog/vaccine-catalog.js';
import type { RegisterVaccinationDto } from '../dtos/register-vaccination.dto.js';
import { VaccinationRepository, type NewVaccination } from '../repositories/vaccination.repository.js';
import { toVaccinationItem, type VaccinationItem } from './vaccination-response.js';
import { fail, validateVaccinationFields, VACCINATION_MESSAGES } from './vaccination-rules.js';

export type RegisteredVaccinationResult = { message: string; vaccination: VaccinationItem };

// Registra una vacunación (HU-21). El responsable y la fecha de registro los pone el servidor.
@Injectable()
export class RegisterVaccinationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vaccinations: VaccinationRepository,
    private readonly patients: FindPatientSummaryService,
    @Inject(VACCINE_CATALOG) private readonly catalog: VaccineCatalog,
    private readonly audit: AuditService,
  ) {}

  async register(patientId: string, dto: RegisterVaccinationDto, actorId: string): Promise<RegisteredVaccinationResult> {
    const patient = await this.patients.findById(patientId);
    if (!patient) throw fail(VACCINATION_MESSAGES.patientNotFound, 404, [], 'VACCINATION_PATIENT_NOT_FOUND');
    if (patient.status !== 'ACTIVE') throw fail(VACCINATION_MESSAGES.patientNotActive, 409, [], 'VACCINATION_PATIENT_NOT_ACTIVE');

    const data: NewVaccination = {
      patientId: patient.id,
      ...(await validateVaccinationFields(dto, patient, this.catalog)),
      appliedById: actorId,
    };

    const created = await this.prisma.$transaction(async (tx) => {
      await this.vaccinations.lockPatient(patient.id, tx);
      const duplicateKey = { patientId: patient.id, vaccineId: data.vaccineId, applicationDate: data.applicationDate, lot: data.lot };
      if (await this.vaccinations.existsDuplicate(duplicateKey, tx)) {
        throw fail(VACCINATION_MESSAGES.duplicate, 409, ['vaccineId', 'applicationDate', 'lot'], 'VACCINATION_DUPLICATE');
      }
      const vaccination = await this.vaccinations.create(data, tx);
      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.register,
        module: AUDIT_MODULES.vaccinations,
        affectedRecord: `${data.vaccineName} - ${patient.name} (${patient.code})`,
      });
      return vaccination;
    });

    return { message: VACCINATION_MESSAGES.registered, vaccination: toVaccinationItem(created) };
  }
}
