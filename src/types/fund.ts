export type ScreenId =
  | 'login'
  | 'inicio'
  | 'resumen'
  | 'operaciones'
  | 'movimientos'
  | 'reportes'
  | 'notificaciones'
  | 'control';

export type ResumenTabId = 'general' | 'rendimiento' | 'movimientos';

export type TimePeriod = '1D' | '1S' | '1M' | '3M' | '6M' | '1A' | 'Hist.';

export type MovementKind =
  | 'ganancia'
  | 'perdida'
  | 'aporte'
  | 'comision'
  | 'ajuste'
  | 'retiro';

export interface AuthUser {
  id: string;
  name: string;
  firstName: string;
  email: string;
  role: 'admin' | 'investor';
  category: 'founder' | 'external';
}

export interface ComputedInvestor {
  id: string;
  username?: string | null;
  name: string;
  firstName: string;
  email: string;
  role: 'admin' | 'investor';
  category: 'founder' | 'external';
  commissionRate: number;
  initialCapitalARS: number;
  additionalContributionsARS: number;
  totalContributionsARS: number;
  totalWithdrawalsARS: number;
  sharePct: number;
  units: number;
  highWaterMarkARS: number;
  finalizedBalanceARS: number;
  finalizedGrossGainARS: number;
  finalizedFeesPaidARS: number;
  finalizedNetGainARS: number;
  provisionalGrossGainARS: number;
  provisionalEstimatedFeeARS: number;
  provisionalNetGainARS: number;
  hasProvisionalResults: boolean;
  totalGrossGainARS: number;
  totalCommissionARS: number;
  totalNetGainARS: number;
  currentBalanceARS: number;
  currentBalanceCrypto: number;
  netReturnPct: number;
  pushEnabled: boolean;
}

export interface Operation {
  id: string;
  asset: string;
  icon: string;
  dateLabel: string;
  timeLabel: string;
  typeLabel: string;
  status: 'Cerrada' | 'Abierta';
  capitalARS: number;
  resultARS: number;
  resultPct: number;
}

export interface Movement {
  id: string;
  kind: MovementKind;
  icon: string;
  title: string;
  subtitle: string;
  amountARS: number;
  resultingBalanceARS: number;
  movementDate: string;
  status: 'provisional' | 'final';
}

export interface AppNotification {
  id: string;
  icon: string;
  title: string;
  message: string;
  timeLabel: string;
  unread: boolean;
  tone: 'positive' | 'neutral';
}

export interface EvolutionEntry {
  startDate: string;
  endDate: string;
  monthKey: string;
  status: 'provisional' | 'closed';
  grossGainARS: number;
  feeARS: number;
  netGainARS: number;
  sharePct: number;
}

export interface InvestorDashboardData {
  investor: ComputedInvestor;
  fundContext: {
    exchangeRate: number;
    baseExchangeRate: number;
    currency: 'USDT' | 'USDC';
    totalCommonEquityARS: number;
    fundReturnPct: number;
    lastUpdatedAt: string;
    nextMonthlyClose: string;
    weeklyEvolutionPct: number;
    monthlyEvolutionPct: number;
    historicalEvolutionPct: number;
  };
  evolutionHistory: EvolutionEntry[];
  movements: Movement[];
  notifications: AppNotification[];
  operations: Operation[];
}

export interface SilvenLedgerRow {
  id: string;
  kind: 'generated' | 'liquidated' | 'withdrawn' | 'reinvested';
  title: string;
  month_key: string | null;
  amount_ars: number;
  notes: string;
  created_at: string;
}

export interface PeriodResultItem {
  id: string;
  month_key: string;
  start_date: string;
  end_date: string;
  mode: 'balance_diff' | 'direct_net';
  currency: 'USDT' | 'USDC';
  previous_balance_crypto: number;
  current_balance_crypto: number;
  contributions_ars: number;
  withdrawals_ars: number;
  exchange_rate: number;
  net_result_crypto: number;
  net_result_ars: number;
  status: 'provisional' | 'closed';
  notes: string;
  proof_image: string | null;
  created_at: string;
}

