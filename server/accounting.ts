import type { DatabaseSync } from 'node:sqlite';
import { getSetting, runInTransaction, setSetting } from './db.ts';
import { hashSecret } from './security.ts';

export interface DbInvestor {
  id: string;
  name: string;
  first_name: string;
  email: string;
  password_hash: string;
  role: 'admin' | 'investor';
  category: 'founder' | 'external';
  commission_rate: number;
  initial_capital_ars: number;
  total_contributions_ars: number;
  total_withdrawals_ars: number;
  finalized_balance_ars: number;
  finalized_gross_gain_ars: number;
  finalized_fees_paid_ars: number;
  finalized_net_gain_ars: number;
  high_water_mark_ars: number;
  units: number;
  push_enabled: number;
  created_at: string;
}

export interface ComputedInvestorView {
  id: string;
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
  // Finalized figures
  finalizedBalanceARS: number;
  finalizedGrossGainARS: number;
  finalizedFeesPaidARS: number;
  finalizedNetGainARS: number;
  // Open provisional month figures
  provisionalGrossGainARS: number;
  provisionalEstimatedFeeARS: number;
  provisionalNetGainARS: number;
  hasProvisionalResults: boolean;
  // Live totals (finalized + provisional)
  totalGrossGainARS: number;
  totalCommissionARS: number;
  totalNetGainARS: number;
  currentBalanceARS: number;
  currentBalanceCrypto: number;
  netReturnPct: number;
  pushEnabled: boolean;
}

