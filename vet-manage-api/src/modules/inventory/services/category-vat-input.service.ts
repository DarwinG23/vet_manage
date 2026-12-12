export const CATEGORY_VAT_MESSAGES = {
  required: 'Ingresa el porcentaje de IVA',
  precision: 'El IVA permite un máximo de dos decimales',
  negative: 'El IVA no puede ser negativo',
  overMaximum: 'El IVA no puede superar el 100 %',
  invalidCharacters: 'Ingresa únicamente números y un punto decimal',
} as const;

export function validateCategoryVatRate(value: unknown): string | null {
  if (value === null || value === undefined) return CATEGORY_VAT_MESSAGES.required;
  if (typeof value !== 'string') return CATEGORY_VAT_MESSAGES.invalidCharacters;
  if (!value.trim()) return CATEGORY_VAT_MESSAGES.required;
  if (value.includes('-')) return CATEGORY_VAT_MESSAGES.negative;
  if (/[^0-9.]/.test(value) || (value.match(/\./g)?.length ?? 0) > 1) {
    return CATEGORY_VAT_MESSAGES.invalidCharacters;
  }
  if (!/^\d+(?:\.\d+)?$/.test(value)) return CATEGORY_VAT_MESSAGES.invalidCharacters;
  if ((value.split('.')[1]?.length ?? 0) > 2) return CATEGORY_VAT_MESSAGES.precision;
  if (Number(value) > 100) return CATEGORY_VAT_MESSAGES.overMaximum;
  return null;
}
