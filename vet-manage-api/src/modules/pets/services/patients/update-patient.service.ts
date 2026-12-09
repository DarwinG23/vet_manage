import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service.js';
import { AUDIT_ACTIONS, AUDIT_MODULES } from '../../../audit/audit.catalog.js';
import { AuditService } from '../../../audit/services/audit.service.js';
import type { PatientSearchItem } from '../../dtos/patients/patient-search-response.dto.js';
import type { UpdatePatientDto } from '../../dtos/patients/update-patient.dto.js';
import { BreedRepository } from '../../repositories/breed.repository.js';
import { PatientRepository, type PatientChanges } from '../../repositories/patient.repository.js';
import { SpeciesRepository } from '../../repositories/species.repository.js';
import { formatBirthDate } from './birth-date.js';
import {
  checkBirthDate,
  checkColor,
  checkGender,
  checkMeasures,
  checkName,
  checkReproductiveStatus,
  fail,
  isBlank,
  PATIENT_MESSAGES,
  text,
  UUID_PATTERN,
} from './patient-rules.js';
import { toPatientItem } from './patient-response.js';

// Campos obligatorios: si llegan en la petición no pueden estar vacíos. «color» es opcional.
const REQUIRED = ['name', 'speciesId', 'breedId', 'gender', 'birthDate', 'weightKg', 'heightCm', 'reproductiveStatus'] as const;

type AuditValues = Record<string, Prisma.InputJsonValue | null>;

export type UpdatedPatientResult = { message: string; patient: PatientSearchItem };

