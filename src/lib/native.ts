import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Keyboard } from '@capacitor/keyboard';
import { StatusBar, Style } from '@capacitor/status-bar';

// Marcação de plataforma síncrona
if (typeof document !== 'undefined') {
  const platform = Capacitor.getPlatform();
  const isNative = Capacitor.isNativePlatform();
  document.documentElement.classList.add(`platform-${platform}`);
  if (isNative) {
    document.documentElement.classList.add('is-native');
  } else {
    document.documentElement.classList.add('is-pwa');
  }
}

/**
 * Ponte de Feedback Físico (Haptics), StatusBar e Teclado Nativo
 */
export const NativeBridge = {
  isNative: (): boolean => Capacitor.isNativePlatform(),

  /**
   * Haptic ao concluir tarefa (ImpactStyle.Medium conforme especificação)
   */
  async hapticTaskComplete(): Promise<void> {
    try {
      if (Capacitor.isNativePlatform()) {
        await Haptics.impact({ style: ImpactStyle.Medium });
      } else if ('vibrate' in navigator) {
        navigator.vibrate(18);
      }
    } catch {
      // Ignora silenciosamente em dispositivos sem motor háptico
    }
  },

  /**
   * Haptic de impacto médio (ex: exclusão confirmada ou descarte)
   */
  async hapticMediumImpact(): Promise<void> {
    try {
      if (Capacitor.isNativePlatform()) {
        await Haptics.impact({ style: ImpactStyle.Medium });
      } else if ('vibrate' in navigator) {
        navigator.vibrate(18);
      }
    } catch {
      // No-op
    }
  },

  /**
   * Haptic leve ao mudar prioridade, alternar abas ou atingir limiar de swipe
   */
  async hapticLightImpact(): Promise<void> {
    try {
      if (Capacitor.isNativePlatform()) {
        await Haptics.impact({ style: ImpactStyle.Light });
      } else if ('vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // No-op
    }
  },

  /**
   * Haptic de ação de swipe confirmada ou triagem GTD
   */
  async hapticSwipeAction(): Promise<void> {
    try {
      if (Capacitor.isNativePlatform()) {
        await Haptics.notification({ type: NotificationType.Success });
      } else if ('vibrate' in navigator) {
        navigator.vibrate([12, 25, 15]);
      }
    } catch {
      // No-op
    }
  },

  /**
   * Haptic de erro/falha em operações de banco de dados ou rede
   */
  async hapticError(): Promise<void> {
    try {
      if (Capacitor.isNativePlatform()) {
        await Haptics.notification({ type: NotificationType.Error });
      } else if ('vibrate' in navigator) {
        navigator.vibrate([30, 50, 30]);
      }
    } catch {
      // No-op
    }
  },

  /**
   * Sincroniza a StatusBar nativa com o tema (Dark / Light)
   */
  async syncStatusBarTheme(theme: 'dark' | 'light'): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await StatusBar.setStyle({
        style: theme === 'dark' ? Style.Dark : Style.Light,
      });
      if (Capacitor.getPlatform() === 'android') {
        await StatusBar.setBackgroundColor({
          color: theme === 'dark' ? '#09090b' : '#ffffff',
        });
      }
    } catch {
      // No-op
    }
  },

  /**
   * Registra listeners do @capacitor/keyboard e VisualViewport para gerenciar o estado
   * do teclado e manter a área útil da aplicação perfeitamente sincronizada,
   * bloqueando o panning indevido do WebKit no iOS PWA Standalone.
   */
  async registerKeyboardListeners(): Promise<() => void> {
    const VIEWPORT_CONTENT_DEFAULT =
      'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';

    // Corrige bug do WebKit (iOS Safari / PWA / WKWebView) em que a escala do viewport
    // fica presa > 1 após girar de paisagem para retrato
    const resetViewportScaleIfNeeded = () => {
      const vv = window.visualViewport;
      if (!vv || Math.abs(vv.scale - 1) <= 0.01) return;

      const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
      if (!meta) return;

      const baseContent = meta.getAttribute('content') || VIEWPORT_CONTENT_DEFAULT;
      // Altera levemente e restaura no próximo frame para forçar o WebKit a recalcular scale=1
      meta.setAttribute(
        'content',
        baseContent.replace(/maximum-scale=[^,\s]+/, 'maximum-scale=1.0001')
      );
      requestAnimationFrame(() => {
        meta.setAttribute('content', baseContent);
        window.scrollTo(0, 0);
      });
    };

    if (!Capacitor.isNativePlatform()) {
      // Fallback seguro com VisualViewport API para browsers móveis e PWAs (iOS Safari / PWA / Android)
      const vv = window.visualViewport;
      if (!vv) return () => {};

      const pendingTimers = new Set<number>();
      let lastOrientation =
        window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
      let baselineHeight = Math.max(
        window.innerHeight,
        document.documentElement.clientHeight,
        vv.height
      );

      const clearPendingTimers = () => {
        pendingTimers.forEach((id) => window.clearTimeout(id));
        pendingTimers.clear();
      };

      const scheduleTimer = (fn: () => void, delayMs: number) => {
        const id = window.setTimeout(() => {
          pendingTimers.delete(id);
          fn();
        }, delayMs);
        pendingTimers.add(id);
      };

      // Trava o scroll da janela em (0, 0) para anular o auto-scroll errático do WebKit no iOS PWA
      const resetWindowScroll = () => {
        if (window.scrollY !== 0 || window.scrollX !== 0) {
          window.scrollTo(0, 0);
        }
        if (document.documentElement.scrollTop !== 0) {
          document.documentElement.scrollTop = 0;
        }
        if (document.body.scrollTop !== 0) {
          document.body.scrollTop = 0;
        }
      };

      const isEditableElement = (el: Element | null): boolean => {
        if (!el) return false;
        const tag = el.tagName;
        return (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          Boolean((el as HTMLElement).isContentEditable)
        );
      };

      const updateOffset = () => {
        const currentOrientation =
          window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
        const layoutHeight = Math.max(
          window.innerHeight,
          document.documentElement.clientHeight
        );

        if (currentOrientation !== lastOrientation) {
          lastOrientation = currentOrientation;
          baselineHeight = Math.max(layoutHeight, vv.height);
        }

        const isInputFocused = isEditableElement(document.activeElement);

        if (!isInputFocused && vv.height >= layoutHeight - 50) {
          baselineHeight = Math.max(layoutHeight, vv.height);
        } else if (layoutHeight > baselineHeight) {
          baselineHeight = layoutHeight;
        }

        const referenceHeight = Math.max(layoutHeight, baselineHeight);
        const diffFromLayout = Math.max(0, layoutHeight - vv.height);
        const diffFromBaseline = Math.max(0, referenceHeight - vv.height);
        const keyboardHeight = Math.round(
          Math.max(diffFromLayout, diffFromBaseline)
        );

        // O teclado está aberto se o viewport útil reduziu > 120px em relação ao layout/baseline
        // ou > 50px com um campo editável em foco
        const isKeyboardOpen =
          keyboardHeight > 120 || (isInputFocused && keyboardHeight > 50);

        resetWindowScroll();

        if (isKeyboardOpen) {
          const visibleHeight = Math.max(0, Math.round(vv.height));
          const offsetTop = Math.max(0, Math.round(vv.offsetTop || 0));

          document.body.classList.add('keyboard-open');
          document.documentElement.style.setProperty(
            '--app-height',
            `${visibleHeight}px`
          );
          document.documentElement.style.setProperty(
            '--app-translate-y',
            `${offsetTop}px`
          );
          document.documentElement.style.setProperty(
            '--keyboard-height',
            `${keyboardHeight}px`
          );
        } else {
          document.body.classList.remove('keyboard-open');
          document.documentElement.style.setProperty('--app-height', '100%');
          document.documentElement.style.setProperty('--app-translate-y', '0px');
          document.documentElement.style.setProperty('--keyboard-height', '0px');
        }
      };

      const handleFocusIn = (e: FocusEvent) => {
        if (isEditableElement(e.target as Element | null)) {
          clearPendingTimers();
          // Revalida ao longo da animação do teclado iOS (~300ms) para garantir
          // que vv.height e vv.offsetTop finais sejam aplicados mesmo se o WebKit omitir um resize
          requestAnimationFrame(updateOffset);
          scheduleTimer(updateOffset, 60);
          scheduleTimer(updateOffset, 180);
          scheduleTimer(updateOffset, 350);
          scheduleTimer(updateOffset, 550);
        }
      };

      const handleBlur = () => {
        clearPendingTimers();
        // Aguarda a sincronização do visualViewport ou eventual troca de foco
        scheduleTimer(updateOffset, 100);
        scheduleTimer(updateOffset, 300);
      };

      const handleOrientationChange = () => {
        clearPendingTimers();
        const syncAfterRotation = () => {
          resetViewportScaleIfNeeded();
          baselineHeight = Math.max(
            window.innerHeight,
            document.documentElement.clientHeight,
            vv.height
          );
          updateOffset();
        };
        scheduleTimer(syncAfterRotation, 60);
        scheduleTimer(syncAfterRotation, 220);
        scheduleTimer(syncAfterRotation, 420);
      };

      const handleVisibilityOrResume = () => {
        if (document.visibilityState === 'visible') {
          resetWindowScroll();
          requestAnimationFrame(updateOffset);
        }
      };

      // Inicializa a altura do viewport e scroll
      updateOffset();

      vv.addEventListener('resize', updateOffset);
      vv.addEventListener('scroll', updateOffset);
      window.addEventListener('resize', updateOffset);
      window.addEventListener('scroll', updateOffset, { passive: true });
      window.addEventListener('pageshow', updateOffset);
      window.addEventListener('orientationchange', handleOrientationChange);
      window.screen?.orientation?.addEventListener?.('change', handleOrientationChange);
      document.addEventListener('visibilitychange', handleVisibilityOrResume);
      document.addEventListener('focusin', handleFocusIn, true);
      window.addEventListener('blur', handleBlur, true);
      document.addEventListener('focusout', handleBlur);

      return () => {
        clearPendingTimers();
        vv.removeEventListener('resize', updateOffset);
        vv.removeEventListener('scroll', updateOffset);
        window.removeEventListener('resize', updateOffset);
        window.removeEventListener('scroll', updateOffset);
        window.removeEventListener('pageshow', updateOffset);
        window.removeEventListener('orientationchange', handleOrientationChange);
        window.screen?.orientation?.removeEventListener?.('change', handleOrientationChange);
        document.removeEventListener('visibilitychange', handleVisibilityOrResume);
        document.removeEventListener('focusin', handleFocusIn, true);
        window.removeEventListener('blur', handleBlur, true);
        document.removeEventListener('focusout', handleBlur);
      };
    }

    const applyNativeKeyboardHeight = (keyboardHeight: number) => {
      document.body.classList.add('keyboard-open');
      document.documentElement.style.setProperty(
        '--keyboard-height',
        `${keyboardHeight}px`
      );
      document.documentElement.style.setProperty(
        '--app-height',
        `calc(100% - ${keyboardHeight}px)`
      );
      document.documentElement.style.setProperty('--app-translate-y', '0px');
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const resetNativeKeyboardHeight = () => {
      document.body.classList.remove('keyboard-open');
      document.documentElement.style.setProperty('--keyboard-height', '0px');
      document.documentElement.style.setProperty('--app-height', '100%');
      document.documentElement.style.setProperty('--app-translate-y', '0px');
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const nativeRotationTimers = new Set<number>();
    const handleNativeOrientationChange = () => {
      nativeRotationTimers.forEach((id) => window.clearTimeout(id));
      nativeRotationTimers.clear();
      [60, 220, 420].forEach((delay) => {
        const id = window.setTimeout(() => {
          nativeRotationTimers.delete(id);
          resetViewportScaleIfNeeded();
          if (window.scrollY !== 0 || window.scrollX !== 0) {
            window.scrollTo(0, 0);
          }
        }, delay);
        nativeRotationTimers.add(id);
      });
    };

    window.addEventListener('orientationchange', handleNativeOrientationChange);
    window.screen?.orientation?.addEventListener?.(
      'change',
      handleNativeOrientationChange
    );

    const willShowSub = await Keyboard.addListener('keyboardWillShow', (info) => {
      applyNativeKeyboardHeight(info.keyboardHeight);
    });
    const didShowSub = await Keyboard.addListener('keyboardDidShow', (info) => {
      applyNativeKeyboardHeight(info.keyboardHeight);
    });
    const willHideSub = await Keyboard.addListener(
      'keyboardWillHide',
      resetNativeKeyboardHeight
    );
    const didHideSub = await Keyboard.addListener(
      'keyboardDidHide',
      resetNativeKeyboardHeight
    );

    return () => {
      nativeRotationTimers.forEach((id) => window.clearTimeout(id));
      nativeRotationTimers.clear();
      window.removeEventListener('orientationchange', handleNativeOrientationChange);
      window.screen?.orientation?.removeEventListener?.(
        'change',
        handleNativeOrientationChange
      );
      void willShowSub.remove();
      void didShowSub.remove();
      void willHideSub.remove();
      void didHideSub.remove();
    };
  },
};
