import type { PatientSearchItem } from '../../dtos/patients/patient-search-response.dto.js';
import type { PatientSearchRecord } from '../../repositories/patient.repository.js';
import { formatBirthDate } from './birth-date.js';

// Formato de un paciente en las respuestas de consulta (HU-12) y actualización (HU-08).
export function toPatientItem(patient: PatientSearchRecord): PatientSearchItem {
  return {
    id: patient.id,
    code: patient.code,
    name: patient.name,
    gender: patient.gender,
    birthDate: formatBirthDate(patient.birthDate),
    weightKg: Number(patient.weightKg),
    heightCm: Number(patient.heightCm),
    reproductiveStatus: patient.reproductiveStatus,
    color: patient.color,
    status: patient.status,
    deactivatedAt: patient.deactivatedAt?.toISOString() ?? null,
    deactivationReason: patient.deactivationReason ?? null,
    deactivatedBy: patient.deactivatedBy?.person
      ? `${patient.deactivatedBy.person.firstName} ${patient.deactivatedBy.person.lastName}`
      : null,
    client: {
      firstName: patient.client.person.firstName,
      lastName: patient.client.person.lastName,
      identification: patient.client.person.identification,
      status: patient.client.status,
    },
    species: { id: patient.species.id, name: patient.species.name },
    breed: { id: patient.breed.id, name: patient.breed.name },
  };
}
