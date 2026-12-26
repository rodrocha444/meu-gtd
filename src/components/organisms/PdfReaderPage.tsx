import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  PanelLeft,
  Pin,
  RefreshCw,
  RotateCw,
  ScrollText,
  Share2,
  Square,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { NativeBridge } from '../../lib/native';
import { fetchPdfBlob, formatFileSize } from '../../lib/pdfFiles';
import { CustomSegmentedControl, CustomSelect } from '../ui/CustomControls';
import { PdfPageCanvas } from '../molecules/PdfPageCanvas';
import type { UINote, UINoteFolder } from '../../types/note';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type ZoomMode = 'fit-width' | 'fit-page' | string;

type ReadingLayout = 'single' | 'continuous';

const MIN_ZOOM_SCALE = 0.5;
const MAX_ZOOM_SCALE = 3;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

function getTouchDistance(t1: Touch, t2: Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

interface PdfReaderPageProps {
  note: UINote;
  folders: UINoteFolder[];
  onBack: () => void;
  onUpdateNote: (
    noteId: string,
    updates: Partial<Pick<UINote, 'title' | 'folderId' | 'isPinned'>>
  ) => void;
  onDeleteNote: (note: UINote) => void;
}

export const PdfReaderPage: React.FC<PdfReaderPageProps> = ({
  note,
  folders,
  onBack,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [title, setTitle] = useState(note.title);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-width');
  const [rotation, setRotation] = useState(0);
  const [readingLayout, setReadingLayout] = useState<ReadingLayout>(() => {
    try {
      const saved = localStorage.getItem('meu_gtd_pdf_layout');
      return saved === 'continuous' ? 'continuous' : 'single';
    } catch {
      return 'single';
    }
  });
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pinchPreviewRatio, setPinchPreviewRatio] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Dimensões base (escala 1.0) da página 1 para cálculo de fit-width / fit-page
  const [basePageSize, setBasePageSize] = useState<{
    width: number;
    height: number;
  }>({ width: 595, height: 842 });
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 900,
    height: typeof window !== 'undefined' ? window.innerHeight - 140 : 700,
  }));

  const blobRef = useRef<Blob | null>(null);
  const readerRootRef = useRef<HTMLDivElement | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const isProgrammaticScrollRef = useRef(false);

  useEffect(() => {
    setTitle(note.title);
  }, [note.id, note.title]);

  // Fecha o menu de ações ao clicar fora ou pressionar Escape
  useEffect(() => {
    if (!isActionsMenuOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (
        actionsMenuRef.current &&
        !actionsMenuRef.current.contains(e.target as Node)
      ) {
        setIsActionsMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsActionsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isActionsMenuOpen]);

  // Mede a área útil interna do container (já descontando padding e scrollbar)
  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el) return;

    const updateSize = () => {
      const styles = window.getComputedStyle(el);
      const padX =
        (Number.parseFloat(styles.paddingLeft) || 0) +
        (Number.parseFloat(styles.paddingRight) || 0);
      const padY =
        (Number.parseFloat(styles.paddingTop) || 0) +
        (Number.parseFloat(styles.paddingBottom) || 0);
      const innerWidth = Math.max(120, Math.floor(el.clientWidth - padX - 2));
      const innerHeight = Math.max(160, Math.floor(el.clientHeight - padY - 2));

      setViewportSize((prev) =>
        prev.width === innerWidth && prev.height === innerHeight
          ? prev
          : { width: innerWidth, height: innerHeight }
      );
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showThumbnails, pdfDoc, isFullscreen]);

  // Carrega o PDF autenticado e inicializa o PDFDocumentProxy
  useEffect(() => {
    let cancelled = false;
    let loadingTaskRef: ReturnType<typeof getDocument> | null = null;

    setIsLoading(true);
    setErrorMessage(null);
    setPdfDoc(null);
    setNumPages(0);
    setCurrentPage(1);
    setRotation(0);
    blobRef.current = null;

    void (async () => {
      try {
        const blob = await fetchPdfBlob(note.id);
        if (cancelled) return;
        blobRef.current = blob;

        const arrayBuffer = await blob.arrayBuffer();
        if (cancelled) return;

        const loadingTask = getDocument({ data: arrayBuffer });
        loadingTaskRef = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }

        const firstPage = await doc.getPage(1);
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }

        const vp = firstPage.getViewport({ scale: 1 });
        setBasePageSize({ width: vp.width, height: vp.height });
        setNumPages(doc.numPages);
        setPdfDoc(doc);
        setIsLoading(false);
      } catch (err: unknown) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar o documento PDF.';
        setErrorMessage(msg);
        setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadingTaskRef) {
        void loadingTaskRef.destroy();
      }
    };
  }, [note.id, reloadNonce]);

  // Calcula a escala efetiva em função do zoomMode, viewport útil e rotação
  const effectiveScale = useMemo(() => {
    const isRotated = rotation % 180 !== 0;
    const pageW = isRotated ? basePageSize.height : basePageSize.width;
    const pageH = isRotated ? basePageSize.width : basePageSize.height;

    const availW = Math.max(120, viewportSize.width);
    const availH = Math.max(160, viewportSize.height);

    if (zoomMode === 'fit-width') {
      return Math.min(3, Math.max(0.1, availW / pageW));
    }
    if (zoomMode === 'fit-page') {
      const scaleW = availW / pageW;
      const scaleH = availH / pageH;
      return Math.min(3, Math.max(0.1, Math.min(scaleW, scaleH)));
    }
    const parsed = Number(zoomMode);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  }, [zoomMode, basePageSize, viewportSize, rotation]);

  const effectivePercent = Math.round(effectiveScale * pinchPreviewRatio * 100);
  const effectiveScaleRef = useRef(effectiveScale);
  effectiveScaleRef.current = effectiveScale;

  // Movimento de pinça (touch 2 dedos mobile/tablet + pinça no trackpad via ctrlKey+wheel)
  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el || !pdfDoc) return;

    let pinchStartDistance = 0;
    let pinchBaseScale = 1;
    let currentRatio = 1;
    let isPinching = false;
    let wheelCommitTimer: number | null = null;
    let wheelRatio = 1;

    const commitScaleWithScrollKeep = (ratioToApply: number) => {
      const baseScale = effectiveScaleRef.current;
      const nextScale = Math.min(
        MAX_ZOOM_SCALE,
        Math.max(MIN_ZOOM_SCALE, Number((baseScale * ratioToApply).toFixed(2)))
      );
      const actualRatio = nextScale / baseScale;

      if (Math.abs(nextScale - baseScale) >= 0.01) {
        const prevScrollLeft = el.scrollLeft;
        const prevScrollTop = el.scrollTop;
        const centerX = prevScrollLeft + el.clientWidth / 2;
        const centerY = prevScrollTop + el.clientHeight / 2;

        setZoomMode(String(nextScale));

        window.requestAnimationFrame(() => {
          el.scrollLeft = Math.max(0, centerX * actualRatio - el.clientWidth / 2);
          el.scrollTop = Math.max(0, centerY * actualRatio - el.clientHeight / 2);
        });
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        if (!t1 || !t2) return;
        pinchStartDistance = getTouchDistance(t1, t2);
        pinchBaseScale = effectiveScaleRef.current;
        currentRatio = 1;
        isPinching = pinchStartDistance > 10;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isPinching || e.touches.length !== 2) return;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;

      e.preventDefault();
      const dist = getTouchDistance(t1, t2);
      const rawRatio = dist / pinchStartDistance;
      const minRatio = MIN_ZOOM_SCALE / pinchBaseScale;
      const maxRatio = MAX_ZOOM_SCALE / pinchBaseScale;
      currentRatio = Math.min(maxRatio, Math.max(minRatio, rawRatio));
      setPinchPreviewRatio(currentRatio);
    };

    const finishPinch = () => {
      if (!isPinching) return;
      isPinching = false;
      const ratioToCommit = currentRatio;
      currentRatio = 1;
      setPinchPreviewRatio(1);
      commitScaleWithScrollKeep(ratioToCommit);
    };

    const handleWheel = (e: WheelEvent) => {
      // Pinça no trackpad (macOS / Windows) ou Ctrl + Scroll
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();

      const baseScale = effectiveScaleRef.current;
      const factor = Math.exp(-e.deltaY * 0.008);
      const minRatio = MIN_ZOOM_SCALE / baseScale;
      const maxRatio = MAX_ZOOM_SCALE / baseScale;
      wheelRatio = Math.min(maxRatio, Math.max(minRatio, wheelRatio * factor));
      setPinchPreviewRatio(wheelRatio);

      if (wheelCommitTimer !== null) {
        window.clearTimeout(wheelCommitTimer);
      }
      wheelCommitTimer = window.setTimeout(() => {
        const ratioToCommit = wheelRatio;
        wheelRatio = 1;
        setPinchPreviewRatio(1);
        commitScaleWithScrollKeep(ratioToCommit);
        wheelCommitTimer = null;
      }, 120);
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', finishPinch, { passive: true });
    el.addEventListener('touchcancel', finishPinch, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      if (wheelCommitTimer !== null) {
        window.clearTimeout(wheelCommitTimer);
      }
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', finishPinch);
      el.removeEventListener('touchcancel', finishPinch);
      el.removeEventListener('wheel', handleWheel);
    };
  }, [pdfDoc]);

  const handleSetReadingLayout = (next: ReadingLayout) => {
    void NativeBridge.hapticLightImpact();
    setReadingLayout(next);
    try {
      localStorage.setItem('meu_gtd_pdf_layout', next);
    } catch {
      // ignore
    }
  };

  const goToPage = useCallback(
    (targetPage: number) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, Math.round(targetPage)));
      setCurrentPage(clamped);

      if (readingLayout === 'continuous') {
        const el = pageRefs.current.get(clamped);
        if (el) {
          isProgrammaticScrollRef.current = true;
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
          }, 500);
        }
      } else if (viewportContainerRef.current) {
        viewportContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [numPages, readingLayout]
  );

  const handleZoomIn = useCallback(() => {
    void NativeBridge.hapticLightImpact();
    const nextStep = ZOOM_STEPS.find((s) => s > effectiveScale + 0.04);
    const target = nextStep ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
    setZoomMode(String(target) as ZoomMode);
  }, [effectiveScale]);

  const handleZoomOut = useCallback(() => {
    void NativeBridge.hapticLightImpact();
    const reversed = [...ZOOM_STEPS].reverse();
    const prevStep = reversed.find((s) => s < effectiveScale - 0.04);
    const target = prevStep ?? ZOOM_STEPS[0]!;
    setZoomMode(String(target) as ZoomMode);
  }, [effectiveScale]);

  // Atualiza página atual automaticamente durante a rolagem no modo Contínuo
  useEffect(() => {
    if (readingLayout !== 'continuous' || !pdfDoc || numPages <= 1) return;
    const rootEl = viewportContainerRef.current;
    if (!rootEl || typeof IntersectionObserver === 'undefined') return;

    const ratios = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        if (isProgrammaticScrollRef.current) return;
        for (const entry of entries) {
          const pNum = Number(entry.target.getAttribute('data-pdf-page'));
          if (Number.isFinite(pNum)) {
            ratios.set(pNum, entry.intersectionRatio);
          }
        }
        let bestPage = currentPage;
        let bestRatio = -1;
        for (const [pNum, ratio] of ratios.entries()) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestPage = pNum;
          }
        }
        if (bestRatio > 0 && bestPage !== currentPage) {
          setCurrentPage(bestPage);
        }
      },
      {
        root: rootEl,
        threshold: [0, 0.25, 0.5, 0.75, 1],
      }
    );

    for (const el of pageRefs.current.values()) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [readingLayout, pdfDoc, numPages]);

  const enterFullscreen = useCallback(() => {
    void NativeBridge.hapticLightImpact();
    setShowThumbnails(false);
    setIsActionsMenuOpen(false);
    setIsFullscreen(true);
    const root = readerRootRef.current;
    if (root && typeof root.requestFullscreen === 'function') {
      void root.requestFullscreen().catch(() => {
        // Fallback imersivo sem Fullscreen API nativa (ex: iOS Safari / WebView)
      });
    }
  }, []);

  const exitFullscreen = useCallback(() => {
    void NativeBridge.hapticLightImpact();
    setIsFullscreen(false);
    if (
      typeof document !== 'undefined' &&
      document.fullscreenElement &&
      typeof document.exitFullscreen === 'function'
    ) {
      void document.exitFullscreen().catch(() => {
        // ignore
      });
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      exitFullscreen();
    } else {
      enterFullscreen();
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  // Sincroniza quando o usuário sai do fullscreen nativo pelo Esc do navegador
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Atalhos de teclado de leitor de PDF
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (isFullscreen) {
          exitFullscreen();
          return;
        }
        if (showThumbnails) {
          setShowThumbnails(false);
        }
        return;
      }

      if (isEditingInput) return;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToPage(currentPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(currentPage - 1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        setZoomMode('fit-width');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentPage,
    goToPage,
    handleZoomIn,
    handleZoomOut,
    showThumbnails,
    isFullscreen,
    exitFullscreen,
    toggleFullscreen,
  ]);

  const folderOptions = useMemo(() => {
    return [
      { value: '__none__', label: 'Sem pasta (Raiz)' },
      ...folders.map((f) => ({
        value: f.id,
        label: f.name,
      })),
    ];
  }, [folders]);

  const zoomOptions = useMemo(() => {
    const presets: Array<{ value: ZoomMode; label: string }> = [
      {
        value: 'fit-width',
        label: 'Ajustar largura',
      },
      {
        value: 'fit-page',
        label: 'Ajustar página',
      },
      { value: '0.5', label: '50%' },
      { value: '0.75', label: '75%' },
      { value: '1', label: '100%' },
      { value: '1.25', label: '125%' },
      { value: '1.5', label: '150%' },
      { value: '2', label: '200%' },
      { value: '2.5', label: '250%' },
      { value: '3', label: '300%' },
    ];

    if (!presets.some((opt) => opt.value === zoomMode)) {
      presets.splice(2, 0, {
        value: zoomMode,
        label: `${effectivePercent}%`,
      });
    }

    return presets;
  }, [effectivePercent, zoomMode]);

  const commitTitle = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== note.title) {
      onUpdateNote(note.id, { title: trimmed });
    } else if (!trimmed) {
      setTitle(note.title);
    }
  };

  const handleSharePdf = async () => {
    const blob = blobRef.current;
    if (!blob) return;
    void NativeBridge.hapticLightImpact();

    const rawName =
      note.fileName ||
      `${(note.title || 'documento').replace(/\.pdf$/i, '')}.pdf`;
    const fileName = rawName.toLowerCase().endsWith('.pdf')
      ? rawName
      : `${rawName}.pdf`;

    try {
      const pdfFile = new File([blob], fileName, { type: 'application/pdf' });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pdfFile] })
      ) {
        await navigator.share({
          title: note.title || fileName,
          files: [pdfFile],
        });
        return;
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      // Fallback para download caso o compartilhamento nativo falhe
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const pageNumbers = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages]
  );

  return (
    <div
      ref={readerRootRef}
      className="h-[100dvh] w-full flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden select-none relative"
    >
      {/* =========================================================================
          CABEÇALHO SUPERIOR DA PÁGINA DEDICADA (oculto em tela cheia)
          ========================================================================= */}
      {!isFullscreen && (
        <header className="relative z-40 shrink-0 px-3 sm:px-5 py-2.5 border-b border-zinc-800/90 bg-zinc-900/90 backdrop-blur-md pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          {/* Esquerda: Voltar + Título Editável */}
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <button
              type="button"
              aria-label="Voltar para Anotações"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onBack();
              }}
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700/70 text-xs font-semibold transition-all active:scale-95 shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Voltar</span>
            </button>

            <div className="hidden sm:flex w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>

            <div className="flex-1 min-w-0">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                placeholder="Nome do documento PDF"
                aria-label="Nome do documento PDF"
                className="w-full bg-transparent text-sm sm:text-base font-semibold text-zinc-100 placeholder-zinc-500 focus:outline-hidden focus:bg-zinc-800/70 rounded-lg px-1.5 py-0.5 -ml-1.5 transition-colors truncate"
              />
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-300 border border-rose-500/25 text-2xs font-bold uppercase tracking-wide">
                  PDF
                </span>
                <span>{formatFileSize(note.fileSize)}</span>
                {numPages > 0 && (
                  <span className="text-zinc-500">
                    • {numPages} {numPages === 1 ? 'página' : 'páginas'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Direita: Pasta (desktop) + Ações do Arquivo */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 mr-1">
              <Folder className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <div className="w-44">
                <CustomSelect
                  value={note.folderId ?? '__none__'}
                  options={folderOptions}
                  onChange={(val) => {
                    onUpdateNote(note.id, {
                      folderId: val === '__none__' ? null : val,
                    });
                  }}
                />
              </div>
            </div>

            <div ref={actionsMenuRef} className="relative">
              <button
                type="button"
                aria-label="Ações do PDF"
                aria-expanded={isActionsMenuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  setIsActionsMenuOpen((open) => !open);
                }}
                className={`min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl border transition-colors ${
                  isActionsMenuOpen
                    ? 'bg-zinc-800 text-zinc-100 border-zinc-700'
                    : 'bg-zinc-900 text-zinc-300 hover:text-white border-zinc-800 hover:bg-zinc-800'
                }`}
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isActionsMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-48 rounded-2xl bg-zinc-900/98 border border-zinc-800 shadow-2xl shadow-black/60 backdrop-blur-md p-1.5 z-50"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      onUpdateNote(note.id, { isPinned: !note.isPinned });
                      setIsActionsMenuOpen(false);
                    }}
                    className={`w-full min-h-11 md:min-h-9 flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      note.isPinned
                        ? 'text-amber-300 hover:bg-amber-500/10'
                        : 'text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    <Pin className="w-4 h-4 shrink-0" />
                    <span>{note.isPinned ? 'Desafixar' : 'Fixar'}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={!blobRef.current}
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      void handleSharePdf();
                    }}
                    className="w-full min-h-11 md:min-h-9 flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                  >
                    <Share2 className="w-4 h-4 shrink-0 text-sky-400" />
                    <span>Compartilhar</span>
                  </button>

                  <div className="my-1 border-t border-zinc-800/90" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      setIsActionsMenuOpen(false);
                      onDeleteNote(note);
                    }}
                    className="w-full min-h-11 md:min-h-9 flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Excluir</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        </header>
      )}

      {/* =========================================================================
          BARRA DE CONTROLES DE LEITURA (oculto em tela cheia)
          ========================================================================= */}
      {!isFullscreen && pdfDoc && numPages > 0 && (
        <div className="relative z-30 shrink-0 w-full max-w-full px-3 sm:px-5 py-2 border-b border-zinc-800/80 bg-zinc-900/60 flex flex-col gap-2">
          {/* Linha 1: Modo de Leitura, Zoom e Rotação */}
          <div className="w-full flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              {/* Modo: Página Única vs Rolagem Contínua */}
              <div className="hidden md:block shrink-0">
                <CustomSegmentedControl<ReadingLayout>
                  value={readingLayout}
                  onChange={handleSetReadingLayout}
                  size="sm"
                  options={[
                    {
                      value: 'single',
                      label: 'Página',
                      icon: <Square className="w-3.5 h-3.5" />,
                    },
                    {
                      value: 'continuous',
                      label: 'Contínuo',
                      icon: <ScrollText className="w-3.5 h-3.5" />,
                    },
                  ]}
                />
              </div>

              {/* Toggle rápido de modo no mobile */}
              <button
                type="button"
                aria-label={
                  readingLayout === 'single'
                    ? 'Mudar para rolagem contínua'
                    : 'Mudar para página única'
                }
                onClick={() =>
                  handleSetReadingLayout(
                    readingLayout === 'single' ? 'continuous' : 'single'
                  )
                }
                className="md:hidden min-w-11 min-h-11 flex items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
              >
                {readingLayout === 'single' ? (
                  <ScrollText className="w-4 h-4" />
                ) : (
                  <Square className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Direita: Controles de Zoom (unificado preenchendo largura) + Rotação */}
            <div className="flex-1 flex items-center gap-1.5 min-w-0">
              <div className="flex-1 flex items-center gap-0.5 bg-zinc-950/80 border border-zinc-800 rounded-xl p-0.5 min-w-0">
                <button
                  type="button"
                  aria-label="Diminuir zoom"
                  disabled={effectiveScale <= ZOOM_STEPS[0]!}
                  onClick={handleZoomOut}
                  className="min-w-10 min-h-10 md:min-w-8 md:min-h-8 flex items-center justify-center rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-35 transition-colors shrink-0"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>

                <div className="flex-1 min-w-0">
                  <CustomSelect<ZoomMode>
                    size="sm"
                    variant="ghost"
                    align="center"
                    value={zoomMode}
                    displayLabel={`${effectivePercent}%`}
                    options={zoomOptions}
                    onChange={(val) => {
                      void NativeBridge.hapticLightImpact();
                      setZoomMode(val);
                    }}
                  />
                </div>

                <button
                  type="button"
                  aria-label="Aumentar zoom"
                  disabled={effectiveScale >= ZOOM_STEPS[ZOOM_STEPS.length - 1]!}
                  onClick={handleZoomIn}
                  className="min-w-10 min-h-10 md:min-w-8 md:min-h-8 flex items-center justify-center rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-35 transition-colors shrink-0"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                aria-label="Girar página 90 graus"
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  setRotation((r) => (r + 90) % 360);
                }}
                className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label="Modo tela cheia"
                onClick={enterFullscreen}
                className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Linha 2: Aba lateral (miniaturas) à esquerda + Controle de Páginas preenchendo toda a largura */}
          <div className="w-full flex items-center gap-2 pt-2 border-t border-zinc-800/60">
            <button
              type="button"
              aria-label={
                showThumbnails ? 'Ocultar miniaturas' : 'Exibir miniaturas'
              }
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                setShowThumbnails((v) => !v);
              }}
              className={`min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center gap-1.5 px-2.5 rounded-xl border text-xs font-semibold transition-colors shrink-0 ${
                showThumbnails
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border-zinc-800 hover:bg-zinc-800'
              }`}
            >
              <PanelLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Miniaturas</span>
            </button>

            <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Página anterior"
                disabled={currentPage <= 1}
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  goToPage(currentPage - 1);
                }}
                className="min-h-11 md:min-h-9 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 text-xs font-semibold disabled:opacity-40 transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span className="hidden min-[380px]:inline">Anterior</span>
              </button>

              <span className="flex-1 text-center text-xs font-semibold text-zinc-300 truncate select-none">
                Página {currentPage} de {numPages}
              </span>

              <button
                type="button"
                aria-label="Próxima página"
                disabled={currentPage >= numPages}
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  goToPage(currentPage + 1);
                }}
                className="min-h-11 md:min-h-9 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 text-xs font-semibold disabled:opacity-40 transition-colors shrink-0"
              >
                <span className="hidden min-[380px]:inline">Próxima</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CORPO PRINCIPAL: MINIATURAS + ÁREA DE LEITURA DO PDF
          ========================================================================= */}
      <div className="flex-1 min-h-0 flex relative z-10 overflow-hidden">
        {/* Painel Lateral de Miniaturas (Desktop: inline | Mobile: drawer) */}
        {showThumbnails && pdfDoc && numPages > 0 && (
          <>
            <div
              className="md:hidden fixed inset-0 z-30 bg-black/60 backdrop-blur-xs"
              onClick={() => setShowThumbnails(false)}
            />
            <aside className="fixed md:static inset-y-0 left-0 z-40 w-48 sm:w-52 shrink-0 bg-zinc-900/95 md:bg-zinc-900/60 border-r border-zinc-800 flex flex-col h-full">
              <div className="px-3 py-2.5 border-b border-zinc-800/80 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Páginas ({numPages})
                </span>
                <button
                  type="button"
                  aria-label="Fechar painel de páginas"
                  onClick={() => setShowThumbnails(false)}
                  className="md:hidden min-w-9 min-h-9 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 native-scroll-container p-3 space-y-3">
                {pageNumbers.map((pNum) => {
                  const isActive = pNum === currentPage;
                  const thumbScale = 128 / Math.max(basePageSize.width, 1);
                  return (
                    <button
                      key={pNum}
                      type="button"
                      onClick={() => {
                        void NativeBridge.hapticLightImpact();
                        goToPage(pNum);
                        if (window.innerWidth < 768) {
                          setShowThumbnails(false);
                        }
                      }}
                      className={`w-full flex flex-col items-center gap-1.5 p-2 rounded-xl border transition-all ${
                        isActive
                          ? 'bg-rose-500/15 border-rose-500/60 ring-1 ring-rose-500/40'
                          : 'bg-zinc-950/60 border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-800/50'
                      }`}
                    >
                      <PdfPageCanvas
                        pdfDoc={pdfDoc}
                        pageNumber={pNum}
                        scale={thumbScale}
                        rotation={rotation}
                        lazy={true}
                        selectable={false}
                        estimatedWidth={basePageSize.width}
                        estimatedHeight={basePageSize.height}
                        className="pointer-events-none"
                      />
                      <span
                        className={`text-xs font-semibold ${
                          isActive ? 'text-rose-300' : 'text-zinc-400'
                        }`}
                      >
                        {pNum}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>
          </>
        )}

        {/* Controles flutuantes discretos no modo Tela Cheia */}
        {isFullscreen && (
          <>
            <button
              type="button"
              aria-label="Sair da tela cheia"
              onClick={exitFullscreen}
              className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 sm:right-5 z-50 min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center gap-1.5 px-3 rounded-xl bg-zinc-900/85 hover:bg-zinc-800 text-zinc-100 border border-zinc-700/80 shadow-2xl backdrop-blur-md text-xs font-semibold transition-all active:scale-95"
            >
              <Minimize2 className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Sair da tela cheia</span>
            </button>

            {pdfDoc && numPages > 1 && (
              <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 px-2 py-1.5 rounded-2xl bg-zinc-900/85 border border-zinc-700/80 shadow-2xl backdrop-blur-md">
                <button
                  type="button"
                  aria-label="Página anterior"
                  disabled={currentPage <= 1}
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    goToPage(currentPage - 1);
                  }}
                  className="min-w-10 min-h-10 md:min-w-8 md:min-h-8 flex items-center justify-center rounded-xl text-zinc-200 hover:bg-zinc-800 disabled:opacity-35 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <span className="px-2 text-xs font-semibold text-zinc-200 whitespace-nowrap select-none">
                  {currentPage} / {numPages}
                </span>

                <button
                  type="button"
                  aria-label="Próxima página"
                  disabled={currentPage >= numPages}
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    goToPage(currentPage + 1);
                  }}
                  className="min-w-10 min-h-10 md:min-w-8 md:min-h-8 flex items-center justify-center rounded-xl text-zinc-200 hover:bg-zinc-800 disabled:opacity-35 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}

        {/* Área de Visualização das Páginas */}
        <main
          ref={viewportContainerRef}
          className={`relative flex-1 min-w-0 h-full touch-pan-x touch-pan-y bg-zinc-950/95 p-2 sm:p-5 ${
            (zoomMode === 'fit-width' || zoomMode === 'fit-page') &&
            pinchPreviewRatio === 1
              ? 'overflow-y-auto overflow-x-hidden'
              : 'overflow-auto'
          }`}
        >
          {/* Indicador ao vivo de zoom durante a pinça */}
          {Math.abs(pinchPreviewRatio - 1) > 0.005 && (
            <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-3.5 py-1.5 rounded-full bg-zinc-900/95 border border-rose-500/40 text-zinc-100 text-xs font-bold shadow-xl backdrop-blur-md">
              {effectivePercent}%
            </div>
          )}

          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-8 h-8 animate-spin text-rose-400" />
              <p className="text-sm font-medium">Carregando documento PDF...</p>
            </div>
          ) : errorMessage ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center max-w-md mx-auto px-4">
              <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-zinc-200">
                Não foi possível abrir o PDF
              </p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {errorMessage}
              </p>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="min-h-11 md:min-h-9 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Tentar novamente</span>
              </button>
            </div>
          ) : pdfDoc ? (
            readingLayout === 'single' ? (
              <div
                style={
                  pinchPreviewRatio !== 1
                    ? {
                        transform: `scale(${pinchPreviewRatio})`,
                        transformOrigin: 'top center',
                        willChange: 'transform',
                      }
                    : undefined
                }
                className="min-h-full w-fit min-w-full flex flex-col items-center justify-start gap-4 pb-8"
              >
                <PdfPageCanvas
                  pdfDoc={pdfDoc}
                  pageNumber={currentPage}
                  scale={effectiveScale}
                  rotation={rotation}
                  estimatedWidth={basePageSize.width}
                  estimatedHeight={basePageSize.height}
                />
              </div>
            ) : (
              <div
                style={
                  pinchPreviewRatio !== 1
                    ? {
                        transform: `scale(${pinchPreviewRatio})`,
                        transformOrigin: 'top center',
                        willChange: 'transform',
                      }
                    : undefined
                }
                className="w-fit min-w-full flex flex-col items-center gap-5 pb-[max(2rem,env(safe-area-inset-bottom))]"
              >
                {pageNumbers.map((pNum) => (
                  <div
                    key={pNum}
                    data-pdf-page={pNum}
                    ref={(el) => {
                      if (el) {
                        pageRefs.current.set(pNum, el);
                      } else {
                        pageRefs.current.delete(pNum);
                      }
                    }}
                    className="flex flex-col items-center gap-1.5 scroll-mt-4"
                  >
                    <PdfPageCanvas
                      pdfDoc={pdfDoc}
                      pageNumber={pNum}
                      scale={effectiveScale}
                      rotation={rotation}
                      lazy={true}
                      estimatedWidth={basePageSize.width}
                      estimatedHeight={basePageSize.height}
                    />
                    <span className="text-2xs font-medium text-zinc-500">
                      Página {pNum} de {numPages}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : null}
        </main>
      </div>
    </div>
  );
};