export interface ValuationSnapshot {
  id: string;
  snapshotDate: string;
  eventType: string;
  description: string;
  investorsEquityARS: number;
  hyperliquidBalanceARS: number;
  navPerUnit: number;
  shares: { investorId: string; name: string; sharePct: number; balanceARS: number }[];
  createdAt: string;
}

export interface CommissionHistoryItem {
  id: string;
  investorId: string;
  investorName: string;
  oldRate: number;
  newRate: number;
  note: string;
  changedAt: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  title: string;
  details: string;
  dateLabel: string;
  author: string;
  createdAt: string;
}

export interface AdminOverviewData {
  exchangeRate: number;
  baseExchangeRate: number;
  currency: 'USDT' | 'USDC';
  lastUpdatedAt: string;
  adminRemainingSeconds: number;
  investors: ComputedInvestor[];
  summary: {
    totalCapitalManagedARS: number;
    hyperliquidRealBalanceARS: number;
    hyperliquidRealBalanceCrypto: number;
    foundersCapitalARS: number;
    externalCapitalARS: number;
    activeInvestorsCount: number;
    accumulatedProfitLossARS: number;
    weeklyReturnPct: number;
    monthlyReturnPct: number;
    silvenPendingCommissionsARS: number;
    silvenEstimatedProvisionalARS: number;
    silvenAccumulatedRevenueARS: number;
    silvenGeneratedTotalARS: number;
    silvenWithdrawnCommissionsARS: number;
    silvenReinvestedCommissionsARS: number;
    reconciliationDiffARS: number;
    lastUpdatedAt: string;
    currentMonthKey: string;
    openProvisionalCount: number;
  };
  silvenLedger: SilvenLedgerRow[];
  silvenMonthlySeries: { monthKey: string; confirmedARS: number; estimatedARS: number }[];
  periodResults: PeriodResultItem[];
  lockedPeriods: {
    month_key: string;
    closed_at: string;
    total_net_result_ars: number;
    total_commissions_ars: number;
    investors_equity_ars: number;
    hyperliquid_balance_ars: number;
  }[];
  auditLog: AuditLogItem[];
  valuationSnapshots: ValuationSnapshot[];
  commissionHistory: CommissionHistoryItem[];
}

export interface ResultPreviewResponse {
  requiresValuation: boolean;
  missingValuationDates?: string[];
  message?: string;
  monthKey?: string;
  mode?: 'balance_diff' | 'direct_net';
  currency?: 'USDT' | 'USDC';
  exchangeRate?: number;
  contributionsARS?: number;
  withdrawalsARS?: number;
  netResultCrypto?: number;
  netResultARS?: number;
  isProfit?: boolean;
  totalEstimatedCommissionARS?: number;
  newInvestorsEquityARS?: number;
  newHyperliquidBalanceARS?: number;
  allocations?: {
    investorId: string;
    investorName: string;
    category: 'founder' | 'external';
    commissionRate: number;
    sharePct: number;
    grossGainARS: number;
    estimatedFeeARS: number;
    netGainARS: number;
    previousBalanceARS: number;
    newBalanceARS: number;
  }[];
}

export interface MonthlyClosePreviewResponse {
  monthKey: string;
  periodsCount: number;
  totalNetResultARS: number;
  totalCommissionsARS: number;
  totalInvestorsEquityAfterARS: number;
  silvenPendingAfterARS: number;
  hyperliquidBalanceAfterARS: number;
  settlements: {
    investorId: string;
    investorName: string;
    category: 'founder' | 'external';
    commissionRate: number;
    previousSharePct: number;
    newSharePct: number;
    grossGainARS: number;
    commissionARS: number;
    netGainARS: number;
    newFinalizedBalanceARS: number;
    newHighWaterMarkARS: number;
  }[];
}
