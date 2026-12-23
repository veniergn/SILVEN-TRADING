import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeFundSnapshot,
  createInvestorAccount,
  executeMonthlyClose,
  formatARSServer,
  formatDateLabelServer,
  getPeriodMovementsSummary,
  previewMonthlyClose,
  previewPeriodResult,
  recordAdjustmentMovement,
  recordSilvenTreasuryAction,
  registerContribution,
  registerWithdrawal,
  savePeriodResult,
  updateInvestorCommissionRate,
  updateInvestorValuesDirect,
} from './server/accounting.ts';
import type { DbInvestor } from './server/accounting.ts';
import { getDb, getSetting, runInTransaction, setSetting } from './server/db.ts';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  createSession,
  getAdminRemainingSeconds,
  getSession,
  hashSecret,
  lockAdminSession,
  PIN_LOCKOUT_MS,
  PIN_MAX_ATTEMPTS,
  recordLoginFailure,
  revokeSession,
  touchAdminSession,
  unlockAdminSession,
  verifySecret,
} from './server/security.ts';
import type { SessionRecord } from './server/security.ts';
import { handleSupabaseApiRequest } from './server/supabaseApi.ts';

interface AuthedRequest extends Request {
  session?: SessionRecord;
}

const app = express();
app.disable('x-powered-by');
const PORT = Number(process.env.PORT) || 3000;

// Security headers for all HTTP responses
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// Configurable CORS for separated Netlify frontend -> persistent Express backend
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Idempotency-Key');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Limit payload size safely (supports optional compressed screenshot proof on Cargar resultado)
app.use(express.json({ limit: '2mb' }));

// Optional Cloud Mode: if SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are configured, proxy /api/* to Supabase handler
const USE_SUPABASE_CLOUD = Boolean(
  (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

if (USE_SUPABASE_CLOUD) {
  app.use('/api', async (req: Request, res: Response) => {
    const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(', '));
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase());
    const webReq = new Request(fullUrl, {
      method: req.method,
      headers,
      body: hasBody && req.body !== undefined ? JSON.stringify(req.body) : undefined,
    });
    const webRes = await handleSupabaseApiRequest(webReq);
    res.status(webRes.status);
    webRes.headers.forEach((val, key) => res.setHeader(key, val));
    const text = await webRes.text();
    res.send(text);
  });
}

// Initialize SQLite DB at boot (local dev & fallback)
const db = getDb();

// Local Realtime SSE hub for instant multi-device / multi-tab synchronization
interface SseClient {
  id: string;
  investorId: string;
  role: 'admin' | 'investor';
  res: Response;
}
const sseClients = new Map<string, SseClient>();

function broadcastRealtimeSync(eventType: string, targetInvestorId?: string): void {
  const payload = JSON.stringify({
    type: 'sync',
    event: eventType,
    timestamp: new Date().toISOString(),
  });
  for (const client of sseClients.values()) {
    if (!targetInvestorId || client.role === 'admin' || client.investorId === targetInvestorId) {
      try {
        client.res.write(`data: ${payload}\n\n`);
      } catch {
        sseClients.delete(client.id);
      }
    }
  }
}

function getIdempotencyKey(req: Request): string | null {
  const raw = req.headers['x-idempotency-key'];
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().slice(0, 120);
  return clean.length >= 8 ? clean : null;
}

function getCachedIdempotentResponse(key: string | null): unknown | null {
  if (!key) return null;
  const row = db
    .prepare('SELECT response_json FROM idempotency_keys WHERE key = ?')
    .get(key) as { response_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.response_json);
  } catch {
    return null;
  }
}

