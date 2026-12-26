import React, { useState, useRef, useEffect } from 'react';
import { Copy, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import type { SpreadsheetSheet } from '../../types/spreadsheet';
import type { SelectionStats } from '../../utils/spreadsheet';

const ZOOM_PRESETS = [50, 75, 90, 100, 125, 150, 175, 200] as const;

interface SpreadsheetSheetTabsProps {
  sheets: SpreadsheetSheet[];
  activeSheetId: string;
  stats: SelectionStats;
  zoom: number;
  onChangeZoom: (nextZoom: number) => void;
  onSelectSheet: (sheetId: string) => void;
  onAddSheet: () => void;
  onRenameSheet: (sheetId: string, newName: string) => void;
  onDuplicateSheet: (sheetId: string) => void;
  onDeleteSheet: (sheetId: string) => void;
}

export const SpreadsheetSheetTabs: React.FC<SpreadsheetSheetTabsProps> = ({
  sheets,
  activeSheetId,
  stats,
  zoom,
  onChangeZoom,
  onSelectSheet,
  onAddSheet,
  onRenameSheet,
  onDuplicateSheet,
  onDeleteSheet,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [showZoomMenu, setShowZoomMenu] = useState(false);
  const zoomMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showZoomMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        zoomMenuRef.current &&
        !zoomMenuRef.current.contains(e.target as Node)
      ) {
        setShowZoomMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showZoomMenu]);

  const startRename = (sheet: SpreadsheetSheet) => {
    setRenamingId(sheet.id);
    setRenameValue(sheet.name);
  };

  const commitRename = () => {
    if (renamingId && renameValue.trim()) {
      onRenameSheet(renamingId, renameValue.trim());
    }
    setRenamingId(null);
  };

  const fmt = (n: number) =>
    new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(n);

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-t border-zinc-800/80 bg-zinc-950/90 shrink-0">
      {/* Abas das planilhas */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
        {sheets.map((sheet) => {
          const isActive = sheet.id === activeSheetId;
          const isRenaming = renamingId === sheet.id;

          return (
            <div
              key={sheet.id}
              className={`group flex items-center gap-1 rounded-xl border transition-colors shrink-0 ${
                isActive
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80'
              }`}
            >
              {isRenaming ? (
                <input
                  type="text"
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  className="w-28 bg-zinc-950 text-xs text-zinc-100 px-2 py-1.5 rounded-lg focus:outline-hidden"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    onSelectSheet(sheet.id);
                  }}
                  onDoubleClick={() => startRename(sheet)}
                  className="min-h-9 px-3 py-1 text-xs font-medium whitespace-nowrap"
                >
                  {sheet.name}
                </button>
              )}

              {isActive && !isRenaming && (
                <div className="flex items-center pr-1">
                  <button
                    type="button"
                    aria-label="Duplicar aba"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      onDuplicateSheet(sheet.id);
                    }}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-emerald-300 hover:bg-zinc-800/80 transition-colors"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  {sheets.length > 1 && (
                    <button
                      type="button"
                      aria-label="Remover aba"
                      onClick={() => {
                        void NativeBridge.hapticLightImpact();
                        onDeleteSheet(sheet.id);
                      }}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          aria-label="Adicionar nova aba"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onAddSheet();
          }}
          className="min-h-9 min-w-9 px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-medium text-zinc-400 hover:text-emerald-300 bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 shrink-0 active:scale-95 transition-all"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Nova aba</span>
        </button>
      </div>

      {/* Barra de estatísticas em tempo real + Controle de Zoom */}
      <div className="flex items-center gap-2 shrink-0">
        {stats.count > 0 && (
          <div className="hidden lg:flex items-center gap-3 text-xs text-zinc-400 shrink-0 pl-2 border-l border-zinc-800 font-mono">
            <span>
              Cont: <strong className="text-zinc-200">{stats.count}</strong>
            </span>
            {stats.numericCount > 0 && (
              <>
                <span>
                  Soma:{' '}
                  <strong className="text-emerald-400">{fmt(stats.sum)}</strong>
                </span>
                {stats.numericCount > 1 && (
                  <>
                    <span>
                      Média:{' '}
                      <strong className="text-zinc-200">{fmt(stats.avg)}</strong>
                    </span>
                    <span>
                      Mín:{' '}
                      <strong className="text-zinc-300">{fmt(stats.min)}</strong>
                    </span>
                    <span>
                      Máx:{' '}
                      <strong className="text-zinc-300">{fmt(stats.max)}</strong>
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* Controle de Zoom (50% – 200%) */}
        <div
          ref={zoomMenuRef}
          className="relative flex items-center gap-0.5 pl-2 border-l border-zinc-800 shrink-0"
        >
          <button
            type="button"
            aria-label="Diminuir zoom"
            disabled={zoom <= 50}
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              onChangeZoom(Math.max(50, zoom - 10));
            }}
            className="min-h-9 min-w-9 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors active:scale-95"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            aria-label="Selecionar nível de zoom"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setShowZoomMenu((prev) => !prev);
            }}
            className={`min-h-9 md:min-h-8 min-w-12 px-1.5 rounded-lg text-xs font-mono font-semibold transition-colors ${
              showZoomMenu || zoom !== 100
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            {zoom}%
          </button>

          <button
            type="button"
            aria-label="Aumentar zoom"
            disabled={zoom >= 200}
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              onChangeZoom(Math.min(200, zoom + 10));
            }}
            className="min-h-9 min-w-9 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors active:scale-95"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          {showZoomMenu && (
            <div className="absolute right-0 bottom-full mb-2 z-50 w-32 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-1.5 space-y-0.5">
              {ZOOM_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    onChangeZoom(preset);
                    setShowZoomMenu(false);
                  }}
                  className={`w-full min-h-9 px-3 py-1 rounded-xl flex items-center justify-between text-xs font-mono transition-colors ${
                    zoom === preset
                      ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                      : 'text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  <span>{preset}%</span>
                  {preset === 100 && (
                    <span className="text-2xs font-sans text-zinc-500">
                      Padrão
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
