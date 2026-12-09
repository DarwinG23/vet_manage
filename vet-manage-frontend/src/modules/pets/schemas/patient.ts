import type { Gender, PatientChanges, PatientSearchItem, RegisterPatientDraft, ReproductiveStatus } from '../types';

// Mismos mensajes y reglas que el API (patient-rules.ts y birth-date.ts).
export const PATIENT_FORM_MESSAGES = {
  missing: 'Por favor, complete todos los campos obligatorios',
  clientRequired: 'Debe seleccionar un cliente registrado',
  invalidBirthDate: 'Fecha de nacimiento inválida',
  futureBirthDate: 'La fecha de nacimiento no puede ser posterior a la fecha actual',
  invalidWeight: 'El peso debe ser un número mayor que cero',
  invalidHeight: 'La talla debe ser un número mayor que cero',
  weightTooLarge: 'El peso no puede superar 1500 kg',
  heightTooLarge: 'La talla no puede superar 300 cm',
  invalidNameCharacters: 'El nombre solo admite letras, números, espacios, puntos, guiones y apóstrofos',
  invalidColorCharacters: 'El color solo admite letras, espacios, comas, guiones y barras',
} as const;

export const PATIENT_WEIGHT_MAX_KG = 1500;
export const PATIENT_HEIGHT_MAX_CM = 300;
export const MAX_PATIENT_AGE_YEARS = 50;

// DEF-S3-24: dice el límite y la edad que resultaría, para que se entienda qué está mal.
export const birthDateTooOldMessage = (ageYears: number) =>
  `La fecha de nacimiento supera la edad máxima permitida de ${MAX_PATIENT_AGE_YEARS} años`
  + (ageYears > MAX_PATIENT_AGE_YEARS ? ` (el paciente tendría ${ageYears} años)` : '');
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u;
const COLOR_PATTERN = /^\p{L}[\p{L} ,/-]*$/u;

export type PatientFormInput = {
  name: string;
  speciesId: string;
  breedId: string;
  gender: Gender | '';
  birthDate: string;
  weightKg: string;
  heightCm: string;
  reproductiveStatus: ReproductiveStatus | '';
  color: string;
  clientId: string;
};

export type PatientField = keyof PatientFormInput;
export type PatientFieldErrors = Partial<Record<PatientField, string>>;

type PatientValidation =
  | { valid: true; value: RegisterPatientDraft; errors: null; message: null }
  | { valid: false; value: null; errors: PatientFieldErrors; message: string };

export const emptyPatientForm: PatientFormInput = {
  name: '',
  speciesId: '',
  breedId: '',
  gender: '',
  birthDate: '',
  weightKg: '',
  heightCm: '',
  reproductiveStatus: '',
  color: '',
  clientId: '',
};

const REQUIRED: PatientField[] = ['name', 'speciesId', 'breedId', 'gender', 'birthDate', 'weightKg', 'heightCm', 'reproductiveStatus'];
const NUMBER_PATTERN = /^\d+([.,]\d+)?$/;

// Igual que el backend: DD-MM-YYYY, fecha existente, no futura y de hace como máximo 50 años.
// Devuelve el mensaje que corresponde al error, o null si la fecha es válida.
export function birthDateError(value: string, today: Date = new Date()): string | null {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value.trim());
  if (!match) return PATIENT_FORM_MESSAGES.invalidBirthDate;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return PATIENT_FORM_MESSAGES.invalidBirthDate;
  }
  const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (date.getTime() > endOfToday.getTime()) return PATIENT_FORM_MESSAGES.futureBirthDate;
  // El 29-02 pasa al 28-02 cuando hace 50 años no fue bisiesto.
  const oldestYear = today.getFullYear() - MAX_PATIENT_AGE_YEARS;
  const lastDay = new Date(oldestYear, today.getMonth() + 1, 0).getDate();
  const oldest = new Date(oldestYear, today.getMonth(), Math.min(today.getDate(), lastDay));
  if (date.getTime() < oldest.getTime()) return birthDateTooOldMessage(fullYears(date, endOfToday));
  return null;
}

export const isValidBirthDate = (value: string, today: Date = new Date()): boolean => birthDateError(value, today) === null;

// Años cumplidos entre dos fechas.
function fullYears(from: Date, to: Date): number {
  const years = to.getFullYear() - from.getFullYear();
  const reached = to.getMonth() > from.getMonth() || (to.getMonth() === from.getMonth() && to.getDate() >= from.getDate());
  return reached ? years : years - 1;
}

// Acepta coma o punto como separador decimal; devuelve NaN si no es un número positivo válido.
export function parseMeasure(value: string): number {
  const trimmed = value.trim();
  return NUMBER_PATTERN.test(trimmed) ? Number(trimmed.replace(',', '.')) : Number.NaN;
}

// DEF-S3-26: mientras se escribe, deja solo dígitos y un separador decimal con hasta 2 decimales.
export function sanitizeMeasureInput(value: string): string {
  const cleaned = value.replace(/[^\d.,]/g, '');
  const match = /^(\d{0,4})([.,]\d{0,2})?/.exec(cleaned);
  return match ? `${match[1]}${match[2] ?? ''}` : '';
}

// Inserta los guiones mientras se escribe: "10052024" → "10-05-2024".
export function maskBirthDate(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('-');
}

type RuleFields = Pick<PatientFormInput, 'name' | 'color' | 'birthDate' | 'weightKg' | 'heightCm'>;
type RuleField = 'name' | 'color' | 'birthDate' | 'weightKg' | 'heightCm';
type RulesResult =
  | { ok: true; weightKg: number; heightCm: number }
  | { ok: false; errors: Partial<Record<RuleField, string>>; message: string };

