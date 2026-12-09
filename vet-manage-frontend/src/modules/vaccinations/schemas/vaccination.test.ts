import { describe, expect, it } from 'vitest';
import { emptyVaccinationForm, isDoseDraft, formatRegisteredAt, formatWeight, maskDate, sortVaccinations, vaccinationToForm, validateVaccination } from './vaccination';

const TODAY = new Date(2026, 11, 2, 10, 0); // 02-12-2026 local
const BIRTH = '10-05-2024';
const valid = { ...emptyVaccinationForm, applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'A123', dose: '1 ml' };

const check = (input: Partial<typeof valid>) => validateVaccination({ ...valid, ...input }, BIRTH, TODAY);

describe('validateVaccination (HU-21)', () => {
  it('acepta los datos válidos y omite los opcionales vacíos', () => {
    expect(check({})).toMatchObject({
      valid: true,
      value: { applicationDate: '15-05-2026', vaccineId: 'static-rabia', lot: 'A123', dose: '1 ml' },
    });
    expect(check({}).value).not.toHaveProperty('nextDoseDate');
  });

  it('marca todos los obligatorios vacíos', () => {
    const result = validateVaccination(emptyVaccinationForm, BIRTH, TODAY);

    expect(result.message).toBe('Por favor, complete todos los campos obligatorios');
    expect(Object.keys(result.errors ?? {})).toEqual(['applicationDate', 'vaccineId', 'lot', 'dose']);
  });

  it.each([
    ['fecha futura', { applicationDate: '03-12-2026' }, 'La fecha de aplicación no puede ser posterior a la fecha actual'],
    ['fecha inexistente', { applicationDate: '31-02-2026' }, 'Fecha de aplicación inválida'],
    ['antes del nacimiento', { applicationDate: '09-05-2024' }, 'La fecha de aplicación no puede ser anterior a la fecha de nacimiento del paciente'],
    ['próxima igual', { nextDoseDate: '15-05-2026' }, 'La fecha de la próxima vacuna debe ser posterior a la fecha de aplicación'],
    ['dosis 0 ml', { dose: '0 ml' }, 'La dosis debe ser una cantidad mayor a cero con su unidad (ml, mg, tableta o dosis)'],
    ['dosis sin unidad', { dose: '1' }, 'La dosis debe ser una cantidad mayor a cero con su unidad (ml, mg, tableta o dosis)'],
    ['lote con símbolos', { lot: 'A 12#' }, 'El lote solo admite letras, números y guiones, hasta 20 caracteres'],
    ['lote de 21', { lot: 'A'.repeat(21) }, 'El lote solo admite letras, números y guiones, hasta 20 caracteres'],
    ['observaciones de 501', { observations: 'o'.repeat(501) }, 'Las observaciones no pueden superar 500 caracteres'],
  ])('rechaza %s', (_, input, message) => {
    expect(check(input)).toMatchObject({ valid: false, message });
  });

  it('en edición usa el mensaje de HU-22 para fechas inválidas (Esc. 8)', () => {
    expect(validateVaccination({ ...valid, applicationDate: '03-12-2026' }, BIRTH, TODAY, { context: 'edit' })).toMatchObject({
      valid: false,
      errors: { applicationDate: 'Las fechas ingresadas no son válidas' },
      message: 'Las fechas ingresadas no son válidas',
    });
    expect(validateVaccination({ ...valid, nextDoseDate: '15-05-2026' }, BIRTH, TODAY, { context: 'edit' })).toMatchObject({
      valid: false,
      errors: { nextDoseDate: 'Las fechas ingresadas no son válidas' },
      message: 'Las fechas ingresadas no son válidas',
    });
    expect(validateVaccination({ ...valid, nextDoseDate: '14-05-2026' }, BIRTH, TODAY, { context: 'edit' })).toMatchObject({
      valid: false,
      errors: { nextDoseDate: 'Las fechas ingresadas no son válidas' },
      message: 'Las fechas ingresadas no son válidas',
    });
  });

  it.each([
    ['aplicación hoy', { applicationDate: '02-12-2026' }],
    ['aplicación el día del nacimiento', { applicationDate: '10-05-2024' }],
    ['próxima un día después', { nextDoseDate: '16-05-2026' }],
    ['dosis 0,01 ml', { dose: '0,01 ml' }],
    ['dosis 9999.99 mg', { dose: '9999.99 mg' }],
    ['lote de 20', { lot: 'A'.repeat(20) }],
    ['observaciones de 500', { observations: 'o'.repeat(500) }],
  ])('acepta el valor límite: %s', (_, input) => {
    expect(check(input).valid).toBe(true);
  });
});

