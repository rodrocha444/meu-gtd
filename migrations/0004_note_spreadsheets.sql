-- ============================================================================
-- Meu GTD — Suporte a Planilhas em Anotações (Cloudflare D1)
-- ============================================================================

ALTER TABLE notes ADD COLUMN note_type TEXT NOT NULL DEFAULT 'note';
