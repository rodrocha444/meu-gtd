#!/usr/bin/env node
/**
 * Script de migração Turso -> Cloudflare D1
 *
 * - Conecta ao banco Turso atual usando .env (TURSO_* ou VITE_TURSO_*)
 * - Cria a conta primária vinculada a rodrocha444@gmail.com com senha genérica inicial
 *   (must_change_password = 1, para alterar na página de Configurações dentro do app)
 * - Exporta todas as listas, tarefas, pastas e anotações existentes associando-as ao user_id
 * - Gera migrations/seed-migrated-data.sql pronto para executar via Wrangler D1
 *
 * Uso:
 *   npm run migrate:turso-to-d1
 *   node scripts/migrate-turso-to-d1.mjs --skip-turso   # cria apenas a conta sem ler o Turso
 */

import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { createClient } from '@libsql/client';

const TARGET_EMAIL = 'rodrocha444@gmail.com';
const TARGET_USER_ID = 'usr_rodrocha444';
const PBKDF2_ITERATIONS = 100_000;
const CHUNK_SIZE = 40_000; // Bem abaixo do limite de 100KB de statement SQL no Cloudflare D1
const OUTPUT_FILE = path.resolve(process.cwd(), 'scripts/seed-migrated-data.sql');

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function hashPassword(password) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const encoder = new TextEncoder();
  const baseKey = await webcrypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await webcrypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derivedBits))}`;
}

function emitChunkedTextUpdates(lines, table, column, userId, rowId, textValue) {
  const str = String(textValue ?? '');
  if (str.length <= CHUNK_SIZE) return;
  for (let offset = CHUNK_SIZE; offset < str.length; offset += CHUNK_SIZE) {
    const chunk = str.slice(offset, offset + CHUNK_SIZE);
    lines.push(
      `UPDATE ${table} SET ${column} = ${column} || ${sqlVal(chunk)} WHERE user_id = ${sqlVal(
        userId
      )} AND id = ${sqlVal(rowId)};`
    );
  }
}

function sqlVal(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  const str = String(value);
  return `'${str.replace(/'/g, "''")}'`;
}

function safeTimestamp(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : fallback;
}

async function safeSelectAll(client, sql) {
  try {
    const res = await client.execute(sql);
    return res.rows;
  } catch (err) {
    console.warn(`Aviso ao consultar "${sql}": ${err.message}`);
    return [];
  }
}

