import { ApiException } from '../../../common/errors/api-exception.js';
import type { DoseUnit } from '../../../generated/prisma/client.js';
import { CLINIC_TIME_ZONE, clinicToday } from '../../pets/services/patients/birth-date.js';
import { appliesToSpecies, type VaccineCatalog } from '../catalog/vaccine-catalog.js';

export const VACCINATION_MESSAGES = {
  registered: 'Vacunación registrada exitosamente',
  updated: 'Vacunación actualizada correctamente',
  noChanges: 'No se detectaron cambios para guardar',
  listed: 'Vacunaciones consultadas correctamente',
  changesListed: 'Historial de cambios consultado correctamente',
  vaccinationNotFound: 'Vacunación no encontrada',
  missing: 'Por favor, complete todos los campos obligatorios',
  invalidApplicationDate: 'Fecha de aplicación inválida',
  futureApplicationDate: 'La fecha de aplicación no puede ser posterior a la fecha actual',
  beforeBirth: 'La fecha de aplicación no puede ser anterior a la fecha de nacimiento del paciente',
  invalidNextDoseDate: 'Fecha de la próxima vacuna inválida',
  nextDoseNotAfter: 'La fecha de la próxima vacuna debe ser posterior a la fecha de aplicación',
  invalidDates: 'Las fechas ingresadas no son válidas',
  invalidDose: 'La dosis debe ser una cantidad mayor a cero con su unidad (ml, mg, tableta o dosis)',
  invalidLot: 'El lote solo admite letras, números y guiones, hasta 20 caracteres',
  observationsTooLong: 'Las observaciones no pueden superar 500 caracteres',
  vaccineUnavailable: 'La vacuna seleccionada no está disponible',
  // DEF-S3-47 y DEF-S3-48.
  speciesMismatch: 'La vacuna seleccionada no corresponde a la especie del paciente',
  duplicate: 'Ya existe una vacunación con la misma vacuna, fecha de aplicación y lote para este paciente',
  voided: 'No es posible editar una vacunación anulada',
  patientNotFound: 'Paciente no encontrado',
  patientNotActive: 'Solo se pueden registrar vacunaciones de pacientes activos',
  patientNotActiveEdit: 'Solo se pueden editar vacunaciones de pacientes activos',
} as const;

export const OBSERVATIONS_MAX = 500;
export const REQUIRED_FIELDS = ['applicationDate', 'vaccineId', 'lot', 'dose'] as const;

export const VACCINATION_CHANGE_FIELD_LABELS = {
  applicationDate: 'Fecha de aplicación',
  vaccine: 'Vacuna',
  laboratory: 'Laboratorio',
  lot: 'Lote',
  dose: 'Dosis',
  nextDoseDate: 'Próxima vacuna',
  observations: 'Observaciones',
} as const;

export type VaccinationChangeField = keyof typeof VACCINATION_CHANGE_FIELD_LABELS;

export type VaccinationFieldsDto = {
  applicationDate?: unknown;
  vaccineId?: unknown;
  lot?: unknown;
  dose?: unknown;
  nextDoseDate?: unknown;
  observations?: unknown;
};

export type ValidatedVaccinationFields = {
  vaccineId: string;
  productId: string | null;
  vaccineName: string;
  laboratory: string;
  lot: string;
  doseAmount: number;
  doseUnit: DoseUnit;
  applicationDate: Date;
  nextDoseDate: Date | null;
  observations: string | null;
};

const DATE_PATTERN = /^(\d{2})-(\d{2})-(\d{4})$/;
const LOT_PATTERN = /^[A-Za-z0-9-]{1,20}$/;
// Hasta 4 enteros y 2 decimales (máximo 9999,99), coma o punto, y una unidad permitida.
const DOSE_PATTERN = /^(\d{1,4}(?:[.,]\d{1,2})?)\s*(ml|mg|tabletas?|dosis)$/i;

const UNITS: Record<string, DoseUnit> = { ml: 'ML', mg: 'MG', tableta: 'TABLET', tabletas: 'TABLET', dosis: 'DOSE' };
export const DOSE_UNIT_LABELS: Record<DoseUnit, string> = { ML: 'ml', MG: 'mg', TABLET: 'tableta', DOSE: 'dosis' };

export const fail = (message: string, status: number, fields: string[], code: string) =>
  new ApiException(message, status, fields, code);

export const isBlank = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

// Fecha DD-MM-AAAA existente, como medianoche UTC. null si el formato o el día no existen.
export function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = DATE_PATTERN.exec(value.trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return exists ? date : null;
}

