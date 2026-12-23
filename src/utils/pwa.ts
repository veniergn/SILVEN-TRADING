export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export type DevicePlatform = 'ios' | 'android' | 'desktop';

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    nav.standalone === true
  );
}

export function detectPlatform(): { platform: DevicePlatform; isIosSafari: boolean } {
  if (typeof navigator === 'undefined') {
    return { platform: 'desktop', isIosSafari: false };
  }
  const ua = navigator.userAgent || '';
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isIos = /iPad|iPhone|iPod/i.test(ua) || isIpadOs;
  if (isIos) {
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
    return { platform: 'ios', isIosSafari: isSafari };
  }
  if (/Android/i.test(ua)) {
    return { platform: 'android', isIosSafari: false };
  }
  return { platform: 'desktop', isIosSafari: false };
}

export function registerServiceWorker(
  onUpdateReady: (registration: ServiceWorkerRegistration) => void
): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  let refreshing = false;
  const onControllerChange = () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

      if (reg.waiting && navigator.serviceWorker.controller) {
        onUpdateReady(reg);
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            onUpdateReady(reg);
          }
        });
      });

      // Check for updates periodically when the tab becomes visible
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          reg.update().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
    } catch {
      // Service Worker unavailable (e.g. non-secure context or restricted environment)
    }
  };

  if (document.readyState === 'complete') {
    void register();
  } else {
    window.addEventListener('load', () => void register(), { once: true });
  }

  return () => {
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
  };
}

export function applyServiceWorkerUpdate(registration: ServiceWorkerRegistration | null): void {
  if (!registration) {
    window.location.reload();
    return;
  }
  if (registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  } else {
    window.location.reload();
  }
}
