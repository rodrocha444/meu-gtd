import React from 'react';
import { CheckSquare, FileSpreadsheet, FileText, Pin } from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import {
  htmlToPlainText,
  countChecklistInContent,
} from '../../utils/markdownConverter';
import { getSpreadsheetSummary } from '../../utils/spreadsheet';
import { formatFileSize } from '../../lib/pdfFiles';
import type { UINote } from '../../types/note';

interface NoteCardProps {
  note: UINote;
  onSelect: (note: UINote) => void;
  onTogglePin: (note: UINote) => void;
  layout?: 'grid' | 'list';
  isDragging?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: (e: React.DragEvent<HTMLDivElement>) => void;
  onTouchStart?: (e: React.TouchEvent<HTMLDivElement>) => void;
}

export const NoteCard: React.FC<NoteCardProps> = ({
  note,
  onSelect,
  onTogglePin,
  layout = 'list',
  isDragging = false,
  onDragStart,
  onDragEnd,
  onTouchStart,
}) => {
  const isSpreadsheet = note.noteType === 'spreadsheet';
  const isPdf = note.noteType === 'pdf';
  const spreadsheetSummary = isSpreadsheet
    ? getSpreadsheetSummary(note.content)
    : null;
  const pdfSizeLabel = isPdf ? formatFileSize(note.fileSize) : '';
  const plainText = isSpreadsheet || isPdf ? '' : htmlToPlainText(note.content);
  const contentSnippet = isSpreadsheet
    ? spreadsheetSummary?.label ?? 'Planilha'
    : isPdf
    ? `Documento PDF • ${pdfSizeLabel}`
    : plainText.slice(0, 160);
  const { total: totalChecklist, completed: completedChecklist } =
    isSpreadsheet || isPdf
      ? { total: 0, completed: 0 }
      : countChecklistInContent(note.content);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData('text/plain', note.id);
    e.dataTransfer.setData('application/x-note-id', note.id);
    e.dataTransfer.effectAllowed = 'move';
    void NativeBridge.hapticLightImpact();
    if (onDragStart) {
      setTimeout(() => {
        onDragStart(e);
      }, 0);
    }
  };

  if (layout === 'list') {
    return (
      <div
        draggable={true}
        onDragStart={handleDragStart}
        onDragEnd={onDragEnd}
        onTouchStart={onTouchStart}
        onClick={() => {
          if (isDragging) return;
          void NativeBridge.hapticLightImpact();
          onSelect(note);
        }}
        className={`group relative flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-grab active:cursor-grabbing select-none ${
          isDragging
            ? 'opacity-40 border-violet-500 bg-violet-500/10 shadow-2xl'
            : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-800/70 hover:border-zinc-700/80 active:bg-zinc-800'
        }`}
      >
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          {isSpreadsheet ? (
            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0 group-hover:text-emerald-300 transition-colors" />
          ) : isPdf ? (
            <FileText className="w-4 h-4 text-rose-400 shrink-0 group-hover:text-rose-300 transition-colors" />
          ) : (
            <FileText className="w-4 h-4 text-zinc-500 shrink-0 group-hover:text-violet-400 transition-colors" />
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`font-semibold text-xs sm:text-sm text-zinc-100 transition-colors break-words leading-snug ${
                  isSpreadsheet
                    ? 'group-hover:text-emerald-300'
                    : isPdf
                    ? 'group-hover:text-rose-300'
                    : 'group-hover:text-violet-300'
                }`}
              >
                {note.title ||
                  (isSpreadsheet
                    ? 'Planilha sem título'
                    : isPdf
                    ? 'Documento PDF'
                    : 'Sem título')}
              </span>
              {isSpreadsheet && (
                <span className="text-2xs font-semibold px-1.5 py-0.2 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                  Planilha
                </span>
              )}
              {isPdf && (
                <span className="text-2xs font-bold px-1.5 py-0.2 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0 uppercase">
                  PDF
                </span>
              )}
              {note.isPinned && (
                <Pin className="w-3 h-3 text-amber-400 shrink-0 fill-amber-400/20" />
              )}
            </div>
            {contentSnippet ? (
              <p className="text-xs sm:text-xs text-zinc-400 truncate">
                {contentSnippet}
              </p>
            ) : (
              <p className="text-xs text-zinc-600 italic">Vazia</p>
            )}
          </div>
        </div>

        {totalChecklist > 0 && (
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 text-2xs text-zinc-400 bg-zinc-800/80 px-1.5 py-0.5 rounded-md border border-zinc-700/50">
              <CheckSquare className="w-3 h-3 text-violet-400" />
              <span>
                {completedChecklist}/{totalChecklist}
              </span>
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      draggable={true}
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      onTouchStart={onTouchStart}
      onClick={() => {
        if (isDragging) return;
        void NativeBridge.hapticLightImpact();
        onSelect(note);
      }}
      className={`group relative flex flex-col items-center justify-between text-center p-3 sm:p-3.5 rounded-2xl border transition-all cursor-grab active:cursor-grabbing select-none h-full min-h-[135px] ${
        isDragging
          ? 'opacity-40 border-violet-500 bg-violet-500/10 shadow-2xl scale-95 ring-2 ring-violet-500/50'
          : 'bg-zinc-900/60 hover:bg-zinc-800/80 active:bg-zinc-800 border-zinc-800/80 hover:border-zinc-700/80 shadow-sm'
      }`}
    >
      {/* Botões de Ação Flutuantes (Fixar / Excluir) estilo OS */}
      <div className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 flex items-center gap-1 transition-all z-10">
        <button
          type="button"
          draggable={false}
          onMouseDown={(e) => e.stopPropagation()}
          aria-label={note.isPinned ? 'Desafixar anotação' : 'Fixar anotação'}
          onClick={(e) => {
            e.stopPropagation();
            void NativeBridge.hapticLightImpact();
            onTogglePin(note);
          }}
          className={`p-1 rounded-lg border transition-colors ${
            note.isPinned
              ? 'text-amber-400 bg-amber-400/20 border-amber-500/40'
              : 'text-zinc-400 hover:text-amber-300 bg-zinc-800/90 border-zinc-700/60'
          }`}
          title={note.isPinned ? 'Desafixar anotação' : 'Fixar anotação'}
        >
          <Pin className="w-3 h-3" />
        </button>
      </div>

      {/* Ícone de Documento / Arquivo Estilo OS */}
      <div className="relative my-auto flex items-center justify-center pt-1 pb-1">
        <div
          className={`w-12 h-14 rounded-xl bg-gradient-to-b border shadow-md flex flex-col items-center justify-center p-2 relative overflow-hidden transition-transform duration-200 group-hover:scale-105 ${
            isSpreadsheet
              ? 'from-emerald-950/90 to-zinc-900/95 border-emerald-700/60 group-hover:border-emerald-400/70'
              : isPdf
              ? 'from-rose-950/80 to-zinc-900/95 border-rose-500/40 group-hover:border-rose-400/70'
              : 'from-zinc-800/90 to-zinc-900/90 border-zinc-700/80 group-hover:border-violet-500/50'
          }`}
        >
          {/* Canto dobrado clássico de documento OS */}
          <div
            className={`absolute top-0 right-0 w-3 h-3 border-b border-l rounded-bl-sm ${
              isSpreadsheet
                ? 'bg-emerald-800/60 border-emerald-600/60'
                : isPdf
                ? 'bg-rose-500/30 border-rose-400/40'
                : 'bg-zinc-700/70 border-zinc-600/70'
            }`}
          />

          {isSpreadsheet ? (
            <>
              <FileSpreadsheet className="w-5 h-5 text-emerald-400 group-hover:text-emerald-300 transition-colors mb-1" />
              {/* Mini grade simulada de planilha */}
              <div className="grid grid-cols-3 gap-0.5 w-6">
                <div className="h-0.5 bg-emerald-400/60 rounded-full" />
                <div className="h-0.5 bg-emerald-400/40 rounded-full" />
                <div className="h-0.5 bg-emerald-400/40 rounded-full" />
                <div className="h-0.5 bg-emerald-400/40 rounded-full" />
                <div className="h-0.5 bg-emerald-400/30 rounded-full" />
                <div className="h-0.5 bg-emerald-400/30 rounded-full" />
              </div>
            </>
          ) : isPdf ? (
            <>
              <FileText className="w-5 h-5 text-rose-400 group-hover:text-rose-300 transition-colors mb-1" />
              <span className="px-1 py-0.2 rounded bg-rose-500/25 text-rose-200 text-2xs font-extrabold tracking-wider leading-none">
                PDF
              </span>
            </>
          ) : (
            <>
              <FileText className="w-5 h-5 text-zinc-400 group-hover:text-violet-400 transition-colors mb-1" />

              {/* Linhas simuladas de texto do arquivo */}
              <div className="w-6 h-0.5 bg-zinc-600/60 rounded-full mb-0.5" />
              <div className="w-4 h-0.5 bg-zinc-600/40 rounded-full" />
            </>
          )}
        </div>

        {/* Badge de fixado no canto do documento */}
        {note.isPinned && (
          <div className="absolute -top-1.5 -left-1.5 p-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 shadow-sm">
            <Pin className="w-2.5 h-2.5 fill-amber-400" />
          </div>
        )}

        {/* Badge de abas para planilha */}
        {isSpreadsheet && spreadsheetSummary && (
          <span className="absolute -bottom-1 -right-1.5 inline-flex items-center px-1.5 py-0.2 rounded-full text-2xs font-bold bg-zinc-900/95 border border-emerald-500/40 text-emerald-300 shadow">
            XLS
          </span>
        )}

        {/* Badge de tamanho para PDF */}
        {isPdf && (
          <span className="absolute -bottom-1 -right-1.5 inline-flex items-center px-1.5 py-0.2 rounded-full text-2xs font-bold bg-zinc-900/95 border border-rose-500/40 text-rose-300 shadow">
            {pdfSizeLabel}
          </span>
        )}

        {/* Badge de progresso do checklist */}
        {totalChecklist > 0 && (
          <span className="absolute -bottom-1 -right-1.5 inline-flex items-center gap-0.5 px-1 py-0.2 rounded-full text-2xs font-bold bg-zinc-900/95 border border-zinc-700/80 text-violet-300 shadow">
            <CheckSquare className="w-2.5 h-2.5 text-violet-400" />
            <span>
              {completedChecklist}/{totalChecklist}
            </span>
          </span>
        )}
      </div>

      {/* Título abaixo do ícone (como pastas/arquivos de OS) */}
      <div className="w-full flex flex-col items-center min-w-0 mt-1">
        <h4 className="font-medium text-xs sm:text-sm text-zinc-200 group-hover:text-white transition-colors w-full break-words text-center leading-tight">
          {note.title ||
            (isSpreadsheet
              ? 'Planilha sem título'
              : isPdf
              ? 'Documento PDF'
              : 'Sem título')}
        </h4>
      </div>
    </div>
  );
};
