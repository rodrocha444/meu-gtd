import type { AuthContext, AuthenticatedUser, Env } from './types';
import {
  generateSessionToken,
  generateUserId,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from './crypto';

const SESSION_DURATION_MS = 90 * 24 * 60 * 60 * 1000; // 90 dias (ideal para PWA + Capacitor offline-first)
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;

export const GTD_SYSTEM_LISTS = [
  { id: 'inbox', name: 'Inbox', color: '#3b82f6', icon: 'inbox', sortOrder: 0 },
  { id: 'next_actions', name: 'Ações Seguintes', color: '#10b981', icon: 'zap', sortOrder: 1 },
  { id: 'someday', name: 'Algum Dia', color: '#8b5cf6', icon: 'sparkles', sortOrder: 2 },
] as const;

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export function validateEmail(email: string): string | null {
  if (!email) return 'Informe seu e-mail.';
  if (email.length > 254 || !EMAIL_REGEX.test(email)) {
    return 'Informe um e-mail válido.';
  }
  return null;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'Informe sua senha.';
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `A senha deve ter no máximo ${MAX_PASSWORD_LENGTH} caracteres.`;
  }
  return null;
}

export function buildEnsureSystemListsStatements(
  db: D1Database,
  userId: string,
  now: number
): D1PreparedStatement[] {
  return GTD_SYSTEM_LISTS.map((list) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO lists (user_id, id, name, color, icon, is_gtd_system, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .bind(userId, list.id, list.name, list.color, list.icon, list.sortOrder, now)
  );
}

async function createSession(db: D1Database, userId: string): Promise<string> {
  const now = Date.now();
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = now + SESSION_DURATION_MS;

  await db.batch([
    db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?')
      .bind(userId, now),
    db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
      )
      .bind(tokenHash, userId, expiresAt, now),
  ]);

  return token;
}

/**
 * Extrai e valida o token Bearer do header Authorization
 */
export async function authenticateRequest(
  request: Request,
  env: Env
): Promise<AuthContext | null> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 32) {
    return null;
  }

  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();

  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.must_change_password, u.created_at, s.expires_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first<{
      id: string;
      email: string;
      must_change_password: number;
      created_at: number;
      expires_at: number;
    }>();

  if (!row) {
    return null;
  }

  if (Number(row.expires_at) <= now) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .run();
    return null;
  }

  const user: AuthenticatedUser = {
    id: String(row.id),
    email: String(row.email),
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: Number(row.created_at),
  };

  return { user, tokenHash };
}

export async function handleRegister(
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const email = normalizeEmail(body.email);
  const password = body.password;

  const emailError = validateEmail(email);
  if (emailError) {
    return { status: 400, data: { error: emailError } };
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    return { status: 400, data: { error: passwordError } };
  }

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();

  if (existing) {
    return {
      status: 409,
      data: { error: 'Já existe uma conta cadastrada com este e-mail.' },
    };
  }

  const now = Date.now();
  const userId = generateUserId();
  const passwordHash = await hashPassword(password as string);

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`
    ).bind(userId, email, passwordHash, now, now),
    ...buildEnsureSystemListsStatements(env.DB, userId, now),
  ]);

  const token = await createSession(env.DB, userId);

  const user: AuthenticatedUser = {
    id: userId,
    email,
    mustChangePassword: false,
    createdAt: now,
  };

  return {
    status: 201,
    data: { token, user },
  };
}

export async function handleLogin(
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';

  const emailError = validateEmail(email);
  if (emailError) {
    return { status: 400, data: { error: emailError } };
  }

  if (!password) {
    return { status: 400, data: { error: 'Informe sua senha.' } };
  }

  const userRow = await env.DB.prepare(
    `SELECT id, email, password_hash, must_change_password, created_at
     FROM users
     WHERE email = ?`
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      password_hash: string;
      must_change_password: number;
      created_at: number;
    }>();

  if (!userRow) {
    return { status: 401, data: { error: 'E-mail ou senha incorretos.' } };
  }

  const isValid = await verifyPassword(password, userRow.password_hash);
  if (!isValid) {
    return { status: 401, data: { error: 'E-mail ou senha incorretos.' } };
  }

  const token = await createSession(env.DB, userRow.id);

  const user: AuthenticatedUser = {
    id: String(userRow.id),
    email: String(userRow.email),
    mustChangePassword: Boolean(userRow.must_change_password),
    createdAt: Number(userRow.created_at),
  };

  return {
    status: 200,
    data: { token, user },
  };
}

export async function handleLogout(
  auth: AuthContext,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(auth.tokenHash)
    .run();
  return { status: 200, data: { ok: true } };
}

export async function handleChangePassword(
  auth: AuthContext,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const currentPassword =
    typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = body.newPassword;

  if (!currentPassword) {
    return { status: 400, data: { error: 'Informe sua senha atual.' } };
  }

  const newPasswordError = validatePassword(newPassword);
  if (newPasswordError) {
    return { status: 400, data: { error: newPasswordError } };
  }

  if (currentPassword === newPassword) {
    return {
      status: 400,
      data: { error: 'A nova senha deve ser diferente da senha atual.' },
    };
  }

  const userRow = await env.DB.prepare(
    'SELECT password_hash FROM users WHERE id = ?'
  )
    .bind(auth.user.id)
    .first<{ password_hash: string }>();

  if (!userRow) {
    return { status: 404, data: { error: 'Usuário não encontrado.' } };
  }

  const isCurrentValid = await verifyPassword(currentPassword, userRow.password_hash);
  if (!isCurrentValid) {
    return { status: 401, data: { error: 'Senha atual incorreta.' } };
  }

  const now = Date.now();
  const nextPasswordHash = await hashPassword(newPassword as string);

  // Atualiza senha, limpa flag must_change_password e revoga outras sessões mantendo a atual
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE users
       SET password_hash = ?, must_change_password = 0, updated_at = ?
       WHERE id = ?`
    ).bind(nextPasswordHash, now, auth.user.id),
    env.DB.prepare(
      'DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'
    ).bind(auth.user.id, auth.tokenHash),
  ]);

  const updatedUser: AuthenticatedUser = {
    ...auth.user,
    mustChangePassword: false,
  };

  return {
    status: 200,
    data: {
      ok: true,
      user: updatedUser,
    },
  };
}
