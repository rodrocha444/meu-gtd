import React, { useMemo } from 'react';
import { GripVertical } from 'lucide-react';
import type { TaskStatus } from '../../db/schema';
import { formatRecurrenceBadge } from '../../utils/recurrence';
import { PriorityCheckbox } from '../atoms/PriorityCheckbox';
import { TaskMetaBadges } from './TaskMetaBadges';
import type { UITask } from '../../types/task';

export interface KanbanCardProps {
  task: UITask;
  listName: string;
  isSelected: boolean;
  isDragging?: boolean;
  onSelect: (task: UITask) => void;
  onToggleStatus: (task: UITask, targetStatus?: TaskStatus) => void;
  onDragStart?: (task: UITask) => void;
  onDragEnd?: () => void;
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  task,
  listName,
  isSelected,
  isDragging = false,
  onSelect,
  onToggleStatus,
  onDragStart,
  onDragEnd,
}) => {
  const isDone = task.status === 'completed';
  const isViewerOnly = task.accessRole === 'viewer';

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
      return `Concluída hoje`;
    }
    return `Concluída ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}`;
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
      draggable={!isViewerOnly}
      onDragStart={(e) => {
        if (isViewerOnly) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', task.id);
        onDragStart?.(task);
      }}
      onDragEnd={() => onDragEnd?.()}
      onClick={() => onSelect(task)}
      className={`group rounded-xl border p-3 transition-all cursor-pointer ${
        isDragging
          ? 'opacity-40 scale-[0.98] border-indigo-500/50 bg-zinc-900'
          : isSelected
          ? 'bg-zinc-800/95 border-indigo-500/50 shadow-md'
          : isDone
          ? 'bg-zinc-900/60 border-zinc-800/60 hover:bg-zinc-800/60 opacity-75'
          : 'bg-zinc-900 border-zinc-800/80 hover:border-zinc-700/90 hover:bg-zinc-800/60 active:bg-zinc-800'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 shrink-0">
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

        <div className="flex-1 min-w-0">
          <p
            className={`text-sm font-medium break-words whitespace-pre-wrap leading-snug ${
              isDone ? 'line-through text-zinc-500' : 'text-zinc-100'
            }`}
          >
            {task.title}
          </p>

          <TaskMetaBadges
            listName={listName}
            recurrenceLabel={recurrenceLabel}
            recurrenceMode={task.recurrenceMode}
            hasDescription={hasDescription}
            status={task.status}
            formattedDate={formattedDate}
            formattedCompletion={formattedCompletion}
            reminders={task.reminders}
            isOverdue={isOverdue}
            hideListBadge
          />
        </div>

        {!isViewerOnly && (
          <div className="hidden md:flex items-center text-zinc-600 group-hover:text-zinc-400 shrink-0 -mr-1 cursor-grab active:cursor-grabbing">
            <GripVertical className="w-3.5 h-3.5" />
          </div>
        )}
      </div>
    </div>
  );
};
