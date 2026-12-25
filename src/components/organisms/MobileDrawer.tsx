import React, { useMemo } from 'react';
import {
  CheckSquare,
  ChevronRight,
  FileText,
  FolderKanban,
  Plus,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import { SMART_VIEW_ITEMS } from '../../constants/priority';
import { SyncStatusButton } from '../molecules/SyncStatusButton';
import { FolderListItem } from '../molecules/FolderListItem';
import type { UIList } from '../../types/task';
import type { UINoteFolder } from '../../types/note';
import type { AppNavigationMode } from './Sidebar';

interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  appMode: AppNavigationMode;
  onToggleMode: (mode: AppNavigationMode) => void;
  activeView: string;
  onSelectView: (viewId: string) => void;
  lists: UIList[];
  noteFolders: UINoteFolder[];
  activeFolderId: string;
  onSelectFolder: (folderId: string) => void;
  onCreateFolder: () => void;
  onDeleteFolder?: (folder: UINoteFolder) => void;
  getNoteCountForFolder: (folderId: string) => number;
  totalNotesCount: number;
  trashNotesCount?: number;
  syncState: 'synced' | 'syncing' | 'offline';
  pendingCount?: number;
  onSync: () => void;
  onCreateProject: () => void;
  isProjectsCollapsed?: boolean;
  onToggleProjectsCollapsed?: () => void;
  getTaskCountForView: (viewId: string) => number;
  pendingInvitationsCount?: number;
  onMoveNoteToFolder?: (noteId: string, folderId: string | null) => void;
  onMoveFolderToFolder?: (folderId: string, targetParentId: string | null) => void;
  userEmail?: string;
  mustChangePassword?: boolean;
  onOpenSettings: () => void;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({
  isOpen,
  onClose,
  appMode,
  onToggleMode,
  activeView,
  onSelectView,
  lists,
  noteFolders,
  activeFolderId,
  onSelectFolder,
  onCreateFolder,
  onDeleteFolder,
  getNoteCountForFolder,
  totalNotesCount,
  trashNotesCount,
  syncState,
  pendingCount,
  onSync,
  onCreateProject,
  isProjectsCollapsed = false,
  onToggleProjectsCollapsed,
  getTaskCountForView,
  pendingInvitationsCount = 0,
  onMoveNoteToFolder,
  onMoveFolderToFolder,
  userEmail,
  mustChangePassword = false,
  onOpenSettings,
}) => {
  const ownProjects = lists.filter((l) => !l.isGtdSystem && !l.isSharedWithMe);
  const sharedProjects = lists.filter((l) => !l.isGtdSystem && Boolean(l.isSharedWithMe));
  const customProjects = [...ownProjects, ...sharedProjects];

  // Organiza pastas em árvore hierárquica (pastas seguidas de suas subpastas)
  const hierarchicalFolders = useMemo(() => {
    const result: { folder: UINoteFolder; level: number }[] = [];
    const childrenMap = new Map<string | null, UINoteFolder[]>();

    for (const f of noteFolders) {
      const parentKey = f.parentId ?? null;
      if (!childrenMap.has(parentKey)) {
        childrenMap.set(parentKey, []);
      }
      childrenMap.get(parentKey)!.push(f);
    }

    const traverse = (parentId: string | null, level: number) => {
      const list = childrenMap.get(parentId) || [];
      for (const item of list) {
        result.push({ folder: item, level });
        traverse(item.id, level + 1);
      }
    };

    traverse(null, 0);
    return result;
  }, [noteFolders]);

  return (
    <>
      {/* Backdrop com fade */}
      <div
        role="presentation"
        onClick={() => {
          void NativeBridge.hapticLightImpact();
          onClose();
        }}
        className={`absolute inset-0 z-50 bg-black/60 backdrop-blur-xs transition-opacity duration-300 md:hidden ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Drawer Panel Deslizante */}
      <aside
        aria-label="Menu Lateral de Navegação"
        className={`absolute inset-y-0 left-0 h-full z-50 w-72 max-w-[85vw] bg-zinc-950 border-r border-zinc-800/80 flex flex-col shadow-2xl transition-transform duration-300 ease-out md:hidden pt-safe ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 h-14 border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <img
              src={`${import.meta.env.BASE_URL}icon.svg`}
              alt="Meu GTD"
              className="w-5 h-5 rounded-md shrink-0"
            />
            <span className="font-bold tracking-tight text-sm text-zinc-100">
              Meu GTD
            </span>
          </div>
          <button
            type="button"
            aria-label="Fechar Menu"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              onClose();
            }}
            className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all -mr-1.5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Switcher Superior de Modo: Tarefas vs Anotações */}
        <div className="p-3 border-b border-zinc-800/60">
          <div className="grid grid-cols-2 p-1 bg-zinc-900 rounded-xl border border-zinc-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onToggleMode('tasks');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all ${
                appMode === 'tasks'
                  ? 'bg-zinc-800 text-emerald-400 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Tarefas</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onToggleMode('notes');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all ${
                appMode === 'notes'
                  ? 'bg-zinc-800 text-violet-400 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Anotações</span>
            </button>
          </div>
        </div>

        <nav className="flex-1 native-scroll-container p-2.5 space-y-1">
          {appMode === 'tasks' ? (
            /* MODO TAREFAS */
            <>
              {SMART_VIEW_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                const count = getTaskCountForView(item.id);
                const hasInvites = item.id === 'shared' && pendingInvitationsCount > 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      onSelectView(item.id);
                      onClose();
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${item.color}`} />
                    <span className="truncate flex-1 text-left">{item.label}</span>
                    {count > 0 && (
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          hasInvites
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35'
                            : 'text-zinc-400 bg-zinc-800/80'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="my-2 border-t border-zinc-800/60" />

              {/* Seção de Projetos GTD */}
              <div className="pt-2 pb-1 px-3 flex items-center justify-between">
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      onToggleProjectsCollapsed?.();
                    }}
                    className="min-w-9 min-h-9 -ml-2 flex items-center justify-center text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded-lg active:scale-95 transition-all touch-hit-expand"
                    aria-label={isProjectsCollapsed ? 'Expandir Projetos' : 'Recolher Projetos'}
                  >
                    <ChevronRight
                      className={`w-4 h-4 transition-transform duration-200 ${
                        !isProjectsCollapsed ? 'rotate-90 text-zinc-300' : 'text-zinc-500'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      onSelectView('projects');
                      onClose();
                    }}
                    className={`flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider transition-colors truncate ${
                      activeView === 'projects'
                        ? 'text-pink-400 font-bold'
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    <span>Projetos GTD</span>
                    {customProjects.length > 0 && (
                      <span className="text-2xs font-normal text-zinc-600">
                        ({customProjects.length})
                      </span>
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  aria-label="Criar Novo Projeto GTD"
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    onClose();
                    onCreateProject();
                  }}
                  className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 active:scale-95 transition-all touch-hit-expand"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {!isProjectsCollapsed && (
                <>
                  {ownProjects.map((project) => {
                    const count = getTaskCountForView(project.id);
                    const isShared = (project.shareCount ?? 0) > 0;
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => {
                          void NativeBridge.hapticLightImpact();
                          onSelectView(project.id);
                          onClose();
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                          activeView === project.id
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                        }`}
                      >
                        <FolderKanban
                          className="w-4 h-4 shrink-0"
                          style={{ color: project.color }}
                        />
                        <span className="truncate flex-1 text-left">{project.name}</span>
                        {isShared && (
                          <Users className="w-3 h-3 text-cyan-400 shrink-0" />
                        )}
                        {count > 0 && (
                          <span className="text-xs text-zinc-400 font-semibold px-2 py-0.5 rounded-full bg-zinc-800/80">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {sharedProjects.length > 0 && (
                    <div className="pt-2 pb-1 px-3">
                      <span className="text-2xs font-semibold uppercase tracking-wider text-cyan-400/80">
                        Compartilhadas comigo ({sharedProjects.length})
                      </span>
                    </div>
                  )}

                  {sharedProjects.map((project) => {
                    const count = getTaskCountForView(project.id);
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => {
                          void NativeBridge.hapticLightImpact();
                          onSelectView(project.id);
                          onClose();
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                          activeView === project.id
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                        }`}
                      >
                        <FolderKanban
                          className="w-4 h-4 shrink-0"
                          style={{ color: project.color }}
                        />
                        <span className="truncate flex-1 text-left">{project.name}</span>
                        <Users className="w-3 h-3 text-cyan-400 shrink-0" />
                        {count > 0 && (
                          <span className="text-xs text-zinc-400 font-semibold px-2 py-0.5 rounded-full bg-zinc-800/80">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {customProjects.length === 0 && (
                    <p className="px-3 py-2 text-xs text-zinc-500 italic">
                      Nenhum projeto criado
                    </p>
                  )}
                </>
              )}
            </>
          ) : (
            /* MODO ANOTAÇÕES */
            <>
              <button
                type="button"
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  onSelectFolder('all');
                  onClose();
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
                  activeFolderId === 'all' && activeView !== 'trash'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0 text-violet-400" />
                <span className="truncate flex-1 text-left">Todas as Anotações</span>
                {totalNotesCount > 0 && (
                  <span className="text-xs text-zinc-400 font-semibold px-2 py-0.5 rounded-full bg-zinc-800/80">
                    {totalNotesCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  onSelectView('trash');
                  onClose();
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
                  activeView === 'trash'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <Trash2 className="w-4 h-4 shrink-0 text-zinc-400" />
                <span className="truncate flex-1 text-left">Lixeira</span>
                {trashNotesCount !== undefined && trashNotesCount > 0 && (
                  <span className="text-xs text-zinc-400 font-semibold px-2 py-0.5 rounded-full bg-zinc-800/80">
                    {trashNotesCount}
                  </span>
                )}
              </button>

              <div className="my-2 border-t border-zinc-800/60" />

              <div className="pt-2 pb-1 px-3 flex items-center justify-between">
                <span className="text-2xs font-semibold uppercase tracking-wider text-zinc-500">
                  Pastas ({noteFolders.length})
                </span>
                <button
                  type="button"
                  aria-label="Criar Nova Pasta"
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    onClose();
                    onCreateFolder();
                  }}
                  className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 active:scale-95 transition-all touch-hit-expand"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {hierarchicalFolders.map(({ folder, level }) => {
                const count = getNoteCountForFolder(folder.id);
                return (
                  <FolderListItem
                    key={folder.id}
                    folder={folder}
                    level={level}
                    isActive={activeFolderId === folder.id}
                    count={count}
                    onSelect={(fId) => {
                      onSelectFolder(fId);
                      onClose();
                    }}
                    onDelete={onDeleteFolder}
                    onDropNote={
                      onMoveNoteToFolder
                        ? (noteId) => {
                            onMoveNoteToFolder(noteId, folder.id);
                            onClose();
                          }
                        : undefined
                    }
                    onDropFolder={
                      onMoveFolderToFolder
                        ? (folderId) => {
                            onMoveFolderToFolder(folderId, folder.id);
                            onClose();
                          }
                        : undefined
                    }
                  />
                );
              })}

              {noteFolders.length === 0 && (
                <p className="px-3 py-2 text-xs text-zinc-500 italic">
                  Nenhuma pasta criada
                </p>
              )}
            </>
          )}
        </nav>

        {/* Configurações, Conta e Status de Sincronização */}
        <div className="px-3 pt-3 pb-[max(0.75rem,var(--safe-bottom))] border-t border-zinc-800/80 flex flex-col gap-2">
          <button
            type="button"
            aria-label="Configurações da Conta"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              onOpenSettings();
              onClose();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
              activeView === 'settings'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
            }`}
          >
            <span className="relative shrink-0">
              <Settings className="w-4 h-4" />
              {mustChangePassword && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-zinc-950" />
              )}
            </span>
            <div className="min-w-0 flex-1 text-left">
              <div className="truncate leading-tight">Configurações</div>
              {userEmail && (
                <div className="text-2xs text-zinc-500 truncate leading-tight mt-0.5">
                  {userEmail}
                </div>
              )}
            </div>
          </button>

          <SyncStatusButton
            syncState={syncState}
            pendingCount={pendingCount}
            showLabel={true}
            onClick={onSync}
          />
        </div>
      </aside>
    </>
  );
};