export interface PeriodResultRow {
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

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatARSServer(val: number): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatDateLabelServer(dateIso?: string): string {
  const d = dateIso ? new Date(dateIso) : new Date();
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${day} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Computes live investor balances, HWM-protected estimated fees for open provisional periods,
 * dynamic shares, and strict reconciliation with the Hyperliquid real balance.
 */
export function computeFundSnapshot(db: DatabaseSync) {
  const exchangeRate = parseFloat(getSetting(db, 'exchange_rate', '1785.7142857142858')) || 1785.7142857142858;
  const baseExchangeRate = parseFloat(getSetting(db, 'base_exchange_rate', String(exchangeRate))) || exchangeRate;
  const currency = (getSetting(db, 'hyperliquid_currency', 'USDT') as 'USDT' | 'USDC') || 'USDT';
  const lastUpdatedAt = getSetting(db, 'last_updated_at', new Date().toISOString());

  const silvenPendingCommissionsARS = parseFloat(getSetting(db, 'silven_pending_commissions_ars', '0')) || 0;
  const silvenLiquidatedCommissionsARS = parseFloat(getSetting(db, 'silven_liquidated_commissions_ars', '0')) || 0;
  const silvenWithdrawnCommissionsARS = parseFloat(getSetting(db, 'silven_withdrawn_commissions_ars', '0')) || 0;
  const silvenReinvestedCommissionsARS = parseFloat(getSetting(db, 'silven_reinvested_commissions_ars', '0')) || 0;

  const rawInvestors = db.prepare('SELECT * FROM investors ORDER BY created_at ASC').all() as unknown as DbInvestor[];
  const totalUnits = rawInvestors.reduce((sum, inv) => sum + inv.units, 0);

  // Sum provisional gross allocations per investor across all open (non-closed) period_results
  const provisionalRows = db.prepare(`
    SELECT pa.investor_id, COALESCE(SUM(pa.gross_gain_ars), 0) AS total_gross
    FROM period_allocations pa
    INNER JOIN period_results pr ON pr.id = pa.period_id
    WHERE pr.status = 'provisional'
    GROUP BY pa.investor_id
  `).all() as unknown as { investor_id: string; total_gross: number }[];

  const provisionalGrossMap = new Map<string, number>();
  for (const r of provisionalRows) {
    provisionalGrossMap.set(r.investor_id, r.total_gross);
  }

  const openProvisionalCount = (
    db.prepare(`SELECT COUNT(*) as c FROM period_results WHERE status = 'provisional'`).get() as { c: number }
  ).c;

  let provisionalEstimatedRevenueARS = 0;

  const investors: ComputedInvestorView[] = rawInvestors.map((inv) => {
    const sharePct = totalUnits > 0 ? round2((inv.units / totalUnits) * 100) : 0;
    const provisionalGross = round2(provisionalGrossMap.get(inv.id) || 0);

    // High Water Mark protection on open provisional cumulative gain:
    // Commission applies ONLY to the portion of (finalized_balance + provisionalGross) above high_water_mark_ars!
    const preFeeBalance = inv.finalized_balance_ars + provisionalGross;
    const eligibleAboveHWM = Math.max(0, preFeeBalance - inv.high_water_mark_ars);
    const effectiveFeeRate = inv.category === 'founder' ? 0 : Math.max(0, Math.min(100, inv.commission_rate));
    const provisionalEstimatedFee =
      effectiveFeeRate > 0 && provisionalGross > 0
        ? round2(Math.min(provisionalGross, eligibleAboveHWM) * (effectiveFeeRate / 100))
        : 0;
    const provisionalNet = round2(provisionalGross - provisionalEstimatedFee);

    provisionalEstimatedRevenueARS = round2(provisionalEstimatedRevenueARS + provisionalEstimatedFee);

    const currentBalanceARS = round2(inv.finalized_balance_ars + provisionalNet);
    const totalGrossGainARS = round2(inv.finalized_gross_gain_ars + provisionalGross);
    const totalCommissionARS = round2(inv.finalized_fees_paid_ars + provisionalEstimatedFee);
    const totalNetGainARS = round2(inv.finalized_net_gain_ars + provisionalNet);
    const netInvested = Math.max(0, inv.total_contributions_ars - inv.total_withdrawals_ars);
    const netReturnPct = netInvested > 0 ? round2((totalNetGainARS / netInvested) * 100) : 0;

    return {
      id: inv.id,
      name: inv.name,
      firstName: inv.first_name,
      email: inv.email,
      role: inv.role,
      category: inv.category,
      commissionRate: effectiveFeeRate,
      initialCapitalARS: round2(inv.initial_capital_ars),
      additionalContributionsARS: round2(Math.max(0, inv.total_contributions_ars - inv.initial_capital_ars)),
      totalContributionsARS: round2(inv.total_contributions_ars),
      totalWithdrawalsARS: round2(inv.total_withdrawals_ars),
      sharePct,
      units: inv.units,
      highWaterMarkARS: round2(inv.high_water_mark_ars),
      finalizedBalanceARS: round2(inv.finalized_balance_ars),
      finalizedGrossGainARS: round2(inv.finalized_gross_gain_ars),
      finalizedFeesPaidARS: round2(inv.finalized_fees_paid_ars),
      finalizedNetGainARS: round2(inv.finalized_net_gain_ars),
      provisionalGrossGainARS: provisionalGross,
      provisionalEstimatedFeeARS: provisionalEstimatedFee,
      provisionalNetGainARS: provisionalNet,
      hasProvisionalResults: openProvisionalCount > 0 && provisionalGross !== 0,
      totalGrossGainARS,
      totalCommissionARS,
      totalNetGainARS,
      currentBalanceARS,
      currentBalanceCrypto: exchangeRate > 0 ? round2(currentBalanceARS / exchangeRate) : 0,
      netReturnPct,
      pushEnabled: inv.push_enabled === 1,
    };
  });

  // Strict accounting reconciliation:
  // Patrimonio inversores (después de comisiones) = sum(currentBalanceARS)
  // Saldo real Hyperliquid = Patrimonio inversores + comisiones pendientes liquidadas + comisiones estimadas provisionales
  const investorsEquityARS = round2(investors.reduce((s, i) => s + i.currentBalanceARS, 0));
  const totalSilvenPendingAndEstimatedARS = round2(silvenPendingCommissionsARS + provisionalEstimatedRevenueARS);
  const hyperliquidRealBalanceARS = round2(investorsEquityARS + totalSilvenPendingAndEstimatedARS);
  const hyperliquidRealBalanceCrypto = exchangeRate > 0 ? round2(hyperliquidRealBalanceARS / exchangeRate) : 0;

  const foundersCapitalARS = round2(
    investors.filter((i) => i.category === 'founder').reduce((s, i) => s + i.currentBalanceARS, 0)
  );
  const externalCapitalARS = round2(
    investors.filter((i) => i.category === 'external').reduce((s, i) => s + i.currentBalanceARS, 0)
  );
  const totalNetContributionsARS = round2(
    investors.reduce((s, i) => s + Math.max(0, i.totalContributionsARS - i.totalWithdrawalsARS), 0)
  );
  const accumulatedProfitLossARS = round2(
    investors.reduce((s, i) => s + i.totalGrossGainARS, 0)
  );

  // Weekly & monthly return indicators from period_results
  const recentPeriods = db
    .prepare('SELECT * FROM period_results ORDER BY end_date DESC, created_at DESC LIMIT 20')
    .all() as unknown as PeriodResultRow[];

  const latestPeriod = recentPeriods[0];
  const weeklyReturnPct =
    latestPeriod && totalNetContributionsARS > 0
      ? round2((latestPeriod.net_result_ars / totalNetContributionsARS) * 100)
      : 0;

  const currentMonthKey = latestPeriod?.month_key || new Date().toISOString().slice(0, 7);
  const monthResultARS = recentPeriods
    .filter((p) => p.month_key === currentMonthKey)
    .reduce((s, p) => s + p.net_result_ars, 0);
  const monthlyReturnPct =
    totalNetContributionsARS > 0 ? round2((monthResultARS / totalNetContributionsARS) * 100) : 0;

  const silvenGeneratedTotalARS = round2(silvenLiquidatedCommissionsARS + provisionalEstimatedRevenueARS);

  // SILVEN monthly revenue series
  const silvenLedger = db
    .prepare('SELECT * FROM silven_ledger ORDER BY created_at DESC LIMIT 50')
    .all() as unknown as {
      id: string;
      kind: 'generated' | 'liquidated' | 'withdrawn' | 'reinvested';
      title: string;
      month_key: string | null;
      amount_ars: number;
      notes: string;
      created_at: string;
    }[];

  const monthlyRevenueMap = new Map<string, { monthKey: string; confirmedARS: number; estimatedARS: number }>();
  for (const row of silvenLedger) {
    if (row.kind === 'liquidated' && row.month_key) {
      const existing = monthlyRevenueMap.get(row.month_key) || {
        monthKey: row.month_key,
        confirmedARS: 0,
        estimatedARS: 0,
      };
      existing.confirmedARS = round2(existing.confirmedARS + row.amount_ars);
      monthlyRevenueMap.set(row.month_key, existing);
    }
  }
  if (provisionalEstimatedRevenueARS > 0) {
    const existing = monthlyRevenueMap.get(currentMonthKey) || {
      monthKey: currentMonthKey,
      confirmedARS: 0,
      estimatedARS: 0,
    };
    existing.estimatedARS = round2(existing.estimatedARS + provisionalEstimatedRevenueARS);
    monthlyRevenueMap.set(currentMonthKey, existing);
  }
  const silvenMonthlySeries = Array.from(monthlyRevenueMap.values()).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  const lockedPeriods = db
    .prepare('SELECT * FROM locked_periods ORDER BY month_key DESC')
    .all() as unknown as {
      month_key: string;
      closed_at: string;
      total_net_result_ars: number;
      total_commissions_ars: number;
      investors_equity_ars: number;
      hyperliquid_balance_ars: number;
    }[];

  return {
    exchangeRate,
    baseExchangeRate,
    currency,
    lastUpdatedAt,
    totalUnits,
    investors,
    summary: {
      totalCapitalManagedARS: investorsEquityARS,
      hyperliquidRealBalanceARS,
      hyperliquidRealBalanceCrypto,
      foundersCapitalARS,
      externalCapitalARS,
      activeInvestorsCount: investors.length,
      accumulatedProfitLossARS,
      weeklyReturnPct,
      monthlyReturnPct,
      silvenPendingCommissionsARS: round2(silvenPendingCommissionsARS),
      silvenEstimatedProvisionalARS: round2(provisionalEstimatedRevenueARS),
      silvenAccumulatedRevenueARS: round2(silvenLiquidatedCommissionsARS),
      silvenGeneratedTotalARS,
      silvenWithdrawnCommissionsARS: round2(silvenWithdrawnCommissionsARS),
      silvenReinvestedCommissionsARS: round2(silvenReinvestedCommissionsARS),
      reconciliationDiffARS: round2(
        hyperliquidRealBalanceARS - (investorsEquityARS + totalSilvenPendingAndEstimatedARS)
      ),
      lastUpdatedAt,
      currentMonthKey,
      openProvisionalCount,
    },
    silvenLedger,
    silvenMonthlySeries,
    periodResults: recentPeriods,
    lockedPeriods,
  };
}

/**
 * Gets automatic sum of contributions & withdrawals registered between [startDate, endDate]
 * plus checks if any intermediate movement lacks a recorded valuation.
 */
export function getPeriodMovementsSummary(db: DatabaseSync, startDate: string, endDate: string) {
  const rows = db.prepare(`
    SELECT id, investor_id, kind, amount_ars, movement_date, valuation_before_ars
    FROM movements
    WHERE kind IN ('aporte', 'retiro')
      AND movement_date >= ?
      AND movement_date <= ?
      AND movement_date > '2026-12-01'
    ORDER BY movement_date ASC
  `).all(startDate, endDate) as unknown as {
    id: string;
    investor_id: string;
    kind: string;
    amount_ars: number;
    movement_date: string;
    valuation_before_ars: number | null;
  }[];

  let contributionsARS = 0;
  let withdrawalsARS = 0;
  const missingValuationDates: string[] = [];

  for (const r of rows) {
    if (r.kind === 'aporte') {
      contributionsARS += Math.abs(r.amount_ars);
    } else if (r.kind === 'retiro') {
      withdrawalsARS += Math.abs(r.amount_ars);
    }
    if (r.valuation_before_ars === null || r.valuation_before_ars === undefined) {
      missingValuationDates.push(r.movement_date);
    }
  }

  return {
    contributionsARS: round2(contributionsARS),
    withdrawalsARS: round2(withdrawalsARS),
    movementCount: rows.length,
    missingValuationDates,
  };
}

export interface ResultInput {
  startDate: string;
  endDate: string;
  mode: 'balance_diff' | 'direct_net';
  currency: 'USDT' | 'USDC';
  previousBalanceCrypto: number;
  currentBalanceCrypto: number;
  directNetCrypto?: number;
  exchangeRate: number;
  notes?: string;
  proofImage?: string | null;
  overrideValuationARS?: number;
}

export function previewPeriodResult(db: DatabaseSync, input: ResultInput) {
  const monthKey = input.endDate.slice(0, 7);
  const locked = db.prepare('SELECT month_key FROM locked_periods WHERE month_key = ?').get(monthKey);
  if (locked) {
    throw new Error(`El período ${monthKey} ya fue cerrado y bloqueado definitivamente.`);
  }

  const snapshot = computeFundSnapshot(db);
  const movSummary = getPeriodMovementsSummary(db, input.startDate, input.endDate);

  if (movSummary.missingValuationDates.length > 0 && !input.overrideValuationARS) {
    return {
      requiresValuation: true,
      missingValuationDates: movSummary.missingValuationDates,
      message: 'Faltan valuaciones en fechas intermedias con aportes o retiros. Ingresá la valuación previa para distribuir correctamente.',
    };
  }

  const rate = input.exchangeRate > 0 ? input.exchangeRate : snapshot.exchangeRate;
  const contributionsCrypto = rate > 0 ? movSummary.contributionsARS / rate : 0;
  const withdrawalsCrypto = rate > 0 ? movSummary.withdrawalsARS / rate : 0;

  let netResultCrypto = 0;
  if (input.mode === 'direct_net') {
    netResultCrypto = round2(input.directNetCrypto || 0);
  } else {
    // Formula: Resultado neto = saldo actual - saldo anterior - aportes + retiros
    netResultCrypto = round2(
      input.currentBalanceCrypto - input.previousBalanceCrypto - contributionsCrypto + withdrawalsCrypto
    );
  }
  const netResultARS = round2(netResultCrypto * rate);

  const allocations = snapshot.investors.map((inv) => {
    const shareFactor = inv.sharePct / 100;
    const grossGainARS = round2(netResultARS * shareFactor);

    // Compute incremental HWM-protected estimated commission over existing open provisional gain
    const prevCumulativeGross = inv.provisionalGrossGainARS;
    const nextCumulativeGross = round2(prevCumulativeGross + grossGainARS);
    const prevFee = inv.provisionalEstimatedFeeARS;

    const preFeeBalanceAfter = inv.finalizedBalanceARS + nextCumulativeGross;
    const eligibleAboveHWM = Math.max(0, preFeeBalanceAfter - inv.highWaterMarkARS);
    const effectiveRate = inv.category === 'founder' ? 0 : inv.commissionRate;
    const nextTotalEstimatedFee =
      effectiveRate > 0 && nextCumulativeGross > 0
        ? round2(Math.min(nextCumulativeGross, eligibleAboveHWM) * (effectiveRate / 100))
        : 0;

    const deltaEstimatedFee = round2(nextTotalEstimatedFee - prevFee);
    const netGainARS = round2(grossGainARS - deltaEstimatedFee);
    const newBalanceARS = round2(inv.currentBalanceARS + netGainARS);

    return {
      investorId: inv.id,
      investorName: inv.name,
      category: inv.category,
      commissionRate: effectiveRate,
      sharePct: inv.sharePct,
      grossGainARS,
      estimatedFeeARS: deltaEstimatedFee,
      netGainARS,
      previousBalanceARS: inv.currentBalanceARS,
      newBalanceARS,
    };
  });

  const totalEstimatedCommissionARS = round2(
    allocations.reduce((s, a) => s + a.estimatedFeeARS, 0)
  );
  const newInvestorsEquityARS = round2(
    allocations.reduce((s, a) => s + a.newBalanceARS, 0)
  );
  const newHyperliquidBalanceARS = round2(
    snapshot.summary.hyperliquidRealBalanceARS + netResultARS
  );

  return {
    requiresValuation: false,
    monthKey,
    mode: input.mode,
    currency: input.currency,
    exchangeRate: rate,
    contributionsARS: movSummary.contributionsARS,
    withdrawalsARS: movSummary.withdrawalsARS,
    netResultCrypto,
    netResultARS,
    isProfit: netResultARS >= 0,
    totalEstimatedCommissionARS,
    newInvestorsEquityARS,
    newHyperliquidBalanceARS,
    allocations,
  };
}

export function savePeriodResult(db: DatabaseSync, input: ResultInput) {
  const preview = previewPeriodResult(db, input);
  if (preview.requiresValuation || !preview.allocations) {
    throw new Error(preview.message || 'Faltan valuaciones necesarias antes de confirmar.');
  }

  return runInTransaction(db, () => {
    const nowIso = new Date().toISOString();
    const periodId = `per-${Date.now()}`;
    const dateLabel = formatDateLabelServer(input.endDate);

    // Fill missing valuations if override provided
    if (input.overrideValuationARS) {
      db.prepare(`
        UPDATE movements
        SET valuation_before_ars = ?
        WHERE kind IN ('aporte', 'retiro')
          AND movement_date >= ?
          AND movement_date <= ?
          AND valuation_before_ars IS NULL
      `).run(input.overrideValuationARS, input.startDate, input.endDate);
    }

    const prevCrypto =
      input.mode === 'direct_net'
        ? computeFundSnapshot(db).summary.hyperliquidRealBalanceCrypto
        : input.previousBalanceCrypto;
    const currCrypto =
      input.mode === 'direct_net'
        ? round2(prevCrypto + preview.netResultCrypto)
        : input.currentBalanceCrypto;

    db.prepare(`
      INSERT INTO period_results (
        id, month_key, start_date, end_date, mode, currency,
        previous_balance_crypto, current_balance_crypto, contributions_ars, withdrawals_ars,
        exchange_rate, net_result_crypto, net_result_ars, status, notes, proof_image, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'provisional', ?, ?, ?)
    `).run(
      periodId,
      preview.monthKey,
      input.startDate,
      input.endDate,
      input.mode,
      input.currency,
      prevCrypto,
      currCrypto,
      preview.contributionsARS,
      preview.withdrawalsARS,
      preview.exchangeRate,
      preview.netResultCrypto,
      preview.netResultARS,
      (input.notes || '').slice(0, 500),
      input.proofImage || null,
      nowIso
    );

    const insertAlloc = db.prepare(`
      INSERT INTO period_allocations (id, period_id, investor_id, share_pct, gross_gain_ars, estimated_fee_ars, net_gain_ars)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMov = db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'provisional', ?, ?)
    `);
    const insertNotif = db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const alloc of preview.allocations) {
      insertAlloc.run(
        `alloc-${Date.now()}-${alloc.investorId}`,
        periodId,
        alloc.investorId,
        alloc.sharePct,
        alloc.grossGainARS,
        alloc.estimatedFeeARS,
        alloc.netGainARS
      );

      const isWin = alloc.netGainARS >= 0;
      const feeText =
        alloc.estimatedFeeARS > 0
          ? ` · Comisión est. ${formatARSServer(alloc.estimatedFeeARS)}`
          : '';
      insertMov.run(
        `mov-${Date.now()}-${alloc.investorId}`,
        alloc.investorId,
        isWin ? 'ganancia' : 'perdida',
        isWin ? 'trending_up' : 'trending_down',
        isWin ? 'Resultado semanal provisional' : 'Pérdida operativa provisional',
        `${dateLabel} · Cuota ${alloc.sharePct}%${feeText} · Provisional`,
        alloc.netGainARS,
        alloc.newBalanceARS,
        input.endDate,
        preview.newInvestorsEquityARS - preview.netResultARS,
        nowIso
      );

      insertNotif.run(
        `notif-${Date.now()}-${alloc.investorId}`,
        alloc.investorId,
        'account_balance_wallet',
        'Actualización semanal de tu inversión',
        `Resultado provisional del período (${input.startDate} a ${input.endDate}): ${alloc.netGainARS >= 0 ? '+' : ''}${formatARSServer(alloc.netGainARS)} ARS. Nuevo saldo estimado: ${formatARSServer(alloc.newBalanceARS)} ARS.`,
        dateLabel,
        isWin ? 'positive' : 'neutral',
        nowIso
      );
    }

    setSetting(db, 'exchange_rate', String(preview.exchangeRate));
    setSetting(db, 'hyperliquid_currency', input.currency);
    setSetting(db, 'last_updated_at', nowIso);

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'RESULTADO', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-${Date.now()}`,
      `Resultado provisional ${preview.netResultCrypto >= 0 ? '+' : ''}${preview.netResultCrypto} ${input.currency} (${formatARSServer(preview.netResultARS)})`,
      `Período ${input.startDate} a ${input.endDate}. Modo: ${input.mode === 'balance_diff' ? 'Diferencia de saldos' : 'Resultado directo'}.`,
      dateLabel,
      nowIso
    );

    return { periodId, preview };
  });
}

/**
 * Adds a new external investor (or founder) at updated net equity NAV so they never participate in prior gains.
 */
export function createInvestorAccount(
  db: DatabaseSync,
  params: {
    name: string;
    email: string;
    password?: string;
    category: 'founder' | 'external';
    commissionRate?: number;
    initialCapitalARS: number;
    date?: string;
  }
) {
  return runInTransaction(db, () => {
    const cleanEmail = params.email.trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM investors WHERE LOWER(email) = ?').get(cleanEmail);
    if (exists) {
      throw new Error('Ya existe un inversor registrado con ese correo electrónico.');
    }

    const snapshot = computeFundSnapshot(db);
    const navPerUnit =
      snapshot.totalUnits > 0 && snapshot.summary.totalCapitalManagedARS > 0
        ? snapshot.summary.totalCapitalManagedARS / snapshot.totalUnits
        : 1;

    const newUnits = params.initialCapitalARS / navPerUnit;
    const nowIso = new Date().toISOString();
    const movDate = params.date || nowIso.slice(0, 10);
    const dateLabel = formatDateLabelServer(movDate);
    const cleanName = params.name.trim();
    const firstName = cleanName.split(' ')[0] || cleanName;
    const id = `inv-${Date.now()}`;
    const feeRate =
      params.category === 'founder'
        ? 0
        : params.commissionRate !== undefined
        ? Math.max(0, Math.min(100, params.commissionRate))
        : 60;
    const rawPassword = (params.password || '').trim();
    if (rawPassword.length < 8) {
      throw new Error('Definí una contraseña segura de al menos 8 caracteres para el inversor.');
    }
    const passwordHash = hashSecret(rawPassword);

    db.prepare(`
      INSERT INTO investors (
        id, name, first_name, email, password_hash, role, category, commission_rate,
        initial_capital_ars, total_contributions_ars, total_withdrawals_ars,
        finalized_balance_ars, finalized_gross_gain_ars, finalized_fees_paid_ars, finalized_net_gain_ars,
        high_water_mark_ars, units, push_enabled, created_at
      ) VALUES (?, ?, ?, ?, ?, 'investor', ?, ?, ?, ?, 0, ?, 0, 0, 0, ?, ?, 1, ?)
    `).run(
      id,
      cleanName,
      firstName,
      cleanEmail,
      passwordHash,
      params.category,
      feeRate,
      params.initialCapitalARS,
      params.initialCapitalARS,
      params.initialCapitalARS,
      params.initialCapitalARS,
      newUnits,
      nowIso
    );

    const after = computeFundSnapshot(db);
    const created = after.investors.find((i) => i.id === id)!;

    db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, 'aporte', 'account_balance_wallet', 'Aporte inicial de capital', ?, ?, ?, ?, 'final', ?, ?)
    `).run(
      `mov-${Date.now()}`,
      id,
      `${dateLabel} · Participación ${created.sharePct}% (${params.category === 'founder' ? 'Socio fundador' : `Inversor externo · Fee ${feeRate}%`})`,
      params.initialCapitalARS,
      params.initialCapitalARS,
      movDate,
      snapshot.summary.totalCapitalManagedARS,
      nowIso
    );

    db.prepare(`
      INSERT INTO valuation_snapshots (
        id, snapshot_date, event_type, description, investors_equity_ars, hyperliquid_balance_ars,
        nav_per_unit, shares_json, created_at
      ) VALUES (?, ?, 'nuevo_inversor', ?, ?, ?, ?, ?, ?)
    `).run(
      `snap-${Date.now()}`,
      movDate,
      `Alta de inversor ${cleanName} con aporte ${formatARSServer(params.initialCapitalARS)}`,
      after.summary.totalCapitalManagedARS,
      after.summary.hyperliquidRealBalanceARS,
      navPerUnit,
      JSON.stringify(
        after.investors.map((i) => ({
          investorId: i.id,
          name: i.name,
          sharePct: i.sharePct,
          balanceARS: i.currentBalanceARS,
        }))
      ),
      nowIso
    );

    db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, 'add_card', 'Bienvenido/a a SILVEN TRADING', ?, ?, 1, 'positive', ?)
    `).run(
      `notif-${Date.now()}`,
      id,
      `Tu cuenta fue creada con un capital inicial de ${formatARSServer(params.initialCapitalARS)} ARS y participación del ${created.sharePct}%.`,
      dateLabel,
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'NUEVO_INVERSOR', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-${Date.now()}`,
      `Inversor incorporado: ${cleanName} (${formatARSServer(params.initialCapitalARS)})`,
      `Categoría: ${params.category === 'founder' ? 'Socio fundador' : 'Inversor externo'} · Comisión: ${feeRate}% · Cuota asignada: ${created.sharePct}%.`,
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
    return created;
  });
}

