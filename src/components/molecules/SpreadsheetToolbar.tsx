import React, { useState, useRef, useEffect } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  Bold,
  CheckSquare,
  Columns,
  Download,
  Eraser,
  FileSpreadsheet,
  FileText,
  Italic,
  LayoutTemplate,
  Loader2,
  Lock,
  PaintBucket,
  Palette,
  Redo2,
  Rows,
  Search,
  Strikethrough,
  Undo2,
  Unlock,
  Upload,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import {
  SPREADSHEET_BG_COLORS,
  SPREADSHEET_TEXT_COLORS,
} from '../../utils/spreadsheet';
import type {
  CellAlign,
  CellFormatType,
  SpreadsheetCellStyle,
  SpreadsheetTemplateId,
} from '../../types/spreadsheet';

interface SpreadsheetToolbarProps {
  activeStyle: SpreadsheetCellStyle;
  canUndo: boolean;
  canRedo: boolean;
  freezeHeaderRow: boolean;
  showSearch: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onToggleStyle: (key: 'bold' | 'italic' | 'strike') => void;
  onSetAlign: (align: CellAlign) => void;
  onSetFormat: (format: CellFormatType) => void;
  onSetTextColor: (color: string | undefined) => void;
  onSetBgColor: (color: string | undefined) => void;
  onClearFormatting: () => void;
  onInsertRow: () => void;
  onDeleteRow: () => void;
  onInsertCol: () => void;
  onDeleteCol: () => void;
  onSortColumn: (dir: 'asc' | 'desc') => void;
  onToggleFreezeHeader: () => void;
  onToggleSearch: () => void;
  onExportCsv: () => void;
  onExportPdf: () => void;
  onExportAllPdf?: () => void;
  sheetCount?: number;
  isExportingPdf?: boolean;
  onImportCsv: (file: File) => void;
  onApplyTemplate: (templateId: SpreadsheetTemplateId) => void;
}

type OpenMenu =
  | null
  | 'format'
  | 'textColor'
  | 'bgColor'
  | 'structure'
  | 'templates'
  | 'export';

const FORMAT_OPTIONS: ReadonlyArray<{
  value: CellFormatType;
  label: string;
  example: string;
}> = [
  { value: 'auto', label: 'Automático', example: '123,4' },
  { value: 'currency', label: 'Moeda (R$)', example: 'R$ 150,00' },
  { value: 'percent', label: 'Porcentagem', example: '45,0%' },
  { value: 'number', label: 'Decimal', example: '1.234,56' },
  { value: 'integer', label: 'Inteiro', example: '1.235' },
  { value: 'text', label: 'Texto puro', example: 'ABC' },
  { value: 'checkbox', label: 'Caixa de seleção', example: '☑' },
];

const TEMPLATE_OPTIONS: ReadonlyArray<{
  id: SpreadsheetTemplateId;
  label: string;
  desc: string;
}> = [
  {
    id: 'finance',
    label: 'Controle Financeiro',
    desc: 'Receitas, despesas e saldo automático',
  },
  {
    id: 'budget',
    label: 'Orçamento / Compras',
    desc: 'Qtd × Preço unitário com total geral',
  },
  {
    id: 'project_tracker',
    label: 'Rastreador de Metas',
    desc: 'Checkboxes com cálculo de progresso %',
  },
  {
    id: 'blank',
    label: 'Nova aba em branco',
    desc: 'Grade limpa 25×10',
  },
];

