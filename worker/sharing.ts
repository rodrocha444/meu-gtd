import type {
  AuthContext,
  Env,
  ShareAccessRoleDTO,
  ShareInvitationDTO,
  ShareMemberDTO,
  ShareRoleDTO,
} from './types';
import { normalizeEmail, validateEmail } from './auth';

function sanitizeShareRole(raw: unknown): ShareRoleDTO {
  return raw === 'viewer' ? 'viewer' : 'editor';
}

function generateShareId(): string {
  return `sh-${crypto.randomUUID()}`;
}

export function mapShareMemberRow(row: Record<string, unknown>): ShareMemberDTO {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    email: String(row.email),
    role: row.role === 'viewer' ? 'viewer' : 'editor',
    status: row.status === 'accepted' ? 'accepted' : 'pending',
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

export async function queryPendingInvitations(
  db: D1Database,
  userId: string
): Promise<ShareInvitationDTO[]> {
  const [listInvRes, taskInvRes] = await db.batch([
    db
      .prepare(
        `SELECT ls.id, ls.owner_id, ls.list_id AS target_id, ls.role, ls.created_at,
                u.email AS owner_email, l.name AS title, l.color AS color
         FROM list_shares ls
         INNER JOIN lists l ON l.user_id = ls.owner_id AND l.id = ls.list_id
         INNER JOIN users u ON u.id = ls.owner_id
         WHERE ls.shared_with_user_id = ? AND ls.status = 'pending'
         ORDER BY ls.created_at DESC`
      )
      .bind(userId),
    db
      .prepare(
        `SELECT ts.id, ts.owner_id, ts.task_id AS target_id, ts.role, ts.created_at,
                u.email AS owner_email, t.title AS title
         FROM task_shares ts
         INNER JOIN tasks t ON t.user_id = ts.owner_id AND t.id = ts.task_id
         INNER JOIN users u ON u.id = ts.owner_id
         WHERE ts.shared_with_user_id = ? AND ts.status = 'pending' AND t.deleted_at IS NULL
         ORDER BY ts.created_at DESC`
      )
      .bind(userId),
  ]);

  const listInvitations: ShareInvitationDTO[] = (
    (listInvRes?.results ?? []) as Record<string, unknown>[]
  ).map((row) => ({
    id: String(row.id),
    targetType: 'list',
    targetId: String(row.target_id),
    ownerId: String(row.owner_id),
    ownerEmail: String(row.owner_email),
    title: String(row.title ?? 'Lista'),
    color: row.color ? String(row.color) : '#6366f1',
    role: sanitizeShareRole(row.role),
    createdAt: Number(row.created_at ?? 0),
  }));

  const taskInvitations: ShareInvitationDTO[] = (
    (taskInvRes?.results ?? []) as Record<string, unknown>[]
  ).map((row) => ({
    id: String(row.id),
    targetType: 'task',
    targetId: String(row.target_id),
    ownerId: String(row.owner_id),
    ownerEmail: String(row.owner_email),
    title: String(row.title ?? 'Tarefa'),
    role: sanitizeShareRole(row.role),
    createdAt: Number(row.created_at ?? 0),
  }));

  return [...listInvitations, ...taskInvitations].sort(
    (a, b) => b.createdAt - a.createdAt
  );
}

/**
 * GET /api/shares/invitations
 */
export async function handleGetPendingInvitations(
  auth: AuthContext,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const invitations = await queryPendingInvitations(env.DB, auth.user.id);
  return { status: 200, data: { invitations } };
}

/**
 * POST /api/shares/invitations/:shareId/respond
 */
export async function handleRespondInvitation(
  auth: AuthContext,
  shareId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const targetType = body.type === 'task' ? 'task' : body.type === 'list' ? 'list' : null;
  const action =
    body.action === 'accept' ? 'accept' : body.action === 'decline' ? 'decline' : null;

  if (!targetType || !action) {
    return {
      status: 400,
      data: { error: 'Parâmetros inválidos. Informe type (list|task) e action (accept|decline).' },
    };
  }

  const table = targetType === 'list' ? 'list_shares' : 'task_shares';
  const existing = await env.DB.prepare(
    `SELECT id, status FROM ${table} WHERE id = ? AND shared_with_user_id = ?`
  )
    .bind(shareId, auth.user.id)
    .first<{ id: string; status: string }>();

  if (!existing) {
    return {
      status: 404,
      data: { error: 'Convite não encontrado ou já removido pelo proprietário.' },
    };
  }

  if (action === 'accept') {
    await env.DB.prepare(
      `UPDATE ${table} SET status = 'accepted', updated_at = ? WHERE id = ? AND shared_with_user_id = ?`
    )
      .bind(Date.now(), shareId, auth.user.id)
      .run();
    return { status: 200, data: { ok: true, status: 'accepted' } };
  }

  await env.DB.prepare(
    `DELETE FROM ${table} WHERE id = ? AND shared_with_user_id = ?`
  )
    .bind(shareId, auth.user.id)
    .run();
  return { status: 200, data: { ok: true, status: 'declined' } };
}

/**
 * GET /api/shares/list/:listId?ownerId=...
 */
export async function handleGetListShares(
  auth: AuthContext,
  listId: string,
  ownerIdParam: string | null,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const targetOwnerId = ownerIdParam || auth.user.id;
  let accessRole: ShareAccessRoleDTO = 'owner';

  const listRow = await env.DB.prepare(
    `SELECT l.id, l.name, l.color, l.is_gtd_system, u.email AS owner_email
     FROM lists l
     INNER JOIN users u ON u.id = l.user_id
     WHERE l.user_id = ? AND l.id = ?`
  )
    .bind(targetOwnerId, listId)
    .first<{
      id: string;
      name: string;
      color: string;
      is_gtd_system: number;
      owner_email: string;
    }>();

  if (!listRow) {
    return { status: 404, data: { error: 'Lista não encontrada.' } };
  }

  if (Boolean(listRow.is_gtd_system)) {
    return {
      status: 400,
      data: { error: 'Listas fixas do sistema GTD não podem ser compartilhadas.' },
    };
  }

  if (targetOwnerId !== auth.user.id) {
    const shareRow = await env.DB.prepare(
      `SELECT role FROM list_shares
       WHERE owner_id = ? AND list_id = ? AND shared_with_user_id = ? AND status = 'accepted'`
    )
      .bind(targetOwnerId, listId, auth.user.id)
      .first<{ role: string }>();

    if (!shareRow) {
      return { status: 403, data: { error: 'Você não tem acesso a esta lista.' } };
    }
    accessRole = sanitizeShareRole(shareRow.role);
  }

  const membersRes = await env.DB.prepare(
    `SELECT ls.id, ls.shared_with_user_id AS user_id, u.email, ls.role, ls.status,
            ls.created_at, ls.updated_at
     FROM list_shares ls
     INNER JOIN users u ON u.id = ls.shared_with_user_id
     WHERE ls.owner_id = ? AND ls.list_id = ?
     ORDER BY ls.created_at ASC`
  )
    .bind(targetOwnerId, listId)
    .all();

  const members = ((membersRes?.results ?? []) as Record<string, unknown>[]).map(
    mapShareMemberRow
  );

  return {
    status: 200,
    data: {
      ownerId: targetOwnerId,
      ownerEmail: String(listRow.owner_email),
      accessRole,
      members,
    },
  };
}

/**
 * POST /api/shares/list/:listId
 */
export async function handleCreateListShare(
  auth: AuthContext,
  listId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const email = normalizeEmail(body.email);
  const emailError = validateEmail(email);
  if (emailError) {
    return { status: 400, data: { error: emailError } };
  }

  if (email === auth.user.email.toLowerCase()) {
    return {
      status: 400,
      data: { error: 'Você não pode compartilhar uma lista consigo mesmo.' },
    };
  }

  const role = sanitizeShareRole(body.role);

  const listRow = await env.DB.prepare(
    'SELECT id, is_gtd_system FROM lists WHERE user_id = ? AND id = ?'
  )
    .bind(auth.user.id, listId)
    .first<{ id: string; is_gtd_system: number }>();

  if (!listRow) {
    return {
      status: 404,
      data: { error: 'Lista não encontrada. Sincronize e tente novamente.' },
    };
  }

  if (Boolean(listRow.is_gtd_system)) {
    return {
      status: 400,
      data: { error: 'Listas fixas do sistema GTD não podem ser compartilhadas.' },
    };
  }

  const targetUser = await env.DB.prepare(
    'SELECT id, email FROM users WHERE email = ?'
  )
    .bind(email)
    .first<{ id: string; email: string }>();

  if (!targetUser) {
    return {
      status: 404,
      data: { error: 'Nenhuma conta cadastrada foi encontrada com este e-mail.' },
    };
  }

  const now = Date.now();
  const existing = await env.DB.prepare(
    `SELECT id, status, created_at FROM list_shares
     WHERE owner_id = ? AND list_id = ? AND shared_with_user_id = ?`
  )
    .bind(auth.user.id, listId, targetUser.id)
    .first<{ id: string; status: string; created_at: number }>();

  if (existing) {
    await env.DB.prepare(
      `UPDATE list_shares SET role = ?, updated_at = ? WHERE id = ?`
    )
      .bind(role, now, existing.id)
      .run();

    const member: ShareMemberDTO = {
      id: String(existing.id),
      userId: String(targetUser.id),
      email: String(targetUser.email),
      role,
      status: existing.status === 'accepted' ? 'accepted' : 'pending',
      createdAt: Number(existing.created_at),
      updatedAt: now,
    };

    return { status: 200, data: { member, updated: true } };
  }

  const shareId = generateShareId();
  await env.DB.prepare(
    `INSERT INTO list_shares (
      id, owner_id, list_id, shared_with_user_id, role, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
  )
    .bind(shareId, auth.user.id, listId, targetUser.id, role, now, now)
    .run();

  const member: ShareMemberDTO = {
    id: shareId,
    userId: String(targetUser.id),
    email: String(targetUser.email),
    role,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  return { status: 201, data: { member } };
}

/**
 * PATCH /api/shares/list/:listId/:shareId
 */
export async function handleUpdateListShareRole(
  auth: AuthContext,
  listId: string,
  shareId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const role = sanitizeShareRole(body.role);
  const res = await env.DB.prepare(
    `UPDATE list_shares
     SET role = ?, updated_at = ?
     WHERE id = ? AND owner_id = ? AND list_id = ?`
  )
    .bind(role, Date.now(), shareId, auth.user.id, listId)
    .run();

  if (!res.meta.changes) {
    return { status: 404, data: { error: 'Compartilhamento não encontrado.' } };
  }

  return { status: 200, data: { ok: true, role } };
}

/**
 * DELETE /api/shares/list/:listId/:shareId
 */
export async function handleDeleteListShare(
  auth: AuthContext,
  listId: string,
  shareId: string,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await env.DB.prepare(
    `DELETE FROM list_shares
     WHERE id = ? AND owner_id = ? AND list_id = ?`
  )
    .bind(shareId, auth.user.id, listId)
    .run();

  if (!res.meta.changes) {
    return { status: 404, data: { error: 'Compartilhamento não encontrado.' } };
  }

  return { status: 200, data: { ok: true } };
}

/**
 * POST /api/shares/list/:listId/leave
 */
export async function handleLeaveListShare(
  auth: AuthContext,
  listId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const ownerId = typeof body.ownerId === 'string' ? body.ownerId : '';
  if (!ownerId) {
    return { status: 400, data: { error: 'ownerId é obrigatório.' } };
  }

  await env.DB.prepare(
    `DELETE FROM list_shares
     WHERE owner_id = ? AND list_id = ? AND shared_with_user_id = ?`
  )
    .bind(ownerId, listId, auth.user.id)
    .run();

  return { status: 200, data: { ok: true } };
}

/**
 * GET /api/shares/task/:taskId?ownerId=...
 */
export async function handleGetTaskShares(
  auth: AuthContext,
  taskId: string,
  ownerIdParam: string | null,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const targetOwnerId = ownerIdParam || auth.user.id;
  let accessRole: ShareAccessRoleDTO = 'owner';

  const taskRow = await env.DB.prepare(
    `SELECT t.id, t.title, t.list_id, u.email AS owner_email, l.name AS list_name
     FROM tasks t
     INNER JOIN users u ON u.id = t.user_id
     LEFT JOIN lists l ON l.user_id = t.user_id AND l.id = t.list_id
     WHERE t.user_id = ? AND t.id = ? AND t.deleted_at IS NULL`
  )
    .bind(targetOwnerId, taskId)
    .first<{
      id: string;
      title: string;
      list_id: string;
      owner_email: string;
      list_name: string | null;
    }>();

  if (!taskRow) {
    return { status: 404, data: { error: 'Tarefa não encontrada.' } };
  }

  let inheritedFromList: { listId: string; listName: string } | null = null;

  if (targetOwnerId !== auth.user.id) {
    const [directShare, listShare] = await env.DB.batch([
      env.DB.prepare(
        `SELECT role FROM task_shares
         WHERE owner_id = ? AND task_id = ? AND shared_with_user_id = ? AND status = 'accepted'`
      ).bind(targetOwnerId, taskId, auth.user.id),
      env.DB.prepare(
        `SELECT role FROM list_shares
         WHERE owner_id = ? AND list_id = ? AND shared_with_user_id = ? AND status = 'accepted'`
      ).bind(targetOwnerId, taskRow.list_id, auth.user.id),
    ]);

    const directRow = (directShare?.results?.[0] as { role?: string } | undefined) ?? null;
    const listShareRow = (listShare?.results?.[0] as { role?: string } | undefined) ?? null;

    if (!directRow && !listShareRow) {
      return { status: 403, data: { error: 'Você não tem acesso a esta tarefa.' } };
    }

    if (listShareRow) {
      inheritedFromList = {
        listId: String(taskRow.list_id),
        listName: String(taskRow.list_name ?? 'Projeto'),
      };
    }

    accessRole =
      directRow?.role === 'editor' || listShareRow?.role === 'editor'
        ? 'editor'
        : 'viewer';
  }

  const membersRes = await env.DB.prepare(
    `SELECT ts.id, ts.shared_with_user_id AS user_id, u.email, ts.role, ts.status,
            ts.created_at, ts.updated_at
     FROM task_shares ts
     INNER JOIN users u ON u.id = ts.shared_with_user_id
     WHERE ts.owner_id = ? AND ts.task_id = ?
     ORDER BY ts.created_at ASC`
  )
    .bind(targetOwnerId, taskId)
    .all();

  const members = ((membersRes?.results ?? []) as Record<string, unknown>[]).map(
    mapShareMemberRow
  );

  return {
    status: 200,
    data: {
      ownerId: targetOwnerId,
      ownerEmail: String(taskRow.owner_email),
      accessRole,
      members,
      inheritedFromList,
    },
  };
}

/**
 * POST /api/shares/task/:taskId
 */
export async function handleCreateTaskShare(
  auth: AuthContext,
  taskId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const email = normalizeEmail(body.email);
  const emailError = validateEmail(email);
  if (emailError) {
    return { status: 400, data: { error: emailError } };
  }

  if (email === auth.user.email.toLowerCase()) {
    return {
      status: 400,
      data: { error: 'Você não pode compartilhar uma tarefa consigo mesmo.' },
    };
  }

  const role = sanitizeShareRole(body.role);

  const taskRow = await env.DB.prepare(
    'SELECT id FROM tasks WHERE user_id = ? AND id = ? AND deleted_at IS NULL'
  )
    .bind(auth.user.id, taskId)
    .first<{ id: string }>();

  if (!taskRow) {
    return {
      status: 404,
      data: { error: 'Tarefa não encontrada. Sincronize e tente novamente.' },
    };
  }

  const targetUser = await env.DB.prepare(
    'SELECT id, email FROM users WHERE email = ?'
  )
    .bind(email)
    .first<{ id: string; email: string }>();

  if (!targetUser) {
    return {
      status: 404,
      data: { error: 'Nenhuma conta cadastrada foi encontrada com este e-mail.' },
    };
  }

  const now = Date.now();
  const existing = await env.DB.prepare(
    `SELECT id, status, created_at FROM task_shares
     WHERE owner_id = ? AND task_id = ? AND shared_with_user_id = ?`
  )
    .bind(auth.user.id, taskId, targetUser.id)
    .first<{ id: string; status: string; created_at: number }>();

  if (existing) {
    await env.DB.prepare(
      `UPDATE task_shares SET role = ?, updated_at = ? WHERE id = ?`
    )
      .bind(role, now, existing.id)
      .run();

    const member: ShareMemberDTO = {
      id: String(existing.id),
      userId: String(targetUser.id),
      email: String(targetUser.email),
      role,
      status: existing.status === 'accepted' ? 'accepted' : 'pending',
      createdAt: Number(existing.created_at),
      updatedAt: now,
    };

    return { status: 200, data: { member, updated: true } };
  }

  const shareId = generateShareId();
  await env.DB.prepare(
    `INSERT INTO task_shares (
      id, owner_id, task_id, shared_with_user_id, role, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
  )
    .bind(shareId, auth.user.id, taskId, targetUser.id, role, now, now)
    .run();

  const member: ShareMemberDTO = {
    id: shareId,
    userId: String(targetUser.id),
    email: String(targetUser.email),
    role,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  return { status: 201, data: { member } };
}

/**
 * PATCH /api/shares/task/:taskId/:shareId
 */
export async function handleUpdateTaskShareRole(
  auth: AuthContext,
  taskId: string,
  shareId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const role = sanitizeShareRole(body.role);
  const res = await env.DB.prepare(
    `UPDATE task_shares
     SET role = ?, updated_at = ?
     WHERE id = ? AND owner_id = ? AND task_id = ?`
  )
    .bind(role, Date.now(), shareId, auth.user.id, taskId)
    .run();

  if (!res.meta.changes) {
    return { status: 404, data: { error: 'Compartilhamento não encontrado.' } };
  }

  return { status: 200, data: { ok: true, role } };
}

/**
 * DELETE /api/shares/task/:taskId/:shareId
 */
export async function handleDeleteTaskShare(
  auth: AuthContext,
  taskId: string,
  shareId: string,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await env.DB.prepare(
    `DELETE FROM task_shares
     WHERE id = ? AND owner_id = ? AND task_id = ?`
  )
    .bind(shareId, auth.user.id, taskId)
    .run();

  if (!res.meta.changes) {
    return { status: 404, data: { error: 'Compartilhamento não encontrado.' } };
  }

  return { status: 200, data: { ok: true } };
}

/**
 * POST /api/shares/task/:taskId/leave
 */
export async function handleLeaveTaskShare(
  auth: AuthContext,
  taskId: string,
  body: Record<string, unknown>,
  env: Env
): Promise<{ status: number; data: Record<string, unknown> }> {
  const ownerId = typeof body.ownerId === 'string' ? body.ownerId : '';
  if (!ownerId) {
    return { status: 400, data: { error: 'ownerId é obrigatório.' } };
  }

  await env.DB.prepare(
    `DELETE FROM task_shares
     WHERE owner_id = ? AND task_id = ? AND shared_with_user_id = ?`
  )
    .bind(ownerId, taskId, auth.user.id)
    .run();

  return { status: 200, data: { ok: true } };
}