// Reglas comunes al registro y la edición: fecha (DEF-S3-24), peso y talla (DEF-S3-22) y caracteres de nombre
// y color (DEF-S3-27). Cada error queda bajo su campo con un mensaje propio; `message` es el primero de ellos.
function rulesError(input: RuleFields, today: Date): RulesResult {
  const errors: Partial<Record<RuleField, string>> = {};
  const birthDate = birthDateError(input.birthDate, today);
  if (birthDate) errors.birthDate = birthDate;

  const weightKg = parseMeasure(input.weightKg);
  const heightCm = parseMeasure(input.heightCm);
  if (!(weightKg > 0)) errors.weightKg = PATIENT_FORM_MESSAGES.invalidWeight;
  else if (weightKg > PATIENT_WEIGHT_MAX_KG) errors.weightKg = PATIENT_FORM_MESSAGES.weightTooLarge;
  if (!(heightCm > 0)) errors.heightCm = PATIENT_FORM_MESSAGES.invalidHeight;
  else if (heightCm > PATIENT_HEIGHT_MAX_CM) errors.heightCm = PATIENT_FORM_MESSAGES.heightTooLarge;

  if (!NAME_PATTERN.test(input.name.trim())) errors.name = PATIENT_FORM_MESSAGES.invalidNameCharacters;
  const color = input.color.trim();
  if (color && !COLOR_PATTERN.test(color)) errors.color = PATIENT_FORM_MESSAGES.invalidColorCharacters;

  const first = (['name', 'birthDate', 'weightKg', 'heightCm', 'color'] as const).find((field) => errors[field]);
  return first ? { ok: false, errors, message: errors[first]! } : { ok: true, weightKg, heightCm };
}

export function validatePatientDraft(input: PatientFormInput, today: Date = new Date()): PatientValidation {
  const errors: PatientFieldErrors = {};

  for (const field of REQUIRED) {
    if (!input[field].trim()) errors[field] = 'Campo obligatorio';
  }
  if (!input.clientId) errors.clientId = PATIENT_FORM_MESSAGES.clientRequired;

  const missingOthers = REQUIRED.some((field) => errors[field]);
  if (missingOthers) return { valid: false, value: null, errors, message: PATIENT_FORM_MESSAGES.missing };
  if (errors.clientId) return { valid: false, value: null, errors, message: PATIENT_FORM_MESSAGES.clientRequired };

  const rules = rulesError(input, today);
  if (!rules.ok) return { valid: false, value: null, errors: rules.errors, message: rules.message };
  const { weightKg, heightCm } = rules;

  return {
    valid: true,
    value: {
      name: input.name.trim(),
      speciesId: input.speciesId,
      breedId: input.breedId,
      gender: input.gender as Gender,
      birthDate: input.birthDate.trim(),
      weightKg,
      heightCm,
      reproductiveStatus: input.reproductiveStatus as ReproductiveStatus,
      color: input.color.trim() || undefined,
      clientId: input.clientId,
    },
    errors: null,
    message: null,
  };
}

// ---------- Actualización del paciente (HU-08) ----------

export const PATIENT_EDIT_MESSAGES = {
  noChanges: 'No hay cambios para guardar',
} as const;

export type PatientEditInput = Omit<PatientFormInput, 'clientId'>;
type PatientEditField = keyof PatientEditInput;
type PatientEditErrors = Partial<Record<PatientEditField, string>>;

type PatientEditValidation =
  | { valid: true; changes: PatientChanges; errors: null; message: null }
  | { valid: false; changes: null; errors: PatientEditErrors; message: string };

// Datos del paciente en el formato del formulario, para precargar la edición.
export function toPatientEditInput(patient: PatientSearchItem): PatientEditInput {
  return {
    name: patient.name,
    speciesId: patient.species.id,
    breedId: patient.breed.id,
    gender: patient.gender,
    birthDate: patient.birthDate,
    weightKg: String(patient.weightKg),
    heightCm: String(patient.heightCm),
    reproductiveStatus: patient.reproductiveStatus,
    color: patient.color ?? '',
  };
}

// Mismas reglas que el registro; devuelve solo los campos que cambiaron.
export function validatePatientChanges(
  initial: PatientEditInput,
  input: PatientEditInput,
  today: Date = new Date(),
): PatientEditValidation {
  const errors: PatientEditErrors = {};
  for (const field of REQUIRED) {
    const key = field as PatientEditField;
    if (!input[key].trim()) errors[key] = 'Campo obligatorio';
  }
  if (Object.keys(errors).length > 0) return { valid: false, changes: null, errors, message: PATIENT_FORM_MESSAGES.missing };

  const rules = rulesError(input, today);
  if (!rules.ok) return { valid: false, changes: null, errors: rules.errors, message: rules.message };
  const { weightKg, heightCm } = rules;

  const changes: PatientChanges = {};
  const name = input.name.trim();
  if (name !== initial.name.trim()) changes.name = name;
  if (input.speciesId !== initial.speciesId) changes.speciesId = input.speciesId;
  if (input.breedId !== initial.breedId) changes.breedId = input.breedId;
  if (input.gender !== initial.gender) changes.gender = input.gender as Gender;
  if (input.birthDate.trim() !== initial.birthDate) changes.birthDate = input.birthDate.trim();
  if (weightKg !== parseMeasure(initial.weightKg)) changes.weightKg = weightKg;
  if (heightCm !== parseMeasure(initial.heightCm)) changes.heightCm = heightCm;
  if (input.reproductiveStatus !== initial.reproductiveStatus) {
    changes.reproductiveStatus = input.reproductiveStatus as ReproductiveStatus;
  }
  const color = input.color.trim();
  if (color !== initial.color.trim()) changes.color = color || null;

  return { valid: true, changes, errors: null, message: null };
}
