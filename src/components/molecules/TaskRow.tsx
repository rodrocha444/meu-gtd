import React, { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import type { TaskStatus } from '../../db/schema';
import { NativeBridge } from '../../lib/native';
import { formatRecurrenceBadge } from '../../utils/recurrence';
import { PriorityCheckbox } from '../atoms/PriorityCheckbox';
import { TaskMetaBadges } from './TaskMetaBadges';
import type { UITask } from '../../types/task';

export interface TaskRowProps {
  task: UITask;
  listName: string;
  isSelected: boolean;
  onSelect: (task: UITask) => void;
  onToggleStatus: (task: UITask, targetStatus?: TaskStatus) => void;
  onDelete: (task: UITask) => void;
}

export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  listName,
  isSelected,
  onSelect,
  onToggleStatus,
  onDelete,
}) => {
  const isDone = task.status === 'completed';
  const isViewerOnly = task.accessRole === 'viewer';
  const canDelete = !task.accessRole || task.accessRole === 'owner';

  const effectiveListName =
    task.sharedVia === 'task'
      ? task.sharedListName && task.sharedListName !== 'Inbox'
        ? task.sharedListName
        : 'Compartilhada'
      : listName;

  const shareBadge = useMemo(() => {
    if (task.sharedVia) {
      if (isViewerOnly) {
        return {
          label: task.ownerEmail
            ? `Leitura • ${task.ownerEmail}`
            : 'Somente leitura',
          variant: 'readonly' as const,
        };
      }
      return {
        label: task.ownerEmail ? `De ${task.ownerEmail}` : 'Compartilhada',
        variant: 'shared' as const,
      };
    }
    if ((task.shareCount ?? 0) > 0) {
      return {
        label: `Compartilhada (${task.shareCount})`,
        variant: 'shared' as const,
      };
    }
    return null;
  }, [task.sharedVia, task.ownerEmail, task.shareCount, isViewerOnly]);

  const isOverdue = useMemo(() => {
    if (task.status !== 'pending' || !task.dueDate) return false;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return task.dueDate < startOfToday.getTime();
  }, [task.status, task.dueDate]);

  const formattedDate = useMemo(() => {
    if (!task.dueDate) return null;
    const d = new Date(task.dueDate);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);

    if (d.toDateString() === today.toDateString()) return 'Hoje';
    if (d.toDateString() === yesterday.toDateString()) return 'Ontem';
    if (d.toDateString() === tomorrow.toDateString()) return 'Amanhã';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  }, [task.dueDate]);

  const formattedCompletion = useMemo(() => {
    if (!task.completedAt) return null;
    const d = new Date(task.completedAt);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) {
      return `Concluída hoje às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    }
    return `Concluída em ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}`;
  }, [task.completedAt]);

  const recurrenceLabel = useMemo(
    () => formatRecurrenceBadge(task.recurrenceRule, task.recurrenceMode, true),
    [task.recurrenceRule, task.recurrenceMode]
  );

  const hasDescription = useMemo(
    () => Boolean(task.description && task.description.trim().length > 0),
    [task.description]
  );

  return (
    <div
      onClick={() => onSelect(task)}
      className={`group flex items-start gap-3 px-3.5 py-3 rounded-xl mb-1.5 border cursor-pointer transition-colors ${
        isSelected
          ? 'bg-zinc-800/95 border-zinc-700/80 shadow-sm'
          : 'bg-zinc-900 border-zinc-800/80 hover:bg-zinc-800/60 active:bg-zinc-800'
      }`}
    >
      {/* Checkbox Customizado TickTick (Muda de cor por Prioridade) */}
      <div className="mt-0.5">
        <PriorityCheckbox
          status={task.status}
          priority={task.priority}
          disabled={isViewerOnly}
          onToggle={() =>
            onToggleStatus(
              task,
              task.status === 'completed' ? 'pending' : 'completed'
            )
          }
        />
      </div>

      {/* Conteúdo Central da Tarefa */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-1.5">
          <span
            className={`text-sm font-medium break-words whitespace-pre-wrap flex-1 leading-snug ${
              isDone
                ? 'line-through text-zinc-500'
                : 'text-zinc-100'
            }`}
          >
            {task.title}
          </span>
        </div>

        {/* Metadados GTD: Lista, Recorrência e Data */}
        <TaskMetaBadges
          listName={effectiveListName}
          recurrenceLabel={recurrenceLabel}
          recurrenceMode={task.recurrenceMode}
          hasDescription={hasDescription}
          status={task.status}
          formattedDate={formattedDate}
          formattedCompletion={formattedCompletion}
          reminders={task.reminders}
          isOverdue={isOverdue}
          shareBadge={shareBadge}
        />
      </div>

      {/* Ação Rápida: Excluir Tarefa (apenas proprietário) */}
      {canDelete && (
        <div className="flex items-center shrink-0 -mr-1.5 -my-1">
          <button
            type="button"
            aria-label="Excluir tarefa"
            onClick={(e) => {
              e.stopPropagation();
              void NativeBridge.hapticLightImpact();
              onDelete(task);
            }}
            className="min-w-10 min-h-10 md:min-w-8 md:min-h-8 flex items-center justify-center rounded-xl text-zinc-500 hover:text-red-400 hover:bg-red-500/10 active:scale-95 transition-all touch-hit-expand"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
