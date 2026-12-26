import {
  sqliteTable,
  text,
  integer,
  index,
  primaryKey,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { relations, sql } from 'drizzle-orm';

/**
 * Tipos de domínio estritos para Status e Prioridade (TickTick + GTD)
 */
export type TaskStatus = 'pending' | 'completed';
export type TaskPriority = 0 | 1 | 2 | 3; // 0: None, 1: Low, 2: Medium, 3: High
export type RecurrenceMode = 'fixed' | 'after_completion';
export type ProjectViewMode = 'list' | 'kanban';
export type NoteType = 'note' | 'spreadsheet' | 'pdf';
export type ShareRole = 'editor' | 'viewer';
export type ShareAccessRole = 'owner' | ShareRole;
export type ShareStatus = 'pending' | 'accepted';
export type ShareTargetType = 'list' | 'task';

/**
 * 0. TABELA DE USUÁRIOS E SESSÕES (Autenticação Multi-Usuário — Cloudflare D1)
 */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    mustChangePassword: integer('must_change_password', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index('idx_users_email').on(table.email)]
);

export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index('idx_sessions_user_id').on(table.userId),
    index('idx_sessions_expires_at').on(table.expiresAt),
  ]
);

/**
 * 1. TABELA DE LISTAS (GTD System Lists + Projetos Customizados por usuário)
 */
export const lists = sqliteTable(
  'lists',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#6366f1'),
    icon: text('icon').notNull().default('inbox'),
    isGtdSystem: integer('is_gtd_system', { mode: 'boolean' })
      .notNull()
      .default(false),
    viewMode: text('view_mode', { enum: ['list', 'kanban'] })
      .$type<ProjectViewMode>()
      .notNull()
      .default('list'),
    kanbanColumns: text('kanban_columns'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_lists_user_sort').on(table.userId, table.sortOrder),
  ]
);

/**
 * 2. TABELA DE TAREFAS (Suporte a hierarquia de subtarefas, recorrência RRule + Modo e GTD)
 */
export const tasks = sqliteTable(
  'tasks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''), // Markdown
    status: text('status', { enum: ['pending', 'completed'] })
      .$type<TaskStatus>()
      .notNull()
      .default('pending'),
    priority: integer('priority')
      .$type<TaskPriority>()
      .notNull()
      .default(0),
    isPinned: integer('is_pinned', { mode: 'boolean' })
      .notNull()
      .default(false),
    dueDate: integer('due_date', { mode: 'timestamp_ms' }),
    recurrenceRule: text('recurrence_rule'),
    recurrenceMode: text('recurrence_mode', {
      enum: ['fixed', 'after_completion'],
    })
      .$type<RecurrenceMode>()
      .notNull()
      .default('fixed'),
    reminders: text('reminders'),
    listId: text('list_id').notNull(),
    kanbanColumnId: text('kanban_column_id'),
    parentTaskId: text('parent_task_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_tasks_user_list_status').on(table.userId, table.listId, table.status),
    index('idx_tasks_user_due_date').on(table.userId, table.dueDate),
    index('idx_tasks_user_parent').on(table.userId, table.parentTaskId),
    index('idx_tasks_user_priority').on(table.userId, table.priority),
    index('idx_tasks_user_deleted_at').on(table.userId, table.deletedAt),
  ]
);

/**
 * 3. TABELA DE PASTAS DE ANOTAÇÕES (Note Folders)
 */
export const noteFolders = sqliteTable(
  'note_folders',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#8b5cf6'),
    icon: text('icon').notNull().default('folder'),
    parentId: text('parent_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_note_folders_user_sort').on(table.userId, table.sortOrder),
    index('idx_note_folders_user_parent').on(table.userId, table.parentId),
  ]
);

/**
 * 4. TABELA DE ANOTAÇÕES / RASCUNHOS (Notes)
 */
