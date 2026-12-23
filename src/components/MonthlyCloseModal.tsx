import React, { useEffect, useState } from 'react';
import { useFund } from '../context/FundContext';
import type { MonthlyClosePreviewResponse } from '../types/fund';
import { formatARS, formatShare, formatSignedARS } from '../utils/formatters';

interface MonthlyCloseModalProps {
  open: boolean;
  onClose: () => void;
}

export const MonthlyCloseModal: React.FC<MonthlyCloseModalProps> = ({ open, onClose }) => {
  const { adminData, previewMonthlyClose, executeMonthlyClose } = useFund();

  const [monthKey, setMonthKey] = useState('');
  const [preview, setPreview] = useState<MonthlyClosePreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !adminData) return;
    const initialMonth = adminData.summary.currentMonthKey || new Date().toISOString().slice(0, 7);
    setMonthKey(initialMonth);
    setPreview(null);
    setError('');
  }, [open, adminData]);

  useEffect(() => {
    if (!open || !monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    let active = true;
    setLoading(true);
    setError('');
    previewMonthlyClose(monthKey)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err) => {
        if (active) {
          setPreview(null);
          setError(err instanceof Error ? err.message : 'No hay resultados provisionales abiertos para este mes.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, monthKey, previewMonthlyClose]);

  if (!open || !adminData) return null;

  const handleConfirmClose = async () => {
    setError('');
    setExecuting(true);
    try {
      await executeMonthlyClose(monthKey);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar el cierre mensual.');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-light-surface dark:bg-dark-surface rounded-t-3xl sm:rounded-2xl p-6 shadow-2xl border border-light-outline dark:border-dark-outline flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-light-on-surface dark:text-dark-on-surface">
              Cierre mensual definitivo
            </h3>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Consolida resultados provisionales, liquida comisiones respetando High Water Mark, genera estados definitivos y bloquea el período.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex-1 flex flex-col gap-1">
            <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Período mensual a cerrar
            </label>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold"
            />
          </div>
          <div className="pt-5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Cierres bloqueados: <strong>{adminData.lockedPeriods.length}</strong>
          </div>
        </div>

        {loading && (
          <div className="py-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Calculando liquidación mensual...
          </div>
        )}

        {error && !loading && (
          <div className="p-4 rounded-xl bg-negative-bg dark:bg-loss/15 border border-loss/30 text-xs font-medium text-loss">
            {error}
          </div>
        )}

        {preview && !loading && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Resultado del mes ({preview.periodsCount} reg.)
                </p>
                <p
                  className={`text-base font-bold tabular-nums mt-1 ${
                    preview.totalNetResultARS >= 0
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-loss'
                  }`}
                >
                  {formatSignedARS(preview.totalNetResultARS)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Comisión confirmada SILVEN
                </p>
                <p className="text-base font-bold tabular-nums mt-1 text-light-secondary dark:text-dark-secondary">
                  {formatARS(preview.totalCommissionsARS)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Conciliación Hyperliquid
                </p>
                <p className="text-base font-bold tabular-nums mt-1">
                  {formatARS(preview.hyperliquidBalanceAfterARS)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-light-outline dark:border-dark-outline">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-light-surface-container dark:bg-dark-surface-container border-b border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <th className="py-2.5 px-3 font-medium">Inversor</th>
                    <th className="py-2.5 px-2 font-medium text-right">Bruto</th>
                    <th className="py-2.5 px-2 font-medium text-right">Comisión HWM</th>
                    <th className="py-2.5 px-2 font-medium text-right">Neto</th>
                    <th className="py-2.5 px-2 font-medium text-right">Saldo final</th>
                    <th className="py-2.5 px-3 font-medium text-right">Nueva cuota</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline/60 dark:divide-dark-outline/60 tabular-nums">
                  {preview.settlements.map((s) => (
                    <tr key={s.investorId}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                          {s.investorName}
                        </div>
                        <div className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {s.category === 'founder'
                            ? 'Socio fundador · 0%'
                            : `Externo · ${s.commissionRate}%`}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-semibold ${
                          s.grossGainARS >= 0
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatSignedARS(s.grossGainARS)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {s.commissionARS > 0 ? `-${formatARS(s.commissionARS)}` : '$0,00'}
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-bold ${
                          s.netGainARS >= 0
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatSignedARS(s.netGainARS)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold">
                        {formatARS(s.newFinalizedBalanceARS)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">
                        {formatShare(s.newSharePct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary shrink-0">
                lock
              </span>
              <span>
                Al confirmar, el período <strong>{preview.monthKey}</strong> quedará bloqueado permanentemente contra duplicaciones, se actualizarán los High Water Marks y se notificará a cada inversor su estado mensual.
              </span>
            </div>

            <button
              type="button"
              disabled={executing}
              onClick={() => void handleConfirmClose()}
              className="w-full h-12 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {executing ? 'Consolidando cierre...' : `Ejecutar cierre definitivo (${preview.monthKey})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