export function registerContribution(
  db: DatabaseSync,
  params: { investorId: string; amountARS: number; date?: string; note?: string }
) {
  return runInTransaction(db, () => {
    const snapshot = computeFundSnapshot(db);
    const target = snapshot.investors.find((i) => i.id === params.investorId);
    if (!target) throw new Error('Inversor no encontrado.');

    const navPerUnit =
      snapshot.totalUnits > 0 && snapshot.summary.totalCapitalManagedARS > 0
        ? snapshot.summary.totalCapitalManagedARS / snapshot.totalUnits
        : 1;
    const addedUnits = params.amountARS / navPerUnit;
    const nowIso = new Date().toISOString();
    const movDate = params.date || nowIso.slice(0, 10);
    const dateLabel = formatDateLabelServer(movDate);

    db.prepare(`
      UPDATE investors
      SET total_contributions_ars = total_contributions_ars + ?,
          finalized_balance_ars = finalized_balance_ars + ?,
          high_water_mark_ars = high_water_mark_ars + ?,
          units = units + ?
      WHERE id = ?
    `).run(params.amountARS, params.amountARS, params.amountARS, addedUnits, params.investorId);

    const after = computeFundSnapshot(db);
    const updatedTarget = after.investors.find((i) => i.id === params.investorId)!;

    db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, 'aporte', 'account_balance_wallet', 'Aporte de capital', ?, ?, ?, ?, 'final', ?, ?)
    `).run(
      `mov-${Date.now()}`,
      params.investorId,
      `${dateLabel} · Nueva participación ${updatedTarget.sharePct}%${params.note ? ` · ${params.note}` : ''}`,
      params.amountARS,
      updatedTarget.currentBalanceARS,
      movDate,
      snapshot.summary.totalCapitalManagedARS,
      nowIso
    );

    db.prepare(`
      INSERT INTO valuation_snapshots (
        id, snapshot_date, event_type, description, investors_equity_ars, hyperliquid_balance_ars,
        nav_per_unit, shares_json, created_at
      ) VALUES (?, ?, 'aporte', ?, ?, ?, ?, ?, ?)
    `).run(
      `snap-${Date.now()}`,
      movDate,
      `Aporte de ${updatedTarget.name} por ${formatARSServer(params.amountARS)}`,
      after.summary.totalCapitalManagedARS,
      after.summary.hyperliquidRealBalanceARS,
      navPerUnit,
      JSON.stringify(
        after.investors.map((i) => ({
          investorId: i.id,
          name: i.name,
          sharePct: i.sharePct,
          balanceARS: i.currentBalanceARS,
        }))
      ),
      nowIso
    );

    db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, 'add_card', 'Nuevo aporte acreditado', ?, ?, 1, 'positive', ?)
    `).run(
      `notif-${Date.now()}`,
      params.investorId,
      `Se acreditó tu aporte de ${formatARSServer(params.amountARS)} ARS. Tu nueva participación es ${updatedTarget.sharePct}%.`,
      dateLabel,
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'APORTE', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-${Date.now()}`,
      `Aporte registrado: ${updatedTarget.name} (+${formatARSServer(params.amountARS)})`,
      `Participación actualizada de ${target.sharePct}% a ${updatedTarget.sharePct}% sobre patrimonio valuado.`,
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
    return updatedTarget;
  });
}

export function registerWithdrawal(
  db: DatabaseSync,
  params: { investorId: string; amountARS: number; date?: string; note?: string }
) {
  return runInTransaction(db, () => {
    const snapshot = computeFundSnapshot(db);
    const target = snapshot.investors.find((i) => i.id === params.investorId);
    if (!target) throw new Error('Inversor no encontrado.');
    if (params.amountARS > target.currentBalanceARS) {
      throw new Error('El retiro supera el saldo neto disponible del inversor.');
    }

    const navPerUnit =
      snapshot.totalUnits > 0 && snapshot.summary.totalCapitalManagedARS > 0
        ? snapshot.summary.totalCapitalManagedARS / snapshot.totalUnits
        : 1;
    const burnedUnits = Math.min(target.units, params.amountARS / navPerUnit);
    const remainingRatio =
      target.currentBalanceARS > 0
        ? Math.max(0, (target.currentBalanceARS - params.amountARS) / target.currentBalanceARS)
        : 0;
    const newHWM = round2(target.highWaterMarkARS * remainingRatio);

    const nowIso = new Date().toISOString();
    const movDate = params.date || nowIso.slice(0, 10);
    const dateLabel = formatDateLabelServer(movDate);

    db.prepare(`
      UPDATE investors
      SET total_withdrawals_ars = total_withdrawals_ars + ?,
          finalized_balance_ars = finalized_balance_ars - ?,
          high_water_mark_ars = ?,
          units = MAX(0, units - ?)
      WHERE id = ?
    `).run(params.amountARS, params.amountARS, newHWM, burnedUnits, params.investorId);

    const after = computeFundSnapshot(db);
    const updatedTarget = after.investors.find((i) => i.id === params.investorId)!;

    db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, 'retiro', 'south_east', 'Retiro de fondos', ?, ?, ?, ?, 'final', ?, ?)
    `).run(
      `mov-${Date.now()}`,
      params.investorId,
      `${dateLabel} · Nueva participación ${updatedTarget.sharePct}%${params.note ? ` · ${params.note}` : ''}`,
      -params.amountARS,
      updatedTarget.currentBalanceARS,
      movDate,
      snapshot.summary.totalCapitalManagedARS,
      nowIso
    );

    db.prepare(`
      INSERT INTO valuation_snapshots (
        id, snapshot_date, event_type, description, investors_equity_ars, hyperliquid_balance_ars,
        nav_per_unit, shares_json, created_at
      ) VALUES (?, ?, 'retiro', ?, ?, ?, ?, ?, ?)
    `).run(
      `snap-${Date.now()}`,
      movDate,
      `Retiro de ${updatedTarget.name} por ${formatARSServer(params.amountARS)}`,
      after.summary.totalCapitalManagedARS,
      after.summary.hyperliquidRealBalanceARS,
      navPerUnit,
      JSON.stringify(
        after.investors.map((i) => ({
          investorId: i.id,
          name: i.name,
          sharePct: i.sharePct,
          balanceARS: i.currentBalanceARS,
        }))
      ),
      nowIso
    );

    db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, 'south_east', 'Retiro procesado', ?, ?, 1, 'neutral', ?)
    `).run(
      `notif-${Date.now()}`,
      params.investorId,
      `Se registró un retiro de ${formatARSServer(params.amountARS)} ARS. Tu saldo actualizado es ${formatARSServer(updatedTarget.currentBalanceARS)} ARS.`,
      dateLabel,
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'RETIRO', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-${Date.now()}`,
      `Retiro registrado: ${updatedTarget.name} (-${formatARSServer(params.amountARS)})`,
      `Participación actualizada de ${target.sharePct}% a ${updatedTarget.sharePct}%.`,
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
    return updatedTarget;
  });
}

