import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../infrastructure/api/http-client';
import {
  buildSupplierInput,
  supplierApiErrorMessage,
  supplierApiFieldErrors,
  supplierActivationErrorMessage,
  supplierDeactivationErrorMessage,
  SUPPLIER_RUC_FORMAT_ERROR,
  validateSupplierDraft,
} from './supplier';

describe('supplier form rules', () => {
  it('requires a business name and an RUC with exactly 13 numeric digits', () => {
    expect(validateSupplierDraft({ businessName: '  ', ruc: '  ' })).toEqual({
      businessName: 'La razón social es obligatoria.',
      ruc: 'El RUC es obligatorio.',
    });
    expect(validateSupplierDraft({ businessName: 'Empresa', ruc: '' })).toEqual({ ruc: 'El RUC es obligatorio.' });
    expect(validateSupplierDraft({ businessName: 'Empresa', ruc: '0012345678001' })).toEqual({});
  });

  it.each(['123456789012', '12345678901234', '123456789012A', '12345678901 3']) (
    'rejects RUC values that are not 13 numeric digits: %s', (ruc) => {
      expect(validateSupplierDraft({ businessName: 'Empresa', ruc })).toEqual({ ruc: SUPPLIER_RUC_FORMAT_ERROR });
    },
  );

  it('trims outer whitespace but preserves a 13-digit RUC as text including zeroes', () => {
    expect(buildSupplierInput({ businessName: ' Empresa ', ruc: ' 0001234567890 ' })).toEqual({
      businessName: 'Empresa',
      ruc: '0001234567890',
    });
  });

  it.each([
    [400, 'Corrija los campos enviados.'],
    [403, 'No tiene permisos para realizar esta acción.'],
    [404, 'No se encontró el proveedor. Actualice el listado e inténtelo nuevamente.'],
    [409, 'El RUC ya está registrado.'],
  ])('presenta un mensaje controlado para HTTP %s', (status, message) => {
    const error = new ApiError('El RUC ya está registrado.', status);

    expect(supplierApiErrorMessage(error, 'Error')).toBe(status === 400 ? error.message : message);
  });

  it('asocia los conflictos 409 al campo RUC', () => {
    expect(supplierApiFieldErrors(new ApiError('El RUC ya está registrado.', 409))).toEqual({
      ruc: 'El RUC ya está registrado.',
    });
  });

  it.each([
    [new ApiError('Pendiente', 409, { code: 'SUPPLIER_HAS_PENDING_ORDERS' }), 'No se puede desactivar: el proveedor tiene órdenes pendientes o parcialmente recibidas.'],
    [new ApiError('Inactivo', 409, { code: 'SUPPLIER_ALREADY_INACTIVE' }), 'El proveedor ya está inactivo.'],
    [new ApiError('No autenticado', 401), 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.'],
    [new ApiError('Sin permiso', 403), 'No tiene permiso para desactivar proveedores.'],
    [new ApiError('No encontrado', 404), 'El proveedor ya no existe. Actualice el listado.'],
    [new TypeError('Failed to fetch'), 'Error de conexión. Verifique su conexión e inténtelo nuevamente.'],
  ])('describe el error de desactivación con su causa', (cause, expected) => {
    expect(supplierDeactivationErrorMessage(cause)).toBe(expected);
  });

  it.each([
    [new ApiError('Activo', 409, { code: 'SUPPLIER_ALREADY_ACTIVE' }), 'El proveedor ya está activo.'],
    [new ApiError('No autenticado', 401), 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.'],
    [new ApiError('Sin permiso', 403), 'No tiene permiso para activar proveedores.'],
    [new ApiError('No encontrado', 404), 'El proveedor ya no existe. Actualice el listado.'],
    [new TypeError('Failed to fetch'), 'Error de conexión. Verifique su conexión e inténtelo nuevamente.'],
    [new ApiError('Internal server error', 500), 'El servidor no pudo activar el proveedor. Inténtelo nuevamente más tarde.'],
  ])('describe el error de activación con su causa', (cause, expected) => {
    expect(supplierActivationErrorMessage(cause)).toBe(expected);
  });
});
