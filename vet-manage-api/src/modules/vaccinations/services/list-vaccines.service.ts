import { Inject, Injectable } from '@nestjs/common';
import { FindPatientSummaryService } from '../../pets/services/patients/find-patient-summary.service.js';
import { appliesToSpecies, VACCINE_CATALOG, type VaccineCatalog } from '../catalog/vaccine-catalog.js';
import { fail, VACCINATION_MESSAGES } from './vaccination-rules.js';

export type VaccineListItem = { id: string; name: string; laboratory: string };

// Vacunas que se pueden elegir al registrar (HU-21). Hoy salen de la lista fija; luego, del inventario.
// Con el paciente, solo se devuelven las de su especie (DEF-S3-47).
@Injectable()
export class ListVaccinesService {
  constructor(
    @Inject(VACCINE_CATALOG) private readonly catalog: VaccineCatalog,
    private readonly patients: FindPatientSummaryService,
  ) {}

  async list(patientId?: string): Promise<VaccineListItem[]> {
    let vaccines = await this.catalog.list();
    if (patientId) {
      const patient = await this.patients.findById(patientId);
      if (!patient) throw fail(VACCINATION_MESSAGES.patientNotFound, 404, [], 'VACCINATION_PATIENT_NOT_FOUND');
      vaccines = vaccines.filter((vaccine) => appliesToSpecies(vaccine, patient.speciesName));
    }
    return vaccines.map(({ id, name, laboratory }) => ({ id, name, laboratory }));
  }
}
