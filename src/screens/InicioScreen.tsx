import React, { useContext, useState } from 'react';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { MenuDrawerContext } from '../components/AppShell';
import { SilvenLogo } from '../components/SilvenLogo';
import { useFund } from '../context/FundContext';
import {
  formatARS,
  formatCrypto,
  formatDateTimeAR,
  formatPct,
  formatShare,
  formatSignedARS,
} from '../utils/formatters';

export const InicioScreen: React.FC = () => {
  const {
    user,
    investorData,
    isDark,
    balanceVisible,
    unreadCount,
    navigateTo,
    toggleDark,
    toggleBalanceVisible,
  } = useFund();
  const isAdmin = user?.role === 'admin';

  const openMenuDrawer = useContext(MenuDrawerContext);
  const [selectedSlice, setSelectedSlice] = useState<'own' | 'rest'>('own');

  if (!investorData) {
    return (
      <div className="p-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Cargando tu cuenta...
      </div>
    );
  }

  const { investor, fundContext } = investorData;
  const isGainPositive = investor.totalNetGainARS >= 0;
  const restPct = Math.max(0, Math.round((100 - investor.sharePct) * 100) / 100);

  // Donut stroke math: r = 40, circumference = 2 * PI * 40 ≈ 251.327
  const circumference = 251.327;
  const activeShareFraction = Math.max(0, Math.min(1, investor.sharePct / 100));
  const activeDashOffset = circumference * (1 - activeShareFraction);

  const mask = (text: string) => (balanceVisible ? text : '••••••••');

  return (
    <div className="flex flex-col">
      {/* Mobile Top App Header */}
      <header className="lg:hidden flex items-center justify-between px-4 pt-4 pb-2">
        <button
          type="button"
          onClick={openMenuDrawer}
          aria-label="Abrir menú"
          className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
        >
          <span className="material-symbols-outlined text-[22px]">menu</span>
        </button>

        <SilvenLogo variant="header" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={toggleDark}
            aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
          >
            <span className="material-symbols-outlined text-[20px]">
              {isDark ? 'light_mode' : 'dark_mode'}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => navigateTo('notificaciones')}
              aria-label="Notificaciones"
              className="relative inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
            >
              <span className="material-symbols-outlined text-[22px]">notifications</span>
              {unreadCount > 0 && (
                <span
                  role="status"
                  aria-label="Nuevas notificaciones"
                  className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-brand-red ring-2 ring-light-surface dark:ring-dark-surface"
                />
              )}
            </button>
          )}
        </div>
      </header>

      <main className="flex flex-col gap-4 lg:gap-6 px-4 lg:px-8 pt-2 lg:pt-8">
        {/* Personalized Greeting + Desktop Top Actions */}
        <section className="card-stagger-1 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl lg:text-[28px] font-bold tracking-tight text-light-on-surface dark:text-dark-on-surface">
              ¡Hola, {investor.firstName}!
            </h1>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Estado privado de tu inversión · Última actualización: {formatDateTimeAR(fundContext.lastUpdatedAt)}
            </p>
          </div>
          {isAdmin && (
            <div className="hidden lg:flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigateTo('notificaciones')}
                className="relative inline-flex items-center justify-center w-11 h-11 rounded-full bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-light-on-surface dark:text-dark-on-surface hover:border-brand-green transition-colors"
                aria-label="Ver notificaciones"
              >
                <span className="material-symbols-outlined text-[20px]">notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-brand-red" />
                )}
              </button>
            </div>
          )}
        </section>

        {/* Hero Dark Green Gradient Card */}
        <section className="card-stagger-1 relative overflow-hidden rounded-[20px] p-6 text-on-brand-dark shadow-lg bg-gradient-to-br from-brand-dark to-dark-surface dark:to-dark-surface-container border border-transparent dark:border-dark-outline">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-on-brand-dark">Tu saldo valuado</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  investor.hasProvisionalResults
                    ? 'bg-brand-green/20 text-brand-green border border-brand-green/35'
                    : 'bg-white/15 text-white'
                }`}
              >
                {investor.hasProvisionalResults ? 'Incluye provisional' : 'Definitivo'}
              </span>
            </div>
            <button
              type="button"
              onClick={toggleBalanceVisible}
              aria-label="Mostrar u ocultar saldo"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 text-on-brand-dark active:scale-95 transition-all duration-100"
            >
              <span className="material-symbols-outlined text-[18px]">
                {balanceVisible ? 'visibility' : 'visibility_off'}
              </span>
            </button>
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-[30px] lg:text-[36px] leading-tight font-bold tracking-tight text-on-brand-dark tabular-nums">
                  {balanceVisible ? (
                    <AnimatedNumber value={investor.currentBalanceARS} formatter={formatARS} duration={1100} />
                  ) : (
                    '••••••••'
                  )}
                </span>
                <span className="text-sm font-semibold text-on-brand-dark/90">ARS</span>
              </div>

              <p className="text-xs text-brand-green font-semibold tabular-nums">
                Equivalente: {mask(formatCrypto(investor.currentBalanceCrypto, fundContext.currency))}
              </p>

              <p className="text-xs text-on-brand-dark/80 tabular-nums">
                Inversión inicial: {mask(`${formatARS(investor.initialCapitalARS)} ARS`)}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold tabular-nums ${
                    isGainPositive
                      ? 'bg-brand-green text-on-brand-green'
                      : 'bg-loss text-on-loss'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    {isGainPositive ? 'arrow_upward' : 'arrow_downward'}
                  </span>
                  <span>
                    {balanceVisible
                      ? `${formatSignedARS(investor.totalNetGainARS)} | ${formatPct(investor.netReturnPct)}`
                      : '•••• | ••••'}
                  </span>
                </span>
                <span className="text-[11px] text-on-brand-dark/75">
                  Próximo cierre: {fundContext.nextMonthlyClose}
                </span>
              </div>
            </div>

            {/* Mini Sparkline Chart */}
            <svg
              width="104"
              height="64"
              viewBox="0 0 104 64"
              fill="none"
              className="shrink-0 lg:w-36 lg:h-20"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="sparkGradHero" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isGainPositive ? '#00C477' : '#C61829'} stopOpacity="0.35" />
                  <stop offset="100%" stopColor={isGainPositive ? '#00C477' : '#C61829'} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d={
                  isGainPositive
                    ? 'M4 54 C 18 52, 24 44, 34 45 C 46 46, 52 30, 64 31 C 74 32, 84 18, 96 10 L 96 60 L 4 60 Z'
                    : 'M4 16 C 18 20, 28 28, 40 30 C 54 32, 68 42, 96 52 L 96 60 L 4 60 Z'
                }
                fill="url(#sparkGradHero)"
              />
              <path
                d={
                  isGainPositive
                    ? 'M4 54 C 18 52, 24 44, 34 45 C 46 46, 52 30, 64 31 C 74 32, 84 18, 96 10'
                    : 'M4 16 C 18 20, 28 28, 40 30 C 54 32, 68 42, 96 52'
                }
                stroke={isGainPositive ? '#00C477' : '#C61829'}
                strokeWidth="2.5"
                strokeLinecap="round"
                className="sparkline-path"
              />
              <circle cx="96" cy={isGainPositive ? 10 : 52} r="4" fill={isGainPositive ? '#00C477' : '#C61829'} />
              <circle
                cx="96"
                cy={isGainPositive ? 10 : 52}
                r="7"
                fill={isGainPositive ? '#00C477' : '#C61829'}
                fillOpacity="0.28"
              />
            </svg>
          </div>

          {/* External investor transparent fee strip */}
          {investor.category === 'external' && (
            <div className="mt-4 pt-3 border-t border-white/15 grid grid-cols-3 gap-2 text-[11px] tabular-nums">
              <div>
                <span className="text-white/70 block">Ganancia bruta</span>
                <span className="font-semibold text-white">
                  {mask(formatSignedARS(investor.totalGrossGainARS))}
                </span>
              </div>
              <div>
                <span className="text-white/70 block">
                  Comisión ({investor.commissionRate}%)
                </span>
                <span className="font-semibold text-white/90">
                  {mask(investor.totalCommissionARS > 0 ? `-${formatARS(investor.totalCommissionARS)}` : '$0,00')}
                </span>
              </div>
              <div className="text-right">
                <span className="text-white/70 block">Ganancia neta</span>
                <span className={`font-bold ${isGainPositive ? 'text-brand-green' : 'text-[#FF8A95]'}`}>
                  {mask(formatSignedARS(investor.totalNetGainARS))}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* 4 Quick Actions (Administrator only — regular investors only see their values screen) */}
        {isAdmin && (
          <section className="card-stagger-2 grid grid-cols-4 gap-2 lg:gap-4" aria-label="Accesos rápidos">
            <button
              type="button"
              onClick={() => navigateTo('resumen', { resumenTab: 'general' })}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline shadow-xs hover:border-brand-green active:scale-95 transition-all duration-100"
            >
              <span className="material-symbols-outlined text-[22px] text-light-secondary dark:text-dark-secondary">
                bar_chart
              </span>
              <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Resumen
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('operaciones')}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline shadow-xs hover:border-brand-green active:scale-95 transition-all duration-100"
            >
              <span className="material-symbols-outlined text-[22px] text-light-secondary dark:text-dark-secondary">
                swap_vert
              </span>
              <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Operaciones
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('resumen', { resumenTab: 'rendimiento' })}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline shadow-xs hover:border-brand-green active:scale-95 transition-all duration-100"
            >
              <span className="material-symbols-outlined text-[22px] text-light-secondary dark:text-dark-secondary">
                pie_chart
              </span>
              <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Rendimiento
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('reportes')}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline shadow-xs hover:border-brand-green active:scale-95 transition-all duration-100"
            >
              <span className="material-symbols-outlined text-[22px] text-light-secondary dark:text-dark-secondary">
                description
              </span>
              <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Reportes
              </span>
            </button>
          </section>
        )}

        {/* Responsive 2-column grid on desktop for Performance & Private Share */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6">
          {/* Card 2: Rendimiento de tu inversión */}
          <article className="card-stagger-3 bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-6 shadow-xs flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Rendimiento de tu inversión
              </h2>
              <span className="text-[11px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {investor.hasProvisionalResults ? 'Estimado' : 'Confirmado'}
              </span>
            </div>

            <div className="grid grid-cols-3 divide-x divide-light-outline dark:divide-dark-outline">
              <div className="pr-2">
                <p className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                  Ganancia neta
                </p>
                <p
                  className={`text-[15px] lg:text-lg font-bold tabular-nums ${
                    isGainPositive
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-loss'
                  }`}
                >
                  {balanceVisible ? (
                    <AnimatedNumber value={investor.totalNetGainARS} formatter={formatSignedARS} />
                  ) : (
                    '••••••'
                  )}
                </p>
              </div>
              <div className="px-2 text-center">
                <p className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                  Rendimiento
                </p>
                <p
                  className={`text-[15px] lg:text-lg font-bold tabular-nums ${
                    isGainPositive
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-loss'
                  }`}
                >
                  {balanceVisible ? (
                    <AnimatedNumber value={investor.netReturnPct} formatter={formatPct} />
                  ) : (
                    '••••'
                  )}
                </p>
              </div>
              <div className="pl-2 text-right">
                <p className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                  Participación
                </p>
                <p className="text-[15px] lg:text-lg font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  <AnimatedNumber value={investor.sharePct} formatter={formatShare} />
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-light-outline dark:border-dark-outline text-xs tabular-nums">
              <div>
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant block text-[11px]">
                  Semanal
                </span>
                <span
                  className={`font-semibold ${
                    fundContext.weeklyEvolutionPct >= 0
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-loss'
                  }`}
                >
                  {formatPct(fundContext.weeklyEvolutionPct)}
                </span>
              </div>
              <div className="text-center">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant block text-[11px]">
                  Mensual
                </span>
                <span
                  className={`font-semibold ${
                    fundContext.monthlyEvolutionPct >= 0
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-loss'
                  }`}
                >
                  {formatPct(fundContext.monthlyEvolutionPct)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant block text-[11px]">
                  Histórico
                </span>
                <span
                  className={`font-semibold ${
                    fundContext.historicalEvolutionPct >= 0
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-loss'
                  }`}
                >
                  {formatPct(fundContext.historicalEvolutionPct)}
                </span>
              </div>
            </div>
          </article>

          {/* Card 3: Private Share in Common Pool (NO OTHER INVESTORS EXPOSED) */}
          <article className="card-stagger-4 bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 lg:p-6 shadow-xs">
            <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface mb-3 lg:mb-4">
              Tu participación en la cuenta común
            </h2>
            <div className="flex items-center gap-4">
              {/* Interactive Radial Donut */}
              <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                <svg
                  viewBox="0 0 100 100"
                  className="w-full h-full -rotate-90"
                  role="img"
                  aria-label={`Tu participación ${formatShare(investor.sharePct)}`}
                >
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    fill="none"
                    stroke={isDark ? '#2A3230' : '#DCE4E0'}
                    strokeWidth={selectedSlice === 'rest' ? 14 : 12}
                    className="cursor-pointer transition-all duration-200"
                    onClick={() => setSelectedSlice('rest')}
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    fill="none"
                    stroke="#00C477"
                    strokeWidth={selectedSlice === 'own' ? 13 : 10}
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={activeDashOffset}
                    className="cursor-pointer transition-all duration-500"
                    onClick={() => setSelectedSlice('own')}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-lg font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {formatShare(selectedSlice === 'own' ? investor.sharePct : restPct)}
                  </span>
                </div>
              </div>

              {/* Strictly Private Investor Breakdown */}
              <div className="flex-1 flex flex-col gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedSlice('own')}
                  className={`flex items-center justify-between gap-2 text-left rounded-lg px-1.5 py-0.5 -mx-1.5 transition-colors ${
                    selectedSlice === 'own' ? 'bg-light-surface-container/80 dark:bg-dark-surface/60' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-brand-green" />
                    <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      Tu participación ({formatShare(investor.sharePct)})
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface tabular-nums shrink-0">
                    {mask(formatARS(investor.currentBalanceARS))}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedSlice('rest')}
                  className={`flex items-center justify-between gap-2 text-left rounded-lg px-1.5 py-0.5 -mx-1.5 transition-colors ${
                    selectedSlice === 'rest' ? 'bg-light-surface-container/80 dark:bg-dark-surface/60' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-light-outline dark:bg-dark-outline" />
                    <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      Resto del fondo común
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
                    {formatShare(restPct)}
                  </span>
                </button>

                <div className="border-t border-light-outline dark:border-dark-outline pt-1.5 flex items-center justify-between text-xs">
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Aportes / Retiros propios
                  </span>
                  <span className="font-semibold text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {mask(`${formatARS(investor.totalContributionsARS)} / ${formatARS(investor.totalWithdrawalsARS)}`)}
                  </span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </main>
    </div>
  );
};
