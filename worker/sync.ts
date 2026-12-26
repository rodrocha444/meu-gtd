import type {
  AuthContext,
  Env,
  KanbanColumnDTO,
  ListDTO,
  NoteDTO,
  NoteFolderDTO,
  NoteTypeDTO,
  ProjectViewModeDTO,
  ShareAccessRoleDTO,
  SyncMutationDTO,
  TaskDTO,
  TaskReminderDTO,
} from './types';
import { buildEnsureSystemListsStatements } from './auth';
import { queryPendingInvitations } from './sharing';
import { deleteR2FilesSafe } from './pdf';
import { extractImageR2KeysFromText } from './media';

function parseSafeNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function sanitizePriority(priority: unknown): 0 | 1 | 2 | 3 {
  const num = Number(priority);
  return num === 1 || num === 2 || num === 3 ? (num as 1 | 2 | 3) : 0;
}

function sanitizeStatus(status: unknown): 'pending' | 'completed' {
  return status === 'completed' ? 'completed' : 'pending';
}

function sanitizeRecurrenceMode(mode: unknown): 'fixed' | 'after_completion' {
  return mode === 'after_completion' ? 'after_completion' : 'fixed';
}

function sanitizeViewMode(mode: unknown): ProjectViewModeDTO {
  return mode === 'kanban' ? 'kanban' : 'list';
}

function sanitizeNoteType(noteType: unknown): NoteTypeDTO {
  if (noteType === 'spreadsheet') return 'spreadsheet';
  if (noteType === 'pdf') return 'pdf';
  return 'note';
}

function parseKanbanColumns(raw: unknown): KanbanColumnDTO[] | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const cols: KanbanColumnDTO[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string') {
        cols.push({
          id: item.id,
          title: item.title,
          color: typeof item.color === 'string' ? item.color : '#6366f1',
          sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : i,
        });
      }
    }
    return cols.length > 0 ? cols : undefined;
  } catch {
    return undefined;
  }
}

function mapTaskRow(
  t: Record<string, unknown>,
  now: number,
  meta: {
    ownerId: string;
    ownerEmail?: string;
    accessRole: ShareAccessRoleDTO;
    sharedVia?: 'list' | 'task';
    sharedListName?: string;
    shareCount?: number;
    shareId?: string;
  }
): TaskDTO {
  const createdAt = parseSafeNumber(t.created_at) ?? now;
  const updatedAt = parseSafeNumber(t.updated_at) ?? createdAt;
  let reminders: TaskReminderDTO[] = [];
  if (typeof t.reminders === 'string' && t.reminders) {
    try {
      const parsed = JSON.parse(t.reminders);
      if (Array.isArray(parsed)) {
        reminders = parsed as TaskReminderDTO[];
      }
    } catch {
      reminders = [];
    }
  }

  return {
    id: String(t.id),
    title: String(t.title ?? ''),
    description: String(t.description ?? ''),
    status: sanitizeStatus(t.status),
    priority: sanitizePriority(t.priority),
    isPinned: Boolean(t.is_pinned),
    dueDate: parseSafeNumber(t.due_date),
    recurrenceRule: t.recurrence_rule ? String(t.recurrence_rule) : null,
    recurrenceMode: sanitizeRecurrenceMode(t.recurrence_mode),
    reminders,
    listId: String(t.list_id ?? 'inbox'),
    kanbanColumnId: t.kanban_column_id ? String(t.kanban_column_id) : null,
    sortOrder: parseSafeNumber(t.sort_order) ?? 0,
    createdAt,
    updatedAt,
    completedAt: parseSafeNumber(t.completed_at),
    deletedAt: parseSafeNumber(t.deleted_at),
    ownerId: meta.ownerId,
    ownerEmail: meta.ownerEmail,
    accessRole: meta.accessRole,
    sharedVia: meta.sharedVia,
    sharedListName: meta.sharedListName,
    shareCount: meta.shareCount,
    shareId: meta.shareId,
  };
}

/**
 * GET /api/sync/pull
 * Carrega todas as listas, tarefas (próprias e compartilhadas), convites pendentes, pastas e anotações
 */
