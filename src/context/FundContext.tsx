import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest, createIdempotencyKey, resolveApiUrl } from '../api/client';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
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
const SESSION_TOKEN_KEY = 'silven_auth_token_v1';
const SESSION_REFRESH_KEY = 'silven_auth_refresh_v1';
const ADMIN_INACTIVITY_MS = 5 * 60 * 1000;

function readStoredSession(): { token: string | null; refreshToken: string | null } {
  try {
    return {
      token: sessionStorage.getItem(SESSION_TOKEN_KEY),
      refreshToken: sessionStorage.getItem(SESSION_REFRESH_KEY),
    };
  } catch {
    return { token: null, refreshToken: null };
  }
}

function saveStoredSession(token: string | null, refreshToken?: string | null): void {
  try {
    if (token) sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    else sessionStorage.removeItem(SESSION_TOKEN_KEY);
    if (refreshToken) sessionStorage.setItem(SESSION_REFRESH_KEY, refreshToken);
    else if (refreshToken === null) sessionStorage.removeItem(SESSION_REFRESH_KEY);
  } catch {
    // ignore
  }
}

export type SyncStatus = 'synced' | 'syncing' | 'offline';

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
  syncStatus: SyncStatus;
  lastSyncedAtUTC: string | null;
  isOnline: boolean;
  isStaleOffline: boolean;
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
  manualRefresh: (showFeedback?: boolean) => Promise<void>;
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
  updateInvestorValues: (
    investorId: string,
    payload: {
      name?: string;
      username?: string;
      initialCapitalARS: number;
      totalContributionsARS: number;
      totalWithdrawalsARS: number;
      currentBalanceARS: number;
      commissionRate: number;
      note?: string;
    }
  ) => Promise<void>;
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
  // Security: Auth token is kept only in memory + sessionStorage (purged on logout).
  // Private financial balances and records are never stored in localStorage.
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [investorData, setInvestorData] = useState<InvestorDashboardData | null>(null);
  const [adminData, setAdminData] = useState<AdminOverviewData | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(false);
  const [pinModalOpen, setPinModalOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [restoringSession, setRestoringSession] = useState<boolean>(true);
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('login');
  const [resumenTab, setResumenTab] = useState<ResumenTabId>('general');
  const [isDark, setIsDark] = useState<boolean>(loadInitialTheme);
  const [balanceVisible, setBalanceVisible] = useState<boolean>(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced'
  );
  const [lastSyncedAtUTC, setLastSyncedAtUTC] = useState<string | null>(null);

  const inactivityTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const realtimeDebounceRef = useRef<number | null>(null);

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

  const navigateTo = useCallback(
    (screen: ScreenId, options?: { resumenTab?: ResumenTabId }) => {
      if (user && user.role !== 'admin' && screen !== 'login' && screen !== 'inicio') {
        setCurrentScreen('inicio');
        return;
      }
      if (options?.resumenTab) setResumenTab(options.resumenTab);
      setCurrentScreen(screen);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [user]
  );

  const ensureOnlineForMutation = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setSyncStatus('offline');
      throw new ApiError(
        'Sin conexión a internet. Los movimientos financieros requieren validación en la nube.',
        0,
        { code: 'OFFLINE_NETWORK' }
      );
    }
  }, []);

  const refreshInvestorData = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      if (!activeToken) return;
      setSyncStatus('syncing');
      try {
        const data = await apiRequest<InvestorDashboardData>('/api/investor/dashboard', {
          token: activeToken,
        });
        setInvestorData(data);
        setLastSyncedAtUTC(new Date().toISOString());
        setIsOnline(true);
        setSyncStatus('synced');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'OFFLINE_NETWORK') {
          setIsOnline(false);
          setSyncStatus('offline');
        }
        throw err;
      }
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
      } else if (err instanceof ApiError && err.code === 'OFFLINE_NETWORK') {
        setIsOnline(false);
        setSyncStatus('offline');
      }
      throw err;
    },
    [showToast]
  );

  const refreshAdminData = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      if (!activeToken) return;
      setSyncStatus('syncing');
      try {
        const data = await apiRequest<AdminOverviewData>('/api/admin/overview', {
          token: activeToken,
        });
        setAdminData(data);
        setLastSyncedAtUTC(new Date().toISOString());
        setIsOnline(true);
        setSyncStatus('synced');
      } catch (err) {
        handleAdminApiError(err);
      }
    },
    [token, handleAdminApiError]
  );

  const manualRefresh = useCallback(
    async (showFeedback = false) => {
      if (!token) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        setSyncStatus('offline');
        if (showFeedback) {
          showToast('Sin conexión a internet. No se pudieron actualizar los datos.');
        }
        return;
      }
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setSyncStatus('syncing');
      try {
        if (adminUnlocked) {
          await Promise.all([refreshInvestorData(token), refreshAdminData(token)]);
        } else {
          await refreshInvestorData(token);
        }
        setLastSyncedAtUTC(new Date().toISOString());
        setIsOnline(true);
        setSyncStatus('synced');
        if (showFeedback) {
          showToast('Datos actualizados desde la nube');
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'OFFLINE_NETWORK') {
          setIsOnline(false);
          setSyncStatus('offline');
          if (showFeedback) {
            showToast('Sin conexión a internet. Mostrando última información sincronizada.');
          }
        } else if (showFeedback) {
          showToast(
            err instanceof Error ? err.message : 'No se pudieron actualizar los datos.'
          );
        }
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [token, adminUnlocked, refreshInvestorData, refreshAdminData, showToast]
  );

  const scheduleRealtimeSync = useCallback(() => {
    if (realtimeDebounceRef.current) {
      window.clearTimeout(realtimeDebounceRef.current);
    }
    realtimeDebounceRef.current = window.setTimeout(() => {
      void manualRefresh(false);
    }, 250);
  }, [manualRefresh]);

  // Network status & app resume auto-sync (visibilitychange, focus, online/offline)
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (token) {
        showToast('Conexión recuperada · Sincronizando datos...');
        void manualRefresh(false);
      } else {
        setSyncStatus('synced');
      }
    };
    const onOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && token && navigator.onLine) {
        void manualRefresh(false);
      }
    };
    const onFocus = () => {
      if (token && navigator.onLine) {
        void manualRefresh(false);
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [token, manualRefresh, showToast]);

  // Bidirectional Realtime Subscription: Supabase Realtime (cloud) or SSE (local dev)
  useEffect(() => {
    if (!token || !user) return;

    if (isSupabaseConfigured()) {
      if (token.startsWith('svs_')) {
        // Server-issued PostgreSQL session: sync automatically on visibility/focus/online + periodic cloud poll
        const interval = window.setInterval(() => {
          if (document.visibilityState === 'visible' && navigator.onLine) {
            void manualRefresh(false);
          }
        }, 15000);
        return () => {
          window.clearInterval(interval);
        };
      }
      const supabase = getSupabaseClient();
      if (!supabase) return;
      supabase.realtime.setAuth(token);

      const channel = supabase
        .channel(`silven-sync-${user.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'investors' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'movements' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'period_results' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'period_allocations' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'operations' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'silven_ledger' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, scheduleRealtimeSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'audit_log' }, scheduleRealtimeSync)
        .subscribe();

      return () => {
        if (realtimeDebounceRef.current) window.clearTimeout(realtimeDebounceRef.current);
        void supabase.removeChannel(channel);
      };
    }

    // Local Express SSE fallback for instant cross-tab / cross-device sync in local development
    if (typeof EventSource === 'undefined') return;
    const sseUrl = resolveApiUrl(`/api/realtime/events?token=${encodeURIComponent(token)}`);
    const es = new EventSource(sseUrl);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg?.type === 'sync') {
          scheduleRealtimeSync();
        }
      } catch {
        // ignore keepalive comments
      }
    };
    es.onerror = () => {
      if (!navigator.onLine) {
        setIsOnline(false);
        setSyncStatus('offline');
      }
    };

    return () => {
      if (realtimeDebounceRef.current) window.clearTimeout(realtimeDebounceRef.current);
      es.close();
    };
  }, [token, user, scheduleRealtimeSync]);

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
        void lockAdminPanel();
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

  // Restore verified session on page reload (never trusts client-side claims without server /api/auth/me check)
  useEffect(() => {
    let active = true;
    const restore = async () => {
      const stored = readStoredSession();
      if (!stored.token && !stored.refreshToken) {
        if (active) setRestoringSession(false);
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) setRestoringSession(false);
        return;
      }
      try {
        let activeToken = stored.token;
        let me: { user: AuthUser; adminUnlocked: boolean } | null = null;

        if (activeToken) {
          try {
            me = await apiRequest<{ user: AuthUser; adminUnlocked: boolean }>('/api/auth/me', {
              token: activeToken,
            });
          } catch {
            me = null;
          }
        }

        if (!me && stored.refreshToken) {
          try {
            const refreshed = await apiRequest<{
              token: string;
              refreshToken?: string;
              user: AuthUser;
              adminUnlocked: boolean;
            }>('/api/auth/refresh', {
              method: 'POST',
              body: { refreshToken: stored.refreshToken },
            });
            activeToken = refreshed.token;
            saveStoredSession(refreshed.token, refreshed.refreshToken ?? stored.refreshToken);
            me = { user: refreshed.user, adminUnlocked: refreshed.adminUnlocked };
          } catch {
            me = null;
          }
        }

        if (!active) return;
        if (me && activeToken) {
          setToken(activeToken);
          setUser(me.user);
          setAdminUnlocked(me.adminUnlocked);
          const dash = await apiRequest<InvestorDashboardData>('/api/investor/dashboard', {
            token: activeToken,
          });
          if (!active) return;
          setInvestorData(dash);
          setLastSyncedAtUTC(new Date().toISOString());
          setSyncStatus('synced');
          setCurrentScreen('inicio');
        } else {
          saveStoredSession(null, null);
        }
      } catch {
        saveStoredSession(null, null);
      } finally {
        if (active) setRestoringSession(false);
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, []);

  const login = async (email: string, password: string) => {
    ensureOnlineForMutation();
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        refreshToken?: string;
        user: AuthUser;
        adminUnlocked: boolean;
      }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      saveStoredSession(res.token, res.refreshToken ?? null);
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
    if (token && navigator.onLine) {
      await apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    // Strict security cleanup: purge all private session/financial state from memory and temporary storage
    saveStoredSession(null, null);
    try {
      sessionStorage.clear();
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    setInvestorData(null);
    setAdminData(null);
    setAdminUnlocked(false);
    setPinModalOpen(false);
    setLastSyncedAtUTC(null);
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
    ensureOnlineForMutation();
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
    ensureOnlineForMutation();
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
    ensureOnlineForMutation();
    await apiRequest('/api/investor/notifications/read-all', { method: 'POST', token });
    await refreshInvestorData();
    showToast('Notificaciones marcadas como leídas');
  };

  const markNotificationRead = async (id: string) => {
    ensureOnlineForMutation();
    await apiRequest(`/api/investor/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      token,
    });
    await refreshInvestorData();
  };

  const togglePushEnabled = async () => {
    ensureOnlineForMutation();
    const res = await apiRequest<{ pushEnabled: boolean }>('/api/investor/push-toggle', {
      method: 'POST',
      token,
    });
    await refreshInvestorData();
    showToast(res.pushEnabled ? 'Notificaciones push activadas' : 'Notificaciones push pausadas');
  };

  const fetchPeriodMovements = async (startDate: string, endDate: string) => {
    ensureOnlineForMutation();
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
    ensureOnlineForMutation();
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/results', {
        method: 'POST',
        token,
        body: payload,
        idempotencyKey: createIdempotencyKey('res'),
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Resultado provisional guardado y sincronizado en la nube');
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/investors', {
        method: 'POST',
        token,
        body: payload,
        idempotencyKey: createIdempotencyKey('inv'),
      });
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/contributions', {
        method: 'POST',
        token,
        body: payload,
        idempotencyKey: createIdempotencyKey('dep'),
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Aporte registrado y sincronizado');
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/withdrawals', {
        method: 'POST',
        token,
        body: payload,
        idempotencyKey: createIdempotencyKey('wd'),
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Retiro registrado y sincronizado');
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/adjustments', {
        method: 'POST',
        token,
        body: payload,
        idempotencyKey: createIdempotencyKey('adj'),
      });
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
    ensureOnlineForMutation();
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

  const updateInvestorValues = async (
    investorId: string,
    payload: {
      name?: string;
      username?: string;
      initialCapitalARS: number;
      totalContributionsARS: number;
      totalWithdrawalsARS: number;
      currentBalanceARS: number;
      commissionRate: number;
      note?: string;
    }
  ) => {
    ensureOnlineForMutation();
    try {
      await apiRequest(`/api/admin/investors/${encodeURIComponent(investorId)}/values`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      await Promise.all([refreshAdminData(), refreshInvestorData()]);
      showToast('Valores del inversor actualizados y sincronizados');
    } catch (err) {
      handleAdminApiError(err);
    }
  };

  const previewMonthlyClose = async (monthKey: string) => {
    ensureOnlineForMutation();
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/monthly-close', {
        method: 'POST',
        token,
        body: { monthKey },
        idempotencyKey: createIdempotencyKey(`close-${monthKey}`),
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
    ensureOnlineForMutation();
    try {
      await apiRequest('/api/admin/silven-treasury', {
        method: 'POST',
        token,
        body: { action, amountARS, notes },
        idempotencyKey: createIdempotencyKey('tres'),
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
    ensureOnlineForMutation();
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
  const isStaleOffline = !isOnline && Boolean(investorData || adminData);

  return (
    <FundContext.Provider
      value={{
        token,
        user,
        investorData,
        adminData,
        adminUnlocked,
        pinModalOpen,
        loading: loading || restoringSession,
        currentScreen,
        resumenTab,
        isDark,
        balanceVisible,
        unreadCount,
        toastMessage,
        syncStatus,
        lastSyncedAtUTC,
        isOnline,
        isStaleOffline,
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
        manualRefresh,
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
        updateInvestorValues,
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
