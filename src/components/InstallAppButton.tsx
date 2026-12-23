import React, { useEffect, useState } from 'react';
import {
  type BeforeInstallPromptEvent,
  detectPlatform,
  isRunningStandalone,
} from '../utils/pwa';
import { SilvenLogo } from './SilvenLogo';

interface InstallAppButtonProps {
  hasBottomNav: boolean;
  onInstalled?: () => void;
}

export const InstallAppButton: React.FC<InstallAppButtonProps> = ({
  hasBottomNav,
  onInstalled,
}) => {
  const [installed, setInstalled] = useState<boolean>(() => isRunningStandalone());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(false);
  const [installing, setInstalling] = useState<boolean>(false);

  const { platform, isIosSafari } = detectPlatform();

  useEffect(() => {
    if (isRunningStandalone()) {
      setInstalled(true);
      return;
    }

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) setInstalled(true);
    };

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setGuideOpen(false);
      onInstalled?.();
    };

    mediaQuery.addEventListener?.('change', onDisplayModeChange);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      mediaQuery.removeEventListener?.('change', onDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [onInstalled]);

  if (installed) {
    return null;
  }

  const handleClick = async () => {
    if (deferredPrompt) {
      setInstalling(true);
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setInstalled(true);
          setDeferredPrompt(null);
          onInstalled?.();
        }
      } catch {
        setGuideOpen(true);
      } finally {
        setInstalling(false);
      }
      return;
    }

    setGuideOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={installing}
        aria-label="Instalar app SILVEN TRADING"
        style={{
          bottom: hasBottomNav
            ? 'calc(4.85rem + env(safe-area-inset-bottom, 0px))'
            : 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
          right: 'calc(1rem + env(safe-area-inset-right, 0px))',
        }}
        className="fixed z-40 lg:!bottom-6 lg:!right-6 inline-flex items-center gap-2 pl-3.5 pr-4 py-2.5 rounded-full bg-gradient-to-r from-[#1D6BFF] to-[#0052FF] hover:from-[#2974FF] hover:to-[#0A5CFF] text-white text-xs sm:text-sm font-bold tracking-tight border border-white/25 select-none active:scale-95 transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA] focus-visible:ring-offset-2 focus-visible:ring-offset-light-surface dark:focus-visible:ring-offset-dark-surface animate-install-enter animate-install-glow disabled:opacity-75"
      >
        {/* Smartphone + Download Icon */}
        <span className="relative inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/15 shrink-0">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-white"
          >
            <rect
              x="6"
              y="2.5"
              width="12"
              height="19"
              rx="2.5"
              stroke="currentColor"
              strokeWidth="1.9"
            />
            <path
              d="M12 7.5V13.8M12 13.8L9.6 11.4M12 13.8L14.4 11.4"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="12" cy="17.8" r="0.9" fill="currentColor" />
          </svg>
        </span>
        <span className="whitespace-nowrap">{installing ? 'Instalando...' : 'Instalar app'}</span>
      </button>

      {/* Visual Install Instructions Modal (iOS Safari & fallback browsers) */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
          onClick={() => setGuideOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-pwa-title"
            style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}
            className="w-full max-w-md bg-light-surface dark:bg-dark-surface rounded-3xl p-6 shadow-2xl border border-light-outline dark:border-dark-outline flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1D6BFF] dark:text-[#60A5FA]">
                  <span className="material-symbols-outlined text-[16px]">install_mobile</span>
                  Aplicación instalable (PWA)
                </span>
                <h2
                  id="install-pwa-title"
                  className="text-lg font-bold text-light-on-surface dark:text-dark-on-surface"
                >
                  Instalar SILVEN TRADING
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Cerrar instrucciones"
                className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="flex items-center justify-center py-2 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline/70 dark:border-dark-outline/70">
              <SilvenLogo variant="compact" />
            </div>

            {platform === 'ios' ? (
              <div className="flex flex-col gap-3">
                {!isIosSafari && (
                  <div className="p-3 rounded-xl bg-[#1D6BFF]/10 border border-[#1D6BFF]/30 text-xs text-light-on-surface dark:text-dark-on-surface">
                    En iPhone o iPad, abrí este enlace desde <strong>Safari</strong> para instalar la app en tu pantalla de inicio.
                  </div>
                )}

                <ol className="flex flex-col gap-2.5 text-sm">
                  <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                    <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <div className="text-xs sm:text-sm leading-snug">
                      Tocá el botón <strong>Compartir</strong>{' '}
                      <span
                        aria-hidden="true"
                        className="inline-flex items-center justify-center align-middle w-6 h-6 rounded-md bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline mx-0.5"
                      >
                        <span className="material-symbols-outlined text-[16px] text-[#1D6BFF] dark:text-[#60A5FA]">
                          ios_share
                        </span>
                      </span>{' '}
                      en la barra inferior de Safari.
                    </div>
                  </li>

                  <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                    <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <div className="text-xs sm:text-sm leading-snug">
                      Deslizá hacia abajo y seleccioná{' '}
                      <strong>Agregar a pantalla de inicio</strong>{' '}
                      <span
                        aria-hidden="true"
                        className="inline-flex items-center justify-center align-middle w-6 h-6 rounded-md bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline mx-0.5"
                      >
                        <span className="material-symbols-outlined text-[16px]">add_box</span>
                      </span>
                      .
                    </div>
                  </li>

                  <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                    <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <div className="text-xs sm:text-sm leading-snug">
                      Confirmá tocando <strong>Agregar</strong> arriba a la derecha. La app se abrirá en pantalla completa con el ícono oficial de SILVEN.
                    </div>
                  </li>
                </ol>
              </div>
            ) : platform === 'android' ? (
              <ol className="flex flex-col gap-2.5 text-sm">
                <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                  <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="text-xs sm:text-sm leading-snug">
                    Tocá el menú del navegador (<strong>⋮</strong>) arriba a la derecha en Chrome o Edge.
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                  <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="text-xs sm:text-sm leading-snug">
                    Seleccioná <strong>Instalar aplicación</strong> o <strong>Agregar a pantalla principal</strong>.
                  </div>
                </li>
              </ol>
            ) : (
              <ol className="flex flex-col gap-2.5 text-sm">
                <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                  <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div className="text-xs sm:text-sm leading-snug">
                    En Chrome o Edge, hacé clic en el ícono de <strong>Instalar</strong> en el extremo derecho de la barra de direcciones.
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container">
                  <span className="w-7 h-7 rounded-full bg-[#1D6BFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="text-xs sm:text-sm leading-snug">
                    Confirmá <strong>Instalar</strong> para abrir SILVEN TRADING como aplicación independiente en tu computadora.
                  </div>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-3 rounded-full bg-gradient-to-r from-[#1D6BFF] to-[#0052FF] text-white text-sm font-semibold shadow-md active:scale-95 transition-transform"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
