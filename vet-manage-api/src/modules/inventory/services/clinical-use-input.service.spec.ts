import { describe, expect, it } from 'vitest';
import { CLINICAL_USE_MESSAGES, validateClinicalUseInput } from './clinical-use-input.service.js';

const input = {
  appointmentId: '123e4567-e89b-42d3-a456-426614174000',
  productId: '123e4567-e89b-42d3-a456-426614174001',
  quantity: 3,
};

describe('validateClinicalUseInput (HU-07)', () => {
  it('acepta una salida completa', () => {
    expect(validateClinicalUseInput({ ...input, quantity: '3' })).toEqual({ valid: true, value: input, errors: {} });
  });

  it.each([0, '0', -1, '-1', 2.5, '2.5', 'abc', '', null, undefined, true, 2_147_483_648])(
    'escenario 3: rechaza la cantidad %s', (quantity) => {
      expect(validateClinicalUseInput({ ...input, quantity }).errors)
        .toEqual({ quantity: 'La cantidad utilizada debe ser un número entero mayor que cero' });
    },
  );

  it('exige la consulta y el producto', () => {
    expect(validateClinicalUseInput({ quantity: 1, productId: 'x' }).errors).toEqual({
      appointmentId: CLINICAL_USE_MESSAGES.appointmentRequired,
      productId: CLINICAL_USE_MESSAGES.productRequired,
    });
  });
});