function saveIdempotentResponse(
  key: string | null,
  actorId: string,
  endpoint: string,
  payload: unknown
): void {
  if (!key) return;
  db.prepare(
    `INSERT OR IGNORE INTO idempotency_keys (key, actor_id, endpoint, response_json, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(key, actorId, endpoint, JSON.stringify(payload), new Date().toISOString());
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'silven-trading-api',
    mode: USE_SUPABASE_CLOUD ? 'supabase' : 'local-sqlite',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/realtime/events', (req: Request, res: Response) => {
  const tokenFromQuery = typeof req.query.token === 'string' ? req.query.token.trim() : undefined;
  const token = extractBearer(req) || tokenFromQuery;
  const session = getSession(db, token);
  if (!session) {
    res.status(401).json({ error: 'Sesión no válida para sincronización en tiempo real.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const clientId = `sse-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  sseClients.set(clientId, {
    id: clientId,
    investorId: session.investorId,
    role: session.role,
    res,
  });

  res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(clientId);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(clientId);
  });
});

function extractBearer(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  return authHeader.slice(7).trim();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = getSession(db, extractBearer(req));
  if (!session) {
    res.status(401).json({ error: 'Sesión no válida o expirada. Iniciá sesión nuevamente.' });
    return;
  }
  req.session = session;
  next();
}

function requireAdminUnlocked(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = getSession(db, extractBearer(req));
  if (!session) {
    res.status(401).json({ error: 'Sesión no válida.' });
    return;
  }
  if (session.role !== 'admin') {
    res.status(403).json({ error: 'Acceso restringido únicamente al administrador autorizado.' });
    return;
  }
  if (!touchAdminSession(db, session)) {
    res.status(403).json({
      error: 'La sesión administrativa expiró por inactividad o requiere validación de PIN.',
      code: 'ADMIN_PIN_REQUIRED',
    });
    return;
  }
  req.session = session;
  next();
}

