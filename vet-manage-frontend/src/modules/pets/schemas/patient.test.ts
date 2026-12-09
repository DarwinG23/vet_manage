import { describe, expect, it } from 'vitest';
import {
  emptyPatientForm,
  birthDateError,
  isValidBirthDate,
  maskBirthDate,
  parseMeasure,
  PATIENT_FORM_MESSAGES,
  sanitizeMeasureInput,
  toPatientEditInput,
  validatePatientChanges,
  validatePatientDraft,
} from './patient';
import type { PatientFormInput } from './patient';

const today = new Date(2026, 10, 19, 15);

const validForm = (overrides: Partial<PatientFormInput> = {}): PatientFormInput => ({
  name: '  Firulais  ',
  speciesId: 'sp-1',
  breedId: 'br-1',
  gender: 'MALE',
  birthDate: '10-05-2024',
  weightKg: '12,5',
  heightCm: '45',
  reproductiveStatus: 'STERILIZED',
  color: '',
  clientId: 'cl-1',
  ...overrides,
});

describe('validatePatientDraft', () => {
  it('devuelve el borrador normalizado y omite el color vacío', () => {
    const result = validatePatientDraft(validForm(), today);

    expect(result.valid).toBe(true);
    expect(result.value).toEqual({
      name: 'Firulais',
      speciesId: 'sp-1',
      breedId: 'br-1',
      gender: 'MALE',
      birthDate: '10-05-2024',
      weightKg: 12.5,
      heightCm: 45,
      reproductiveStatus: 'STERILIZED',
      color: undefined,
      clientId: 'cl-1',
    });
  });

  it('marca todos los obligatorios vacíos con el mensaje general', () => {
    const result = validatePatientDraft(emptyPatientForm, today);

    expect(result.message).toBe(PATIENT_FORM_MESSAGES.missing);
    expect(Object.keys(result.errors ?? {})).toEqual(expect.arrayContaining([
      'name', 'speciesId', 'breedId', 'gender', 'birthDate', 'weightKg', 'heightCm', 'reproductiveStatus', 'clientId',
    ]));
  });

  it('pide el cliente cuando es lo único que falta', () => {
    const result = validatePatientDraft(validForm({ clientId: '' }), today);

    expect(result.message).toBe(PATIENT_FORM_MESSAGES.clientRequired);
    expect(result.errors).toEqual({ clientId: PATIENT_FORM_MESSAGES.clientRequired });
  });

  it('rechaza una fecha inválida', () => {
    const result = validatePatientDraft(validForm({ birthDate: '31-02-2024' }), today);

    expect(result.message).toBe(PATIENT_FORM_MESSAGES.invalidBirthDate);
    expect(result.errors).toEqual({ birthDate: PATIENT_FORM_MESSAGES.invalidBirthDate });
  });

  it.each([
    [{ weightKg: '0' }, { weightKg: PATIENT_FORM_MESSAGES.invalidWeight }],
    [{ heightCm: '-2' }, { heightCm: PATIENT_FORM_MESSAGES.invalidHeight }],
    [{ weightKg: 'abc', heightCm: '1.2.3' },
      { weightKg: PATIENT_FORM_MESSAGES.invalidWeight, heightCm: PATIENT_FORM_MESSAGES.invalidHeight }],
  ])('rechaza medidas inválidas %j con un mensaje propio por campo', (override, errors) => {
    const result = validatePatientDraft(validForm(override), today);

    expect(result.errors).toEqual(errors);
    expect(result.message).toBe(Object.values(errors)[0]);
  });

  it('marca a la vez todos los campos con reglas incumplidas, cada uno con su mensaje', () => {
    const result = validatePatientDraft(validForm({ birthDate: '01-01-1900', weightKg: '1501', name: 'Luna@@' }), today);

    expect(result.errors).toEqual({
      birthDate: 'La fecha de nacimiento supera la edad máxima permitida de 50 años (el paciente tendría 126 años)',
      weightKg: PATIENT_FORM_MESSAGES.weightTooLarge,
      name: PATIENT_FORM_MESSAGES.invalidNameCharacters,
    });
  });
});

describe('birthDateError', () => {
  it.each([
    ['formato incorrecto', '2024-05-10', PATIENT_FORM_MESSAGES.invalidBirthDate],
    ['fecha inexistente', '31-02-2024', PATIENT_FORM_MESSAGES.invalidBirthDate],
    ['fecha futura', '20-11-2026', PATIENT_FORM_MESSAGES.futureBirthDate],
    ['50 años y un día', '18-11-1976', 'La fecha de nacimiento supera la edad máxima permitida de 50 años'],
    ['01-01-1900', '01-01-1900', 'La fecha de nacimiento supera la edad máxima permitida de 50 años (el paciente tendría 126 años)'],
    ['fecha válida', '10-05-2024', null],
  ])('mensaje según el error: %s', (_, value, message) => {
    expect(birthDateError(value, today)).toBe(message);
  });
});

