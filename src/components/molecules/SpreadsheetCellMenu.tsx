import React, { useEffect, useRef } from 'react';
import {
  ArrowDownToLine,
  Clipboard,
  Columns,
  Copy,
  Edit3,
  Eraser,
  Paintbrush,
  Rows,
  Scissors,
  Trash2,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';

export interface CellMenuPosition {
  x: number;
  y: number;
}

interface SpreadsheetCellMenuProps {
  position: CellMenuPosition | null;
  selectionLabel: string; // ex: "B4" ou "A1:C5"
  isMultiCell: boolean;
  onClose: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onFillSelection: () => void;
  onClearContent: () => void;
  onClearFormatting: () => void;
  onClearAll: () => void;
  onInsertRow: () => void;
  onDeleteRow: () => void;
  onInsertCol: () => void;
  onDeleteCol: () => void;
}

export const SpreadsheetCellMenu: React.FC<SpreadsheetCellMenuProps> = ({
  position,
  selectionLabel,
  isMultiCell,
  onClose,
  onEdit,
  onCopy,
  onCut,
  onPaste,
  onFillSelection,
  onClearContent,
  onClearFormatting,
  onClearAll,
  onInsertRow,
  onDeleteRow,
  onInsertCol,
  onDeleteCol,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!position) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [position, onClose]);

  if (!position) return null;

  // Calcula posição segura no desktop para não estourar bordas da viewport
  const menuWidth = 244;
  const menuApproxHeight = 420;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const isMobile = vw < 640;

  const clampedLeft = Math.max(12, Math.min(position.x, vw - menuWidth - 12));
  const clampedTop = Math.max(12, Math.min(position.y, vh - menuApproxHeight - 12));

  const run = (fn: () => void) => {
    void NativeBridge.hapticLightImpact();
    onClose();
    fn();
  };

  const itemClass =
    'w-full min-h-11 md:min-h-9 px-3 py-1.5 rounded-xl flex items-center justify-between gap-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 active:bg-zinc-800 transition-colors text-left';

  const dangerItemClass =
    'w-full min-h-11 md:min-h-9 px-3 py-1.5 rounded-xl flex items-center justify-between gap-2.5 text-xs font-medium text-red-400 hover:bg-red-500/10 active:bg-red-500/15 transition-colors text-left';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 sm:bg-transparent"
      onMouseDown={onClose}
      onTouchStart={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={menuRef}
        role="menu"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        style={
          isMobile
            ? { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }
            : { left: `${clampedLeft}px`, top: `${clampedTop}px`, width: `${menuWidth}px` }
        }
        className={
          isMobile
            ? 'fixed inset-x-0 bottom-0 rounded-t-3xl bg-zinc-900 border-t border-zinc-700/80 shadow-2xl p-3 max-h-[80vh] overflow-y-auto native-scroll-container'
            : 'fixed rounded-2xl bg-zinc-900/98 backdrop-blur-md border border-zinc-700/80 shadow-2xl shadow-black/60 p-1.5 max-h-[82vh] overflow-y-auto native-scroll-container'
        }
      >
        {/* Cabeçalho do menu com referência selecionada */}
        <div className="flex items-center justify-between px-3 py-1.5 mb-1 border-b border-zinc-800">
          <span className="text-2xs font-semibold uppercase tracking-wider text-zinc-400">
            Opções da seleção
          </span>
          <span className="font-mono text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/25">
            {selectionLabel}
          </span>
        </div>

        <div className="space-y-0.5">
          {/* Editar */}
          <button type="button" role="menuitem" onClick={() => run(onEdit)} className={itemClass}>
            <span className="flex items-center gap-2.5">
              <Edit3 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Editar célula</span>
            </span>
            <span className="text-2xs font-mono text-zinc-500 hidden sm:inline">Enter</span>
          </button>

          <div className="h-px bg-zinc-800/90 my-1" />

          {/* Área de transferência */}
          <button type="button" role="menuitem" onClick={() => run(onCopy)} className={itemClass}>
            <span className="flex items-center gap-2.5">
              <Copy className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>Copiar</span>
            </span>
            <span className="text-2xs font-mono text-zinc-500 hidden sm:inline">⌘C</span>
          </button>

          <button type="button" role="menuitem" onClick={() => run(onCut)} className={itemClass}>
            <span className="flex items-center gap-2.5">
              <Scissors className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>Recortar</span>
            </span>
            <span className="text-2xs font-mono text-zinc-500 hidden sm:inline">⌘X</span>
          </button>

          <button type="button" role="menuitem" onClick={() => run(onPaste)} className={itemClass}>
            <span className="flex items-center gap-2.5">
              <Clipboard className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>Colar</span>
            </span>
            <span className="text-2xs font-mono text-zinc-500 hidden sm:inline">⌘V</span>
          </button>

          {isMultiCell && (
            <button
              type="button"
              role="menuitem"
              onClick={() => run(onFillSelection)}
              className={itemClass}
            >
              <span className="flex items-center gap-2.5">
                <ArrowDownToLine className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Preencher intervalo</span>
              </span>
            </button>
          )}

          <div className="h-px bg-zinc-800/90 my-1" />

          {/* Limpar / Apagar */}
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onClearContent)}
            className={itemClass}
          >
            <span className="flex items-center gap-2.5">
              <Eraser className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Limpar conteúdo</span>
            </span>
            <span className="text-2xs font-mono text-zinc-500 hidden sm:inline">Del</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onClearFormatting)}
            className={itemClass}
          >
            <span className="flex items-center gap-2.5">
              <Paintbrush className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>Limpar formatação</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onClearAll)}
            className={dangerItemClass}
          >
            <span className="flex items-center gap-2.5">
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Apagar tudo</span>
            </span>
          </button>

          <div className="h-px bg-zinc-800/90 my-1" />

          {/* Estrutura: Linhas e Colunas */}
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onInsertRow)}
            className={itemClass}
          >
            <span className="flex items-center gap-2.5">
              <Rows className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Inserir linha abaixo</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onInsertCol)}
            className={itemClass}
          >
            <span className="flex items-center gap-2.5">
              <Columns className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Inserir coluna à direita</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onDeleteRow)}
            className={dangerItemClass}
          >
            <span className="flex items-center gap-2.5">
              <Rows className="w-4 h-4 shrink-0" />
              <span>Remover linha</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onDeleteCol)}
            className={dangerItemClass}
          >
            <span className="flex items-center gap-2.5">
              <Columns className="w-4 h-4 shrink-0" />
              <span>Remover coluna</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
