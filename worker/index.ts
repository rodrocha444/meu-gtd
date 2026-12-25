import type { Env } from './types';
import {
  authenticateRequest,
  handleChangePassword,
  handleLogin,
  handleLogout,
  handleRegister,
} from './auth';
import {
  handleEmptyTrash,
  handlePurgeTrash,
  handleSyncPull,
  handleSyncPush,
} from './sync';
import {
  handleCreateListShare,
  handleCreateTaskShare,
  handleDeleteListShare,
  handleDeleteTaskShare,
  handleGetListShares,
  handleGetPendingInvitations,
  handleGetTaskShares,
  handleLeaveListShare,
  handleLeaveTaskShare,
  handleRespondInvitation,
  handleUpdateListShareRole,
  handleUpdateTaskShareRole,
} from './sharing';

const DEFAULT_CAPACITOR_AND_LOCAL_ORIGINS = [
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
];

function isAllowedOrigin(origin: string, requestUrl: URL, env: Env): boolean {
  if (origin === requestUrl.origin) return true;
  if (DEFAULT_CAPACITOR_AND_LOCAL_ORIGINS.includes(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;

  if (env.ALLOWED_ORIGINS) {
    const customOrigins = env.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (customOrigins.includes('*') || customOrigins.includes(origin)) {
      return true;
    }
  }

  return false;
}

function buildCorsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  const origin = request.headers.get('Origin');
  const requestUrl = new URL(request.url);

  if (origin && isAllowedOrigin(origin, requestUrl, env)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }

  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  headers.set('Access-Control-Max-Age', '86400');
  return headers;
}

function jsonResponse(
  data: Record<string, unknown>,
  status: number,
  corsHeaders: Headers
): Response {
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

async function parseJsonBody(
  request: Request
): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Rotas não-API são servidas pelos Static Assets (SPA)
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    try {
      const path = url.pathname;
      const method = request.method;

      // Health check público
      if (path === '/api/health' && method === 'GET') {
        await env.DB.prepare('SELECT 1').first();
        return jsonResponse({ ok: true, timestamp: Date.now() }, 200, corsHeaders);
      }

      // Rotas públicas de autenticação
      if (path === '/api/auth/register' && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const res = await handleRegister(body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      if (path === '/api/auth/login' && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const res = await handleLogin(body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      // Todas as rotas abaixo exigem autenticação via Bearer Token
      const auth = await authenticateRequest(request, env);
      if (!auth) {
        return jsonResponse(
          { error: 'Sessão expirada ou não autenticada. Faça login novamente.' },
          401,
          corsHeaders
        );
      }

      if (path === '/api/auth/me' && method === 'GET') {
        return jsonResponse({ user: auth.user }, 200, corsHeaders);
      }

      if (path === '/api/auth/logout' && method === 'POST') {
        const res = await handleLogout(auth, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      if (path === '/api/auth/change-password' && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const res = await handleChangePassword(auth, body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      if (path === '/api/sync/pull' && method === 'GET') {
        const res = await handleSyncPull(auth, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      if (path === '/api/sync/push' && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const res = await handleSyncPush(auth, body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      if (path === '/api/sync/purge-trash' && method === 'POST') {
        const res = await handlePurgeTrash(auth, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      if (path === '/api/sync/empty-trash' && method === 'POST') {
        const body = (await parseJsonBody(request)) ?? {};
        const res = await handleEmptyTrash(auth, body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      // Rotas de compartilhamento de listas e tarefas
      if (path === '/api/shares/invitations' && method === 'GET') {
        const res = await handleGetPendingInvitations(auth, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      const respondInviteMatch = path.match(/^\/api\/shares\/invitations\/([^/]+)\/respond$/);
      if (respondInviteMatch && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const shareId = decodeURIComponent(respondInviteMatch[1]!);
        const res = await handleRespondInvitation(auth, shareId, body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      const leaveListMatch = path.match(/^\/api\/shares\/list\/([^/]+)\/leave$/);
      if (leaveListMatch && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const listId = decodeURIComponent(leaveListMatch[1]!);
        const res = await handleLeaveListShare(auth, listId, body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      const listShareItemMatch = path.match(/^\/api\/shares\/list\/([^/]+)\/([^/]+)$/);
      if (listShareItemMatch) {
        const listId = decodeURIComponent(listShareItemMatch[1]!);
        const shareId = decodeURIComponent(listShareItemMatch[2]!);
        if (method === 'PATCH') {
          const body = await parseJsonBody(request);
          if (!body) {
            return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
          }
          const res = await handleUpdateListShareRole(auth, listId, shareId, body, env);
          return jsonResponse(res.data, res.status, corsHeaders);
        }
        if (method === 'DELETE') {
          const res = await handleDeleteListShare(auth, listId, shareId, env);
          return jsonResponse(res.data, res.status, corsHeaders);
        }
      }

      const listSharesMatch = path.match(/^\/api\/shares\/list\/([^/]+)$/);
      if (listSharesMatch) {
        const listId = decodeURIComponent(listSharesMatch[1]!);
        if (method === 'GET') {
          const res = await handleGetListShares(
            auth,
            listId,
            url.searchParams.get('ownerId'),
            env
          );
          return jsonResponse(res.data, res.status, corsHeaders);
        }
        if (method === 'POST') {
          const body = await parseJsonBody(request);
          if (!body) {
            return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
          }
          const res = await handleCreateListShare(auth, listId, body, env);
          return jsonResponse(res.data, res.status, corsHeaders);
        }
      }

      const leaveTaskMatch = path.match(/^\/api\/shares\/task\/([^/]+)\/leave$/);
      if (leaveTaskMatch && method === 'POST') {
        const body = await parseJsonBody(request);
        if (!body) {
          return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
        }
        const taskId = decodeURIComponent(leaveTaskMatch[1]!);
        const res = await handleLeaveTaskShare(auth, taskId, body, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      const taskShareItemMatch = path.match(/^\/api\/shares\/task\/([^/]+)\/([^/]+)$/);
      if (taskShareItemMatch) {
        const taskId = decodeURIComponent(taskShareItemMatch[1]!);
        const shareId = decodeURIComponent(taskShareItemMatch[2]!);
        if (method === 'PATCH') {
          const body = await parseJsonBody(request);
          if (!body) {
            return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
          }
          const res = await handleUpdateTaskShareRole(auth, taskId, shareId, body, env);
          return jsonResponse(res.data, res.status, corsHeaders);
        }
        if (method === 'DELETE') {
          const res = await handleDeleteTaskShare(auth, taskId, shareId, env);
          return jsonResponse(res.data, res.status, corsHeaders);
        }
      }

      const taskSharesMatch = path.match(/^\/api\/shares\/task\/([^/]+)$/);
      if (taskSharesMatch) {
        const taskId = decodeURIComponent(taskSharesMatch[1]!);
        if (method === 'GET') {
          const res = await handleGetTaskShares(
            auth,
            taskId,
            url.searchParams.get('ownerId'),
            env
          );
          return jsonResponse(res.data, res.status, corsHeaders);
        }
        if (method === 'POST') {
          const body = await parseJsonBody(request);
          if (!body) {
            return jsonResponse({ error: 'JSON inválido.' }, 400, corsHeaders);
          }
          const res = await handleCreateTaskShare(auth, taskId, body, env);
          return jsonResponse(res.data, res.status, corsHeaders);
        }
      }

      return jsonResponse({ error: 'Rota não encontrada.' }, 404, corsHeaders);
    } catch (err: unknown) {
      console.error('[Worker API Error]', err);
      const message =
        err instanceof Error ? err.message : 'Erro interno do servidor.';
      return jsonResponse({ error: message }, 500, corsHeaders);
    }
  },
} satisfies ExportedHandler<Env>;