export async function handleSyncPull(
  auth: AuthContext,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const userId = auth.user.id;
  const userEmail = auth.user.email;
  const now = Date.now();

  // Garante listas GTD fixas do usuário
  await env.DB.batch(buildEnsureSystemListsStatements(env.DB, userId, now));

  const [
    ownListsRes,
    sharedListsRes,
    ownTasksRes,
    sharedListTasksRes,
    sharedDirectTasksRes,
    foldersRes,
    notesRes,
  ] = await env.DB.batch([
    env.DB.prepare(
      `SELECT l.id, l.name, l.color, l.icon, l.is_gtd_system, l.view_mode, l.kanban_columns, l.sort_order, l.created_at,
              (SELECT COUNT(*) FROM list_shares ls WHERE ls.owner_id = l.user_id AND ls.list_id = l.id) AS share_count
       FROM lists l
       WHERE l.user_id = ?
       ORDER BY l.sort_order ASC`
    ).bind(userId),
    env.DB.prepare(
      `SELECT l.id, l.name, l.color, l.icon, l.is_gtd_system, l.view_mode, l.kanban_columns, l.sort_order, l.created_at,
              ls.id AS share_id, ls.owner_id, ls.role AS access_role, u.email AS owner_email,
              (SELECT COUNT(*) FROM list_shares ls2 WHERE ls2.owner_id = l.user_id AND ls2.list_id = l.id) AS share_count
       FROM list_shares ls
       INNER JOIN lists l ON l.user_id = ls.owner_id AND l.id = ls.list_id
       INNER JOIN users u ON u.id = ls.owner_id
       WHERE ls.shared_with_user_id = ? AND ls.status = 'accepted'
       ORDER BY ls.created_at ASC`
    ).bind(userId),
    env.DB.prepare(
      `SELECT t.id, t.title, t.description, t.status, t.priority, t.is_pinned, t.due_date,
              t.recurrence_rule, t.recurrence_mode, t.reminders, t.list_id, t.kanban_column_id,
              t.sort_order, t.created_at, t.updated_at, t.completed_at, t.deleted_at,
              (SELECT COUNT(*) FROM task_shares ts WHERE ts.owner_id = t.user_id AND ts.task_id = t.id) AS share_count
       FROM tasks t
       WHERE t.user_id = ? AND t.parent_task_id IS NULL
       ORDER BY t.sort_order ASC`
    ).bind(userId),
    env.DB.prepare(
      `SELECT t.id, t.title, t.description, t.status, t.priority, t.is_pinned, t.due_date,
              t.recurrence_rule, t.recurrence_mode, t.reminders, t.list_id, t.kanban_column_id,
              t.sort_order, t.created_at, t.updated_at, t.completed_at, t.deleted_at,
              ls.owner_id, ls.role AS access_role, ls.id AS share_id,
              u.email AS owner_email, l.name AS shared_list_name
       FROM list_shares ls
       INNER JOIN lists l ON l.user_id = ls.owner_id AND l.id = ls.list_id
       INNER JOIN tasks t ON t.user_id = ls.owner_id AND t.list_id = ls.list_id
       INNER JOIN users u ON u.id = ls.owner_id
       WHERE ls.shared_with_user_id = ? AND ls.status = 'accepted' AND t.deleted_at IS NULL AND t.parent_task_id IS NULL
       ORDER BY t.sort_order ASC`
    ).bind(userId),
    env.DB.prepare(
      `SELECT t.id, t.title, t.description, t.status, t.priority, t.is_pinned, t.due_date,
              t.recurrence_rule, t.recurrence_mode, t.reminders, t.list_id, t.kanban_column_id,
              t.sort_order, t.created_at, t.updated_at, t.completed_at, t.deleted_at,
              ts.owner_id, ts.role AS access_role, ts.id AS share_id,
              u.email AS owner_email, l.name AS shared_list_name
       FROM task_shares ts
       INNER JOIN tasks t ON t.user_id = ts.owner_id AND t.id = ts.task_id
       INNER JOIN users u ON u.id = ts.owner_id
       LEFT JOIN lists l ON l.user_id = t.user_id AND l.id = t.list_id
       WHERE ts.shared_with_user_id = ? AND ts.status = 'accepted' AND t.deleted_at IS NULL AND t.parent_task_id IS NULL
       ORDER BY t.sort_order ASC`
    ).bind(userId),
    env.DB.prepare(
      `SELECT id, name, color, icon, parent_id, sort_order, created_at, updated_at
       FROM note_folders
       WHERE user_id = ?
       ORDER BY sort_order ASC`
    ).bind(userId),
    env.DB.prepare(
      `SELECT id, title, content, note_type, file_key, file_name, file_size, mime_type,
              folder_id, is_pinned, color, sort_order, created_at, updated_at, deleted_at
       FROM notes
       WHERE user_id = ?
       ORDER BY sort_order ASC`
    ).bind(userId),
  ]);

  const ownLists: ListDTO[] = (
    (ownListsRes?.results ?? []) as Record<string, unknown>[]
  ).map((l) => ({
    id: String(l.id),
    name: String(l.name),
    color: String(l.color ?? '#6366f1'),
    icon: String(l.icon ?? 'inbox'),
    isGtdSystem: Boolean(l.is_gtd_system),
    viewMode: sanitizeViewMode(l.view_mode),
    kanbanColumns: parseKanbanColumns(l.kanban_columns),
    sortOrder: parseSafeNumber(l.sort_order) ?? 0,
    createdAt: parseSafeNumber(l.created_at) ?? now,
    ownerId: userId,
    ownerEmail: userEmail,
    accessRole: 'owner',
    isSharedWithMe: false,
    shareCount: parseSafeNumber(l.share_count) ?? 0,
  }));

  const ownListIds = new Set(ownLists.map((l) => l.id));
  const sharedLists: ListDTO[] = (
    (sharedListsRes?.results ?? []) as Record<string, unknown>[]
  )
    .filter((l) => !ownListIds.has(String(l.id)))
    .map((l) => ({
      id: String(l.id),
      name: String(l.name),
      color: String(l.color ?? '#6366f1'),
      icon: String(l.icon ?? 'folder'),
      isGtdSystem: false,
      viewMode: sanitizeViewMode(l.view_mode),
      kanbanColumns: parseKanbanColumns(l.kanban_columns),
      sortOrder: parseSafeNumber(l.sort_order) ?? 0,
      createdAt: parseSafeNumber(l.created_at) ?? now,
      ownerId: String(l.owner_id),
      ownerEmail: String(l.owner_email ?? ''),
      accessRole: l.access_role === 'viewer' ? 'viewer' : 'editor',
      isSharedWithMe: true,
      shareCount: parseSafeNumber(l.share_count) ?? 1,
      shareId: String(l.share_id),
    }));

  const lists: ListDTO[] = [...ownLists, ...sharedLists];

  const taskMap = new Map<string, TaskDTO>();

  for (const raw of (ownTasksRes?.results ?? []) as Record<string, unknown>[]) {
    const dto = mapTaskRow(raw, now, {
      ownerId: userId,
      ownerEmail: userEmail,
      accessRole: 'owner',
      shareCount: parseSafeNumber(raw.share_count) ?? 0,
    });
    taskMap.set(dto.id, dto);
  }

  for (const raw of (sharedListTasksRes?.results ?? []) as Record<string, unknown>[]) {
    const id = String(raw.id);
    if (taskMap.has(id)) continue;
    const dto = mapTaskRow(raw, now, {
      ownerId: String(raw.owner_id),
      ownerEmail: String(raw.owner_email ?? ''),
      accessRole: raw.access_role === 'viewer' ? 'viewer' : 'editor',
      sharedVia: 'list',
      sharedListName: raw.shared_list_name ? String(raw.shared_list_name) : undefined,
      shareId: String(raw.share_id),
    });
    taskMap.set(dto.id, dto);
  }

  for (const raw of (sharedDirectTasksRes?.results ?? []) as Record<string, unknown>[]) {
    const id = String(raw.id);
    const directRole: ShareAccessRoleDTO =
      raw.access_role === 'viewer' ? 'viewer' : 'editor';
    const existing = taskMap.get(id);
    if (existing) {
      if (
        existing.ownerId === String(raw.owner_id) &&
        existing.accessRole === 'viewer' &&
        directRole === 'editor'
      ) {
        existing.accessRole = 'editor';
      }
      continue;
    }

    const dto = mapTaskRow(raw, now, {
      ownerId: String(raw.owner_id),
      ownerEmail: String(raw.owner_email ?? ''),
      accessRole: directRole,
      sharedVia: 'task',
      sharedListName: raw.shared_list_name ? String(raw.shared_list_name) : undefined,
      shareId: String(raw.share_id),
    });
    taskMap.set(dto.id, dto);
  }

  const tasks: TaskDTO[] = Array.from(taskMap.values());

  const noteFolders: NoteFolderDTO[] = (
    (foldersRes?.results ?? []) as Record<string, unknown>[]
  ).map((f) => ({
    id: String(f.id),
    name: String(f.name),
    color: String(f.color ?? '#8b5cf6'),
    icon: String(f.icon ?? 'folder'),
    parentId: f.parent_id ? String(f.parent_id) : null,
    sortOrder: parseSafeNumber(f.sort_order) ?? 0,
    createdAt: parseSafeNumber(f.created_at) ?? now,
    updatedAt: parseSafeNumber(f.updated_at) ?? now,
  }));

  const notes: NoteDTO[] = ((notesRes?.results ?? []) as Record<string, unknown>[]).map(
    (n) => ({
      id: String(n.id),
      title: String(n.title ?? ''),
      content: String(n.content ?? ''),
      noteType: sanitizeNoteType(n.note_type),
      fileKey: n.file_key ? String(n.file_key) : null,
      fileName: n.file_name ? String(n.file_name) : null,
      fileSize: parseSafeNumber(n.file_size),
      mimeType: n.mime_type ? String(n.mime_type) : null,
      folderId: n.folder_id ? String(n.folder_id) : null,
      isPinned: Boolean(n.is_pinned),
      color: n.color ? String(n.color) : null,
      sortOrder: parseSafeNumber(n.sort_order) ?? 0,
      createdAt: parseSafeNumber(n.created_at) ?? now,
      updatedAt: parseSafeNumber(n.updated_at) ?? now,
      deletedAt: parseSafeNumber(n.deleted_at),
    })
  );

  const pendingInvitations = await queryPendingInvitations(env.DB, userId);

  return {
    status: 200,
    data: {
      lists,
      tasks,
      noteFolders,
      notes,
      pendingInvitations,
      syncedAt: now,
    },
  };
}

