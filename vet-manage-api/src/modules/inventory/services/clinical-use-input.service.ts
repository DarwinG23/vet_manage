import type { RegisterClinicalUseDto } from '../dtos/register-clinical-use.dto.js';

export const CLINICAL_USE_MESSAGES = {
  appointmentRequired: 'Debe seleccionar una consulta',
  productRequired: 'Debe seleccionar un producto',
  quantityInvalid: 'La cantidad utilizada debe ser un número entero mayor que cero',
} as const;

type ValidClinicalUse = { appointmentId: string; productId: string; quantity: number };
type ClinicalUseErrors = Partial<Record<keyof RegisterClinicalUseDto, string>>;
type ClinicalUseValidation =
  | { valid: true; value: ValidClinicalUse; errors: Record<string, never> }
  | { valid: false; value: null; errors: ClinicalUseErrors };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateClinicalUseInput(input: RegisterClinicalUseDto): ClinicalUseValidation {
  const errors: ClinicalUseErrors = {};
  const appointmentId = typeof input.appointmentId === 'string' ? input.appointmentId.trim() : '';
  const productId = typeof input.productId === 'string' ? input.productId.trim() : '';
  const rawQuantity = typeof input.quantity === 'string' ? input.quantity.trim() : input.quantity;
  const quantity = typeof rawQuantity === 'string' && /^\d+$/.test(rawQuantity) ? Number(rawQuantity) : rawQuantity;

  if (!UUID_PATTERN.test(appointmentId)) errors.appointmentId = CLINICAL_USE_MESSAGES.appointmentRequired;
  if (!UUID_PATTERN.test(productId)) errors.productId = CLINICAL_USE_MESSAGES.productRequired;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0 || quantity > 2_147_483_647) {
    errors.quantity = CLINICAL_USE_MESSAGES.quantityInvalid;
  }

  if (Object.keys(errors).length > 0 || typeof quantity !== 'number') return { valid: false, value: null, errors };
  return { valid: true, value: { appointmentId, productId, quantity }, errors: {} };
}

// HU-07: explica por qué no alcanza. La salida se descuenta de un único lote vigente,
// así que el total puede cubrir la cantidad aunque ningún lote por sí solo lo haga.
export function insufficientStockMessage(
  usableBatches: readonly { code: string; availableQuantity: number }[],
  quantity: number,
) {
  const total = usableBatches.reduce((sum, { availableQuantity }) => sum + availableQuantity, 0);
  const first = usableBatches[0];
  if (!first || total < quantity) return `Unidades de producto insuficiente. Cantidad actual en stock: ${total}`;
  return `Unidades de producto insuficiente en un solo lote. La salida se descuenta de un único lote y ninguno tiene ${quantity} unidades: `
    + `el lote ${first.code}, que caduca primero, tiene ${first.availableQuantity} unidades disponibles (existencias totales: ${total}).`;
}
