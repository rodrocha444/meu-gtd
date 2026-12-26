import type {
  ProjectViewMode,
  TaskPriority,
  TaskStatus,
  RecurrenceMode,
  ShareAccessRole,
} from './schema';
import type { KanbanColumn, ShareInvitation, TaskReminder } from '../types/task';
import type { UINote, UINoteFolder } from '../types/note';
import type { SyncMutation } from './syncQueue';
import { API_TIMEOUT_MS, apiRequest } from '../lib/api';

/**
 * Cliente de persistência remota via Cloudflare Worker API + D1
 * Substitui o acesso direto ao banco no frontend, garantindo isolamento por usuário autenticado.
 */

export const DB_OPERATION_TIMEOUT_MS = API_TIMEOUT_MS;
export const SYNC_OPERATION_TIMEOUT_MS = 25_000;

export interface TaskRecordUI {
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

export type TaskRecordWithTags = TaskRecordUI;

export interface ListRecordUI {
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

export const GTD_SYSTEM_LISTS: ReadonlyArray<{
  id: string;
  name: string;
  color: string;
  icon: string;
  isGtdSystem: boolean;
  viewMode?: ProjectViewMode;
  kanbanColumns?: KanbanColumn[];
  sortOrder: number;
}> = [
  {
    id: 'inbox',
    name: 'Inbox',
    color: '#3b82f6',
    icon: 'inbox',
    isGtdSystem: true,
    sortOrder: 0,
  },
  {
    id: 'next_actions',
    name: 'Ações Seguintes',
    color: '#10b981',
    icon: 'zap',
    isGtdSystem: true,
    sortOrder: 1,
  },
  {
    id: 'someday',
    name: 'Algum Dia',
    color: '#8b5cf6',
    icon: 'sparkles',
    isGtdSystem: true,
    sortOrder: 2,
  },
];

export function getDefaultSystemLists(): ListRecordUI[] {
  return GTD_SYSTEM_LISTS.map((sys) => ({
    id: sys.id,
    name: sys.name,
    color: sys.color,
    icon: sys.icon,
    isGtdSystem: true,
    sortOrder: sys.sortOrder,
    createdAt: Date.now(),
  }));
}

export interface PullApiResponse {
  lists: ListRecordUI[];
  tasks: TaskRecordUI[];
  noteFolders: UINoteFolder[];
  notes: UINote[];
  pendingInvitations?: ShareInvitation[];
  syncedAt: number;
}

export interface PushApiResponse {
  appliedCount: number;
  skippedCount?: number;
}

/**
 * Baixa todo o estado sincronizado do usuário autenticado a partir do D1
 */
export async function pullAllFromApi(): Promise<PullApiResponse> {
  return apiRequest<PullApiResponse>('/api/sync/pull', {
    method: 'GET',
    auth: true,
    timeoutMs: SYNC_OPERATION_TIMEOUT_MS,
  });
}

/**
 * Envia lote de mutações pendentes da fila offline para o Worker/D1
 */
export async function pushMutationsToApi(
  mutations: SyncMutation[]
): Promise<PushApiResponse> {
  return apiRequest<PushApiResponse>('/api/sync/push', {
    method: 'POST',
    auth: true,
    body: { mutations },
    timeoutMs: SYNC_OPERATION_TIMEOUT_MS,
  });
}

/**
 * Verifica conectividade com a API Cloudflare
 */
export async function syncEmbeddedReplica(): Promise<{
  syncedAt: number;
  offline: boolean;
}> {
  try {
    await apiRequest<{ ok: boolean }>('/api/health', {
      method: 'GET',
      auth: false,
      timeoutMs: DB_OPERATION_TIMEOUT_MS,
    });
    return { syncedAt: Date.now(), offline: false };
  } catch {
    return { syncedAt: Date.now(), offline: true };
  }
}

/**
 * Limpa itens da lixeira que já expiraram a retenção de 30 dias (Tarefas e Anotações)
 */
export async function purgeExpiredTrashInDb(): Promise<void> {
  try {
    await apiRequest<{ ok: boolean }>('/api/sync/purge-trash', {
      method: 'POST',
      auth: true,
      timeoutMs: DB_OPERATION_TIMEOUT_MS,
    });
  } catch {
    // Silencioso quando offline ou indisponível
  }
}

/**
 * Esvazia imediatamente a lixeira no banco remoto
 */
export async function emptyTrashInDb(
  target: 'all' | 'tasks' | 'notes' = 'all'
): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/sync/empty-trash', {
    method: 'POST',
    auth: true,
    body: { target },
    timeoutMs: DB_OPERATION_TIMEOUT_MS,
  });
}
