#!/usr/bin/env node
// scripts/dev.mjs — Painel unificado de dev: Vite HMR, Worker D1 local, Android e Web com barra de status fixa.
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const AVD_NAME = process.env.AVD_NAME || 'Pixel_10';
const APP_ID = 'com.meugtd.tasks';
const VITE_PORT = Number(process.env.VITE_PORT) || 5173;
const WORKER_PORT = Number(process.env.WORKER_PORT) || 8787;
const LIVE_URL = `http://localhost:${VITE_PORT}`;
const LIVE_CHECK_URL = `http://127.0.0.1:${VITE_PORT}`;
const WORKER_URL = `http://localhost:${WORKER_PORT}`;
const WORKER_CHECK_URL = `http://127.0.0.1:${WORKER_PORT}`;

const IS_TTY = Boolean(process.stdout.isTTY);
const STATUS_HEIGHT = 3;
const USE_PROCESS_GROUP = process.platform !== 'win32';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
  bgBar: '\x1b[48;5;234m',
};

const state = {
  vite: 'starting',
  android: 'off',
  serial: '',
  worker: 'off',
  web: 'off',
  busyLabel: '',
};

let statusEnabled = false;
let lastRows = 0;
let resizeTimer = null;
let renderTimer = null;
let activeRunChild = null;

function formatBadge(label, status) {
  if (status === 'on' || status === 'external') {
    return `${ANSI.green}●${ANSI.reset}${ANSI.bgBar} ${ANSI.bold}${label}${ANSI.reset}${ANSI.bgBar}`;
  }
  if (status === 'starting' || status === 'syncing') {
    return `${ANSI.yellow}◐${ANSI.reset}${ANSI.bgBar} ${label}…`;
  }
  return `${ANSI.gray}○ ${label}${ANSI.reset}${ANSI.bgBar}`;
}

function truncateAnsi(str, maxVisible) {
  let visible = 0;
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (str[i] === '\x1b' && str[i + 1] === '[') {
      let j = i + 2;
      while (j < str.length && (str.charCodeAt(j) < 0x40 || str.charCodeAt(j) > 0x7e)) {
        j++;
      }
      if (j < str.length) {
        out += str.slice(i, j + 1);
        i = j + 1;
        continue;
      }
    }
    if (visible >= maxVisible) break;
    out += str[i];
    visible++;
    i++;
  }
  return out;
}

function renderStatusBar() {
  if (!IS_TTY || !statusEnabled) return;
  const rows = process.stdout.rows || 24;
  const cols = process.stdout.columns || 80;
  if (rows < STATUS_HEIGHT + 3) return;

  const compact = cols < 52;
  const androidLabel = state.serial && !compact ? `Android (${state.serial})` : 'Android';
  const workerLabel =
    state.worker === 'external'
      ? compact
        ? `Wrk :${WORKER_PORT}(ext)`
        : `Worker :${WORKER_PORT} (ext)`
      : compact
        ? `Wrk :${WORKER_PORT}`
        : `Worker :${WORKER_PORT}`;

  const line1 = ` ${formatBadge(`Vite :${VITE_PORT}`, state.vite)}  ${formatBadge(androidLabel, state.android)}`;
  const busyPart = state.busyLabel ? `  ${ANSI.yellow}[${state.busyLabel}]${ANSI.reset}${ANSI.bgBar}` : '';
  const line2 = ` ${formatBadge(workerLabel, state.worker)}  ${formatBadge(`Web :${VITE_PORT}`, state.web)}${busyPart}`;

  const line3 = compact
    ? ` ${ANSI.cyan}[a]${ANSI.reset}${ANSI.bgBar}and ` +
      `${ANSI.cyan}[r]${ANSI.reset}${ANSI.bgBar}app ` +
      `${ANSI.cyan}[s]${ANSI.reset}${ANSI.bgBar}sync ` +
      `${ANSI.cyan}[w]${ANSI.reset}${ANSI.bgBar}web ` +
      `${ANSI.cyan}[q]${ANSI.reset}${ANSI.bgBar}sair`
    : ` ${ANSI.cyan}[a]${ANSI.reset}${ANSI.bgBar} android ` +
      `${ANSI.cyan}[r]${ANSI.reset}${ANSI.bgBar} app ` +
      `${ANSI.cyan}[s]${ANSI.reset}${ANSI.bgBar} sync+apk ` +
      `${ANSI.cyan}[w]${ANSI.reset}${ANSI.bgBar} web+worker ` +
      `${ANSI.cyan}[q]${ANSI.reset}${ANSI.bgBar} sair`;

  const padLine = (s) => `${ANSI.bgBar}${truncateAnsi(s, cols)}\x1b[K${ANSI.reset}`;

  process.stdout.write(
    `\x1b7` +
      `\x1b[${rows - 2};1H\x1b[2K${padLine(line1)}` +
      `\x1b[${rows - 1};1H\x1b[2K${padLine(line2)}` +
      `\x1b[${rows};1H\x1b[2K${padLine(line3)}` +
      `\x1b8`
  );
}

