import type { AuthContext, Env, NoteDTO } from './types';

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

function sanitizeFilename(rawName: string): string {
  const base = rawName.trim().replace(/[/\\:*?"<>|\r\n]+/g, '_') || 'documento.pdf';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function stripPdfExtension(filename: string): string {
  return filename.replace(/\.pdf$/i, '').trim() || 'Documento PDF';
}

async function hasPdfMagicHeader(file: File): Promise<boolean> {
  try {
    const headerBuf = await file.slice(0, 5).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    // "%PDF-" = [0x25, 0x50, 0x44, 0x46, 0x2d]
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  } catch {
    return false;
  }
}

/**
 * Remove objetos do R2 de forma segura (sem quebrar o fluxo caso algum já tenha sido removido)
 */
export async function deleteR2FilesSafe(
  env: Env,
  fileKeys: string[]
): Promise<void> {
  if (!env.PDF_BUCKET || fileKeys.length === 0) return;
  const uniqueKeys = Array.from(new Set(fileKeys.filter(Boolean)));
  if (uniqueKeys.length === 0) return;

  try {
    await env.PDF_BUCKET.delete(uniqueKeys);
  } catch (err) {
    console.error('[R2 Delete Error]', err);
  }
}

/**
 * POST /api/notes/pdf
 * Faz upload de um arquivo PDF (até 10 MB) para o Cloudflare R2 e cria o item na tabela `notes`
 */
export async function handleUploadNotePdf(
  auth: AuthContext,
  request: Request,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  if (!env.PDF_BUCKET) {
    return {
      status: 503,
      data: {
        error:
          'Armazenamento R2 (PDF_BUCKET) não está configurado neste ambiente.',
      },
    };
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('multipart/form-data')) {
    return {
      status: 400,
      data: { error: 'Envie o arquivo via multipart/form-data.' },
    };
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return {
      status: 400,
      data: { error: 'Não foi possível ler o formulário de upload.' },
    };
  }

  const fileEntry = formData.get('file');
  if (!fileEntry || typeof fileEntry === 'string') {
    return {
      status: 400,
      data: { error: 'Nenhum arquivo PDF enviado.' },
    };
  }

  const file = fileEntry as File;
  if (file.size <= 0) {
    return {
      status: 400,
      data: { error: 'O arquivo PDF está vazio.' },
    };
  }

  if (file.size > MAX_PDF_SIZE_BYTES) {
    return {
      status: 413,
      data: { error: 'O PDF excede o limite máximo permitido de 10 MB.' },
    };
  }

  const rawFileName = file.name || 'documento.pdf';
  const looksLikePdf =
    file.type === 'application/pdf' ||
    rawFileName.toLowerCase().endsWith('.pdf');

  if (!looksLikePdf || !(await hasPdfMagicHeader(file))) {
    return {
      status: 400,
      data: { error: 'Formato inválido. Envie apenas arquivos PDF válidos.' },
    };
  }

  const folderIdRaw = formData.get('folderId');
  const folderId =
    typeof folderIdRaw === 'string' && folderIdRaw.trim().length > 0
      ? folderIdRaw.trim()
      : null;

  const titleRaw = formData.get('title');
  const safeFileName = sanitizeFilename(rawFileName);
  const title =
    typeof titleRaw === 'string' && titleRaw.trim().length > 0
      ? titleRaw.trim()
      : stripPdfExtension(safeFileName);

  const now = Date.now();
  const noteId = `pdf-${now}-${crypto.randomUUID().slice(0, 8)}`;
  const userId = auth.user.id;
  const fileKey = `pdfs/${userId}/${noteId}.pdf`;

  try {
    await env.PDF_BUCKET.put(fileKey, file.stream(), {
      httpMetadata: {
        contentType: 'application/pdf',
      },
      customMetadata: {
        userId,
        noteId,
        fileName: safeFileName,
      },
    });
  } catch (err) {
    console.error('[R2 Upload Error]', err);
    return {
      status: 500,
      data: { error: 'Falha ao salvar o PDF no armazenamento R2.' },
    };
  }

  try {
    await env.DB.prepare(
      `INSERT INTO notes (
        user_id, id, title, content, note_type, file_key, file_name, file_size, mime_type,
        folder_id, is_pinned, color, sort_order, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, 'pdf', ?, ?, ?, 'application/pdf', ?, 0, NULL, 0, ?, ?, NULL)`
    )
      .bind(
        userId,
        noteId,
        title,
        '',
        fileKey,
        safeFileName,
        file.size,
        folderId,
        now,
        now
      )
      .run();
  } catch (err) {
    console.error('[D1 Insert PDF Note Error]', err);
    // Rollback do objeto no R2 para evitar arquivo órfão
    await deleteR2FilesSafe(env, [fileKey]);
    return {
      status: 500,
      data: { error: 'Falha ao registrar o PDF no banco de dados.' },
    };
  }

  const note: NoteDTO = {
    id: noteId,
    title,
    content: '',
    noteType: 'pdf',
    fileKey,
    fileName: safeFileName,
    fileSize: file.size,
    mimeType: 'application/pdf',
    folderId,
    isPinned: false,
    color: null,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  return {
    status: 201,
    data: { note },
  };
}

/**
 * GET /api/notes/pdf/:id
 * Faz stream do arquivo PDF armazenado no R2 apenas para o usuário autenticado proprietário
 */
export async function handleDownloadNotePdf(
  auth: AuthContext,
  noteId: string,
  download: boolean,
  env: Env,
  corsHeaders: Headers
): Promise<Response> {
  const jsonHeaders = new Headers(corsHeaders);
  jsonHeaders.set('Content-Type', 'application/json; charset=utf-8');
  jsonHeaders.set('Cache-Control', 'no-store');

  if (!env.PDF_BUCKET) {
    return new Response(
      JSON.stringify({ error: 'Armazenamento R2 (PDF_BUCKET) não configurado.' }),
      { status: 503, headers: jsonHeaders }
    );
  }

  const row = await env.DB.prepare(
    `SELECT file_key, file_name, title
     FROM notes
     WHERE user_id = ? AND id = ? AND note_type = 'pdf'`
  )
    .bind(auth.user.id, noteId)
    .first<{
      file_key: string | null;
      file_name: string | null;
      title: string | null;
    }>();

  if (!row || !row.file_key) {
    return new Response(
      JSON.stringify({ error: 'Arquivo PDF não encontrado.' }),
      { status: 404, headers: jsonHeaders }
    );
  }

  const object = await env.PDF_BUCKET.get(row.file_key);
  if (!object || !object.body) {
    return new Response(
      JSON.stringify({ error: 'Conteúdo do PDF não encontrado no armazenamento.' }),
      { status: 404, headers: jsonHeaders }
    );
  }

  const safeName = sanitizeFilename(
    row.file_name || (row.title ? `${row.title}.pdf` : 'documento.pdf')
  );
  const encodedName = encodeURIComponent(safeName);
  const disposition = download ? 'attachment' : 'inline';

  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/pdf');
  headers.set(
    'Content-Disposition',
    `${disposition}; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodedName}`
  );
  headers.set('Cache-Control', 'private, max-age=3600');
  if (typeof object.size === 'number') {
    headers.set('Content-Length', String(object.size));
  }

  return new Response(object.body, {
    status: 200,
    headers,
  });
}