interface EditorAccessCache {
  editorLists: Set<string>;
  editorTasks: Set<string>;
  /** Tarefas recém-criadas neste mesmo lote que já foram autorizadas */
  createdTaskKeys: Set<string>;
}

async function loadEditorAccess(
  db: D1Database,
  userId: string
): Promise<EditorAccessCache> {
  const [listSharesRes, taskSharesRes] = await db.batch([
    db
      .prepare(
        `SELECT owner_id, list_id FROM list_shares
         WHERE shared_with_user_id = ? AND status = 'accepted' AND role = 'editor'`
      )
      .bind(userId),
    db
      .prepare(
        `SELECT owner_id, task_id FROM task_shares
         WHERE shared_with_user_id = ? AND status = 'accepted' AND role = 'editor'`
      )
      .bind(userId),
  ]);

  const editorLists = new Set<string>();
  for (const row of (listSharesRes?.results ?? []) as Record<string, unknown>[]) {
    editorLists.add(`${String(row.owner_id)}:${String(row.list_id)}`);
  }

  const editorTasks = new Set<string>();
  for (const row of (taskSharesRes?.results ?? []) as Record<string, unknown>[]) {
    editorTasks.add(`${String(row.owner_id)}:${String(row.task_id)}`);
  }

  return { editorLists, editorTasks, createdTaskKeys: new Set<string>() };
}

