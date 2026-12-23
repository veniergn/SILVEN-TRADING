import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_INACTIVITY_MS,
  PIN_LOCKOUT_MS,
  PIN_MAX_ATTEMPTS,
  SESSION_TTL_MS,
  hashSecret,
  verifySecret,
} from './security.ts';

interface SupaInvestorRow {
  id: string;
  auth_user_id: string | null;
  username?: string | null;
  name: string;
  first_name: string;
  email: string;
  role: 'admin' | 'investor';
  category: 'founder' | 'external';
  commission_rate: number | string;
  initial_capital_ars: number | string;
  total_contributions_ars: number | string;
  total_withdrawals_ars: number | string;
  finalized_balance_ars: number | string;
  finalized_gross_gain_ars: number | string;
  finalized_fees_paid_ars: number | string;
  finalized_net_gain_ars: number | string;
  high_water_mark_ars: number | string;
  units: number | string;
  push_enabled: boolean;
  version: number;
  created_at: string;
}

interface AuthedActor {
  authUserId: string;
  investorId: string;
  email: string;
  name: string;
  firstName: string;
  role: 'admin' | 'investor';
  category: 'founder' | 'external';
}

function num(val: number | string | null | undefined): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function formatARS(val: number): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-$${formatted}` : `$${formatted}`;
}

function formatDateLabel(dateIso?: string): string {
  const d = dateIso ? new Date(dateIso) : new Date();
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${day} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function getNextMonthlyCloseLabel(): string {
  const now = new Date();
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return `${lastDay} ${months[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
}

function isValidImageDataUrl(val: unknown): val is string {
  if (typeof val !== 'string' || val.length === 0) return false;
  if (val.length > 1_400_000) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(val);
}

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      Expires: '0',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...extraHeaders,
    },
  });
}

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  return { url, serviceKey, anonKey };
}

function getAdminClient(): SupabaseClient {
  const { url, serviceKey } = getSupabaseEnv();
  if (!url || !serviceKey) {
    console.error('[SILVEN CLOUD API] Missing server Supabase URL or service_role/secret key.');
    throw new Error('SERVICE_MISCONFIGURED');
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getAnonClient(): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    console.error('[SILVEN CLOUD API] Missing Supabase URL or anon/publishable key.');
    throw new Error('SERVICE_MISCONFIGURED');
  }
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const allowed = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (origin && (allowed.length === 0 || allowed.includes(origin))) {
    return {
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Idempotency-Key',
    };
  }
  return {};
}

async function authenticateRequest(
  supabaseAdmin: SupabaseClient,
  req: Request
): Promise<AuthedActor | null> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // 1. Check server-issued PostgreSQL session token (supports username + scrypt credential logins)
  if (token.startsWith('svs_')) {
    const { data: sess } = await supabaseAdmin
      .from('user_sessions')
      .select('token, investor_id, auth_user_id, role, expires_at')
      .eq('token', token)
      .maybeSingle();
    if (!sess) return null;
    if (new Date(sess.expires_at).getTime() <= Date.now()) {
      await supabaseAdmin.from('user_sessions').delete().eq('token', token);
      return null;
    }
    const { data: inv } = await supabaseAdmin
      .from('investors')
      .select('*')
      .eq('id', sess.investor_id)
      .maybeSingle();
    if (!inv) return null;
    const row = inv as SupaInvestorRow;
    return {
      authUserId: row.auth_user_id || sess.auth_user_id || row.id,
      investorId: row.id,
      email: row.email,
      name: row.name,
      firstName: row.first_name,
      role: row.role,
      category: row.category,
    };
  }

  // 2. Validate Supabase Auth JWT token
  const { data: userData, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !userData.user) return null;

  const authUser = userData.user;
  const { data: invByUid } = await supabaseAdmin
    .from('investors')
    .select('*')
    .eq('auth_user_id', authUser.id)
    .maybeSingle();

  let inv = invByUid as SupaInvestorRow | null;
  if (!inv && authUser.email) {
    const { data: invByEmail } = await supabaseAdmin
      .from('investors')
      .select('*')
      .ilike('email', authUser.email.trim())
      .maybeSingle();
    if (invByEmail) {
      inv = invByEmail as SupaInvestorRow;
      await supabaseAdmin
        .from('investors')
        .update({ auth_user_id: authUser.id })
        .eq('id', inv.id);
    }
  }

  if (!inv) return null;
  return {
    authUserId: authUser.id,
    investorId: inv.id,
    email: inv.email,
    name: inv.name,
    firstName: inv.first_name,
    role: inv.role,
    category: inv.category,
  };
}

async function getAdminRemainingSeconds(
  supabaseAdmin: SupabaseClient,
  authUserId: string
): Promise<number> {
  const { data } = await supabaseAdmin
    .from('admin_sessions')
    .select('last_activity_at, expires_at')
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  if (!data) return 0;

  const lastAct = new Date(data.last_activity_at).getTime();
  const remainingMs = ADMIN_INACTIVITY_MS - (Date.now() - lastAct);
  if (remainingMs <= 0) {
    await supabaseAdmin.from('admin_sessions').delete().eq('auth_user_id', authUserId);
    return 0;
  }
  return Math.ceil(remainingMs / 1000);
}

async function requireAdminUnlocked(
  supabaseAdmin: SupabaseClient,
  actor: AuthedActor | null,
  cors: Record<string, string>
): Promise<Response | null> {
  if (!actor) {
    return jsonResponse({ error: 'Sesión no válida.' }, 401, cors);
  }
  if (actor.role !== 'admin') {
    return jsonResponse(
      { error: 'Acceso restringido únicamente al administrador autorizado.' },
      403,
      cors
    );
  }
  const rem = await getAdminRemainingSeconds(supabaseAdmin, actor.authUserId);
  if (rem <= 0) {
    return jsonResponse(
      {
        error: 'La sesión administrativa expiró por inactividad o requiere validación de PIN.',
        code: 'ADMIN_PIN_REQUIRED',
      },
      403,
      cors
    );
  }
  const nowIso = new Date().toISOString();
  await supabaseAdmin
    .from('admin_sessions')
    .update({
      last_activity_at: nowIso,
      expires_at: new Date(Date.now() + ADMIN_INACTIVITY_MS).toISOString(),
    })
    .eq('auth_user_id', actor.authUserId);
  return null;
}

