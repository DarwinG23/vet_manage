import { env } from '../../config/env';
import { isApiResponse } from './api-response';
import { sessionToken } from './session-token';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly errors: string[];
  readonly traceId?: string;

  constructor(
    message: string,
    status: number,
    options: { code?: string; errors?: string[]; traceId?: string } = {},
  ) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
    this.code = options.code;
    this.errors = options.errors ?? [];
    this.traceId = options.traceId;
  }
}

async function requestJson<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
  const token = sessionToken.get();
  const response = await fetch(`${env.apiUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  // Con el token de acceso vencido se renueva la sesión y se repite la petición una vez.
  if (response.status === 401 && token && !retried) {
    if (await sessionToken.refresh()) return requestJson<T>(path, options, true);
    sessionToken.expire();
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {

    if (isApiResponse(body)) {
      throw new ApiError(body.message, response.status, body);
    }

    throw new ApiError(`API request failed with status ${response.status}`, response.status);
  }

  // Los endpoints nuevos pueden responder con el envelope estándar. Se mantiene
  // compatibilidad con endpoints legacy que devuelven el payload directamente.
  if (isApiResponse<T>(body) && body.data !== undefined) {
    return body.data;
  }

  return body as T;
}

export function getJson<T>(path: string): Promise<T> {
  return requestJson<T>(path);
}

async function requestBlob(path: string, retried = false): Promise<Response> {
  const token = sessionToken.get();
  const response = await fetch(`${env.apiUrl}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'application/pdf, application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (response.status === 401 && token && !retried) {
    if (await sessionToken.refresh()) return requestBlob(path, true);
    sessionToken.expire();
  }

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    if (isApiResponse(body)) throw new ApiError(body.message, response.status, body);
    throw new ApiError(`API request failed with status ${response.status}`, response.status);
  }

  return response;
}

export async function getBlob(path: string): Promise<Blob> {
  return (await requestBlob(path)).blob();
}

export async function getBlobWithHeaders(path: string): Promise<{ blob: Blob; headers: Headers }> {
  const response = await requestBlob(path);
  return { blob: await response.blob(), headers: response.headers };
}

export function postJson<TResponse, TBody>(path: string, body: TBody, headers?: Record<string, string>): Promise<TResponse> {
  return requestJson<TResponse>(path, { method: 'POST', body: JSON.stringify(body), headers });
}

export function patchJson<TResponse, TBody>(path: string, body: TBody): Promise<TResponse> {
  return requestJson<TResponse>(path, { method: 'PATCH', body: JSON.stringify(body) });
}

export function putJson<TResponse, TBody>(path: string, body: TBody): Promise<TResponse> {
  return requestJson<TResponse>(path, { method: 'PUT', body: JSON.stringify(body) });
}

export function deleteJson<T>(path: string): Promise<T> {
  return requestJson<T>(path, { method: 'DELETE' });
}