function scheduleStatusRender() {
  if (!IS_TTY || !statusEnabled) return;
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    renderTimer = null;
    renderStatusBar();
  }, 150);
}

function enableScrollRegion(rows) {
  const scrollBottom = rows - STATUS_HEIGHT;
  statusEnabled = true;
  lastRows = rows;
  process.stdout.write(`${'\n'.repeat(STATUS_HEIGHT)}\x1b[1;${scrollBottom}r\x1b[${scrollBottom};1H`);
  renderStatusBar();
}

function clearBarLines(rows) {
  if (rows < STATUS_HEIGHT + 3) return;
  let clear = `\x1b[r`;
  for (let i = STATUS_HEIGHT - 1; i >= 0; i--) {
    clear += `\x1b[${rows - i};1H\x1b[2K`;
  }
  process.stdout.write(clear);
}

function initStatusBar() {
  if (!IS_TTY) return;
  const rows = process.stdout.rows || 24;
  if (rows >= STATUS_HEIGHT + 3) {
    enableScrollRegion(rows);
  }
  process.stdout.on('resize', () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      const r = process.stdout.rows || 24;
      if (statusEnabled && lastRows >= STATUS_HEIGHT + 3) {
        clearBarLines(lastRows);
      }
      if (r >= STATUS_HEIGHT + 3) {
        const scrollBottom = r - STATUS_HEIGHT;
        statusEnabled = true;
        lastRows = r;
        process.stdout.write(`\x1b[1;${scrollBottom}r\x1b[${scrollBottom};1H`);
        renderStatusBar();
      } else {
        statusEnabled = false;
        lastRows = r;
        process.stdout.write(`\x1b[r`);
      }
    }, 80);
  });
}

function teardownStatusBar() {
  if (resizeTimer) {
    clearTimeout(resizeTimer);
    resizeTimer = null;
  }
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  if (!IS_TTY || !statusEnabled) return;
  statusEnabled = false;
  const rows = process.stdout.rows || lastRows || 24;
  let clear = `\x1b[r`;
  for (let i = STATUS_HEIGHT - 1; i >= 0; i--) {
    clear += `\x1b[${rows - i};1H\x1b[2K`;
  }
  clear += `\x1b[${Math.max(1, rows - STATUS_HEIGHT + 1)};1H`;
  process.stdout.write(clear);
}

function log(msg) {
  process.stdout.write(`${msg}\n`);
  scheduleStatusRender();
}

function logError(msg) {
  process.stderr.write(`${msg}\n`);
  scheduleStatusRender();
}

