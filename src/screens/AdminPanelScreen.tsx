import React, { useEffect, useRef, useState } from 'react';
import { AdminActionModal, type AdminActionType } from '../components/AdminActionModal';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { CargarResultadoModal } from '../components/CargarResultadoModal';
import { MonthlyCloseModal } from '../components/MonthlyCloseModal';
import { PullToRefresh } from '../components/PullToRefresh';
import { SilvenLogo } from '../components/SilvenLogo';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { useFund } from '../context/FundContext';
import type { ComputedInvestor } from '../types/fund';
import {
  downloadAdminFundReport,
  formatARS,
  formatCrypto,
  formatDateTimeAR,
  formatPct,
  formatShare,
  formatSignedARS,
} from '../utils/formatters';

type HistoryTab = 'auditoria' | 'valuaciones' | 'resultados' | 'comisiones';

export const AdminPanelScreen: React.FC = () => {
  const {
    adminData,
    adminUnlocked,
    isDark,
    toggleDark,
    navigateTo,
    lockAdminPanel,
    refreshAdminData,
    manualRefresh,
    isStaleOffline,
    lastSyncedAtUTC,
    showToast,
  } = useFund();

  const [actionModal, setActionModal] = useState<AdminActionType>(null);
  const [selectedInvestor, setSelectedInvestor] = useState<ComputedInvestor | null>(null);
  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [monthlyCloseOpen, setMonthlyCloseOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('auditoria');
  const [proofPreview, setProofPreview] = useState<string | null>(null);

  const historySectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!adminUnlocked) {
      navigateTo('inicio');
      return;
    }
    if (!adminData) {
      void refreshAdminData();
    }
  }, [adminUnlocked, adminData, navigateTo, refreshAdminData]);

  if (!adminUnlocked || !adminData) {
    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface flex items-center justify-center p-6">
        <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Cargando Administración...
        </p>
      </div>
    );
  }

  const { summary, investors, silvenMonthlySeries, silvenLedger, periodResults, auditLog, valuationSnapshots, commissionHistory } =
    adminData;

  const isAccumulatedPositive = summary.accumulatedProfitLossARS >= 0;
  const maxSilvenSeries = Math.max(
    1,
    ...silvenMonthlySeries.map((s) => s.confirmedARS + s.estimatedARS)
  );

  const scrollToHistory = () => {
    historySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const primaryActions = [
    {
      id: 'cargar',
      label: 'Cargar resultado',
      icon: 'add_chart',
      accent: true,
      onClick: () => setResultModalOpen(true),
    },
    {
      id: 'aporte',
      label: 'Registrar aporte',
      icon: 'south_west',
      accent: false,
      onClick: () => {
        setSelectedInvestor(null);
        setActionModal('aporte');
      },
    },
    {
      id: 'retiro',
      label: 'Registrar retiro',
      icon: 'north_east',
      accent: false,
      onClick: () => {
        setSelectedInvestor(null);
        setActionModal('retiro');
      },
    },
    {
      id: 'inversor',
      label: 'Agregar inversor',
      icon: 'person_add',
      accent: false,
      onClick: () => {
        setSelectedInvestor(null);
        setActionModal('inversor');
      },
    },
    {
      id: 'ajuste',
      label: 'Ajuste contable',
      icon: 'tune',
      accent: false,
      onClick: () => {
        setSelectedInvestor(null);
        setActionModal('ajuste');
      },
    },
    {
      id: 'cierre',
      label: 'Cierre mensual',
      icon: 'event_available',
      accent: false,
      onClick: () => setMonthlyCloseOpen(true),
    },
    {
      id: 'historial',
      label: 'Historial',
      icon: 'history',
      accent: false,
      onClick: scrollToHistory,
    },
  ];

  // Dynamic Donut segments for investor participation
  const donutPalette = ['#00C477', '#073B32', '#0E7C61', '#34D399', '#6EE7B7', '#115E59'];
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let cumulativeDash = 0;

  return (
    <div className="min-h-screen bg-light-surface-container dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface transition-colors duration-280 pb-12">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-light-surface/95 dark:bg-dark-surface-container/95 backdrop-blur border-b border-light-outline dark:border-dark-outline">
        <div className="max-w-6xl mx-auto px-4 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigateTo('inicio')}
              aria-label="Volver al panel inversor"
              className="w-10 h-10 rounded-full bg-light-surface-container dark:bg-dark-surface inline-flex items-center justify-center active:scale-95 transition-transform shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </button>
            <div className="hidden sm:block">
              <SilvenLogo variant="header" />
            </div>
            <div className="sm:border-l sm:border-light-outline sm:dark:border-dark-outline sm:pl-3 min-w-0">
              <h1 className="text-base font-bold leading-tight truncate">Administración</h1>
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                Cuenta común Hyperliquid · Cierre automático 5 min
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SyncStatusBadge compact />
            <button
              type="button"
              onClick={() => {
                downloadAdminFundReport(adminData);
                showToast('Reporte administrativo descargado');
              }}
              title="Descargar reporte consolidado"
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline dark:border-dark-outline text-xs font-semibold hover:border-light-secondary transition-colors active:scale-95"
            >
              <span className="material-symbols-outlined text-[17px] text-light-secondary dark:text-dark-secondary">
                description
              </span>
              <span className="hidden sm:inline">Reporte</span>
            </button>
            <button
              type="button"
              onClick={() => setActionModal('tipo_cambio')}
              className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline dark:border-dark-outline text-xs font-semibold tabular-nums hover:border-light-secondary transition-colors"
            >
              <span className="material-symbols-outlined text-[16px] text-light-secondary dark:text-dark-secondary">
                currency_exchange
              </span>
              <span>
                1 {adminData.currency} = {formatARS(adminData.exchangeRate)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActionModal('cambiar_pin')}
              title="Cambiar PIN"
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline dark:border-dark-outline text-xs font-semibold hover:border-light-secondary transition-colors active:scale-95"
            >
              <span className="material-symbols-outlined text-[17px]">pin</span>
              <span className="hidden sm:inline">PIN</span>
            </button>

            <button
              type="button"
              onClick={toggleDark}
              aria-label="Cambiar tema"
              className="w-9 h-9 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline dark:border-dark-outline inline-flex items-center justify-center active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined text-[18px]">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void lockAdminPanel()}
              title="Bloquear panel"
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl bg-negative-bg dark:bg-loss/15 text-loss text-xs font-semibold active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined text-[17px]">lock</span>
              <span className="hidden sm:inline">Bloquear</span>
            </button>
          </div>
        </div>
      </header>

      <PullToRefresh onRefresh={() => manualRefresh(true)}>
        {isStaleOffline && (
          <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 pt-4">
            <div
              role="alert"
              className="px-4 py-2.5 rounded-xl bg-negative-bg dark:bg-loss/15 border border-loss/30 text-xs text-loss font-medium flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">cloud_off</span>
              <span>
                Modo sin conexión: mostrando datos del {lastSyncedAtUTC ? formatDateTimeAR(lastSyncedAtUTC) : 'último registro'}. Los movimientos administrativos requieren conexión activa a la nube.
              </span>
            </div>
          </div>
        )}
        <main className="max-w-6xl mx-auto w-full px-4 lg:px-8 pt-6 flex flex-col gap-6">
        {/* Hero Card: Hyperliquid Real Balance + Capital Administrado + Reconciliation */}
        <section className="rounded-3xl bg-brand-forest text-white p-5 sm:p-7 shadow-lg relative overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-xs font-semibold text-white/80">
                  Saldo real cuenta común Hyperliquid
                </span>
                {summary.openProvisionalCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-brand-green/20 text-brand-green border border-brand-green/40">
                    Incluye {summary.openProvisionalCount} carga(s) provisional(es)
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-white">
                    Período consolidado
                  </span>
                )}
              </div>

              <div className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                <AnimatedNumber value={summary.hyperliquidRealBalanceARS} formatter={formatARS} />
                <span className="text-base sm:text-lg font-semibold text-white/75 ml-2">ARS</span>
              </div>
              <p className="text-sm font-semibold text-brand-green mt-1 tabular-nums">
                Equivalente: {formatCrypto(summary.hyperliquidRealBalanceCrypto, adminData.currency)} · TC{' '}
                {formatARS(adminData.exchangeRate)}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 lg:min-w-[440px]">
              <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10">
                <p className="text-[11px] text-white/75">Capital administrado</p>
                <p className="text-sm sm:text-base font-bold mt-0.5">
                  <AnimatedNumber value={summary.totalCapitalManagedARS} formatter={formatARS} />
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10">
                <p className="text-[11px] text-white/75">Ganancia / pérdida acum.</p>
                <p
                  className={`text-sm sm:text-base font-bold mt-0.5 ${
                    isAccumulatedPositive ? 'text-brand-green' : 'text-[#FF8A95]'
                  }`}
                >
                  <AnimatedNumber value={summary.accumulatedProfitLossARS} formatter={formatSignedARS} />
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10 col-span-2 sm:col-span-1">
                <p className="text-[11px] text-white/75">Última actualización</p>
                <p className="text-xs font-semibold mt-1 leading-snug">
                  {formatDateTimeAR(summary.lastUpdatedAt)}
                </p>
              </div>
            </div>
          </div>

          {/* Mandatory Accounting Reconciliation Strip */}
          <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-white/85">
              <span className="material-symbols-outlined text-[16px] text-brand-green">verified</span>
              Conciliación exacta: Patrimonio inversores ({formatARS(summary.totalCapitalManagedARS)}) + Comisiones SILVEN (
              {formatARS(summary.silvenPendingCommissionsARS + summary.silvenEstimatedProvisionalARS)}) = Saldo Hyperliquid
            </span>
            <span className="font-bold text-brand-green tabular-nums">
              Diferencia: {formatARS(summary.reconciliationDiffARS)}
            </span>
          </div>
        </section>

        {/* Primary Action Buttons (Fast Mobile & Desktop Administration) */}
        <section aria-label="Acciones principales">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {primaryActions.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={btn.onClick}
                className={`flex flex-col items-start justify-between gap-3 p-4 rounded-2xl border text-left active:scale-[0.97] transition-all shadow-sm ${
                  btn.accent
                    ? 'bg-brand-green text-on-brand-green border-transparent hover:brightness-95'
                    : 'bg-light-surface dark:bg-dark-surface-container border-light-outline dark:border-dark-outline hover:border-light-secondary'
                }`}
              >
                <span
                  className={`w-10 h-10 rounded-xl inline-flex items-center justify-center ${
                    btn.accent
                      ? 'bg-black/15 text-on-brand-green'
                      : 'bg-light-surface-container dark:bg-dark-surface text-light-secondary dark:text-dark-secondary'
                  }`}
                >
                  <span className="material-symbols-outlined text-[22px]">{btn.icon}</span>
                </span>
                <span className="text-xs sm:text-sm font-bold leading-tight">{btn.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* All Remaining Key Indicators Grid */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4" aria-label="Indicadores del fondo">
          <div className="p-4 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Capital socios fundadores
            </p>
            <p className="text-base sm:text-lg font-bold mt-1">
              <AnimatedNumber value={summary.foundersCapitalARS} formatter={formatARS} />
            </p>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              0% comisión de gestión
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Capital inversores externos
            </p>
            <p className="text-base sm:text-lg font-bold mt-1">
              <AnimatedNumber value={summary.externalCapitalARS} formatter={formatARS} />
            </p>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Inversores activos: <strong>{summary.activeInvestorsCount}</strong>
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Rendimiento semanal / mensual
            </p>
            <div className="flex items-baseline gap-2.5 mt-1">
              <span
                className={`text-base sm:text-lg font-bold tabular-nums ${
                  summary.weeklyReturnPct >= 0
                    ? 'text-light-secondary dark:text-dark-secondary'
                    : 'text-loss'
                }`}
              >
                {formatPct(summary.weeklyReturnPct)}
              </span>
              <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                sem.
              </span>
            </div>
            <p
              className={`text-xs font-semibold tabular-nums mt-0.5 ${
                summary.monthlyReturnPct >= 0
                  ? 'text-light-secondary dark:text-dark-secondary'
                  : 'text-loss'
              }`}
            >
              Mensual ({summary.currentMonthKey}): {formatPct(summary.monthlyReturnPct)}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Comisiones SILVEN TRADING
            </p>
            <p className="text-base sm:text-lg font-bold mt-1 text-light-secondary dark:text-dark-secondary">
              <AnimatedNumber value={summary.silvenPendingCommissionsARS} formatter={formatARS} />
            </p>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
              Acum. confirmados: {formatARS(summary.silvenAccumulatedRevenueARS)}
            </p>
          </div>
        </section>

        {/* Investors & Dynamic Shares Section */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Investors List (8 cols) */}
          <div className="lg:col-span-8 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">Inversores activos ({investors.length})</h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Participaciones dinámicas basadas en patrimonio neto valuado y protección High Water Mark
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedInvestor(null);
                  setActionModal('inversor');
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-light-surface-container dark:bg-dark-surface text-xs font-semibold hover:text-light-secondary transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]">person_add</span>
                <span>Nuevo inversor</span>
              </button>
            </div>

            <div className="flex flex-col gap-3">
              {investors.map((inv, idx) => {
                const isGain = inv.totalNetGainARS >= 0;
                const dotColor = donutPalette[idx % donutPalette.length];
                return (
                  <div
                    key={inv.id}
                    className="p-4 rounded-2xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/80 dark:border-dark-outline flex flex-col gap-3 transition-all"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: dotColor }}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold truncate">{inv.name}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                inv.category === 'founder'
                                  ? 'bg-brand-forest/15 text-brand-forest dark:bg-dark-primary/15 dark:text-dark-primary'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {inv.category === 'founder'
                                ? 'Socio fundador · 0%'
                                : `Inversor externo · ${inv.commissionRate}% com.`}
                            </span>
                            {inv.hasProvisionalResults && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                Provisional
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {inv.email} · Cuota: <strong>{formatShare(inv.sharePct)}</strong> · HWM:{' '}
                            {formatARS(inv.highWaterMarkARS)}
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="text-base font-extrabold tabular-nums">
                          {formatARS(inv.currentBalanceARS)}
                        </p>
                        <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {formatCrypto(inv.currentBalanceCrypto, adminData.currency)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-light-outline/60 dark:border-dark-outline/60">
                      <div>
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                          Aportes / Retiros
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatARS(inv.totalContributionsARS)} / {formatARS(inv.totalWithdrawalsARS)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                          Resultado bruto
                        </span>
                        <span
                          className={`font-semibold tabular-nums ${
                            inv.totalGrossGainARS >= 0
                              ? 'text-light-secondary dark:text-dark-secondary'
                              : 'text-loss'
                          }`}
                        >
                          {formatSignedARS(inv.totalGrossGainARS)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                          Comisión SILVEN
                        </span>
                        <span className="font-semibold tabular-nums">
                          {inv.totalCommissionARS > 0 ? `-${formatARS(inv.totalCommissionARS)}` : '$0,00'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                          Neto ({formatPct(inv.netReturnPct)})
                        </span>
                        <span
                          className={`font-bold tabular-nums ${
                            isGain ? 'text-light-secondary dark:text-dark-secondary' : 'text-loss'
                          }`}
                        >
                          {formatSignedARS(inv.totalNetGainARS)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-light-outline/50 dark:border-dark-outline/50">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvestor(inv);
                          setActionModal('editar_valores');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold active:scale-95 transition-transform"
                      >
                        <span className="material-symbols-outlined text-[15px]">edit</span>
                        <span>Editar valores</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvestor(inv);
                          setActionModal('aporte');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-xs font-semibold hover:border-brand-green transition-colors"
                      >
                        <span className="material-symbols-outlined text-[15px] text-light-secondary dark:text-dark-secondary">
                          south_west
                        </span>
                        <span>Aporte</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvestor(inv);
                          setActionModal('retiro');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline text-xs font-semibold hover:border-loss transition-colors"
                      >
                        <span className="material-symbols-outlined text-[15px] text-loss">
                          north_east
                        </span>
                        <span>Retiro</span>
                      </button>

                      {inv.category === 'external' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedInvestor(inv);
                            setActionModal('comision_inversor');
                          }}
                          className="text-xs font-semibold text-light-secondary dark:text-dark-secondary hover:underline inline-flex items-center gap-1 px-2 py-1"
                        >
                          <span className="material-symbols-outlined text-[15px]">percent</span>
                          <span>Comisión ({inv.commissionRate}%)</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Participation Distribution Chart (4 cols) */}
          <div className="lg:col-span-4 rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline p-5 flex flex-col justify-between gap-5">
            <div>
              <h2 className="text-base font-bold">Distribución de cuotas</h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Recálculo automático sobre el patrimonio neto común
              </p>
            </div>

            <div className="flex items-center justify-center py-2">
              <div className="relative w-44 h-44 flex items-center justify-center">
                <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    className="text-light-outline dark:text-dark-outline"
                    strokeWidth="12"
                  />
                  {investors.map((inv, idx) => {
                    const segLen = (inv.sharePct / 100) * circumference;
                    const dashOffset = -cumulativeDash;
                    cumulativeDash += segLen;
                    return (
                      <circle
                        key={inv.id}
                        cx="50"
                        cy="50"
                        r={radius}
                        fill="none"
                        stroke={donutPalette[idx % donutPalette.length]}
                        strokeWidth="12"
                        strokeDasharray={`${segLen} ${circumference}`}
                        strokeDashoffset={dashOffset}
                        className="transition-all duration-700"
                      />
                    );
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-lg font-extrabold tabular-nums">100%</span>
                  <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Capital común
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {investors.map((inv, idx) => (
                <div key={inv.id} className="flex items-center justify-between text-xs gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: donutPalette[idx % donutPalette.length] }}
                    />
                    <span className="truncate font-medium">{inv.name}</span>
                  </div>
                  <span className="font-bold tabular-nums shrink-0">{formatShare(inv.sharePct)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Independent SILVEN TRADING Revenue Account */}
        <section className="rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline p-5 sm:p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-light-secondary dark:text-dark-secondary">
                  account_balance
                </span>
                Cuenta de ingresos SILVEN TRADING
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                Cuenta contable independiente de los saldos personales de socios fundadores e inversores
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActionModal('silven_tesoreria')}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[17px]">payments</span>
              <span>Retirar / Reinvertir comisiones</span>
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Generadas total</p>
              <p className="text-sm font-bold tabular-nums mt-1">
                {formatARS(summary.silvenGeneratedTotalARS)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Pendientes cobro</p>
              <p className="text-sm font-bold tabular-nums mt-1 text-light-secondary dark:text-dark-secondary">
                {formatARS(summary.silvenPendingCommissionsARS)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Estimadas (sem.)</p>
              <p className="text-sm font-bold tabular-nums mt-1">
                {formatARS(summary.silvenEstimatedProvisionalARS)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Confirmadas (mes)</p>
              <p className="text-sm font-bold tabular-nums mt-1">
                {formatARS(summary.silvenAccumulatedRevenueARS)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Retiradas</p>
              <p className="text-sm font-bold tabular-nums mt-1">
                {formatARS(summary.silvenWithdrawnCommissionsARS)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70">
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Reinvertidas</p>
              <p className="text-sm font-bold tabular-nums mt-1">
                {formatARS(summary.silvenReinvestedCommissionsARS)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Animated Monthly Revenue Chart */}
            <div className="lg:col-span-7 p-4 rounded-2xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Ingresos mensuales y estimados de SILVEN TRADING</span>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-brand-forest dark:bg-brand-green inline-block" />
                    Confirmados
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-brand-green/45 inline-block" />
                    Estimados
                  </span>
                </div>
              </div>

              {silvenMonthlySeries.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant py-8 text-center">
                  Aún no hay comisiones generadas por inversores externos. Al incorporar inversores externos y cargar resultados positivos, la evolución aparecerá aquí.
                </p>
              ) : (
                <div className="flex items-end gap-4 h-36 pt-4 px-2">
                  {silvenMonthlySeries.map((item) => {
                    const total = item.confirmedARS + item.estimatedARS;
                    const confH = Math.max(4, Math.round((item.confirmedARS / maxSilvenSeries) * 100));
                    const estH =
                      item.estimatedARS > 0
                        ? Math.max(4, Math.round((item.estimatedARS / maxSilvenSeries) * 100))
                        : 0;
                    return (
                      <div key={item.monthKey} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                        <span className="text-[10px] font-semibold tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {formatARS(total)}
                        </span>
                        <div className="w-full max-w-[44px] flex flex-col justify-end h-24 rounded-t-lg overflow-hidden bg-light-outline/30 dark:bg-dark-outline/30">
                          {estH > 0 && (
                            <div
                              className="w-full bg-brand-green/50 transition-all duration-700"
                              style={{ height: `${estH}%` }}
                            />
                          )}
                          {item.confirmedARS > 0 && (
                            <div
                              className="w-full bg-brand-forest dark:bg-brand-green transition-all duration-700"
                              style={{ height: `${confH}%` }}
                            />
                          )}
                        </div>
                        <span className="text-[11px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {item.monthKey}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SILVEN Ledger History */}
            <div className="lg:col-span-5 p-4 rounded-2xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/70 dark:border-dark-outline/70 flex flex-col gap-3">
              <span className="text-xs font-semibold">Movimientos independientes de SILVEN TRADING</span>
              {silvenLedger.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant py-6 text-center">
                  Sin movimientos de comisiones registrados todavía.
                </p>
              ) : (
                <div className="flex flex-col gap-2 max-h-44 overflow-y-auto">
                  {silvenLedger.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-light-surface dark:bg-dark-surface-container border border-light-outline/60 dark:border-dark-outline/60 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{row.title}</p>
                        <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {row.notes || formatDateTimeAR(row.created_at)}
                        </p>
                      </div>
                      <span
                        className={`font-bold tabular-nums shrink-0 ${
                          row.kind === 'withdrawn'
                            ? 'text-loss'
                            : 'text-light-secondary dark:text-dark-secondary'
                        }`}
                      >
                        {row.kind === 'withdrawn' ? `-${formatARS(row.amount_ars)}` : `+${formatARS(row.amount_ars)}`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Historial Section (Auditoría, Valuaciones, Resultados, Comisiones) */}
        <section
          ref={historySectionRef}
          className="rounded-2xl bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold">Historial y auditoría</h2>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'auditoria', label: 'Auditoría' },
                  { id: 'resultados', label: 'Resultados cargados' },
                  { id: 'valuaciones', label: 'Valuaciones y cuotas' },
                  { id: 'comisiones', label: 'Comisiones' },
                ] as { id: HistoryTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryTab(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    historyTab === tab.id
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'bg-light-surface-container dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {historyTab === 'auditoria' && (
            <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
              {auditLog.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/60 dark:border-dark-outline/60 flex items-start justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-light-on-surface dark:text-dark-on-surface">
                      {item.title}
                    </p>
                    <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                      {item.details}
                    </p>
                  </div>
                  <div className="text-right shrink-0 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <p className="font-medium">{item.author}</p>
                    <p>{item.dateLabel}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {historyTab === 'resultados' && (
            <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
              {periodResults.map((pr) => (
                <div
                  key={pr.id}
                  className="p-3.5 rounded-xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/60 dark:border-dark-outline/60 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">
                        Período {pr.start_date} → {pr.end_date}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          pr.status === 'closed'
                            ? 'bg-brand-forest/15 text-brand-forest dark:bg-dark-primary/15 dark:text-dark-primary'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {pr.status === 'closed' ? 'Definitivo (cerrado)' : 'Provisional'}
                      </span>
                    </div>
                    <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                      {pr.mode === 'direct_net'
                        ? 'Carga directa'
                        : `Saldo ${pr.previous_balance_crypto} → ${pr.current_balance_crypto} ${pr.currency}`}{' '}
                      · TC {formatARS(pr.exchange_rate)}
                      {pr.notes ? ` · ${pr.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {pr.proof_image && (
                      <button
                        type="button"
                        onClick={() => setProofPreview(pr.proof_image)}
                        className="text-xs font-semibold text-light-secondary dark:text-dark-secondary underline"
                      >
                        Ver captura
                      </button>
                    )}
                    <div className="text-right tabular-nums">
                      <p
                        className={`font-bold ${
                          pr.net_result_ars >= 0
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatSignedARS(pr.net_result_ars)}
                      </p>
                      <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {formatCrypto(pr.net_result_crypto, pr.currency, true)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {historyTab === 'valuaciones' && (
            <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
              {valuationSnapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="p-3.5 rounded-xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/60 dark:border-dark-outline/60 text-xs flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {snap.snapshotDate} · {snap.description}
                    </span>
                    <span className="font-semibold tabular-nums">
                      Patrimonio: {formatARS(snap.investorsEquityARS)} · Cuotaparte: {snap.navPerUnit.toFixed(4)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {snap.shares.map((s) => (
                      <span
                        key={s.investorId}
                        className="px-2.5 py-1 rounded-lg bg-light-surface dark:bg-dark-surface-container border border-light-outline/60 dark:border-dark-outline/60 tabular-nums text-[11px]"
                      >
                        {s.name}: <strong>{formatShare(s.sharePct)}</strong> ({formatARS(s.balanceARS)})
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {historyTab === 'comisiones' && (
            <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
              {commissionHistory.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant py-6 text-center">
                  Sin cambios de comisiones registrados aún.
                </p>
              ) : (
                commissionHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-light-surface-container/60 dark:bg-dark-surface border border-light-outline/60 dark:border-dark-outline/60 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-bold">
                        {item.investorName}: {item.oldRate}% → {item.newRate}%
                      </p>
                      <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {item.note}
                      </p>
                    </div>
                    <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                      {formatDateTimeAR(item.changedAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </main>
      </PullToRefresh>

      {/* Modals */}
      <CargarResultadoModal open={resultModalOpen} onClose={() => setResultModalOpen(false)} />
      <MonthlyCloseModal open={monthlyCloseOpen} onClose={() => setMonthlyCloseOpen(false)} />
      <AdminActionModal
        action={actionModal}
        selectedInvestor={selectedInvestor}
        onClose={() => {
          setActionModal(null);
          setSelectedInvestor(null);
        }}
      />

      {/* Proof Image Lightbox */}
      {proofPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setProofPreview(null)}
        >
          <div className="max-w-2xl w-full bg-light-surface dark:bg-dark-surface rounded-2xl p-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Comprobante adjunto</span>
              <button
                type="button"
                onClick={() => setProofPreview(null)}
                className="w-8 h-8 rounded-full inline-flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <img src={proofPreview} alt="Comprobante de resultado" className="w-full max-h-[70vh] object-contain rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
};
