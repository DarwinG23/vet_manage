import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './date-format';

describe('formato de fechas del inventario (DEF-014)', () => {
  it('muestra la fecha y hora en día/mes/año, 24 horas y hora de Ecuador', () => {
    expect(formatDateTime('2026-12-09T17:12:37.000Z')).toBe('09/12/2026 12:12');
    expect(formatDateTime('2026-12-10T03:05:00.000Z')).toBe('09/12/2026 22:05');
  });

  it('muestra una fecha de calendario sin desplazarla por la zona horaria', () => {
    expect(formatDate('2027-10-23')).toBe('23/10/2027');
    expect(formatDate('2027-01-01T00:00:00.000Z')).toBe('01/01/2027');
  });
});
