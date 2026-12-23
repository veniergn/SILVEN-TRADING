import React, { useState } from 'react';
import { ApiError } from '../api/client';
import { SilvenLogo } from '../components/SilvenLogo';
import { useFund } from '../context/FundContext';

export const LoginScreen: React.FC = () => {
  const { isDark, toggleDark, login, loading } = useFund();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setErrorMsg(null);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'No se pudo iniciar sesión. Intentá nuevamente.'
      );
    }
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
                  autoComplete="email"
                  placeholder="tu-correo@dominio.com"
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

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setRecoveryOpen(true)}
                className="text-xs font-medium text-light-secondary dark:text-dark-secondary hover:underline"
              >
                ¿Necesitás restablecer tu acceso?
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold shadow-md active:scale-95 transition-transform duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green disabled:opacity-60"
            >
              {loading ? 'Ingresando...' : 'Iniciar sesión'}
            </button>
          </form>
        </main>

        {/* Footer Security Note */}
        <footer className="text-center pt-4 pb-12 sm:pb-4">
          <p className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Acceso privado cifrado · SILVEN TRADING Argentina
          </p>
        </footer>
      </div>

      {/* Access Assistance Modal (honest administrative reset guidance) */}
      {recoveryOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4"
          onClick={() => setRecoveryOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="recovery-title"
            className="w-full max-w-md bg-light-surface dark:bg-dark-surface rounded-[20px] p-6 shadow-xl border border-light-outline dark:border-dark-outline flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2
                id="recovery-title"
                className="text-base font-bold text-light-on-surface dark:text-dark-on-surface"
              >
                Restablecimiento de acceso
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
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              Por seguridad de los inversores, las cuentas y contraseñas se gestionan de forma privada y verificada. Solicitá el restablecimiento directamente con el área de <strong>Administración de SILVEN TRADING</strong>.
            </p>
            <button
              type="button"
              onClick={() => setRecoveryOpen(false)}
              className="w-full py-3 rounded-full bg-brand-green text-on-brand-green text-sm font-semibold active:scale-95 transition-transform duration-100"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
