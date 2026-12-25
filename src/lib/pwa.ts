import { registerSW } from 'virtual:pwa-register';
import { Capacitor } from '@capacitor/core';

export type PwaUpdateCheckStatus =
  | 'updated'
  | 'up-to-date'
  | 'offline'
  | 'unsupported'
  | 'error';

export interface PwaUpdateCheckResult {
  status: PwaUpdateCheckStatus;
  message: string;
}

let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let isReloading = false;

function reloadApp() {
  if (isReloading) return;
  isReloading = true;
  window.location.reload();
}

export function initPwaUpdater(): void {
  if (Capacitor.isNativePlatform()) {
    return;
  }

  updateSWFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSWFn?.(true);
    },
    onOfflineReady() {
      console.info('[PWA] Aplicativo pronto para uso offline.');
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        swRegistration = registration;
        // Checa periodicamente por nova versão (a cada 60s se o app permanecer aberto)
        setInterval(() => {
          void registration.update();
        }, 60 * 1000);
      }
    },
  });

  // No iOS PWA (Home Screen WebClip): checar atualização sempre que o app ganhar foco
  if (typeof document !== 'undefined') {
    const triggerCheck = () => {
      void navigator.serviceWorker?.getRegistration().then((reg) => {
        if (reg) {
          swRegistration = reg;
          void reg.update();
        }
      });
    };

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    });

    window.addEventListener('focus', triggerCheck);
  }
}

function waitForWorkerActivation(
  worker: ServiceWorker,
  timeoutMs = 8000
): Promise<boolean> {
  if (worker.state === 'activated' || worker.state === 'installed') {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      worker.removeEventListener('statechange', onStateChange);
      resolve(false);
    }, timeoutMs);

    const onStateChange = () => {
      if (worker.state === 'installed' || worker.state === 'activated') {
        window.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve(true);
      } else if (worker.state === 'redundant') {
        window.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve(false);
      }
    };

    worker.addEventListener('statechange', onStateChange);
  });
}

async function applyWaitingOrReload(
  reg: ServiceWorkerRegistration
): Promise<void> {
  if (reg.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
  if (updateSWFn) {
    try {
      await updateSWFn(true);
    } catch {
      // Fallback para reload direto abaixo
    }
  }
  window.setTimeout(reloadApp, 800);
}

export async function checkForAppUpdate(): Promise<PwaUpdateCheckResult> {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) {
    return {
      status: 'unsupported',
      message: 'Verificação de atualização PWA indisponível neste ambiente.',
    };
  }

  if (!navigator.onLine) {
    return {
      status: 'offline',
      message: 'Sem conexão com a internet para verificar atualizações.',
    };
  }

  try {
    const reg =
      swRegistration ?? (await navigator.serviceWorker.getRegistration());

    if (!reg) {
      return {
        status: 'unsupported',
        message: 'Service Worker não ativo neste ambiente.',
      };
    }

    swRegistration = reg;

    if (reg.waiting) {
      void applyWaitingOrReload(reg);
      return {
        status: 'updated',
        message: 'Nova versão encontrada! Atualizando aplicativo...',
      };
    }

    let updateFound = false;
    let controllerChanged = false;

    const onUpdateFound = () => {
      updateFound = true;
    };
    const onControllerChange = () => {
      controllerChanged = true;
    };

    reg.addEventListener('updatefound', onUpdateFound);
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      onControllerChange
    );

    try {
      await reg.update();

      if (controllerChanged) {
        window.setTimeout(reloadApp, 400);
        return {
          status: 'updated',
          message: 'Nova versão instalada! Recarregando aplicativo...',
        };
      }

      const incomingWorker = reg.installing ?? reg.waiting;
      if (updateFound || incomingWorker) {
        if (reg.installing) {
          await waitForWorkerActivation(reg.installing);
        }
        void applyWaitingOrReload(reg);
        return {
          status: 'updated',
          message: 'Nova versão encontrada! Atualizando aplicativo...',
        };
      }

      return {
        status: 'up-to-date',
        message: 'Você já está na versão mais recente.',
      };
    } finally {
      reg.removeEventListener('updatefound', onUpdateFound);
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        onControllerChange
      );
    }
  } catch {
    return {
      status: 'error',
      message: 'Não foi possível verificar atualizações agora. Tente novamente.',
    };
  }
}