export function previewMonthlyClose(db: DatabaseSync, monthKey: string) {
  const locked = db.prepare('SELECT month_key FROM locked_periods WHERE month_key = ?').get(monthKey);
  if (locked) {
    throw new Error(`El mes ${monthKey} ya fue cerrado y bloqueado.`);
  }

  const openPeriods = db
    .prepare(`SELECT * FROM period_results WHERE month_key = ? AND status = 'provisional'`)
    .all(monthKey) as unknown as PeriodResultRow[];

  if (openPeriods.length === 0) {
    throw new Error(`No hay resultados provisionales pendientes de cierre en ${monthKey}.`);
  }

  const snapshot = computeFundSnapshot(db);
  const grossByInv = db.prepare(`
    SELECT pa.investor_id, COALESCE(SUM(pa.gross_gain_ars), 0) AS total_gross
    FROM period_allocations pa
    INNER JOIN period_results pr ON pr.id = pa.period_id
    WHERE pr.month_key = ? AND pr.status = 'provisional'
    GROUP BY pa.investor_id
  `).all(monthKey) as unknown as { investor_id: string; total_gross: number }[];

  const grossMap = new Map<string, number>();
  for (const r of grossByInv) {
    grossMap.set(r.investor_id, round2(r.total_gross));
  }

  const totalNetResultARS = round2(openPeriods.reduce((s, p) => s + p.net_result_ars, 0));

  const settlements = snapshot.investors.map((inv) => {
    const grossGainARS = round2(grossMap.get(inv.id) || 0);
    const preFeeBalance = round2(inv.finalizedBalanceARS + grossGainARS);
    const eligibleAboveHWM = Math.max(0, preFeeBalance - inv.highWaterMarkARS);
    const effectiveFeeRate = inv.category === 'founder' ? 0 : inv.commissionRate;
    const commissionARS =
      effectiveFeeRate > 0 && grossGainARS > 0
        ? round2(Math.min(grossGainARS, eligibleAboveHWM) * (effectiveFeeRate / 100))
        : 0;
    const netGainARS = round2(grossGainARS - commissionARS);
    const newFinalizedBalanceARS = round2(inv.finalizedBalanceARS + netGainARS);
    const newHighWaterMarkARS = round2(Math.max(inv.highWaterMarkARS, newFinalizedBalanceARS));

    return {
      investorId: inv.id,
      investorName: inv.name,
      category: inv.category,
      commissionRate: effectiveFeeRate,
      previousSharePct: inv.sharePct,
      grossGainARS,
      commissionARS,
      netGainARS,
      newFinalizedBalanceARS,
      newHighWaterMarkARS,
    };
  });

  const totalCommissionsARS = round2(settlements.reduce((s, x) => s + x.commissionARS, 0));
  const totalInvestorsEquityAfterARS = round2(
    settlements.reduce((s, x) => s + x.newFinalizedBalanceARS, 0)
  );
  const silvenPendingAfterARS = round2(
    snapshot.summary.silvenPendingCommissionsARS + totalCommissionsARS
  );
  const hyperliquidBalanceAfterARS = round2(totalInvestorsEquityAfterARS + silvenPendingAfterARS);

  const enriched = settlements.map((s) => ({
    ...s,
    newSharePct:
      totalInvestorsEquityAfterARS > 0
        ? round2((s.newFinalizedBalanceARS / totalInvestorsEquityAfterARS) * 100)
        : 0,
  }));

  return {
    monthKey,
    periodsCount: openPeriods.length,
    totalNetResultARS,
    totalCommissionsARS,
    totalInvestorsEquityAfterARS,
    silvenPendingAfterARS,
    hyperliquidBalanceAfterARS,
    settlements: enriched,
  };
}

