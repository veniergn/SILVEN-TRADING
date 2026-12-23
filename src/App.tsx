import React from 'react';
import { AdminPinModal } from './components/AdminPinModal';
import { AppShell } from './components/AppShell';
import { FundProvider, useFund } from './context/FundContext';
import { AdminPanelScreen } from './screens/AdminPanelScreen';
import { InicioScreen } from './screens/InicioScreen';
import { LoginScreen } from './screens/LoginScreen';
import { MovimientosScreen } from './screens/MovimientosScreen';
import { NotificacionesScreen } from './screens/NotificacionesScreen';
import { OperacionesScreen } from './screens/OperacionesScreen';
import { ReportesScreen } from './screens/ReportesScreen';
import { ResumenScreen } from './screens/ResumenScreen';

const AppRouter: React.FC = () => {
  const { user, currentScreen, toastMessage } = useFund();

  const renderScreen = () => {
    if (!user || currentScreen === 'login') {
      return <LoginScreen />;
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

      {/* Private Control Panel 4-Digit PIN Modal */}
      <AdminPinModal />

      {/* Global Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-full bg-brand-dark text-on-brand-dark border border-brand-green/30 text-xs font-semibold shadow-lg whitespace-nowrap"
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
