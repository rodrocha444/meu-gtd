import React from 'react';
import { Calendar, ChevronRight, Kanban, Pencil, Trash2, Users } from 'lucide-react';
import type { ProjectViewMode, ShareAccessRole } from '../../db/schema';
import { NativeBridge } from '../../lib/native';
import { ShareBadge } from '../atoms/ShareBadge';
import { DropdownMenu, type DropdownMenuItem } from '../ui/DropdownMenu';

export interface ProjectStat {
  id: string;
  name: string;
  color: string;
  viewMode?: ProjectViewMode;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  createdAt: number;
  ownerId?: string;
  ownerEmail?: string;
  accessRole?: ShareAccessRole;
  isSharedWithMe?: boolean;
  shareCount?: number;
}

interface ProjectCardProps {
  project: ProjectStat;
  onView: (projectId: string) => void;
  onRename?: (project: ProjectStat) => void;
  onDelete: (project: ProjectStat) => void;
  onShare?: (project: ProjectStat) => void;
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
  project,
  onView,
  onRename,
  onDelete,
  onShare,
}) => {
  const isOwner = !project.isSharedWithMe;
  const canEdit = project.accessRole !== 'viewer';
  const isShared = Boolean(project.isSharedWithMe || (project.shareCount ?? 0) > 0);
  const formattedDate = React.useMemo(() => {
    const d = new Date(project.createdAt);
    if (isNaN(d.getTime())) return 'Data não disponível';
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }, [project.createdAt]);

  const menuItems = React.useMemo<DropdownMenuItem[]>(() => {
    const items: DropdownMenuItem[] = [];
    if (canEdit && onRename) {
      items.push({
        id: 'rename',
        label: 'Renomear projeto',
        icon: <Pencil className="w-4 h-4" />,
        onSelect: () => onRename(project),
      });
    }
    if (onShare) {
      items.push({
        id: 'share',
        label: project.isSharedWithMe
          ? 'Membros'
          : (project.shareCount ?? 0) > 0
          ? `Compartilhar (${project.shareCount})`
          : 'Compartilhar',
        icon: <Users className="w-4 h-4" />,
        variant: isShared ? 'accent' : 'default',
        onSelect: () => onShare(project),
      });
    }
    if (isOwner) {
      items.push({
        id: 'delete',
        label: 'Excluir projeto',
        icon: <Trash2 className="w-4 h-4" />,
        variant: 'danger',
        dividerBefore: items.length > 0,
        onSelect: () => onDelete(project),
      });
    }
    return items;
  }, [canEdit, isOwner, isShared, onDelete, onRename, onShare, project]);

  return (
    <div className="p-4 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 hover:border-zinc-700/80 transition-all flex flex-col justify-between shadow-lg">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: project.color }}
            />
            <h3 className="text-sm font-bold text-zinc-100 truncate">{project.name}</h3>
            {project.viewMode === 'kanban' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-semibold text-indigo-300 shrink-0">
                <Kanban className="w-2.5 h-2.5" />
                <span>Kanban</span>
              </span>
            )}
          </div>
          <div className="shrink-0 -mr-1.5 -mt-1.5">
            <DropdownMenu
              items={menuItems}
              ariaLabel={`Opções do projeto ${project.name}`}
              triggerSize="sm"
              showIndicator={isShared}
            />
          </div>
        </div>

        {(project.isSharedWithMe || (project.shareCount ?? 0) > 0) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {project.isSharedWithMe ? (
              <>
                <ShareBadge
                  size="xs"
                  variant="shared"
                  label={
                    project.ownerEmail
                      ? `De ${project.ownerEmail}`
                      : 'Compartilhada'
                  }
                />
                <ShareBadge
                  size="xs"
                  variant={project.accessRole === 'viewer' ? 'readonly' : 'editor'}
                  label={
                    project.accessRole === 'viewer' ? 'Somente leitura' : 'Editor'
                  }
                />
              </>
            ) : (
              <ShareBadge
                size="xs"
                variant="shared"
                label={`Compartilhada (${project.shareCount})`}
              />
            )}
          </div>
        )}

        <div className="mt-3 flex items-center gap-1.5 text-xs text-zinc-400">
          <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span>Criado em {formattedDate}</span>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onView(project.id);
          }}
          className="w-full text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center justify-between py-1"
        >
          <span>Ver Ações do Projeto</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