async function mutationToStatements(
  db: D1Database,
  userId: string,
  mutation: SyncMutationDTO,
  access: EditorAccessCache | null
): Promise<{ statements: D1PreparedStatement[]; skipped: boolean }> {
  const statements: D1PreparedStatement[] = [];

  switch (mutation.type) {
    case 'CREATE_TASK': {
      const task = mutation.task;
      const targetOwnerId = task.ownerId || userId;
      const isSharedWrite = targetOwnerId !== userId;

      if (isSharedWrite) {
        const hasListEditor = Boolean(
          access?.editorLists.has(`${targetOwnerId}:${task.listId}`)
        );
        const hasSourceEditor = Boolean(
          mutation.sourceSharedTaskId &&
            access?.editorTasks.has(`${targetOwnerId}:${mutation.sourceSharedTaskId}`)
        );

        if (!hasListEditor && !hasSourceEditor) {
          return { statements: [], skipped: true };
        }
      }

      statements.push(
        db
          .prepare(
            `INSERT INTO tasks (
              user_id, id, title, description, status, priority, is_pinned, due_date,
              recurrence_rule, recurrence_mode, reminders, list_id, kanban_column_id,
              sort_order, created_at, updated_at, completed_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, id) DO UPDATE SET
              title = excluded.title,
              description = excluded.description,
              status = excluded.status,
              priority = excluded.priority,
              is_pinned = excluded.is_pinned,
              due_date = excluded.due_date,
              recurrence_rule = excluded.recurrence_rule,
              recurrence_mode = excluded.recurrence_mode,
              reminders = excluded.reminders,
              list_id = excluded.list_id,
              kanban_column_id = excluded.kanban_column_id,
              sort_order = excluded.sort_order,
              updated_at = excluded.updated_at,
              completed_at = excluded.completed_at,
              deleted_at = excluded.deleted_at
            WHERE tasks.updated_at IS NULL OR excluded.updated_at >= tasks.updated_at`
          )
          .bind(
            targetOwnerId,
            task.id,
            task.title,
            task.description ?? '',
            sanitizeStatus(task.status),
            sanitizePriority(task.priority),
            task.isPinned ? 1 : 0,
            task.dueDate !== null && task.dueDate !== undefined ? task.dueDate : null,
            task.recurrenceRule ?? null,
            sanitizeRecurrenceMode(task.recurrenceMode),
            task.reminders && task.reminders.length > 0
              ? JSON.stringify(task.reminders)
              : null,
            task.listId || 'inbox',
            task.kanbanColumnId ?? null,
            task.sortOrder ?? 0,
            task.createdAt,
            task.updatedAt,
            task.completedAt !== null && task.completedAt !== undefined
              ? task.completedAt
              : null,
            task.deletedAt !== null && task.deletedAt !== undefined
              ? task.deletedAt
              : null
          )
      );

      // Propaga compartilhamentos individuais para a próxima ocorrência de uma tarefa recorrente
      if (mutation.sourceSharedTaskId) {
        const existingShares = await db
          .prepare(
            `SELECT shared_with_user_id, role, status
             FROM task_shares
             WHERE owner_id = ? AND task_id = ?`
          )
          .bind(targetOwnerId, mutation.sourceSharedTaskId)
          .all();

        const now = Date.now();
        for (const row of (existingShares?.results ?? []) as Record<string, unknown>[]) {
          statements.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO task_shares (
                  id, owner_id, task_id, shared_with_user_id, role, status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(
                `sh-${crypto.randomUUID()}`,
                targetOwnerId,
                task.id,
                String(row.shared_with_user_id),
                row.role === 'viewer' ? 'viewer' : 'editor',
                row.status === 'accepted' ? 'accepted' : 'pending',
                now,
                now
              )
          );
        }
      }

      if (access) {
        access.createdTaskKeys.add(`${targetOwnerId}:${task.id}`);
      }
      break;
    }

    case 'UPDATE_TASK': {
      const { taskId, updates, updatedAt } = mutation;
      const targetOwnerId = mutation.ownerId || userId;
      const isSharedWrite = targetOwnerId !== userId;

      if (isSharedWrite) {
        const wasCreatedInBatch = Boolean(
          access?.createdTaskKeys.has(`${targetOwnerId}:${taskId}`)
        );

        if (!wasCreatedInBatch) {
          const taskMeta = await db
            .prepare(
              'SELECT list_id FROM tasks WHERE user_id = ? AND id = ? AND deleted_at IS NULL'
            )
            .bind(targetOwnerId, taskId)
            .first<{ list_id: string }>();

          if (!taskMeta) {
            return { statements: [], skipped: true };
          }

          const hasListEditor = Boolean(
            access?.editorLists.has(`${targetOwnerId}:${taskMeta.list_id}`)
          );
          const hasTaskEditor = Boolean(
            access?.editorTasks.has(`${targetOwnerId}:${taskId}`)
          );

          if (!hasListEditor && !hasTaskEditor) {
            return { statements: [], skipped: true };
          }
        }
      }

      const setClauses: string[] = ['updated_at = ?'];
      const setArgs: unknown[] = [updatedAt];

      if (updates.title !== undefined) {
        setClauses.push('title = ?');
        setArgs.push(updates.title);
      }
      if (updates.description !== undefined) {
        setClauses.push('description = ?');
        setArgs.push(updates.description);
      }
      if (updates.status !== undefined) {
        setClauses.push('status = ?');
        setArgs.push(sanitizeStatus(updates.status));
      }
      if (updates.priority !== undefined) {
        setClauses.push('priority = ?');
        setArgs.push(sanitizePriority(updates.priority));
      }
      if (updates.isPinned !== undefined) {
        setClauses.push('is_pinned = ?');
        setArgs.push(updates.isPinned ? 1 : 0);
      }
      if (updates.dueDate !== undefined) {
        setClauses.push('due_date = ?');
        setArgs.push(updates.dueDate !== null ? updates.dueDate : null);
      }
      if (updates.recurrenceRule !== undefined) {
        setClauses.push('recurrence_rule = ?');
        setArgs.push(updates.recurrenceRule);
      }
      if (updates.recurrenceMode !== undefined) {
        setClauses.push('recurrence_mode = ?');
        setArgs.push(sanitizeRecurrenceMode(updates.recurrenceMode));
      }
      if (updates.reminders !== undefined) {
        setClauses.push('reminders = ?');
        setArgs.push(
          updates.reminders && updates.reminders.length > 0
            ? JSON.stringify(updates.reminders)
            : null
        );
      }
      // Apenas o proprietário pode mover de lista ou enviar à lixeira
      if (!isSharedWrite && updates.listId !== undefined) {
        setClauses.push('list_id = ?');
        setArgs.push(updates.listId);
      }
      if (updates.kanbanColumnId !== undefined) {
        setClauses.push('kanban_column_id = ?');
        setArgs.push(updates.kanbanColumnId !== null ? updates.kanbanColumnId : null);
      }
      if (updates.sortOrder !== undefined) {
        setClauses.push('sort_order = ?');
        setArgs.push(updates.sortOrder);
      }
      if (updates.completedAt !== undefined) {
        setClauses.push('completed_at = ?');
        setArgs.push(updates.completedAt !== null ? updates.completedAt : null);
      }
      if (!isSharedWrite && updates.deletedAt !== undefined) {
        setClauses.push('deleted_at = ?');
        setArgs.push(updates.deletedAt !== null ? updates.deletedAt : null);
      }

      if (setClauses.length === 1) {
        return { statements: [], skipped: isSharedWrite };
      }

      setArgs.push(targetOwnerId, taskId, updatedAt);
      statements.push(
        db
          .prepare(
            `UPDATE tasks SET ${setClauses.join(', ')} WHERE user_id = ? AND id = ? AND (updated_at IS NULL OR updated_at <= ?)`
          )
          .bind(...setArgs)
      );
      break;
    }

    case 'DELETE_TASK': {
      // Apenas o proprietário pode excluir tarefas permanentemente
      if (mutation.ownerId && mutation.ownerId !== userId) {
        return { statements: [], skipped: true };
      }
      statements.push(
        db
          .prepare('DELETE FROM task_shares WHERE owner_id = ? AND task_id = ?')
          .bind(userId, mutation.taskId),
        db
          .prepare('DELETE FROM tasks WHERE user_id = ? AND id = ?')
          .bind(userId, mutation.taskId)
      );
      break;
    }

    case 'CREATE_LIST': {
      const list = mutation.list;
      if (list.ownerId && list.ownerId !== userId) {
        return { statements: [], skipped: true };
      }
      statements.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO lists (
              user_id, id, name, color, icon, is_gtd_system, view_mode, kanban_columns, sort_order, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            userId,
            list.id,
            list.name,
            list.color ?? '#6366f1',
            list.icon ?? 'folder',
            list.isGtdSystem ? 1 : 0,
            sanitizeViewMode(list.viewMode),
            list.kanbanColumns && list.kanbanColumns.length > 0
              ? JSON.stringify(list.kanbanColumns)
              : null,
            list.sortOrder ?? 0,
            mutation.createdAt
          )
      );
      break;
    }

    case 'UPDATE_LIST': {
      const { listId, updates } = mutation;
      const targetOwnerId = mutation.ownerId || userId;
      const isSharedWrite = targetOwnerId !== userId;

      if (isSharedWrite) {
        const hasListEditor = Boolean(
          access?.editorLists.has(`${targetOwnerId}:${listId}`)
        );
        if (!hasListEditor) {
          return { statements: [], skipped: true };
        }
      }

      const setClauses: string[] = [];
      const setArgs: unknown[] = [];

      if (updates.name !== undefined) {
        const cleanName = String(updates.name).trim();
        if (cleanName) {
          setClauses.push('name = ?');
          setArgs.push(cleanName);
        }
      }
      if (updates.color !== undefined) {
        setClauses.push('color = ?');
        setArgs.push(updates.color);
      }
      if (!isSharedWrite && updates.icon !== undefined) {
        setClauses.push('icon = ?');
        setArgs.push(updates.icon);
      }
      if (updates.viewMode !== undefined) {
        setClauses.push('view_mode = ?');
        setArgs.push(sanitizeViewMode(updates.viewMode));
      }
      if (updates.kanbanColumns !== undefined) {
        setClauses.push('kanban_columns = ?');
        setArgs.push(
          updates.kanbanColumns && updates.kanbanColumns.length > 0
            ? JSON.stringify(updates.kanbanColumns)
            : null
        );
      }
      if (!isSharedWrite && updates.sortOrder !== undefined) {
        setClauses.push('sort_order = ?');
        setArgs.push(updates.sortOrder);
      }

      if (setClauses.length === 0) {
        return { statements: [], skipped: isSharedWrite };
      }

      setArgs.push(targetOwnerId, listId);
      statements.push(
        db
          .prepare(
            `UPDATE lists SET ${setClauses.join(', ')} WHERE user_id = ? AND id = ? AND is_gtd_system = 0`
          )
          .bind(...setArgs)
      );
      break;
    }

    case 'DELETE_LIST': {
      statements.push(
        db
          .prepare('DELETE FROM list_shares WHERE owner_id = ? AND list_id = ?')
          .bind(userId, mutation.listId),
        db
          .prepare(
            `DELETE FROM task_shares
             WHERE owner_id = ?
               AND task_id IN (SELECT id FROM tasks WHERE user_id = ? AND list_id = ?)`
          )
          .bind(userId, userId, mutation.listId),
        db
          .prepare('DELETE FROM tasks WHERE user_id = ? AND list_id = ?')
          .bind(userId, mutation.listId),
        db
          .prepare('DELETE FROM lists WHERE user_id = ? AND id = ? AND is_gtd_system = 0')
          .bind(userId, mutation.listId)
      );
      break;
    }

    case 'CREATE_NOTE': {
      const note = mutation.note;
      statements.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO notes (
              user_id, id, title, content, note_type, file_key, file_name, file_size, mime_type,
              folder_id, is_pinned, color, sort_order, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            userId,
            note.id,
            note.title,
            note.content ?? '',
            sanitizeNoteType(note.noteType),
            note.fileKey ?? null,
            note.fileName ?? null,
            note.fileSize !== null && note.fileSize !== undefined ? note.fileSize : null,
            note.mimeType ?? null,
            note.folderId ?? null,
            note.isPinned ? 1 : 0,
            note.color ?? null,
            note.sortOrder ?? 0,
            note.createdAt,
            note.updatedAt,
            note.deletedAt !== null && note.deletedAt !== undefined
              ? note.deletedAt
              : null
          )
      );
      break;
    }

    case 'UPDATE_NOTE': {
      const { noteId, updates, updatedAt } = mutation;
      const setClauses: string[] = ['updated_at = ?'];
      const setArgs: unknown[] = [updatedAt];

      if (updates.title !== undefined) {
        setClauses.push('title = ?');
        setArgs.push(updates.title);
      }
      if (updates.content !== undefined) {
        setClauses.push('content = ?');
        setArgs.push(updates.content);
      }
      if (updates.noteType !== undefined) {
        setClauses.push('note_type = ?');
        setArgs.push(sanitizeNoteType(updates.noteType));
      }
      if (updates.folderId !== undefined) {
        setClauses.push('folder_id = ?');
        setArgs.push(updates.folderId);
      }
      if (updates.isPinned !== undefined) {
        setClauses.push('is_pinned = ?');
        setArgs.push(updates.isPinned ? 1 : 0);
      }
      if (updates.color !== undefined) {
        setClauses.push('color = ?');
        setArgs.push(updates.color);
      }
      if (updates.sortOrder !== undefined) {
        setClauses.push('sort_order = ?');
        setArgs.push(updates.sortOrder);
      }
      if (updates.deletedAt !== undefined) {
        setClauses.push('deleted_at = ?');
        setArgs.push(updates.deletedAt !== null ? updates.deletedAt : null);
      }

      setArgs.push(userId, noteId);
      statements.push(
        db
          .prepare(
            `UPDATE notes SET ${setClauses.join(', ')} WHERE user_id = ? AND id = ?`
          )
          .bind(...setArgs)
      );
      break;
    }

    case 'DELETE_NOTE': {
      statements.push(
        db
          .prepare('DELETE FROM notes WHERE user_id = ? AND id = ?')
          .bind(userId, mutation.noteId)
      );
      break;
    }

    case 'CREATE_NOTE_FOLDER': {
      const folder = mutation.folder;
      statements.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO note_folders (
              user_id, id, name, color, icon, parent_id, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            userId,
            folder.id,
            folder.name,
            folder.color ?? '#8b5cf6',
            folder.icon ?? 'folder',
            folder.parentId ?? null,
            folder.sortOrder ?? 0,
            folder.createdAt,
            folder.updatedAt
          )
      );
      break;
    }

    case 'UPDATE_NOTE_FOLDER': {
      const { folderId, updates, updatedAt } = mutation;
      const setClauses: string[] = ['updated_at = ?'];
      const setArgs: unknown[] = [updatedAt];

      if (updates.name !== undefined) {
        setClauses.push('name = ?');
        setArgs.push(updates.name);
      }
      if (updates.color !== undefined) {
        setClauses.push('color = ?');
        setArgs.push(updates.color);
      }
      if (updates.icon !== undefined) {
        setClauses.push('icon = ?');
        setArgs.push(updates.icon);
      }
      if (updates.parentId !== undefined) {
        setClauses.push('parent_id = ?');
        setArgs.push(updates.parentId);
      }
      if (updates.sortOrder !== undefined) {
        setClauses.push('sort_order = ?');
        setArgs.push(updates.sortOrder);
      }

      setArgs.push(userId, folderId);
      statements.push(
        db
          .prepare(
            `UPDATE note_folders SET ${setClauses.join(', ')} WHERE user_id = ? AND id = ?`
          )
          .bind(...setArgs)
      );
      break;
    }

    case 'DELETE_NOTE_FOLDER': {
      statements.push(
        db
          .prepare('UPDATE notes SET folder_id = NULL WHERE user_id = ? AND folder_id = ?')
          .bind(userId, mutation.folderId),
        db
          .prepare('DELETE FROM note_folders WHERE user_id = ? AND id = ?')
          .bind(userId, mutation.folderId)
      );
      break;
    }
  }

  return { statements, skipped: false };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

