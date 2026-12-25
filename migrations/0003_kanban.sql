-- ============================================================================
-- Meu GTD — Kanban Support for Projects (Cloudflare D1)
-- ============================================================================

ALTER TABLE lists ADD COLUMN view_mode TEXT NOT NULL DEFAULT 'list';
ALTER TABLE lists ADD COLUMN kanban_columns TEXT;
ALTER TABLE tasks ADD COLUMN kanban_column_id TEXT;
