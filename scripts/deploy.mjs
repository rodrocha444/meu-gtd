#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { bumpVersion } from './bump-version.mjs';

const args = process.argv.slice(2);
const noBump = args.includes('--no-bump');
const bumpType = args.find((arg) => ['patch', 'minor', 'major'].includes(arg)) ?? 'patch';

function runStep(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  return result.status === 0;
}

let bumpResult = null;

if (!noBump) {
  try {
    bumpResult = bumpVersion(bumpType);
    console.log(
      `\n[deploy] Versão incrementada: v${bumpResult.previousVersion} -> v${bumpResult.nextVersion}\n`
    );
  } catch (err) {
    console.error(
      `[deploy] Falha ao incrementar versão: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  }
}

const buildOk = runStep('npm', ['run', 'build']);
if (!buildOk) {
  if (bumpResult) {
    bumpResult.rollback();
    console.error(
      `\n[deploy] Build falhou. Versão revertida para v${bumpResult.previousVersion}.`
    );
  }
  process.exit(1);
}

const deployOk = runStep('npx', ['wrangler', 'deploy']);
if (!deployOk) {
  if (bumpResult) {
    bumpResult.rollback();
    console.error(
      `\n[deploy] Deploy falhou. Versão revertida para v${bumpResult.previousVersion}.`
    );
  }
  process.exit(1);
}

if (bumpResult) {
  console.log(`\n[deploy] Deploy concluído com sucesso na versão v${bumpResult.nextVersion}.`);
}
