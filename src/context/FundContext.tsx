import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest } from '../api/client';
import type {
  AdminOverviewData,
  AuthUser,
  InvestorDashboardData,
  MonthlyClosePreviewResponse,
  ResultPreviewResponse,
  ResumenTabId,
  ScreenId,
} from '../types/fund';

const THEME_KEY = 'silven_trading_theme_v1';
const ADMIN_INACTIVITY_MS = 5 * 60 * 1000;

interface FundContextValue {
  token: string | null;
  user: AuthUser | null;
  investorData: InvestorDashboardData | null;
  adminData: AdminOverviewData | null;
  adminUnlocked: boolean;
  pinModalOpen: boolean;
  loading: boolean;
  currentScreen: ScreenId;
  resumenTab: ResumenTabId;
  isDark: boolean;
  balanceVisible: boolean;
  unreadCount: number;
  toastMessage: string | null;
  navigateTo: (screen: ScreenId, options?: { resumenTab?: ResumenTabId }) => void;
  setResumenTab: (tab: ResumenTabId) => void;
  toggleDark: () => void;
  toggleBalanceVisible: () => void;
  showToast: (msg: string) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  openControlPanelAccess: () => void;
  closePinModal: () => void;
  verifyAdminPin: (pin: string) => Promise<void>;
  changeAdminPin: (currentPin: string, newPin: string) => Promise<void>;
  lockAdminPanel: () => Promise<void>;
  refreshInvestorData: () => Promise<void>;
  refreshAdminData: () => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  togglePushEnabled: () => Promise<void>;
  fetchPeriodMovements: (
    startDate: string,
    endDate: string
  ) => Promise<{
    contributionsARS: number;
    withdrawalsARS: number;
    movementCount: number;
    missingValuationDates: string[];
  }>;
  previewResult: (payload: Record<string, unknown>) => Promise<ResultPreviewResponse>;
  saveResult: (payload: Record<string, unknown>) => Promise<void>;
  addInvestor: (payload: {
    name: string;
    email: string;
    password: string;
    category: 'founder' | 'external';
    commissionRate: number;
    initialCapitalARS: number;
    date?: string;
  }) => Promise<void>;
  recordContribution: (payload: {
    investorId: string;
    amountARS: number;
    date?: string;
    note?: string;
  }) => Promise<void>;
  recordWithdrawal: (payload: {
    investorId: string;
    amountARS: number;
    date?: string;
    note?: string;
  }) => Promise<void>;
  recordAdjustment: (payload: {
    investorId: string;
    amountARS: number;
    reason: string;
    date?: string;
  }) => Promise<void>;
  updateInvestorCommission: (investorId: string, commissionRate: number, note: string) => Promise<void>;
  previewMonthlyClose: (monthKey: string) => Promise<MonthlyClosePreviewResponse>;
  executeMonthlyClose: (monthKey: string) => Promise<void>;
  recordSilvenTreasury: (action: 'withdraw' | 'reinvest', amountARS: number, notes: string) => Promise<void>;
  updateExchangeRate: (exchangeRate: number) => Promise<void>;
}

const FundContext = createContext<FundContextValue | null>(null);

function loadInitialTheme(): boolean {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark';
  } catch {
    return false;
  }
}

