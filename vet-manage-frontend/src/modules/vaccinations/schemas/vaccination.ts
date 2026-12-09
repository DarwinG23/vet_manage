import type { RegisterVaccinationDraft, Vaccination, VaccineOption } from '../types';

// Mismos mensajes y reglas que el API (vaccination-rules.ts).
export const VACCINATION_MESSAGES = {
  registered: 'Vacunación registrada exitosamente',
  updated: 'Vacunación actualizada correctamente',
  noChanges: 'No se detectaron cambios para guardar',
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
  voided: 'No es posible editar una vacunación anulada',
} as const;

// Aviso para QA mientras la selección de vacuna use la lista fija (decisión del PO, 02/12/2026).
export const VACCINE_SELECTOR_PENDING_NOTICE =
  'Selección de vacuna en desarrollo: por ahora se usa una lista fija; se conectará con el inventario (Módulo 3). Este apartado no forma parte de las pruebas de QA.';

export const OBSERVATIONS_MAX = 500;
const DOSE_PATTERN = /^(\d{1,4}(?:[.,]\d{1,2})?)\s*(ml|mg|tabletas?|dosis)$/i;
const LOT_PATTERN = /^[A-Za-z0-9-]{1,20}$/;
const DATE_PATTERN = /^(\d{2})-(\d{2})-(\d{4})$/;

export type VaccinationFormInput = {
  applicationDate: string;
  vaccineId: string;
  lot: string;
  dose: string;
  nextDoseDate: string;
  observations: string;
};
export type VaccinationField = keyof VaccinationFormInput;
export type VaccinationFieldErrors = Partial<Record<VaccinationField, string>>;

export const emptyVaccinationForm: VaccinationFormInput = {
  applicationDate: '',
  vaccineId: '',
  lot: '',
  dose: '',
  nextDoseDate: '',
  observations: '',
};

// Precarga la edición; los registros antiguos sin vaccineId se emparejan por nombre.
export function vaccinationToForm(vaccination: Vaccination, vaccines: VaccineOption[]): VaccinationFormInput {
  const byId = vaccination.vaccineId
    ? vaccines.find((vaccine) => vaccine.id === vaccination.vaccineId)
    : undefined;
  const byName = vaccines.find(
    (vaccine) => vaccine.name.trim().toLowerCase() === vaccination.vaccineName.trim().toLowerCase(),
  );
  return {
    applicationDate: vaccination.applicationDate,
    vaccineId: byId?.id ?? byName?.id ?? '',
    lot: vaccination.lot,
    dose: vaccination.dose,
    nextDoseDate: vaccination.nextDoseDate ?? '',
    observations: vaccination.observations ?? '',
  };
}

type Validation =
  | { valid: true; value: RegisterVaccinationDraft; errors: null; message: null }
  | { valid: false; value: null; errors: VaccinationFieldErrors; message: string };

// Día DD-MM-AAAA como número comparable (AAAAMMDD); null si no existe.
function dayNumber(value: string): number | null {
  const match = DATE_PATTERN.exec(value.trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return year * 10000 + month * 100 + day;
}

const todayNumber = (today: Date) => today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();

export function isValidDose(value: string): boolean {
  const match = DOSE_PATTERN.exec(value.trim());
  return Boolean(match) && Number(match![1].replace(',', '.')) > 0;
}

// Inserta los guiones mientras se escribe: "15052026" → "15-05-2026".
export function maskDate(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('-');
}

const fail = (field: VaccinationField, message: string): Validation =>
  ({ valid: false, value: null, errors: { [field]: message }, message });

export function validateVaccination(
  input: VaccinationFormInput,
  birthDate: string,
  today: Date = new Date(),
  options: { context?: 'create' | 'edit' } = {},
): Validation {
  const isEdit = options.context === 'edit';
  const required: VaccinationField[] = ['applicationDate', 'vaccineId', 'lot', 'dose'];
  const errors: VaccinationFieldErrors = {};
  for (const field of required) if (!input[field].trim()) errors[field] = 'Campo obligatorio';
  if (Object.keys(errors).length > 0) return { valid: false, value: null, errors, message: VACCINATION_MESSAGES.missing };

  const application = dayNumber(input.applicationDate);
  if (application === null) return fail('applicationDate', isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.invalidApplicationDate);
  if (application > todayNumber(today)) return fail('applicationDate', isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.futureApplicationDate);
  const birth = dayNumber(birthDate);
  if (birth !== null && application < birth) return fail('applicationDate', VACCINATION_MESSAGES.beforeBirth);

  if (input.nextDoseDate.trim()) {
    const next = dayNumber(input.nextDoseDate);
    if (next === null) return fail('nextDoseDate', isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.invalidNextDoseDate);
    if (next <= application) return fail('nextDoseDate', isEdit ? VACCINATION_MESSAGES.invalidDates : VACCINATION_MESSAGES.nextDoseNotAfter);
  }

  if (!isValidDose(input.dose)) return fail('dose', VACCINATION_MESSAGES.invalidDose);
  if (!LOT_PATTERN.test(input.lot.trim())) return fail('lot', VACCINATION_MESSAGES.invalidLot);
  if (input.observations.trim().length > OBSERVATIONS_MAX) return fail('observations', VACCINATION_MESSAGES.observationsTooLong);

  return {
    valid: true,
    value: {
      applicationDate: input.applicationDate.trim(),
      vaccineId: input.vaccineId,
      lot: input.lot.trim(),
      dose: input.dose.trim(),
      ...(input.nextDoseDate.trim() ? { nextDoseDate: input.nextDoseDate.trim() } : {}),
      ...(input.observations.trim() ? { observations: input.observations.trim() } : {}),
    },
    errors: null,
    message: null,
  };
}

// Fecha y hora del registro en la zona de la clínica: DD-MM-AAAA HH:mm.
export function formatRegisteredAt(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}-${part('month')}-${part('year')} ${part('hour')}:${part('minute')}`;
}

export function sortVaccinations(vaccinations: Vaccination[]): Vaccination[] {
  const dateKey = (value: string) => {
    const [day, month, year] = value.split('-').map(Number);
    return year * 10000 + month * 100 + day;
  };
  return [...vaccinations].sort((left, right) =>
    dateKey(right.applicationDate) - dateKey(left.applicationDate)
      || right.registeredAt.localeCompare(left.registeredAt),
  );
}

export const formatWeight = (weightKg: number) => `${String(weightKg).replace('.', ',')} kg`;

// DEF-S3-49: mientras se escribe, «Dosis» solo admite lo que puede llegar a ser una dosis válida:
// una cantidad (hasta 4 enteros y 2 decimales) y, después, el inicio de una unidad (ml, mg, tableta o dosis).
const DOSE_UNITS = ['ml', 'mg', 'tableta', 'tabletas', 'dosis'];
export function isDoseDraft(value: string): boolean {
  const match = /^(\d{0,4})([.,]\d{0,2})?( ?)([a-zA-Z]*)$/.exec(value);
  if (!match) return false;
  const [, amount, decimals, space, letters] = match;
  if (!amount && (decimals || space || letters)) return false;
  return !letters || DOSE_UNITS.some((unit) => unit.startsWith(letters.toLowerCase()));
}