const D1_IN_CHUNK_SIZE = 80;
const D1_BATCH_CHUNK_SIZE = 100;

/**
 * POST /api/sync/push
 * Aplica em lote as mutações pendentes do usuário autenticado (incluindo itens compartilhados com permissão editor)
 */
export async function handleSyncPush(
  auth: AuthContext,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const mutations = body.mutations;
  if (!Array.isArray(mutations)) {
    return { status: 400, data: { error: 'Formato inválido de mutações.' } };
  }

  if (mutations.length === 0) {
    return { status: 200, data: { appliedCount: 0, skippedCount: 0 } };
  }

  const userId = auth.user.id;
  const now = Date.now();

  const typedMutations = mutations.filter(
    (raw): raw is SyncMutationDTO => Boolean(raw && typeof raw === 'object')
  );

  const needsEnsureSystemLists = typedMutations.some(
    (m) => m.type === 'CREATE_TASK' || m.type === 'CREATE_LIST'
  );
  const statements: D1PreparedStatement[] = needsEnsureSystemLists
    ? [...buildEnsureSystemListsStatements(env.DB, userId, now)]
    : [];

  const needsSharedAccessCheck = typedMutations.some(
    (m) =>
      (m.type === 'CREATE_TASK' && m.task.ownerId && m.task.ownerId !== userId) ||
      (m.type === 'UPDATE_TASK' && m.ownerId && m.ownerId !== userId) ||
      (m.type === 'UPDATE_LIST' && m.ownerId && m.ownerId !== userId)
  );

  const access = needsSharedAccessCheck
    ? await loadEditorAccess(env.DB, userId)
    : null;

  // Coleta IDs de exclusão para consulta em lote (elimina N+1 no D1 ao limpar lixeira/concluídas)
  const deleteTaskIdsSet = new Set<string>();
  const deleteNoteIdsSet = new Set<string>();
  const deleteListIdsSet = new Set<string>();

  for (const mut of typedMutations) {
    if (mut.type === 'DELETE_TASK' && (!mut.ownerId || mut.ownerId === userId)) {
      deleteTaskIdsSet.add(mut.taskId);
    } else if (mut.type === 'DELETE_NOTE') {
      deleteNoteIdsSet.add(mut.noteId);
    } else if (mut.type === 'DELETE_LIST') {
      deleteListIdsSet.add(mut.listId);
    }
  }

  const deleteTaskIds = Array.from(deleteTaskIdsSet);
  const deleteNoteIds = Array.from(deleteNoteIdsSet);
  const deleteListIds = Array.from(deleteListIdsSet);

  const r2KeysToDelete: string[] = [];
  const lookupStatements: Array<{
    kind: 'note' | 'task';
    stmt: D1PreparedStatement;
  }> = [];

  for (const chunk of chunkArray(deleteNoteIds, D1_IN_CHUNK_SIZE)) {
    const placeholders = chunk.map(() => '?').join(', ');
    lookupStatements.push({
      kind: 'note',
      stmt: env.DB.prepare(
        `SELECT file_key, content FROM notes WHERE user_id = ? AND id IN (${placeholders})`
      ).bind(userId, ...chunk),
    });
  }

  for (const chunk of chunkArray(deleteTaskIds, D1_IN_CHUNK_SIZE)) {
    const placeholders = chunk.map(() => '?').join(', ');
    lookupStatements.push({
      kind: 'task',
      stmt: env.DB.prepare(
        `SELECT description FROM tasks WHERE user_id = ? AND id IN (${placeholders})`
      ).bind(userId, ...chunk),
    });
  }

  for (const chunk of chunkArray(deleteListIds, D1_IN_CHUNK_SIZE)) {
    const placeholders = chunk.map(() => '?').join(', ');
    lookupStatements.push({
      kind: 'task',
      stmt: env.DB.prepare(
        `SELECT description FROM tasks WHERE user_id = ? AND list_id IN (${placeholders})`
      ).bind(userId, ...chunk),
    });
  }

  if (lookupStatements.length > 0) {
    const lookupResults = await env.DB.batch(lookupStatements.map((item) => item.stmt));
    for (let i = 0; i < lookupStatements.length; i++) {
      const kind = lookupStatements[i]!.kind;
      const rows = (lookupResults[i]?.results ?? []) as Record<string, unknown>[];
      if (kind === 'note') {
        for (const row of rows) {
          if (typeof row.file_key === 'string' && row.file_key) {
            r2KeysToDelete.push(row.file_key);
          }
          if (typeof row.content === 'string' && row.content) {
            r2KeysToDelete.push(...extractImageR2KeysFromText(row.content));
          }
        }
      } else {
        for (const row of rows) {
          if (typeof row.description === 'string' && row.description) {
            r2KeysToDelete.push(...extractImageR2KeysFromText(row.description));
          }
        }
      }
    }
  }

  // Agrupa exclusões em massa (DELETE_TASK / DELETE_NOTE) em queries IN (...) quando não há recriação posterior no mesmo lote
  const recreatedTaskIds = new Set<string>();
  const recreatedNoteIds = new Set<string>();
  for (const mut of typedMutations) {
    if (mut.type === 'CREATE_TASK') recreatedTaskIds.add(mut.task.id);
    if (mut.type === 'CREATE_NOTE') recreatedNoteIds.add(mut.note.id);
  }

  const bulkDeleteTaskIds = deleteTaskIds.filter((id) => !recreatedTaskIds.has(id));
  const bulkDeleteTaskSet = new Set(bulkDeleteTaskIds);
  const bulkDeleteNoteIds = deleteNoteIds.filter((id) => !recreatedNoteIds.has(id));
  const bulkDeleteNoteSet = new Set(bulkDeleteNoteIds);

  let appliedCount = 0;
  let skippedCount = 0;

  for (const mut of typedMutations) {
    if (
      mut.type === 'DELETE_TASK' &&
      (!mut.ownerId || mut.ownerId === userId) &&
      bulkDeleteTaskSet.has(mut.taskId)
    ) {
      appliedCount += 1;
      continue;
    }
    if (mut.type === 'DELETE_NOTE' && bulkDeleteNoteSet.has(mut.noteId)) {
      appliedCount += 1;
      continue;
    }

    const result = await mutationToStatements(env.DB, userId, mut, access);
    if (result.skipped) {
      skippedCount += 1;
    } else {
      appliedCount += 1;
      statements.push(...result.statements);
    }
  }

  for (const chunk of chunkArray(bulkDeleteTaskIds, D1_IN_CHUNK_SIZE)) {
    const placeholders = chunk.map(() => '?').join(', ');
    statements.push(
      env.DB.prepare(
        `DELETE FROM task_shares WHERE owner_id = ? AND task_id IN (${placeholders})`
      ).bind(userId, ...chunk),
      env.DB.prepare(
        `DELETE FROM tasks WHERE user_id = ? AND id IN (${placeholders})`
      ).bind(userId, ...chunk)
    );
  }

  for (const chunk of chunkArray(bulkDeleteNoteIds, D1_IN_CHUNK_SIZE)) {
    const placeholders = chunk.map(() => '?').join(', ');
    statements.push(
      env.DB.prepare(
        `DELETE FROM notes WHERE user_id = ? AND id IN (${placeholders})`
      ).bind(userId, ...chunk)
    );
  }

  for (const stmtChunk of chunkArray(statements, D1_BATCH_CHUNK_SIZE)) {
    await env.DB.batch(stmtChunk);
  }

  if (r2KeysToDelete.length > 0) {
    await deleteR2FilesSafe(env, r2KeysToDelete);
  }

  return {
    status: 200,
    data: { appliedCount, skippedCount },
  };
}

