export const CATEGORY_VAT_MESSAGES = {
  required: 'Ingresa el porcentaje de IVA',
  precision: 'El IVA permite un máximo de dos decimales',
  negative: 'El IVA no puede ser negativo',
  overMaximum: 'El IVA no puede superar el 100 %',
  invalidCharacters: 'Ingresa únicamente números y un punto decimal',
} as const;

// Previous export retained for any existing consumer; new code uses specific messages.
export const INVALID_CATEGORY_VAT_MESSAGE = CATEGORY_VAT_MESSAGES.invalidCharacters;

export function categoryVatInputError(value: string): string | null {
  if (value === '') return null;
  if (value.includes('-')) return CATEGORY_VAT_MESSAGES.negative;
  if (/[^0-9.]/.test(value) || (value.match(/\./g)?.length ?? 0) > 1) {
    return CATEGORY_VAT_MESSAGES.invalidCharacters;
  }
  if (/\.\d{3,}/.test(value)) return CATEGORY_VAT_MESSAGES.precision;
  if (!/^\d*(?:\.\d{0,2})?$/.test(value)) return CATEGORY_VAT_MESSAGES.invalidCharacters;
  if (value === '.') return null;
  if (Number(value) > 100) return CATEGORY_VAT_MESSAGES.overMaximum;
  return null;
}

export function validateCategoryVat(value: string): string | null {
  if (!value.trim()) return CATEGORY_VAT_MESSAGES.required;
  const inputError = categoryVatInputError(value);
  if (inputError) return inputError;
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return CATEGORY_VAT_MESSAGES.invalidCharacters;
  return null;
}

export function formatCategoryVat(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'Sin configurar';

  const [integer, fraction] = value.split('.');
  const normalizedFraction = fraction?.replace(/0+$/, '');
  const normalized = normalizedFraction ? `${integer}.${normalizedFraction}` : integer;
  return `${normalized} %`;
}
