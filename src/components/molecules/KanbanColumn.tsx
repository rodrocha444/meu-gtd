import React, { useState, useRef, useEffect } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { TaskStatus } from '../../db/schema';
import type { KanbanColumn as KanbanColumnType, UITask } from '../../types/task';
import { KANBAN_COLUMN_COLORS } from '../../utils/kanban';
import { NativeBridge } from '../../lib/native';
import { KanbanCard } from './KanbanCard';

export interface KanbanColumnProps {
  column: KanbanColumnType;
  columnIndex: number;
  totalColumns: number;
  tasks: UITask[];
  listName: string;
  selectedTaskId: string | null;
  draggingTaskId: string | null;
  isReadOnly: boolean;
  onSelectTask: (task: UITask) => void;
  onToggleStatus: (task: UITask, targetStatus?: TaskStatus) => void;
  onMoveTaskToColumn: (task: UITask, targetColumnId: string) => void;
  onCreateTaskInColumn: (columnId: string, rawInput: string) => void;
  onRenameColumn: (columnId: string, title: string, color: string) => void;
  onMoveColumn: (columnId: string, direction: 'left' | 'right') => void;
  onRequestDeleteColumn: (column: KanbanColumnType) => void;
  onDragStartTask: (task: UITask) => void;
  onDragEndTask: () => void;
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  column,
  columnIndex,
  totalColumns,
  tasks,
  listName,
  selectedTaskId,
  draggingTaskId,
  isReadOnly,
  onSelectTask,
  onToggleStatus,
  onMoveTaskToColumn,
  onCreateTaskInColumn,
  onRenameColumn,
  onMoveColumn,
  onRequestDeleteColumn,
  onDragStartTask,
  onDragEndTask,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [editTitle, setEditTitle] = useState(column.title);
  const [editColor, setEditColor] = useState(column.color);

