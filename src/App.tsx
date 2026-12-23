import React, { useEffect, useState } from 'react';
import { AdminPinModal } from './components/AdminPinModal';
import { AppShell } from './components/AppShell';
import { InstallAppButton } from './components/InstallAppButton';
import { FundProvider, useFund } from './context/FundContext';
import { AdminPanelScreen } from './screens/AdminPanelScreen';
import { InicioScreen } from './screens/InicioScreen';
import { LoginScreen } from './screens/LoginScreen';
import { MovimientosScreen } from './screens/MovimientosScreen';
import { NotificacionesScreen } from './screens/NotificacionesScreen';
import { OperacionesScreen } from './screens/OperacionesScreen';
import { ReportesScreen } from './screens/ReportesScreen';
import { ResumenScreen } from './screens/ResumenScreen';
import { applyServiceWorkerUpdate, registerServiceWorker } from './utils/pwa';

const AppRouter: React.FC = () => {
  const { user, currentScreen, toastMessage, showToast } = useFund();
  const [swUpdateReg, setSwUpdateReg] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    return registerServiceWorker((reg) => {
      setSwUpdateReg(reg);
    });
  }, []);

  const isAdmin = user?.role === 'admin';
  const hasBottomNav =
    Boolean(user) &&
    isAdmin &&
    currentScreen !== 'login' &&
    currentScreen !== 'control' &&
    currentScreen !== 'notificaciones';

  const renderScreen = () => {
    if (!user || currentScreen === 'login') {
      return <LoginScreen />;
    }

    // Strict investor restriction: non-admin investors ONLY see the first screen with their values
    if (!isAdmin) {
      return (
        <AppShell showBottomNav={false}>
          <InicioScreen />
        </AppShell>
      );
    }

    switch (currentScreen) {
      case 'control':
        return <AdminPanelScreen />;
      case 'inicio':
        return (
          <AppShell>
            <InicioScreen />
          </AppShell>
        );
      case 'resumen':
        return (
          <AppShell>
            <ResumenScreen />
          </AppShell>
        );
      case 'operaciones':
        return (
          <AppShell>
            <OperacionesScreen />
          </AppShell>
        );
      case 'movimientos':
        return (
          <AppShell>
            <MovimientosScreen />
          </AppShell>
        );
      case 'reportes':
        return (
          <AppShell>
            <ReportesScreen />
          </AppShell>
        );
      case 'notificaciones':
        return (
          <AppShell showBottomNav={false}>
            <NotificacionesScreen />
          </AppShell>
        );
      default:
        return (
          <AppShell>
            <InicioScreen />
          </AppShell>
        );
    }
  };

  return (
    <>
      {renderScreen()}

      {/* Controlled PWA Update Banner */}
      {swUpdateReg && (
        <div
          role="status"
          aria-live="polite"
          style={{ top: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }}
          className="fixed left-1/2 -translate-x-1/2 z-[65] flex items-center gap-3 px-4 py-2.5 rounded-full bg-brand-dark text-white border border-brand-green/40 shadow-xl text-xs font-semibold max-w-[92vw]"
        >
          <span className="truncate">Nueva versión de SILVEN TRADING disponible</span>
          <button
            type="button"
            onClick={() => applyServiceWorkerUpdate(swUpdateReg)}
            className="px-3 py-1 rounded-full bg-brand-green text-on-brand-green font-bold whitespace-nowrap active:scale-95 transition-transform"
          >
            Actualizar
          </button>
        </div>
      )}

      {/* Floating PWA Install Bubble */}
      <InstallAppButton
        hasBottomNav={hasBottomNav}
        onInstalled={() => showToast('SILVEN TRADING instalada en tu dispositivo')}
      />

      {/* Private Administration 4-Digit PIN Modal */}
      <AdminPinModal />

      {/* Global Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            bottom: hasBottomNav
              ? 'calc(5rem + env(safe-area-inset-bottom, 0px))'
              : 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
          }}
          className="fixed lg:!bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-full bg-brand-dark text-on-brand-dark border border-brand-green/30 text-xs font-semibold shadow-lg whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}
    </>
  );
};

export default function App() {
  return (
    <FundProvider>
      <AppRouter />
    </FundProvider>
  );
}
