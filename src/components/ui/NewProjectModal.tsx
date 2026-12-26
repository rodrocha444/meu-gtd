import React, { useState, useRef, useEffect } from 'react';
import { Kanban, ListFilter, X } from 'lucide-react';
import type { ProjectViewMode } from '../../db/schema';
import type { UIList } from '../../types/task';
import { NativeBridge } from '../../lib/native';
import { SheetHandle } from '../atoms/SheetHandle';
import { IconButton } from '../atoms/IconButton';
import { Button } from '../atoms/Button';
import { CustomSegmentedControl } from './CustomControls';

const PROJECT_PRESET_COLORS = [
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#f43f5e', // Rose
  '#f59e0b', // Amber
  '#06b6d4', // Cyan
  '#8b5cf6', // Violet
  '#f97316', // Orange
  '#3b82f6', // Blue
];

interface NewProjectModalProps {
  isOpen: boolean;
  initialProject?: UIList | null;
  onClose: () => void;
  onCreate: (name: string, color: string, viewMode: ProjectViewMode) => void;
  onUpdate?: (
    projectId: string,
    updates: { name: string; color: string; viewMode: ProjectViewMode }
  ) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  initialProject,
  onClose,
  onCreate,
  onUpdate,
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState(PROJECT_PRESET_COLORS[0] ?? '#6366f1');
  const [viewMode, setViewMode] = useState<ProjectViewMode>('list');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (initialProject) {
        setName(initialProject.name);
        setColor(initialProject.color || (PROJECT_PRESET_COLORS[0] ?? '#6366f1'));
        setViewMode(initialProject.viewMode ?? 'list');
      } else {
        setName('');
        setColor(PROJECT_PRESET_COLORS[0] ?? '#6366f1');
        setViewMode('list');
      }
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        if (initialProject) {
          inputRef.current?.select();
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isOpen, initialProject]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    if (initialProject && onUpdate) {
      onUpdate(initialProject.id, { name: clean, color, viewMode });
    } else {
      onCreate(clean, color, viewMode);
    }
    setName('');
    setColor(PROJECT_PRESET_COLORS[0] ?? '#6366f1');
    setViewMode('list');
  };

  const handleInputFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    const target = e.target;
    setTimeout(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 150);
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-xs p-0 md:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          paddingBottom:
            'max(1.25rem, calc(var(--safe-bottom, 0px) - var(--keyboard-height, 0px)))',
        }}
        className="w-full max-w-md max-h-full overflow-y-auto native-scroll-container bg-zinc-900 border-t md:border border-zinc-800 rounded-t-3xl md:rounded-2xl p-5 md:pb-5 space-y-4 shadow-2xl"
      >
        <SheetHandle />

        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
              {initialProject
                ? initialProject.isSharedWithMe
                  ? 'Projeto Compartilhado'
                  : 'Configurações do Projeto'
                : 'Estrutura GTD (Horizonte 1)'}
            </span>
            <h3 className="text-base font-bold text-zinc-100 mt-0.5">
              {initialProject ? 'Renomear Projeto' : 'Novo Projeto GTD'}
            </h3>
          </div>
          <IconButton aria-label="Fechar modal" onClick={onClose}>
            <X className="w-5 h-5" />
          </IconButton>
        </div>

        {!initialProject && (
          <p className="text-xs text-zinc-400">
            No método GTD, um <strong>Projeto</strong> é qualquer compromisso que requer mais de uma ação física para ser concluído.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Nome do Projeto / Resultado Desejado
            </label>
            <input
              ref={inputRef}
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={handleInputFocus}
              placeholder="ex: Reforma do Escritório, Lançamento v2..."
              className="w-full min-h-11 bg-zinc-950/70 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
              Cor de Identificação
            </label>
            <div className="flex items-center gap-2.5 flex-wrap">
              {PROJECT_PRESET_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  aria-label={`Selecionar cor ${col}`}
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    setColor(col);
                  }}
                  className={`w-9 h-9 md:w-8 md:h-8 rounded-full transition-transform touch-hit-expand ${
                    color === col
                      ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-zinc-900'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
              Estilo de Visualização
            </label>
            <CustomSegmentedControl<ProjectViewMode>
              value={viewMode}
              onChange={setViewMode}
              options={[
                {
                  value: 'list',
                  label: 'Lista',
                  icon: <ListFilter className="w-3.5 h-3.5" />,
                },
                {
                  value: 'kanban',
                  label: 'Kanban',
                  icon: <Kanban className="w-3.5 h-3.5" />,
                },
              ]}
            />
          </div>

          <div className="flex gap-2.5 pt-2">
            <Button variant="secondary" onClick={onClose} className="flex-1">
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!name.trim()}
              className="flex-1"
            >
              {initialProject ? 'Salvar Alterações' : 'Criar Projeto'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
