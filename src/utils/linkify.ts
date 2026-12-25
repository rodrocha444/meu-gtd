/**
 * Utilitários para detecção, normalização e sanitização de links em texto e HTML.
 */

export const AUTO_URL_REGEX = /((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi;

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * Normaliza uma URL e valida se o protocolo é seguro (http, https, mailto, tel).
 * Retorna null para URLs inválidas ou protocolos inseguros (ex: javascript:).
 */
export function normalizeLinkHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;

  try {
    const parsed = new URL(candidate);
    if (!SAFE_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Remove pontuação final que normalmente não faz parte da URL (ex: ponto final de frase),
 * preservando parênteses balanceados (ex: URLs da Wikipedia).
 */
export function trimTrailingUrlPunctuation(rawUrl: string): {
  url: string;
  trailing: string;
} {
  let url = rawUrl;
  let trailing = '';

  while (url.length > 0) {
    const lastChar = url[url.length - 1];
    if (!lastChar) break;

    if (/[.,;:!?"']/.test(lastChar)) {
      trailing = lastChar + trailing;
      url = url.slice(0, -1);
      continue;
    }

    if (lastChar === ')') {
      const opens = (url.match(/\(/g) ?? []).length;
      const closes = (url.match(/\)/g) ?? []).length;
      if (closes > opens) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }

    if (lastChar === ']') {
      const opens = (url.match(/\[/g) ?? []).length;
      const closes = (url.match(/\]/g) ?? []).length;
      if (closes > opens) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }

    if (lastChar === '}') {
      const opens = (url.match(/\{/g) ?? []).length;
      const closes = (url.match(/\}/g) ?? []).length;
      if (closes > opens) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }

    break;
  }

  return { url, trailing };
}

export interface TextLinkSegment {
  type: 'text' | 'link';
  text: string;
  href?: string;
}

/**
 * Quebra um texto simples em segmentos de texto e links auto-detectados.
 */
export function splitTextWithLinks(text: string): TextLinkSegment[] {
  if (!text) return [];

  const segments: TextLinkSegment[] = [];
  const regex = new RegExp(AUTO_URL_REGEX.source, 'gi');
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const matchIndex = match.index;
    const rawMatch = match[0];

    if (matchIndex > lastIndex) {
      segments.push({
        type: 'text',
        text: text.slice(lastIndex, matchIndex),
      });
    }

    const { url, trailing } = trimTrailingUrlPunctuation(rawMatch);
    const href = normalizeLinkHref(url);

    if (href) {
      segments.push({
        type: 'link',
        text: url,
        href,
      });
      if (trailing) {
        segments.push({
          type: 'text',
          text: trailing,
        });
      }
    } else {
      segments.push({
        type: 'text',
        text: rawMatch,
      });
    }

    lastIndex = matchIndex + rawMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: 'text',
      text: text.slice(lastIndex),
    });
  }

  return segments;
}

const SKIP_LINKIFY_TAGS = new Set([
  'A',
  'CODE',
  'PRE',
  'SCRIPT',
  'STYLE',
  'BUTTON',
  'TEXTAREA',
]);

/**
 * Converte URLs em texto puro dentro de um HTML em tags <a> seguras,
 * preservando atributos, imagens, blocos de código e links existentes.
 */
export function linkifyHtml(html: string): string {
  if (!html || typeof document === 'undefined') return html;

  const container = document.createElement('div');
  container.innerHTML = html;

  // Normaliza links existentes para garantir target/rel e protocolo seguro
  const existingAnchors = Array.from(container.querySelectorAll('a'));
  for (const anchor of existingAnchors) {
    const rawHref = anchor.getAttribute('href') ?? '';
    const safeHref = normalizeLinkHref(rawHref);
    if (!safeHref) {
      const textNode = document.createTextNode(anchor.textContent ?? '');
      anchor.replaceWith(textNode);
      continue;
    }
    anchor.setAttribute('href', safeHref);
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
  }

  // Coleta nós de texto elegíveis antes de mutar o DOM
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let currentNode = walker.nextNode();

  while (currentNode) {
    const textNode = currentNode as Text;
    const value = textNode.nodeValue;
    if (value && /(?:https?:\/\/|www\.)/i.test(value)) {
      let ancestor: Node | null = textNode.parentNode;
      let shouldSkip = false;
      while (ancestor && ancestor !== container) {
        if (
          ancestor.nodeType === Node.ELEMENT_NODE &&
          SKIP_LINKIFY_TAGS.has((ancestor as HTMLElement).tagName)
        ) {
          shouldSkip = true;
          break;
        }
        ancestor = ancestor.parentNode;
      }
      if (!shouldSkip) {
        textNodes.push(textNode);
      }
    }
    currentNode = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const value = textNode.nodeValue ?? '';
    const segments = splitTextWithLinks(value);
    const hasLinks = segments.some((segment) => segment.type === 'link');
    if (!hasLinks) continue;

    const fragment = document.createDocumentFragment();
    for (const segment of segments) {
      if (segment.type === 'link' && segment.href) {
        const a = document.createElement('a');
        a.href = segment.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = segment.text;
        fragment.appendChild(a);
      } else {
        fragment.appendChild(document.createTextNode(segment.text));
      }
    }

    textNode.parentNode?.replaceChild(fragment, textNode);
  }

  return container.innerHTML;
}