/**
 * POST /api/sync/purge-trash
 * Remove itens da lixeira com mais de 30 dias do usuário autenticado
 */
export async function handlePurgeTrash(
  auth: AuthContext,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const userId = auth.user.id;
  const cutoffTime = Date.now() - 30 * 24 * 60 * 60 * 1000;

  const [expiredNoteRows, expiredTaskRows] = await env.DB.batch([
    env.DB.prepare(
      'SELECT file_key, content FROM notes WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?'
    ).bind(userId, cutoffTime),
    env.DB.prepare(
      'SELECT description FROM tasks WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?'
    ).bind(userId, cutoffTime),
  ]);

  await env.DB.batch([
    env.DB.prepare(
      'DELETE FROM tasks WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?'
    ).bind(userId, cutoffTime),
    env.DB.prepare(
      'DELETE FROM notes WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?'
    ).bind(userId, cutoffTime),
  ]);

  const expiredKeys: string[] = [];
  for (const r of (expiredNoteRows?.results ?? []) as Array<{
    file_key: string | null;
    content: string | null;
  }>) {
    if (r.file_key) expiredKeys.push(r.file_key);
    if (r.content) expiredKeys.push(...extractImageR2KeysFromText(r.content));
  }
  for (const r of (expiredTaskRows?.results ?? []) as Array<{
    description: string | null;
  }>) {
    if (r.description) expiredKeys.push(...extractImageR2KeysFromText(r.description));
  }
  if (expiredKeys.length > 0) {
    await deleteR2FilesSafe(env, expiredKeys);
  }

  return { status: 200, data: { ok: true } };
}

