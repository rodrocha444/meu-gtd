import {
  AUTH_TOKEN_STORAGE_KEY,
  AUTH_USER_STORAGE_KEY,
  apiRequest,
  getStoredToken,
} from './api';

export interface AuthUser {
  id: string;
  email: string;
  mustChangePassword: boolean;
  createdAt: number;
}

interface AuthResponse {
  token: string;
  user: AuthUser;
}

interface MeResponse {
  user: AuthUser;
}

interface ChangePasswordResponse {
  ok: boolean;
  user: AuthUser;
}

export function getStoredAuthToken(): string | null {
  return getStoredToken();
}

export function getStoredAuthUser(): AuthUser | null {
  try {
    const token = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    const raw = localStorage.getItem(AUTH_USER_STORAGE_KEY);
    if (!token || !raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.email !== 'string') {
      return null;
    }
    return {
      id: parsed.id,
      email: parsed.email,
      mustChangePassword: Boolean(parsed.mustChangePassword),
      createdAt: Number(parsed.createdAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

export function persistAuthSession(token: string, user: AuthUser): void {
  try {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Storage indisponível
  }
}

export function persistAuthUser(user: AuthUser): void {
  try {
    localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Storage indisponível
  }
}

export function clearStoredAuth(): void {
  try {
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    localStorage.removeItem(AUTH_USER_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function loginWithEmailPassword(
  email: string,
  password: string
): Promise<AuthUser> {
  const res = await apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { email: email.trim().toLowerCase(), password },
  });
  persistAuthSession(res.token, res.user);
  return res.user;
}

export async function registerWithEmailPassword(
  email: string,
  password: string
): Promise<AuthUser> {
  const res = await apiRequest<AuthResponse>('/api/auth/register', {
    method: 'POST',
    auth: false,
    body: { email: email.trim().toLowerCase(), password },
  });
  persistAuthSession(res.token, res.user);
  return res.user;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const res = await apiRequest<MeResponse>('/api/auth/me', {
    method: 'GET',
    auth: true,
  });
  persistAuthUser(res.user);
  return res.user;
}

export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<AuthUser> {
  const res = await apiRequest<ChangePasswordResponse>('/api/auth/change-password', {
    method: 'POST',
    auth: true,
    suppressAuthExpiredEvent: true,
    body: { currentPassword, newPassword },
  });
  persistAuthUser(res.user);
  return res.user;
}

export async function logoutSession(): Promise<void> {
  try {
    if (getStoredToken()) {
      await apiRequest<{ ok: boolean }>('/api/auth/logout', {
        method: 'POST',
        auth: true,
        suppressAuthExpiredEvent: true,
        timeoutMs: 4_000,
      });
    }
  } catch {
    // Mesmo offline, limpa a sessão local
  } finally {
    clearStoredAuth();
  }
}