export function executeMonthlyClose(db: DatabaseSync, monthKey: string) {
  const preview = previewMonthlyClose(db, monthKey);

  return runInTransaction(db, () => {
    const nowIso = new Date().toISOString();
    const dateLabel = formatDateLabelServer(nowIso);

    // Mark provisional periods of this month as closed (prevents double-counting!)
    db.prepare(`UPDATE period_results SET status = 'closed' WHERE month_key = ? AND status = 'provisional'`).run(
      monthKey
    );

    // Update each investor's finalized balance, cumulative gains/fees, HWM, and re-normalized units
    // Re-normalizing units to exact post-fee equity preserves exact dynamic participations after fee deduction!
    const updateInv = db.prepare(`
      UPDATE investors
      SET finalized_balance_ars = ?,
          finalized_gross_gain_ars = finalized_gross_gain_ars + ?,
          finalized_fees_paid_ars = finalized_fees_paid_ars + ?,
          finalized_net_gain_ars = finalized_net_gain_ars + ?,
          high_water_mark_ars = ?,
          units = ?
      WHERE id = ?
    `);

    const insertMov = db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'final', ?, ?)
    `);

    const insertNotif = db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, 'verified', ?, ?, ?, 1, ?, ?)
    `);

    for (const s of preview.settlements) {
      updateInv.run(
        s.newFinalizedBalanceARS,
        s.grossGainARS,
        s.commissionARS,
        s.netGainARS,
        s.newHighWaterMarkARS,
        s.newFinalizedBalanceARS,
        s.investorId
      );

      // Record definitive monthly settlement movement
      insertMov.run(
        `mov-close-${monthKey}-${s.investorId}`,
        s.investorId,
        s.netGainARS >= 0 ? 'ganancia' : 'perdida',
        s.netGainARS >= 0 ? 'verified' : 'trending_down',
        `Cierre mensual definitivo (${monthKey})`,
        s.commissionARS > 0
          ? `Bruto ${formatARSServer(s.grossGainARS)} · Comisión SILVEN ${formatARSServer(s.commissionARS)} (${s.commissionRate}%) · Cuota ${s.newSharePct}%`
          : `Resultado definitivo reinvertido · Sin comisión de gestión · Cuota ${s.newSharePct}%`,
        s.netGainARS,
        s.newFinalizedBalanceARS,
        `${monthKey}-28`,
        preview.totalInvestorsEquityAfterARS,
        nowIso
      );

      // If external investor paid commission, log explicit commission movement for complete transparency
      if (s.commissionARS > 0) {
        insertMov.run(
          `mov-fee-${monthKey}-${s.investorId}`,
          s.investorId,
          'comision',
          'receipt_long',
          `Comisión de gestión SILVEN (${monthKey})`,
          `${s.commissionRate}% sobre ganancia neta elegible (High Water Mark)`,
          -s.commissionARS,
          s.newFinalizedBalanceARS,
          `${monthKey}-28`,
          preview.totalInvestorsEquityAfterARS,
          nowIso
        );
      }

      insertNotif.run(
        `notif-close-${monthKey}-${s.investorId}`,
        s.investorId,
        `Cierre mensual definitivo ${monthKey}`,
        s.commissionARS > 0
          ? `Ganancia bruta: ${formatARSServer(s.grossGainARS)} · Comisión SILVEN: ${formatARSServer(s.commissionARS)} · Ganancia neta: ${formatARSServer(s.netGainARS)}. Saldo definitivo: ${formatARSServer(s.newFinalizedBalanceARS)} ARS.`
          : `Resultado neto definitivo: ${s.netGainARS >= 0 ? '+' : ''}${formatARSServer(s.netGainARS)} ARS. Saldo confirmado: ${formatARSServer(s.newFinalizedBalanceARS)} ARS.`,
        dateLabel,
        s.netGainARS >= 0 ? 'positive' : 'neutral',
        nowIso
      );
    }

    // Update SILVEN TRADING independent accounting
    if (preview.totalCommissionsARS > 0) {
      const prevPending = parseFloat(getSetting(db, 'silven_pending_commissions_ars', '0')) || 0;
      const prevLiquidated = parseFloat(getSetting(db, 'silven_liquidated_commissions_ars', '0')) || 0;
      setSetting(db, 'silven_pending_commissions_ars', String(round2(prevPending + preview.totalCommissionsARS)));
      setSetting(
        db,
        'silven_liquidated_commissions_ars',
        String(round2(prevLiquidated + preview.totalCommissionsARS))
      );

      db.prepare(`
        INSERT INTO silven_ledger (id, kind, title, month_key, amount_ars, notes, created_at)
        VALUES (?, 'liquidated', ?, ?, ?, ?, ?)
      `).run(
        `silv-${Date.now()}`,
        `Comisiones liquidadas · Cierre ${monthKey}`,
        monthKey,
        preview.totalCommissionsARS,
        'Ingresos confirmados de SILVEN TRADING por gestión de capital externo (separados de socios fundadores).',
        nowIso
      );
    }

    // Lock the period so it cannot be closed or duplicated
    db.prepare(`
      INSERT INTO locked_periods (month_key, closed_at, total_net_result_ars, total_commissions_ars, investors_equity_ars, hyperliquid_balance_ars)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      monthKey,
      nowIso,
      preview.totalNetResultARS,
      preview.totalCommissionsARS,
      preview.totalInvestorsEquityAfterARS,
      preview.hyperliquidBalanceAfterARS
    );

    // Valuation snapshot at close
    db.prepare(`
      INSERT INTO valuation_snapshots (
        id, snapshot_date, event_type, description, investors_equity_ars, hyperliquid_balance_ars,
        nav_per_unit, shares_json, created_at
      ) VALUES (?, ?, 'cierre_mensual', ?, ?, ?, 1, ?, ?)
    `).run(
      `snap-close-${monthKey}`,
      `${monthKey}-28`,
      `Cierre mensual definitivo ${monthKey} (Comisiones SILVEN: ${formatARSServer(preview.totalCommissionsARS)})`,
      preview.totalInvestorsEquityAfterARS,
      preview.hyperliquidBalanceAfterARS,
      JSON.stringify(
        preview.settlements.map((s) => ({
          investorId: s.investorId,
          name: s.investorName,
          sharePct: s.newSharePct,
          balanceARS: s.newFinalizedBalanceARS,
        }))
      ),
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'CIERRE_MENSUAL', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-close-${Date.now()}`,
      `Cierre mensual definitivo ${monthKey} bloqueado`,
      `Resultado: ${formatARSServer(preview.totalNetResultARS)} · Comisiones SILVEN: ${formatARSServer(preview.totalCommissionsARS)} · Patrimonio inversores: ${formatARSServer(preview.totalInvestorsEquityAfterARS)}.`,
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
    return preview;
  });
}