/**
 * POST /api/sync/empty-trash
 * Esvazia a lixeira do usuário autenticado
 */
export async function handleEmptyTrash(
  auth: AuthContext,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const userId = auth.user.id;
  const target =
    body.target === 'tasks' || body.target === 'notes' ? body.target : 'all';

  const r2KeysToDelete: string[] = [];
  if (target === 'all' || target === 'tasks') {
    const trashedTaskRows = await env.DB.prepare(
      'SELECT description FROM tasks WHERE user_id = ? AND deleted_at IS NOT NULL'
    )
      .bind(userId)
      .all<{ description: string | null }>();
    for (const r of trashedTaskRows.results ?? []) {
      r2KeysToDelete.push(...extractImageR2KeysFromText(r.description));
    }
  }
  if (target === 'all' || target === 'notes') {
    const trashedNoteRows = await env.DB.prepare(
      'SELECT file_key, content FROM notes WHERE user_id = ? AND deleted_at IS NOT NULL'
    )
      .bind(userId)
      .all<{ file_key: string | null; content: string | null }>();
    for (const r of trashedNoteRows.results ?? []) {
      if (r.file_key) r2KeysToDelete.push(r.file_key);
      if (r.content) r2KeysToDelete.push(...extractImageR2KeysFromText(r.content));
    }
  }

  const statements: D1PreparedStatement[] = [];
  if (target === 'all' || target === 'tasks') {
    statements.push(
      env.DB.prepare(
        'DELETE FROM tasks WHERE user_id = ? AND deleted_at IS NOT NULL'
      ).bind(userId)
    );
  }
  if (target === 'all' || target === 'notes') {
    statements.push(
      env.DB.prepare(
        'DELETE FROM notes WHERE user_id = ? AND deleted_at IS NOT NULL'
      ).bind(userId)
    );
  }

  if (statements.length > 0) {
    await env.DB.batch(statements);
  }

  if (r2KeysToDelete.length > 0) {
    await deleteR2FilesSafe(env, r2KeysToDelete);
  }

  return { status: 200, data: { ok: true } };
}
