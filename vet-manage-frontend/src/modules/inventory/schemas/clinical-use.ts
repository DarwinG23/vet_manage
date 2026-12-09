import type { ClinicalUseDraft } from '../types';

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

const dateFormat = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});

export function formatConsultationDate(value: string) {
  return dateFormat.format(new Date(value));
}
