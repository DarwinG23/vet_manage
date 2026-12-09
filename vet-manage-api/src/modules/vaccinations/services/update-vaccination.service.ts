import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../audit/audit.catalog.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { FindPatientSummaryService } from '../../pets/services/patients/find-patient-summary.service.js';
import { VACCINE_CATALOG, type VaccineCatalog } from '../catalog/vaccine-catalog.js';
import type { UpdateVaccinationDto } from '../dtos/update-vaccination.dto.js';
import {
  VaccinationRepository,
  type NewVaccinationChange,
  type VaccinationRecord,
} from '../repositories/vaccination.repository.js';
import { toVaccinationItem, type VaccinationItem } from './vaccination-response.js';
import {
  fail,
  formatDate,
  formatDose,
  validateVaccinationFields,
  VACCINATION_MESSAGES,
  type VaccinationChangeField,
  type ValidatedVaccinationFields,
} from './vaccination-rules.js';

export type UpdatedVaccinationResult = { message: string; vaccination: VaccinationItem };

type Change = {
  field: VaccinationChangeField;
  previousValue: string | null;
  newValue: string | null;
};

// Edita una vacunación y registra un historial append-only por campo modificado (HU-22).
@Injectable()
export class UpdateVaccinationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vaccinations: VaccinationRepository,
    private readonly patients: FindPatientSummaryService,
    @Inject(VACCINE_CATALOG) private readonly catalog: VaccineCatalog,
    private readonly audit: AuditService,
  ) {}

  async update(
    patientId: string,
    vaccinationId: string,
    dto: UpdateVaccinationDto,
    actorId: string,
  ): Promise<UpdatedVaccinationResult> {
    const patient = await this.patients.findById(patientId);
    if (!patient) throw fail(VACCINATION_MESSAGES.patientNotFound, 404, [], 'VACCINATION_PATIENT_NOT_FOUND');
    if (patient.status !== 'ACTIVE') throw fail(VACCINATION_MESSAGES.patientNotActiveEdit, 409, [], 'VACCINATION_PATIENT_NOT_ACTIVE');

    const data = await validateVaccinationFields(dto, patient, this.catalog, { context: 'edit' });

    const result = await this.prisma.$transaction(async (tx) => {
      await this.vaccinations.lockPatient(patientId, tx);
      const current = await this.vaccinations.findByIdAndPatient(vaccinationId, patientId, tx);
      if (!current) throw fail(VACCINATION_MESSAGES.vaccinationNotFound, 404, [], 'VACCINATION_NOT_FOUND');
      if (current.status === 'VOIDED') throw fail(VACCINATION_MESSAGES.voided, 409, [], 'VACCINATION_VOIDED');

      const changes = this.diff(current, data);
      if (changes.length === 0) {
        return { message: VACCINATION_MESSAGES.noChanges, vaccination: toVaccinationItem(current) };
      }

      const duplicateKey = { patientId, vaccineId: data.vaccineId, applicationDate: data.applicationDate, lot: data.lot, excludeId: vaccinationId };
      if (await this.vaccinations.existsDuplicate(duplicateKey, tx)) {
        throw fail(VACCINATION_MESSAGES.duplicate, 409, ['vaccineId', 'applicationDate', 'lot'], 'VACCINATION_DUPLICATE');
      }
      const vaccination = await this.vaccinations.update(vaccinationId, data, tx);
      const history: NewVaccinationChange[] = changes.map((change) => ({
        vaccinationId,
        field: change.field,
        previousValue: change.previousValue,
        newValue: change.newValue,
        changedById: actorId,
      }));
      await this.vaccinations.createChanges(history, tx);
      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.update,
        module: AUDIT_MODULES.vaccinations,
        affectedRecord: `${data.vaccineName} - ${patient.name} (${patient.code})`,
        previousValue: Object.fromEntries(changes.map((change) => [change.field, change.previousValue])),
        newValue: Object.fromEntries(changes.map((change) => [change.field, change.newValue])),
      });
      return { message: VACCINATION_MESSAGES.updated, vaccination: toVaccinationItem(vaccination) };
    });

    return result;
  }

  // Compara contra los valores actuales ya formateados para mostrar (fechas DD-MM-AAAA, dosis legible).
  private diff(current: VaccinationRecord, data: ValidatedVaccinationFields): Change[] {
    const previous = {
      applicationDate: formatDate(current.applicationDate),
      vaccine: current.vaccineName,
      laboratory: current.laboratory,
      lot: current.lot,
      dose: formatDose(Number(current.doseAmount), current.doseUnit),
      nextDoseDate: current.nextDoseDate ? formatDate(current.nextDoseDate) : null,
      observations: current.observations?.trim() || null,
    };
    const next = {
      applicationDate: formatDate(data.applicationDate),
      vaccine: data.vaccineName,
      laboratory: data.laboratory,
      lot: data.lot,
      dose: formatDose(data.doseAmount, data.doseUnit),
      nextDoseDate: data.nextDoseDate ? formatDate(data.nextDoseDate) : null,
      observations: data.observations,
    };

    return (Object.keys(previous) as VaccinationChangeField[])
      .filter((field) => previous[field] !== next[field])
      .map((field) => ({ field, previousValue: previous[field], newValue: next[field] }));
  }
}
