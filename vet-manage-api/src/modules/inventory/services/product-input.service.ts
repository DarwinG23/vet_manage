export type CatalogReferenceInput = {
  id?: string;
};

export type ProductInput = {
  name?: string;
  description?: string | null;
  unitPrice?: number | string;
  category?: CatalogReferenceInput;
  brand?: CatalogReferenceInput;
};

export type ProductInputValidation = {
  valid: boolean;
  errors: Partial<Record<'name' | 'description' | 'unitPrice' | 'category' | 'brand', string>>;
};

export const PRODUCT_INPUT_MESSAGES = {
  nameRequired: 'El nombre del producto es obligatorio',
  nameTooLong: 'El nombre del producto no puede superar los 150 caracteres',
  descriptionTooLong: 'La descripción no puede superar los 2000 caracteres',
  unitPricePositive: 'El precio unitario debe ser mayor que cero',
  unitPricePrecision: 'El precio unitario debe tener como máximo dos decimales',
  unitPriceRange: 'El precio unitario excede el máximo de 9999999999.99',
} as const;

const MAX_UNIT_PRICE = 9_999_999_999.99;
const MAX_PRODUCT_NAME_LENGTH = 150;
const MAX_PRODUCT_DESCRIPTION_LENGTH = 2000;

function hasAtMostTwoDecimalPlaces(input: number | string): boolean {
  const raw = typeof input === 'string' ? input.trim() : String(input);
  const literal = /^\+?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (literal) return (literal[2]?.length ?? 0) <= 2;

  // Acepta notación científica equivalente solo cuando su valor normalizado
  // tiene como máximo dos posiciones decimales.
  const normalized = String(Number(raw));
  const normalizedLiteral = /^\+?(\d+)(?:\.(\d+))?$/.exec(normalized);
  return normalizedLiteral !== null && (normalizedLiteral[2]?.length ?? 0) <= 2;
}

export function validateProductInput(input: ProductInput): ProductInputValidation {
  const errors: ProductInputValidation['errors'] = {};
  const name = input.name?.trim() ?? '';
  const category = input.category?.id?.trim();
  const brand = input.brand?.id?.trim();
  const unitPrice = typeof input.unitPrice === 'string'
    ? Number(input.unitPrice)
    : input.unitPrice;

  if (!name) errors.name = PRODUCT_INPUT_MESSAGES.nameRequired;
  else if ((input.name?.length ?? 0) > MAX_PRODUCT_NAME_LENGTH) errors.name = PRODUCT_INPUT_MESSAGES.nameTooLong;
  if ((input.description?.length ?? 0) > MAX_PRODUCT_DESCRIPTION_LENGTH) {
    errors.description = PRODUCT_INPUT_MESSAGES.descriptionTooLong;
  }
  if (!category) errors.category = 'La categoría es obligatoria';
  if (!brand) errors.brand = 'La marca es obligatoria';
  if (unitPrice === undefined || unitPrice === null || !Number.isFinite(unitPrice) || unitPrice <= 0) {
    errors.unitPrice = PRODUCT_INPUT_MESSAGES.unitPricePositive;
  } else if (unitPrice > MAX_UNIT_PRICE) {
    errors.unitPrice = PRODUCT_INPUT_MESSAGES.unitPriceRange;
  } else if (!hasAtMostTwoDecimalPlaces(input.unitPrice!)) {
    errors.unitPrice = PRODUCT_INPUT_MESSAGES.unitPricePrecision;
  }

  return { valid: Object.keys(errors).length === 0, errors };
}
