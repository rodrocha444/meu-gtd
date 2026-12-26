export interface Env {
  DB: D1Database;
  PDF_BUCKET?: R2Bucket;
  ASSETS: Fetcher;
  ALLOWED_ORIGINS?: string;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  mustChangePassword: boolean;
  createdAt: number;
}

export interface AuthContext {
  user: AuthenticatedUser;
  tokenHash: string;
}

export type ShareRoleDTO = 'editor' | 'viewer';
export type ShareAccessRoleDTO = 'owner' | ShareRoleDTO;
export type ShareStatusDTO = 'pending' | 'accepted';
export type ShareTargetTypeDTO = 'list' | 'task';

export interface ShareMemberDTO {
  id: string;
  userId: string;
  email: string;
  role: ShareRoleDTO;
  status: ShareStatusDTO;
  createdAt: number;
  updatedAt: number;
}

export interface ShareInvitationDTO {
  id: string;
  targetType: ShareTargetTypeDTO;
  targetId: string;
  ownerId: string;
  ownerEmail: string;
  title: string;
  color?: string;
  role: ShareRoleDTO;
  createdAt: number;
}

export interface TaskReminderDTO {
  id: string;
  offsetDays?: number;
  time?: string;
  offsetMinutes?: number;
  label?: string;
}

export type ProjectViewModeDTO = 'list' | 'kanban';

export interface KanbanColumnDTO {
  id: string;
  title: string;
  color: string;
  sortOrder: number;
}

export interface TaskDTO {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'completed';
  priority: 0 | 1 | 2 | 3;
  isPinned: boolean;
  dueDate: number | null;
  recurrenceRule: string | null;
  recurrenceMode: 'fixed' | 'after_completion';
  reminders?: TaskReminderDTO[];
  listId: string;
  kanbanColumnId?: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  deletedAt?: number | null;
  ownerId?: string;
  ownerEmail?: string;
  accessRole?: ShareAccessRoleDTO;
  sharedVia?: 'list' | 'task';
  sharedListName?: string;
  shareCount?: number;
  shareId?: string;
}

export interface ListDTO {
  id: string;
  name: string;
  color: string;
  icon: string;
  isGtdSystem: boolean;
  viewMode?: ProjectViewModeDTO;
  kanbanColumns?: KanbanColumnDTO[];
  sortOrder: number;
  createdAt?: number;
  ownerId?: string;
  ownerEmail?: string;
  accessRole?: ShareAccessRoleDTO;
  isSharedWithMe?: boolean;
  shareCount?: number;
  shareId?: string;
}

export interface NoteFolderDTO {
  id: string;
  name: string;
  color: string;
  icon: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export type NoteTypeDTO = 'note' | 'spreadsheet' | 'pdf';

export interface NoteDTO {
  id: string;
  title: string;
  content: string;
  noteType?: NoteTypeDTO;
  fileKey?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  folderId: string | null;
  isPinned: boolean;
  color: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export type SyncMutationDTO =
  | {
      id: string;
      type: 'CREATE_TASK';
      task: TaskDTO;
      createdAt: number;
      sourceSharedTaskId?: string;
    }
  | {
      id: string;
      type: 'UPDATE_TASK';
      taskId: string;
      ownerId?: string;
      updates: Partial<Omit<TaskDTO, 'id'>>;
      updatedAt: number;
    }
  | {
      id: string;
      type: 'DELETE_TASK';
      taskId: string;
      ownerId?: string;
      deletedAt: number;
    }
  | { id: string; type: 'CREATE_LIST'; list: ListDTO; createdAt: number }
  | {
      id: string;
      type: 'UPDATE_LIST';
      listId: string;
      ownerId?: string;
      updates: Partial<
        Pick<
          ListDTO,
          'name' | 'color' | 'icon' | 'viewMode' | 'kanbanColumns' | 'sortOrder'
        >
      >;
      updatedAt: number;
    }
  | { id: string; type: 'DELETE_LIST'; listId: string; deletedAt: number }
  | { id: string; type: 'CREATE_NOTE'; note: NoteDTO; createdAt: number }
  | {
      id: string;
      type: 'UPDATE_NOTE';
      noteId: string;
      updates: Partial<Omit<NoteDTO, 'id'>>;
      updatedAt: number;
    }
  | { id: string; type: 'DELETE_NOTE'; noteId: string; deletedAt: number }
  | {
      id: string;
      type: 'CREATE_NOTE_FOLDER';
      folder: NoteFolderDTO;
      createdAt: number;
    }
  | {
      id: string;
      type: 'UPDATE_NOTE_FOLDER';
      folderId: string;
      updates: Partial<Omit<NoteFolderDTO, 'id'>>;
      updatedAt: number;
    }
  | { id: string; type: 'DELETE_NOTE_FOLDER'; folderId: string; deletedAt: number };
