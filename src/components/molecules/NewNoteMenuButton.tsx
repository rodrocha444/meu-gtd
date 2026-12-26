import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  Loader2,
  Plus,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';

interface NewNoteMenuButtonProps {
  onCreateNote: () => void;
  onCreateSpreadsheet: () => void;
  onUploadPdf: () => void;
  isUploadingPdf?: boolean;
  align?: 'right' | 'center';
  label?: string;
}

export const NewNoteMenuButton: React.FC<NewNoteMenuButtonProps> = ({
  onCreateNote,
  onCreateSpreadsheet,
  onUploadPdf,
  isUploadingPdf = false,
  align = 'right',
  label = 'Novo',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Criar novo arquivo (Nota, Planilha ou PDF)"
        onClick={() => {
          void NativeBridge.hapticLightImpact();
          setIsOpen((prev) => !prev);
        }}
        className="min-h-11 md:min-h-9 flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold shadow-lg shadow-violet-900/20 transition-all active:scale-95"
      >
        {isUploadingPdf ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          <Plus className="w-4 h-4 shrink-0" />
        )}
        <span>{isUploadingPdf ? 'Enviando...' : label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-80 transition-transform duration-150 shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="menu"
          className={`absolute top-full mt-2 z-50 w-60 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl shadow-black/50 p-1.5 space-y-1 ${
            align === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-0'
          }`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void NativeBridge.hapticMediumImpact();
              setIsOpen(false);
              onCreateNote();
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-zinc-800/90 active:bg-zinc-800 transition-colors"
          >
            <div className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">
                Nova Nota
              </div>
              <div className="text-2xs text-zinc-400 truncate">
                Texto, imagens e checklist
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void NativeBridge.hapticMediumImpact();
              setIsOpen(false);
              onCreateSpreadsheet();
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-zinc-800/90 active:bg-zinc-800 transition-colors"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">
                Nova Planilha
              </div>
              <div className="text-2xs text-zinc-400 truncate">
                Fórmulas, abas e CSV
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={isUploadingPdf}
            onClick={() => {
              setIsOpen(false);
              onUploadPdf();
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-zinc-800/90 active:bg-zinc-800 transition-colors disabled:opacity-50"
          >
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
              {isUploadingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileUp className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">
                {isUploadingPdf ? 'Enviando PDF...' : 'Enviar PDF'}
              </div>
              <div className="text-2xs text-zinc-400 truncate">
                Arquivo PDF até 10 MB
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
};