export const SpreadsheetToolbar: React.FC<SpreadsheetToolbarProps> = ({
  activeStyle,
  canUndo,
  canRedo,
  freezeHeaderRow,
  showSearch,
  onUndo,
  onRedo,
  onToggleStyle,
  onSetAlign,
  onSetFormat,
  onSetTextColor,
  onSetBgColor,
  onClearFormatting,
  onInsertRow,
  onDeleteRow,
  onInsertCol,
  onDeleteCol,
  onSortColumn,
  onToggleFreezeHeader,
  onToggleSearch,
  onExportCsv,
  onExportPdf,
  onExportAllPdf,
  sheetCount,
  isExportingPdf = false,
  onImportCsv,
  onApplyTemplate,
}) => {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        toolbarRef.current &&
        !toolbarRef.current.contains(e.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [openMenu]);

  const toggleMenu = (menu: OpenMenu) => {
    void NativeBridge.hapticLightImpact();
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const currentFormat = activeStyle.format ?? 'auto';
  const formatShortLabel =
    currentFormat === 'currency'
      ? 'R$'
      : currentFormat === 'percent'
      ? '%'
      : currentFormat === 'number'
      ? '0,00'
      : currentFormat === 'integer'
      ? '123'
      : currentFormat === 'checkbox'
      ? '☑'
      : currentFormat === 'text'
      ? 'Txt'
      : 'Auto';

  const btnBase =
    'min-h-11 min-w-11 md:min-h-8 md:min-w-8 px-2 rounded-lg flex items-center justify-center gap-1 text-xs font-medium transition-colors shrink-0 active:scale-95';

  return (
    <div
      ref={toolbarRef}
      className="relative border-b border-zinc-800/80 bg-zinc-950/70 shrink-0"
    >
      <div className="flex items-center gap-1 px-2.5 py-1.5 overflow-x-auto no-scrollbar">
        {/* Undo / Redo */}
        <button
          type="button"
          aria-label="Desfazer"
          disabled={!canUndo}
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onUndo();
          }}
          className={`${btnBase} ${
            canUndo
              ? 'text-zinc-300 hover:bg-zinc-800'
              : 'text-zinc-600 cursor-not-allowed'
          }`}
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Refazer"
          disabled={!canRedo}
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onRedo();
          }}
          className={`${btnBase} ${
            canRedo
              ? 'text-zinc-300 hover:bg-zinc-800'
              : 'text-zinc-600 cursor-not-allowed'
          }`}
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-0.5 shrink-0" />

        {/* Formato numérico / tipo */}
        <button
          type="button"
          aria-label="Formato da célula"
          onClick={() => toggleMenu('format')}
          className={`${btnBase} px-2.5 border ${
            openMenu === 'format'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : 'bg-zinc-900 text-zinc-200 border-zinc-800 hover:bg-zinc-800'
          }`}
        >
          <span className="font-mono">{formatShortLabel}</span>
        </button>

        {/* Checkbox rápido */}
        <button
          type="button"
          aria-label="Alternar célula como caixa de seleção"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onSetFormat(currentFormat === 'checkbox' ? 'auto' : 'checkbox');
          }}
          className={`${btnBase} ${
            currentFormat === 'checkbox'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <CheckSquare className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-0.5 shrink-0" />

        {/* Negrito, Itálico, Tachado */}
        <button
          type="button"
          aria-label="Negrito"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onToggleStyle('bold');
          }}
          className={`${btnBase} ${
            activeStyle.bold
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Itálico"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onToggleStyle('italic');
          }}
          className={`${btnBase} ${
            activeStyle.italic
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Italic className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Tachado"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onToggleStyle('strike');
          }}
          className={`${btnBase} ${
            activeStyle.strike
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Strikethrough className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-0.5 shrink-0" />

        {/* Alinhamento */}
        <button
          type="button"
          aria-label="Alinhar à esquerda"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onSetAlign('left');
          }}
          className={`${btnBase} ${
            activeStyle.align === 'left'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <AlignLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Centralizar"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onSetAlign('center');
          }}
          className={`${btnBase} ${
            activeStyle.align === 'center'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <AlignCenter className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Alinhar à direita"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onSetAlign('right');
          }}
          className={`${btnBase} ${
            activeStyle.align === 'right'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <AlignRight className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-0.5 shrink-0" />

        {/* Cor do texto e Cor de fundo */}
        <button
          type="button"
          aria-label="Cor do texto"
          onClick={() => toggleMenu('textColor')}
          className={`${btnBase} relative ${
            openMenu === 'textColor'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Palette className="w-4 h-4" />
          <span
            className="w-3 h-1 rounded-full absolute bottom-1.5"
            style={{ backgroundColor: activeStyle.textColor ?? '#e4e4e7' }}
          />
        </button>
        <button
          type="button"
          aria-label="Cor de preenchimento"
          onClick={() => toggleMenu('bgColor')}
          className={`${btnBase} relative ${
            openMenu === 'bgColor'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <PaintBucket className="w-4 h-4" />
          <span
            className="w-3 h-1 rounded-full absolute bottom-1.5 border border-zinc-700"
            style={{ backgroundColor: activeStyle.bgColor ?? 'transparent' }}
          />
        </button>
        <button
          type="button"
          aria-label="Limpar formatação"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onClearFormatting();
          }}
          className={`${btnBase} text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800`}
        >
          <Eraser className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-0.5 shrink-0" />

        {/* Linhas & Colunas */}
        <button
          type="button"
          aria-label="Inserir ou remover linhas e colunas"
          onClick={() => toggleMenu('structure')}
          className={`${btnBase} px-2.5 ${
            openMenu === 'structure'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Rows className="w-4 h-4" />
          <span className="hidden sm:inline">Linhas/Cols</span>
        </button>

        {/* Ordenação */}
        <button
          type="button"
          aria-label="Ordenar coluna A-Z"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onSortColumn('asc');
          }}
          className={`${btnBase} text-zinc-300 hover:bg-zinc-800`}
        >
          <ArrowDownAZ className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Ordenar coluna Z-A"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onSortColumn('desc');
          }}
          className={`${btnBase} text-zinc-300 hover:bg-zinc-800`}
        >
          <ArrowUpZA className="w-4 h-4" />
        </button>

        {/* Congelar 1ª linha */}
        <button
          type="button"
          aria-label={
            freezeHeaderRow
              ? 'Descongelar linha de cabeçalho'
              : 'Congelar linha de cabeçalho'
          }
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onToggleFreezeHeader();
          }}
          className={`${btnBase} px-2.5 ${
            freezeHeaderRow
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          {freezeHeaderRow ? (
            <Lock className="w-3.5 h-3.5" />
          ) : (
            <Unlock className="w-3.5 h-3.5" />
          )}
          <span className="hidden md:inline">Cabeçalho</span>
        </button>

        <div className="w-px h-5 bg-zinc-800 mx-0.5 shrink-0" />

        {/* Buscar */}
        <button
          type="button"
          aria-label="Buscar na planilha"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onToggleSearch();
          }}
          className={`${btnBase} ${
            showSearch
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Search className="w-4 h-4" />
        </button>

        {/* Modelos */}
        <button
          type="button"
          aria-label="Inserir modelo de planilha"
          onClick={() => toggleMenu('templates')}
          className={`${btnBase} px-2.5 ${
            openMenu === 'templates'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <LayoutTemplate className="w-4 h-4" />
          <span className="hidden sm:inline">Modelos</span>
        </button>

        {/* Importar / Exportar CSV */}
        <input
          ref={csvInputRef}
          type="file"
          accept=".csv,text/csv,.tsv,text/tab-separated-values"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportCsv(file);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          aria-label="Importar CSV"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            csvInputRef.current?.click();
          }}
          className={`${btnBase} px-2 text-zinc-300 hover:bg-zinc-800`}
        >
          <Upload className="w-4 h-4" />
          <span className="hidden lg:inline">CSV</span>
        </button>
        <button
          type="button"
          aria-label="Exportar planilha (PDF ou CSV)"
          disabled={isExportingPdf}
          onClick={() => toggleMenu('export')}
          className={`${btnBase} px-2 ${
            openMenu === 'export'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-zinc-300 hover:bg-zinc-800'
          } disabled:opacity-50`}
        >
          {isExportingPdf ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          <span className="hidden lg:inline">
            {isExportingPdf ? 'Gerando...' : 'Exportar'}
          </span>
        </button>
      </div>

      {/* =====================================================================
          POPOVERS CUSTOMIZADOS (Tema Dark Nativo)
          ===================================================================== */}
      {openMenu === 'format' && (
        <div className="absolute left-2.5 top-full mt-1 z-40 w-60 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-1.5 space-y-0.5">
          {FORMAT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onSetFormat(opt.value);
                setOpenMenu(null);
              }}
              className={`w-full min-h-10 px-3 py-1.5 rounded-xl flex items-center justify-between text-xs transition-colors ${
                currentFormat === opt.value
                  ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                  : 'text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <span>{opt.label}</span>
              <span className="font-mono text-zinc-400">{opt.example}</span>
            </button>
          ))}
        </div>
      )}

      {openMenu === 'textColor' && (
        <div className="absolute left-2.5 sm:left-40 top-full mt-1 z-40 w-64 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-3">
          <div className="text-xs font-semibold text-zinc-400 mb-2">
            Cor do texto
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {SPREADSHEET_TEXT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  onSetTextColor(c.value);
                  setOpenMenu(null);
                }}
                className={`min-h-10 px-2 py-1.5 rounded-xl flex items-center gap-2 text-xs border transition-colors ${
                  activeStyle.textColor === c.value
                    ? 'border-emerald-500 bg-emerald-500/15 text-white'
                    : 'border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-zinc-600"
                  style={{ backgroundColor: c.swatch }}
                />
                <span className="truncate">{c.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {openMenu === 'bgColor' && (
        <div className="absolute left-2.5 sm:left-48 top-full mt-1 z-40 w-64 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-3">
          <div className="text-xs font-semibold text-zinc-400 mb-2">
            Cor de fundo da célula
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {SPREADSHEET_BG_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  onSetBgColor(c.value);
                  setOpenMenu(null);
                }}
                className={`min-h-10 px-2 py-1.5 rounded-xl flex items-center gap-2 text-xs border transition-colors ${
                  activeStyle.bgColor === c.value
                    ? 'border-emerald-500 bg-emerald-500/15 text-white'
                    : 'border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-md shrink-0 border border-zinc-600"
                  style={{ backgroundColor: c.swatch }}
                />
                <span className="truncate">{c.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {openMenu === 'structure' && (
        <div className="absolute right-2.5 sm:left-64 top-full mt-1 z-40 w-56 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-1.5 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onInsertRow();
              setOpenMenu(null);
            }}
            className="w-full min-h-10 px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Rows className="w-3.5 h-3.5 text-emerald-400" />
            <span>Inserir linha abaixo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDeleteRow();
              setOpenMenu(null);
            }}
            className="w-full min-h-10 px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs text-red-400 hover:bg-red-500/10"
          >
            <Rows className="w-3.5 h-3.5" />
            <span>Remover linha atual</span>
          </button>
          <div className="h-px bg-zinc-800 my-1" />
          <button
            type="button"
            onClick={() => {
              onInsertCol();
              setOpenMenu(null);
            }}
            className="w-full min-h-10 px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Columns className="w-3.5 h-3.5 text-emerald-400" />
            <span>Inserir coluna à direita</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDeleteCol();
              setOpenMenu(null);
            }}
            className="w-full min-h-10 px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs text-red-400 hover:bg-red-500/10"
          >
            <Columns className="w-3.5 h-3.5" />
            <span>Remover coluna atual</span>
          </button>
        </div>
      )}

      {openMenu === 'templates' && (
        <div className="absolute right-2.5 top-full mt-1 z-40 w-72 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-2 space-y-1">
          <div className="px-2 py-1 text-xs font-semibold text-zinc-400">
            Adicionar aba a partir de modelo
          </div>
          {TEMPLATE_OPTIONS.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                onApplyTemplate(tpl.id);
                setOpenMenu(null);
              }}
              className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-800 transition-colors"
            >
              <div className="text-xs font-semibold text-zinc-100">
                {tpl.label}
              </div>
              <div className="text-2xs text-zinc-400">{tpl.desc}</div>
            </button>
          ))}
        </div>
      )}

      {openMenu === 'export' && (
        <div className="absolute right-2.5 top-full mt-1 z-40 w-64 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-1.5 space-y-1">
          <div className="px-2.5 py-1 text-xs font-semibold text-zinc-400">
            Exportar planilha
          </div>
          <button
            type="button"
            disabled={isExportingPdf}
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setOpenMenu(null);
              onExportPdf();
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl flex items-center gap-2.5 text-left hover:bg-zinc-800 transition-colors disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-rose-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">
                Exportar PDF (.pdf)
              </div>
              <div className="text-2xs text-zinc-400">
                Aba atual formatada para impressão
              </div>
            </div>
          </button>

          {(sheetCount ?? 1) > 1 && onExportAllPdf && (
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                setOpenMenu(null);
                onExportAllPdf();
              }}
              className="w-full min-h-11 px-3 py-2 rounded-xl flex items-center gap-2.5 text-left hover:bg-zinc-800 transition-colors disabled:opacity-50"
            >
              <FileText className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-100">
                  Exportar PDF (todas as abas)
                </div>
                <div className="text-2xs text-zinc-400">
                  {sheetCount} abas em um único documento
                </div>
              </div>
            </button>
          )}

          <div className="h-px bg-zinc-800 my-0.5" />

          <button
            type="button"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setOpenMenu(null);
              onExportCsv();
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl flex items-center gap-2.5 text-left hover:bg-zinc-800 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">
                Exportar CSV (.csv)
              </div>
              <div className="text-2xs text-zinc-400">
                Compatível com Excel e Google Sheets
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
};