// Actualiza los datos de un paciente (HU-08). El cliente, el código y el estado no se modifican aquí.
@Injectable()
export class UpdatePatientService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly patients: PatientRepository,
    private readonly speciesRepository: SpeciesRepository,
    private readonly breedRepository: BreedRepository,
    private readonly audit: AuditService,
  ) {}

  async execute(patientId: string, dto: UpdatePatientDto, actorId: string): Promise<UpdatedPatientResult> {
    const patient = await this.prisma.$transaction(async (tx) => {
      await this.patients.lockForUpdate(patientId, tx);
      const current = await this.patients.findForUpdate(patientId, tx);
      if (!current) throw fail(PATIENT_MESSAGES.patientNotFound, 404, [], 'PATIENT_NOT_FOUND');
      if (current.status === 'DEACTIVATED') {
        throw fail(PATIENT_MESSAGES.deactivatedNotEditable, 409, [], 'PATIENT_DEACTIVATED_NOT_EDITABLE');
      }
      if (current.client.status === 'DEACTIVATED') {
        throw fail(PATIENT_MESSAGES.clientDeactivatedNotEditable, 409, [], 'PATIENT_CLIENT_DEACTIVATED');
      }

      // Todo se valida antes de escribir: un dato inválido no deja cambios parciales.
      const requested = this.validate(dto);
      const catalog = await this.checkSpeciesAndBreed(requested, current);

      const previous: AuditValues = {};
      const next: AuditValues = {};
      const changes: PatientChanges = {};
      const track = <K extends keyof PatientChanges>(
        field: K,
        value: PatientChanges[K],
        before: Prisma.InputJsonValue | null,
        after: Prisma.InputJsonValue | null,
      ) => {
        if (before === after) return;
        changes[field] = value;
        previous[field] = before;
        next[field] = after;
      };

      if (requested.name !== undefined) track('name', requested.name, current.name, requested.name);
      if (requested.gender !== undefined) track('gender', requested.gender, current.gender, requested.gender);
      if (requested.reproductiveStatus !== undefined) {
        track('reproductiveStatus', requested.reproductiveStatus, current.reproductiveStatus, requested.reproductiveStatus);
      }
      if (requested.color !== undefined) track('color', requested.color, current.color, requested.color);
      if (requested.birthDate) {
        track('birthDate', requested.birthDate, formatBirthDate(current.birthDate), formatBirthDate(requested.birthDate));
      }
      if (requested.weightKg !== undefined) track('weightKg', requested.weightKg, Number(current.weightKg), requested.weightKg);
      if (requested.heightCm !== undefined) track('heightCm', requested.heightCm, Number(current.heightCm), requested.heightCm);
      if (catalog.species) track('speciesId', catalog.species.id, current.species.name, catalog.species.name);
      if (catalog.breed) track('breedId', catalog.breed.id, current.breed.name, catalog.breed.name);

      if (Object.keys(changes).length === 0) return current;

      const updated = await this.patients.update(patientId, changes, tx);
      await this.audit.record(tx, {
        actorId,
        action: AUDIT_ACTIONS.update,
        module: AUDIT_MODULES.patients,
        affectedRecord: `${updated.name} (${updated.code})`,
        previousValue: renameCatalogKeys(previous),
        newValue: renameCatalogKeys(next),
      });
      return updated;
    });

    return { message: PATIENT_MESSAGES.updated, patient: toPatientItem(patient) };
  }

  // Valida solo los campos enviados, en el mismo orden que el registro (HU-07).
  private validate(dto: UpdatePatientDto): PatientChanges {
    const sent = (field: keyof UpdatePatientDto) => dto[field] !== undefined;

    const missing = REQUIRED.filter((field) => sent(field) && isBlank(dto[field]));
    if (missing.length > 0) throw fail(PATIENT_MESSAGES.missing, 400, [...missing], 'PATIENT_MISSING_FIELDS');

    const invalidIds = (['speciesId', 'breedId'] as const).filter((field) => sent(field) && !UUID_PATTERN.test(text(dto[field])));
    if (invalidIds.length > 0) throw fail(PATIENT_MESSAGES.invalidId, 400, invalidIds, 'PATIENT_INVALID_ID');

    const changes: PatientChanges = {};
    if (sent('name')) changes.name = checkName(dto.name);
    if (sent('gender')) changes.gender = checkGender(dto.gender);
    if (sent('reproductiveStatus')) changes.reproductiveStatus = checkReproductiveStatus(dto.reproductiveStatus);
    if (sent('birthDate')) changes.birthDate = checkBirthDate(dto.birthDate);
    Object.assign(changes, checkMeasures({ weightKg: dto.weightKg, heightCm: dto.heightCm }));
    if (sent('color')) changes.color = checkColor(dto.color);
    if (sent('speciesId')) changes.speciesId = text(dto.speciesId);
    if (sent('breedId')) changes.breedId = text(dto.breedId);
    return changes;
  }

  // Una especie o raza nueva debe existir, estar activa y corresponderse; la actual se conserva aunque se haya inactivado.
  private async checkSpeciesAndBreed(
    requested: PatientChanges,
    current: { speciesId: string; breedId: string; breed: { speciesId: string } },
  ) {
    const speciesChanged = requested.speciesId !== undefined && requested.speciesId !== current.speciesId;
    const breedChanged = requested.breedId !== undefined && requested.breedId !== current.breedId;
    const result: { species?: { id: string; name: string }; breed?: { id: string; name: string } } = {};
    if (!speciesChanged && !breedChanged) return result;

    const speciesId = speciesChanged ? requested.speciesId! : current.speciesId;
    if (speciesChanged) {
      const species = await this.speciesRepository.findById(speciesId);
      if (!species) throw fail(PATIENT_MESSAGES.speciesNotFound, 404, ['speciesId'], 'PATIENT_SPECIES_NOT_FOUND');
      if (!species.isActive) throw fail(PATIENT_MESSAGES.speciesInactive, 409, ['speciesId'], 'PATIENT_SPECIES_INACTIVE');
      result.species = { id: species.id, name: species.name };
    }

    if (breedChanged) {
      const breed = await this.breedRepository.findById(requested.breedId!);
      if (!breed) throw fail(PATIENT_MESSAGES.breedNotFound, 404, ['breedId'], 'PATIENT_BREED_NOT_FOUND');
      if (breed.speciesId !== speciesId) throw fail(PATIENT_MESSAGES.breedMismatch, 400, ['breedId'], 'PATIENT_BREED_MISMATCH');
      if (!breed.isActive) throw fail(PATIENT_MESSAGES.breedInactive, 409, ['breedId'], 'PATIENT_BREED_INACTIVE');
      result.breed = { id: breed.id, name: breed.name };
    } else if (current.breed.speciesId !== speciesId) {
      // Cambia la especie pero se mantiene una raza de la especie anterior.
      throw fail(PATIENT_MESSAGES.breedMismatch, 400, ['breedId'], 'PATIENT_BREED_MISMATCH');
    }
    return result;
  }
}

// En la auditoría la especie y la raza se guardan por nombre.
function renameCatalogKeys(values: AuditValues): Prisma.InputJsonValue {
  const { speciesId, breedId, ...rest } = values;
  return {
    ...rest,
    ...(speciesId !== undefined ? { species: speciesId } : {}),
    ...(breedId !== undefined ? { breed: breedId } : {}),
  } as Prisma.InputJsonValue;
}