describe('vaccinationToForm (HU-22)', () => {
  const vaccines = [
    { id: 'static-rabia', name: 'Rabia', laboratory: 'Zoetis' },
    { id: 'static-triple-felina', name: 'Triple felina', laboratory: 'Boehringer Ingelheim' },
  ];
  const vaccination = {
    id: 'v-1',
    vaccineId: 'static-rabia',
    vaccineName: 'Rabia',
    laboratory: 'Zoetis',
    lot: 'A123',
    dose: '1 ml',
    doseAmount: 1,
    doseUnit: 'ML' as const,
    applicationDate: '15-05-2026',
    nextDoseDate: '15-05-2027',
    observations: null,
    status: 'ACTIVE' as const,
    voidReason: null,
    voidedAt: null,
    voidedBy: null,
    appliedBy: { id: 'u-vet', fullName: 'Valeria Veterinaria QA' },
    registeredAt: '2026-05-15T16:30:00.000Z',
  };

  it('precarga los valores actuales', () => {
    expect(vaccinationToForm(vaccination, vaccines)).toEqual({
      applicationDate: '15-05-2026',
      vaccineId: 'static-rabia',
      lot: 'A123',
      dose: '1 ml',
      nextDoseDate: '15-05-2027',
      observations: '',
    });
  });

  it('empareja por nombre cuando el registro antiguo no tiene vaccineId', () => {
    expect(vaccinationToForm({ ...vaccination, vaccineId: null }, vaccines).vaccineId).toBe('static-rabia');
  });

  it('deja la vacuna vacía si no hay coincidencia por nombre', () => {
    expect(vaccinationToForm({ ...vaccination, vaccineId: null, vaccineName: 'Otra' }, vaccines).vaccineId).toBe('');
  });
});

describe('formatos', () => {
  it('pone guiones en la fecha mientras se escribe', () => {
    expect(maskDate('15052026')).toBe('15-05-2026');
  });

  it('muestra la fecha y hora de registro en la zona de la clínica (DD-MM-AAAA HH:mm)', () => {
    expect(formatRegisteredAt('2026-05-15T16:30:00.000Z')).toBe('15-05-2026 11:30');
  });

  it('muestra el peso con coma decimal', () => {
    expect(formatWeight(12.5)).toBe('12,5 kg');
  });
});

describe('sortVaccinations (HU-23)', () => {
  const vaccination = (id: string, applicationDate: string, registeredAt: string) => ({
    id,
    vaccineId: 'static-rabia',
    vaccineName: 'Rabia',
    laboratory: 'Zoetis',
    lot: id,
    dose: '1 ml',
    doseAmount: 1,
    doseUnit: 'ML' as const,
    applicationDate,
    nextDoseDate: null,
    observations: null,
    status: 'ACTIVE' as const,
    voidReason: null,
    voidedAt: null,
    voidedBy: null,
    appliedBy: { id: 'u-vet', fullName: 'Valeria Veterinaria QA' },
    registeredAt,
  });

  it('ordena por fecha de aplicación descendente y desempata por registro más reciente', () => {
    const ordered = sortVaccinations([
      vaccination('older', '10-03-2026', '2026-03-10T09:00:00.000Z'),
      vaccination('same-early', '15-05-2026', '2026-05-15T14:00:00.000Z'),
      vaccination('newest', '15-05-2026', '2026-05-15T19:30:00.000Z'),
    ]);

    expect(ordered.map(({ id }) => id)).toEqual(['newest', 'same-early', 'older']);
  });
});

describe('isDoseDraft (DEF-S3-49)', () => {
  it.each(['', '1', '1,', '1,5', '1 ', '1 m', '1 ml', '0.5mg', '2 tab', '2 tabletas', '1 DOSIS'])('admite «%s» mientras se escribe', (value) => {
    expect(isDoseDraft(value)).toBe(true);
  });

  it.each(['@@', 'abc', 'ml', '1 litro', '1@', '12345', '1,555', '1 ml!'])('rechaza «%s»', (value) => {
    expect(isDoseDraft(value)).toBe(false);
  });
});
