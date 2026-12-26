import {
  ApiError,
  AUTH_EXPIRED_EVENT,
  AUTH_TOKEN_STORAGE_KEY,
  AUTH_USER_STORAGE_KEY,
  getApiBaseUrl,
  getStoredToken,
} from '../lib/api';

/**
 * Utilitário para seleção, compressão WebP (1280px, qualidade 0.70) e upload binário para Cloudflare R2.
 * Evita overhead de +33% do Base64 no D1 e mantém o sync leve.
 */

const IMAGE_UPLOAD_TIMEOUT_MS = 30_000;
const MEDIA_IMAGE_PATH_REGEX =
  /\/api\/media\/images\/([a-f0-9]{48}\.(?:webp|jpg|png|gif|svg))(?:\?.*)?$/;

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Comprime uma imagem redimensionando-a e convertendo para Blob binário WebP (fallback JPEG).
 * Gera arquivos compactos (~60 KB a 150 KB) sem o overhead de Base64.
 */
export async function compressImageToBlob(
  file: File,
  maxWidth = 1280,
  maxHeight = 1280,
  quality = 0.7
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  if (file.type === 'image/svg+xml') {
    return {
      blob: file,
      mimeType: 'image/svg+xml',
      extension: 'svg',
    };
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = async () => {
        try {
          let width = img.width;
          let height = img.height;

          if (width > maxWidth || height > maxHeight) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({
              blob: file,
              mimeType: file.type || 'image/jpeg',
              extension: file.type === 'image/png' ? 'png' : 'jpg',
            });
            return;
          }

          ctx.drawImage(img, 0, 0, width, height);

          let blob = await canvasToBlobAsync(canvas, 'image/webp', quality);
          if (blob && blob.type === 'image/webp') {
            resolve({ blob, mimeType: 'image/webp', extension: 'webp' });
            return;
          }

          blob = await canvasToBlobAsync(canvas, 'image/jpeg', quality);
          if (blob) {
            resolve({ blob, mimeType: 'image/jpeg', extension: 'jpg' });
            return;
          }

          reject(new Error('Falha ao comprimir a imagem no navegador.'));
        } catch (err) {
          reject(err);
        }
      };

      img.onerror = (err) => reject(err);
      img.src = event.target?.result as string;
    };

    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

/**
 * Comprime a imagem para WebP (1280px, q=0.70) e faz upload binário para o Cloudflare R2.
 * Exige conexão ativa com a internet.
 */
export async function compressAndUploadImage(
  file: File,
  maxWidth = 1280,
  maxHeight = 1280,
  quality = 0.7
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError('Conecte-se à internet para enviar imagens.', {
      status: 0,
      isNetworkError: true,
    });
  }

  const token = getStoredToken();
  if (!token) {
    throw new ApiError('Sessão não autenticada.', { status: 401 });
  }

  const { blob, extension } = await compressImageToBlob(
    file,
    maxWidth,
    maxHeight,
    quality
  );

  const formData = new FormData();
  formData.append('file', blob, `image.${extension}`);

  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    IMAGE_UPLOAD_TIMEOUT_MS
  );

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/media/images`, {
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
      const message =
        payload && typeof payload.error === 'string'
          ? payload.error
          : `Erro ao enviar imagem (HTTP ${response.status}).`;
      throw new ApiError(message, { status: response.status });
    }

    const relativeUrl = typeof payload?.url === 'string' ? payload.url : '';
    if (!relativeUrl) {
      throw new ApiError('Resposta inválida do servidor ao enviar imagem.', {
        status: 500,
      });
    }

    return `${getApiBaseUrl()}${relativeUrl}`;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('Tempo limite esgotado ao enviar a imagem.', {
        status: 0,
        isNetworkError: true,
      });
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Falha de conexão ao enviar a imagem.',
      { status: 0, isNetworkError: true }
    );
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Remove do R2 uma imagem previamente enviada (best-effort; ignora URLs antigas em Base64)
 */
export async function deleteUploadedImageByUrl(url: string): Promise<void> {
  const match = MEDIA_IMAGE_PATH_REGEX.exec(url);
  if (!match || !match[1]) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const token = getStoredToken();
  if (!token) return;

  try {
    await fetch(
      `${getApiBaseUrl()}/api/media/images/${encodeURIComponent(match[1])}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
  } catch {
    // Best-effort; limpeza adicional também ocorre na exclusão definitiva da tarefa/nota
  }
}

