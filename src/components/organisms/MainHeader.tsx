import React from 'react';
import {
  CalendarRange,
  ListFilter,
  Menu,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import { CustomSegmentedControl } from '../ui/CustomControls';
import type { UIList } from '../../types/task';
import type { UINoteFolder } from '../../types/note';
import type { AppNavigationMode } from './Sidebar';

interface MainHeaderProps {
  appMode?: AppNavigationMode;
  activeView: string;
  activeViewTitle: string;
  isShowingCalendar: boolean;
  viewLayout: 'list' | 'calendar';
  onSetViewLayout: (layout: 'list' | 'calendar') => void;
  onOpenMobileDrawer: () => void;
  completedCount: number;
  onClearCompleted: () => void;
  currentCustomProject?: UIList | null;
  onDeleteCustomProject?: () => void;
  onShareCustomProject?: () => void;
  currentFolder?: UINoteFolder | null;
  onDeleteFolder?: () => void;
  onRenameFolder?: (folder: UINoteFolder) => void;
  trashCount?: number;
  onEmptyTrash?: () => void;
}

export const MainHeader: React.FC<MainHeaderProps> = ({
  appMode = 'tasks',
  activeView,
  activeViewTitle,
  isShowingCalendar,
  viewLayout,
  onSetViewLayout,
  onOpenMobileDrawer,
  completedCount,
  onClearCompleted,
  currentCustomProject,
  onDeleteCustomProject,
  onShareCustomProject,
  currentFolder,
  onDeleteFolder,
  onRenameFolder,
  trashCount = 0,
  onEmptyTrash,
}) => {
  return (
    <header className="px-4 py-2.5 border-b border-zinc-800/80 bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {/* Botão para abrir o Menu Lateral no Mobile */}
          <button
            type="button"
            aria-label="Abrir Menu Lateral"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              onOpenMobileDrawer();
            }}
            className="md:hidden -ml-1 p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 active:scale-95 transition-all shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-zinc-100 truncate">
              {activeViewTitle}
            </h1>
            <p className="text-[11px] text-zinc-400 truncate hidden sm:block">
              {activeView === 'settings'
                ? 'Gerencie sua conta, senha e sessão sincronizada'
                : activeView === 'trash'
                ? 'Itens na lixeira serão apagados permanentemente após 30 dias'
                : activeView === 'shared'
                ? 'Convites pendentes, listas e tarefas compartilhadas com você e por você'
                : appMode === 'notes'
                ? 'Anotações, rascunhos e diretrizes operacionais organizadas por pastas'
                : currentCustomProject?.isSharedWithMe
                ? `Compartilhada por ${currentCustomProject.ownerEmail ?? 'outro usuário'} • ${
                    currentCustomProject.accessRole === 'viewer'
                      ? 'Somente leitura'
                      : 'Editor'
                  }`
                : activeView === 'projects'
                ? 'Revisão Semanal GTD • Garanta que todo projeto tenha uma ação seguinte'
                : activeView === 'completed'
                ? 'Histórico completo de tarefas concluídas • Toque no checkbox para reativar'
                : isShowingCalendar
                ? 'Grade mensal com eventos, aniversários e repetições'
                : activeView === 'next_actions'
                ? 'Ações imediatas e próximos 10 dias • Ações futuras contraídas abaixo'
                : 'Toque para abrir detalhes • Marque o checkbox para concluir'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Botão Renomear Pasta */}
          {activeView !== 'settings' && appMode === 'notes' && currentFolder && onRenameFolder && (
            <button
              type="button"
              aria-label={`Renomear pasta ${currentFolder.name}`}
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onRenameFolder(currentFolder);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 active:scale-95 transition-all"
              title={`Renomear pasta "${currentFolder.name}"`}
            >
              <Pencil className="w-3.5 h-3.5 text-violet-400" />
              <span className="hidden sm:inline">Renomear</span>
            </button>
          )}

          {/* Botão Excluir Pasta de Anotações */}
          {activeView !== 'settings' && appMode === 'notes' && currentFolder && onDeleteFolder && (
            <button
              type="button"
              aria-label={`Excluir pasta ${currentFolder.name}`}
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onDeleteFolder();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-red-400 hover:bg-red-500/10 border border-zinc-800 hover:border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Excluir Pasta</span>
            </button>
          )}

          {/* Botão Limpar Concluídas (na lista separada de Concluídas) */}
          {appMode === 'tasks' && activeView === 'completed' && completedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onClearCompleted();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar Concluídas</span>
            </button>
          )}

          {/* Botão Compartilhar Projeto (quando estiver visualizando um projeto customizado) */}
          {appMode === 'tasks' && currentCustomProject && onShareCustomProject && (
            <button
              type="button"
              aria-label={`Compartilhar projeto ${currentCustomProject.name}`}
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onShareCustomProject();
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border active:scale-95 transition-all ${
                currentCustomProject.isSharedWithMe ||
                (currentCustomProject.shareCount ?? 0) > 0
                  ? 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20'
                  : 'text-zinc-300 hover:text-cyan-300 hover:bg-cyan-500/10 border-zinc-800 hover:border-cyan-500/25'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {currentCustomProject.isSharedWithMe
                  ? 'Membros'
                  : (currentCustomProject.shareCount ?? 0) > 0
                  ? `Compartilhada (${currentCustomProject.shareCount})`
                  : 'Compartilhar'}
              </span>
            </button>
          )}

          {/* Botão Excluir Projeto (apenas para projetos próprios) */}
          {appMode === 'tasks' &&
            currentCustomProject &&
            !currentCustomProject.isSharedWithMe &&
            onDeleteCustomProject && (
            <button
              type="button"
              aria-label={`Excluir projeto ${currentCustomProject.name}`}
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onDeleteCustomProject();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-red-400 hover:bg-red-500/10 border border-zinc-800 hover:border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Excluir Projeto</span>
            </button>
          )}

          {/* Botão Esvaziar Lixeira */}
          {activeView === 'trash' && trashCount > 0 && onEmptyTrash && (
            <button
              type="button"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onEmptyTrash();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Esvaziar Lixeira</span>
            </button>
          )}

          {/* Alternador Customizado Lista vs Calendário (apenas no modo Tarefas) */}
          {appMode === 'tasks' &&
            activeView !== 'projects' &&
            activeView !== 'shared' &&
            activeView !== 'completed' &&
            activeView !== 'trash' &&
            activeView !== 'settings' && (
              <CustomSegmentedControl<'list' | 'calendar'>
              size="sm"
              value={viewLayout}
              onChange={onSetViewLayout}
              options={[
                {
                  value: 'list',
                  label: 'Lista',
                  icon: <ListFilter className="w-3 h-3" />,
                },
                {
                  value: 'calendar',
                  label: 'Calendário',
                  icon: <CalendarRange className="w-3 h-3" />,
                },
              ]}
            />
          )}
        </div>
      </div>
    </header>
  );
};