function getNextMonthlyCloseLabel(): string {
  const now = new Date();
  const months = [
    'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
    'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
  ];
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return `${lastDay} ${months[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
}

function isValidImageDataUrl(val: unknown): val is string {
  if (typeof val !== 'string' || val.length === 0) return false;
  if (val.length > 1_400_000) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(val);
}

// ==================== AUTH ROUTES ====================

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Ingresá correo electrónico y contraseña.' });
    return;
  }
  const cleanEmail = email.trim().toLowerCase();
  const rateLimit = checkLoginRateLimit(cleanEmail);
  if (rateLimit.blocked) {
    res.status(429).json({
      error: `Demasiados intentos fallidos. Esperá ${rateLimit.remainingSeconds} segundos antes de reintentar.`,
      remainingSeconds: rateLimit.remainingSeconds,
    });
    return;
  }

  const inv = db
    .prepare('SELECT * FROM investors WHERE LOWER(email) = ? OR LOWER(id) = ?')
    .get(cleanEmail, cleanEmail) as unknown as DbInvestor | undefined;

  if (!inv || !verifySecret(password, inv.password_hash)) {
    const failure = recordLoginFailure(cleanEmail);
    if (failure.locked) {
      const now = Date.now();
      db.prepare(`
        INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
        VALUES (?, 'SEGURIDAD', 'Bloqueo temporal de inicio de sesión', 'Se superaron 5 intentos fallidos de acceso.', ?, 'Sistema', ?)
      `).run(`aud-login-lock-${now}`, formatDateLabelServer(), new Date(now).toISOString());
      res.status(429).json({
        error: 'Demasiados intentos fallidos. El acceso quedó bloqueado temporalmente por 5 minutos.',
        remainingSeconds: failure.remainingSeconds,
      });
      return;
    }
    res.status(401).json({ error: 'Credenciales incorrectas. Verificá tu correo y contraseña.' });
    return;
  }

  clearLoginFailures(cleanEmail);
  const session = createSession(db, inv.id, inv.role);
  res.json({
    token: session.token,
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
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.session) {
    revokeSession(db, req.session.token);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const session = req.session!;
  const inv = db
    .prepare('SELECT id, name, first_name, email, role, category FROM investors WHERE id = ?')
    .get(session.investorId) as unknown as
    | { id: string; name: string; first_name: string; email: string; role: 'admin' | 'investor'; category: 'founder' | 'external' }
    | undefined;

  if (!inv) {
    res.status(401).json({ error: 'Cuenta no encontrada.' });
    return;
  }

  const remaining = getAdminRemainingSeconds(session);
  res.json({
    user: {
      id: inv.id,
      name: inv.name,
      firstName: inv.first_name,
      email: inv.email,
      role: inv.role,
      category: inv.category,
    },
    adminUnlocked: session.role === 'admin' && remaining > 0,
    adminRemainingSeconds: remaining,
  });
});

// ==================== PRIVATE ADMIN PIN ROUTES ====================

app.post('/api/admin/pin/verify', requireAuth, (req: AuthedRequest, res: Response) => {
  const session = req.session!;
  // STRICT: Only the authorized administrator account may enter Panel de control, even if another investor knows the PIN!
  if (session.role !== 'admin') {
    res.status(403).json({
      error: 'Acceso denegado. Solo la cuenta autorizada como administrador puede ingresar a Administración.',
    });
    return;
  }

  const { pin } = req.body || {};
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
    res.status(400).json({ error: 'Ingresá un PIN numérico de 4 dígitos.' });
    return;
  }

  const now = Date.now();
  const lockoutUntil = parseInt(getSetting(db, 'pin_lockout_until', '0'), 10) || 0;
  if (lockoutUntil > now) {
    const remainingSec = Math.ceil((lockoutUntil - now) / 1000);
    res.status(429).json({
      error: `Acceso bloqueado temporalmente por seguridad. Intentá nuevamente en ${remainingSec} segundos.`,
      lockedUntil: lockoutUntil,
      remainingSeconds: remainingSec,
    });
    return;
  }

  const storedHash = getSetting(db, 'admin_pin_hash');
  if (!storedHash || !verifySecret(pin, storedHash)) {
    const attempts = (parseInt(getSetting(db, 'pin_failed_attempts', '0'), 10) || 0) + 1;
    if (attempts >= PIN_MAX_ATTEMPTS) {
      const until = now + PIN_LOCKOUT_MS;
      setSetting(db, 'pin_failed_attempts', '0');
      setSetting(db, 'pin_lockout_until', String(until));
      db.prepare(`
        INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
        VALUES (?, 'SEGURIDAD', 'Bloqueo temporal de Acceso administrativo', 'Se superaron 5 intentos fallidos de PIN.', ?, 'Sistema', ?)
      `).run(`aud-lock-${now}`, formatDateLabelServer(), new Date(now).toISOString());

      res.status(429).json({
        error: 'Demasiados intentos fallidos. Acceso bloqueado temporalmente por 5 minutos.',
        lockedUntil: until,
        remainingSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
      });
      return;
    }

    setSetting(db, 'pin_failed_attempts', String(attempts));
    res.status(401).json({
      error: `PIN incorrecto. Intentos restantes: ${PIN_MAX_ATTEMPTS - attempts}.`,
      remainingAttempts: PIN_MAX_ATTEMPTS - attempts,
    });
    return;
  }

  setSetting(db, 'pin_failed_attempts', '0');
  setSetting(db, 'pin_lockout_until', '0');
  unlockAdminSession(db, session);

  res.json({
    unlocked: true,
    adminRemainingSeconds: getAdminRemainingSeconds(session),
  });
});

app.post('/api/admin/pin/change', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  const { currentPin, newPin } = req.body || {};
  if (
    typeof currentPin !== 'string' ||
    typeof newPin !== 'string' ||
    !/^\d{4}$/.test(currentPin) ||
    !/^\d{4}$/.test(newPin)
  ) {
    res.status(400).json({ error: 'Tanto el PIN actual como el nuevo deben ser de 4 dígitos numéricos.' });
    return;
  }

  const storedHash = getSetting(db, 'admin_pin_hash');
  if (!verifySecret(currentPin, storedHash)) {
    res.status(401).json({ error: 'El PIN actual ingresado es incorrecto.' });
    return;
  }

  runInTransaction(db, () => {
    setSetting(db, 'admin_pin_hash', hashSecret(newPin));
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'SEGURIDAD', 'PIN administrativo actualizado', 'El PIN de acceso al panel Administración fue modificado de forma segura.', ?, 'Administrador', ?)
    `).run(`aud-pin-${Date.now()}`, formatDateLabelServer(nowIso), nowIso);
  });

  res.json({ ok: true, message: 'PIN actualizado correctamente.' });
});

