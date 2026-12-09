const BIRTH_DATE_PATTERN = /^(\d{2})-(\d{2})-(\d{4})$/;

// Zona horaria de la clínica: «hoy» no depende de la zona del servidor (el contenedor corre en UTC).
export const CLINIC_TIME_ZONE = 'America/Guayaquil';

// Día calendario de `now` en la zona de la clínica, como medianoche UTC.
export function clinicToday(now: Date = new Date(), timeZone: string = CLINIC_TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day'));
}

// DEF-S3-24: edad máxima aceptada para un paciente.
export const MAX_PATIENT_AGE_YEARS = 50;

// Mismo día y mes de hace `years` años en la zona de la clínica (el 29-02 pasa al 28-02 si ese año no es bisiesto).
export function clinicYearsAgo(years: number, now: Date = new Date()): number {
  const today = new Date(clinicToday(now));
  const year = today.getUTCFullYear() - years;
  const month = today.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(today.getUTCDate(), lastDay));
}

// Resultado de revisar una fecha de nacimiento: la fecha válida o el motivo del rechazo, para un mensaje preciso.
export type BirthDateCheck =
  | { ok: true; date: Date }
  | { ok: false; reason: 'invalid' | 'future' }
  | { ok: false; reason: 'tooOld'; ageYears: number };

// Años cumplidos entre dos días UTC.
function fullYearsBetween(from: Date, to: Date): number {
  const years = to.getUTCFullYear() - from.getUTCFullYear();
  const birthdayReached = to.getUTCMonth() > from.getUTCMonth()
    || (to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() >= from.getUTCDate());
  return birthdayReached ? years : years - 1;
}

// Revisa una fecha DD-MM-YYYY: debe existir, no ser posterior a hoy ni anterior a hace MAX_PATIENT_AGE_YEARS años
// (en la zona de la clínica).
export function inspectBirthDate(value: unknown, now: Date = new Date()): BirthDateCheck {
  if (typeof value !== 'string') return { ok: false, reason: 'invalid' };
  const match = BIRTH_DATE_PATTERN.exec(value.trim());
  if (!match) return { ok: false, reason: 'invalid' };

  const [, dd, mm, yyyy] = match;
  const day = Number(dd);
  const month = Number(mm);
  const year = Number(yyyy);
  const date = new Date(Date.UTC(year, month - 1, day));

  // Date.UTC desborda fechas como 31-02 al mes siguiente: si no coincide, no existe.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return { ok: false, reason: 'invalid' };
  }

  const today = clinicToday(now);
  if (date.getTime() > today) return { ok: false, reason: 'future' };
  if (date.getTime() < clinicYearsAgo(MAX_PATIENT_AGE_YEARS, now)) {
    return { ok: false, reason: 'tooOld', ageYears: fullYearsBetween(date, new Date(today)) };
  }

  return { ok: true, date };
}

// Convierte una fecha DD-MM-YYYY en Date (UTC); null si no pasa inspectBirthDate.
export function parseBirthDate(value: unknown, now: Date = new Date()): Date | null {
  const result = inspectBirthDate(value, now);
  return result.ok ? result.date : null;
}

// Formatea una fecha guardada (columna DATE, en UTC) como DD-MM-YYYY.
export function formatBirthDate(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${date.getUTCFullYear()}`;
}
