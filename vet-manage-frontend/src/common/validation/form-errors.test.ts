import { describe, expect, it } from 'vitest';
import { apiFieldErrors, generalMessage } from './form-errors';

describe('generalMessage', () => {
  it('no repite un mensaje que ya está bajo un campo', () => {
    expect(generalMessage({ weightKg: 'El peso no puede superar 1500 kg' }, 'El peso no puede superar 1500 kg')).toBeNull();
  });

  it('muestra un mensaje general distinto de los de los campos', () => {
    expect(generalMessage({ name: 'Campo obligatorio' }, 'Por favor, complete todos los campos obligatorios'))
      .toBe('Por favor, complete todos los campos obligatorios');
  });

  it('devuelve null sin mensaje', () => {
    expect(generalMessage({}, null)).toBeNull();
  });
});

describe('apiFieldErrors', () => {
  const fields = new Set(['vaccineId', 'applicationDate', 'lot']);

  it('pone el mensaje bajo el único campo señalado', () => {
    expect(apiFieldErrors(['lot'], fields, 'Lote inválido')).toEqual({ lot: 'Lote inválido' });
  });

  it('no lo pone bajo ningún campo si el API señala varios', () => {
    expect(apiFieldErrors(['vaccineId', 'applicationDate', 'lot'], fields, 'Duplicada')).toEqual({});
  });

  it('ignora los campos que no están en el formulario', () => {
    expect(apiFieldErrors(['patientId'], fields, 'Paciente no encontrado')).toEqual({});
  });
});
