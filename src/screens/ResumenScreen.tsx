import React, { useMemo, useState } from 'react';
import { SilvenLogo } from '../components/SilvenLogo';
import { useFund } from '../context/FundContext';
import type { ResumenTabId, TimePeriod } from '../types/fund';
import {
  formatARS,
  formatCrypto,
  formatDateTimeAR,
  formatPct,
  formatShare,
  formatSignedARS,
} from '../utils/formatters';

interface ChartPoint {
  cx: number;
  cy: number;
  date: string;
  balance: number;
  gain: number;
  pct: number;
}

const PERIODS: TimePeriod[] = ['1D', '1S', '1M', '3M', '6M', '1A', 'Hist.'];

export const ResumenScreen: React.FC = () => {
  const { investorData, resumenTab, balanceVisible, setResumenTab, navigateTo } = useFund();

  const [selectedPeriod, setSelectedPeriod] = useState<TimePeriod>('1M');
  const [tooltipOpen, setTooltipOpen] = useState<boolean>(false);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number>(3);

  const investor = investorData?.investor;
  const fundContext = investorData?.fundContext;
  const movements = investorData?.movements || [];

  const returnPct = investor?.netReturnPct || 0;
  const netGain = investor?.totalNetGainARS || 0;
  const netCapital = investor
    ? Math.max(1, investor.totalContributionsARS - investor.totalWithdrawalsARS)
    : 1;

  const isPositive = netGain >= 0;

  const periodConfig = useMemo(() => {
    const up = {
      '1D': {
        pct: Math.round(returnPct * 0.05 * 100) / 100,
        path: 'M 8 84 Q 72 78, 120 72 T 216 56 T 312 42',
        area: 'M 8 84 Q 72 78, 120 72 T 216 56 T 312 42 L 312 115 L 8 115 Z',
      },
      '1S': {
        pct: fundContext?.weeklyEvolutionPct ?? returnPct,
        path: 'M 8 90 Q 60 82, 108 76 T 204 54 T 312 28',
        area: 'M 8 90 Q 60 82, 108 76 T 204 54 T 312 28 L 312 115 L 8 115 Z',
      },
      '1M': {
        pct: fundContext?.monthlyEvolutionPct ?? returnPct,
        path: 'M 8 98 Q 48 86, 80 88 T 152 68 T 224 46 T 312 18',
        area: 'M 8 98 Q 48 86, 80 88 T 152 68 T 224 46 T 312 18 L 312 115 L 8 115 Z',
      },
      '3M': {
        pct: returnPct,
        path: 'M 8 100 Q 52 90, 88 86 T 164 64 T 236 42 T 312 18',
        area: 'M 8 100 Q 52 90, 88 86 T 164 64 T 236 42 T 312 18 L 312 115 L 8 115 Z',
      },
      '6M': {
        pct: returnPct,
        path: 'M 8 102 Q 56 92, 92 84 T 168 62 T 240 40 T 312 18',
        area: 'M 8 102 Q 56 92, 92 84 T 168 62 T 240 40 T 312 18 L 312 115 L 8 115 Z',
      },
      '1A': {
        pct: returnPct,
        path: 'M 8 104 Q 60 94, 96 86 T 172 60 T 244 38 T 312 18',
        area: 'M 8 104 Q 60 94, 96 86 T 172 60 T 244 38 T 312 18 L 312 115 L 8 115 Z',
      },
      'Hist.': {
        pct: fundContext?.historicalEvolutionPct ?? returnPct,
        path: 'M 8 98 Q 48 86, 80 88 T 152 68 T 224 46 T 312 18',
        area: 'M 8 98 Q 48 86, 80 88 T 152 68 T 224 46 T 312 18 L 312 115 L 8 115 Z',
      },
    };
    const down = {
      path: 'M 8 24 Q 72 34, 128 46 T 224 72 T 312 96',
      area: 'M 8 24 Q 72 34, 128 46 T 224 72 T 312 96 L 312 115 L 8 115 Z',
    };
    const sel = up[selectedPeriod];
    if (sel.pct < 0) {
      return { pct: sel.pct, ...down };
    }
    return sel;
  }, [selectedPeriod, returnPct, fundContext]);

  const points: ChartPoint[] = useMemo(() => {
    const fractions = [0.25, 0.55, 0.8, 1];
    const dates =
      selectedPeriod === '1D'
        ? ['09:00', '12:00', '15:00', 'Ahora']
        : selectedPeriod === '1S'
        ? ['Hace 7d', 'Hace 5d', 'Hace 2d', 'Hoy']
        : ['Inicio', 'Sem 2', 'Sem 3', 'Actual'];
    const coords =
      periodConfig.pct >= 0
        ? [
            { cx: 80, cy: 88 },
            { cx: 152, cy: 68 },
            { cx: 224, cy: 46 },
            { cx: 312, cy: 18 },
          ]
        : [
            { cx: 80, cy: 36 },
            { cx: 152, cy: 56 },
            { cx: 224, cy: 74 },
            { cx: 312, cy: 96 },
          ];

    return coords.map((c, idx) => {
      const gain = idx === 3 ? netGain : Math.round(netGain * fractions[idx] * 100) / 100;
      const balance = netCapital + gain;
      const pct = (gain / netCapital) * 100;
      return { ...c, date: dates[idx], balance, gain, pct };
    });
  }, [netGain, netCapital, selectedPeriod, periodConfig.pct]);

  if (!investor || !fundContext) {
    return (
      <div className="p-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Cargando resumen...
      </div>
    );
  }

  const activePoint = points[selectedPointIdx] || points[3];
  const strokeColor = periodConfig.pct >= 0 ? '#00C477' : '#C61829';

  const fxVariationPct =
    fundContext.baseExchangeRate > 0
      ? ((fundContext.exchangeRate - fundContext.baseExchangeRate) / fundContext.baseExchangeRate) * 100
      : 0;
  const fxVariationARS =
    fundContext.baseExchangeRate > 0
      ? (investor.initialCapitalARS / fundContext.baseExchangeRate) *
        (fundContext.exchangeRate - fundContext.baseExchangeRate)
      : 0;

  const tabs: { id: ResumenTabId; label: string }[] = [
    { id: 'general', label: 'General' },
    { id: 'rendimiento', label: 'Rendimiento' },
    { id: 'movimientos', label: 'Movimientos' },
  ];

  const mask = (text: string) => (balanceVisible ? text : '••••••');

  return (
    <div className="flex flex-col">
      {/* Contextual Header */}
      <header className="px-4 lg:px-8 pt-4 lg:pt-8 pb-2 flex flex-col items-center lg:items-start gap-2">
        <div className="w-full flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigateTo('inicio')}
            aria-label="Volver al inicio"
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
          >
            <span className="material-symbols-outlined text-[20px]">arrow_back_ios_new</span>
          </button>
          <h1 className="text-base lg:text-2xl font-bold text-light-on-surface dark:text-dark-on-surface">
            Resumen de inversión
          </h1>
          <div className="w-11 lg:hidden" />
        </div>

        <div className="lg:hidden">
          <SilvenLogo variant="compact" />
        </div>
      </header>

      <main className="flex flex-col gap-4 lg:gap-6 px-4 lg:px-8 pt-1">
        {/* Segmented Tabs */}
        <div className="max-w-md w-full">
          <div
            role="tablist"
            aria-label="Secciones de resumen"
            className="grid grid-cols-3 p-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container"
          >
            {tabs.map((tab) => {
              const selected = resumenTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setResumenTab(tab.id)}
                  className={`py-2 px-2 rounded-full text-xs font-semibold transition-colors duration-100 whitespace-nowrap ${
                    selected
                      ? 'bg-brand-green text-on-brand-green'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Panel: General */}
        {resumenTab === 'general' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
            {/* Evolution Chart Card */}
            <article className="lg:col-span-7 relative bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-6 shadow-xs">
              <div className="flex items-start justify-between mb-1">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                      Evolución de tu cuenta
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-light-surface-container dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {investor.hasProvisionalResults ? 'Provisional' : 'Definitivo'}
                    </span>
                  </div>
                  <p
                    className={`text-2xl font-bold tabular-nums mt-1 ${
                      periodConfig.pct >= 0
                        ? 'text-light-secondary dark:text-dark-secondary'
                        : 'text-loss'
                    }`}
                  >
                    {balanceVisible ? formatPct(periodConfig.pct) : '••••'}
                  </p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Última actualización: {formatDateTimeAR(fundContext.lastUpdatedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTooltipOpen((o) => !o)}
                  aria-label="Información del gráfico"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface transition-colors"
                >
                  <span className="material-symbols-outlined text-[19px]">info</span>
                </button>
              </div>

              {tooltipOpen && (
                <div className="mb-2 px-3 py-2 rounded-xl bg-brand-dark text-on-brand-dark flex items-center justify-between gap-2 text-xs tabular-nums shadow-md">
                  <span>{activePoint.date}</span>
                  <span className="font-semibold">
                    {mask(formatARS(activePoint.balance))}
                  </span>
                  <span
                    className={`font-semibold ${
                      activePoint.gain >= 0 ? 'text-brand-green' : 'text-[#FF8A95]'
                    }`}
                  >
                    {balanceVisible
                      ? `${formatSignedARS(activePoint.gain)} (${formatPct(activePoint.pct)})`
                      : '••••'}
                  </span>
                </div>
              )}

              {/* Interactive SVG Area Chart */}
              <div className="relative w-full h-36 lg:h-48 my-2">
                <svg
                  key={`${selectedPeriod}-${periodConfig.pct >= 0}`}
                  viewBox="0 0 320 120"
                  className="w-full h-full overflow-visible"
                  role="img"
                  aria-label="Gráfico de evolución de cuenta"
                >
                  <defs>
                    <linearGradient id="areaGradResumen" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={periodConfig.area} fill="url(#areaGradResumen)" />
                  <path
                    d={periodConfig.path}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    className="chart-line-anim"
                  />
                  {points.map((pt, idx) => {
                    const isSelected = idx === selectedPointIdx && tooltipOpen;
                    return (
                      <g key={pt.date}>
                        {(idx === 3 || isSelected) && (
                          <circle
                            cx={pt.cx}
                            cy={pt.cy}
                            r="10"
                            fill={strokeColor}
                            fillOpacity="0.22"
                            className="pointer-events-none"
                          />
                        )}
                        <circle
                          cx={pt.cx}
                          cy={pt.cy}
                          r={isSelected || idx === 3 ? 5.5 : 4.5}
                          fill={strokeColor}
                          className="cursor-pointer transition-opacity hover:opacity-100"
                          opacity={isSelected || idx === 3 ? 1 : 0.65}
                          onClick={() => {
                            setSelectedPointIdx(idx);
                            setTooltipOpen(true);
                          }}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* 7 Time Filters */}
              <div className="grid grid-cols-7 gap-1 pt-1" role="group" aria-label="Filtros temporales">
                {PERIODS.map((period) => {
                  const active = selectedPeriod === period;
                  return (
                    <button
                      key={period}
                      type="button"
                      onClick={() => setSelectedPeriod(period)}
                      className={`py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-brand-green text-on-brand-green font-semibold'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface'
                      }`}
                    >
                      {period}
                    </button>
                  );
                })}
              </div>
            </article>

            {/* Right column on desktop: Complete Private Detail + Next Monthly Close */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              <article className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-6 shadow-xs">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface mb-3">
                  Detalle personal
                </h2>
                <div className="flex flex-col divide-y divide-light-outline dark:divide-dark-outline text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Inversión inicial
                    </span>
                    <span className="font-semibold tabular-nums">
                      {mask(formatARS(investor.initialCapitalARS))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Aportes adicionales / Retiros
                    </span>
                    <span className="font-semibold tabular-nums">
                      {mask(`${formatARS(investor.additionalContributionsARS)} / ${formatARS(investor.totalWithdrawalsARS)}`)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Ganancia / pérdida bruta
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        investor.totalGrossGainARS >= 0
                          ? 'text-light-secondary dark:text-dark-secondary'
                          : 'text-loss'
                      }`}
                    >
                      {mask(formatSignedARS(investor.totalGrossGainARS))}
                    </span>
                  </div>
                  {investor.category === 'external' && (
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Comisión de gestión ({investor.commissionRate}%)
                      </span>
                      <span className="font-semibold tabular-nums text-loss">
                        {mask(
                          investor.totalCommissionARS > 0
                            ? `-${formatARS(investor.totalCommissionARS)}`
                            : '$0,00'
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Ganancia neta ({formatPct(investor.netReturnPct)})
                    </span>
                    <span
                      className={`font-bold tabular-nums ${
                        isPositive ? 'text-light-secondary dark:text-dark-secondary' : 'text-loss'
                      }`}
                    >
                      {mask(formatSignedARS(investor.totalNetGainARS))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Saldo actual (ARS)
                    </span>
                    <span className="font-bold tabular-nums">
                      {mask(formatARS(investor.currentBalanceARS))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Equivalente ({fundContext.currency})
                    </span>
                    <span className="font-semibold text-light-secondary dark:text-dark-secondary tabular-nums">
                      {mask(formatCrypto(investor.currentBalanceCrypto, fundContext.currency))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Participación vigente
                    </span>
                    <span className="font-semibold tabular-nums">{formatShare(investor.sharePct)}</span>
                  </div>
                </div>
              </article>

              {/* Next Monthly Close Card */}
              <section className="rounded-[20px] p-4 lg:p-5 bg-gradient-to-br from-brand-dark to-dark-surface dark:to-dark-surface-container border border-transparent dark:border-dark-outline text-on-brand-dark shadow-md flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-brand-green/20 flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[22px] text-brand-green">
                    event_available
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-on-brand-dark/80">
                    Próximo cierre mensual definitivo
                  </p>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <span className="text-lg font-bold text-on-brand-dark">
                      {fundContext.nextMonthlyClose}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-green text-on-brand-green text-xs font-semibold tabular-nums shrink-0">
                      {formatShare(investor.sharePct)} cuota
                    </span>
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* Tab Panel: Rendimiento */}
        {resumenTab === 'rendimiento' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <article className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-5 shadow-xs flex flex-col gap-3">
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Desglose Trading vs Tipo de Cambio
              </h2>
              <div className="flex items-center justify-between py-2 border-b border-light-outline dark:border-dark-outline text-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Resultado neto acumulado
                </span>
                <span
                  className={`font-semibold tabular-nums ${
                    isPositive ? 'text-light-secondary dark:text-dark-secondary' : 'text-loss'
                  }`}
                >
                  {formatSignedARS(investor.totalNetGainARS)} ARS
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-light-outline dark:border-dark-outline text-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Variación tipo de cambio
                </span>
                <span className="font-semibold tabular-nums">
                  {formatSignedARS(fxVariationARS)} ARS ({formatPct(fxVariationPct, false)})
                </span>
              </div>
              <div className="flex items-center justify-between py-1 text-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Tipo de cambio vigente
                </span>
                <span className="font-semibold tabular-nums">
                  {formatARS(fundContext.exchangeRate)} ARS/{fundContext.currency}
                </span>
              </div>
            </article>

            <article className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-5 shadow-xs flex flex-col gap-3">
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Equivalencia y protección High Water Mark
              </h2>
              <div className="flex items-center justify-between py-2 border-b border-light-outline dark:border-dark-outline text-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Saldo valuado en {fundContext.currency}
                </span>
                <span className="font-bold text-light-secondary dark:text-dark-secondary tabular-nums">
                  {formatCrypto(investor.currentBalanceCrypto, fundContext.currency)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-light-outline dark:border-dark-outline text-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Saldo definitivo consolidado
                </span>
                <span className="font-semibold tabular-nums">
                  {formatARS(investor.finalizedBalanceARS)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 text-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Comisión aplicable
                </span>
                <span className="font-semibold tabular-nums">
                  {investor.category === 'founder'
                    ? '0% (Socio fundador)'
                    : `${investor.commissionRate}% sobre ganancia neta elegible`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('reportes')}
                className="mt-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-light-surface-container dark:bg-dark-surface text-sm font-semibold text-light-secondary dark:text-dark-secondary hover:bg-positive-bg dark:hover:bg-dark-primary-container transition-colors"
              >
                <span>Ver estadísticas completas y reportes</span>
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </button>
            </article>
          </div>
        )}

        {/* Tab Panel: Movimientos */}
        {resumenTab === 'movimientos' && (
          <div className="flex flex-col gap-3 max-w-2xl">
            {movements.slice(0, 5).map((mov) => (
              <div
                key={mov.id}
                className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                      {mov.title}
                    </p>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-light-surface-container dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {mov.status === 'provisional' ? 'Provisional' : 'Definitivo'}
                    </span>
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    {mov.subtitle}
                  </p>
                </div>
                <span
                  className={`text-sm font-semibold tabular-nums shrink-0 ${
                    mov.amountARS > 0
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : mov.amountARS < 0
                      ? 'text-loss'
                      : 'text-light-on-surface dark:text-dark-on-surface'
                  }`}
                >
                  {formatSignedARS(mov.amountARS)}
                </span>
              </div>
            ))}
            <button
              type="button"
              onClick={() => navigateTo('movimientos')}
              className="text-center text-sm font-semibold text-light-secondary dark:text-dark-secondary py-2 hover:underline"
            >
              Ver historial completo →
            </button>
          </div>
        )}
      </main>
    </div>
  );
};
