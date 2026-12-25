import {
  pullAllFromApi,
  pushMutationsToApi,
  type ListRecordUI,
  type TaskRecordUI,
} from './client';
import {
  getPendingMutations,
  removeMutations,
  getPendingDeletedTaskIds,
  getPendingDeletedListIds,
  getPendingDeletedNoteIds,
  getPendingDeletedNoteFolderIds,
  applyPendingMutationsToTasks,
  applyPendingMutationsToLists,
  applyPendingMutationsToNotes,
  applyPendingMutationsToNoteFolders,
} from './syncQueue';
import { ApiError } from '../lib/api';
import type { ShareInvitation, UITask, UIList } from '../types/task';
import type { UINote, UINoteFolder } from '../types/note';

/**
 * Envia as mutações locais acumuladas para a API Cloudflare Worker / D1 (Push)
 */
export async function pushPendingMutations(): Promise<{
  pushedCount: number;
  skippedCount: number;
}> {
  const pending = getPendingMutations();
  if (pending.length === 0) return { pushedCount: 0, skippedCount: 0 };

  const response = await pushMutationsToApi(pending);

  // Se o envio ocorreu sem erros, remove as mutações processadas da fila
  removeMutations(pending.map((m) => m.id));
  return {
    pushedCount: pending.length,
    skippedCount: response.skippedCount ?? 0,
  };
}

/**
 * Reconcilia tarefas baixadas da nuvem com o estado local usando Last-Write-Wins (LWW)
 * e proteção contra ressurreição de itens excluídos offline.
 */
export function reconcileTasksWithLocal(
  remoteTasks: TaskRecordUI[],
  currentLocalTasks: UITask[]
): UITask[] {
  const deletedTaskIds = getPendingDeletedTaskIds();
  const deletedListIds = getPendingDeletedListIds();
  const queue = getPendingMutations();
  const pendingCreatedTaskIds = new Set(
    queue.filter((m) => m.type === 'CREATE_TASK').map((m) => m.task.id)
  );

  const localMap = new Map<string, UITask>();
  for (const t of currentLocalTasks) {
    localMap.set(t.id, t);
  }

  const reconciledTasks: UITask[] = [];
  const processedIds = new Set<string>();

  for (const remote of remoteTasks) {
    if (deletedTaskIds.has(remote.id) || deletedListIds.has(remote.listId)) {
      continue;
    }

    processedIds.add(remote.id);
    const local = localMap.get(remote.id);

    if (local && local.updatedAt > remote.updatedAt) {
      reconciledTasks.push({
        ...local,
        // Metadados de compartilhamento são sempre autoritativos do servidor
        ownerId: remote.ownerId,
        ownerEmail: remote.ownerEmail,
        accessRole: remote.accessRole,
        sharedVia: remote.sharedVia,
        sharedListName: remote.sharedListName,
        shareCount: remote.shareCount,
        shareId: remote.shareId,
      });
    } else {
      reconciledTasks.push({
        id: remote.id,
        title: remote.title,
        description: remote.description,
        status: remote.status,
        priority: remote.priority,
        isPinned: remote.isPinned,
        dueDate: remote.dueDate,
        recurrenceRule: remote.recurrenceRule,
        recurrenceMode: remote.recurrenceMode,
        reminders: remote.reminders ?? [],
        listId: remote.listId,
        kanbanColumnId: remote.kanbanColumnId ?? null,
        sortOrder: remote.sortOrder,
        createdAt: remote.createdAt,
        updatedAt: remote.updatedAt,
        completedAt: remote.completedAt,
        deletedAt: remote.deletedAt ?? null,
        ownerId: remote.ownerId,
        ownerEmail: remote.ownerEmail,
        accessRole: remote.accessRole,
        sharedVia: remote.sharedVia,
        sharedListName: remote.sharedListName,
        shareCount: remote.shareCount,
        shareId: remote.shareId,
      });
    }
  }

  for (const local of currentLocalTasks) {
    if (
      !processedIds.has(local.id) &&
      pendingCreatedTaskIds.has(local.id) &&
      !deletedTaskIds.has(local.id) &&
      !deletedListIds.has(local.listId)
    ) {
      processedIds.add(local.id);
      reconciledTasks.push(local);
    }
  }

  return applyPendingMutationsToTasks(reconciledTasks);
}

/**
 * Reconcilia listas da nuvem com o estado local
 */
export function reconcileListsWithLocal(
  remoteLists: ListRecordUI[],
  currentLocalLists: UIList[]
): UIList[] {
  const deletedListIds = getPendingDeletedListIds();
  const queue = getPendingMutations();
  const pendingCreatedListIds = new Set(
    queue.filter((m) => m.type === 'CREATE_LIST').map((m) => m.list.id)
  );

  const reconciledLists: UIList[] = [];
  const processedIds = new Set<string>();

  for (const remote of remoteLists) {
    if (deletedListIds.has(remote.id)) continue;
    processedIds.add(remote.id);
    reconciledLists.push(remote);
  }

  for (const local of currentLocalLists) {
    if (
      !processedIds.has(local.id) &&
      pendingCreatedListIds.has(local.id) &&
      !deletedListIds.has(local.id)
    ) {
      processedIds.add(local.id);
      reconciledLists.push(local);
    }
  }

  return applyPendingMutationsToLists(reconciledLists);
}

/**
 * Reconcilia notas da nuvem com o estado local
 */
