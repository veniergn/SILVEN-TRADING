import React, { useMemo, useState } from 'react';
import { useFund } from '../context/FundContext';
import {
  downloadInvestorMonthlyReport,
  formatARS,
  formatCrypto,
  formatPct,
  formatSignedARS,
} from '../utils/formatters';

export const ReportesScreen: React.FC = () => {
  const { investorData, navigateTo, showToast } = useFund();
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);

  const investor = investorData?.investor;
  const fundContext = investorData?.fundContext;
  const operations = investorData?.operations || [];
  const movements = investorData?.movements || [];

  const stats = useMemo(() => {
    if (operations.length === 0) {
      return { bestLabel: '—', worstLabel: '—', winRate: 0, lossRate: 0 };
    }
    const sorted = [...operations].sort((a, b) => b.resultPct - a.resultPct);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const wins = operations.filter((o) => o.resultARS >= 0).length;
    const winRate = (wins / operations.length) * 100;
    const lossRate = 100 - winRate;

    const shortAsset = (name: string) => {
      if (name.includes('BTC')) return 'BTC';
      if (name.includes('WTI')) return 'WTI';
      return name.split('—')[0].trim();
    };

    return {
      bestLabel: `${shortAsset(best.asset)} (${formatPct(best.resultPct)})`,
      worstLabel: `${shortAsset(worst.asset)} (${formatPct(worst.resultPct)})`,
      winRate,
      lossRate,
    };
  }, [operations]);

  if (!investor || !fundContext) {
    return (
      <div className="p-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Cargando reportes...
      </div>
    );
  }

  const netGain = investor.totalNetGainARS;
  const returnPct = investor.netReturnPct;
  const weeklyGain = netGain / 4;
  const monthlyGain = netGain;
  const grossGain = investor.totalGrossGainARS;
  const commissionPaid = investor.totalCommissionARS;

  const weeklyBars = [
    { label: 'Sem 1', heightClass: 'h-12', opacityClass: 'bg-brand-green/60', share: 0.16 },
    { label: 'Sem 2', heightClass: 'h-16', opacityClass: 'bg-brand-green/80', share: 0.22 },
    { label: 'Sem 3', heightClass: 'h-20', opacityClass: 'bg-brand-green/90', share: 0.27 },
    { label: 'Sem 4', heightClass: 'h-28', opacityClass: 'bg-brand-green', share: 0.35 },
  ];

  const handleDownload = () => {
    downloadInvestorMonthlyReport(
      investor,
      fundContext.exchangeRate,
      fundContext.currency,
      movements
    );
    showToast('Estado de cuenta descargado');
  };

  return (
    <div className="flex flex-col">
      {/* Header */}
      <header className="px-4 lg:px-8 pt-4 lg:pt-8 pb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigateTo('inicio')}
          aria-label="Volver al inicio"
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back_ios_new</span>
        </button>

        <h1 className="text-base lg:text-2xl font-bold text-light-on-surface dark:text-dark-on-surface">
          Reportes financieros
        </h1>

        <div className="w-11 lg:hidden" />
      </header>

      <main className="flex flex-col gap-4 lg:gap-6 px-4 lg:px-8 pt-1">
        {/* Period Gains Grid */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lg:gap-4">
          {[
            { label: 'Resultado bruto', val: grossGain },
            { label: 'Comisión gestión', val: -commissionPaid },
            { label: 'Ganancia neta sem. prom.', val: weeklyGain },
            { label: 'Ganancia neta acumulada', val: monthlyGain },
          ].map((item) => (
            <article
              key={item.label}
              className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-3.5 lg:p-5 shadow-xs"
            >
              <p className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {item.label}
              </p>
              <p
                className={`text-base lg:text-xl font-bold tabular-nums mt-1 ${
                  item.val > 0
                    ? 'text-light-secondary dark:text-dark-secondary'
                    : item.val < 0
                    ? 'text-loss'
                    : 'text-light-on-surface dark:text-dark-on-surface'
                }`}
              >
                {formatSignedARS(item.val)}
              </p>
            </article>
          ))}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6">
          {/* Animated Bar Chart: Rendimiento semanal */}
          <article className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-6 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Rendimiento por semana
                </h2>
                {selectedWeek !== null && (
                  <p className="text-xs text-light-secondary dark:text-dark-secondary font-medium tabular-nums mt-0.5">
                    {weeklyBars[selectedWeek].label}:{' '}
                    {formatSignedARS(netGain * weeklyBars[selectedWeek].share)} (
                    {formatPct(returnPct * weeklyBars[selectedWeek].share)})
                  </p>
                )}
              </div>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  returnPct >= 0
                    ? 'text-light-secondary dark:text-dark-secondary'
                    : 'text-loss'
                }`}
              >
                {formatPct(returnPct)} hist.
              </span>
            </div>

            <div className="grid grid-cols-4 gap-3 items-end h-36 pt-4">
              {weeklyBars.map((bar, idx) => (
                <button
                  key={bar.label}
                  type="button"
                  onClick={() => setSelectedWeek(selectedWeek === idx ? null : idx)}
                  className="flex flex-col items-center gap-1.5 h-full justify-end group focus-visible:outline-none"
                >
                  <div
                    className={`w-full max-w-[38px] ${bar.heightClass} rounded-t-lg ${
                      netGain >= 0 ? bar.opacityClass : 'bg-loss/75'
                    } bar-anim transition-transform group-hover:scale-x-105 ${
                      selectedWeek === idx
                        ? 'ring-2 ring-brand-dark dark:ring-white ring-offset-2 dark:ring-offset-dark-surface-container'
                        : ''
                    }`}
                  />
                  <span className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {bar.label}
                  </span>
                </button>
              ))}
            </div>
          </article>

          {/* Summary Metrics */}
          <article className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-6 shadow-xs flex flex-col gap-3">
            <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
              Estadísticas de tu cartera
            </h2>
            <div className="grid grid-cols-2 gap-3.5 tabular-nums">
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Capital inicial
                </p>
                <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  {formatARS(investor.initialCapitalARS)}
                </p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Saldo actual ({fundContext.currency})
                </p>
                <p className="text-sm font-semibold text-light-secondary dark:text-dark-secondary mt-0.5">
                  {formatARS(investor.currentBalanceARS)} · {formatCrypto(investor.currentBalanceCrypto, fundContext.currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Total de aportes
                </p>
                <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  {formatARS(investor.totalContributionsARS)}
                </p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Total de retiros
                </p>
                <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  {formatARS(investor.totalWithdrawalsARS)}
                </p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Mejor operación
                </p>
                <p className="text-sm font-semibold text-light-secondary dark:text-dark-secondary mt-0.5">
                  {stats.bestLabel}
                </p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Peor operación
                </p>
                <p className="text-sm font-semibold text-loss mt-0.5">{stats.worstLabel}</p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Operaciones ganadoras
                </p>
                <p className="text-sm font-semibold text-light-secondary dark:text-dark-secondary mt-0.5">
                  {stats.winRate.toLocaleString('es-AR', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}
                  %
                </p>
              </div>
              <div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Operaciones perdedoras
                </p>
                <p className="text-sm font-semibold text-loss mt-0.5">
                  {stats.lossRate.toLocaleString('es-AR', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}
                  %
                </p>
              </div>
            </div>
          </article>
        </div>

        {/* Download Statement Card */}
        <article className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-5 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="material-symbols-outlined text-[28px] text-light-secondary dark:text-dark-secondary shrink-0">
              picture_as_pdf
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                Estado de cuenta individual
              </h3>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                Resumen privado en ARS y {fundContext.currency} ({investor.hasProvisionalResults ? 'incluye provisional' : 'definitivo'})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownload}
            className="px-4 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold active:scale-95 transition-transform duration-100 whitespace-nowrap shrink-0"
          >
            Descargar
          </button>
        </article>
      </main>
    </div>
  );
};