export function updateInvestorCommissionRate(
  db: DatabaseSync,
  investorId: string,
  newRate: number,
  note: string
) {
  return runInTransaction(db, () => {
    const inv = db.prepare('SELECT * FROM investors WHERE id = ?').get(investorId) as unknown as DbInvestor | undefined;
    if (!inv) throw new Error('Inversor no encontrado.');
    const safeRate = Math.max(0, Math.min(100, round2(newRate)));
    const nowIso = new Date().toISOString();
    const dateLabel = formatDateLabelServer(nowIso);

    db.prepare('UPDATE investors SET commission_rate = ? WHERE id = ?').run(safeRate, investorId);
    db.prepare(`
      INSERT INTO commission_history (id, investor_id, old_rate, new_rate, note, changed_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(`ch-${Date.now()}`, investorId, inv.commission_rate, safeRate, note || 'Actualización individual de condiciones', nowIso);

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'COMISION', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-${Date.now()}`,
      `Comisión modificada para ${inv.name}: ${inv.commission_rate}% → ${safeRate}%`,
      note || 'Condición comercial individual actualizada.',
      dateLabel,
      nowIso
    );
  });
}

export function recordSilvenTreasuryAction(
  db: DatabaseSync,
  action: 'withdraw' | 'reinvest',
  amountARS: number,
  notes: string
) {
  return runInTransaction(db, () => {
    const pending = parseFloat(getSetting(db, 'silven_pending_commissions_ars', '0')) || 0;
    if (amountARS <= 0 || amountARS > pending) {
      throw new Error('El monto supera las comisiones pendientes liquidadas de SILVEN TRADING.');
    }

    const nowIso = new Date().toISOString();
    const dateLabel = formatDateLabelServer(nowIso);
    const nextPending = round2(pending - amountARS);
    setSetting(db, 'silven_pending_commissions_ars', String(nextPending));

    if (action === 'withdraw') {
      const prevWithdrawn = parseFloat(getSetting(db, 'silven_withdrawn_commissions_ars', '0')) || 0;
      setSetting(db, 'silven_withdrawn_commissions_ars', String(round2(prevWithdrawn + amountARS)));
    } else {
      const prevReinvested = parseFloat(getSetting(db, 'silven_reinvested_commissions_ars', '0')) || 0;
      setSetting(db, 'silven_reinvested_commissions_ars', String(round2(prevReinvested + amountARS)));
    }

    db.prepare(`
      INSERT INTO silven_ledger (id, kind, title, month_key, amount_ars, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      `silv-${Date.now()}`,
      action === 'withdraw' ? 'withdrawn' : 'reinvested',
      action === 'withdraw'
        ? 'Retiro de comisiones SILVEN TRADING'
        : 'Reinversión de comisiones SILVEN TRADING',
      nowIso.slice(0, 7),
      amountARS,
      notes || 'Movimiento contable independiente de SILVEN TRADING',
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'SILVEN_TESORERIA', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-${Date.now()}`,
      `${action === 'withdraw' ? 'Retiro' : 'Reinversión'} de comisiones SILVEN (${formatARSServer(amountARS)})`,
      notes || 'Movimiento contable independiente sin afectar saldos de socios ni inversores.',
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
  });
}

/**
 * Records an auditable balance adjustment movement for an investor without altering locked
 * historical periods retroactively. Updates dynamic participations proportionally and logs
 * a mandatory audit trail with justification.
 */
export function recordAdjustmentMovement(
  db: DatabaseSync,
  params: {
    investorId: string;
    amountARS: number;
    reason: string;
    date?: string;
  }
) {
  return runInTransaction(db, () => {
    const cleanReason = (params.reason || '').trim();
    if (cleanReason.length < 8) {
      throw new Error('Ingresá un motivo detallado de al menos 8 caracteres para auditoría.');
    }
    const amountARS = round2(params.amountARS);
    if (!Number.isFinite(amountARS) || amountARS === 0) {
      throw new Error('El monto de ajuste debe ser un número distinto de 0.');
    }

    const snapshot = computeFundSnapshot(db);
    const target = snapshot.investors.find((i) => i.id === params.investorId);
    if (!target) throw new Error('Inversor no encontrado.');

    if (target.currentBalanceARS + amountARS < 0) {
      throw new Error('El ajuste negativo no puede dejar un saldo menor a $0,00 ARS.');
    }

    const navPerUnit =
      snapshot.totalUnits > 0 && snapshot.summary.totalCapitalManagedARS > 0
        ? snapshot.summary.totalCapitalManagedARS / snapshot.totalUnits
        : 1;
    const deltaUnits = amountARS / navPerUnit;
    const nextUnits = Math.max(0, target.units + deltaUnits);

    const nowIso = new Date().toISOString();
    const movDate = params.date || nowIso.slice(0, 10);
    const dateLabel = formatDateLabelServer(movDate);

    db.prepare(`
      UPDATE investors
      SET finalized_balance_ars = finalized_balance_ars + ?,
          finalized_gross_gain_ars = finalized_gross_gain_ars + ?,
          finalized_net_gain_ars = finalized_net_gain_ars + ?,
          units = ?
      WHERE id = ?
    `).run(amountARS, amountARS, amountARS, nextUnits, params.investorId);

    const after = computeFundSnapshot(db);
    const updatedTarget = after.investors.find((i) => i.id === params.investorId)!;

    db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, 'ajuste', 'tune', 'Movimiento de ajuste contable', ?, ?, ?, ?, 'final', ?, ?)
    `).run(
      `mov-adj-${Date.now()}`,
      params.investorId,
      `${dateLabel} · ${cleanReason}`,
      amountARS,
      updatedTarget.currentBalanceARS,
      movDate,
      snapshot.summary.totalCapitalManagedARS,
      nowIso
    );

    db.prepare(`
      INSERT INTO valuation_snapshots (
        id, snapshot_date, event_type, description, investors_equity_ars, hyperliquid_balance_ars,
        nav_per_unit, shares_json, created_at
      ) VALUES (?, ?, 'ajuste', ?, ?, ?, ?, ?, ?)
    `).run(
      `snap-adj-${Date.now()}`,
      movDate,
      `Ajuste auditable a ${updatedTarget.name} (${amountARS >= 0 ? '+' : ''}${formatARSServer(amountARS)}): ${cleanReason}`,
      after.summary.totalCapitalManagedARS,
      after.summary.hyperliquidRealBalanceARS,
      navPerUnit,
      JSON.stringify(
        after.investors.map((i) => ({
          investorId: i.id,
          name: i.name,
          sharePct: i.sharePct,
          balanceARS: i.currentBalanceARS,
        }))
      ),
      nowIso
    );

    db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, 'tune', 'Ajuste contable registrado', ?, ?, 1, ?, ?)
    `).run(
      `notif-adj-${Date.now()}`,
      params.investorId,
      `Se registró un ajuste auditable de ${amountARS >= 0 ? '+' : ''}${formatARSServer(amountARS)} ARS (${cleanReason}). Nuevo saldo: ${formatARSServer(updatedTarget.currentBalanceARS)} ARS.`,
      dateLabel,
      amountARS >= 0 ? 'positive' : 'neutral',
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'AJUSTE', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-adj-${Date.now()}`,
      `Ajuste contable a ${updatedTarget.name}: ${amountARS >= 0 ? '+' : ''}${formatARSServer(amountARS)}`,
      `Motivo: ${cleanReason} · Participación: ${target.sharePct}% → ${updatedTarget.sharePct}%.`,
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
    return updatedTarget;
  });
}

export function updateInvestorValuesDirect(
  db: DatabaseSync,
  investorId: string,
  params: {
    name?: string;
    initialCapitalARS?: number;
    totalContributionsARS?: number;
    totalWithdrawalsARS?: number;
    currentBalanceARS?: number;
    commissionRate?: number;
    note?: string;
  }
) {
  return runInTransaction(db, () => {
    const snapshot = computeFundSnapshot(db);
    const target = snapshot.investors.find((i) => i.id === investorId);
    if (!target) throw new Error('Inversor no encontrado.');

    const nextName =
      typeof params.name === 'string' && params.name.trim().length >= 2
        ? params.name.trim().slice(0, 120)
        : target.name;
    const nextFirstName = nextName.split(' ')[0] || nextName;
    const nextInitialCapital =
      params.initialCapitalARS !== undefined ? round2(params.initialCapitalARS) : target.initialCapitalARS;
    const nextTotalContributions =
      params.totalContributionsARS !== undefined
        ? round2(params.totalContributionsARS)
        : target.totalContributionsARS;
    const nextTotalWithdrawals =
      params.totalWithdrawalsARS !== undefined
        ? round2(params.totalWithdrawalsARS)
        : target.totalWithdrawalsARS;
    const desiredBalance =
      params.currentBalanceARS !== undefined ? round2(params.currentBalanceARS) : target.currentBalanceARS;
    const nextCommRate =
      params.commissionRate !== undefined
        ? Math.max(0, Math.min(100, round2(params.commissionRate)))
        : target.commissionRate;
    const note =
      typeof params.note === 'string' && params.note.trim()
        ? params.note.trim().slice(0, 240)
        : 'Actualización directa de valores desde Administración';

    if (
      !Number.isFinite(nextInitialCapital) || nextInitialCapital < 0 ||
      !Number.isFinite(nextTotalContributions) || nextTotalContributions < 0 ||
      !Number.isFinite(nextTotalWithdrawals) || nextTotalWithdrawals < 0 ||
      !Number.isFinite(desiredBalance) || desiredBalance < 0
    ) {
      throw new Error('Ingresá valores numéricos válidos mayores o iguales a 0.');
    }

    const nowIso = new Date().toISOString();
    const dateLabel = formatDateLabelServer(nowIso);
    const movDate = nowIso.slice(0, 10);

    let provisionalNetKept = target.provisionalNetGainARS;
    let nextFinalizedBalance = round2(desiredBalance - provisionalNetKept);
    if (nextFinalizedBalance < 0) {
      db.prepare(`
        UPDATE period_allocations
        SET gross_gain_ars = 0, estimated_fee_ars = 0, net_gain_ars = 0
        WHERE investor_id = ? AND period_id IN (SELECT id FROM period_results WHERE status = 'provisional')
      `).run(investorId);
      provisionalNetKept = 0;
      nextFinalizedBalance = desiredBalance;
    }

    const netInvested = Math.max(0, round2(nextTotalContributions - nextTotalWithdrawals));
    const nextTotalNetGain = round2(desiredBalance - netInvested);
    const nextFinalizedNetGain = round2(nextTotalNetGain - provisionalNetKept);
    const nextFinalizedGrossGain = round2(nextFinalizedNetGain + target.finalizedFeesPaidARS);
    const nextHWM = round2(Math.max(netInvested, desiredBalance));
    const navPerUnit =
      snapshot.totalUnits > 0 && snapshot.summary.totalCapitalManagedARS > 0
        ? snapshot.summary.totalCapitalManagedARS / snapshot.totalUnits
        : 1;
    const nextUnits = navPerUnit > 0 ? desiredBalance / navPerUnit : desiredBalance;

    db.prepare(`
      UPDATE investors
      SET name = ?, first_name = ?, commission_rate = ?,
          initial_capital_ars = ?, total_contributions_ars = ?, total_withdrawals_ars = ?,
          finalized_balance_ars = ?, finalized_gross_gain_ars = ?, finalized_net_gain_ars = ?,
          high_water_mark_ars = ?, units = ?
      WHERE id = ?
    `).run(
      nextName, nextFirstName, nextCommRate,
      nextInitialCapital, nextTotalContributions, nextTotalWithdrawals,
      nextFinalizedBalance, nextFinalizedGrossGain, nextFinalizedNetGain,
      nextHWM, nextUnits, investorId
    );

    const deltaBalance = round2(desiredBalance - target.currentBalanceARS);
    if (deltaBalance !== 0) {
      db.prepare(`
        INSERT INTO movements (
          id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
          movement_date, status, valuation_before_ars, created_at
        ) VALUES (?, ?, 'ajuste', 'tune', 'Actualización de saldo desde Administración', ?, ?, ?, ?, 'final', ?, ?)
      `).run(
        `mov-edit-${Date.now()}-${investorId}`,
        investorId,
        `${dateLabel} · ${note}`,
        deltaBalance,
        desiredBalance,
        movDate,
        snapshot.summary.totalCapitalManagedARS,
        nowIso
      );
    }

    const after = computeFundSnapshot(db);
    const updated = after.investors.find((i) => i.id === investorId)!;

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'EDICION_VALORES', ?, ?, ?, 'Administrador', ?)
    `).run(
      `aud-edit-${Date.now()}-${investorId}`,
      `Valores actualizados: ${updated.name} (${formatARSServer(updated.currentBalanceARS)})`,
      `${note} · Saldo: ${formatARSServer(target.currentBalanceARS)} → ${formatARSServer(updated.currentBalanceARS)}.`,
      dateLabel,
      nowIso
    );

    setSetting(db, 'last_updated_at', nowIso);
    return updated;
  });
}
