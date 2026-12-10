import { describe, expect, it } from 'vitest';
import { PRODUCT_INPUT_MESSAGES, validateProductInput } from './product-input.service.js';

describe('validateProductInput', () => {
  it('accepts a valid product with an optional description', () => {
    expect(validateProductInput({
      name: 'Alimento para perro',
      description: 'Alimento completo para perro',
      unitPrice: 25.5,
      category: { id: 'category-1' },
      brand: { id: 'brand-1' },
    })).toEqual({ valid: true, errors: {} });
  });

  it.each([undefined, '', '   '])('accepts an omitted or empty optional description (%s)', (description) => {
    expect(validateProductInput({
      name: 'Alimento para perro',
      description,
      unitPrice: 25.5,
      category: { id: 'category-1' },
      brand: { id: 'brand-1' },
    })).toEqual({ valid: true, errors: {} });
  });

  it('identifies every missing required field', () => {
    expect(validateProductInput({
      name: '',
      unitPrice: 0,
      category: {},
      brand: {},
    })).toEqual({
      valid: false,
      errors: {
        name: 'El nombre del producto es obligatorio',
        unitPrice: 'El precio unitario debe ser mayor que cero',
        category: 'La categoría es obligatoria',
        brand: 'La marca es obligatoria',
      },
    });
  });

  it('rejects zero and negative prices with the same message', () => {
    expect(validateProductInput({
      name: 'Producto', unitPrice: -1,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    }).errors.unitPrice).toBe(PRODUCT_INPUT_MESSAGES.unitPricePositive);
  });

  it.each([10.999, '10.999', 1e-7, '1e-7'])('rejects unit prices with more than two decimal places: %s', (unitPrice) => {
    expect(validateProductInput({
      name: 'Producto', unitPrice,
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    }).errors.unitPrice).toBe(PRODUCT_INPUT_MESSAGES.unitPricePrecision);
  });

  it('accepts prices up to the DECIMAL(12,2) maximum without rounding', () => {
    expect(validateProductInput({
      name: 'Producto', description: 'Descripción', unitPrice: '9999999999.99',
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    })).toEqual({ valid: true, errors: {} });
  });

  it('rejects a unit price outside DECIMAL(12,2) before persistence', () => {
    expect(validateProductInput({
      name: 'Producto', unitPrice: '10000000000.00',
      category: { id: 'category-1' }, brand: { id: 'brand-1' },
    }).errors.unitPrice).toBe(PRODUCT_INPUT_MESSAGES.unitPriceRange);
  });

  it('accepts accented names and normal word spacing without imposing a character whitelist', () => {
    expect(validateProductInput({
      name: 'Muñeca ñandú – fórmula para cachorro',
      unitPrice: 10,
      category: { id: 'category-1' },
      brand: { id: 'brand-1' },
    })).toEqual({ valid: true, errors: {} });
  });

  it('rejects whitespace-only names and values above the existing length limits', () => {
    expect(validateProductInput({ name: '   ', unitPrice: 10, category: { id: 'category-1' }, brand: { id: 'brand-1' } }).errors.name)
      .toBe(PRODUCT_INPUT_MESSAGES.nameRequired);
    expect(validateProductInput({ name: 'n'.repeat(151), unitPrice: 10, category: { id: 'category-1' }, brand: { id: 'brand-1' } }).errors.name)
      .toBe(PRODUCT_INPUT_MESSAGES.nameTooLong);
    expect(validateProductInput({ name: 'Producto', description: 'd'.repeat(2001), unitPrice: 10, category: { id: 'category-1' }, brand: { id: 'brand-1' } }).errors.description)
      .toBe(PRODUCT_INPUT_MESSAGES.descriptionTooLong);
  });
});