export function reconcileNotesWithLocal(
  remoteNotes: UINote[],
  currentLocalNotes: UINote[]
): UINote[] {
  const deletedNoteIds = getPendingDeletedNoteIds();
  const queue = getPendingMutations();
  const pendingCreatedNoteIds = new Set(
    queue.filter((m) => m.type === 'CREATE_NOTE').map((m) => m.note.id)
  );

  const localMap = new Map<string, UINote>();
  for (const n of currentLocalNotes) {
    localMap.set(n.id, n);
  }

  const reconciledNotes: UINote[] = [];
  const processedIds = new Set<string>();

  for (const remote of remoteNotes) {
    if (deletedNoteIds.has(remote.id)) continue;
    processedIds.add(remote.id);
    const local = localMap.get(remote.id);

    if (local && local.updatedAt > remote.updatedAt) {
      reconciledNotes.push(local);
    } else {
      reconciledNotes.push(remote);
    }
  }

  for (const local of currentLocalNotes) {
    if (
      !processedIds.has(local.id) &&
      pendingCreatedNoteIds.has(local.id) &&
      !deletedNoteIds.has(local.id)
    ) {
      processedIds.add(local.id);
      reconciledNotes.push(local);
    }
  }

  return applyPendingMutationsToNotes(reconciledNotes);
}

/**
 * Reconcilia pastas de notas com o estado local
 */
export function reconcileNoteFoldersWithLocal(
  remoteFolders: UINoteFolder[],
  currentLocalFolders: UINoteFolder[]
): UINoteFolder[] {
  const deletedFolderIds = getPendingDeletedNoteFolderIds();
  const queue = getPendingMutations();
  const pendingCreatedFolderIds = new Set(
    queue.filter((m) => m.type === 'CREATE_NOTE_FOLDER').map((m) => m.folder.id)
  );

  const localMap = new Map<string, UINoteFolder>();
  for (const f of currentLocalFolders) {
    localMap.set(f.id, f);
  }

  const reconciledFolders: UINoteFolder[] = [];
  const processedIds = new Set<string>();

  for (const remote of remoteFolders) {
    if (deletedFolderIds.has(remote.id)) continue;
    processedIds.add(remote.id);
    const local = localMap.get(remote.id);

    if (local && local.updatedAt > remote.updatedAt) {
      reconciledFolders.push(local);
    } else {
      reconciledFolders.push(remote);
    }
  }

  for (const local of currentLocalFolders) {
    if (
      !processedIds.has(local.id) &&
      pendingCreatedFolderIds.has(local.id) &&
      !deletedFolderIds.has(local.id)
    ) {
      processedIds.add(local.id);
      reconciledFolders.push(local);
    }
  }

  return applyPendingMutationsToNoteFolders(reconciledFolders);
}

let inFlightSyncPromise: Promise<SyncResult> | null = null;

export interface SyncResult {
  success: boolean;
  offline: boolean;
  pushedCount: number;
  skippedCount?: number;
  lists?: UIList[];
  tasks?: UITask[];
  noteFolders?: UINoteFolder[];
  notes?: UINote[];
  pendingInvitations?: ShareInvitation[];
  error?: unknown;
}

/**
 * Orquestrador principal de Sincronização Bidirecional (Push Outbox + Pull & Reconcile LWW)
 */
export async function performFullSync(
  currentLocalLists: UIList[],
  currentLocalTasks: UITask[],
  currentLocalFolders: UINoteFolder[] = [],
  currentLocalNotes: UINote[] = []
): Promise<SyncResult> {
  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      success: false,
      offline: true,
      pushedCount: 0,
      lists: currentLocalLists,
      tasks: currentLocalTasks,
      noteFolders: currentLocalFolders,
      notes: currentLocalNotes,
    };
  }

  inFlightSyncPromise = (async () => {
    try {
      // 1. PUSH: Envia todas as alterações pendentes da fila para o Worker/D1
      const { pushedCount, skippedCount } = await pushPendingMutations();

      // 2. PULL: Baixa versão atualizada da nuvem
      const remote = await pullAllFromApi();

      // 3. RECONCILE: Mescla com Last-Write-Wins e proteção contra dados perdidos
      const mergedLists = reconcileListsWithLocal(remote.lists, currentLocalLists);
      const mergedTasks = reconcileTasksWithLocal(remote.tasks, currentLocalTasks);
      const mergedFolders = reconcileNoteFoldersWithLocal(
        remote.noteFolders,
        currentLocalFolders
      );
      const mergedNotes = reconcileNotesWithLocal(remote.notes, currentLocalNotes);

      return {
        success: true,
        offline: false,
        pushedCount,
        skippedCount,
        lists: mergedLists,
        tasks: mergedTasks,
        noteFolders: mergedFolders,
        notes: mergedNotes,
        pendingInvitations: remote.pendingInvitations ?? [],
      };
    } catch (err: unknown) {
      if (err instanceof ApiError && err.isUnauthorized) {
        throw err;
      }
      console.warn('Falha na sincronização com o servidor (permanece offline):', err);
      return {
        success: false,
        offline: true,
        pushedCount: 0,
        lists: currentLocalLists,
        tasks: currentLocalTasks,
        noteFolders: currentLocalFolders,
        notes: currentLocalNotes,
        error: err,
      };
    } finally {
      inFlightSyncPromise = null;
    }
  })();

  return inFlightSyncPromise;
}
