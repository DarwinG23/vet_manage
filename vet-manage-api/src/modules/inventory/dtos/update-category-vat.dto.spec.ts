import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CATEGORY_VAT_MESSAGES, validateCategoryVatRate } from '../services/category-vat-input.service.js';
import { UpdateCategoryVatDto } from './update-category-vat.dto.js';

describe('UpdateCategoryVatDto', () => {
  it.each(['0', '12', '15', '15.5', '15.25', '100', '100.00'])('accepts %s as a VAT percentage', async (vatRate) => {
    const input = Object.assign(new UpdateCategoryVatDto(), { vatRate });

    await expect(validate(input)).resolves.toHaveLength(0);
  });

  it.each([
    ['', CATEGORY_VAT_MESSAGES.required],
    [undefined, CATEGORY_VAT_MESSAGES.required],
    [null, CATEGORY_VAT_MESSAGES.required],
    ['texto', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15,25', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15..5', CATEGORY_VAT_MESSAGES.invalidCharacters],
    [12.5, CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['-5', CATEGORY_VAT_MESSAGES.negative],
    ['15.000', CATEGORY_VAT_MESSAGES.precision],
    ['15.9999', CATEGORY_VAT_MESSAGES.precision],
    ['101', CATEGORY_VAT_MESSAGES.overMaximum],
  ])('rejects unsupported VAT input %s with a specific message', async (vatRate, expectedMessage) => {
      const input = Object.assign(new UpdateCategoryVatDto(), { vatRate });

      const errors = await validate(input);
      expect(errors).not.toHaveLength(0);
      expect(errors[0].constraints).toMatchObject({ categoryVatRate: expectedMessage });
    },
  );

  it('shares the same backend VAT validator with direct service calls', () => {
    expect(validateCategoryVatRate('15.000')).toBe(CATEGORY_VAT_MESSAGES.precision);
    expect(validateCategoryVatRate('101')).toBe(CATEGORY_VAT_MESSAGES.overMaximum);
    expect(validateCategoryVatRate('15.25')).toBeNull();
  });
});