export const FundProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Security: Bearer session token kept strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [investorData, setInvestorData] = useState<InvestorDashboardData | null>(null);
  const [adminData, setAdminData] = useState<AdminOverviewData | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(false);
  const [pinModalOpen, setPinModalOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('login');
  const [resumenTab, setResumenTab] = useState<ResumenTabId>('general');
  const [isDark, setIsDark] = useState<boolean>(loadInitialTheme);
  const [balanceVisible, setBalanceVisible] = useState<boolean>(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const inactivityTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  const navigateTo = useCallback((screen: ScreenId, options?: { resumenTab?: ResumenTabId }) => {
    if (options?.resumenTab) setResumenTab(options.resumenTab);
    setCurrentScreen(screen);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const refreshInvestorData = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      if (!activeToken) return;
      const data = await apiRequest<InvestorDashboardData>('/api/investor/dashboard', {
        token: activeToken,
      });
      setInvestorData(data);
    },
    [token]
  );

  const handleAdminApiError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.code === 'ADMIN_PIN_REQUIRED') {
        setAdminUnlocked(false);
        setAdminData(null);
        setCurrentScreen('inicio');
        showToast('Sesión administrativa cerrada por inactividad (5 min)');
      }
      throw err;
    },
    [showToast]
  );

  const refreshAdminData = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      if (!activeToken) return;
      try {
        const data = await apiRequest<AdminOverviewData>('/api/admin/overview', {
          token: activeToken,
        });
        setAdminData(data);
      } catch (err) {
        handleAdminApiError(err);
      }
    },
    [token, handleAdminApiError]
  );

  const lockAdminPanel = useCallback(async () => {
    if (token) {
      await apiRequest('/api/admin/lock', { method: 'POST', token }).catch(() => {});
    }
    setAdminUnlocked(false);
    setAdminData(null);
    if (currentScreen === 'control') {
      navigateTo('inicio');
    }
  }, [token, currentScreen, navigateTo]);

  // Automatic 5-minute administrative inactivity lock
  useEffect(() => {
    if (!adminUnlocked) {
      if (inactivityTimerRef.current) {
        window.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      return;
    }

    const resetTimer = () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = window.setTimeout(() => {
        lockAdminPanel();
        showToast('Sesión administrativa cerrada automáticamente tras 5 minutos de inactividad.');
      }, ADMIN_INACTIVITY_MS);
    };

    resetTimer();
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [adminUnlocked, lockAdminPanel, showToast]);

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: AuthUser;
        adminUnlocked: boolean;
      }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setToken(res.token);
      setUser(res.user);
      setAdminUnlocked(false);
      setAdminData(null);
      await refreshInvestorData(res.token);
      navigateTo('inicio');
      showToast(`¡Bienvenido/a, ${res.user.firstName}!`);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    if (token) {
      await apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setInvestorData(null);
    setAdminData(null);
    setAdminUnlocked(false);
    setPinModalOpen(false);
    navigateTo('login');
  };

  const openControlPanelAccess = () => {
    if (!user) return;
    if (user.role !== 'admin') {
      showToast('Acceso restringido: únicamente el administrador autorizado puede ingresar.');
      return;
    }
    if (adminUnlocked) {
      refreshAdminData()
        .then(() => navigateTo('control'))
        .catch(() => setPinModalOpen(true));
    } else {
      setPinModalOpen(true);
    }
  };

  const verifyAdminPin = async (pin: string) => {
    if (!token) throw new Error('Sesión no iniciada');
    await apiRequest<{ unlocked: boolean }>('/api/admin/pin/verify', {
      method: 'POST',
      token,
      body: { pin },
    });
    setAdminUnlocked(true);
    await refreshAdminData(token);
    setPinModalOpen(false);
    navigateTo('control');
  };

  const changeAdminPin = async (currentPin: string, newPin: string) => {
    try {
      await apiRequest('/api/admin/pin/change', {
        method: 'POST',
        token,
        body: { currentPin, newPin },
      });
      await refreshAdminData();
      showToast('PIN administrativo actualizado correctamente');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const markAllNotificationsRead = async () => {
    await apiRequest('/api/investor/notifications/read-all', { method: 'POST', token });
    await refreshInvestorData();
    showToast('Notificaciones marcadas como leídas');
  };

  const markNotificationRead = async (id: string) => {
    await apiRequest(`/api/investor/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      token,
    });
    await refreshInvestorData();
  };

  const togglePushEnabled = async () => {
    const res = await apiRequest<{ pushEnabled: boolean }>('/api/investor/push-toggle', {
      method: 'POST',
      token,
    });
    await refreshInvestorData();
    showToast(res.pushEnabled ? 'Notificaciones push activadas' : 'Notificaciones push pausadas');
  };

  const fetchPeriodMovements = async (startDate: string, endDate: string) => {
    try {
      return await apiRequest<{
        contributionsARS: number;
        withdrawalsARS: number;
        movementCount: number;
        missingValuationDates: string[];
      }>(
        `/api/admin/period-movements?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
        { token }
      );
    } catch (err) {
      return handleAdminApiError(err);
    }
  };

  const previewResult = async (payload: Record<string, unknown>) => {
    try {
      return await apiRequest<ResultPreviewResponse>('/api/admin/results/preview', {
        method: 'POST',
        token,
        body: payload,
      });
    } catch (err) {
      return handleAdminApiError(err);
    }
  };

  const saveResult = async (payload: Record<string, unknown>) => {
    try {
      await apiRequest('/api/admin/results', { method: 'POST', token, body: payload });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Resultado provisional guardado y distribuido correctamente');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const addInvestor = async (payload: {
    name: string;
    email: string;
    password: string;
    category: 'founder' | 'external';
    commissionRate: number;
    initialCapitalARS: number;
    date?: string;
  }) => {
    try {
      await apiRequest('/api/admin/investors', { method: 'POST', token, body: payload });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Inversor incorporado y cuotas recalculadas');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const recordContribution = async (payload: {
    investorId: string;
    amountARS: number;
    date?: string;
    note?: string;
  }) => {
    try {
      await apiRequest('/api/admin/contributions', { method: 'POST', token, body: payload });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Aporte registrado y participaciones actualizadas');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const recordWithdrawal = async (payload: {
    investorId: string;
    amountARS: number;
    date?: string;
    note?: string;
  }) => {
    try {
      await apiRequest('/api/admin/withdrawals', { method: 'POST', token, body: payload });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Retiro registrado y participaciones actualizadas');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const recordAdjustment = async (payload: {
    investorId: string;
    amountARS: number;
    reason: string;
    date?: string;
  }) => {
    try {
      await apiRequest('/api/admin/adjustments', { method: 'POST', token, body: payload });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Movimiento de ajuste auditable registrado');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const updateInvestorCommission = async (
    investorId: string,
    commissionRate: number,
    note: string
  ) => {
    try {
      await apiRequest(`/api/admin/investors/${encodeURIComponent(investorId)}/commission`, {
        method: 'PATCH',
        token,
        body: { commissionRate, note },
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Condición de comisión actualizada y auditada');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const previewMonthlyClose = async (monthKey: string) => {
    try {
      return await apiRequest<MonthlyClosePreviewResponse>('/api/admin/monthly-close/preview', {
        method: 'POST',
        token,
        body: { monthKey },
      });
    } catch (err) {
      return handleAdminApiError(err);
    }
  };

  const executeMonthlyClose = async (monthKey: string) => {
    try {
      await apiRequest('/api/admin/monthly-close', {
        method: 'POST',
        token,
        body: { monthKey },
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast(`Cierre mensual ${monthKey} consolidado y bloqueado`);
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const recordSilvenTreasury = async (
    action: 'withdraw' | 'reinvest',
    amountARS: number,
    notes: string
  ) => {
    try {
      await apiRequest('/api/admin/silven-treasury', {
        method: 'POST',
        token,
        body: { action, amountARS, notes },
      });
      await refreshAdminData();
      showToast(
        action === 'withdraw'
          ? 'Retiro de comisiones SILVEN registrado'
          : 'Reinversión de comisiones SILVEN registrada'
      );
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const updateExchangeRate = async (exchangeRate: number) => {
    try {
      await apiRequest('/api/admin/exchange-rate', {
        method: 'PATCH',
        token,
        body: { exchangeRate },
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Tipo de cambio actualizado');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const unreadCount = investorData
    ? investorData.notifications.filter((n) => n.unread).length
    : 0;

  return (
    <FundContext.Provider
      value={{
        token,
        user,
        investorData,
        adminData,
        adminUnlocked,
        pinModalOpen,
        loading,
        currentScreen,
        resumenTab,
        isDark,
        balanceVisible,
        unreadCount,
        toastMessage,
        navigateTo,
        setResumenTab,
        toggleDark: () => setIsDark((d) => !d),
        toggleBalanceVisible: () => setBalanceVisible((v) => !v),
        showToast,
        login,
        logout,
        openControlPanelAccess,
        closePinModal: () => setPinModalOpen(false),
        verifyAdminPin,
        changeAdminPin,
        lockAdminPanel,
        refreshInvestorData: () => refreshInvestorData(),
        refreshAdminData: () => refreshAdminData(),
        markAllNotificationsRead,
        markNotificationRead,
        togglePushEnabled,
        fetchPeriodMovements,
        previewResult,
        saveResult,
        addInvestor,
        recordContribution,
        recordWithdrawal,
        recordAdjustment,
        updateInvestorCommission,
        previewMonthlyClose,
        executeMonthlyClose,
        recordSilvenTreasury,
        updateExchangeRate,
      }}
    >
      {children}
    </FundContext.Provider>
  );
};

export function useFund(): FundContextValue {
  const ctx = useContext(FundContext);
  if (!ctx) throw new Error('useFund must be used within FundProvider');
  return ctx;
}
