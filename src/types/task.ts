import type {
  ProjectViewMode,
  RecurrenceMode,
  ShareAccessRole,
  ShareRole,
  ShareStatus,
  ShareTargetType,
  TaskPriority,
  TaskStatus,
} from '../db/schema';

export interface KanbanColumn {
  id: string;
  title: string;
  color: string;
  sortOrder: number;
}

export interface ShareMember {
  id: string;
  userId: string;
  email: string;
  role: ShareRole;
  status: ShareStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ShareInvitation {
  id: string;
  targetType: ShareTargetType;
  targetId: string;
  ownerId: string;
  ownerEmail: string;
  title: string;
  color?: string;
  role: ShareRole;
  createdAt: number;
}

export interface UIList {
  id: string;
  name: string;
  color: string;
  icon: string;
  isGtdSystem: boolean;
  viewMode?: ProjectViewMode;
  kanbanColumns?: KanbanColumn[];
  sortOrder: number;
  createdAt?: number;
  ownerId?: string;
  ownerEmail?: string;
  accessRole?: ShareAccessRole;
  isSharedWithMe?: boolean;
  shareCount?: number;
  shareId?: string;
}

export interface TaskReminder {
  id: string;
  offsetDays: number; // 0 = no dia, 1 = 1 dia antes, 15 = 15 dias antes, etc.
  time: string; // "HH:mm", padrão "09:00"
}

export interface UITask {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  isPinned: boolean;
  dueDate: number | null;
  recurrenceRule: string | null;
  recurrenceMode: RecurrenceMode;
  reminders?: TaskReminder[];
  listId: string;
  kanbanColumnId?: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  deletedAt?: number | null;
  ownerId?: string;
  ownerEmail?: string;
  accessRole?: ShareAccessRole;
  sharedVia?: 'list' | 'task';
  sharedListName?: string;
  shareCount?: number;
  shareId?: string;
}

export type SmartViewId =
  | 'inbox'
  | 'today'
  | 'next_days'
  | 'next_7_days'
  | 'calendar'
  | 'next_actions'
  | 'someday'
  | 'shared'
  | 'projects'
  | 'completed'
  | 'trash'
  | 'settings'
  | string;