describe('isValidBirthDate', () => {
  it.each(['10-05-2024', '19-11-2026', '29-02-2024'])('acepta %s', (value) => {
    expect(isValidBirthDate(value, today)).toBe(true);
  });

  it.each(['2024-05-10', '10/05/2024', '31-02-2024', '29-02-2023', '20-11-2026'])('rechaza %s', (value) => {
    expect(isValidBirthDate(value, today)).toBe(false);
  });
});

describe('parseMeasure', () => {
  it('acepta punto o coma decimal', () => {
    expect(parseMeasure('12.5')).toBe(12.5);
    expect(parseMeasure('12,5')).toBe(12.5);
  });

  it('devuelve NaN para textos no numéricos', () => {
    expect(parseMeasure('abc')).toBeNaN();
    expect(parseMeasure('')).toBeNaN();
  });
});

describe('maskBirthDate', () => {
  it('inserta los guiones y descarta lo que no es dígito', () => {
    expect(maskBirthDate('1005')).toBe('10-05');
    expect(maskBirthDate('10052024')).toBe('10-05-2024');
    expect(maskBirthDate('10/05/2024 extra')).toBe('10-05-2024');
  });
});

describe('defectos Sprint 3 (HU-08)', () => {
  // DEF-S3-22
  it.each([
    ['peso 1500 kg y talla 300 cm', { weightKg: '1500', heightCm: '300' }, null],
    ['peso 1500,01 kg', { weightKg: '1500,01' }, PATIENT_FORM_MESSAGES.weightTooLarge],
    ['talla 300,01 cm', { heightCm: '300,01' }, PATIENT_FORM_MESSAGES.heightTooLarge],
    ['talla 9999,99 cm', { heightCm: '9999,99' }, PATIENT_FORM_MESSAGES.heightTooLarge],
  ])('límites de peso y talla: %s', (_, overrides, message) => {
    const result = validatePatientDraft(validForm(overrides), today);
    expect(result.valid ? null : result.message).toBe(message);
  });

  // DEF-S3-24 (hoy es 19-11-2026)
  it('acepta una fecha de hace exactamente 50 años y rechaza un día antes y el 01-01-1900', () => {
    expect(isValidBirthDate('19-11-1976', today)).toBe(true);
    expect(isValidBirthDate('18-11-1976', today)).toBe(false);
    expect(isValidBirthDate('01-01-1900', today)).toBe(false);
  });

  // DEF-S3-27
  it.each([
    ['nombre con @@', { name: 'Luna@@' }, PATIENT_FORM_MESSAGES.invalidNameCharacters],
    ['color con @@', { color: 'Blanco@@' }, PATIENT_FORM_MESSAGES.invalidColorCharacters],
    ['nombre «Firulais Jr.»', { name: 'Firulais Jr.' }, null],
    ['color «Café con blanco»', { color: 'Café con blanco' }, null],
  ])('caracteres permitidos: %s', (_, overrides, message) => {
    const result = validatePatientDraft(validForm(overrides), today);
    expect(result.valid ? null : result.message).toBe(message);
  });

  it('la edición aplica las mismas reglas', () => {
    const initial = toPatientEditInput({
      id: 'p1', code: 'PAC-000001', name: 'Luna', gender: 'FEMALE', birthDate: '10-05-2024', weightKg: 4, heightCm: 25,
      reproductiveStatus: 'UNKNOWN', color: 'Blanco', status: 'ACTIVE',
      client: { firstName: 'Ana', lastName: 'Ruiz', identification: '1105016669', status: 'ACTIVE' },
      species: { id: 'sp-1', name: 'Felino' }, breed: { id: 'br-1', name: 'Mestizo' },
    } as never);

    expect(validatePatientChanges(initial, { ...initial, name: 'Luna@@' }, today).message).toBe(PATIENT_FORM_MESSAGES.invalidNameCharacters);
    expect(validatePatientChanges(initial, { ...initial, heightCm: '9999.99' }, today).message).toBe(PATIENT_FORM_MESSAGES.heightTooLarge);
    expect(validatePatientChanges(initial, { ...initial, birthDate: '01-01-1900' }, today).message)
      .toBe('La fecha de nacimiento supera la edad máxima permitida de 50 años (el paciente tendría 126 años)');
  });

  // DEF-S3-26
  it.each([
    ['abc', ''],
    ['12a', '12'],
    ['12.5', '12.5'],
    ['12,555', '12,55'],
    ['1.2.3', '1.2'],
    ['xyz45', '45'],
  ])('al escribir «%s» en peso o talla queda «%s»', (typed, expected) => {
    expect(sanitizeMeasureInput(typed)).toBe(expected);
  });
});