/**
 * Comprime uma imagem redimensionando-a e convertendo para WebP (com fallback para JPEG)
 * Mantida para retrocompatibilidade caso necessária.
 */
export async function compressAndConvertToBase64(
  file: File,
  maxWidth = 1280,
  maxHeight = 1280,
  quality = 0.7
): Promise<string> {
  return new Promise((resolve, reject) => {
    // Se o arquivo já for SVG ou outro vetor, podemos ler direto
    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Mantém a proporção redimensionando para o limite máximo
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }

        // Fundo transparente ou preto suave caso necessário
        ctx.drawImage(img, 0, 0, width, height);

        // Tenta exportar em WebP; se não suportado pelo browser, cai para JPEG
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        resolve(dataUrl);
      };

      img.onerror = (err) => reject(err);
      img.src = event.target?.result as string;
    };

    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

/**
 * Abre o seletor nativo de arquivos do sistema (funciona no Web, PWA e WebView do Capacitor)
 */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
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

/**
 * Extrai um arquivo de imagem caso o usuário tenha colado (Ctrl+V / Cmd+V) uma imagem da área de transferência
 */
export function extractImageFromClipboard(
  event: React.ClipboardEvent | ClipboardEvent
): File | null {
  const items = event.clipboardData?.items;
  if (!items) return null;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }

  return null;
}

/**
 * Insere texto na posição do cursor em um HTMLTextAreaElement preservando o histórico de undo
 */
export function insertTextAtCursor(
  textarea: HTMLTextAreaElement,
  textToInsert: string
): void {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const original = textarea.value;

  const prefix = start > 0 && original[start - 1] !== '\n' ? '\n' : '';
  const suffix = end < original.length && original[end] !== '\n' ? '\n' : '';
  const insertion = `${prefix}${textToInsert}${suffix}`;

  const updated =
    original.substring(0, start) + insertion + original.substring(end);

  textarea.value = updated;
  const newCursorPos = start + insertion.length;
  textarea.setSelectionRange(newCursorPos, newCursorPos);
  textarea.focus();
}

export interface TaskImageAttachment {
  id: string;
  alt: string;
  src: string;
}

/**
 * Separa imagens Markdown (![alt](src)) do texto da descrição
 */
export function extractImagesFromMarkdown(markdown: string): {
  cleanText: string;
  images: TaskImageAttachment[];
} {
  if (!markdown) return { cleanText: '', images: [] };

  const images: TaskImageAttachment[] = [];
  // Regex compatível com imagens Base64 e URLs externas em Markdown
  const regex = /!\[(.*?)\]\(((?:data:image\/[^)]+)|(?:https?:\/\/[^)]+)|[^\s)]+)\)/g;

  let match: RegExpExecArray | null;
  let counter = 0;
  while ((match = regex.exec(markdown)) !== null) {
    images.push({
      id: `img-${Date.now()}-${counter++}`,
      alt: match[1] || 'imagem',
      src: match[2] || '',
    });
  }

  // Remove as tags de imagens do texto, normalizando quebras de linha excedentes
  const cleanText = markdown
    .replace(regex, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, images };
}

/**
 * Recombina texto limpo e anexos de imagem no formato Markdown padrão
 */
export function combineMarkdownWithImages(
  cleanText: string,
  images: TaskImageAttachment[]
): string {
  const imagesMarkdown = images
    .filter((img) => Boolean(img.src))
    .map((img) => `![${img.alt || 'imagem'}](${img.src})`)
    .join('\n\n');

  if (!cleanText.trim()) return imagesMarkdown;
  if (images.length === 0) return cleanText;

  return `${cleanText.trim()}\n\n${imagesMarkdown}`;
}
