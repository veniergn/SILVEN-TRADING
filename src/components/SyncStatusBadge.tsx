import React from 'react';
import { useFund } from '../context/FundContext';
import { formatDateTimeAR } from '../utils/formatters';

interface SyncStatusBadgeProps {
  compact?: boolean;
  showDesktopRefresh?: boolean;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({
  compact = false,
  showDesktopRefresh = true,
}) => {
  const { syncStatus, lastSyncedAtUTC, isStaleOffline, manualRefresh } = useFund();

  const statusMeta =
    syncStatus === 'syncing'
      ? {
          dotClass: 'bg-amber-400 animate-pulse',
          label: 'Sincronizando',
          textClass: 'text-amber-600 dark:text-amber-300',
          ringClass: 'border-amber-400/35 bg-amber-500/10',
        }
      : syncStatus === 'offline'
      ? {
          dotClass: 'bg-brand-red',
          label: 'Sin conexión',
          textClass: 'text-loss',
          ringClass: 'border-loss/35 bg-negative-bg/80 dark:bg-loss/15',
        }
      : {
          dotClass: 'bg-brand-green',
          label: 'Sincronizado',
          textClass: 'text-light-secondary dark:text-dark-secondary',
          ringClass: 'border-brand-green/30 bg-positive-bg/70 dark:bg-brand-green/10',
        };

  const formattedTime = lastSyncedAtUTC ? formatDateTimeAR(lastSyncedAtUTC) : 'Pendiente';

  return (
    <div className="inline-flex items-center gap-2">
      <div
        role="status"
        aria-live="polite"
        title={
          isStaleOffline
            ? `Sin conexión · Última actualización exitosa (AR): ${formattedTime}`
            : `Estado: ${statusMeta.label} · Última actualización (AR): ${formattedTime}`
        }
        className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${statusMeta.ringClass}`}
      >
        <span className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dotClass}`} aria-hidden="true" />
        <span className={`whitespace-nowrap ${statusMeta.textClass}`}>{statusMeta.label}</span>
        {!compact && lastSyncedAtUTC && (
          <span className="hidden sm:inline text-[10px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
            · {formattedTime}
          </span>
        )}
      </div>

      {showDesktopRefresh && (
        <button
          type="button"
          onClick={() => void manualRefresh(true)}
          disabled={syncStatus === 'syncing'}
          title="Actualizar datos desde la nube"
          aria-label="Actualizar datos desde la nube"
          className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-surface-container dark:bg-dark-surface border border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-secondary dark:hover:text-dark-secondary hover:border-brand-green/50 active:scale-95 transition-all disabled:opacity-60"
        >
          <span
            className={`material-symbols-outlined text-[17px] ${
              syncStatus === 'syncing' ? 'animate-spin text-brand-green' : ''
            }`}
          >
            refresh
          </span>
        </button>
      )}
    </div>
  );
};
