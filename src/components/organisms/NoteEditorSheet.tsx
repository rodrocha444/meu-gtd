import React, { useState, useEffect, useRef } from 'react';
import {
  BookOpen,
  Edit3,
  Pin,
  Trash2,
  X,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import { SheetHandle } from '../atoms/SheetHandle';
import { NoteFolderBadge } from '../atoms/NoteFolderBadge';
import {
  NoteFormattingToolbar,
  type FormatAction,
} from '../molecules/NoteFormattingToolbar';
import { ImageResizeOverlay } from '../molecules/ImageResizeOverlay';
import { NotePreviewImageButtons } from '../molecules/NotePreviewImageButtons';
import { ImageViewerModal } from '../molecules/ImageViewerModal';
import {
  markdownToHtml,
  htmlToPlainText,
  createChecklistRowHtml,
  normalizeChecklistHtml,
} from '../../utils/markdownConverter';
import { linkifyHtml, normalizeLinkHref } from '../../utils/linkify';
import {
  compressAndUploadImage,
  deleteUploadedImageByUrl,
  pickImageFile,
  extractImageFromClipboard,
} from '../../utils/imageUpload';
import type { UINote, UINoteFolder } from '../../types/note';

interface NoteEditorSheetProps {
  note: UINote | null;
  isOpen: boolean;
  folders: UINoteFolder[];
  initialMode?: 'edit' | 'preview';
  onClose: () => void;
  onUpdateNote: (
    noteId: string,
    updates: Partial<Pick<UINote, 'title' | 'content' | 'folderId' | 'isPinned'>>
  ) => void;
  onDeleteNote: (note: UINote) => void;
}

export const NoteEditorSheet: React.FC<NoteEditorSheetProps> = ({
  note,
  isOpen,
  folders,
  initialMode,
  onClose,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [title, setTitle] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [previewMode, setPreviewMode] = useState<'edit' | 'preview'>(() => {
    if (initialMode) return initialMode;
    return note && (note.title.trim() || note.content.trim()) ? 'preview' : 'edit';
  });
  const [rawHtml, setRawHtml] = useState('');
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null);
  const [fullscreenImage, setFullscreenImage] = useState<{ src: string; alt?: string } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const imageErrorTimerRef = useRef<number | null>(null);

  const showImageError = (err: unknown) => {
    const msg =
      err instanceof Error
        ? err.message
        : 'Não foi possível enviar a imagem.';
    setImageError(msg);
    if (imageErrorTimerRef.current !== null) {
      window.clearTimeout(imageErrorTimerRef.current);
    }
    imageErrorTimerRef.current = window.setTimeout(() => {
      setImageError(null);
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (imageErrorTimerRef.current !== null) {
        window.clearTimeout(imageErrorTimerRef.current);
      }
    };
  }, []);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isInternalTypingRef = useRef(false);
  const lastEditorSelectionRef = useRef<Range | null>(null);

  const saveEditorSelection = () => {
    const sel = window.getSelection();
    if (
      sel &&
      sel.rangeCount > 0 &&
      editorRef.current &&
      editorRef.current.contains(sel.getRangeAt(0).commonAncestorContainer)
    ) {
      lastEditorSelectionRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const insertImageIntoEditor = (base64: string, targetRange?: Range | null) => {
    if (!editorRef.current) return;
    editorRef.current.focus();

    const img = document.createElement('img');
    img.src = base64;
    img.alt = 'Imagem da anotação';
    img.loading = 'lazy';

    // Container de parágrafo seguinte para permitir continuar digitando abaixo da imagem facilmente
    const followUpP = document.createElement('p');
    followUpP.innerHTML = '<br>';

    const sel = window.getSelection();
    let range = targetRange;

    // Se o targetRange não for válido ou estiver fora do editor, verifica a seleção atual
    if (
      !range ||
      !editorRef.current.contains(range.commonAncestorContainer)
    ) {
      if (
        sel &&
        sel.rangeCount > 0 &&
        editorRef.current.contains(sel.getRangeAt(0).commonAncestorContainer)
      ) {
        range = sel.getRangeAt(0);
      } else {
        range = null;
      }
    }

    if (range) {
      range.deleteContents();
      range.insertNode(img);
      img.after(followUpP);

      const newRange = document.createRange();
      newRange.setStart(followUpP, 0);
      newRange.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(newRange);
      lastEditorSelectionRef.current = newRange;
    } else {
      editorRef.current.appendChild(img);
      editorRef.current.appendChild(followUpP);

      const newRange = document.createRange();
      newRange.setStart(followUpP, 0);
      newRange.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(newRange);
      lastEditorSelectionRef.current = newRange;
    }

    handleContentSync();
    setSelectedImg(img);
    void NativeBridge.hapticLightImpact();
  };

  const handleImageSelect = async (file: File) => {
    try {
      const url = await compressAndUploadImage(file);
      insertImageIntoEditor(url, lastEditorSelectionRef.current);
    } catch (err) {
      console.error('Erro ao enviar imagem:', err);
      showImageError(err);
    }
  };

  useEffect(() => {
    setSelectedImg(null);
    if (note) {
      setTitle(note.title);
      setIsPinned(note.isPinned);

      const resolvedMode =
        initialMode ?? (note.title.trim() || note.content.trim() ? 'preview' : 'edit');
      setPreviewMode(resolvedMode);

      const initialHtml = linkifyHtml(
        normalizeChecklistHtml(markdownToHtml(note.content))
      );
      setRawHtml(initialHtml);

      if (editorRef.current && !isInternalTypingRef.current) {
        editorRef.current.innerHTML = initialHtml;
      }
    }
  }, [note?.id, initialMode]);

  if (!isOpen || !note) return null;

  const currentFolder = note.folderId
    ? folders.find((f) => f.id === note.folderId) ?? null
    : null;

  const handleTitleChange = (val: string) => {
    setTitle(val);
    onUpdateNote(note.id, { title: val });
  };

  const handleTogglePin = () => {
    const nextPin = !isPinned;
    setIsPinned(nextPin);
    void NativeBridge.hapticLightImpact();
    onUpdateNote(note.id, { isPinned: nextPin });
  };

  const handleContentSync = () => {
    if (!editorRef.current) return;
    isInternalTypingRef.current = true;
    const html = editorRef.current.innerHTML;
    setRawHtml(html);
    onUpdateNote(note.id, { content: html });

    setTimeout(() => {
      isInternalTypingRef.current = false;
    }, 100);
  };

  const handleFormatAction = (action: FormatAction) => {
    if (!editorRef.current) return;
    editorRef.current.focus();

    if (lastEditorSelectionRef.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(lastEditorSelectionRef.current);
    }

    switch (action) {
      case 'bold':
        document.execCommand('bold', false);
        break;
      case 'italic':
        document.execCommand('italic', false);
        break;
      case 'strike':
        document.execCommand('strikeThrough', false);
        break;
      case 'highlight':
        document.execCommand('hiliteColor', false, 'rgba(251, 191, 36, 0.25)');
        break;
      case 'h1':
        document.execCommand('formatBlock', false, '<h1>');
        break;
      case 'h2':
        document.execCommand('formatBlock', false, '<h2>');
        break;
      case 'h3':
        document.execCommand('formatBlock', false, '<h3>');
        break;
      case 'bullet':
        document.execCommand('insertUnorderedList', false);
        break;
      case 'number':
        document.execCommand('insertOrderedList', false);
        break;
      case 'quote':
        document.execCommand('formatBlock', false, '<blockquote>');
        break;
      case 'codeblock':
        document.execCommand('formatBlock', false, '<pre>');
        break;
      case 'divider':
        document.execCommand('insertHorizontalRule', false);
        break;
      case 'checklist': {
        const sel = window.getSelection();
        let existingText = '';
        let targetBlock: HTMLElement | null = null;

        if (sel && sel.rangeCount > 0) {
          const anchor = sel.anchorNode;
          const parentEl = anchor instanceof HTMLElement ? anchor : anchor?.parentElement;
          targetBlock = parentEl?.closest('p, div, h1, h2, h3, li') as HTMLElement | null;
          if (
            targetBlock &&
            editorRef.current?.contains(targetBlock) &&
            !targetBlock.closest('[data-checklist-row="true"]')
          ) {
            existingText = targetBlock.textContent?.trim() || '';
          }
        }

        const itemHtml = createChecklistRowHtml(existingText, false);

        if (targetBlock && targetBlock !== editorRef.current && targetBlock.parentNode) {
          const tempDiv = document.createElement('div');
          tempDiv.innerHTML = itemHtml;
          const newRow = tempDiv.firstElementChild as HTMLElement;
          if (newRow) {
            targetBlock.parentNode.replaceChild(newRow, targetBlock);
            const textSpan = newRow.querySelector('[data-checklist-text="true"]');
            if (textSpan) {
              const newRange = document.createRange();
              newRange.selectNodeContents(textSpan);
              newRange.collapse(false);
              sel?.removeAllRanges();
              sel?.addRange(newRange);
            }
          }
        } else {
          document.execCommand('insertHTML', false, itemHtml);
        }
        break;
      }
      case 'code': {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const text = sel.toString();
          document.execCommand('insertHTML', false, `<code>${text || 'código'}</code>`);
        }
        break;
      }
      case 'image': {
        void (async () => {
          const file = await pickImageFile();
          if (!file) return;
          try {
            const url = await compressAndUploadImage(file);
            insertImageIntoEditor(url, lastEditorSelectionRef.current);
          } catch (err) {
            console.error('Erro ao enviar imagem:', err);
            showImageError(err);
          }
        })();
        break;
      }
    }

    handleContentSync();
  };

  const applyLinkifyToEditor = () => {
    if (!editorRef.current) return;
    const currentHtml = editorRef.current.innerHTML;
    const linkedHtml = linkifyHtml(currentHtml);
    if (linkedHtml !== currentHtml) {
      editorRef.current.innerHTML = linkedHtml;
      handleContentSync();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const imageFile = extractImageFromClipboard(e);
    if (imageFile) {
      e.preventDefault();
      void (async () => {
        try {
          const url = await compressAndUploadImage(imageFile);
          insertImageIntoEditor(url, lastEditorSelectionRef.current);
        } catch (err) {
          console.error('Erro ao colar imagem:', err);
          showImageError(err);
        }
      })();
      return;
    }

    const pastedText = e.clipboardData.getData('text/plain').trim();
    if (
      pastedText &&
      !/\s/.test(pastedText) &&
      /^(?:https?:\/\/|www\.)/i.test(pastedText)
    ) {
      const safeHref = normalizeLinkHref(pastedText);
      if (safeHref) {
        e.preventDefault();
        const escapedHref = safeHref.replace(/"/g, '&quot;');
        const escapedText = pastedText
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        document.execCommand(
          'insertHTML',
          false,
          `<a href="${escapedHref}" target="_blank" rel="noopener noreferrer">${escapedText}</a>`
        );
        handleContentSync();
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (previewMode !== 'edit') return;

    if (e.key === 'Enter' && !e.shiftKey) {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);

      const anchor = sel.anchorNode;
      const parentEl = anchor instanceof HTMLElement ? anchor : anchor?.parentElement;
      const checklistRow = parentEl?.closest('[data-checklist-row="true"]') as HTMLElement | null;

      if (checklistRow) {
        e.preventDefault();
        e.stopPropagation();

        const checklistText = checklistRow.querySelector('[data-checklist-text="true"]') as HTMLElement | null;
        const fullText = checklistText?.textContent?.replace(/\u200B/g, '').trim() || '';

        // Se o item estiver vazio: converte a linha em parágrafo normal para sair suavemente do modo checklist
        if (!fullText) {
          const p = document.createElement('p');
          p.innerHTML = '<br>';
          checklistRow.parentNode?.replaceChild(p, checklistRow);

          const newRange = document.createRange();
          newRange.setStart(p, 0);
          newRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(newRange);

          handleContentSync();
          return;
        }

        // Se tiver texto: divide na posição do cursor
        let textBefore = '';
        let textAfter = '';

        if (checklistText) {
          try {
            const preRange = range.cloneRange();
            preRange.selectNodeContents(checklistText);
            preRange.setEnd(range.startContainer, range.startOffset);
            const caretPos = preRange.toString().length;

            const originalText = checklistText.innerText || checklistText.textContent || '';
            textBefore = originalText.slice(0, caretPos);
            textAfter = originalText.slice(caretPos);

            checklistText.textContent = textBefore || '';
            if (!checklistText.textContent) {
              checklistText.innerHTML = '<br>';
            }
          } catch {
            textBefore = checklistText.textContent || '';
            textAfter = '';
          }
        }

        // Cria o próximo item de checklist desmarcado
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = createChecklistRowHtml(textAfter, false);
        const newRow = tempDiv.firstElementChild as HTMLElement;

        if (newRow) {
          if (checklistRow.nextSibling) {
            checklistRow.parentNode?.insertBefore(newRow, checklistRow.nextSibling);
          } else {
            checklistRow.parentNode?.appendChild(newRow);
          }

          const newTextSpan = newRow.querySelector('[data-checklist-text="true"]');
          if (newTextSpan) {
            const newRange = document.createRange();
            newRange.selectNodeContents(newTextSpan);
            newRange.collapse(false);
            sel.removeAllRanges();
            sel.addRange(newRange);
          }
        }

        handleContentSync();
        return;
      }
    }

    if (e.key === 'Backspace') {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);

      const anchor = sel.anchorNode;
      const parentEl = anchor instanceof HTMLElement ? anchor : anchor?.parentElement;
      const checklistRow = parentEl?.closest('[data-checklist-row="true"]') as HTMLElement | null;

      if (checklistRow) {
        const checklistText = checklistRow.querySelector('[data-checklist-text="true"]') as HTMLElement | null;
        const currentText = checklistText?.textContent?.replace(/\u200B/g, '').trim() || '';

        // Se o checklist está vazio e o usuário aperta backspace: converte para parágrafo normal
        if (!currentText) {
          e.preventDefault();
          e.stopPropagation();

          const p = document.createElement('p');
          p.innerHTML = '<br>';
          checklistRow.parentNode?.replaceChild(p, checklistRow);

          const newRange = document.createRange();
          newRange.setStart(p, 0);
          newRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(newRange);

          handleContentSync();
          return;
        }

        // Se o cursor estiver no início absoluto do texto: converte em parágrafo preservando o texto
        if (checklistText && range.collapsed) {
          try {
            const preRange = range.cloneRange();
            preRange.selectNodeContents(checklistText);
            preRange.setEnd(range.startContainer, range.startOffset);
            if (preRange.toString().length === 0) {
              e.preventDefault();
              e.stopPropagation();

              const p = document.createElement('p');
              p.textContent = checklistText.textContent || '';
              if (!p.textContent) p.innerHTML = '<br>';
              checklistRow.parentNode?.replaceChild(p, checklistRow);

              const newRange = document.createRange();
              newRange.setStart(p.firstChild || p, 0);
              newRange.collapse(true);
              sel.removeAllRanges();
              sel.addRange(newRange);

              handleContentSync();
              return;
            }
          } catch {
            // fallback silencioso
          }
        }
      }
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    const anchorEl = target.closest('a') as HTMLAnchorElement | null;
    if (anchorEl) {
      const safeHref = normalizeLinkHref(anchorEl.getAttribute('href') ?? '');
      if (safeHref) {
        if (previewMode === 'preview') {
          e.stopPropagation();
          void NativeBridge.hapticLightImpact();
          return;
        }
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          e.stopPropagation();
          void NativeBridge.hapticLightImpact();
          window.open(safeHref, '_blank', 'noopener,noreferrer');
          return;
        }
      }
    }

    if (target.tagName.toLowerCase() === 'img') {
      e.stopPropagation();
      void NativeBridge.hapticLightImpact();
      if (previewMode === 'edit') {
        setSelectedImg(target as HTMLImageElement);
      } else {
        const imgEl = target as HTMLImageElement;
        setFullscreenImage({
          src: imgEl.src,
          alt: imgEl.alt || 'Imagem da anotação',
        });
      }
      return;
    }

    if (selectedImg) {
      setSelectedImg(null);
    }

    const toggleBtn = target.closest('[data-checklist-toggle]');
    if (toggleBtn) {
      e.preventDefault();
      e.stopPropagation();
      void NativeBridge.hapticLightImpact();
      const row = toggleBtn.closest('[data-checklist-row]') as HTMLElement;
      if (row) {
        const isChecked = row.getAttribute('data-checked') === 'true';
        const nextChecked = !isChecked;
        row.setAttribute('data-checked', String(nextChecked));

        // Assegura classe nativa moderna e ícone SVG caso seja legado
        if (!toggleBtn.classList.contains('checklist-toggle')) {
          toggleBtn.className = 'checklist-toggle';
        }
        if (!toggleBtn.querySelector('.checklist-icon')) {
          toggleBtn.innerHTML =
            '<svg class="checklist-icon" viewBox="0 0 14 14" fill="none"><path d="M3 7.5L5.5 10L11 4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        }

        handleContentSync();
      }
    } else if (previewMode === 'edit' && e.target === e.currentTarget && editorRef.current) {
      editorRef.current.focus();
    }
  };

  const plainText = htmlToPlainText(rawHtml || note.content);
  const wordCount = plainText ? plainText.split(/\s+/).length : 0;
  const charCount = plainText.length;

  return (
    <div
      className="absolute inset-0 z-50 flex flex-col justify-end md:justify-center md:items-center bg-black/75 backdrop-blur-xs p-0 pt-[calc(var(--safe-top,0px)+0.5rem)] md:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          paddingBottom:
            'max(0.75rem, calc(var(--safe-bottom, 0px) - var(--keyboard-height, 0px)))',
        }}
        className="w-full max-w-2xl h-full max-h-[calc(100%-0.25rem)] md:h-[85vh] md:max-h-[85vh] flex flex-col bg-zinc-900 border-t md:border border-zinc-800 rounded-t-3xl md:rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="shrink-0">
          <SheetHandle />
        </div>

        {/* Barra superior de ações */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-800/80 bg-zinc-950/40 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={isPinned ? 'Desafixar anotação' : 'Fixar anotação'}
              onClick={handleTogglePin}
              className={`min-w-11 min-h-11 md:min-w-9 md:min-h-9 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                isPinned
                  ? 'text-amber-400 bg-amber-400/10 border border-amber-400/30'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <Pin className="w-4 h-4" />
              <span className="text-xs hidden sm:inline">
                {isPinned ? 'Fixada' : 'Fixar'}
              </span>
            </button>

            <div className="flex items-center bg-zinc-950 rounded-xl p-1 border border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setPreviewMode('edit');
                  setTimeout(() => editorRef.current?.focus(), 50);
                }}
                className={`min-h-9 md:min-h-8 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  previewMode === 'edit'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Editor</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  applyLinkifyToEditor();
                  setPreviewMode('preview');
                }}
                className={`min-h-9 md:min-h-8 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  previewMode === 'preview'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Visualização</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Excluir anotação"
              onClick={() => onDeleteNote(note)}
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-red-400 hover:bg-zinc-800 active:scale-95 transition-all"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Pasta atual & metadados */}
        <div className="px-5 pt-3 pb-1 flex items-center justify-between gap-3 shrink-0">
          {currentFolder ? (
            <NoteFolderBadge
              name={currentFolder.name}
              color={currentFolder.color}
              size="sm"
            />
          ) : (
            <span className="text-xs text-zinc-500 font-medium italic">
              Sem pasta (Geral)
            </span>
          )}
          <div className="text-xs text-zinc-500 font-medium">
            {wordCount} palavras • {charCount} carac.
          </div>
        </div>

        {/* Título da Nota */}
        <div
          className={`px-5 pt-1 shrink-0 ${
            previewMode === 'preview'
              ? 'pb-3 border-b border-zinc-800/70'
              : 'pb-2'
          }`}
        >
          {previewMode === 'preview' ? (
            <h1 className="text-xl md:text-2xl font-bold text-zinc-50 tracking-tight leading-snug break-words select-text">
              {title.trim() ? (
                title
              ) : (
                <span className="text-zinc-500 font-medium italic">
                  Sem título
                </span>
              )}
            </h1>
          ) : (
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="Título da anotação..."
              className="w-full bg-transparent text-lg md:text-xl font-bold text-zinc-100 placeholder-zinc-600 focus:outline-none tracking-tight"
            />
          )}
        </div>

        {/* Barra de Formatação WYSIWYG (Exibida no modo Editor) */}
        {previewMode === 'edit' && (
          <NoteFormattingToolbar
            onAction={handleFormatAction}
            onImageSelect={handleImageSelect}
          />
        )}

        {/* Editor WYSIWYG / Leitura Direta em Documento Markdown */}
        <div
          ref={scrollContainerRef}
          className={`relative flex-1 min-h-0 px-5 overflow-y-auto native-scroll-container ${
            previewMode === 'preview' ? 'py-4' : 'py-3'
          }`}
          onClick={handleEditorClick}
        >
          <div
            ref={editorRef}
            contentEditable={previewMode === 'edit'}
            suppressContentEditableWarning
            onInput={() => {
              saveEditorSelection();
              handleContentSync();
            }}
            onKeyUp={saveEditorSelection}
            onMouseUp={saveEditorSelection}
            onTouchEnd={saveEditorSelection}
            onSelect={saveEditorSelection}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            data-placeholder={
              previewMode === 'preview'
                ? 'Esta anotação ainda não tem conteúdo.'
                : 'Digite sua anotação aqui... Use a barra acima para formatar (títulos, negrito, itálico, listas, tarefas).'
            }
            className={`wysiwyg-content ${
              previewMode === 'preview'
                ? 'wysiwyg-preview cursor-default pb-10'
                : 'min-h-[320px] pb-10 cursor-text'
            }`}
          />

          {previewMode === 'edit' && selectedImg && (
            <ImageResizeOverlay
              imageElement={selectedImg}
              scrollContainerRef={scrollContainerRef}
              onResize={() => {
                handleContentSync();
              }}
              onOpenFullscreen={() => {
                setFullscreenImage({
                  src: selectedImg.src,
                  alt: selectedImg.alt || 'Imagem da anotação',
                });
              }}
              onRemove={() => {
                const removedSrc = selectedImg.getAttribute('src') || selectedImg.src;
                selectedImg.remove();
                setSelectedImg(null);
                handleContentSync();
                if (removedSrc) {
                  void deleteUploadedImageByUrl(removedSrc);
                }
                void NativeBridge.hapticLightImpact();
              }}
              onClose={() => setSelectedImg(null)}
            />
          )}

          {previewMode === 'preview' && (
            <NotePreviewImageButtons
              editorRef={editorRef}
              scrollContainerRef={scrollContainerRef}
              onOpenFullscreen={(src, alt) => {
                setFullscreenImage({ src, alt });
              }}
            />
          )}
        </div>

        {imageError && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-zinc-900/95 border border-red-500/60 text-red-100 text-xs font-medium shadow-2xl backdrop-blur-md">
            {imageError}
          </div>
        )}

        {/* Modal de visualização de imagem em tela cheia */}
        <ImageViewerModal
          isOpen={!!fullscreenImage}
          src={fullscreenImage?.src ?? null}
          alt={fullscreenImage?.alt}
          onClose={() => setFullscreenImage(null)}
        />
      </div>
    </div>
  );
};
