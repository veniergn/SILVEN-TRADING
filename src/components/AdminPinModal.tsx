import React, { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { useFund } from '../context/FundContext';

export const AdminPinModal: React.FC = () => {
  const { pinModalOpen, closePinModal, verifyAdminPin } = useFund();
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  useEffect(() => {
    if (!pinModalOpen) {
      setPin('');
      setStatus('idle');
      setErrorMsg(null);
    }
  }, [pinModalOpen]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const t = window.setInterval(() => {
      setLockoutSeconds((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [lockoutSeconds]);

  // Physical keyboard support while modal is open
  useEffect(() => {
    if (!pinModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (status === 'verifying' || status === 'success' || lockoutSeconds > 0) return;
      if (/^\d$/.test(e.key)) {
        setPin((prev) => (prev.length < 4 ? prev + e.key : prev));
        setErrorMsg(null);
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        closePinModal();
      } else if (e.key === 'Enter' && pin.length === 4) {
        void handleSubmit(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!pinModalOpen) return null;

  const appendDigit = (digit: string) => {
    if (status === 'verifying' || status === 'success' || lockoutSeconds > 0) return;
    setErrorMsg(null);
    setPin((prev) => (prev.length < 4 ? prev + digit : prev));
  };

  const handleBackspace = () => {
    if (status === 'verifying' || status === 'success') return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (status === 'verifying' || status === 'success') return;
    setPin('');
    setErrorMsg(null);
  };

  const handleSubmit = async (codeToVerify = pin) => {
    if (codeToVerify.length !== 4 || status === 'verifying' || lockoutSeconds > 0) return;
    setStatus('verifying');
    setErrorMsg(null);
    try {
      await verifyAdminPin(codeToVerify);
      setStatus('success');
    } catch (err) {
      setStatus('error');
      setPin('');
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.status === 429 && err.remainingSeconds) {
          setLockoutSeconds(err.remainingSeconds);
        }
      } else {
        setErrorMsg('No se pudo validar el PIN. Intentá nuevamente.');
      }
      window.setTimeout(() => setStatus('idle'), 450);
    }
  };

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={closePinModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-pin-title"
        className={`w-full max-w-sm bg-light-surface dark:bg-dark-surface rounded-3xl p-6 shadow-2xl border border-light-outline dark:border-dark-outline flex flex-col gap-5 transition-transform ${
          status === 'error' ? 'animate-[pulse_250ms_ease-in-out_2]' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                status === 'success'
                  ? 'bg-brand-green text-on-brand-green'
                  : status === 'error'
                  ? 'bg-negative-bg dark:bg-loss/20 text-loss'
                  : 'bg-brand-dark text-on-brand-dark'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[20px] ${
                  status === 'verifying' ? 'animate-spin' : ''
                }`}
              >
                {status === 'verifying'
                  ? 'progress_activity'
                  : status === 'success'
                  ? 'verified'
                  : 'lock'}
              </span>
            </div>
            <div>
              <h2
                id="admin-pin-title"
                className="text-base font-bold text-light-on-surface dark:text-dark-on-surface"
              >
                Acceso administrativo
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Ingresá tu PIN de 4 dígitos
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePinModal}
            aria-label="Cerrar"
            className="w-10 h-10 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* 4-Digit PIN Indicator */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center justify-center gap-3.5" aria-label="PIN de 4 dígitos">
            {[0, 1, 2, 3].map((idx) => {
              const filled = idx < pin.length;
              return (
                <div
                  key={idx}
                  className={`w-12 h-14 rounded-2xl border-2 flex items-center justify-center transition-all duration-150 ${
                    status === 'success'
                      ? 'border-brand-green bg-positive-bg dark:bg-brand-green/20'
                      : status === 'error'
                      ? 'border-loss bg-negative-bg dark:bg-loss/15'
                      : filled
                      ? 'border-brand-green bg-light-surface-container dark:bg-dark-surface-container scale-105'
                      : 'border-light-outline dark:border-dark-outline bg-light-surface-container/60 dark:bg-dark-surface-container/60'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-full transition-transform duration-150 ${
                      filled
                        ? 'bg-light-primary dark:bg-brand-green scale-100'
                        : 'bg-light-outline dark:bg-dark-outline scale-50 opacity-40'
                    }`}
                  />
                </div>
              );
            })}
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-loss text-center mt-1 px-2" role="alert">
              {errorMsg}
            </p>
          )}
          {lockoutSeconds > 0 && (
            <p className="text-xs font-semibold text-loss tabular-nums">
              Bloqueo temporal activo: {Math.floor(lockoutSeconds / 60)}:
              {String(lockoutSeconds % 60).padStart(2, '0')}
            </p>
          )}
          {status === 'verifying' && (
            <p className="text-xs font-medium text-light-secondary dark:text-dark-secondary">
              Validando credenciales administrativas...
            </p>
          )}
        </div>

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {digits.map((d) => (
            <button
              key={d}
              type="button"
              disabled={status === 'verifying' || lockoutSeconds > 0}
              onClick={() => appendDigit(d)}
              className="h-13 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-outline/60 dark:hover:bg-dark-outline text-lg font-bold text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100 tabular-nums disabled:opacity-40"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={status === 'verifying' || lockoutSeconds > 0}
            onClick={handleClear}
            className="h-13 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant active:scale-95 transition-transform duration-100 disabled:opacity-40"
          >
            Limpiar
          </button>
          <button
            type="button"
            disabled={status === 'verifying' || lockoutSeconds > 0}
            onClick={() => appendDigit('0')}
            className="h-13 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-outline/60 dark:hover:bg-dark-outline text-lg font-bold text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100 tabular-nums disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            disabled={status === 'verifying' || lockoutSeconds > 0}
            onClick={handleBackspace}
            aria-label="Borrar último dígito"
            className="h-13 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-center text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100 disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[20px]">backspace</span>
          </button>
        </div>

        {/* Submit Button */}
        <button
          type="button"
          disabled={pin.length !== 4 || status === 'verifying' || lockoutSeconds > 0}
          onClick={() => void handleSubmit(pin)}
          className="w-full py-3.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold shadow-md active:scale-95 transition-transform duration-100 disabled:opacity-45"
        >
          {status === 'verifying' ? 'Validando...' : 'Ingresar'}
        </button>

        <p className="text-[11px] text-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Cierre automático por seguridad tras 5 minutos de inactividad.
        </p>
      </div>
    </div>
  );
};
