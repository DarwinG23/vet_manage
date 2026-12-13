import { describe, expect, it } from 'vitest';
import { CATEGORY_VAT_MESSAGES, categoryVatInputError, formatCategoryVat, validateCategoryVat } from './category-vat';

describe('category VAT input', () => {
  it.each(['0', '12', '15', '15.5', '15.25', '100', '100.00'])('accepts %s', (value) => {
    expect(validateCategoryVat(value)).toBeNull();
  });

  it.each([
    ['', CATEGORY_VAT_MESSAGES.required],
    ['-5', CATEGORY_VAT_MESSAGES.negative],
    ['100.01', CATEGORY_VAT_MESSAGES.overMaximum],
    ['101', CATEGORY_VAT_MESSAGES.overMaximum],
    ['15.000', CATEGORY_VAT_MESSAGES.precision],
    ['15.9999', CATEGORY_VAT_MESSAGES.precision],
    ['letras', CATEGORY_VAT_MESSAGES.invalidCharacters],
    [' 12.5', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['12,5', CATEGORY_VAT_MESSAGES.invalidCharacters],
    ['15..5', CATEGORY_VAT_MESSAGES.invalidCharacters],
  ])('rejects %s with its specific message', (value, message) => {
    expect(validateCategoryVat(value)).toBe(message);
  });

  it('accepts valid partial editing and returns specific input errors without coercing values', () => {
    expect(categoryVatInputError('')).toBeNull();
    expect(categoryVatInputError('15.')).toBeNull();
    expect(categoryVatInputError('15.25')).toBeNull();
    expect(categoryVatInputError('15.000')).toBe(CATEGORY_VAT_MESSAGES.precision);
    expect(categoryVatInputError('-5')).toBe(CATEGORY_VAT_MESSAGES.negative);
    expect(categoryVatInputError('101')).toBe(CATEGORY_VAT_MESSAGES.overMaximum);
    expect(categoryVatInputError('abc')).toBe(CATEGORY_VAT_MESSAGES.invalidCharacters);
  });

  it('formats a configured zero separately from a missing IVA', () => {
    expect(formatCategoryVat('0')).toBe('0 %');
    expect(formatCategoryVat(null)).toBe('Sin configurar');
    expect(formatCategoryVat('12.50')).toBe('12.5 %');
  });
});