  const [isAddingTask, setIsAddingTask] = useState(false);
  const [newTaskInput, setNewTaskInput] = useState('');
  const addTaskInputRef = useRef<HTMLInputElement | null>(null);
  const editTitleInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isAddingTask) {
      addTaskInputRef.current?.focus();
    }
  }, [isAddingTask]);

  useEffect(() => {
    if (isEditingHeader) {
      editTitleInputRef.current?.focus();
      editTitleInputRef.current?.select();
    }
  }, [isEditingHeader]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);

  const handleSaveHeader = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = editTitle.trim();
    if (!clean) return;
    onRenameColumn(column.id, clean, editColor);
    setIsEditingHeader(false);
  };

  const handleSubmitNewTask = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskInput.trim();
    if (!clean) return;
    onCreateTaskInColumn(column.id, clean);
    setNewTaskInput('');
    addTaskInputRef.current?.focus();
  };

  const canMoveLeft = columnIndex > 0;
  const canMoveRight = columnIndex < totalColumns - 1;
  const canDeleteColumn = totalColumns > 1;

  return (
    <div
      onDragOver={(e) => {
        if (isReadOnly) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (isReadOnly) return;
        e.preventDefault();
        setIsDragOver(false);
        const taskId = e.dataTransfer.getData('text/plain');
        if (!taskId) return;
        onMoveTaskToColumn({ id: taskId } as UITask, column.id);
      }}
      className={`w-[290px] sm:w-[310px] shrink-0 flex flex-col max-h-full rounded-2xl border transition-colors ${
        isDragOver
          ? 'bg-indigo-500/8 border-indigo-500/60 ring-1 ring-indigo-500/40'
          : 'bg-zinc-900/50 border-zinc-800/80'
      }`}
    >
      {/* Cabeçalho da Coluna */}
      <div className="px-3 py-2.5 border-b border-zinc-800/70 shrink-0">
        {isEditingHeader ? (
          <form onSubmit={handleSaveHeader} className="space-y-2.5">
            <input
              ref={editTitleInputRef}
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Nome da coluna"
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              {KANBAN_COLUMN_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  aria-label={`Cor ${col}`}
                  onClick={() => setEditColor(col)}
                  className={`w-5 h-5 rounded-full transition-transform ${
                    editColor === col
                      ? 'scale-110 ring-2 ring-white ring-offset-1 ring-offset-zinc-900'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditTitle(column.title);
                  setEditColor(column.color);
                  setIsEditingHeader(false);
                }}
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!editTitle.trim()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Salvar</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: column.color }}
              />
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 truncate">
                {column.title}
              </h3>
              <span className="px-1.5 py-0.5 rounded-md bg-zinc-800/90 text-[11px] font-semibold text-zinc-400 shrink-0">
                {tasks.length}
              </span>
            </div>

            {!isReadOnly && (
              <div className="relative shrink-0" ref={menuRef}>
                <button
                  type="button"
                  aria-label={`Opções da coluna ${column.title}`}
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    setIsMenuOpen((v) => !v);
                  }}
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-0 top-full mt-1 z-30 w-44 rounded-xl bg-zinc-900 border border-zinc-800 shadow-2xl p-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditTitle(column.title);
                        setEditColor(column.color);
                        setIsMenuOpen(false);
                        setIsEditingHeader(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-800 text-left"
                    >
                      <Pencil className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Renomear / Cor</span>
                    </button>

                    {canMoveLeft && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          void NativeBridge.hapticLightImpact();
                          onMoveColumn(column.id, 'left');
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-800 text-left"
                      >
                        <ChevronLeft className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Mover à esquerda</span>
                      </button>
                    )}

                    {canMoveRight && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          void NativeBridge.hapticLightImpact();
                          onMoveColumn(column.id, 'right');
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-800 text-left"
                      >
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Mover à direita</span>
                      </button>
                    )}

                    {canDeleteColumn && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          void NativeBridge.hapticLightImpact();
                          onRequestDeleteColumn(column);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-red-400 hover:bg-red-500/10 text-left"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Excluir coluna</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lista de Cartões */}
      <div className="flex-1 min-h-[120px] native-scroll-kanban-column p-2.5 space-y-2">
        {tasks.length === 0 ? (
          <div
            className={`h-24 rounded-xl border border-dashed flex items-center justify-center text-center px-4 transition-colors ${
              isDragOver
                ? 'border-indigo-400/70 bg-indigo-500/10 text-indigo-300'
                : 'border-zinc-800/80 text-zinc-500'
            }`}
          >
            <p className="text-xs">
              {isDragOver
                ? 'Solte aqui para mover'
                : 'Arraste tarefas ou adicione abaixo'}
            </p>
          </div>
        ) : (
          tasks.map((task) => (
            <KanbanCard
              key={task.id}
              task={task}
              listName={listName}
              isSelected={selectedTaskId === task.id}
              isDragging={draggingTaskId === task.id}
              onSelect={onSelectTask}
              onToggleStatus={onToggleStatus}
              onDragStart={onDragStartTask}
              onDragEnd={onDragEndTask}
            />
          ))
        )}
      </div>

      {/* Rodapé: Adicionar tarefa direto nesta coluna */}
      {!isReadOnly && (
        <div className="p-2.5 pt-1.5 border-t border-zinc-800/60 shrink-0">
          {isAddingTask ? (
            <form onSubmit={handleSubmitNewTask} className="space-y-2">
              <input
                ref={addTaskInputRef}
                type="text"
                value={newTaskInput}
                onChange={(e) => setNewTaskInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsAddingTask(false);
                    setNewTaskInput('');
                  }
                }}
                placeholder="Título da tarefa (ex: Revisar API !alta)"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingTask(false);
                    setNewTaskInput('');
                  }}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  aria-label="Cancelar"
                >
                  <X className="w-4 h-4" />
                </button>
                <button
                  type="submit"
                  disabled={!newTaskInput.trim()}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 active:scale-95 transition-all"
                >
                  Adicionar
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                setIsAddingTask(true);
              }}
              className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 active:scale-[0.98] transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar tarefa</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
