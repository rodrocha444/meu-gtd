import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation?: number;
  lazy?: boolean;
  selectable?: boolean;
  estimatedWidth?: number;
  estimatedHeight?: number;
  className?: string;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  scale,
  rotation = 0,
  lazy = false,
  selectable = true,
  estimatedWidth = 600,
  estimatedHeight = 840,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(!lazy);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>(
    () => ({
      width: Math.max(120, Math.round(estimatedWidth * scale)),
      height: Math.max(160, Math.round(estimatedHeight * scale)),
    })
  );
  const [isRendering, setIsRendering] = useState(true);

  // Atualiza dimensões estimadas quando escala/rotação muda antes do render
  useEffect(() => {
    const isRotated = rotation % 180 !== 0;
    const baseW = isRotated ? estimatedHeight : estimatedWidth;
    const baseH = isRotated ? estimatedWidth : estimatedHeight;
    setDimensions({
      width: Math.max(80, Math.round(baseW * scale)),
      height: Math.max(100, Math.round(baseH * scale)),
    });
  }, [estimatedWidth, estimatedHeight, scale, rotation]);

  // Lazy rendering via IntersectionObserver para rolagem contínua e miniaturas
  useEffect(() => {
    if (!lazy) {
      setIsVisible(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
          }
        }
      },
      { rootMargin: '450px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [lazy]);

  useEffect(() => {
    if (!isVisible) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayerTask: TextLayer | null = null;

    const renderPage = async () => {
      setIsRendering(true);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale, rotation });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);

        const cssWidth = Math.floor(viewport.width);
        const cssHeight = Math.floor(viewport.height);

        setDimensions({ width: cssWidth, height: cssHeight });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        const transform =
          outputScale !== 1
            ? [outputScale, 0, 0, outputScale, 0, 0]
            : undefined;

        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform,
          canvas,
        });

        await renderTask.promise;
        if (cancelled) return;
        setIsRendering(false);

        // Renderiza camada transparente de texto selecionável sobre o canvas
        if (selectable && textLayerRef.current) {
          const textLayerEl = textLayerRef.current;
          textLayerEl.innerHTML = '';
          const textContent = await page.getTextContent();
          if (cancelled) return;

          textLayerTask = new TextLayer({
            textContentSource: textContent,
            container: textLayerEl,
            viewport,
          });
          await textLayerTask.render();
        }
      } catch (err: unknown) {
        const isCancelErr =
          err instanceof Error &&
          (err.name === 'RenderingCancelledException' ||
            err.name === 'AbortException' ||
            err.message.includes('Rendering cancelled'));
        if (!cancelled && !isCancelErr) {
          console.error(`Erro ao renderizar página ${pageNumber}:`, err);
          setIsRendering(false);
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      if (textLayerTask) {
        try {
          textLayerTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, rotation, isVisible, selectable]);

  return (
    <div
      ref={containerRef}
      style={{ width: dimensions.width, height: dimensions.height }}
      className={`relative bg-white shadow-2xl shadow-black/50 rounded-sm overflow-hidden shrink-0 ${className}`}
    >
      <canvas ref={canvasRef} className="block" />
      {selectable && (
        <div
          ref={textLayerRef}
          onContextMenu={(e) => e.stopPropagation()}
          style={
            {
              '--total-scale-factor': String(scale),
            } as React.CSSProperties
          }
          className="pdf-text-layer"
        />
      )}
      {isRendering && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/20 backdrop-blur-[1px]">
          <Loader2 className="w-5 h-5 animate-spin text-zinc-700" />
        </div>
      )}
    </div>
  );
};