function pipeChildOutput(child, prefix = '') {
  const writeStream = (target, chunk) => {
    // Evita que Vite/Wrangler limpem a tela inteira e apaguem a barra de status fixa.
    const text = chunk.toString().replace(/\x1b\[[23]J|\x1bc/g, '');
    if (!text) return;
    if (!prefix) {
      target.write(text);
    } else {
      const prefixed = text
        .split('\n')
        .map((l, i, arr) => (i === arr.length - 1 && l === '' ? '' : `${prefix}${l}`))
        .join('\n');
      target.write(prefixed);
    }
    scheduleStatusRender();
  };
  child.stdout?.on('data', (c) => writeStream(process.stdout, c));
  child.stderr?.on('data', (c) => writeStream(process.stderr, c));
}

function killChildTree(child) {
  if (!child || !child.pid || child.killed) return;
  if (USE_PROCESS_GROUP) {
    try {
      process.kill(-child.pid, 'SIGTERM');
      return;
    } catch {
      // Fallback para kill direto
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
  }
}

function getOnlineDevices() {
  const out = execFileSync('adb', ['devices'], { encoding: 'utf8' });
  return out
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2 && parts[1] === 'device')
    .map((parts) => parts[0]);
}

async function ensureEmulator() {
  let devices = getOnlineDevices();
  if (devices.length > 0) {
    log(`[dev] Usando dispositivo ativo: ${devices[0]}`);
    state.serial = devices[0];
    renderStatusBar();
    return devices[0];
  }

  log(`[dev] Iniciando emulador ${AVD_NAME}...`);
  const emuArgs = ['-avd', AVD_NAME];
  if (process.env.EMU_GPU) emuArgs.push('-gpu', process.env.EMU_GPU);

  const emu = spawn('emulator', emuArgs, { detached: true, stdio: 'ignore' });
  emu.unref();

  for (let i = 0; i < 120; i++) {
    devices = getOnlineDevices();
    if (devices.length > 0) {
      const serial = devices[0];
      try {
        const booted = execFileSync('adb', ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (booted === '1') {
          log(`[dev] Emulador pronto: ${serial}`);
          state.serial = serial;
          renderStatusBar();
          return serial;
        }
      } catch {
      }
    }
    await delay(1000);
  }

  throw new Error('Timeout aguardando o emulador Android inicializar.');
}

async function isUrlUp(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForUrl(url, label, attempts = 60, intervalMs = 500) {
  for (let i = 0; i < attempts; i++) {
    if (await isUrlUp(url)) return;
    await delay(intervalMs);
  }
  throw new Error(`Timeout aguardando ${label} em ${url}.`);
}

function childEnv(extra = {}) {
  const colorEnv =
    IS_TTY && !process.env.NO_COLOR
      ? {
          FORCE_COLOR: process.env.FORCE_COLOR || '3',
          CLICOLOR_FORCE: process.env.CLICOLOR_FORCE || '1',
        }
      : {};
  return { ...process.env, ...colorEnv, ...extra };
}

function runCmd(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv(env),
      detached: USE_PROCESS_GROUP,
    });
    activeRunChild = child;
    pipeChildOutput(child);
    child.on('exit', (code) => {
      if (activeRunChild === child) activeRunChild = null;
      if (code === 0) resolve();
      else reject(new Error(`${cmd} saiu com código ${code}`));
    });
    child.on('error', (err) => {
      if (activeRunChild === child) activeRunChild = null;
      reject(err);
    });
  });
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.unref();
}

