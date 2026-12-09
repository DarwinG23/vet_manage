import type { ClinicalUseDraft, ProductBatch } from '../types';

export type ClinicalUseFormInput = { appointmentId: string; productId: string; quantity: string };
export type ClinicalUseFieldErrors = Partial<Record<keyof ClinicalUseFormInput, string>>;

type ClinicalUseValidation =
  | { valid: true; value: ClinicalUseDraft }
  | { valid: false; errors: ClinicalUseFieldErrors };

// Mismos mensajes que la API (HU-07). Las existencias las comprueba el servidor al elegir el lote.
export function validateClinicalUseDraft(draft: ClinicalUseFormInput): ClinicalUseValidation {
  const errors: ClinicalUseFieldErrors = {};
  const rawQuantity = draft.quantity.trim();
  const quantity = Number(rawQuantity);
  if (!draft.appointmentId) errors.appointmentId = 'Debe seleccionar una consulta';
  if (!draft.productId) errors.productId = 'Debe seleccionar un producto';
  if (!/^\d+$/.test(rawQuantity) || quantity <= 0 || quantity > 2_147_483_647) {
    errors.quantity = 'La cantidad utilizada debe ser un número entero mayor que cero';
  }
  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, value: { appointmentId: draft.appointmentId, productId: draft.productId, quantity } };
}

export { formatDateTime as formatConsultationDate } from './date-format';

export const unitsLabel = (quantity: number) => `${quantity} ${quantity === 1 ? 'unidad' : 'unidades'}`;

// Misma regla y mensajes que la API: se descuenta de un único lote vigente, el que caduca
// primero entre los que cubren toda la cantidad. Los lotes llegan ordenados por caducidad.
export function pickClinicalUseBatch(batches: readonly ProductBatch[], quantity: number) {
  const usable = batches.filter(({ availableQuantity, expirationStatus }) => availableQuantity > 0 && expirationStatus === 'NOT_EXPIRED');
  const batch = usable.find(({ availableQuantity }) => availableQuantity >= quantity);
  if (batch) return { batch, error: null };
  const total = usable.reduce((sum, { availableQuantity }) => sum + availableQuantity, 0);
  const first = usable[0];
  const error = !first || total < quantity
    ? `Unidades de producto insuficiente. Cantidad actual en stock: ${total}`
    : `Unidades de producto insuficiente en un solo lote. La salida se descuenta de un único lote y ninguno tiene ${quantity} unidades: `
      + `el lote ${first.code}, que caduca primero, tiene ${first.availableQuantity} unidades disponibles (existencias totales: ${total}).`;
  return { batch: null, error };
}
