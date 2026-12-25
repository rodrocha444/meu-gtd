import type { KanbanColumn, UIList, UITask } from '../types/task';

export const KANBAN_COLUMN_COLORS = [
  '#6366f1', // Indigo
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#3b82f6', // Blue
  '#f43f5e', // Rose
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#f97316', // Orange
] as const;

export const DEFAULT_KANBAN_COLUMNS: KanbanColumn[] = [
  { id: 'todo', title: 'A Fazer', color: '#6366f1', sortOrder: 0 },
  { id: 'in_progress', title: 'Em Andamento', color: '#f59e0b', sortOrder: 1 },
  { id: 'done', title: 'Concluído', color: '#10b981', sortOrder: 2 },
];

export function createDefaultKanbanColumns(): KanbanColumn[] {
  return DEFAULT_KANBAN_COLUMNS.map((col) => ({ ...col }));
}

export function resolveProjectKanbanColumns(list?: UIList | null): KanbanColumn[] {
  if (list?.kanbanColumns && list.kanbanColumns.length > 0) {
    return [...list.kanbanColumns].sort((a, b) => a.sortOrder - b.sortOrder);
  }
  return createDefaultKanbanColumns();
}

export function resolveTaskKanbanColumnId(
  task: Pick<UITask, 'kanbanColumnId'>,
  columns: KanbanColumn[]
): string {
  if (task.kanbanColumnId && columns.some((c) => c.id === task.kanbanColumnId)) {
    return task.kanbanColumnId;
  }
  return columns[0]?.id ?? 'todo';
}