async function main() {
  initStatusBar();

  log('[dev] Subindo Vite...');
  const vite = spawn('npx', ['vite'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: childEnv(),
    detached: USE_PROCESS_GROUP,
  });
  pipeChildOutput(vite);
  const viteDone = new Promise((resolve) => vite.once('exit', resolve));
  vite.on('exit', () => {
    state.vite = 'off';
    renderStatusBar();
  });

  let worker = null;
  let cleaningUp = false;

  const cleanup = (exitCode = 0) => {
    if (cleaningUp) return;
    cleaningUp = true;
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
      }
      process.stdin.pause();
    }
    teardownStatusBar();
    killChildTree(activeRunChild);
    killChildTree(worker);
    killChildTree(vite);
    process.exit(exitCode);
  };
  process.on('SIGINT', () => cleanup(0));
  process.on('SIGTERM', () => cleanup(0));

  const ensureAndroidSerial = async () => {
    if (state.serial) {
      try {
        if (getOnlineDevices().includes(state.serial)) return state.serial;
      } catch {
      }
      state.serial = '';
    }
    state.android = 'starting';
    state.busyLabel = 'iniciando emulador';
    renderStatusBar();
    return ensureEmulator();
  };

  const syncAndRun = async () => {
    try {
      const serial = await ensureAndroidSerial();
      state.android = 'syncing';
      state.busyLabel = 'cap sync+rebuild';
      renderStatusBar();
      log(`[dev] Sincronizando e abrindo app em ${serial} (Live Reload: ${LIVE_URL})...`);
      await runCmd(
        'npx',
        ['cap', 'run', 'android', '--target', serial, '--forwardPorts', `${VITE_PORT}:${VITE_PORT}`],
        { CAP_SERVER_URL: LIVE_URL }
      );
      state.android = 'on';
    } catch (err) {
      state.android = 'off';
      throw err;
    } finally {
      state.busyLabel = '';
      renderStatusBar();
    }
  };

  const restartApp = async () => {
    if (!state.serial) {
      await syncAndRun();
      return;
    }
    state.busyLabel = 'reiniciando app';
    renderStatusBar();
    try {
      log(`[dev] Reiniciando app em ${state.serial}...`);
      execFileSync('adb', ['-s', state.serial, 'reverse', `tcp:${VITE_PORT}`, `tcp:${VITE_PORT}`], { stdio: 'ignore' });
      execFileSync('adb', ['-s', state.serial, 'shell', 'am', 'force-stop', APP_ID], { stdio: 'ignore' });
      execFileSync('adb', ['-s', state.serial, 'shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`], { stdio: 'ignore' });
      state.android = 'on';
    } finally {
      state.busyLabel = '';
      renderStatusBar();
    }
  };

  const openAndroid = async () => {
    if (state.android === 'on' && state.serial) {
      await restartApp();
      return;
    }
    await syncAndRun();
  };

  let workerStartPromise = null;
  const startWorker = async () => {
    if (workerStartPromise) return workerStartPromise;
    if (state.worker !== 'off') return;
    workerStartPromise = (async () => {
      if (await isUrlUp(`${WORKER_CHECK_URL}/api/health`)) {
        state.worker = 'external';
        renderStatusBar();
        log(`[dev] Worker local ativo em ${WORKER_URL}.`);
        return;
      }
      state.worker = 'starting';
      renderStatusBar();
      log(`[dev] Subindo Worker local em ${WORKER_URL}...`);
      worker = spawn('npm', ['run', 'dev:worker'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: childEnv(),
        detached: USE_PROCESS_GROUP,
      });
      pipeChildOutput(worker, `${ANSI.dim}[worker] ${ANSI.reset}`);
      const workerFailure = new Promise((_, reject) => {
        worker.once('error', reject);
        worker.once('exit', (code) => {
          worker = null;
          state.worker = 'off';
          renderStatusBar();
          reject(new Error(`Worker saiu com código ${code}.`));
        });
      });
      await Promise.race([waitForUrl(`${WORKER_CHECK_URL}/api/health`, 'Worker'), workerFailure]);
      state.worker = 'on';
      renderStatusBar();
      log(`[dev] Worker local pronto em ${WORKER_URL}.`);
    })().finally(() => {
      workerStartPromise = null;
    });
    return workerStartPromise;
  };

  const startWebAndWorker = async () => {
    await startWorker();
    log(`[dev] Abrindo Web em ${LIVE_URL}...`);
    openBrowser(LIVE_URL);
    state.web = 'on';
    renderStatusBar();
  };

  // Ativa captura de teclado imediatamente (antes de aguardar Vite/Worker subirem),
  // aceitando tanto raw mode quanto entrada com quebra de linha (comum em teclados mobile/Termius).
  if (process.stdin.isTTY) {
    let busy = false;
    try {
      process.stdin.setRawMode(true);
    } catch {
      // Continua em modo linha caso o PTY não aceite raw mode
    }
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    process.stdin.on('data', async (chunk) => {
      if (chunk.includes('\u0003')) {
        cleanup(0);
        return;
      }
      const key = chunk.trim().toLowerCase();
      if (!key) return;
      const cmd = key[0];

      if (cmd === 'q') {
        cleanup(0);
        return;
      }
      if (busy) {
        log(`[dev] Aguarde: ${state.busyLabel || 'operação em andamento'}...`);
        return;
      }

      if (cmd === 'a') {
        busy = true;
        try {
          await openAndroid();
        } catch (err) {
          logError(`[dev] Erro ao abrir Android: ${err.message}`);
        } finally {
          busy = false;
        }
      } else if (cmd === 'r') {
        busy = true;
        try {
          await restartApp();
        } catch (err) {
          logError(`[dev] Erro ao reiniciar app: ${err.message}`);
        } finally {
          busy = false;
        }
      } else if (cmd === 's') {
        busy = true;
        try {
          await syncAndRun();
        } catch (err) {
          logError(`[dev] Erro ao sincronizar: ${err.message}`);
        } finally {
          busy = false;
        }
      } else if (cmd === 'w') {
        busy = true;
        try {
          await startWebAndWorker();
        } catch (err) {
          logError(`[dev] Erro ao abrir Web/Worker: ${err.message}`);
        } finally {
          busy = false;
        }
      }
    });
  } else if (!IS_TTY) {
    log('[dev] HMR ativo. Pressione Ctrl+C para encerrar.');
  }

  await Promise.race([
    waitForUrl(LIVE_CHECK_URL, 'Vite'),
    viteDone.then((code) => {
      throw new Error(`Vite saiu com código ${code}.`);
    }),
  ]);
  state.vite = 'on';
  renderStatusBar();

  if (await isUrlUp(`${WORKER_CHECK_URL}/api/health`)) {
    state.worker = 'external';
    renderStatusBar();
  }

  try {
    await startWorker();
  } catch (error) {
    logError(`[dev] ${error.message}`);
    cleanup(1);
  }

  const viteExitCode = await viteDone;
  cleanup(viteExitCode ?? 1);
}

main().catch((err) => {
  teardownStatusBar();
  console.error(`[dev] Erro: ${err.message}`);
  process.exit(1);
});
