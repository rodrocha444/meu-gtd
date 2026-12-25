import React, { useMemo, useState, useRef, useEffect } from 'react';
import { Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import type { TaskStatus } from '../../db/schema';
import type { KanbanColumn as KanbanColumnType, UIList, UITask } from '../../types/task';
import {
  KANBAN_COLUMN_COLORS,
  resolveProjectKanbanColumns,
  resolveTaskKanbanColumnId,
} from '../../utils/kanban';
import { NativeBridge } from '../../lib/native';
import { KanbanColumn } from '../molecules/KanbanColumn';
import { ConfirmModal } from '../ui/ConfirmModal';

export interface KanbanBoardProps {
  project: UIList;
  tasks: UITask[];
  selectedTaskId: string | null;
  onSelectTask: (task: UITask) => void;
  onToggleStatus: (task: UITask, targetStatus?: TaskStatus) => void;
  onMoveTaskToColumn: (taskId: string, targetColumnId: string) => void;
  onCreateTaskInColumn: (columnId: string, rawInput: string) => void;
  onUpdateColumns: (nextColumns: KanbanColumnType[], deletedColumnId?: string) => void;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  project,
  tasks,
  selectedTaskId,
  onSelectTask,
  onToggleStatus,
  onMoveTaskToColumn,
  onCreateTaskInColumn,
  onUpdateColumns,
}) => {
  const isReadOnly = project.accessRole === 'viewer';
  const columns = useMemo(
    () => resolveProjectKanbanColumns(project),
    [project]
  );

  const [showCompleted, setShowCompleted] = useState(true);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [isAddingColumn, setIsAddingColumn] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');
  const [newColColor, setNewColColor] = useState<string>(KANBAN_COLUMN_COLORS[0]);
  const [columnToDelete, setColumnToDelete] = useState<KanbanColumnType | null>(null);
  const newColInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isAddingColumn) {
      newColInputRef.current?.focus();
    }
  }, [isAddingColumn]);

  const completedCount = useMemo(
    () => tasks.filter((t) => t.status === 'completed').length,
    [tasks]
  );

  const tasksByColumn = useMemo(() => {
    const map: Record<string, UITask[]> = {};
    for (const col of columns) {
      map[col.id] = [];
    }

    for (const task of tasks) {
      if (!showCompleted && task.status === 'completed') continue;
      const colId = resolveTaskKanbanColumnId(task, columns);
      if (!map[colId]) {
        map[colId] = [];
      }
      map[colId].push(task);
    }

    // Ordena dentro da coluna: pendentes primeiro (por prioridade/data), concluídas abaixo
    for (const colId of Object.keys(map)) {
      const colTasks = map[colId];
      if (!colTasks) continue;
      colTasks.sort((a, b) => {
        if (a.status !== b.status) {
          return a.status === 'pending' ? -1 : 1;
        }
        if (a.priority !== b.priority) {
          return b.priority - a.priority;
        }
        return b.createdAt - a.createdAt;
      });
    }

    return map;
  }, [tasks, columns, showCompleted]);

  const handleRenameColumn = (columnId: string, title: string, color: string) => {
    const next = columns.map((c) =>
      c.id === columnId ? { ...c, title, color } : c
    );
    onUpdateColumns(next);
  };

  const handleMoveColumn = (columnId: string, direction: 'left' | 'right') => {
    const idx = columns.findIndex((c) => c.id === columnId);
    if (idx === -1) return;
    const swapIdx = direction === 'left' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= columns.length) return;

    const reordered = [...columns];
    const [moved] = reordered.splice(idx, 1);
    if (!moved) return;
    reordered.splice(swapIdx, 0, moved);
    const normalized = reordered.map((c, i) => ({ ...c, sortOrder: i }));
    onUpdateColumns(normalized);
  };

  const handleCreateColumn = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newColTitle.trim();
    if (!clean) return;
    const newCol: KanbanColumnType = {
      id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: clean,
      color: newColColor,
      sortOrder: columns.length,
    };
    onUpdateColumns([...columns, newCol]);
    setNewColTitle('');
    setNewColColor(
      KANBAN_COLUMN_COLORS[(columns.length + 1) % KANBAN_COLUMN_COLORS.length] ??
        '#6366f1'
    );
    setIsAddingColumn(false);
    void NativeBridge.hapticLightImpact();
  };

  const handleConfirmDeleteColumn = () => {
    if (!columnToDelete || columns.length <= 1) return;
    const targetId = columnToDelete.id;
    const remaining = columns
      .filter((c) => c.id !== targetId)
      .map((c, idx) => ({ ...c, sortOrder: idx }));
    setColumnToDelete(null);
    onUpdateColumns(remaining, targetId);
    void NativeBridge.hapticSwipeAction();
  };

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0">
      {/* Barra superior discreta do quadro */}
      <div className="flex items-center justify-between gap-2 pb-2.5 shrink-0">
        <span className="text-xs text-zinc-400">
          {columns.length} {columns.length === 1 ? 'coluna' : 'colunas'} •{' '}
          {tasks.length} {tasks.length === 1 ? 'tarefa' : 'tarefas'}
        </span>

        {completedCount > 0 && (
          <button
            type="button"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setShowCompleted((v) => !v);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-100 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 active:scale-95 transition-all"
          >
            {showCompleted ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                <span>Ocultar concluídas ({completedCount})</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
                <span>Mostrar concluídas ({completedCount})</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Área horizontal de colunas */}
      <div className="flex-1 min-h-0 min-w-0 w-full flex items-start gap-3 pb-3 native-scroll-kanban">
        {columns.map((col, idx) => (
          <KanbanColumn
            key={col.id}
            column={col}
            columnIndex={idx}
            totalColumns={columns.length}
            tasks={tasksByColumn[col.id] ?? []}
            listName={project.name}
            selectedTaskId={selectedTaskId}
            draggingTaskId={draggingTaskId}
            isReadOnly={isReadOnly}
            onSelectTask={onSelectTask}
            onToggleStatus={onToggleStatus}
            onMoveTaskToColumn={(task, targetColId) =>
              onMoveTaskToColumn(task.id, targetColId)
            }
            onCreateTaskInColumn={onCreateTaskInColumn}
            onRenameColumn={handleRenameColumn}
            onMoveColumn={handleMoveColumn}
            onRequestDeleteColumn={(c) => setColumnToDelete(c)}
            onDragStartTask={(t) => setDraggingTaskId(t.id)}
            onDragEndTask={() => setDraggingTaskId(null)}
          />
        ))}

        {/* Botão / Formulário para adicionar nova coluna */}
        {!isReadOnly && (
          <div className="w-[260px] shrink-0">
            {isAddingColumn ? (
              <form
                onSubmit={handleCreateColumn}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                    Nova Coluna
                  </span>
                  <button
                    type="button"
                    aria-label="Cancelar nova coluna"
                    onClick={() => {
                      setIsAddingColumn(false);
                      setNewColTitle('');
                    }}
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <input
                  ref={newColInputRef}
                  type="text"
                  value={newColTitle}
                  onChange={(e) => setNewColTitle(e.target.value)}
                  placeholder="ex: Revisão, Aguardando..."
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
                />

                <div className="flex items-center gap-1.5 flex-wrap">
                  {KANBAN_COLUMN_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      aria-label={`Cor ${col}`}
                      onClick={() => setNewColColor(col)}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        newColColor === col
                          ? 'scale-110 ring-2 ring-white ring-offset-1 ring-offset-zinc-900'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={!newColTitle.trim()}
                  className="w-full py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 active:scale-95 transition-all"
                >
                  Criar Coluna
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void NativeBridge.hapticLightImpact();
                  setIsAddingColumn(true);
                }}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-2xl border border-dashed border-zinc-800 hover:border-indigo-500/50 bg-zinc-900/30 hover:bg-zinc-900/70 text-xs font-semibold text-zinc-400 hover:text-indigo-300 active:scale-[0.98] transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Coluna</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modal de confirmação para excluir coluna */}
      <ConfirmModal
        isOpen={Boolean(columnToDelete)}
        onClose={() => setColumnToDelete(null)}
        onConfirm={handleConfirmDeleteColumn}
        icon={<Trash2 className="w-5 h-5" />}
        title="Excluir Coluna?"
        subtitle={columnToDelete?.title}
        description="As tarefas que estão nesta coluna serão preservadas e movidas automaticamente para a primeira coluna do quadro."
        confirmLabel="Excluir Coluna"
        confirmClass="bg-red-600 hover:bg-red-500"
      />
    </div>
  );
};