export function formatDate(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${date.getUTCFullYear()}`;
}

// «Hoy» en la zona horaria de la clínica, no en la del servidor.
export const isAfterToday = (date: Date, now: Date = new Date()) => date.getTime() > clinicToday(now);

export function parseDose(value: unknown): { amount: number; unit: DoseUnit } | null {
  if (typeof value !== 'string') return null;
  const match = DOSE_PATTERN.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  if (!(amount > 0)) return null;
  return { amount, unit: UNITS[match[2].toLowerCase()] };
}

export const isValidLot = (value: string) => LOT_PATTERN.test(value);

export const formatDose = (amount: number, unit: DoseUnit) => `${String(amount).replace('.', ',')} ${DOSE_UNIT_LABELS[unit]}`;

// Validación compartida por el registro (HU-21) y la edición (HU-22).
export async function validateVaccinationFields(
  dto: VaccinationFieldsDto,
  patient: { birthDate: Date; speciesName: string },
  catalog: VaccineCatalog,
  options: { context?: 'create' | 'edit' } = {},
): Promise<ValidatedVaccinationFields> {
  const isEdit = options.context === 'edit';
  const missing = REQUIRED_FIELDS.filter((field) => isBlank(dto[field]));
  if (missing.length > 0) throw fail(VACCINATION_MESSAGES.missing, 400, [...missing], 'VACCINATION_MISSING_FIELDS');

  const applicationDate = parseDate(dto.applicationDate);
  if (!applicationDate) {
    throw fail(
      isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.invalidApplicationDate,
      400,
      ['applicationDate'],
      'VACCINATION_INVALID_APPLICATION_DATE',
    );
  }
  if (isAfterToday(applicationDate)) {
    throw fail(
      isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.futureApplicationDate,
      400,
      ['applicationDate'],
      'VACCINATION_FUTURE_APPLICATION_DATE',
    );
  }
  if (applicationDate.getTime() < patient.birthDate.getTime()) {
    throw fail(VACCINATION_MESSAGES.beforeBirth, 400, ['applicationDate'], 'VACCINATION_BEFORE_BIRTH');
  }

  let nextDoseDate: Date | null = null;
  if (!isBlank(dto.nextDoseDate)) {
    nextDoseDate = parseDate(dto.nextDoseDate);
    if (!nextDoseDate) {
      throw fail(
        isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.invalidNextDoseDate,
        400,
        ['nextDoseDate'],
        'VACCINATION_INVALID_NEXT_DOSE_DATE',
      );
    }
    if (nextDoseDate.getTime() <= applicationDate.getTime()) {
      throw fail(
        isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.nextDoseNotAfter,
        400,
        ['nextDoseDate'],
        'VACCINATION_NEXT_DOSE_NOT_AFTER',
      );
    }
  }

  const dose = parseDose(dto.dose);
  if (!dose) throw fail(VACCINATION_MESSAGES.invalidDose, 400, ['dose'], 'VACCINATION_INVALID_DOSE');

  const lot = typeof dto.lot === 'string' ? dto.lot.trim() : '';
  if (!isValidLot(lot)) throw fail(VACCINATION_MESSAGES.invalidLot, 400, ['lot'], 'VACCINATION_INVALID_LOT');

  let observations: string | null = null;
  if (!isBlank(dto.observations)) {
    observations = String(dto.observations).trim();
    if (observations.length > OBSERVATIONS_MAX) {
      throw fail(VACCINATION_MESSAGES.observationsTooLong, 400, ['observations'], 'VACCINATION_OBSERVATIONS_TOO_LONG');
    }
  }

  const vaccine = await catalog.findById(String(dto.vaccineId).trim());
  if (!vaccine) throw fail(VACCINATION_MESSAGES.vaccineUnavailable, 400, ['vaccineId'], 'VACCINATION_VACCINE_UNAVAILABLE');
  if (!appliesToSpecies(vaccine, patient.speciesName)) {
    throw fail(VACCINATION_MESSAGES.speciesMismatch, 400, ['vaccineId'], 'VACCINATION_SPECIES_MISMATCH');
  }

  return {
    vaccineId: vaccine.id,
    productId: vaccine.productId,
    vaccineName: vaccine.name,
    laboratory: vaccine.laboratory,
    lot,
    doseAmount: dose.amount,
    doseUnit: dose.unit,
    applicationDate,
    nextDoseDate,
    observations,
  };
}

// Fecha y hora en la zona de la clínica: DD-MM-AAAA HH:mm.
export function formatClinicDateTime(date: Date, timeZone: string = CLINIC_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}-${part('month')}-${part('year')} ${part('hour')}:${part('minute')}`;
}
