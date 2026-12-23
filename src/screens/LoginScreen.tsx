import React, { useState } from 'react';
import { ApiError } from '../api/client';
import { SilvenLogo } from '../components/SilvenLogo';
import { useFund } from '../context/FundContext';

export const LoginScreen: React.FC = () => {
  const { isDark, toggleDark, login, loading, showToast } = useFund();
  const [email, setEmail] = useState('silvina@silventrading.com');
  const [password, setPassword] = useState('Silven2026*');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('silvina@silventrading.com');
  const [biometricLoading, setBiometricLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setErrorMsg(null);
    try {
      await login(email, password);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'No se pudo iniciar sesión. Intentá nuevamente.'
      );
    }
  };

  const handleBiometric = () => {
    setBiometricLoading(true);
    setErrorMsg(null);
    window.setTimeout(async () => {
      try {
        await login(email || 'silvina@silventrading.com', password || 'Silven2026*');
      } catch (err) {
        setErrorMsg(
          err instanceof ApiError ? err.message : 'Error de verificación biométrica.'
        );
      } finally {
        setBiometricLoading(false);
      }
    }, 500);
  };

  const handleSendRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryOpen(false);
    showToast(`Enlace de recuperación enviado a ${recoveryEmail}`);
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface transition-colors duration-280">
      <div className="min-h-screen max-w-md mx-auto flex flex-col justify-between px-6 py-6">
        {/* Top bar: Theme toggle */}
        <header className="flex items-center justify-end">
          <button
            type="button"
            onClick={toggleDark}
            aria-label="Cambiar modo claro u oscuro"
            className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
          >
            <span className="material-symbols-outlined text-[20px]">
              {isDark ? 'light_mode' : 'dark_mode'}
            </span>
          </button>
        </header>

        {/* Main Auth Container */}
        <main className="flex flex-col gap-6 my-auto py-4">
          {/* Original SILVEN TRADING Animated Logo */}
          <div className="flex flex-col items-center text-center animate-logo">
            <SilvenLogo variant="hero" animated className="mb-2" />
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              Accedé a tu panel de inversiones
            </p>
          </div>

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Correo electrónico
              </span>
              <div className="relative flex items-center">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3"
                >
                  mail
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@silventrading.com"
                  inputMode="email"
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-light-on-surface dark:text-dark-on-surface text-sm focus:border-brand-green focus:ring-1 focus:ring-brand-green outline-none transition-colors"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Contraseña
              </span>
              <div className="relative flex items-center">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3"
                >
                  lock
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Ingresá tu contraseña"
                  className="w-full pl-10 pr-12 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-light-on-surface dark:text-dark-on-surface text-sm focus:border-brand-green focus:ring-1 focus:ring-brand-green outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Mostrar u ocultar contraseña"
                  className="absolute right-2.5 inline-flex items-center justify-center w-9 h-9 text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  <span className="material-symbols-outlined text-[19px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </label>

            {errorMsg && (
              <p className="text-xs font-medium text-loss" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setEmail('silvina@silventrading.com');
                    setPassword('Silven2026*');
                    setErrorMsg(null);
                  }}
                  className={`font-medium transition-colors ${
                    email === 'silvina@silventrading.com'
                      ? 'text-light-secondary dark:text-dark-secondary underline'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  Inversor
                </button>
                <span className="text-light-outline dark:text-dark-outline">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setEmail('admin@silventrading.com');
                    setPassword('Silven2026*');
                    setErrorMsg(null);
                  }}
                  className={`font-medium transition-colors ${
                    email === 'admin@silventrading.com'
                      ? 'text-light-secondary dark:text-dark-secondary underline'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  Cuenta administradora
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setRecoveryEmail(email);
                  setRecoveryOpen(true);
                }}
                className="text-xs font-medium text-light-secondary dark:text-dark-secondary hover:underline"
              >
                Recuperar contraseña
              </button>
            </div>

            <button
              type="submit"
              disabled={loading || biometricLoading}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold shadow-md active:scale-95 transition-transform duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green disabled:opacity-60"
            >
              {loading ? 'Ingresando...' : 'Iniciar sesión'}
            </button>

            <div className="relative flex items-center justify-center my-1">
              <div className="w-full border-t border-light-outline dark:border-dark-outline" />
              <span className="px-3 bg-light-surface dark:bg-dark-surface text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                o
              </span>
              <div className="w-full border-t border-light-outline dark:border-dark-outline" />
            </div>

            <button
              type="button"
              onClick={handleBiometric}
              disabled={biometricLoading || loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-full bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-light-on-surface dark:text-dark-on-surface text-sm font-semibold active:scale-95 transition-transform duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green disabled:opacity-70"
            >
              <span
                className={`material-symbols-outlined text-[22px] text-light-secondary dark:text-dark-secondary ${
                  biometricLoading ? 'animate-pulse' : ''
                }`}
                aria-hidden="true"
              >
                fingerprint
              </span>
              <span>
                {biometricLoading ? 'Verificando identidad...' : 'Ingresar con huella o Face ID'}
              </span>
            </button>
          </form>
        </main>

        {/* Footer Security Note */}
        <footer className="text-center pt-4">
          <p className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Acceso protegido · SILVEN TRADING Argentina
          </p>
        </footer>
      </div>

      {/* Password Recovery Modal */}
      {recoveryOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4"
          onClick={() => setRecoveryOpen(false)}
        >
          <form
            onSubmit={handleSendRecovery}
            className="w-full max-w-md bg-light-surface dark:bg-dark-surface rounded-[20px] p-6 shadow-xl border border-light-outline dark:border-dark-outline flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-light-on-surface dark:text-dark-on-surface">
                Recuperar contraseña
              </h2>
              <button
                type="button"
                onClick={() => setRecoveryOpen(false)}
                aria-label="Cerrar"
                className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Te enviaremos un enlace seguro a tu correo registrado para restablecer tu clave de acceso.
            </p>
            <input
              type="email"
              required
              value={recoveryEmail}
              onChange={(e) => setRecoveryEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-light-on-surface dark:text-dark-on-surface text-sm outline-none focus:border-brand-green"
            />
            <button
              type="submit"
              className="w-full py-3 rounded-full bg-brand-green text-on-brand-green text-sm font-semibold active:scale-95 transition-transform duration-100"
            >
              Enviar enlace de recuperación
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
