import React, { useState } from 'react';
import { useFund } from '../context/FundContext';
import type { ScreenId } from '../types/fund';
import { downloadInvestorMonthlyReport, formatDateTimeAR, formatShare } from '../utils/formatters';
import { PullToRefresh } from './PullToRefresh';
import { SilvenLogo } from './SilvenLogo';
import { SyncStatusBadge } from './SyncStatusBadge';

interface AppShellProps {
  children: React.ReactNode;
  showBottomNav?: boolean;
}

export const AppShell: React.FC<AppShellProps> = ({ children, showBottomNav = true }) => {
  const {
    user,
    investorData,
    currentScreen,
    isDark,
    unreadCount,
    navigateTo,
    toggleDark,
    logout,
    openControlPanelAccess,
    showToast,
    manualRefresh,
    isStaleOffline,
    lastSyncedAtUTC,
  } = useFund();

  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [menuDrawerOpen, setMenuDrawerOpen] = useState(false);

  const isAdmin = user?.role === 'admin';
  const navItems: { id: ScreenId; label: string; icon: string }[] = isAdmin
    ? [
        { id: 'inicio', label: 'Inicio', icon: 'home' },
        { id: 'resumen', label: 'Resumen de inversión', icon: 'trending_up' },
        { id: 'operaciones', label: 'Operaciones', icon: 'candlestick_chart' },
        { id: 'movimientos', label: 'Movimientos', icon: 'history' },
        { id: 'reportes', label: 'Reportes', icon: 'description' },
        { id: 'notificaciones', label: 'Notificaciones', icon: 'notifications' },
      ]
    : [{ id: 'inicio', label: 'Mis valores', icon: 'home' }];

  const handleDownloadStatement = () => {
    if (!investorData) return;
    downloadInvestorMonthlyReport(
      investorData.investor,
      investorData.fundContext.exchangeRate,
      investorData.fundContext.currency,
      investorData.movements
    );
    setQuickModalOpen(false);
    showToast('Estado de cuenta descargado');
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface lg:bg-light-surface-container lg:dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex transition-colors duration-280">
      {/* Persistent Desktop Sidebar (lg and up) */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-light-surface dark:bg-dark-surface-container border-r border-light-outline dark:border-dark-outline flex-col justify-between p-6 sticky top-0 h-screen">
        <div className="flex flex-col gap-6">
          <button
            type="button"
            onClick={() => navigateTo('inicio')}
            className="flex items-start text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green rounded-lg"
          >
            <SilvenLogo variant="header" />
          </button>

          <nav className="flex flex-col gap-1" aria-label="Navegación del inversor">
            {navItems.map((item) => {
              const active = currentScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap active:scale-[0.98] ${
                    active
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`material-symbols-outlined text-[20px] ${active ? 'filled' : ''}`}
                    >
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'notificaciones' && unreadCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 text-[11px] font-bold rounded-full tabular-nums ${
                        active
                          ? 'bg-brand-green text-on-brand-green dark:bg-dark-surface dark:text-dark-primary'
                          : 'bg-brand-red text-white'
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Settings / Configuration section */}
          <div className="pt-4 border-t border-light-outline dark:border-dark-outline flex flex-col gap-1.5">
            <span className="px-3 text-[11px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Configuración
            </span>
            <button
              type="button"
              onClick={toggleDark}
              className="flex items-center gap-3 px-3 py-2 rounded-xl text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface text-sm font-medium transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[19px] text-light-secondary dark:text-dark-secondary">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
              <span>{isDark ? 'Modo claro' : 'Modo oscuro'}</span>
            </button>

            {/* Discrete Administración entry inside Configuración */}
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={openControlPanelAccess}
                className="flex items-center gap-3 px-3 py-2 rounded-xl text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface hover:text-light-on-surface dark:hover:text-dark-on-surface text-sm font-medium transition-colors whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[19px]">tune</span>
                <span>Administración</span>
              </button>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-light-outline dark:border-dark-outline flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{investorData?.investor.name || user?.name}</p>
            <p className="text-xs text-light-secondary dark:text-dark-secondary tabular-nums">
              {investorData?.investor.category === 'founder'
                ? 'Socio fundador'
                : 'Inversor'}{' '}
              · {investorData ? formatShare(investorData.investor.sharePct) : '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container dark:bg-dark-surface text-loss hover:bg-negative-bg dark:hover:bg-loss/20 transition-colors shrink-0 active:scale-95"
          >
            <span className="material-symbols-outlined text-[20px]">logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Discrete Cloud Sync Bar & Offline Outdated Data Notice */}
        <div className="w-full max-w-md lg:max-w-5xl mx-auto px-4 pt-3 flex items-center justify-between gap-2">
          <SyncStatusBadge />
          {isStaleOffline && (
            <span className="text-[11px] font-semibold text-loss truncate">
              Datos desactualizados · {lastSyncedAtUTC ? formatDateTimeAR(lastSyncedAtUTC) : 'Sin conexión'}
            </span>
          )}
        </div>

        {isStaleOffline && (
          <div className="w-full max-w-md lg:max-w-5xl mx-auto px-4 pt-2">
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-negative-bg dark:bg-loss/15 border border-loss/30 text-xs text-loss font-medium flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">cloud_off</span>
              <span>
                Sin conexión a internet. Estás viendo la última información sincronizada (
                {lastSyncedAtUTC ? formatDateTimeAR(lastSyncedAtUTC) : 'sin fecha'}). Al reconectarte se actualizará automáticamente.
              </span>
            </div>
          </div>
        )}

        <PullToRefresh onRefresh={() => manualRefresh(true)}>
          <div
            className={`w-full max-w-md lg:max-w-5xl mx-auto flex-1 flex flex-col ${
              showBottomNav ? 'pb-24 lg:pb-10' : 'pb-8'
            }`}
          >
            <MenuDrawerContext.Provider value={() => setMenuDrawerOpen(true)}>
              <QuickModalContext.Provider value={() => setQuickModalOpen(true)}>
                {children}
              </QuickModalContext.Provider>
            </MenuDrawerContext.Provider>
          </div>
        </PullToRefresh>
      </div>

      {/* Fixed Bottom Navigation Bar (Mobile < lg, admin only) */}
      {showBottomNav && isAdmin && (
        <nav
          aria-label="Navegación principal"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-light-surface dark:bg-dark-surface border-t border-light-outline dark:border-dark-outline"
        >
          <div className="max-w-md mx-auto grid grid-cols-5 items-center h-16 px-2">
            <button
              type="button"
              onClick={() => navigateTo('inicio')}
              aria-current={currentScreen === 'inicio' ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] active:scale-95 transition-transform ${
                currentScreen === 'inicio'
                  ? 'text-light-secondary dark:text-dark-secondary'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[22px] ${
                  currentScreen === 'inicio' ? 'filled' : ''
                }`}
              >
                home
              </span>
              <span className="text-[11px] font-medium leading-none">Inicio</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('resumen')}
              aria-current={currentScreen === 'resumen' ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] active:scale-95 transition-transform ${
                currentScreen === 'resumen'
                  ? 'text-light-secondary dark:text-dark-secondary'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[22px] ${
                  currentScreen === 'resumen' ? 'filled' : ''
                }`}
              >
                trending_up
              </span>
              <span className="text-[11px] font-medium leading-none">Portafolio</span>
            </button>

            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => setQuickModalOpen(true)}
                aria-label="Acciones rápidas"
                className="w-12 h-12 -mt-5 rounded-full bg-brand-green text-on-brand-green shadow-lg flex items-center justify-center active:scale-95 transition-transform duration-100"
              >
                <span className="material-symbols-outlined text-[26px]">add</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('movimientos')}
              aria-current={currentScreen === 'movimientos' ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] active:scale-95 transition-transform ${
                currentScreen === 'movimientos'
                  ? 'text-light-secondary dark:text-dark-secondary'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[22px] ${
                  currentScreen === 'movimientos' ? 'filled' : ''
                }`}
              >
                history
              </span>
              <span className="text-[11px] font-medium leading-none">Movimientos</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuDrawerOpen(true)}
              className="flex flex-col items-center justify-center gap-1 min-h-[44px] text-light-on-surface-variant dark:text-dark-on-surface-variant active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined text-[22px]">person</span>
              <span className="text-[11px] font-medium leading-none">Perfil</span>
            </button>
          </div>
        </nav>
      )}

      {/* Quick Actions Bottom Sheet (admin only) */}
      {quickModalOpen && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px]"
          onClick={() => setQuickModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-light-surface dark:bg-dark-surface rounded-t-3xl sm:rounded-2xl p-6 flex flex-col gap-3 shadow-xl border border-light-outline dark:border-dark-outline"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Acciones rápidas
              </h3>
              <button
                type="button"
                onClick={() => setQuickModalOpen(false)}
                aria-label="Cerrar"
                className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setQuickModalOpen(false);
                navigateTo('resumen');
              }}
              className="flex items-center gap-3 p-3.5 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container text-left active:scale-[0.98] transition-transform"
            >
              <span className="material-symbols-outlined text-light-secondary dark:text-dark-secondary">
                monitoring
              </span>
              <span className="text-sm font-semibold">Ver resumen de inversión</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadStatement}
              className="flex items-center gap-3 p-3.5 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container text-left active:scale-[0.98] transition-transform"
            >
              <span className="material-symbols-outlined text-light-secondary dark:text-dark-secondary">
                picture_as_pdf
              </span>
              <span className="text-sm font-semibold">Descargar estado de cuenta</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setQuickModalOpen(false);
                navigateTo('reportes');
              }}
              className="flex items-center gap-3 p-3.5 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container text-left active:scale-[0.98] transition-transform"
            >
              <span className="material-symbols-outlined text-light-secondary dark:text-dark-secondary">
                description
              </span>
              <span className="text-sm font-semibold">Reportes financieros</span>
            </button>
          </div>
        </div>
      )}

      {/* Profile / Settings Drawer (Mobile & Tablet) */}
      {menuDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-start bg-black/50 backdrop-blur-[2px]"
          onClick={() => setMenuDrawerOpen(false)}
        >
          <div
            className="w-72 bg-light-surface dark:bg-dark-surface h-full p-6 flex flex-col justify-between shadow-xl border-r border-light-outline dark:border-dark-outline"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <p className="text-base font-bold text-light-on-surface dark:text-dark-on-surface truncate">
                    {investorData?.investor.name || user?.name}
                  </p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {investorData?.investor.email || user?.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuDrawerOpen(false)}
                  aria-label="Cerrar menú"
                  className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant px-1">
                  Configuración y cuenta
                </span>

                <button
                  type="button"
                  onClick={toggleDark}
                  className="flex items-center gap-3 p-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-sm font-semibold text-left active:scale-[0.98] transition-transform"
                >
                  <span className="material-symbols-outlined text-light-secondary dark:text-dark-secondary">
                    {isDark ? 'light_mode' : 'dark_mode'}
                  </span>
                  <span>{isDark ? 'Cambiar a modo claro' : 'Alternar modo oscuro'}</span>
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuDrawerOpen(false);
                      navigateTo('notificaciones');
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-sm font-semibold text-left active:scale-[0.98] transition-transform"
                  >
                    <span className="material-symbols-outlined text-light-secondary dark:text-dark-secondary">
                      notifications
                    </span>
                    <span>Notificaciones</span>
                  </button>
                )}

                {/* Discrete Administración inside Configuración / Perfil */}
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuDrawerOpen(false);
                      openControlPanelAccess();
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-light-surface-container/70 dark:bg-dark-surface-container/70 border border-light-outline dark:border-dark-outline text-sm font-medium text-left text-light-on-surface-variant dark:text-dark-on-surface-variant active:scale-[0.98] transition-transform"
                  >
                    <span className="material-symbols-outlined text-[19px]">tune</span>
                    <span>Administración</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuDrawerOpen(false);
                    void logout();
                  }}
                  className="flex items-center gap-3 p-3 rounded-xl text-loss text-sm font-semibold text-left hover:bg-negative-bg dark:hover:bg-loss/15 transition-colors mt-2"
                >
                  <span className="material-symbols-outlined">logout</span>
                  <span>Cerrar sesión</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              SILVEN TRADING · CAPITAL CON VISIÓN
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export const MenuDrawerContext = React.createContext<() => void>(() => {});
export const QuickModalContext = React.createContext<() => void>(() => {});