async function main() {
  loadDotEnv();

  const skipTurso = process.argv.includes('--skip-turso');
  const initialPassword = process.env.INITIAL_ADMIN_PASSWORD || 'MeuGtd@2026';
  const now = Date.now();
  const passwordHash = await hashPassword(initialPassword);

  let lists = [];
  let tasks = [];
  let noteFolders = [];
  let notes = [];

  if (!skipTurso) {
    const rawUrl =
      process.env.TURSO_DATABASE_URL || process.env.VITE_TURSO_DATABASE_URL || '';
    const authToken =
      process.env.TURSO_AUTH_TOKEN || process.env.VITE_TURSO_AUTH_TOKEN || '';

    if (!rawUrl || !authToken) {
      console.error(
        'Erro: defina TURSO_DATABASE_URL e TURSO_AUTH_TOKEN (ou VITE_TURSO_*) no .env, ou rode com --skip-turso.'
      );
      process.exit(1);
    }

    const url = rawUrl.replace(/^turso:\/\//, 'libsql://');
    console.log(`Conectando ao Turso (${url})...`);
    const client = createClient({ url, authToken });

    lists = await safeSelectAll(client, 'SELECT * FROM lists ORDER BY sort_order ASC');
    tasks = await safeSelectAll(client, 'SELECT * FROM tasks ORDER BY sort_order ASC');
    noteFolders = await safeSelectAll(
      client,
      'SELECT * FROM note_folders ORDER BY sort_order ASC'
    );
    notes = await safeSelectAll(client, 'SELECT * FROM notes ORDER BY sort_order ASC');

    console.log(
      `Exportados do Turso: ${lists.length} listas, ${tasks.length} tarefas, ${noteFolders.length} pastas de notas, ${notes.length} notas.`
    );
  } else {
    console.log('Modo --skip-turso: gerando SQL apenas com a conta inicial e listas GTD.');
  }

  const lines = [];
  lines.push('-- ============================================================================');
  lines.push(`-- Dados migrados do Turso para Cloudflare D1 (${new Date().toISOString()})`);
  lines.push(`-- Conta vinculada: ${TARGET_EMAIL} (id: ${TARGET_USER_ID})`);
  lines.push('-- ============================================================================');
  lines.push('');

  // 1. Usuário principal (preserva o registro se já existir ou cria com senha genérica)
  lines.push(
    `INSERT OR IGNORE INTO users (id, email, password_hash, must_change_password, created_at, updated_at) VALUES (${sqlVal(
      TARGET_USER_ID
    )}, ${sqlVal(TARGET_EMAIL)}, ${sqlVal(passwordHash)}, 1, ${now}, ${now});`
  );
  lines.push('');

  // 2. Garante listas GTD padrão
  const systemLists = [
    { id: 'inbox', name: 'Inbox', color: '#3b82f6', icon: 'inbox', sortOrder: 0 },
    { id: 'next_actions', name: 'Ações Seguintes', color: '#10b981', icon: 'zap', sortOrder: 1 },
    { id: 'someday', name: 'Algum Dia', color: '#8b5cf6', icon: 'sparkles', sortOrder: 2 },
  ];

  const validListIds = new Set(systemLists.map((l) => l.id));

  for (const sys of systemLists) {
    lines.push(
      `INSERT OR IGNORE INTO lists (user_id, id, name, color, icon, is_gtd_system, sort_order, created_at) VALUES (${sqlVal(
        TARGET_USER_ID
      )}, ${sqlVal(sys.id)}, ${sqlVal(sys.name)}, ${sqlVal(sys.color)}, ${sqlVal(
        sys.icon
      )}, 1, ${sys.sortOrder}, ${now});`
    );
  }

  // 3. Listas migradas do Turso
  for (const row of lists) {
    const id = String(row.id ?? '');
    if (!id || id === 'waiting_for') continue;
    validListIds.add(id);
    const createdAt = safeTimestamp(row.created_at, now);
    lines.push(
      `INSERT OR REPLACE INTO lists (user_id, id, name, color, icon, is_gtd_system, sort_order, created_at) VALUES (${sqlVal(
        TARGET_USER_ID
      )}, ${sqlVal(id)}, ${sqlVal(row.name ?? 'Sem nome')}, ${sqlVal(
        row.color ?? '#6366f1'
      )}, ${sqlVal(row.icon ?? 'folder')}, ${row.is_gtd_system ? 1 : 0}, ${
        safeTimestamp(row.sort_order, 0) ?? 0
      }, ${createdAt});`
    );
  }
  lines.push('');

  // 4. Tarefas migradas do Turso
  for (const row of tasks) {
    const id = String(row.id ?? '');
    if (!id) continue;
    let listId = String(row.list_id ?? 'inbox');
    if (listId === 'waiting_for' || !validListIds.has(listId)) {
      listId = 'inbox';
    }
    const createdAt = safeTimestamp(row.created_at, now);
    const updatedAt = safeTimestamp(row.updated_at, createdAt);
    const fullDescription = String(row.description ?? '');
    const initialDescription = fullDescription.slice(0, CHUNK_SIZE);

    lines.push(
      `INSERT OR REPLACE INTO tasks (user_id, id, title, description, status, priority, is_pinned, due_date, recurrence_rule, recurrence_mode, reminders, list_id, parent_task_id, sort_order, created_at, updated_at, completed_at, deleted_at) VALUES (${sqlVal(
        TARGET_USER_ID
      )}, ${sqlVal(id)}, ${sqlVal(row.title ?? '')}, ${sqlVal(
        initialDescription
      )}, ${sqlVal(row.status === 'completed' ? 'completed' : 'pending')}, ${
        Number(row.priority) || 0
      }, ${row.is_pinned ? 1 : 0}, ${sqlVal(
        safeTimestamp(row.due_date, null)
      )}, ${sqlVal(row.recurrence_rule ?? null)}, ${sqlVal(
        row.recurrence_mode === 'after_completion' ? 'after_completion' : 'fixed'
      )}, ${sqlVal(row.reminders ?? null)}, ${sqlVal(listId)}, ${sqlVal(
        row.parent_task_id ?? null
      )}, ${safeTimestamp(row.sort_order, 0) ?? 0}, ${createdAt}, ${updatedAt}, ${sqlVal(
        safeTimestamp(row.completed_at, null)
      )}, ${sqlVal(safeTimestamp(row.deleted_at, null))});`
    );
    emitChunkedTextUpdates(lines, 'tasks', 'description', TARGET_USER_ID, id, fullDescription);
  }
  lines.push('');

  // 5. Pastas de anotações migradas do Turso
  for (const row of noteFolders) {
    const id = String(row.id ?? '');
    if (!id) continue;
    const createdAt = safeTimestamp(row.created_at, now);
    const updatedAt = safeTimestamp(row.updated_at, createdAt);
    lines.push(
      `INSERT OR REPLACE INTO note_folders (user_id, id, name, color, icon, parent_id, sort_order, created_at, updated_at) VALUES (${sqlVal(
        TARGET_USER_ID
      )}, ${sqlVal(id)}, ${sqlVal(row.name ?? 'Pasta')}, ${sqlVal(
        row.color ?? '#8b5cf6'
      )}, ${sqlVal(row.icon ?? 'folder')}, ${sqlVal(
        row.parent_id ?? null
      )}, ${safeTimestamp(row.sort_order, 0) ?? 0}, ${createdAt}, ${updatedAt});`
    );
  }
  lines.push('');

  // 6. Anotações migradas do Turso
  for (const row of notes) {
    const id = String(row.id ?? '');
    if (!id) continue;
    const createdAt = safeTimestamp(row.created_at, now);
    const updatedAt = safeTimestamp(row.updated_at, createdAt);
    const fullContent = String(row.content ?? '');
    const initialContent = fullContent.slice(0, CHUNK_SIZE);
    lines.push(
      `INSERT OR REPLACE INTO notes (user_id, id, title, content, folder_id, is_pinned, color, sort_order, created_at, updated_at, deleted_at) VALUES (${sqlVal(
        TARGET_USER_ID
      )}, ${sqlVal(id)}, ${sqlVal(row.title ?? '')}, ${sqlVal(
        initialContent
      )}, ${sqlVal(row.folder_id ?? null)}, ${row.is_pinned ? 1 : 0}, ${sqlVal(
        row.color ?? null
      )}, ${safeTimestamp(row.sort_order, 0) ?? 0}, ${createdAt}, ${updatedAt}, ${sqlVal(
        safeTimestamp(row.deleted_at, null)
      )});`
    );
    emitChunkedTextUpdates(lines, 'notes', 'content', TARGET_USER_ID, id, fullContent);
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, lines.join('\n') + '\n', 'utf8');

  console.log('\n✅ Arquivo SQL de migração gerado com sucesso:');
  console.log(`   ${OUTPUT_FILE}`);
  console.log('\nCredenciais iniciais vinculadas à sua conta:');
  console.log(`   E-mail: ${TARGET_EMAIL}`);
  console.log(`   Senha temporária: ${initialPassword}`);
  console.log('   (Ao entrar no app, abra Configurações para alterar para sua senha definitiva.)');
  console.log('\nPróximos comandos para importar no Cloudflare D1:');
  console.log('   1. Local:  npx wrangler d1 execute meu-gtd-db --local --file=./scripts/seed-migrated-data.sql');
  console.log('   2. Remoto: npx wrangler d1 execute meu-gtd-db --remote --file=./scripts/seed-migrated-data.sql');
}

main().catch((err) => {
  console.error('Erro na migração:', err);
  process.exit(1);
});
