import { Injectable } from '@nestjs/common';
import type { RecordStatus } from '../../../../generated/prisma/client.js';
import { PatientRepository } from '../../repositories/patient.repository.js';

export type PatientSummary = {
  id: string;
  name: string;
  code: string;
  status: RecordStatus;
  birthDate: Date;
  weightKg: number;
  // Para ofrecer solo las vacunas de su especie (DEF-S3-47).
  speciesName: string;
};

// Consulta de solo lectura para otros módulos (por ejemplo, vacunaciones): no exponen la tabla de pacientes.
@Injectable()
export class FindPatientSummaryService {
  constructor(private readonly patients: PatientRepository) {}

  async findById(patientId: string): Promise<PatientSummary | null> {
    const patient = await this.patients.findSummary(patientId);
    if (!patient) return null;
    const { species, ...rest } = patient;
    return { ...rest, weightKg: Number(patient.weightKg), speciesName: species.name };
  }
}
