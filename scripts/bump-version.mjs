#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkgPath = path.join(rootDir, 'package.json');
const lockPath = path.join(rootDir, 'package-lock.json');

const VALID_TYPES = new Set(['patch', 'minor', 'major']);

export function computeNextVersion(currentVersion, type = 'patch') {
  if (!VALID_TYPES.has(type)) {
    throw new Error(
      `Tipo de incremento inválido: "${type}". Use "patch", "minor" ou "major".`
    );
  }

  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(String(currentVersion).trim());
  if (!match) {
    throw new Error(`Versão semver inválida no package.json: "${currentVersion}"`);
  }

  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);

  if (type === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (type === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }

  return `${major}.${minor}.${patch}`;
}

export function bumpVersion(type = 'patch') {
  const pkgRaw = readFileSync(pkgPath, 'utf-8');
  const pkg = JSON.parse(pkgRaw);
  const previousVersion = pkg.version ?? '0.0.0';
  const nextVersion = computeNextVersion(previousVersion, type);

  const lockExists = existsSync(lockPath);
  const lockRaw = lockExists ? readFileSync(lockPath, 'utf-8') : null;

  pkg.version = nextVersion;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf-8');

  if (lockRaw !== null) {
    const lock = JSON.parse(lockRaw);
    lock.version = nextVersion;
    if (lock.packages && lock.packages['']) {
      lock.packages[''].version = nextVersion;
    }
    writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf-8');
  }

  return {
    previousVersion,
    nextVersion,
    rollback() {
      writeFileSync(pkgPath, pkgRaw, 'utf-8');
      if (lockRaw !== null) {
        writeFileSync(lockPath, lockRaw, 'utf-8');
      }
    },
  };
}

// Execução direta via CLI: node scripts/bump-version.mjs [patch|minor|major]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const type = process.argv[2] ?? 'patch';
  try {
    const { previousVersion, nextVersion } = bumpVersion(type);
    console.log(`[version] ${previousVersion} -> ${nextVersion}`);
  } catch (err) {
    console.error(`[version] Erro: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
