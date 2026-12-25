/**
 * Cliente HTTP unificado para comunicação com o Cloudflare Worker (/api/*).
 * Suporta Web/PWA (mesmo domínio) e Capacitor iOS/Android (via VITE_API_URL + Bearer Token).
 */

export const API_TIMEOUT_MS = 10_000;
export const AUTH_TOKEN_STORAGE_KEY = 'meu_gtd_auth_token';
export const AUTH_USER_STORAGE_KEY = 'meu_gtd_auth_user';
export const AUTH_EXPIRED_EVENT = 'meu_gtd_auth_expired';

export class ApiError extends Error {
  readonly status: number;
  readonly isNetworkError: boolean;
  readonly isUnauthorized: boolean;

  constructor(
    message: string,
    options: { status?: number; isNetworkError?: boolean } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.isNetworkError = Boolean(options.isNetworkError);
    this.isUnauthorized = this.status === 401;
  }
}

export function getApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? String(import.meta.env.VITE_API_URL).trim()
      : '';
  return configured.replace(/\/+$/, '');
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
  /** Se true, não dispara evento global de sessão expirada em 401 (ex: login / change-password) */
  suppressAuthExpiredEvent?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    auth = true,
    timeoutMs = API_TIMEOUT_MS,
    suppressAuthExpiredEvent = false,
  } = options;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError('Dispositivo sem conexão com a internet (offline).', {
      status: 0,
      isNetworkError: true,
    });
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getStoredToken();
    if (!token) {
      throw new ApiError('Sessão não autenticada.', { status: 401 });
    }
    headers['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const url = `${getApiBaseUrl()}${path}`;

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    let payload: Record<string, unknown> | null = null;
    if (contentType.includes('application/json')) {
      try {
        payload = (await response.json()) as Record<string, unknown>;
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      const serverMessage =
        payload && typeof payload.error === 'string'
          ? payload.error
          : `Erro na requisição (HTTP ${response.status}).`;

      if (response.status === 401 && auth && !suppressAuthExpiredEvent) {
        try {
          localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
          localStorage.removeItem(AUTH_USER_STORAGE_KEY);
        } catch {
          // ignore
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
        }
      }

      throw new ApiError(serverMessage, { status: response.status });
    }

    return (payload ?? {}) as T;
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        `Tempo limite esgotado (${timeoutMs / 1000}s). Verifique sua conexão com a internet.`,
        { status: 0, isNetworkError: true }
      );
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Falha de conexão com o servidor.',
      { status: 0, isNetworkError: true }
    );
  } finally {
    window.clearTimeout(timer);
  }
}
