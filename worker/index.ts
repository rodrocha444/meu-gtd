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
  handleDownloadNotePdf,
  handleUploadNotePdf,
} from './pdf';
import {
  handleDeleteImage,
  handleGetImage,
  handleUploadImage,
} from './media';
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

    // Rotas não-API que não bateram em nenhum arquivo estático em dist/
    if (!url.pathname.startsWith('/api/')) {
      const isStaticAssetRequest =
        url.pathname.startsWith('/assets/') ||
        /\/[^/]+\.[a-z0-9]{1,10}$/i.test(url.pathname);

      // Nunca retornar index.html (text/html) para JS/CSS/mídia ausentes
      if (isStaticAssetRequest) {
        return new Response('Not Found', {
          status: 404,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      // Fallback SPA apenas para rotas de navegação (GET/HEAD)
      if (request.method === 'GET' || request.method === 'HEAD') {
        const spaUrl = new URL('/', url.origin);
        const spaResponse = await env.ASSETS.fetch(new Request(spaUrl, request));
        const headers = new Headers(spaResponse.headers);
        headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        return new Response(spaResponse.body, {
          status: spaResponse.status,
          statusText: spaResponse.statusText,
          headers,
        });
      }

      return new Response('Not Found', { status: 404 });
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

      // Leitura de imagens armazenadas no R2 (token criptográfico de 192 bits + cache imutável)
      const mediaImageGetMatch = path.match(/^\/api\/media\/images\/([^/]+)$/);
      if (mediaImageGetMatch && method === 'GET') {
        const filename = decodeURIComponent(mediaImageGetMatch[1]!);
        return handleGetImage(filename, env, corsHeaders);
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

      // Rotas de upload e visualização de arquivos PDF em Anotações (Cloudflare R2)
      if (path === '/api/notes/pdf' && method === 'POST') {
        const res = await handleUploadNotePdf(auth, request, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      const notePdfMatch = path.match(/^\/api\/notes\/pdf\/([^/]+)$/);
      if (notePdfMatch && method === 'GET') {
        const noteId = decodeURIComponent(notePdfMatch[1]!);
        const download = url.searchParams.get('download') === '1';
        return handleDownloadNotePdf(auth, noteId, download, env, corsHeaders);
      }

      // Rotas autenticadas de upload e exclusão de imagens (Cloudflare R2)
      if (path === '/api/media/images' && method === 'POST') {
        const res = await handleUploadImage(auth, request, env);
        return jsonResponse(res.data, res.status, corsHeaders);
      }

      const mediaImageDeleteMatch = path.match(/^\/api\/media\/images\/([^/]+)$/);
      if (mediaImageDeleteMatch && method === 'DELETE') {
        const filename = decodeURIComponent(mediaImageDeleteMatch[1]!);
        const res = await handleDeleteImage(auth, filename, env);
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
