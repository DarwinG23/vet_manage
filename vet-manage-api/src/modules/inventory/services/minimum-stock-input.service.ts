// Reglas de validación del stock mínimo (HU-03). Se valida aquí, y no con
// decoradores del DTO, para devolver el mensaje exacto de cada escenario.

export const MINIMUM_STOCK_MESSAGES = {
  invalid: 'El stock mínimo debe ser un número entero mayor o igual a cero',
} as const;

// Límite de una columna INTEGER de PostgreSQL.
const MAX_STOCK = 2_147_483_647;
const NUMBER_PATTERN = /^[-+]?(\d+\.?\d*|\.\d+)$/;

export type MinimumStockValidation =
  | { valid: true; value: number; error: null }
  | { valid: false; value: null; error: string };

export function validateMinimumStockInput(input: unknown): MinimumStockValidation {
  if (input === undefined || input === null || (typeof input === 'string' && input.trim() === '')) {
    return { valid: false, value: null, error: MINIMUM_STOCK_MESSAGES.invalid };
  }

  const raw = typeof input === 'number' ? String(input) : typeof input === 'string' ? input.trim() : '';
  if (!NUMBER_PATTERN.test(raw)) {
    return { valid: false, value: null, error: MINIMUM_STOCK_MESSAGES.invalid };
  }

  const value = Number(raw);
  // El mínimo puede ser cero; solo son válidos enteros del rango de PostgreSQL.
  if (value < 0 || !Number.isInteger(value) || value > MAX_STOCK) {
    return { valid: false, value: null, error: MINIMUM_STOCK_MESSAGES.invalid };
  }

  return { valid: true, value, error: null };
}
