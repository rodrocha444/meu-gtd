import React, { useState, useRef, useEffect } from 'react';
import { FunctionSquare } from 'lucide-react';
import { NativeBridge } from '../../lib/native';

interface SpreadsheetFormulaBarProps {
  activeRef: string;
  value: string;
  onChange: (nextVal: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  onInsertFormulaSnippet: (snippet: string) => void;
}

const FORMULA_SNIPPETS: ReadonlyArray<{
  name: string;
  snippet: string;
  desc: string;
}> = [
  { name: 'SOMA', snippet: '=SOMA(A1:A10)', desc: 'Soma valores de um intervalo' },
  { name: 'MÉDIA', snippet: '=MEDIA(A1:A10)', desc: 'Calcula a média aritmética' },
  { name: 'MÍNIMO', snippet: '=MIN(A1:A10)', desc: 'Menor valor do intervalo' },
  { name: 'MÁXIMO', snippet: '=MAX(A1:A10)', desc: 'Maior valor do intervalo' },
  { name: 'CONT.VALORES', snippet: '=CONT.VALORES(A1:A10)', desc: 'Conta células preenchidas' },
  { name: 'SE', snippet: '=SE(A1>0; "Sim"; "Não")', desc: 'Condição lógica SE/ENTÃO/SENÃO' },
  { name: 'SOMASE', snippet: '=SOMASE(A1:A10; "Categoria"; B1:B10)', desc: 'Soma com critério' },
  { name: 'CONT.SE', snippet: '=CONT.SE(A1:A10; TRUE)', desc: 'Conta células que atendem critério' },
  { name: 'ARRED', snippet: '=ARRED(A1; 2)', desc: 'Arredonda para N casas decimais' },
  { name: 'HOJE', snippet: '=HOJE()', desc: 'Data atual formatada' },
];

export const SpreadsheetFormulaBar: React.FC<SpreadsheetFormulaBarProps> = ({
  activeRef,
  value,
  onChange,
  onCommit,
  onCancel,
  onInsertFormulaSnippet,
}) => {
  const [showFxMenu, setShowFxMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showFxMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowFxMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showFxMenu]);

  return (
    <div
      ref={menuRef}
      className="relative flex items-center gap-1.5 px-2.5 py-1.5 border-b border-zinc-800/80 bg-zinc-900/80 shrink-0"
    >
      {/* Badge de referência da célula ativa */}
      <div className="min-w-12 px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-center font-mono text-xs font-semibold text-emerald-400 shrink-0">
        {activeRef}
      </div>

      {/* Botão fx para inserir fórmulas prontas */}
      <button
        type="button"
        aria-label="Inserir fórmula"
        onClick={() => {
          void NativeBridge.hapticLightImpact();
          setShowFxMenu((prev) => !prev);
        }}
        className={`min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
          showFxMenu
            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
            : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800'
        }`}
      >
        <FunctionSquare className="w-4 h-4" />
      </button>

      {/* Input da barra de fórmulas */}
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={onCommit}
        placeholder="Digite um valor ou fórmula (ex: =SOMA(A1:A5))..."
        className="flex-1 min-w-0 bg-zinc-950/80 border border-zinc-800 focus:border-emerald-500/60 rounded-lg px-3 py-1.5 text-sm font-mono text-zinc-100 placeholder-zinc-600 focus:outline-hidden"
      />

      {/* Popover de Fórmulas Rápidas */}
      {showFxMenu && (
        <div className="absolute left-2.5 top-full mt-1 z-40 w-80 max-w-[calc(100vw-1.5rem)] max-h-72 overflow-y-auto native-scroll-container rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl p-1.5 space-y-0.5">
          <div className="px-2.5 py-1 text-2xs font-semibold uppercase tracking-wider text-zinc-400">
            Fórmulas disponíveis (PT-BR / EN)
          </div>
          {FORMULA_SNIPPETS.map((item) => (
            <button
              key={item.name}
              type="button"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onInsertFormulaSnippet(item.snippet);
                setShowFxMenu(false);
              }}
              className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-zinc-800 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-400 font-mono">
                  {item.name}
                </span>
                <span className="text-2xs font-mono text-zinc-400 truncate">
                  {item.snippet}
                </span>
              </div>
              <div className="text-2xs text-zinc-500 mt-0.5">{item.desc}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
