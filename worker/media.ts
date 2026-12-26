import type { AuthContext, Env } from './types';

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB (após compressão WebP costuma ter ~60-180 KB)

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

const SAFE_IMAGE_FILENAME_REGEX = /^[a-f0-9]{48}\.(?:webp|jpg|png|gif|svg)$/;
const MEDIA_IMAGE_URL_REGEX =
  /\/api\/media\/images\/([a-f0-9]{48}\.(?:webp|jpg|png|gif|svg))/g;

function generateSecureTokenHex(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Extrai chaves R2 (`images/<filename>`) referenciadas em textos Markdown/HTML
 */
export function extractImageR2KeysFromText(text?: string | null): string[] {
  if (!text) return [];
  const keys: string[] = [];
  MEDIA_IMAGE_URL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MEDIA_IMAGE_URL_REGEX.exec(text)) !== null) {
    const filename = match[1];
    if (filename) {
      keys.push(`images/${filename}`);
    }
  }
  return keys;
}

/**
 * POST /api/media/images
 * Recebe uma imagem já comprimida em WebP (ou fallback) e armazena como binário puro no Cloudflare R2
 */
export async function handleUploadImage(
  auth: AuthContext,
  request: Request,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  if (!env.PDF_BUCKET) {
    return {
      status: 503,
      data: { error: 'Armazenamento R2 não está configurado neste ambiente.' },
    };
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('multipart/form-data')) {
    return {
      status: 400,
      data: { error: 'Envie a imagem via multipart/form-data.' },
    };
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return {
      status: 400,
      data: { error: 'Não foi possível ler o formulário de upload da imagem.' },
    };
  }

  const fileEntry = formData.get('file');
  if (!fileEntry || typeof fileEntry === 'string') {
    return {
      status: 400,
      data: { error: 'Nenhuma imagem enviada.' },
    };
  }

  const file = fileEntry as File;
  if (file.size <= 0) {
    return {
      status: 400,
      data: { error: 'O arquivo de imagem está vazio.' },
    };
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return {
      status: 413,
      data: { error: 'A imagem excede o limite máximo permitido de 5 MB.' },
    };
  }

  const ext = ALLOWED_IMAGE_MIME_TO_EXT[file.type];
  if (!ext) {
    return {
      status: 400,
      data: {
        error: 'Formato de imagem não suportado. Use WebP, JPEG, PNG, GIF ou SVG.',
      },
    };
  }

  const filename = `${generateSecureTokenHex(24)}.${ext}`;
  const key = `images/${filename}`;

  try {
    await env.PDF_BUCKET.put(key, file.stream(), {
      httpMetadata: {
        contentType: file.type,
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        userId: auth.user.id,
      },
    });
  } catch (err) {
    console.error('[R2 Image Upload Error]', err);
    return {
      status: 500,
      data: { error: 'Falha ao salvar a imagem no armazenamento R2.' },
    };
  }

  return {
    status: 201,
    data: {
      url: `/api/media/images/${filename}`,
      key,
      size: file.size,
      contentType: file.type,
    },
  };
}

/**
 * GET /api/media/images/:filename
 * Faz stream da imagem do R2 com cache imutável (protegida por token aleatório de 192 bits)
 */
export async function handleGetImage(
  filename: string,
  env: Env,
  corsHeaders: Headers
): Promise<Response> {
  if (!SAFE_IMAGE_FILENAME_REGEX.test(filename)) {
    return new Response('Imagem inválida.', { status: 400, headers: corsHeaders });
  }

  if (!env.PDF_BUCKET) {
    return new Response('Storage R2 não configurado.', {
      status: 503,
      headers: corsHeaders,
    });
  }

  const key = `images/${filename}`;
  const object = await env.PDF_BUCKET.get(key);
  if (!object || !object.body) {
    return new Response('Imagem não encontrada.', {
      status: 404,
      headers: corsHeaders,
    });
  }

  const headers = new Headers(corsHeaders);
  headers.set(
    'Content-Type',
    object.httpMetadata?.contentType || 'image/webp'
  );
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (typeof object.size === 'number') {
    headers.set('Content-Length', String(object.size));
  }

  return new Response(object.body, { status: 200, headers });
}

/**
 * DELETE /api/media/images/:filename
 * Remove uma imagem do R2 verificando se pertence ao usuário autenticado
 */
export async function handleDeleteImage(
  auth: AuthContext,
  filename: string,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  if (!SAFE_IMAGE_FILENAME_REGEX.test(filename)) {
    return { status: 400, data: { error: 'Nome de imagem inválido.' } };
  }

  if (!env.PDF_BUCKET) {
    return { status: 503, data: { error: 'Storage R2 não configurado.' } };
  }

  const key = `images/${filename}`;
  const head = await env.PDF_BUCKET.head(key);
  if (!head) {
    return { status: 200, data: { ok: true } };
  }

  if (head.customMetadata?.userId && head.customMetadata.userId !== auth.user.id) {
    return { status: 403, data: { error: 'Sem permissão para excluir esta imagem.' } };
  }

  await env.PDF_BUCKET.delete(key);
  return { status: 200, data: { ok: true } };
}
