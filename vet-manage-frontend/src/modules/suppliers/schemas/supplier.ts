import { ApiError } from '../../../infrastructure/api/http-client';
import type { SupplierInput } from '../types';

export type SupplierDraft = { businessName: string; ruc: string };
export type SupplierFieldErrors = Partial<Record<keyof SupplierInput, string>>;

export const SUPPLIER_RUC_FORMAT_ERROR = 'El RUC debe contener exactamente 13 dígitos numéricos.';

export function validateSupplierDraft(draft: SupplierDraft): SupplierFieldErrors {
  const errors: SupplierFieldErrors = {};
  if (!draft.businessName.trim()) errors.businessName = 'La razón social es obligatoria.';
  if (!draft.ruc.trim()) errors.ruc = 'El RUC es obligatorio.';
  else if (!/^\d{13}$/.test(draft.ruc.trim())) errors.ruc = SUPPLIER_RUC_FORMAT_ERROR;
  return errors;
}

export function buildSupplierInput(draft: SupplierDraft): SupplierInput {
  return { businessName: draft.businessName.trim(), ruc: draft.ruc.trim() };
}

export function supplierApiErrorMessage(cause: unknown, fallback: string): string {
  if (!(cause instanceof ApiError)) {
    return cause instanceof Error ? cause.message : fallback;
  }

  if (cause.status === 403) return 'No tiene permisos para realizar esta acción.';
  if (cause.status === 404) return 'No se encontró el proveedor. Actualice el listado e inténtelo nuevamente.';
  if (cause.status === 400) return cause.message || 'Revise los datos ingresados.';
  if (cause.status === 409) return cause.message || 'El RUC ya está registrado.';
  return cause.message || fallback;
}

export function supplierDeactivationErrorMessage(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.';
    if (cause.status === 403) return 'No tiene permiso para desactivar proveedores.';
    if (cause.status === 404) return 'El proveedor ya no existe. Actualice el listado.';
    if (cause.code === 'SUPPLIER_HAS_PENDING_ORDERS') {
      return 'No se puede desactivar: el proveedor tiene órdenes pendientes o parcialmente recibidas.';
    }
    if (cause.code === 'SUPPLIER_ALREADY_INACTIVE') return 'El proveedor ya está inactivo.';
    if (cause.status >= 500) return 'El servidor no pudo desactivar el proveedor. Inténtelo nuevamente más tarde.';
    if (cause.status === 409) return cause.message || 'No se pudo desactivar el proveedor por su estado actual.';
    return cause.message || 'No se pudo desactivar el proveedor.';
  }

  if (cause instanceof TypeError || (cause instanceof Error && /fetch|network|conexión/i.test(cause.message))) {
    return 'Error de conexión. Verifique su conexión e inténtelo nuevamente.';
  }
  return 'Ocurrió un error inesperado al desactivar el proveedor. Inténtelo nuevamente.';
}

export function supplierActivationErrorMessage(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return 'La sesión venció o ya no está disponible. Inicie sesión nuevamente.';
    if (cause.status === 403) return 'No tiene permiso para activar proveedores.';
    if (cause.status === 404) return 'El proveedor ya no existe. Actualice el listado.';
    if (cause.code === 'SUPPLIER_ALREADY_ACTIVE') return 'El proveedor ya está activo.';
    if (cause.status >= 500) return 'El servidor no pudo activar el proveedor. Inténtelo nuevamente más tarde.';
    if (cause.status === 409) return cause.message || 'No se pudo activar el proveedor por su estado actual.';
    return cause.message || 'No se pudo activar el proveedor.';
  }

  if (cause instanceof TypeError || (cause instanceof Error && /fetch|network|conexión/i.test(cause.message))) {
    return 'Error de conexión. Verifique su conexión e inténtelo nuevamente.';
  }
  return 'Ocurrió un error inesperado al activar el proveedor. Inténtelo nuevamente.';
}

export function supplierApiFieldErrors(cause: unknown): SupplierFieldErrors {
  if (cause instanceof ApiError && cause.status === 409) {
    return { ruc: cause.message || 'El RUC ya está registrado.' };
  }
  return {};
}