app.post('/api/admin/lock', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.session) {
    lockAdminSession(db, req.session);
  }
  res.json({ ok: true });
});

// ==================== INVESTOR PRIVATE ROUTES (STRICT PRIVACY ISOLATION) ====================

app.get('/api/investor/dashboard', requireAuth, (req: AuthedRequest, res: Response) => {
  const session = req.session!;
  const snapshot = computeFundSnapshot(db);
  const me = snapshot.investors.find((i) => i.id === session.investorId);
  if (!me) {
    res.status(404).json({ error: 'Cuenta de inversor no encontrada.' });
    return;
  }

  // Strictly ONLY the logged-in investor's own movements & notifications!
  // Zero other investor names, balances, or movements ever leave the backend.
  const myMovements = db
    .prepare(
      `SELECT id, kind, icon, title, subtitle, amount_ars as amountARS, resulting_balance_ars as resultingBalanceARS,
              movement_date as movementDate, status
       FROM movements
       WHERE investor_id = ?
       ORDER BY movement_date DESC, created_at DESC
       LIMIT 60`
    )
    .all(me.id);

  const myNotifications = db
    .prepare(
      `SELECT id, icon, title, message, time_label as timeLabel, unread, tone
       FROM notifications
       WHERE investor_id = ?
       ORDER BY created_at DESC
       LIMIT 40`
    )
    .all(me.id) as unknown as {
      id: string;
      icon: string;
      title: string;
      message: string;
      timeLabel: string;
      unread: number;
      tone: 'positive' | 'neutral';
    }[];

  const myAllocations = db
    .prepare(
      `SELECT pr.start_date as startDate, pr.end_date as endDate, pr.month_key as monthKey,
              pr.status, pa.gross_gain_ars as grossGainARS, pa.estimated_fee_ars as feeARS,
              pa.net_gain_ars as netGainARS, pa.share_pct as sharePct
       FROM period_allocations pa
       INNER JOIN period_results pr ON pr.id = pa.period_id
       WHERE pa.investor_id = ?
       ORDER BY pr.end_date ASC, pr.created_at ASC`
    )
    .all(me.id) as unknown as {
      startDate: string;
      endDate: string;
      monthKey: string;
      status: 'provisional' | 'closed';
      grossGainARS: number;
      feeARS: number;
      netGainARS: number;
      sharePct: number;
    }[];

  const operations = db
    .prepare(
      `SELECT id, asset, icon, date_label as dateLabel, time_label as timeLabel,
              type_label as typeLabel, status, capital_ars as capitalARS,
              result_ars as resultARS, result_pct as resultPct
       FROM operations
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .all();

  // Compute weekly / monthly / historical evolution strictly for this investor
  const latestAlloc = myAllocations[myAllocations.length - 1];
  const baseNetCapital = Math.max(1, me.totalContributionsARS - me.totalWithdrawalsARS);
  const weeklyEvolutionPct = latestAlloc
    ? Math.round((latestAlloc.netGainARS / baseNetCapital) * 10000) / 100
    : 0;
  const currentMonthKey = latestAlloc?.monthKey || new Date().toISOString().slice(0, 7);
  const monthNetGainARS = myAllocations
    .filter((a) => a.monthKey === currentMonthKey)
    .reduce((s, a) => s + a.netGainARS, 0);
  const monthlyEvolutionPct = Math.round((monthNetGainARS / baseNetCapital) * 10000) / 100;

  res.json({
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
    movements: myMovements,
    notifications: myNotifications.map((n) => ({ ...n, unread: n.unread === 1 })),
    operations: session.role === 'admin' ? operations : [],
  });
});

app.post('/api/investor/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET unread = 0 WHERE investor_id = ?').run(req.session!.investorId);
  res.json({ ok: true });
});

app.post('/api/investor/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET unread = 0 WHERE id = ? AND investor_id = ?').run(
    req.params.id,
    req.session!.investorId
  );
  res.json({ ok: true });
});

app.post('/api/investor/push-toggle', requireAuth, (req: AuthedRequest, res: Response) => {
  const row = db
    .prepare('SELECT push_enabled FROM investors WHERE id = ?')
    .get(req.session!.investorId) as { push_enabled: number } | undefined;
  const next = row && row.push_enabled === 1 ? 0 : 1;
  db.prepare('UPDATE investors SET push_enabled = ? WHERE id = ?').run(next, req.session!.investorId);
  res.json({ pushEnabled: next === 1 });
});

// ==================== ADMIN PANEL DE CONTROL ROUTES ====================

app.get('/api/admin/overview', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  const snapshot = computeFundSnapshot(db);
  const auditLog = db
    .prepare(
      `SELECT id, action, title, details, date_label as dateLabel, author, created_at as createdAt
       FROM audit_log
       ORDER BY created_at DESC
       LIMIT 60`
    )
    .all();

  const valuationSnapshots = db
    .prepare(
      `SELECT id, snapshot_date as snapshotDate, event_type as eventType, description,
              investors_equity_ars as investorsEquityARS, hyperliquid_balance_ars as hyperliquidBalanceARS,
              nav_per_unit as navPerUnit, shares_json as sharesJson, created_at as createdAt
       FROM valuation_snapshots
       ORDER BY created_at DESC
       LIMIT 40`
    )
    .all() as unknown as {
      id: string;
      snapshotDate: string;
      eventType: string;
      description: string;
      investorsEquityARS: number;
      hyperliquidBalanceARS: number;
      navPerUnit: number;
      sharesJson: string;
      createdAt: string;
    }[];

  const commissionHistory = db
    .prepare(
      `SELECT ch.id, ch.investor_id as investorId, i.name as investorName,
              ch.old_rate as oldRate, ch.new_rate as newRate, ch.note, ch.changed_at as changedAt
       FROM commission_history ch
       INNER JOIN investors i ON i.id = ch.investor_id
       ORDER BY ch.changed_at DESC
       LIMIT 30`
    )
    .all();

  res.json({
    ...snapshot,
    adminRemainingSeconds: getAdminRemainingSeconds(req.session!),
    auditLog,
    valuationSnapshots: valuationSnapshots.map((v) => ({
      ...v,
      shares: JSON.parse(v.sharesJson || '[]'),
    })),
    commissionHistory,
  });
});

app.get('/api/admin/period-movements', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  const startDate = String(req.query.startDate || '').slice(0, 10);
  const endDate = String(req.query.endDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    res.status(400).json({ error: 'Fechas inválidas.' });
    return;
  }
  const summary = getPeriodMovementsSummary(db, startDate, endDate);
  res.json(summary);
});

app.post('/api/admin/results/preview', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const body = req.body || {};
    const preview = previewPeriodResult(db, {
      startDate: String(body.startDate || ''),
      endDate: String(body.endDate || ''),
      mode: body.mode === 'direct_net' ? 'direct_net' : 'balance_diff',
      currency: body.currency === 'USDC' ? 'USDC' : 'USDT',
      previousBalanceCrypto: Number(body.previousBalanceCrypto) || 0,
      currentBalanceCrypto: Number(body.currentBalanceCrypto) || 0,
      directNetCrypto: Number(body.directNetCrypto) || 0,
      exchangeRate: Number(body.exchangeRate) || 0,
      notes: typeof body.notes === 'string' ? body.notes : '',
      overrideValuationARS: body.overrideValuationARS ? Number(body.overrideValuationARS) : undefined,
    });
    res.json(preview);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Error al calcular vista previa.' });
  }
});

app.post('/api/admin/results', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const body = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.endDate || ''))) {
      res.status(400).json({ error: 'Las fechas inicial y final del período son obligatorias.' });
      return;
    }
    const proofImage = isValidImageDataUrl(body.proofImage) ? body.proofImage : null;
    const saved = savePeriodResult(db, {
      startDate: String(body.startDate),
      endDate: String(body.endDate),
      mode: body.mode === 'direct_net' ? 'direct_net' : 'balance_diff',
      currency: body.currency === 'USDC' ? 'USDC' : 'USDT',
      previousBalanceCrypto: Number(body.previousBalanceCrypto) || 0,
      currentBalanceCrypto: Number(body.currentBalanceCrypto) || 0,
      directNetCrypto: Number(body.directNetCrypto) || 0,
      exchangeRate: Number(body.exchangeRate) || 0,
      notes: typeof body.notes === 'string' ? body.notes : '',
      proofImage,
      overrideValuationARS: body.overrideValuationARS ? Number(body.overrideValuationARS) : undefined,
    });
    const payload = { ok: true, ...saved };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/results', payload);
    broadcastRealtimeSync('period_result');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo guardar el resultado.' });
  }
});

app.post('/api/admin/investors', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const { name, email, password, category, commissionRate, initialCapitalARS, date } = req.body || {};
    const capital = Number(initialCapitalARS);
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Ingresá el nombre completo del inversor.' });
      return;
    }
    if (typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Ingresá un correo electrónico válido.' });
      return;
    }
    if (!Number.isFinite(capital) || capital <= 0) {
      res.status(400).json({ error: 'El capital inicial debe ser mayor a 0.' });
      return;
    }
    if (typeof password !== 'string' || password.trim().length < 8) {
      res.status(400).json({ error: 'Definí una contraseña segura de al menos 8 caracteres para el inversor.' });
      return;
    }
    const created = createInvestorAccount(db, {
      name,
      email,
      password: password.trim(),
      category: category === 'founder' ? 'founder' : 'external',
      commissionRate: commissionRate !== undefined ? Number(commissionRate) : 60,
      initialCapitalARS: capital,
      date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
    });
    const payload = { ok: true, investor: created };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/investors', payload);
    broadcastRealtimeSync('investor_created');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo crear el inversor.' });
  }
});

app.post('/api/admin/contributions', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const { investorId, amountARS, date, note } = req.body || {};
    const amount = Number(amountARS);
    if (typeof investorId !== 'string' || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Datos de aporte inválidos.' });
      return;
    }
    const updated = registerContribution(db, {
      investorId,
      amountARS: amount,
      date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
      note: typeof note === 'string' ? note.slice(0, 200) : undefined,
    });
    const payload = { ok: true, investor: updated };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/contributions', payload);
    broadcastRealtimeSync('contribution');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo registrar el aporte.' });
  }
});

app.post('/api/admin/withdrawals', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const { investorId, amountARS, date, note } = req.body || {};
    const amount = Number(amountARS);
    if (typeof investorId !== 'string' || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Datos de retiro inválidos.' });
      return;
    }
    const updated = registerWithdrawal(db, {
      investorId,
      amountARS: amount,
      date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
      note: typeof note === 'string' ? note.slice(0, 200) : undefined,
    });
    const payload = { ok: true, investor: updated };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/withdrawals', payload);
    broadcastRealtimeSync('withdrawal');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo registrar el retiro.' });
  }
});

app.post('/api/admin/adjustments', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const { investorId, amountARS, reason, date } = req.body || {};
    const amount = Number(amountARS);
    if (typeof investorId !== 'string' || !Number.isFinite(amount) || amount === 0) {
      res.status(400).json({ error: 'Ingresá un inversor y un monto de ajuste distinto de 0.' });
      return;
    }
    if (typeof reason !== 'string' || reason.trim().length < 8) {
      res.status(400).json({ error: 'Ingresá un motivo detallado de al menos 8 caracteres para auditoría.' });
      return;
    }
    const updated = recordAdjustmentMovement(db, {
      investorId,
      amountARS: amount,
      reason: reason.trim().slice(0, 240),
      date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
    });
    const payload = { ok: true, investor: updated };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/adjustments', payload);
    broadcastRealtimeSync('adjustment');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo registrar el movimiento de ajuste.' });
  }
});

app.patch('/api/admin/investors/:id/values', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const body = req.body || {};
    const updated = updateInvestorValuesDirect(db, req.params.id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      initialCapitalARS: body.initialCapitalARS !== undefined ? Number(body.initialCapitalARS) : undefined,
      totalContributionsARS: body.totalContributionsARS !== undefined ? Number(body.totalContributionsARS) : undefined,
      totalWithdrawalsARS: body.totalWithdrawalsARS !== undefined ? Number(body.totalWithdrawalsARS) : undefined,
      currentBalanceARS: body.currentBalanceARS !== undefined ? Number(body.currentBalanceARS) : undefined,
      commissionRate: body.commissionRate !== undefined ? Number(body.commissionRate) : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
    });
    broadcastRealtimeSync('investor_values');
    res.json({ ok: true, investor: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudieron actualizar los valores.' });
  }
});

app.patch('/api/admin/investors/:id/commission', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const rate = Number(req.body?.commissionRate);
    const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 240) : '';
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      res.status(400).json({ error: 'La comisión debe estar entre 0% y 100%.' });
      return;
    }
    updateInvestorCommissionRate(db, req.params.id, rate, note);
    broadcastRealtimeSync('commission');
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo actualizar la comisión.' });
  }
});

app.post('/api/admin/monthly-close/preview', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const monthKey = String(req.body?.monthKey || '');
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      res.status(400).json({ error: 'Seleccioná un mes válido (AAAA-MM).' });
      return;
    }
    const preview = previewMonthlyClose(db, monthKey);
    res.json(preview);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Error en vista previa del cierre.' });
  }
});

app.post('/api/admin/monthly-close', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const monthKey = String(req.body?.monthKey || '');
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      res.status(400).json({ error: 'Seleccioná un mes válido (AAAA-MM).' });
      return;
    }
    const result = executeMonthlyClose(db, monthKey);
    const payload = { ok: true, ...result };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/monthly-close', payload);
    broadcastRealtimeSync('monthly_close');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo ejecutar el cierre mensual.' });
  }
});

app.post('/api/admin/silven-treasury', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  try {
    const idemKey = getIdempotencyKey(req);
    const cached = getCachedIdempotentResponse(idemKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const action = req.body?.action === 'reinvest' ? 'reinvest' : 'withdraw';
    const amountARS = Number(req.body?.amountARS);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 240) : '';
    if (!Number.isFinite(amountARS) || amountARS <= 0) {
      res.status(400).json({ error: 'Ingresá un monto válido mayor a 0.' });
      return;
    }
    recordSilvenTreasuryAction(db, action, amountARS, notes);
    const payload = { ok: true };
    saveIdempotentResponse(idemKey, req.session!.investorId, 'POST /api/admin/silven-treasury', payload);
    broadcastRealtimeSync('treasury');
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo registrar el movimiento.' });
  }
});

app.patch('/api/admin/exchange-rate', requireAdminUnlocked, (req: AuthedRequest, res: Response) => {
  const newRate = Number(req.body?.exchangeRate);
  if (!Number.isFinite(newRate) || newRate <= 0) {
    res.status(400).json({ error: 'Tipo de cambio inválido.' });
    return;
  }
  runInTransaction(db, () => {
    const nowIso = new Date().toISOString();
    setSetting(db, 'exchange_rate', String(newRate));
    setSetting(db, 'last_updated_at', nowIso);
    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'TIPO_CAMBIO', ?, 'Actualización manual del tipo de cambio ARS.', ?, 'Administrador', ?)
    `).run(`aud-fx-${Date.now()}`, `TC actualizado a ${formatARSServer(newRate)} ARS`, formatDateLabelServer(nowIso), nowIso);
  });
  broadcastRealtimeSync('exchange_rate');
  res.json({ ok: true, exchangeRate: newRate });
});

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd && fs.existsSync(path.resolve(process.cwd(), 'vite.config.ts'))) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SILVEN TRADING server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
