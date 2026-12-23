import React, { useEffect, useState } from 'react';
import { useFund } from '../context/FundContext';
import type { ResultPreviewResponse } from '../types/fund';
import { formatARS, formatCrypto, formatShare, formatSignedARS } from '../utils/formatters';

interface CargarResultadoModalProps {
  open: boolean;
  onClose: () => void;
}

export const CargarResultadoModal: React.FC<CargarResultadoModalProps> = ({ open, onClose }) => {
  const { adminData, fetchPeriodMovements, previewResult, saveResult } = useFund();

  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(weekAgo);
  const [endDate, setEndDate] = useState(today);
  const [mode, setMode] = useState<'balance_diff' | 'direct_net'>('balance_diff');
  const [currency, setCurrency] = useState<'USDT' | 'USDC'>('USDT');
  const [previousBalance, setPreviousBalance] = useState('');
  const [currentBalance, setCurrentBalance] = useState('');
  const [directNet, setDirectNet] = useState('');
  const [exchangeRate, setExchangeRate] = useState('');
  const [notes, setNotes] = useState('');
  const [proofImage, setProofImage] = useState<string | null>(null);
  const [proofFileName, setProofFileName] = useState('');
  const [overrideValuationARS, setOverrideValuationARS] = useState('');

  const [periodMovs, setPeriodMovs] = useState<{
    contributionsARS: number;
    withdrawalsARS: number;
    movementCount: number;
    missingValuationDates: string[];
  }>({ contributionsARS: 0, withdrawalsARS: 0, movementCount: 0, missingValuationDates: [] });

  const [preview, setPreview] = useState<ResultPreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !adminData) return;
    const defaultStart =
      adminData.periodResults[0]?.end_date || '2026-12-16';
    const defaultEnd =
      defaultStart >= '2026-12-23' ? defaultStart : '2026-12-23';
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setCurrency(adminData.currency || 'USDT');
    setPreviousBalance(String(adminData.summary.hyperliquidRealBalanceCrypto));
    setCurrentBalance('');
    setDirectNet('');
    setExchangeRate(String(Math.round(adminData.exchangeRate * 100) / 100));
    setNotes('');
    setProofImage(null);
    setProofFileName('');
    setOverrideValuationARS('');
    setPreview(null);
    setError('');
  }, [open, adminData]);

  useEffect(() => {
    if (!open || !startDate || !endDate) return;
    let active = true;
    fetchPeriodMovements(startDate, endDate)
      .then((res) => {
        if (active && res) setPeriodMovs(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, startDate, endDate, fetchPeriodMovements]);

  if (!open || !adminData) return null;

  const rateNum = parseFloat(exchangeRate) || adminData.exchangeRate;
  const prevNum = parseFloat(previousBalance) || 0;
  const currNum = parseFloat(currentBalance) || 0;
  const directNum = parseFloat(directNet) || 0;
  const contribCrypto = rateNum > 0 ? periodMovs.contributionsARS / rateNum : 0;
  const withdrawCrypto = rateNum > 0 ? periodMovs.withdrawalsARS / rateNum : 0;
  const liveComputedCrypto =
    mode === 'direct_net'
      ? directNum
      : currNum - prevNum - contribCrypto + withdrawCrypto;
  const liveComputedARS = liveComputedCrypto * rateNum;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('El comprobante debe ser una imagen PNG, JPG o WEBP.');
      return;
    }
    if (file.size > 1_000_000) {
      setError('La captura no puede superar 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofImage(reader.result);
        setProofFileName(file.name);
        setError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const buildPayload = () => ({
    startDate,
    endDate,
    mode,
    currency,
    previousBalanceCrypto: prevNum,
    currentBalanceCrypto: currNum,
    directNetCrypto: mode === 'direct_net' ? directNum : undefined,
    exchangeRate: rateNum,
    notes: notes.trim(),
    proofImage,
    overrideValuationARS: overrideValuationARS ? parseFloat(overrideValuationARS) : undefined,
  });

  const handleGeneratePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!startDate || !endDate || startDate > endDate) {
      setError('Revisá las fechas del período (la fecha inicial debe ser anterior o igual a la final).');
      return;
    }
    if (rateNum <= 0) {
      setError('Ingresá un tipo de cambio válido en ARS.');
      return;
    }
    if (mode === 'balance_diff' && (currentBalance.trim() === '' || Number.isNaN(currNum))) {
      setError('Ingresá el saldo actual de la cuenta Hyperliquid.');
      return;
    }
    if (mode === 'direct_net' && (directNet.trim() === '' || Number.isNaN(directNum))) {
      setError('Ingresá el resultado neto directo del período (positivo o negativo).');
      return;
    }

    setLoadingPreview(true);
    try {
      const res = await previewResult(buildPayload());
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la vista previa.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmSave = async () => {
    setError('');
    setSaving(true);
    try {
      await saveResult(buildPayload());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el resultado.');
    } finally {
      setSaving(false);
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
              Cargar resultado
            </h3>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Actualización semanal o mensual de la cuenta común en Hyperliquid (impacto provisional hasta el cierre mensual)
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

        {/* Calculation Mode Selector */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
          <button
            type="button"
            onClick={() => {
              setMode('balance_diff');
              setPreview(null);
            }}
            className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
              mode === 'balance_diff'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            Diferencia de saldos
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('direct_net');
              setPreview(null);
            }}
            className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
              mode === 'direct_net'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            Resultado neto directo
          </button>
        </div>

        <form onSubmit={handleGeneratePreview} className="flex flex-col gap-4">
          {/* Dates + Currency */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Fecha inicial del período
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPreview(null);
                }}
                className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Fecha final del período
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPreview(null);
                }}
                className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value as 'USDT' | 'USDC');
                  setPreview(null);
                }}
                className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold"
              >
                <option value="USDT">USDT</option>
                <option value="USDC">USDC</option>
              </select>
            </div>
          </div>

          {/* Automatic Contributions & Withdrawals in Period */}
          <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-light-secondary dark:text-dark-secondary">
                  sync
                </span>
                Movimientos automáticos del período
              </span>
              <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Sin doble carga
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Aportes registrados
                </p>
                <p className="text-sm font-bold tabular-nums mt-0.5">
                  {formatARS(periodMovs.contributionsARS)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-light-surface dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Retiros registrados
                </p>
                <p className="text-sm font-bold tabular-nums mt-0.5">
                  {formatARS(periodMovs.withdrawalsARS)}
                </p>
              </div>
            </div>
          </div>

          {/* Balances or Direct Net + Exchange Rate */}
          {mode === 'balance_diff' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Saldo anterior ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={previousBalance}
                  onChange={(e) => {
                    setPreviousBalance(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                  required
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Saldo actual ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={currentBalance}
                  onChange={(e) => {
                    setCurrentBalance(e.target.value);
                    setPreview(null);
                  }}
                  placeholder={`Ej: ${(prevNum + 85).toFixed(2)}`}
                  className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                  required
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Tipo de cambio (ARS/{currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={exchangeRate}
                  onChange={(e) => {
                    setExchangeRate(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                  required
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Resultado neto directo ({currency}) — negativo si es pérdida
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={directNet}
                  onChange={(e) => {
                    setDirectNet(e.target.value);
                    setPreview(null);
                  }}
                  placeholder="Ej: 150 o -60"
                  className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                  required
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Tipo de cambio (ARS/{currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={exchangeRate}
                  onChange={(e) => {
                    setExchangeRate(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                  required
                />
              </div>
            </div>
          )}

          {/* Formula summary bar */}
          <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {mode === 'balance_diff'
                  ? 'Fórmula: Saldo actual − Saldo anterior − Aportes + Retiros'
                  : 'Carga directa sin duplicar diferencia de saldos'}
              </p>
              <p className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface mt-0.5">
                {liveComputedCrypto >= 0 ? 'Ganancia calculada del período' : 'Pérdida calculada del período'}
              </p>
            </div>
            <div className="text-right">
              <p
                className={`text-base font-bold tabular-nums ${
                  liveComputedCrypto >= 0
                    ? 'text-light-secondary dark:text-dark-secondary'
                    : 'text-loss'
                }`}
              >
                {formatCrypto(liveComputedCrypto, currency, true)}
              </p>
              <p
                className={`text-xs font-semibold tabular-nums ${
                  liveComputedARS >= 0
                    ? 'text-light-secondary dark:text-dark-secondary'
                    : 'text-loss'
                }`}
              >
                {formatSignedARS(liveComputedARS)} ARS
              </p>
            </div>
          </div>

          {/* Missing intermediate valuation prompt */}
          {(periodMovs.missingValuationDates.length > 0 || preview?.requiresValuation) && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 flex flex-col gap-2">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Faltan valuaciones en fechas intermedias ({(preview?.missingValuationDates || periodMovs.missingValuationDates).join(', ')})
              </p>
              <input
                type="number"
                step="0.01"
                value={overrideValuationARS}
                onChange={(e) => setOverrideValuationARS(e.target.value)}
                placeholder="Ingresá valuación total en ARS previa al movimiento"
                className="w-full h-10 px-3 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-dark-surface text-sm tabular-nums"
                required
              />
            </div>
          )}

          {/* Notes & Proof image */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Observaciones (opcional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej: Balance semanal Hyperliquid"
                className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Comprobante / captura (opcional)
              </label>
              <label className="h-11 px-3 rounded-xl border border-dashed border-light-outline dark:border-dark-outline bg-light-surface-container/60 dark:bg-dark-surface-container flex items-center justify-between gap-2 cursor-pointer text-xs">
                <span className="truncate text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {proofFileName || 'Adjuntar PNG / JPG (máx. 1 MB)'}
                </span>
                <span className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary shrink-0">
                  upload_file
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {proofImage && (
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={proofImage}
                  alt="Vista previa comprobante"
                  className="w-12 h-12 rounded-lg object-cover border border-light-outline dark:border-dark-outline"
                />
                <span className="text-xs font-medium truncate">{proofFileName}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProofImage(null);
                  setProofFileName('');
                }}
                className="text-xs font-semibold text-loss px-2 py-1"
              >
                Quitar
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-negative-bg dark:bg-loss/15 border border-loss/30 text-xs font-medium text-loss">
              {error}
            </div>
          )}

          {/* Step 1 CTA: Generate Preview */}
          <button
            type="submit"
            disabled={loadingPreview}
            className="w-full h-11 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline hover:border-light-secondary text-sm font-semibold text-light-on-surface dark:text-dark-on-surface active:scale-[0.98] transition-all"
          >
            {loadingPreview ? 'Calculando distribución...' : 'Ver vista previa antes de guardar'}
          </button>
        </form>

        {/* Preview Distribution Table */}
        {preview && !preview.requiresValuation && preview.allocations && (
          <div className="flex flex-col gap-3 pt-4 border-t border-light-outline dark:border-dark-outline">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-light-on-surface dark:text-dark-on-surface">
                Vista previa de distribución ({preview.monthKey})
              </h4>
              <span
                className={`text-xs font-bold tabular-nums px-2.5 py-0.5 rounded-full ${
                  preview.isProfit
                    ? 'bg-positive-bg dark:bg-dark-primary/15 text-light-secondary dark:text-dark-secondary'
                    : 'bg-negative-bg dark:bg-loss/15 text-loss'
                }`}
              >
                {preview.isProfit ? 'Ganancia provisional' : 'Pérdida provisional'}
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-light-outline dark:border-dark-outline">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-light-surface-container dark:bg-dark-surface-container border-b border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <th className="py-2.5 px-3 font-medium">Inversor</th>
                    <th className="py-2.5 px-2 font-medium text-right">Cuota</th>
                    <th className="py-2.5 px-2 font-medium text-right">Bruto</th>
                    <th className="py-2.5 px-2 font-medium text-right">Com. est.</th>
                    <th className="py-2.5 px-2 font-medium text-right">Neto</th>
                    <th className="py-2.5 px-3 font-medium text-right">Saldo nuevo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline/60 dark:divide-dark-outline/60 tabular-nums">
                  {preview.allocations.map((a) => (
                    <tr key={a.investorId}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                          {a.investorName}
                        </div>
                        <div className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {a.category === 'founder'
                            ? 'Fundador (0%)'
                            : `Externo (${a.commissionRate}%)`}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-medium">{formatShare(a.sharePct)}</td>
                      <td
                        className={`py-2.5 px-2 text-right font-semibold ${
                          a.grossGainARS >= 0
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatSignedARS(a.grossGainARS)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {a.estimatedFeeARS > 0 ? `-${formatARS(a.estimatedFeeARS)}` : '$0,00'}
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-bold ${
                          a.netGainARS >= 0
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatSignedARS(a.netGainARS)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">
                        {formatARS(a.newBalanceARS)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Patrimonio inversores
                </p>
                <p className="font-bold tabular-nums mt-0.5">
                  {formatARS(preview.newInvestorsEquityARS || 0)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Comisión est. SILVEN
                </p>
                <p className="font-bold tabular-nums mt-0.5 text-light-secondary dark:text-dark-secondary">
                  {formatARS(preview.totalEstimatedCommissionARS || 0)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container">
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Saldo real Hyperliquid
                </p>
                <p className="font-bold tabular-nums mt-0.5">
                  {formatARS(preview.newHyperliquidBalanceARS || 0)}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleConfirmSave()}
              className="w-full h-12 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {saving ? 'Guardando resultado...' : 'Confirmar y guardar resultado'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