export const notes = sqliteTable(
  'notes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull().default(''),
    noteType: text('note_type', { enum: ['note', 'spreadsheet', 'pdf'] })
      .$type<NoteType>()
      .notNull()
      .default('note'),
    fileKey: text('file_key'),
    fileName: text('file_name'),
    fileSize: integer('file_size'),
    mimeType: text('mime_type'),
    folderId: text('folder_id'),
    isPinned: integer('is_pinned', { mode: 'boolean' })
      .notNull()
      .default(false),
    color: text('color'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_notes_user_folder').on(table.userId, table.folderId),
    index('idx_notes_user_updated').on(table.userId, table.updatedAt),
    index('idx_notes_user_pinned').on(table.userId, table.isPinned),
    index('idx_notes_user_deleted_at').on(table.userId, table.deletedAt),
  ]
);

/**
 * 5. TABELA DE COMPARTILHAMENTO DE LISTAS / PROJETOS (List Shares)
 */
export const listShares = sqliteTable(
  'list_shares',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    listId: text('list_id').notNull(),
    sharedWithUserId: text('shared_with_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['editor', 'viewer'] })
      .$type<ShareRole>()
      .notNull()
      .default('editor'),
    status: text('status', { enum: ['pending', 'accepted'] })
      .$type<ShareStatus>()
      .notNull()
      .default('pending'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    uniqueIndex('uq_list_shares_owner_list_target').on(
      table.ownerId,
      table.listId,
      table.sharedWithUserId
    ),
    index('idx_list_shares_owner_list').on(table.ownerId, table.listId),
    index('idx_list_shares_target_status').on(
      table.sharedWithUserId,
      table.status
    ),
  ]
);

/**
 * 6. TABELA DE COMPARTILHAMENTO DE TAREFAS INDIVIDUAIS (Task Shares)
 */
export const taskShares = sqliteTable(
  'task_shares',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    taskId: text('task_id').notNull(),
    sharedWithUserId: text('shared_with_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['editor', 'viewer'] })
      .$type<ShareRole>()
      .notNull()
      .default('editor'),
    status: text('status', { enum: ['pending', 'accepted'] })
      .$type<ShareStatus>()
      .notNull()
      .default('pending'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    uniqueIndex('uq_task_shares_owner_task_target').on(
      table.ownerId,
      table.taskId,
      table.sharedWithUserId
    ),
    index('idx_task_shares_owner_task').on(table.ownerId, table.taskId),
    index('idx_task_shares_target_status').on(
      table.sharedWithUserId,
      table.status
    ),
  ]
);

/**
 * RELAÇÕES DO DRIZZLE ORM
 */
export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  lists: many(lists),
  tasks: many(tasks),
  noteFolders: many(noteFolders),
  notes: many(notes),
}));

export const listsRelations = relations(lists, ({ one }) => ({
  user: one(users, {
    fields: [lists.userId],
    references: [users.id],
  }),
}));

export const tasksRelations = relations(tasks, ({ one }) => ({
  user: one(users, {
    fields: [tasks.userId],
    references: [users.id],
  }),
}));

export const noteFoldersRelations = relations(noteFolders, ({ one }) => ({
  user: one(users, {
    fields: [noteFolders.userId],
    references: [users.id],
  }),
}));

export const notesRelations = relations(notes, ({ one }) => ({
  user: one(users, {
    fields: [notes.userId],
    references: [users.id],
  }),
}));

export type UserRecord = typeof users.$inferSelect;
export type NewUserRecord = typeof users.$inferInsert;
export type ListRecord = typeof lists.$inferSelect;
export type NewListRecord = typeof lists.$inferInsert;
export type TaskRecord = typeof tasks.$inferSelect;
export type NewTaskRecord = typeof tasks.$inferInsert;
export type NoteFolderRecord = typeof noteFolders.$inferSelect;
export type NewNoteFolderRecord = typeof noteFolders.$inferInsert;
export type NoteRecord = typeof notes.$inferSelect;
export type NewNoteRecord = typeof notes.$inferInsert;
export type ListShareRecord = typeof listShares.$inferSelect;
export type NewListShareRecord = typeof listShares.$inferInsert;
export type TaskShareRecord = typeof taskShares.$inferSelect;
export type NewTaskShareRecord = typeof taskShares.$inferInsert;
