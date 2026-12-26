-- ============================================================================
-- Meu GTD — Suporte a Arquivos PDF em Anotações (Cloudflare D1 + R2)
-- ============================================================================

ALTER TABLE notes ADD COLUMN file_key TEXT;
ALTER TABLE notes ADD COLUMN file_name TEXT;
ALTER TABLE notes ADD COLUMN file_size INTEGER;
ALTER TABLE notes ADD COLUMN mime_type TEXT;
