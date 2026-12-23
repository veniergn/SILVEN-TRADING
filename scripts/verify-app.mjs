import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TEST_PORT = 3456;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'silven-verify-'));
const TEST_DB = path.join(TMP_DIR, 'test-silven.db');
const TEST_BACKUP_DIR = path.join(TMP_DIR, 'backups');

const ADMIN_EMAIL = 'admin-test@silventrading.local';
const ADMIN_PASS = 'AdminTest#2026!';
const ADMIN_PIN = '4829';

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`El servidor no respondió en ${timeoutMs}ms en ${url}`);
}

async function api(route, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, data: json };
}

async function main() {
  const serverProc = spawn(process.execPath, ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB,
      SESSION_SECRET: 'test-session-secret-silven-trading-verification-2026',
      ADMIN_CONTROL_PIN: ADMIN_PIN,
      INITIAL_ADMIN_EMAIL: ADMIN_EMAIL,
      INITIAL_ADMIN_PASSWORD: ADMIN_PASS,
      INITIAL_ADMIN_NAME: 'Administrador',
      INITIAL_ADMIN_CAPITAL_ARS: '0',
      INITIAL_EXCHANGE_RATE: '1000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutLog = '';
  let stderrLog = '';
  serverProc.stdout.on('data', (d) => {
    stdoutLog += d.toString();
  });
  serverProc.stderr.on('data', (d) => {
    stderrLog += d.toString();
  });

  try {
    await waitForServer(`${BASE_URL}/api/health`);

    // 1. Health & Security Headers
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.match(health.headers.get('cache-control') || '', /no-store/i);
    console.log('[OK] 1. Health, headers de seguridad y Cache-Control: no-store en /api/*');

    // 2. Brute-force protection on login
    for (let i = 0; i < 4; i++) {
      const bad = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'locktest@silventrading.local', password: 'WrongPassword1!' },
      });
      assert.equal(bad.status, 401);
    }
    const locked = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'locktest@silventrading.local', password: 'WrongPassword1!' },
    });
    assert.equal(locked.status, 429);
    console.log('[OK] 2. Protección contra fuerza bruta en /api/auth/login (bloqueo 429)');

    // 3. Admin Login & PIN Gate
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: ADMIN_EMAIL, password: ADMIN_PASS },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;
    assert.ok(adminToken);
    assert.equal(adminLogin.data.adminUnlocked, false);

    // Must fail before PIN unlock
    const overviewBlocked = await api('/api/admin/overview', { token: adminToken });
    assert.equal(overviewBlocked.status, 403);
    assert.equal(overviewBlocked.data.code, 'ADMIN_PIN_REQUIRED');

    // Unlock with PIN
    const pinUnlock = await api('/api/admin/pin/verify', {
      method: 'POST',
      token: adminToken,
      body: { pin: ADMIN_PIN },
    });
    assert.equal(pinUnlock.status, 200);
    assert.equal(pinUnlock.data.unlocked, true);
    console.log('[OK] 3. Autenticación y doble verificación PIN del servidor para Administración');

    // 4. Create Investors + Password Policy Enforcement
    const weakInv = await api('/api/admin/investors', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Inversor Debil',
        email: 'weak@test.local',
        password: '123',
        category: 'external',
        commissionRate: 60,
        initialCapitalARS: 1000000,
      },
    });
    assert.equal(weakInv.status, 400);

    const invA = await api('/api/admin/investors', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Inversor Uno',
        email: 'inv1@test.local',
        password: 'Inv1Password#2026',
        category: 'external',
        commissionRate: 60,
        initialCapitalARS: 1000000,
        date: '2026-01-01',
      },
    });
    assert.equal(invA.status, 200);

    const invB = await api('/api/admin/investors', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Inversor Dos',
        email: 'inv2@test.local',
        password: 'Inv2Password#2026',
        category: 'external',
        commissionRate: 60,
        initialCapitalARS: 1000000,
        date: '2026-01-01',
      },
    });
    assert.equal(invB.status, 200);
    const invAId = invA.data.investor.id;
    console.log('[OK] 4. Alta de inversores con política de contraseña fuerte (>=8 caracteres)');

    // 5. Strict Privacy Isolation Between Investors & Role Separation
    const invALogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'inv1@test.local', password: 'Inv1Password#2026' },
    });
    assert.equal(invALogin.status, 200);
    const invAToken = invALogin.data.token;

    const invADash = await api('/api/investor/dashboard', { token: invAToken });
    assert.equal(invADash.status, 200);
    const dashStr = JSON.stringify(invADash.data);
    assert.ok(dashStr.includes('Inversor Uno'));
    assert.ok(!dashStr.includes('Inversor Dos'), 'Filtración de privacidad: Inversor Dos visible');
    assert.ok(!dashStr.includes('inv2@test.local'), 'Filtración de privacidad: email de inv2 visible');

    // Investor cannot unlock admin panel even if they know the PIN!
    const invPinAttempt = await api('/api/admin/pin/verify', {
      method: 'POST',
      token: invAToken,
      body: { pin: ADMIN_PIN },
    });
    assert.equal(invPinAttempt.status, 403);
    const invAdminOverview = await api('/api/admin/overview', { token: invAToken });
    assert.equal(invAdminOverview.status, 403);
    console.log('[OK] 5. Aislamiento estricto entre inversores y separación de permisos de servidor');

    // 6. Financial Math: Loss (0% fee) -> Partial Recovery (HWM 0% fee) -> New Profit (60% only above HWM)
    // Month 2026-01: Loss of -200 USDT (-200,000 ARS at TC 1000) -> -100,000 each
    const rLoss = await api('/api/admin/results', {
      method: 'POST',
      token: adminToken,
      body: {
        startDate: '2026-01-02',
        endDate: '2026-01-25',
        mode: 'direct_net',
        currency: 'USDT',
        directNetCrypto: -200,
        exchangeRate: 1000,
        notes: 'Mes 1 pérdida operativa prueba',
      },
    });
    assert.equal(rLoss.status, 200);

    const close1 = await api('/api/admin/monthly-close', {
      method: 'POST',
      token: adminToken,
      body: { monthKey: '2026-01' },
    });
    assert.equal(close1.status, 200);
    assert.equal(close1.data.totalCommissionsARS, 0, 'No debe cobrar comisión sobre pérdidas');
    const s1A = close1.data.settlements.find((s) => s.investorId === invAId);
    assert.equal(s1A.newFinalizedBalanceARS, 900000);
    assert.equal(s1A.newHighWaterMarkARS, 1000000);

    // Month 2026-02: Partial Recovery +160 USDT (+160,000 ARS -> +80,000 each -> 980,000 < 1,000,000 HWM)
    const rRec = await api('/api/admin/results', {
      method: 'POST',
      token: adminToken,
      body: {
        startDate: '2026-02-01',
        endDate: '2026-02-25',
        mode: 'direct_net',
        currency: 'USDT',
        directNetCrypto: 160,
        exchangeRate: 1000,
        notes: 'Mes 2 recuperación parcial bajo HWM',
      },
    });
    assert.equal(rRec.status, 200);

    const close2 = await api('/api/admin/monthly-close', {
      method: 'POST',
      token: adminToken,
      body: { monthKey: '2026-02' },
    });
    assert.equal(close2.status, 200);
    assert.equal(close2.data.totalCommissionsARS, 0, 'No debe cobrar comisión al recuperar pérdidas bajo HWM');
    const s2A = close2.data.settlements.find((s) => s.investorId === invAId);
    assert.equal(s2A.newFinalizedBalanceARS, 980000);
    assert.equal(s2A.newHighWaterMarkARS, 1000000);

    // Month 2026-03: Profit +240 USDT (+240,000 ARS -> +120,000 each -> pre-fee 1,100,000 -> 100,000 above HWM -> 60% = 60,000 fee each)
    const rProfit = await api('/api/admin/results', {
      method: 'POST',
      token: adminToken,
      body: {
        startDate: '2026-03-01',
        endDate: '2026-03-25',
        mode: 'direct_net',
        currency: 'USDT',
        directNetCrypto: 240,
        exchangeRate: 1000,
        notes: 'Mes 3 ganancia por encima de HWM',
      },
    });
    assert.equal(rProfit.status, 200);

    const close3 = await api('/api/admin/monthly-close', {
      method: 'POST',
      token: adminToken,
      body: { monthKey: '2026-03' },
    });
    assert.equal(close3.status, 200);
    assert.equal(close3.data.totalCommissionsARS, 120000); // 60,000 x 2
    const s3A = close3.data.settlements.find((s) => s.investorId === invAId);
    assert.equal(s3A.commissionARS, 60000);
    assert.equal(s3A.newFinalizedBalanceARS, 1040000);
    assert.equal(s3A.newHighWaterMarkARS, 1040000);
    console.log('[OK] 6. Cálculos financieros exactos: pérdidas 0%, recuperación HWM 0%, comisión 60% solo sobre nueva ganancia');

    // 7. Auditable Adjustment Movement
    const badAdj = await api('/api/admin/adjustments', {
      method: 'POST',
      token: adminToken,
      body: { investorId: invAId, amountARS: 5000, reason: 'corto' },
    });
    assert.equal(badAdj.status, 400);

    const goodAdj = await api('/api/admin/adjustments', {
      method: 'POST',
      token: adminToken,
      body: {
        investorId: invAId,
        amountARS: 10000,
        reason: 'Ajuste contable verificado por diferencia de acreditación bancaria',
        date: '2026-03-29',
      },
    });
    assert.equal(goodAdj.status, 200);
    assert.equal(goodAdj.data.investor.currentBalanceARS, 1050000);

    const overviewAfter = await api('/api/admin/overview', { token: adminToken });
    assert.equal(overviewAfter.status, 200);
    assert.equal(overviewAfter.data.summary.reconciliationDiffARS, 0);
    assert.ok(overviewAfter.data.auditLog.some((a) => a.action === 'AJUSTE'));
    console.log('[OK] 7. Movimiento de ajuste auditable + conciliación contable exacta ($0,00 diferencia)');

    // 8. Verified SQLite Online Backup
    execFileSync(process.execPath, ['scripts/backup-db.mjs'], {
      cwd: process.cwd(),
      env: { ...process.env, DB_PATH: TEST_DB, BACKUP_DIR: TEST_BACKUP_DIR },
      stdio: 'pipe',
    });
    const backupFiles = fs.readdirSync(TEST_BACKUP_DIR).filter((f) => f.endsWith('.db'));
    assert.equal(backupFiles.length, 1);
    console.log(`[OK] 8. Copia de seguridad verificada (${backupFiles[0]})`);

    // 9. Static PWA Assets Served Correctly
    const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('content-type') || '', /manifest\+json/i);
    const manifestJson = await manifestRes.json();
    assert.equal(manifestJson.name, 'SILVEN TRADING');
    assert.equal(manifestJson.short_name, 'SILVEN');
    assert.equal(manifestJson.display, 'standalone');

    const swRes = await fetch(`${BASE_URL}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.match(swRes.headers.get('cache-control') || '', /no-cache/i);
    console.log('[OK] 9. Manifest PWA, Service Worker y encabezados de actualización controlada verificados');

    console.log('\nTODAS LAS PRUEBAS AUTOMATIZADAS PASARON EXITOSAMENTE.');
  } finally {
    if (!serverProc.killed) {
      serverProc.kill('SIGTERM');
    }
    if (stderrLog.trim()) {
      console.error('Server stderr:', stderrLog);
    }
    if (stdoutLog.trim() && process.exitCode) {
      console.error('Server stdout:', stdoutLog);
    }
    setTimeout(() => {
      try {
        fs.rmSync(TMP_DIR, { recursive: true, force: true });
      } catch {
        // ignore Windows file lock cleanup race
      }
    }, 500);
  }
}

main().catch((err) => {
  console.error('ERROR EN VERIFICACIÓN:', err);
  process.exit(1);
});