async function computeCloudSnapshot(supabaseAdmin: SupabaseClient) {
  const [
    settingsRes,
    investorsRes,
    periodsRes,
    allocsRes,
    ledgerRes,
    lockedRes,
  ] = await Promise.all([
    supabaseAdmin.from('app_settings').select('key, value'),
    supabaseAdmin.from('investors').select('*').order('created_at', { ascending: true }),
    supabaseAdmin
      .from('period_results')
      .select('*')
      .order('end_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(30),
    supabaseAdmin
      .from('period_allocations')
      .select('investor_id, gross_gain_ars, period_results!inner(status)')
      .eq('period_results.status', 'provisional'),
    supabaseAdmin
      .from('silven_ledger')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50),
    supabaseAdmin.from('locked_periods').select('*').order('month_key', { ascending: false }),
  ]);

  const settings = new Map<string, string>();
  for (const row of settingsRes.data || []) {
    settings.set(row.key, row.value);
  }

  const exchangeRate = parseFloat(settings.get('exchange_rate') || '1785.7142857142858') || 1785.7142857142858;
  const baseExchangeRate = parseFloat(settings.get('base_exchange_rate') || String(exchangeRate)) || exchangeRate;
  const currency = ((settings.get('hyperliquid_currency') || 'USDT') === 'USDC' ? 'USDC' : 'USDT') as 'USDT' | 'USDC';
  const lastUpdatedAt = settings.get('last_updated_at') || new Date().toISOString();

  const silvenPending = parseFloat(settings.get('silven_pending_commissions_ars') || '0') || 0;
  const silvenLiquidated = parseFloat(settings.get('silven_liquidated_commissions_ars') || '0') || 0;
  const silvenWithdrawn = parseFloat(settings.get('silven_withdrawn_commissions_ars') || '0') || 0;
  const silvenReinvested = parseFloat(settings.get('silven_reinvested_commissions_ars') || '0') || 0;

  const rawInvestors = (investorsRes.data || []) as SupaInvestorRow[];
  const totalUnits = rawInvestors.reduce((s, inv) => s + num(inv.units), 0);

  const provisionalGrossMap = new Map<string, number>();
  for (const r of (allocsRes.data || []) as { investor_id: string; gross_gain_ars: number | string }[]) {
    provisionalGrossMap.set(
      r.investor_id,
      round2((provisionalGrossMap.get(r.investor_id) || 0) + num(r.gross_gain_ars))
    );
  }

  const recentPeriods = (periodsRes.data || []).map((p) => ({
    ...p,
    previous_balance_crypto: num(p.previous_balance_crypto),
    current_balance_crypto: num(p.current_balance_crypto),
    contributions_ars: num(p.contributions_ars),
    withdrawals_ars: num(p.withdrawals_ars),
    exchange_rate: num(p.exchange_rate),
    net_result_crypto: num(p.net_result_crypto),
    net_result_ars: num(p.net_result_ars),
  }));

  const openProvisionalCount = recentPeriods.filter((p) => p.status === 'provisional').length;

  let provisionalEstimatedRevenueARS = 0;

  const investors = rawInvestors.map((inv) => {
    const units = num(inv.units);
    const sharePct = totalUnits > 0 ? round2((units / totalUnits) * 100) : 0;
    const provisionalGross = round2(provisionalGrossMap.get(inv.id) || 0);
    const finalizedBal = num(inv.finalized_balance_ars);
    const hwm = num(inv.high_water_mark_ars);
    const commRate = num(inv.commission_rate);
    const effectiveFeeRate = inv.category === 'founder' ? 0 : Math.max(0, Math.min(100, commRate));

    const preFeeBalance = finalizedBal + provisionalGross;
    const eligibleAboveHWM = Math.max(0, preFeeBalance - hwm);
    const provisionalEstimatedFee =
      effectiveFeeRate > 0 && provisionalGross > 0
        ? round2(Math.min(provisionalGross, eligibleAboveHWM) * (effectiveFeeRate / 100))
        : 0;
    const provisionalNet = round2(provisionalGross - provisionalEstimatedFee);

    provisionalEstimatedRevenueARS = round2(provisionalEstimatedRevenueARS + provisionalEstimatedFee);

    const currentBalanceARS = round2(finalizedBal + provisionalNet);
    const totalGrossGainARS = round2(num(inv.finalized_gross_gain_ars) + provisionalGross);
    const totalCommissionARS = round2(num(inv.finalized_fees_paid_ars) + provisionalEstimatedFee);
    const totalNetGainARS = round2(num(inv.finalized_net_gain_ars) + provisionalNet);
    const totalContrib = num(inv.total_contributions_ars);
    const totalWithdrawals = num(inv.total_withdrawals_ars);
    const initCap = num(inv.initial_capital_ars);
    const netInvested = Math.max(0, totalContrib - totalWithdrawals);
    const netReturnPct = netInvested > 0 ? round2((totalNetGainARS / netInvested) * 100) : 0;

    return {
      id: inv.id,
      username: inv.username || null,
      name: inv.name,
      firstName: inv.first_name,
      email: inv.email,
      role: inv.role,
      category: inv.category,
      commissionRate: effectiveFeeRate,
      initialCapitalARS: round2(initCap),
      additionalContributionsARS: round2(Math.max(0, totalContrib - initCap)),
      totalContributionsARS: round2(totalContrib),
      totalWithdrawalsARS: round2(totalWithdrawals),
      sharePct,
      units,
      highWaterMarkARS: round2(hwm),
      finalizedBalanceARS: round2(finalizedBal),
      finalizedGrossGainARS: round2(num(inv.finalized_gross_gain_ars)),
      finalizedFeesPaidARS: round2(num(inv.finalized_fees_paid_ars)),
      finalizedNetGainARS: round2(num(inv.finalized_net_gain_ars)),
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
      pushEnabled: Boolean(inv.push_enabled),
    };
  });

  const investorsEquityARS = round2(investors.reduce((s, i) => s + i.currentBalanceARS, 0));
  const totalSilvenPendingAndEst = round2(silvenPending + provisionalEstimatedRevenueARS);
  const hyperliquidRealBalanceARS = round2(investorsEquityARS + totalSilvenPendingAndEst);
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

  const silvenLedger = (ledgerRes.data || []).map((row) => ({
    ...row,
    amount_ars: num(row.amount_ars),
  }));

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

  const lockedPeriods = (lockedRes.data || []).map((l) => ({
    ...l,
    total_net_result_ars: num(l.total_net_result_ars),
    total_commissions_ars: num(l.total_commissions_ars),
    investors_equity_ars: num(l.investors_equity_ars),
    hyperliquid_balance_ars: num(l.hyperliquid_balance_ars),
  }));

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
      silvenPendingCommissionsARS: round2(silvenPending),
      silvenEstimatedProvisionalARS: round2(provisionalEstimatedRevenueARS),
      silvenAccumulatedRevenueARS: round2(silvenLiquidated),
      silvenGeneratedTotalARS: round2(silvenLiquidated + provisionalEstimatedRevenueARS),
      silvenWithdrawnCommissionsARS: round2(silvenWithdrawn),
      silvenReinvestedCommissionsARS: round2(silvenReinvested),
      reconciliationDiffARS: round2(
        hyperliquidRealBalanceARS - (investorsEquityARS + totalSilvenPendingAndEst)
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

async function getPeriodMovementsCloud(
  supabaseAdmin: SupabaseClient,
  startDate: string,
  endDate: string
) {
  const { data } = await supabaseAdmin
    .from('movements')
    .select('id, kind, amount_ars, movement_date, valuation_before_ars')
    .in('kind', ['aporte', 'retiro'])
    .gte('movement_date', startDate)
    .lte('movement_date', endDate)
    .gt('movement_date', '2026-12-01')
    .order('movement_date', { ascending: true });

  let contributionsARS = 0;
  let withdrawalsARS = 0;
  const missingValuationDates: string[] = [];

  for (const r of data || []) {
    if (r.kind === 'aporte') contributionsARS += Math.abs(num(r.amount_ars));
    else if (r.kind === 'retiro') withdrawalsARS += Math.abs(num(r.amount_ars));
    if (r.valuation_before_ars === null || r.valuation_before_ars === undefined) {
      missingValuationDates.push(r.movement_date);
    }
  }

  return {
    contributionsARS: round2(contributionsARS),
    withdrawalsARS: round2(withdrawalsARS),
    movementCount: (data || []).length,
    missingValuationDates,
  };
}

export async function handleSupabaseApiRequest(req: Request): Promise<Response> {
  const cors = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const url = new URL(req.url);
  let pathname = url.pathname;
  if (pathname.startsWith('/.netlify/functions/api')) {
    pathname = '/api' + pathname.slice('/.netlify/functions/api'.length);
  }
  const method = req.method.toUpperCase();

  if (method === 'GET' && pathname === '/api/health') {
    const { url, serviceKey, anonKey } = getSupabaseEnv();
    return jsonResponse(
      {
        ok: true,
        service: 'silven-trading-cloud-api',
        mode: 'supabase',
        configured: Boolean(url && serviceKey),
        checks: {
          hasUrl: Boolean(url),
          hasAnonKey: Boolean(anonKey),
          hasServiceKey: Boolean(serviceKey),
        },
        timestamp: new Date().toISOString(),
      },
      200,
      cors
    );
  }

  let supabaseAdmin: SupabaseClient;
  try {
    supabaseAdmin = getAdminClient();
  } catch {
    return jsonResponse(
      {
        error: 'El servicio en la nube aún está completando su configuración. Contactá a Administración.',
        code: 'SERVICE_MISCONFIGURED',
      },
      503,
      cors
    );
  }

  const parseJson = async (): Promise<Record<string, unknown>> => {
    try {
      return (await req.json()) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  const idempotencyKey = (req.headers.get('x-idempotency-key') || '').trim().slice(0, 120) || null;

  try {
    // ==================== AUTH ====================
    if (method === 'POST' && pathname === '/api/auth/login') {
      const { email, password } = await parseJson();
      if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        return jsonResponse(
          { error: 'Ingresá tu usuario o correo electrónico y contraseña.', code: 'VALIDATION_ERROR' },
          400,
          cors
        );
      }
      const cleanIdentifier = email.trim().toLowerCase();

      // Lookup investor profile by username OR email (case-insensitive)
      let inv: SupaInvestorRow | null = null;
      const { data: byUsername } = await supabaseAdmin
        .from('investors')
        .select('*')
        .ilike('username', cleanIdentifier)
        .maybeSingle();
      if (byUsername) {
        inv = byUsername as SupaInvestorRow;
      } else {
        const { data: byEmail } = await supabaseAdmin
          .from('investors')
          .select('*')
          .ilike('email', cleanIdentifier)
          .maybeSingle();
        if (byEmail) inv = byEmail as SupaInvestorRow;
      }

      const authEmailToTry = inv?.email || (cleanIdentifier.includes('@') ? cleanIdentifier : null);

      // Path A: Try Supabase Auth signInWithPassword (when anon key + email are available)
      const { anonKey } = getSupabaseEnv();
      if (authEmailToTry && anonKey) {
        try {
          const anonClient = getAnonClient();
          const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
            email: authEmailToTry,
            password,
          });
          if (!signInErr && signInData.session && signInData.user) {
            const authUid = signInData.user.id;
            if (!inv) {
              const { data: byUid } = await supabaseAdmin
                .from('investors')
                .select('*')
                .eq('auth_user_id', authUid)
                .maybeSingle();
              if (byUid) inv = byUid as SupaInvestorRow;
            }
            if (!inv) {
              return jsonResponse(
                {
                  error: 'Tu cuenta no está autorizada para operar en SILVEN TRADING. Contactá a Administración.',
                  code: 'ACCOUNT_UNAUTHORIZED',
                },
                403,
                cors
              );
            }
            if (!inv.auth_user_id) {
              await supabaseAdmin.from('investors').update({ auth_user_id: authUid }).eq('id', inv.id);
            }
            return jsonResponse(
              {
                token: signInData.session.access_token,
                refreshToken: signInData.session.refresh_token,
                user: {
                  id: inv.id,
                  name: inv.name,
                  firstName: inv.first_name,
                  email: inv.email,
                  role: inv.role,
                  category: inv.category,
                },
                adminUnlocked: false,
                adminRemainingSeconds: 0,
              },
              200,
              cors
            );
          }
        } catch {
          // Fall through to server-side credential verification
        }
      }

      // Path B: Verify server-side salted scrypt credentials in public.investor_credentials
      if (inv) {
        const { data: cred } = await supabaseAdmin
          .from('investor_credentials')
          .select('password_hash')
          .eq('investor_id', inv.id)
          .maybeSingle();

        if (cred && verifySecret(password, cred.password_hash)) {
          const now = Date.now();
          const token = `svs_${crypto.randomBytes(32).toString('hex')}`;
          const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();

          await supabaseAdmin.from('user_sessions').delete().lt('expires_at', new Date(now).toISOString());
          await supabaseAdmin.from('user_sessions').insert({
            token,
            investor_id: inv.id,
            auth_user_id: inv.auth_user_id,
            role: inv.role,
            created_at: new Date(now).toISOString(),
            expires_at: expiresAt,
          });

          return jsonResponse(
            {
              token,
              user: {
                id: inv.id,
                name: inv.name,
                firstName: inv.first_name,
                email: inv.email,
                role: inv.role,
                category: inv.category,
              },
              adminUnlocked: false,
              adminRemainingSeconds: 0,
            },
            200,
            cors
          );
        }
      }

      return jsonResponse(
        {
          error: 'Usuario o contraseña incorrectos. Verificá tus datos e intentá nuevamente.',
          code: 'INVALID_CREDENTIALS',
        },
        401,
        cors
      );
    }

    if (method === 'POST' && pathname === '/api/auth/refresh') {
      const { refreshToken } = await parseJson();
      if (typeof refreshToken !== 'string' || !refreshToken.trim()) {
        return jsonResponse({ error: 'Sesión expirada. Iniciá sesión nuevamente.', code: 'SESSION_EXPIRED' }, 401, cors);
      }
      const anonClient = getAnonClient();
      const { data: refData, error: refErr } = await anonClient.auth.refreshSession({
        refresh_token: refreshToken.trim(),
      });
      if (refErr || !refData.session || !refData.user) {
        return jsonResponse({ error: 'Sesión expirada. Iniciá sesión nuevamente.', code: 'SESSION_EXPIRED' }, 401, cors);
      }
      const { data: inv } = await supabaseAdmin
        .from('investors')
        .select('*')
        .eq('auth_user_id', refData.user.id)
        .maybeSingle();
      if (!inv) {
        return jsonResponse({ error: 'Cuenta no autorizada.', code: 'ACCOUNT_UNAUTHORIZED' }, 403, cors);
      }
      const remaining =
        inv.role === 'admin'
          ? await getAdminRemainingSeconds(supabaseAdmin, refData.user.id)
          : 0;
      return jsonResponse(
        {
          token: refData.session.access_token,
          refreshToken: refData.session.refresh_token,
          user: {
            id: inv.id,
            name: inv.name,
            firstName: inv.first_name,
            email: inv.email,
            role: inv.role,
            category: inv.category,
          },
          adminUnlocked: inv.role === 'admin' && remaining > 0,
          adminRemainingSeconds: remaining,
        },
        200,
        cors
      );
    }

    const actor = await authenticateRequest(supabaseAdmin, req);

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const authHeader = req.headers.get('authorization') || '';
      const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (rawToken.startsWith('svs_')) {
        await supabaseAdmin.from('user_sessions').delete().eq('token', rawToken);
      }
      if (actor) {
        await supabaseAdmin.from('admin_sessions').delete().eq('auth_user_id', actor.authUserId);
      }
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      if (!actor) {
        return jsonResponse({ error: 'Sesión no válida o expirada.' }, 401, cors);
      }
      const remaining =
        actor.role === 'admin'
          ? await getAdminRemainingSeconds(supabaseAdmin, actor.authUserId)
          : 0;
      return jsonResponse(
        {
          user: {
            id: actor.investorId,
            name: actor.name,
            firstName: actor.firstName,
            email: actor.email,
            role: actor.role,
            category: actor.category,
          },
          adminUnlocked: actor.role === 'admin' && remaining > 0,
          adminRemainingSeconds: remaining,
        },
        200,
        cors
      );
    }

    // ==================== ADMIN PIN ====================
    if (method === 'POST' && pathname === '/api/admin/pin/verify') {
      if (!actor) return jsonResponse({ error: 'Sesión no válida.' }, 401, cors);
      if (actor.role !== 'admin') {
        return jsonResponse(
          { error: 'Acceso denegado. Solo la cuenta autorizada como administrador puede ingresar a Administración.' },
          403,
          cors
        );
      }

      const { pin } = await parseJson();
      if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
        return jsonResponse({ error: 'Ingresá un PIN numérico de 4 dígitos.' }, 400, cors);
      }

      // Ensure initial admin_security_state exists from ADMIN_CONTROL_PIN env var if table empty
      let { data: secState } = await supabaseAdmin
        .from('admin_security_state')
        .select('*')
        .eq('singleton_id', 1)
        .maybeSingle();

      if (!secState) {
        const envPin = (process.env.ADMIN_CONTROL_PIN || '').trim();
        if (!/^\d{4}$/.test(envPin)) {
          return jsonResponse(
            { error: 'El PIN administrativo aún no está configurado en variables de entorno.' },
            500,
            cors
          );
        }
        const { data: inserted } = await supabaseAdmin
          .from('admin_security_state')
          .upsert({
            singleton_id: 1,
            admin_pin_hash: hashSecret(envPin),
            pin_failed_attempts: 0,
            pin_lockout_until: null,
          })
          .select('*')
          .single();
        secState = inserted;
      }

      const nowMs = Date.now();
      if (secState.pin_lockout_until && new Date(secState.pin_lockout_until).getTime() > nowMs) {
        const remSec = Math.ceil((new Date(secState.pin_lockout_until).getTime() - nowMs) / 1000);
        return jsonResponse(
          {
            error: `Acceso bloqueado temporalmente por seguridad. Intentá nuevamente en ${remSec} segundos.`,
            remainingSeconds: remSec,
          },
          429,
          cors
        );
      }

      if (!verifySecret(pin, secState.admin_pin_hash)) {
        const attempts = (secState.pin_failed_attempts || 0) + 1;
        if (attempts >= PIN_MAX_ATTEMPTS) {
          const untilIso = new Date(nowMs + PIN_LOCKOUT_MS).toISOString();
          await supabaseAdmin
            .from('admin_security_state')
            .update({ pin_failed_attempts: 0, pin_lockout_until: untilIso, updated_at: new Date().toISOString() })
            .eq('singleton_id', 1);

          await supabaseAdmin.from('audit_log').insert({
            id: `aud-lock-${nowMs}`,
            action: 'SEGURIDAD',
            title: 'Bloqueo temporal de Administración',
            details: 'Se superaron 5 intentos fallidos de PIN.',
            date_label: formatDateLabel(),
            author: 'Sistema',
            actor_id: actor.investorId,
            actor_email: actor.email,
            actor_role: actor.role,
          });

          return jsonResponse(
            {
              error: 'Demasiados intentos fallidos. Acceso bloqueado temporalmente por 5 minutos.',
              remainingSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
            },
            429,
            cors
          );
        }

        await supabaseAdmin
          .from('admin_security_state')
          .update({ pin_failed_attempts: attempts, updated_at: new Date().toISOString() })
          .eq('singleton_id', 1);

        return jsonResponse(
          {
            error: `PIN incorrecto. Intentos restantes: ${PIN_MAX_ATTEMPTS - attempts}.`,
            remainingAttempts: PIN_MAX_ATTEMPTS - attempts,
          },
          401,
          cors
        );
      }

      const nowIso = new Date().toISOString();
      await supabaseAdmin
        .from('admin_security_state')
        .update({ pin_failed_attempts: 0, pin_lockout_until: null, updated_at: nowIso })
        .eq('singleton_id', 1);

      await supabaseAdmin.from('admin_sessions').upsert({
        auth_user_id: actor.authUserId,
        unlocked_at: nowIso,
        last_activity_at: nowIso,
        expires_at: new Date(nowMs + ADMIN_INACTIVITY_MS).toISOString(),
      });

      return jsonResponse(
        { unlocked: true, adminRemainingSeconds: Math.ceil(ADMIN_INACTIVITY_MS / 1000) },
        200,
        cors
      );
    }

    if (method === 'POST' && pathname === '/api/admin/lock') {
      if (actor) {
        await supabaseAdmin.from('admin_sessions').delete().eq('auth_user_id', actor.authUserId);
      }
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (method === 'POST' && pathname === '/api/admin/pin/change') {
      const denied = await requireAdminUnlocked(supabaseAdmin, actor, cors);
      if (denied) return denied;

      const { currentPin, newPin } = await parseJson();
      if (
        typeof currentPin !== 'string' ||
        typeof newPin !== 'string' ||
        !/^\d{4}$/.test(currentPin) ||
        !/^\d{4}$/.test(newPin)
      ) {
        return jsonResponse(
          { error: 'Tanto el PIN actual como el nuevo deben ser de 4 dígitos numéricos.' },
          400,
          cors
        );
      }

      const { data: secState } = await supabaseAdmin
        .from('admin_security_state')
        .select('admin_pin_hash')
        .eq('singleton_id', 1)
        .single();

      if (!secState || !verifySecret(currentPin, secState.admin_pin_hash)) {
        return jsonResponse({ error: 'El PIN actual ingresado es incorrecto.' }, 401, cors);
      }

      const nowIso = new Date().toISOString();
      await supabaseAdmin
        .from('admin_security_state')
        .update({ admin_pin_hash: hashSecret(newPin), updated_at: nowIso })
        .eq('singleton_id', 1);

      await supabaseAdmin.from('audit_log').insert({
        id: `aud-pin-${Date.now()}`,
        action: 'SEGURIDAD',
        title: 'PIN administrativo actualizado',
        details: 'El PIN de acceso al panel Administración fue modificado de forma segura.',
        date_label: formatDateLabel(nowIso),
        author: 'Administrador',
        actor_id: actor!.investorId,
        actor_email: actor!.email,
        actor_role: actor!.role,
      });

      return jsonResponse({ ok: true, message: 'PIN actualizado correctamente.' }, 200, cors);
    }

    // ==================== INVESTOR ROUTES ====================
    if (method === 'GET' && pathname === '/api/investor/dashboard') {
      if (!actor) return jsonResponse({ error: 'Sesión no válida.' }, 401, cors);

      const snapshot = await computeCloudSnapshot(supabaseAdmin);
      const me = snapshot.investors.find((i) => i.id === actor.investorId);
      if (!me) return jsonResponse({ error: 'Cuenta de inversor no encontrada.' }, 404, cors);

      const [movsRes, notifsRes, allocsRes, opsRes] = await Promise.all([
        supabaseAdmin
          .from('movements')
          .select('id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars, movement_date, status')
          .eq('investor_id', me.id)
          .order('movement_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(60),
        supabaseAdmin
          .from('notifications')
          .select('id, icon, title, message, time_label, unread, tone')
          .eq('investor_id', me.id)
          .order('created_at', { ascending: false })
          .limit(40),
        supabaseAdmin
          .from('period_allocations')
          .select('share_pct, gross_gain_ars, estimated_fee_ars, net_gain_ars, period_results!inner(start_date, end_date, month_key, status)')
          .eq('investor_id', me.id),
        supabaseAdmin
          .from('operations')
          .select('id, asset, icon, date_label, time_label, type_label, status, capital_ars, result_ars, result_pct')
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      const myAllocations = ((allocsRes.data || []) as unknown as {
        share_pct: number | string;
        gross_gain_ars: number | string;
        estimated_fee_ars: number | string;
        net_gain_ars: number | string;
        period_results: { start_date: string; end_date: string; month_key: string; status: 'provisional' | 'closed' };
      }[])
        .map((a) => ({
          startDate: a.period_results.start_date,
          endDate: a.period_results.end_date,
          monthKey: a.period_results.month_key,
          status: a.period_results.status,
          grossGainARS: num(a.gross_gain_ars),
          feeARS: num(a.estimated_fee_ars),
          netGainARS: num(a.net_gain_ars),
          sharePct: num(a.share_pct),
        }))
        .sort((x, y) => x.endDate.localeCompare(y.endDate));

      const latestAlloc = myAllocations[myAllocations.length - 1];
      const baseNetCapital = Math.max(1, me.totalContributionsARS - me.totalWithdrawalsARS);
      const weeklyEvolutionPct = latestAlloc
        ? round2((latestAlloc.netGainARS / baseNetCapital) * 100)
        : 0;
      const currentMonthKey = latestAlloc?.monthKey || new Date().toISOString().slice(0, 7);
      const monthNetGainARS = myAllocations
        .filter((a) => a.monthKey === currentMonthKey)
        .reduce((s, a) => s + a.netGainARS, 0);
      const monthlyEvolutionPct = round2((monthNetGainARS / baseNetCapital) * 100);

      return jsonResponse(
        {
          investor: me,
          fundContext: {
            exchangeRate: snapshot.exchangeRate,
            baseExchangeRate: snapshot.baseExchangeRate,
            currency: snapshot.currency,
            totalCommonEquityARS: snapshot.summary.totalCapitalManagedARS,
            fundReturnPct: snapshot.summary.monthlyReturnPct,
            lastUpdatedAt: snapshot.lastUpdatedAt,
            nextMonthlyClose: getNextMonthlyCloseLabel(),
            weeklyEvolutionPct,
            monthlyEvolutionPct,
            historicalEvolutionPct: me.netReturnPct,
          },
          evolutionHistory: myAllocations,
          movements: (movsRes.data || []).map((m) => ({
            id: m.id,
            kind: m.kind,
            icon: m.icon,
            title: m.title,
            subtitle: m.subtitle,
            amountARS: num(m.amount_ars),
            resultingBalanceARS: num(m.resulting_balance_ars),
            movementDate: m.movement_date,
            status: m.status,
          })),
          notifications: (notifsRes.data || []).map((n) => ({
            id: n.id,
            icon: n.icon,
            title: n.title,
            message: n.message,
            timeLabel: n.time_label,
            unread: Boolean(n.unread),
            tone: n.tone,
          })),
          operations:
            actor.role === 'admin'
              ? (opsRes.data || []).map((o) => ({
                  id: o.id,
                  asset: o.asset,
                  icon: o.icon,
                  dateLabel: o.date_label,
                  timeLabel: o.time_label,
                  typeLabel: o.type_label,
                  status: o.status,
                  capitalARS: num(o.capital_ars),
                  resultARS: num(o.result_ars),
                  resultPct: num(o.result_pct),
                }))
              : [],
        },
        200,
        cors
      );
    }

    if (method === 'POST' && pathname === '/api/investor/notifications/read-all') {
      if (!actor) return jsonResponse({ error: 'Sesión no válida.' }, 401, cors);
      await supabaseAdmin.from('notifications').update({ unread: false }).eq('investor_id', actor.investorId);
      return jsonResponse({ ok: true }, 200, cors);
    }

    const notifReadMatch = pathname.match(/^\/api\/investor\/notifications\/([^/]+)\/read$/);
    if (method === 'POST' && notifReadMatch) {
      if (!actor) return jsonResponse({ error: 'Sesión no válida.' }, 401, cors);
      await supabaseAdmin
        .from('notifications')
        .update({ unread: false })
        .eq('id', decodeURIComponent(notifReadMatch[1]))
        .eq('investor_id', actor.investorId);
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (method === 'POST' && pathname === '/api/investor/push-toggle') {
      if (!actor) return jsonResponse({ error: 'Sesión no válida.' }, 401, cors);
      const { data: row } = await supabaseAdmin
        .from('investors')
        .select('push_enabled')
        .eq('id', actor.investorId)
        .single();
      const next = !(row?.push_enabled ?? true);
      await supabaseAdmin.from('investors').update({ push_enabled: next }).eq('id', actor.investorId);
      return jsonResponse({ pushEnabled: next }, 200, cors);
    }

    // ==================== ADMIN ROUTES ====================
    if (pathname.startsWith('/api/admin/')) {
      const denied = await requireAdminUnlocked(supabaseAdmin, actor, cors);
      if (denied) return denied;
      const admin = actor!;

      if (method === 'GET' && pathname === '/api/admin/overview') {
        const snapshot = await computeCloudSnapshot(supabaseAdmin);
        const [auditRes, snapsRes, commRes, remaining] = await Promise.all([
          supabaseAdmin
            .from('audit_log')
            .select('id, action, title, details, date_label, author, created_at')
            .order('created_at', { ascending: false })
            .limit(60),
          supabaseAdmin
            .from('valuation_snapshots')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(40),
          supabaseAdmin
            .from('commission_history')
            .select('id, investor_id, old_rate, new_rate, note, changed_at, investors!inner(name)')
            .order('changed_at', { ascending: false })
            .limit(30),
          getAdminRemainingSeconds(supabaseAdmin, admin.authUserId),
        ]);

        return jsonResponse(
          {
            ...snapshot,
            adminRemainingSeconds: remaining,
            auditLog: (auditRes.data || []).map((a) => ({
              id: a.id,
              action: a.action,
              title: a.title,
              details: a.details,
              dateLabel: a.date_label,
              author: a.author,
              createdAt: a.created_at,
            })),
            valuationSnapshots: (snapsRes.data || []).map((v) => ({
              id: v.id,
              snapshotDate: v.snapshot_date,
              eventType: v.event_type,
              description: v.description,
              investorsEquityARS: num(v.investors_equity_ars),
              hyperliquidBalanceARS: num(v.hyperliquid_balance_ars),
              navPerUnit: num(v.nav_per_unit),
              shares: Array.isArray(v.shares_json) ? v.shares_json : [],
              createdAt: v.created_at,
            })),
            commissionHistory: ((commRes.data || []) as unknown as {
              id: string;
              investor_id: string;
              old_rate: number | string;
              new_rate: number | string;
              note: string;
              changed_at: string;
              investors: { name: string };
            }[]).map((c) => ({
              id: c.id,
              investorId: c.investor_id,
              investorName: c.investors.name,
              oldRate: num(c.old_rate),
              newRate: num(c.new_rate),
              note: c.note,
              changedAt: c.changed_at,
            })),
          },
          200,
          cors
        );
      }

      if (method === 'GET' && pathname === '/api/admin/period-movements') {
        const startDate = (url.searchParams.get('startDate') || '').slice(0, 10);
        const endDate = (url.searchParams.get('endDate') || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
          return jsonResponse({ error: 'Fechas inválidas.' }, 400, cors);
        }
        const summary = await getPeriodMovementsCloud(supabaseAdmin, startDate, endDate);
        return jsonResponse(summary, 200, cors);
      }

      if (method === 'POST' && (pathname === '/api/admin/results/preview' || pathname === '/api/admin/results')) {
        const body = await parseJson();
        const startDate = String(body.startDate || '').slice(0, 10);
        const endDate = String(body.endDate || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
          return jsonResponse({ error: 'Las fechas inicial y final son obligatorias.' }, 400, cors);
        }

        if (pathname === '/api/admin/results' && idempotencyKey) {
          const { data: cached } = await supabaseAdmin
            .from('idempotency_keys')
            .select('response_json')
            .eq('key', idempotencyKey)
            .maybeSingle();
          if (cached) return jsonResponse(cached.response_json, 200, cors);
        }

        const monthKey = endDate.slice(0, 7);
        const { data: locked } = await supabaseAdmin
          .from('locked_periods')
          .select('month_key')
          .eq('month_key', monthKey)
          .maybeSingle();
        if (locked) {
          return jsonResponse({ error: `El período ${monthKey} ya fue cerrado y bloqueado.` }, 400, cors);
        }

        const snapshot = await computeCloudSnapshot(supabaseAdmin);
        const movSummary = await getPeriodMovementsCloud(supabaseAdmin, startDate, endDate);
        if (movSummary.missingValuationDates.length > 0 && !body.overrideValuationARS) {
          return jsonResponse(
            {
              requiresValuation: true,
              missingValuationDates: movSummary.missingValuationDates,
              message: 'Faltan valuaciones en fechas intermedias con aportes o retiros.',
            },
            200,
            cors
          );
        }

        const mode = body.mode === 'direct_net' ? 'direct_net' : 'balance_diff';
        const currency = body.currency === 'USDC' ? 'USDC' : 'USDT';
        const rate = Number(body.exchangeRate) > 0 ? Number(body.exchangeRate) : snapshot.exchangeRate;
        const contribCrypto = rate > 0 ? movSummary.contributionsARS / rate : 0;
        const wdCrypto = rate > 0 ? movSummary.withdrawalsARS / rate : 0;
        const netResultCrypto =
          mode === 'direct_net'
            ? round2(Number(body.directNetCrypto) || 0)
            : round2(
                (Number(body.currentBalanceCrypto) || 0) -
                  (Number(body.previousBalanceCrypto) || 0) -
                  contribCrypto +
                  wdCrypto
              );
        const netResultARS = round2(netResultCrypto * rate);

        const allocations = snapshot.investors.map((inv) => {
          const grossGainARS = round2(netResultARS * (inv.sharePct / 100));
          const nextCumGross = round2(inv.provisionalGrossGainARS + grossGainARS);
          const preFeeAfter = inv.finalizedBalanceARS + nextCumGross;
          const eligibleAboveHWM = Math.max(0, preFeeAfter - inv.highWaterMarkARS);
          const effectiveRate = inv.category === 'founder' ? 0 : inv.commissionRate;
          const nextTotalFee =
            effectiveRate > 0 && nextCumGross > 0
              ? round2(Math.min(nextCumGross, eligibleAboveHWM) * (effectiveRate / 100))
              : 0;
          const deltaFee = round2(nextTotalFee - inv.provisionalEstimatedFeeARS);
          const netGainARS = round2(grossGainARS - deltaFee);
          return {
            investorId: inv.id,
            investorName: inv.name,
            category: inv.category,
            commissionRate: effectiveRate,
            sharePct: inv.sharePct,
            grossGainARS,
            estimatedFeeARS: deltaFee,
            netGainARS,
            previousBalanceARS: inv.currentBalanceARS,
            newBalanceARS: round2(inv.currentBalanceARS + netGainARS),
          };
        });

        const preview = {
          requiresValuation: false,
          monthKey,
          mode,
          currency,
          exchangeRate: rate,
          contributionsARS: movSummary.contributionsARS,
          withdrawalsARS: movSummary.withdrawalsARS,
          netResultCrypto,
          netResultARS,
          isProfit: netResultARS >= 0,
          totalEstimatedCommissionARS: round2(allocations.reduce((s, a) => s + a.estimatedFeeARS, 0)),
          newInvestorsEquityARS: round2(allocations.reduce((s, a) => s + a.newBalanceARS, 0)),
          newHyperliquidBalanceARS: round2(snapshot.summary.hyperliquidRealBalanceARS + netResultARS),
          allocations,
        };

        if (pathname === '/api/admin/results/preview') {
          return jsonResponse(preview, 200, cors);
        }

        const nowIso = new Date().toISOString();
        const periodId = `per-${Date.now()}`;
        const dateLabel = formatDateLabel(endDate);
        const proofImage = isValidImageDataUrl(body.proofImage) ? body.proofImage : null;
        const prevCrypto =
          mode === 'direct_net'
            ? snapshot.summary.hyperliquidRealBalanceCrypto
            : Number(body.previousBalanceCrypto) || 0;
        const currCrypto =
          mode === 'direct_net'
            ? round2(prevCrypto + netResultCrypto)
            : Number(body.currentBalanceCrypto) || 0;

        const { error: prErr } = await supabaseAdmin.from('period_results').insert({
          id: periodId,
          month_key: monthKey,
          start_date: startDate,
          end_date: endDate,
          mode,
          currency,
          previous_balance_crypto: prevCrypto,
          current_balance_crypto: currCrypto,
          contributions_ars: movSummary.contributionsARS,
          withdrawals_ars: movSummary.withdrawalsARS,
          exchange_rate: rate,
          net_result_crypto: netResultCrypto,
          net_result_ars: netResultARS,
          status: 'provisional',
          notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : '',
          proof_image: proofImage,
          idempotency_key: idempotencyKey,
          created_by: admin.investorId,
          created_at: nowIso,
        });
        if (prErr) throw new Error(prErr.message);

        await supabaseAdmin.from('period_allocations').insert(
          allocations.map((a) => ({
            id: `alloc-${periodId}-${a.investorId}`,
            period_id: periodId,
            investor_id: a.investorId,
            share_pct: a.sharePct,
            gross_gain_ars: a.grossGainARS,
            estimated_fee_ars: a.estimatedFeeARS,
            net_gain_ars: a.netGainARS,
          }))
        );

        await supabaseAdmin.from('movements').insert(
          allocations.map((a) => ({
            id: `mov-${periodId}-${a.investorId}`,
            investor_id: a.investorId,
            kind: a.netGainARS >= 0 ? 'ganancia' : 'perdida',
            icon: a.netGainARS >= 0 ? 'trending_up' : 'trending_down',
            title: a.netGainARS >= 0 ? 'Resultado semanal provisional' : 'Pérdida operativa provisional',
            subtitle: `${dateLabel} · Cuota ${a.sharePct}%${a.estimatedFeeARS > 0 ? ` · Comisión est. ${formatARS(a.estimatedFeeARS)}` : ''} · Provisional`,
            amount_ars: a.netGainARS,
            resulting_balance_ars: a.newBalanceARS,
            movement_date: endDate,
            status: 'provisional',
            valuation_before_ars: preview.newInvestorsEquityARS - netResultARS,
            created_by: admin.investorId,
            created_at: nowIso,
          }))
        );

        await supabaseAdmin.from('notifications').insert(
          allocations.map((a) => ({
            id: `notif-${periodId}-${a.investorId}`,
            investor_id: a.investorId,
            icon: 'account_balance_wallet',
            title: 'Actualización semanal de tu inversión',
            message: `Resultado provisional (${startDate} a ${endDate}): ${a.netGainARS >= 0 ? '+' : ''}${formatARS(a.netGainARS)} ARS. Nuevo saldo estimado: ${formatARS(a.newBalanceARS)} ARS.`,
            time_label: dateLabel,
            unread: true,
            tone: a.netGainARS >= 0 ? 'positive' : 'neutral',
            created_at: nowIso,
          }))
        );

        await supabaseAdmin.from('app_settings').upsert([
          { key: 'exchange_rate', value: String(rate), is_public: true, updated_at: nowIso },
          { key: 'hyperliquid_currency', value: currency, is_public: true, updated_at: nowIso },
          { key: 'last_updated_at', value: nowIso, is_public: true, updated_at: nowIso },
        ]);

        await supabaseAdmin.from('audit_log').insert({
          id: `aud-${periodId}`,
          action: 'RESULTADO',
          title: `Resultado provisional ${netResultCrypto >= 0 ? '+' : ''}${netResultCrypto} ${currency} (${formatARS(netResultARS)})`,
          details: `Período ${startDate} a ${endDate}.`,
          date_label: dateLabel,
          author: 'Administrador',
          actor_id: admin.investorId,
          actor_email: admin.email,
          actor_role: admin.role,
          entity_type: 'period_result',
          entity_id: periodId,
          created_at: nowIso,
        });

        const payload = { ok: true, periodId, preview };
        if (idempotencyKey) {
          await supabaseAdmin.from('idempotency_keys').upsert({
            key: idempotencyKey,
            actor_id: admin.investorId,
            endpoint: 'POST /api/admin/results',
            response_json: payload,
            created_at: nowIso,
          });
        }
        return jsonResponse(payload, 200, cors);
      }

      if (method === 'POST' && pathname === '/api/admin/investors') {
        if (idempotencyKey) {
          const { data: cached } = await supabaseAdmin
            .from('idempotency_keys')
            .select('response_json')
            .eq('key', idempotencyKey)
            .maybeSingle();
          if (cached) return jsonResponse(cached.response_json, 200, cors);
        }

        const { name, email, password, category, commissionRate, initialCapitalARS, date } = await parseJson();
        const capital = Number(initialCapitalARS);
        if (typeof name !== 'string' || name.trim().length < 2) {
          return jsonResponse({ error: 'Ingresá el nombre completo del inversor.' }, 400, cors);
        }
        if (typeof email !== 'string' || !email.includes('@')) {
          return jsonResponse({ error: 'Ingresá un correo electrónico válido.' }, 400, cors);
        }
        if (typeof password !== 'string' || password.trim().length < 8) {
          return jsonResponse({ error: 'Definí una contraseña segura de al menos 8 caracteres.' }, 400, cors);
        }
        if (!Number.isFinite(capital) || capital <= 0) {
          return jsonResponse({ error: 'El capital inicial debe ser mayor a 0.' }, 400, cors);
        }

        const cleanEmail = email.trim().toLowerCase();
        const cleanName = name.trim();
        const firstName = cleanName.split(' ')[0] || cleanName;
        const cat = category === 'founder' ? 'founder' : 'external';
        const feeRate = cat === 'founder' ? 0 : Math.max(0, Math.min(100, Number(commissionRate ?? 60)));

        // Create Supabase Auth user (public signups disabled; admin-only provisioning)
        const { data: authCreated, error: authErr } = await supabaseAdmin.auth.admin.createUser({
          email: cleanEmail,
          password: password.trim(),
          email_confirm: true,
          user_metadata: { name: cleanName, role: 'investor' },
        });
        if (authErr || !authCreated.user) {
          return jsonResponse(
            { error: authErr?.message || 'No se pudo crear la cuenta autenticada del inversor.' },
            400,
            cors
          );
        }

        const snapshot = await computeCloudSnapshot(supabaseAdmin);
        const navPerUnit =
          snapshot.totalUnits > 0 && snapshot.summary.totalCapitalManagedARS > 0
            ? snapshot.summary.totalCapitalManagedARS / snapshot.totalUnits
            : 1;
        const newUnits = capital / navPerUnit;
        const nowIso = new Date().toISOString();
        const movDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : nowIso.slice(0, 10);
        const id = `inv-${Date.now()}`;

        const { error: invErr } = await supabaseAdmin.from('investors').insert({
          id,
          auth_user_id: authCreated.user.id,
          name: cleanName,
          first_name: firstName,
          email: cleanEmail,
          role: 'investor',
          category: cat,
          commission_rate: feeRate,
          initial_capital_ars: capital,
          total_contributions_ars: capital,
          total_withdrawals_ars: 0,
          finalized_balance_ars: capital,
          high_water_mark_ars: capital,
          units: newUnits,
          push_enabled: true,
          created_at: nowIso,
          updated_at: nowIso,
        });
        if (invErr) {
          await supabaseAdmin.auth.admin.deleteUser(authCreated.user.id);
          return jsonResponse({ error: invErr.message }, 400, cors);
        }

        const after = await computeCloudSnapshot(supabaseAdmin);
        const created = after.investors.find((i) => i.id === id)!;
        const dateLabel = formatDateLabel(movDate);

        await supabaseAdmin.from('movements').insert({
          id: `mov-init-${id}`,
          investor_id: id,
          kind: 'aporte',
          icon: 'account_balance_wallet',
          title: 'Aporte inicial de capital',
          subtitle: `${dateLabel} · Participación ${created.sharePct}% (${cat === 'founder' ? 'Socio fundador' : `Inversor externo · Fee ${feeRate}%`})`,
          amount_ars: capital,
          resulting_balance_ars: capital,
          movement_date: movDate,
          status: 'final',
          valuation_before_ars: snapshot.summary.totalCapitalManagedARS,
          created_by: admin.investorId,
          created_at: nowIso,
        });

        await supabaseAdmin.from('notifications').insert({
          id: `notif-init-${id}`,
          investor_id: id,
          icon: 'add_card',
          title: 'Bienvenido/a a SILVEN TRADING',
          message: `Tu cuenta fue creada con un capital inicial de ${formatARS(capital)} ARS y participación del ${created.sharePct}%.`,
          time_label: dateLabel,
          unread: true,
          tone: 'positive',
          created_at: nowIso,
        });

        await supabaseAdmin.from('audit_log').insert({
          id: `aud-inv-${id}`,
          action: 'NUEVO_INVERSOR',
          title: `Inversor incorporado: ${cleanName} (${formatARS(capital)})`,
          details: `Categoría: ${cat} · Comisión: ${feeRate}% · Cuota: ${created.sharePct}%.`,
          date_label: dateLabel,
          author: 'Administrador',
          actor_id: admin.investorId,
          actor_email: admin.email,
          actor_role: admin.role,
          entity_type: 'investor',
          entity_id: id,
          created_at: nowIso,
        });

        await supabaseAdmin
          .from('app_settings')
          .upsert({ key: 'last_updated_at', value: nowIso, is_public: true, updated_at: nowIso });

        const payload = { ok: true, investor: created };
        if (idempotencyKey) {
          await supabaseAdmin.from('idempotency_keys').upsert({
            key: idempotencyKey,
            actor_id: admin.investorId,
            endpoint: 'POST /api/admin/investors',
            response_json: payload,
            created_at: nowIso,
          });
        }
        return jsonResponse(payload, 200, cors);
      }

      if (method === 'POST' && pathname === '/api/admin/contributions') {
        const { investorId, amountARS, date, note } = await parseJson();
        const { data, error } = await supabaseAdmin.rpc('silven_register_contribution', {
          p_investor_id: String(investorId || ''),
          p_amount_ars: Number(amountARS),
          p_mov_date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
          p_note: typeof note === 'string' ? note.slice(0, 200) : '',
          p_actor_id: admin.investorId,
          p_actor_email: admin.email,
          p_idempotency_key: idempotencyKey,
        });
        if (error) return jsonResponse({ error: error.message }, 400, cors);
        return jsonResponse(data, 200, cors);
      }

      if (method === 'POST' && pathname === '/api/admin/withdrawals') {
        const { investorId, amountARS, date, note } = await parseJson();
        const { data, error } = await supabaseAdmin.rpc('silven_register_withdrawal', {
          p_investor_id: String(investorId || ''),
          p_amount_ars: Number(amountARS),
          p_mov_date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
          p_note: typeof note === 'string' ? note.slice(0, 200) : '',
          p_actor_id: admin.investorId,
          p_actor_email: admin.email,
          p_idempotency_key: idempotencyKey,
        });
        if (error) return jsonResponse({ error: error.message }, 400, cors);
        return jsonResponse(data, 200, cors);
      }

      if (method === 'POST' && pathname === '/api/admin/adjustments') {
        const { investorId, amountARS, reason, date, referenceMovementId } = await parseJson();
        const { data, error } = await supabaseAdmin.rpc('silven_record_adjustment', {
          p_investor_id: String(investorId || ''),
          p_amount_ars: Number(amountARS),
          p_reason: typeof reason === 'string' ? reason.slice(0, 240) : '',
          p_mov_date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
          p_actor_id: admin.investorId,
          p_actor_email: admin.email,
          p_reference_movement_id: typeof referenceMovementId === 'string' ? referenceMovementId : null,
          p_idempotency_key: idempotencyKey,
        });
        if (error) return jsonResponse({ error: error.message }, 400, cors);
        return jsonResponse(data, 200, cors);
      }

      const valuesMatch = pathname.match(/^\/api\/admin\/investors\/([^/]+)\/values$/);
      if (method === 'PATCH' && valuesMatch) {
        const invId = decodeURIComponent(valuesMatch[1]);
        const body = await parseJson();

        const snapshot = await computeCloudSnapshot(supabaseAdmin);
        const target = snapshot.investors.find((i) => i.id === invId);
        if (!target) {
          return jsonResponse({ error: 'Inversor no encontrado.' }, 404, cors);
        }

        const nextName =
          typeof body.name === 'string' && body.name.trim().length >= 2
            ? body.name.trim().slice(0, 120)
            : target.name;
        const nextFirstName = nextName.split(' ')[0] || nextName;
        const nextUsername =
          typeof body.username === 'string' && body.username.trim().length >= 2
            ? body.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40)
            : target.username || null;

        const nextInitialCapital =
          body.initialCapitalARS !== undefined ? round2(Number(body.initialCapitalARS)) : target.initialCapitalARS;
        const nextTotalContributions =
          body.totalContributionsARS !== undefined
            ? round2(Number(body.totalContributionsARS))
            : target.totalContributionsARS;
        const nextTotalWithdrawals =
          body.totalWithdrawalsARS !== undefined
            ? round2(Number(body.totalWithdrawalsARS))
            : target.totalWithdrawalsARS;
        const desiredBalance =
          body.currentBalanceARS !== undefined ? round2(Number(body.currentBalanceARS)) : target.currentBalanceARS;
        const nextCommRate =
          body.commissionRate !== undefined ? round2(Number(body.commissionRate)) : target.commissionRate;
        const note =
          typeof body.note === 'string' && body.note.trim()
            ? body.note.trim().slice(0, 240)
            : 'Actualización directa de valores desde Administración';

        if (
          !Number.isFinite(nextInitialCapital) || nextInitialCapital < 0 ||
          !Number.isFinite(nextTotalContributions) || nextTotalContributions < 0 ||
          !Number.isFinite(nextTotalWithdrawals) || nextTotalWithdrawals < 0 ||
          !Number.isFinite(desiredBalance) || desiredBalance < 0 ||
          !Number.isFinite(nextCommRate) || nextCommRate < 0 || nextCommRate > 100
        ) {
          return jsonResponse({ error: 'Ingresá valores numéricos válidos mayores o iguales a 0.' }, 400, cors);
        }

        if (nextUsername && nextUsername !== (target.username || '').toLowerCase()) {
          const { data: dupUser } = await supabaseAdmin
            .from('investors')
            .select('id')
            .ilike('username', nextUsername)
            .neq('id', invId)
            .maybeSingle();
          if (dupUser) {
            return jsonResponse({ error: `El usuario "${nextUsername}" ya está asignado a otra cuenta.` }, 400, cors);
          }
        }

        const nowIso = new Date().toISOString();
        const dateLabel = formatDateLabel(nowIso);
        const movDate = nowIso.slice(0, 10);

        let provisionalNetKept = target.provisionalNetGainARS;
        let nextFinalizedBalance = round2(desiredBalance - provisionalNetKept);

        // If target balance is below open provisional gain, zero investor's provisional allocations so balance matches cleanly
        if (nextFinalizedBalance < 0) {
          const { data: openPeriods } = await supabaseAdmin
            .from('period_results')
            .select('id')
            .eq('status', 'provisional');
          const openIds = (openPeriods || []).map((p) => p.id);
          if (openIds.length > 0) {
            await supabaseAdmin
              .from('period_allocations')
              .update({ gross_gain_ars: 0, estimated_fee_ars: 0, net_gain_ars: 0 })
              .eq('investor_id', invId)
              .in('period_id', openIds);
          }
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
        const nextUnits = navPerUnit > 0 ? Math.round((desiredBalance / navPerUnit) * 1e8) / 1e8 : desiredBalance;

        const { error: updErr } = await supabaseAdmin
          .from('investors')
          .update({
            name: nextName,
            first_name: nextFirstName,
            username: nextUsername,
            commission_rate: nextCommRate,
            initial_capital_ars: nextInitialCapital,
            total_contributions_ars: nextTotalContributions,
            total_withdrawals_ars: nextTotalWithdrawals,
            finalized_balance_ars: nextFinalizedBalance,
            finalized_gross_gain_ars: nextFinalizedGrossGain,
            finalized_net_gain_ars: nextFinalizedNetGain,
            high_water_mark_ars: nextHWM,
            units: nextUnits,
            updated_at: nowIso,
          })
          .eq('id', invId);

        if (updErr) {
          return jsonResponse({ error: updErr.message }, 400, cors);
        }

        const deltaBalance = round2(desiredBalance - target.currentBalanceARS);
        if (deltaBalance !== 0) {
          await supabaseAdmin.from('movements').insert({
            id: `mov-edit-${Date.now()}-${invId}`,
            investor_id: invId,
            kind: 'ajuste',
            icon: 'tune',
            title: 'Actualización de saldo desde Administración',
            subtitle: `${dateLabel} · ${note}`,
            amount_ars: deltaBalance,
            resulting_balance_ars: desiredBalance,
            movement_date: movDate,
            status: 'final',
            valuation_before_ars: snapshot.summary.totalCapitalManagedARS,
            created_by: admin.investorId,
            created_at: nowIso,
          });
          await supabaseAdmin.from('notifications').insert({
            id: `notif-edit-${Date.now()}-${invId}`,
            investor_id: invId,
            icon: 'account_balance_wallet',
            title: 'Se actualizaron tus valores',
            message: `Tu saldo actualizado es de ${formatARS(desiredBalance)} ARS.`,
            time_label: dateLabel,
            unread: true,
            tone: deltaBalance >= 0 ? 'positive' : 'neutral',
            created_at: nowIso,
          });
        }

        const after = await computeCloudSnapshot(supabaseAdmin);
        const updatedInv = after.investors.find((i) => i.id === invId)!;

        await supabaseAdmin.from('audit_log').insert({
          id: `aud-edit-${Date.now()}-${invId}`,
          action: 'EDICION_VALORES',
          title: `Valores actualizados: ${updatedInv.name} (${formatARS(updatedInv.currentBalanceARS)})`,
          details: `${note} · Saldo: ${formatARS(target.currentBalanceARS)} → ${formatARS(updatedInv.currentBalanceARS)} · Aportes: ${formatARS(nextTotalContributions)}.`,
          date_label: dateLabel,
          author: 'Administrador',
          actor_id: admin.investorId,
          actor_email: admin.email,
          actor_role: admin.role,
          entity_type: 'investor',
          entity_id: invId,
          before_state: {
            name: target.name,
            username: target.username,
            initialCapitalARS: target.initialCapitalARS,
            totalContributionsARS: target.totalContributionsARS,
            totalWithdrawalsARS: target.totalWithdrawalsARS,
            currentBalanceARS: target.currentBalanceARS,
            commissionRate: target.commissionRate,
          },
          after_state: {
            name: updatedInv.name,
            username: updatedInv.username,
            initialCapitalARS: updatedInv.initialCapitalARS,
            totalContributionsARS: updatedInv.totalContributionsARS,
            totalWithdrawalsARS: updatedInv.totalWithdrawalsARS,
            currentBalanceARS: updatedInv.currentBalanceARS,
            commissionRate: updatedInv.commissionRate,
          },
          created_at: nowIso,
        });

        await supabaseAdmin
          .from('app_settings')
          .upsert({ key: 'last_updated_at', value: nowIso, is_public: true, updated_at: nowIso });

        return jsonResponse({ ok: true, investor: updatedInv }, 200, cors);
      }

      const commMatch = pathname.match(/^\/api\/admin\/investors\/([^/]+)\/commission$/);
      if (method === 'PATCH' && commMatch) {
        const invId = decodeURIComponent(commMatch[1]);
        const { commissionRate, note } = await parseJson();
        const rate = Number(commissionRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
          return jsonResponse({ error: 'La comisión debe estar entre 0% y 100%.' }, 400, cors);
        }
        const { data: inv } = await supabaseAdmin.from('investors').select('*').eq('id', invId).maybeSingle();
        if (!inv) return jsonResponse({ error: 'Inversor no encontrado.' }, 404, cors);

        const nowIso = new Date().toISOString();
        await supabaseAdmin
          .from('investors')
          .update({ commission_rate: round2(rate), updated_at: nowIso })
          .eq('id', invId);
        await supabaseAdmin.from('commission_history').insert({
          id: `ch-${Date.now()}`,
          investor_id: invId,
          old_rate: num(inv.commission_rate),
          new_rate: round2(rate),
          note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 240) : 'Actualización individual',
          changed_by: admin.investorId,
          changed_at: nowIso,
        });
        await supabaseAdmin.from('audit_log').insert({
          id: `aud-comm-${Date.now()}`,
          action: 'COMISION',
          title: `Comisión modificada para ${inv.name}: ${num(inv.commission_rate)}% → ${round2(rate)}%`,
          details: typeof note === 'string' ? note.slice(0, 240) : '',
          date_label: formatDateLabel(nowIso),
          author: 'Administrador',
          actor_id: admin.investorId,
          actor_email: admin.email,
          actor_role: admin.role,
          entity_type: 'investor',
          entity_id: invId,
          created_at: nowIso,
        });
        return jsonResponse({ ok: true }, 200, cors);
      }

      if (method === 'POST' && pathname === '/api/admin/monthly-close/preview') {
        const { monthKey } = await parseJson();
        const mk = String(monthKey || '');
        if (!/^\d{4}-\d{2}$/.test(mk)) {
          return jsonResponse({ error: 'Seleccioná un mes válido (AAAA-MM).' }, 400, cors);
        }
        const { data: locked } = await supabaseAdmin
          .from('locked_periods')
          .select('month_key')
          .eq('month_key', mk)
          .maybeSingle();
        if (locked) return jsonResponse({ error: `El mes ${mk} ya fue cerrado y bloqueado.` }, 400, cors);

        const { data: openPeriods } = await supabaseAdmin
          .from('period_results')
          .select('*')
          .eq('month_key', mk)
          .eq('status', 'provisional');
        if (!openPeriods || openPeriods.length === 0) {
          return jsonResponse({ error: `No hay resultados provisionales pendientes de cierre en ${mk}.` }, 400, cors);
        }

        const snapshot = await computeCloudSnapshot(supabaseAdmin);
        const { data: allocRows } = await supabaseAdmin
          .from('period_allocations')
          .select('investor_id, gross_gain_ars, period_results!inner(month_key, status)')
          .eq('period_results.month_key', mk)
          .eq('period_results.status', 'provisional');

        const grossMap = new Map<string, number>();
        for (const r of (allocRows || []) as { investor_id: string; gross_gain_ars: number | string }[]) {
          grossMap.set(r.investor_id, round2((grossMap.get(r.investor_id) || 0) + num(r.gross_gain_ars)));
        }

        const totalNetResultARS = round2(openPeriods.reduce((s, p) => s + num(p.net_result_ars), 0));
        const settlements = snapshot.investors.map((inv) => {
          const grossGainARS = round2(grossMap.get(inv.id) || 0);
          const preFee = round2(inv.finalizedBalanceARS + grossGainARS);
          const eligible = Math.max(0, preFee - inv.highWaterMarkARS);
          const effRate = inv.category === 'founder' ? 0 : inv.commissionRate;
          const commissionARS =
            effRate > 0 && grossGainARS > 0 ? round2(Math.min(grossGainARS, eligible) * (effRate / 100)) : 0;
          const netGainARS = round2(grossGainARS - commissionARS);
          const newFinalizedBalanceARS = round2(inv.finalizedBalanceARS + netGainARS);
          return {
            investorId: inv.id,
            investorName: inv.name,
            category: inv.category,
            commissionRate: effRate,
            previousSharePct: inv.sharePct,
            grossGainARS,
            commissionARS,
            netGainARS,
            newFinalizedBalanceARS,
            newHighWaterMarkARS: round2(Math.max(inv.highWaterMarkARS, newFinalizedBalanceARS)),
          };
        });

        const totalCommissionsARS = round2(settlements.reduce((s, x) => s + x.commissionARS, 0));
        const totalInvestorsEquityAfterARS = round2(settlements.reduce((s, x) => s + x.newFinalizedBalanceARS, 0));
        const silvenPendingAfterARS = round2(snapshot.summary.silvenPendingCommissionsARS + totalCommissionsARS);

        return jsonResponse(
          {
            monthKey: mk,
            periodsCount: openPeriods.length,
            totalNetResultARS,
            totalCommissionsARS,
            totalInvestorsEquityAfterARS,
            silvenPendingAfterARS,
            hyperliquidBalanceAfterARS: round2(totalInvestorsEquityAfterARS + silvenPendingAfterARS),
            settlements: settlements.map((s) => ({
              ...s,
              newSharePct:
                totalInvestorsEquityAfterARS > 0
                  ? round2((s.newFinalizedBalanceARS / totalInvestorsEquityAfterARS) * 100)
                  : 0,
            })),
          },
          200,
          cors
        );
      }

      if (method === 'POST' && pathname === '/api/admin/monthly-close') {
        const { monthKey } = await parseJson();
        const mk = String(monthKey || '');
        if (!/^\d{4}-\d{2}$/.test(mk)) {
          return jsonResponse({ error: 'Seleccioná un mes válido (AAAA-MM).' }, 400, cors);
        }
        const { data, error } = await supabaseAdmin.rpc('silven_execute_monthly_close', {
          p_month_key: mk,
          p_actor_id: admin.investorId,
          p_actor_email: admin.email,
          p_idempotency_key: idempotencyKey,
        });
        if (error) return jsonResponse({ error: error.message }, 400, cors);
        return jsonResponse(data, 200, cors);
      }

      if (method === 'POST' && pathname === '/api/admin/silven-treasury') {
        if (idempotencyKey) {
          const { data: cached } = await supabaseAdmin
            .from('idempotency_keys')
            .select('response_json')
            .eq('key', idempotencyKey)
            .maybeSingle();
          if (cached) return jsonResponse(cached.response_json, 200, cors);
        }
        const { action, amountARS, notes } = await parseJson();
        const kind = action === 'reinvest' ? 'reinvest' : 'withdraw';
        const amount = round2(Number(amountARS));
        if (!Number.isFinite(amount) || amount <= 0) {
          return jsonResponse({ error: 'Ingresá un monto válido mayor a 0.' }, 400, cors);
        }
        const { data: pendRow } = await supabaseAdmin
          .from('app_settings')
          .select('value')
          .eq('key', 'silven_pending_commissions_ars')
          .single();
        const pending = parseFloat(pendRow?.value || '0') || 0;
        if (amount > pending) {
          return jsonResponse({ error: 'El monto supera las comisiones pendientes liquidadas.' }, 400, cors);
        }
        const nowIso = new Date().toISOString();
        const targetKey = kind === 'withdraw' ? 'silven_withdrawn_commissions_ars' : 'silven_reinvested_commissions_ars';
        const { data: prevTarget } = await supabaseAdmin
          .from('app_settings')
          .select('value')
          .eq('key', targetKey)
          .single();
        await supabaseAdmin.from('app_settings').upsert([
          { key: 'silven_pending_commissions_ars', value: String(round2(pending - amount)), is_public: false, updated_at: nowIso },
          { key: targetKey, value: String(round2((parseFloat(prevTarget?.value || '0') || 0) + amount)), is_public: false, updated_at: nowIso },
          { key: 'last_updated_at', value: nowIso, is_public: true, updated_at: nowIso },
        ]);
        await supabaseAdmin.from('silven_ledger').insert({
          id: `silv-${Date.now()}`,
          kind: kind === 'withdraw' ? 'withdrawn' : 'reinvested',
          title: kind === 'withdraw' ? 'Retiro de comisiones SILVEN TRADING' : 'Reinversión de comisiones SILVEN TRADING',
          month_key: nowIso.slice(0, 7),
          amount_ars: amount,
          notes: typeof notes === 'string' ? notes.slice(0, 240) : '',
          idempotency_key: idempotencyKey,
          created_by: admin.investorId,
          created_at: nowIso,
        });
        await supabaseAdmin.from('audit_log').insert({
          id: `aud-tres-${Date.now()}`,
          action: 'SILVEN_TESORERIA',
          title: `${kind === 'withdraw' ? 'Retiro' : 'Reinversión'} de comisiones SILVEN (${formatARS(amount)})`,
          details: typeof notes === 'string' ? notes.slice(0, 240) : '',
          date_label: formatDateLabel(nowIso),
          author: 'Administrador',
          actor_id: admin.investorId,
          actor_email: admin.email,
          actor_role: admin.role,
          created_at: nowIso,
        });
        const payload = { ok: true };
        if (idempotencyKey) {
          await supabaseAdmin.from('idempotency_keys').upsert({
            key: idempotencyKey,
            actor_id: admin.investorId,
            endpoint: 'POST /api/admin/silven-treasury',
            response_json: payload,
            created_at: nowIso,
          });
        }
        return jsonResponse(payload, 200, cors);
      }

      if (method === 'PATCH' && pathname === '/api/admin/exchange-rate') {
        const { exchangeRate } = await parseJson();
        const newRate = Number(exchangeRate);
        if (!Number.isFinite(newRate) || newRate <= 0) {
          return jsonResponse({ error: 'Tipo de cambio inválido.' }, 400, cors);
        }
        const nowIso = new Date().toISOString();
        await supabaseAdmin.from('app_settings').upsert([
          { key: 'exchange_rate', value: String(newRate), is_public: true, updated_at: nowIso },
          { key: 'last_updated_at', value: nowIso, is_public: true, updated_at: nowIso },
        ]);
        await supabaseAdmin.from('audit_log').insert({
          id: `aud-fx-${Date.now()}`,
          action: 'TIPO_CAMBIO',
          title: `TC actualizado a ${formatARS(newRate)} ARS`,
          details: 'Actualización manual del tipo de cambio ARS.',
          date_label: formatDateLabel(nowIso),
          author: 'Administrador',
          actor_id: admin.investorId,
          actor_email: admin.email,
          actor_role: admin.role,
          created_at: nowIso,
        });
        return jsonResponse({ ok: true, exchangeRate: newRate }, 200, cors);
      }
    }

    return jsonResponse({ error: 'Ruta API no encontrada.' }, 404, cors);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Error interno del servidor.' },
      500,
      cors
    );
  }
}
