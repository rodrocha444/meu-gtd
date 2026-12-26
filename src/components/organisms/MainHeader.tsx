import React from 'react';
import {
  CalendarRange,
  Kanban,
  ListFilter,
  Menu,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import { IconButton } from '../atoms/IconButton';
import { DropdownMenu, type DropdownMenuItem } from '../ui/DropdownMenu';
import type { UIList } from '../../types/task';
import type { UINoteFolder } from '../../types/note';
import type { AppNavigationMode } from './Sidebar';

interface MainHeaderProps {
  appMode?: AppNavigationMode;
  activeView: string;
  activeViewTitle: string;
  isShowingCalendar: boolean;
  viewLayout: 'list' | 'kanban' | 'calendar';
  onSetViewLayout: (layout: 'list' | 'kanban' | 'calendar') => void;
  onOpenMobileDrawer: () => void;
  completedCount: number;
  onClearCompleted: () => void;
  currentCustomProject?: UIList | null;
  onRenameCustomProject?: (project: UIList) => void;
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
  onRenameCustomProject,
  onDeleteCustomProject,
  onShareCustomProject,
  currentFolder,
  onDeleteFolder,
  onRenameFolder,
  trashCount = 0,
  onEmptyTrash,
}) => {
  const canSwitchViewLayout =
    appMode === 'tasks' &&
    activeView !== 'projects' &&
    activeView !== 'shared' &&
    activeView !== 'completed' &&
    activeView !== 'trash' &&
    activeView !== 'settings';

  const effectiveViewLayout =
    !currentCustomProject && viewLayout === 'kanban' ? 'list' : viewLayout;

  const headerMenuItems = React.useMemo<DropdownMenuItem[]>(() => {
    if (appMode !== 'tasks') return [];
    const items: DropdownMenuItem[] = [];

    if (canSwitchViewLayout) {
      items.push({
        id: 'view-list',
        sectionLabel: 'Visualização',
        label: 'Lista',
        icon: <ListFilter className="w-4 h-4" />,
        active: effectiveViewLayout === 'list',
        onSelect: () => onSetViewLayout('list'),
      });

      if (currentCustomProject) {
        items.push({
          id: 'view-kanban',
          label: 'Kanban',
          icon: <Kanban className="w-4 h-4" />,
          active: effectiveViewLayout === 'kanban',
          onSelect: () => onSetViewLayout('kanban'),
        });
      }

      items.push({
        id: 'view-calendar',
        label: 'Calendário',
        icon: <CalendarRange className="w-4 h-4" />,
        active: effectiveViewLayout === 'calendar',
        onSelect: () => onSetViewLayout('calendar'),
      });
    }

    if (currentCustomProject) {
      const isShared = Boolean(
        currentCustomProject.isSharedWithMe ||
          (currentCustomProject.shareCount ?? 0) > 0
      );
      const canEditProject = currentCustomProject.accessRole !== 'viewer';
      const hasViewItems = items.length > 0;
      let addedProjectAction = false;

      if (canEditProject && onRenameCustomProject) {
        items.push({
          id: 'rename',
          dividerBefore: hasViewItems,
          sectionLabel: hasViewItems ? 'Projeto' : undefined,
          label: 'Renomear projeto',
          icon: <Pencil className="w-4 h-4" />,
          onSelect: () => onRenameCustomProject(currentCustomProject),
        });
        addedProjectAction = true;
      }

      if (onShareCustomProject) {
        items.push({
          id: 'share',
          dividerBefore: !addedProjectAction && hasViewItems,
          sectionLabel: !addedProjectAction && hasViewItems ? 'Projeto' : undefined,
          label: currentCustomProject.isSharedWithMe
            ? 'Membros'
            : (currentCustomProject.shareCount ?? 0) > 0
            ? `Compartilhada (${currentCustomProject.shareCount})`
            : 'Compartilhar',
          icon: <Users className="w-4 h-4" />,
          variant: isShared ? 'accent' : 'default',
          onSelect: onShareCustomProject,
        });
        addedProjectAction = true;
      }

      if (!currentCustomProject.isSharedWithMe && onDeleteCustomProject) {
        items.push({
          id: 'delete',
          dividerBefore: !addedProjectAction && hasViewItems,
          sectionLabel:
            !addedProjectAction && hasViewItems ? 'Projeto' : undefined,
          label: 'Excluir projeto',
          icon: <Trash2 className="w-4 h-4" />,
          variant: 'danger',
          onSelect: onDeleteCustomProject,
        });
      }
    }

    return items;
  }, [
    appMode,
    canSwitchViewLayout,
    currentCustomProject,
    effectiveViewLayout,
    onDeleteCustomProject,
    onRenameCustomProject,
    onSetViewLayout,
    onShareCustomProject,
  ]);

  return (
    <header className="px-4 py-2.5 border-b border-zinc-800/80 bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {/* Botão para abrir o Menu Lateral no Mobile */}
          <IconButton
            aria-label="Abrir Menu Lateral"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              onOpenMobileDrawer();
            }}
            className="md:hidden -ml-2"
          >
            <Menu className="w-5 h-5" />
          </IconButton>

          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-zinc-100 truncate">
              {activeViewTitle}
            </h1>
            <p className="text-xs text-zinc-400 truncate hidden sm:block">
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
                : currentCustomProject && viewLayout === 'kanban'
                ? 'Quadro Kanban • Arraste tarefas entre colunas ou clique para editar'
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
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 active:scale-95 transition-all"
            >
              <Pencil className="w-4 h-4 md:w-3.5 md:h-3.5 text-violet-400" />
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
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-red-400 hover:bg-red-500/10 border border-zinc-800 hover:border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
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
              className="min-h-11 md:min-h-9 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span>Limpar Concluídas</span>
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
              className="min-h-11 md:min-h-9 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/25 active:scale-95 transition-all"
            >
              <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span>Esvaziar Lixeira</span>
            </button>
          )}

          {/* Menu Unificado (Visualização + Ações do Projeto) */}
          {appMode === 'tasks' && headerMenuItems.length > 0 && (
            <DropdownMenu
              items={headerMenuItems}
              ariaLabel={
                currentCustomProject
                  ? `Opções do projeto ${currentCustomProject.name}`
                  : `Opções de ${activeViewTitle}`
              }
              triggerVariant="surface"
              showIndicator={Boolean(
                currentCustomProject &&
                  (currentCustomProject.isSharedWithMe ||
                    (currentCustomProject.shareCount ?? 0) > 0)
              )}
            />
          )}
        </div>
      </div>
    </header>
  );
};
