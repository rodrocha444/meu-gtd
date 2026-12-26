import {
  ApiError,
  AUTH_EXPIRED_EVENT,
  AUTH_TOKEN_STORAGE_KEY,
  AUTH_USER_STORAGE_KEY,
  getApiBaseUrl,
  getStoredToken,
} from './api';
import type { UINote } from '../types/note';

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const PDF_REQUEST_TIMEOUT_MS = 60_000; // 60s para upload/download de arquivos até 10 MB

/**
 * Formata tamanho de arquivo em bytes para string legível em PT-BR (ex: "2,4 MB")
 */
export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/**
 * Valida localmente se o arquivo selecionado é um PDF dentro do limite de 10 MB
 */
export function validatePdfFile(file: File): string | null {
  const isPdf =
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');

  if (!isPdf) {
    return 'Selecione apenas arquivos no formato PDF (.pdf).';
  }
  if (file.size <= 0) {
    return 'O arquivo PDF selecionado está vazio.';
  }
  if (file.size > MAX_PDF_SIZE_BYTES) {
    return `O arquivo excede o limite de 10 MB (${formatFileSize(file.size)}).`;
  }
  return null;
}

/**
 * Abre o seletor de arquivos do sistema filtrado para PDFs
 */
export function pickPdfFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';

    input.onchange = () => {
      const file = input.files?.[0] ?? null;
      resolve(file);
      input.remove();
    };

    input.oncancel = () => {
      resolve(null);
      input.remove();
    };

    document.body.appendChild(input);
    input.click();
  });
}

function handleUnauthorizedResponse(): void {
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

/**
 * Envia um arquivo PDF (até 10 MB) para POST /api/notes/pdf e retorna o item UINote criado
 */
export async function uploadPdfNote(
  file: File,
  folderId?: string | null
): Promise<UINote> {
  const validationError = validatePdfFile(file);
  if (validationError) {
    throw new ApiError(validationError, { status: 400 });
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(
      'Conecte-se à internet para enviar arquivos PDF.',
      { status: 0, isNetworkError: true }
    );
  }

  const token = getStoredToken();
  if (!token) {
    throw new ApiError('Sessão não autenticada.', { status: 401 });
  }

  const formData = new FormData();
  formData.append('file', file, file.name);
  if (folderId) {
    formData.append('folderId', folderId);
  }

  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    PDF_REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/notes/pdf`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      body: formData,
      signal: controller.signal,
    });

    let payload: Record<string, unknown> | null = null;
    try {
      payload = (await response.json()) as Record<string, unknown>;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      if (response.status === 401) {
        handleUnauthorizedResponse();
      }
      const message =
        payload && typeof payload.error === 'string'
          ? payload.error
          : `Erro ao enviar PDF (HTTP ${response.status}).`;
      throw new ApiError(message, { status: response.status });
    }

    if (!payload || !payload.note) {
      throw new ApiError('Resposta inválida do servidor ao enviar PDF.', {
        status: 500,
      });
    }

    return payload.note as UINote;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        'Tempo limite esgotado ao enviar o PDF. Tente novamente.',
        { status: 0, isNetworkError: true }
      );
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Falha de conexão ao enviar o PDF.',
      { status: 0, isNetworkError: true }
    );
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Baixa o binário do PDF autenticado via Bearer Token e retorna um Blob
 */
export async function fetchPdfBlob(noteId: string): Promise<Blob> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(
      'Sem conexão com a internet. Conecte-se para visualizar este PDF.',
      { status: 0, isNetworkError: true }
    );
  }

  const token = getStoredToken();
  if (!token) {
    throw new ApiError('Sessão não autenticada.', { status: 401 });
  }

  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    PDF_REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetch(
      `${getApiBaseUrl()}/api/notes/pdf/${encodeURIComponent(noteId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      if (response.status === 401) {
        handleUnauthorizedResponse();
      }
      let message = `Não foi possível carregar o PDF (HTTP ${response.status}).`;
      try {
        const data = (await response.json()) as Record<string, unknown>;
        if (typeof data.error === 'string') {
          message = data.error;
        }
      } catch {
        // ignore
      }
      throw new ApiError(message, { status: response.status });
    }

    return await response.blob();
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('Tempo limite esgotado ao carregar o PDF.', {
        status: 0,
        isNetworkError: true,
      });
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Falha de conexão ao carregar o PDF.',
      { status: 0, isNetworkError: true }
    );
  } finally {
    window.clearTimeout(timer);
  }
}
