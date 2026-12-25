-- ============================================================================
-- Meu GTD — Shared Lists & Shared Tasks Schema (Cloudflare D1)
-- ============================================================================

CREATE TABLE IF NOT EXISTS list_shares (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  list_id TEXT NOT NULL,
  shared_with_user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, list_id, shared_with_user_id),
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (shared_with_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, list_id) REFERENCES lists(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_list_shares_owner_list ON list_shares(owner_id, list_id);
CREATE INDEX IF NOT EXISTS idx_list_shares_target_status ON list_shares(shared_with_user_id, status);

CREATE TABLE IF NOT EXISTS task_shares (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  shared_with_user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, task_id, shared_with_user_id),
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (shared_with_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_shares_owner_task ON task_shares(owner_id, task_id);
CREATE INDEX IF NOT EXISTS idx_task_shares_target_status ON task_shares(shared_with_user_id, status);
