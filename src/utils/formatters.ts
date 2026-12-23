import type { AdminOverviewData, ComputedInvestor, Movement } from '../types/fund';

export function formatARS(val: number): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatSignedARS(val: number): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (val > 0) return `+$${formatted}`;
  if (val < 0) return `-$${formatted}`;
  return `$${formatted}`;
}

export function formatPct(val: number, signed = true): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (!signed) return `${formatted}%`;
  if (val > 0) return `+${formatted}%`;
  if (val < 0) return `-${formatted}%`;
  return `${formatted}%`;
}

export function formatShare(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  return Number.isInteger(rounded)
    ? `${rounded}%`
    : `${rounded.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`;
}

export function formatCrypto(val: number, currency: 'USDT' | 'USDC' = 'USDT', signed = false): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (!signed) return `${formatted} ${currency}`;
  if (val > 0) return `+${formatted} ${currency}`;
  if (val < 0) return `-${formatted} ${currency}`;
  return `${formatted} ${currency}`;
}

export function formatDateTimeAR(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function downloadInvestorMonthlyReport(
  investor: ComputedInvestor,
  exchangeRate: number,
  currency: 'USDT' | 'USDC',
  movements: Movement[]
): void {
  const movRows = movements
    .slice(0, 15)
    .map(
      (m) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;">${escapeHtml(m.title)}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;">${escapeHtml(m.subtitle)}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;text-align:right;color:${m.amountARS >= 0 ? '#007A4A' : '#C61829'};font-weight:600;">${escapeHtml(formatSignedARS(m.amountARS))}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;text-align:right;">${escapeHtml(formatARS(m.resultingBalanceARS))}</td>
      </tr>`
    )
    .join('');

  const feeRow =
    investor.category === 'external'
      ? `<div class="box">
          <div class="label">Comisión de gestión (${investor.commissionRate}%)</div>
          <div class="val" style="color:#C61829;">-${escapeHtml(formatARS(investor.totalCommissionARS))}</div>
        </div>`
      : `<div class="box">
          <div class="label">Comisión de gestión</div>
          <div class="val">0% (Socio fundador)</div>
        </div>`;

  const html = `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <title>Estado de Cuenta — SILVEN TRADING</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111; max-width: 780px; margin: 32px auto; padding: 0 24px; }
    .header { display:flex; justify-content:space-between; align-items:center; border-bottom: 2px solid #073B32; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 22px; font-weight: 800; color: #073B32; letter-spacing: 0.4px; }
    .sub { font-size: 11px; color: #5D5F5D; letter-spacing: 2px; }
    .hero { background: #073B32; color: #fff; border-radius: 14px; padding: 20px 24px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 24px; }
    .box { border: 1px solid #DCE4E0; border-radius: 12px; padding: 14px; }
    .label { font-size: 12px; color: #5D5F5D; margin-bottom: 4px; }
    .val { font-size: 16px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; padding: 8px; border-bottom: 2px solid #DCE4E0; color: #5D5F5D; font-size: 12px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">SILVEN TRADING</div>
      <div class="sub">CAPITAL CON VISIÓN</div>
    </div>
    <div style="text-align:right;font-size:13px;color:#5D5F5D;">
      <div><strong>Estado de Cuenta Individual</strong></div>
      <div>Titular: ${escapeHtml(investor.name)}</div>
    </div>
  </div>

  <div class="hero">
    <div style="font-size:13px;opacity:0.85;">Saldo actual valuado en ARS (${investor.hasProvisionalResults ? 'Incluye resultado provisional' : 'Definitivo'})</div>
    <div style="font-size:30px;font-weight:800;margin:6px 0;">${escapeHtml(formatARS(investor.currentBalanceARS))} ARS</div>
    <div style="font-size:13px;color:#00C477;">Equivalente: ${escapeHtml(formatCrypto(investor.currentBalanceCrypto, currency))} · TC: ${escapeHtml(formatARS(exchangeRate))} ARS/${currency}</div>
  </div>

  <div class="grid">
    <div class="box">
      <div class="label">Inversión inicial</div>
      <div class="val">${escapeHtml(formatARS(investor.initialCapitalARS))}</div>
    </div>
    <div class="box">
      <div class="label">Ganancia bruta</div>
      <div class="val">${escapeHtml(formatSignedARS(investor.totalGrossGainARS))}</div>
    </div>
    ${feeRow}
    <div class="box">
      <div class="label">Ganancia neta</div>
      <div class="val" style="color:${investor.totalNetGainARS >= 0 ? '#007A4A' : '#C61829'};">${escapeHtml(formatSignedARS(investor.totalNetGainARS))} (${escapeHtml(formatPct(investor.netReturnPct))})</div>
    </div>
    <div class="box">
      <div class="label">Participación vigente</div>
      <div class="val">${escapeHtml(formatShare(investor.sharePct))}</div>
    </div>
    <div class="box">
      <div class="label">Aportes / Retiros</div>
      <div class="val">${escapeHtml(formatARS(investor.additionalContributionsARS))} / ${escapeHtml(formatARS(investor.totalWithdrawalsARS))}</div>
    </div>
  </div>

  <h3 style="margin-bottom:10px;color:#073B32;">Historial de movimientos personales</h3>
  <table>
    <thead>
      <tr>
        <th>Concepto</th>
        <th>Detalle</th>
        <th style="text-align:right;">Monto</th>
        <th style="text-align:right;">Saldo</th>
      </tr>
    </thead>
    <tbody>
      ${movRows}
    </tbody>
  </table>

  <p style="margin-top:28px;font-size:12px;color:#5D5F5D;border-top:1px solid #DCE4E0;padding-top:12px;">
    Cuenta de inversión común administrada en Hyperliquid · Documento privado generado desde SILVEN TRADING Argentina.
  </p>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `SILVEN_TRADING_Estado_${investor.firstName}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadAdminFundReport(adminData: AdminOverviewData): void {
  const { summary, investors, exchangeRate, currency } = adminData;
  const investorRows = investors
    .map(
      (inv) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;font-weight:600;">${escapeHtml(inv.name)}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;">${inv.category === 'founder' ? 'Socio fundador (0%)' : `Externo (${inv.commissionRate}%)`}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;text-align:right;">${escapeHtml(formatShare(inv.sharePct))}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;text-align:right;">${escapeHtml(formatARS(inv.totalContributionsARS - inv.totalWithdrawalsARS))}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;text-align:right;color:${inv.totalNetGainARS >= 0 ? '#007A4A' : '#C61829'};font-weight:600;">${escapeHtml(formatSignedARS(inv.totalNetGainARS))}</td>
        <td style="padding:8px;border-bottom:1px solid #DCE4E0;text-align:right;font-weight:700;">${escapeHtml(formatARS(inv.currentBalanceARS))}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <title>Reporte Administrativo — SILVEN TRADING</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111; max-width: 900px; margin: 32px auto; padding: 0 24px; }
    .header { display:flex; justify-content:space-between; align-items:center; border-bottom: 2px solid #073B32; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 22px; font-weight: 800; color: #073B32; }
    .sub { font-size: 11px; color: #5D5F5D; letter-spacing: 2px; }
    .hero { background: #073B32; color: #fff; border-radius: 14px; padding: 20px 24px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 24px; }
    .box { border: 1px solid #DCE4E0; border-radius: 12px; padding: 14px; }
    .label { font-size: 12px; color: #5D5F5D; margin-bottom: 4px; }
    .val { font-size: 16px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; padding: 8px; border-bottom: 2px solid #DCE4E0; color: #5D5F5D; font-size: 12px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">SILVEN TRADING</div>
      <div class="sub">CAPITAL CON VISIÓN</div>
    </div>
    <div style="text-align:right;font-size:13px;color:#5D5F5D;">
      <div><strong>Reporte Consolidado de Administración</strong></div>
      <div>Actualizado: ${escapeHtml(formatDateTimeAR(summary.lastUpdatedAt))}</div>
    </div>
  </div>

  <div class="hero">
    <div style="font-size:13px;opacity:0.85;">Saldo real cuenta común Hyperliquid</div>
    <div style="font-size:30px;font-weight:800;margin:6px 0;">${escapeHtml(formatARS(summary.hyperliquidRealBalanceARS))} ARS</div>
    <div style="font-size:13px;color:#00C477;">Equivalente: ${escapeHtml(formatCrypto(summary.hyperliquidRealBalanceCrypto, currency))} · TC: ${escapeHtml(formatARS(exchangeRate))} ARS/${currency}</div>
  </div>

  <div class="grid">
    <div class="box">
      <div class="label">Patrimonio neto inversores</div>
      <div class="val">${escapeHtml(formatARS(summary.totalCapitalManagedARS))}</div>
    </div>
    <div class="box">
      <div class="label">Comisiones SILVEN (pendientes + est.)</div>
      <div class="val">${escapeHtml(formatARS(summary.silvenPendingCommissionsARS + summary.silvenEstimatedProvisionalARS))}</div>
    </div>
    <div class="box">
      <div class="label">Conciliación contable</div>
      <div class="val" style="color:#007A4A;">Diferencia: ${escapeHtml(formatARS(summary.reconciliationDiffARS))}</div>
    </div>
  </div>

  <h3 style="margin-bottom:10px;color:#073B32;">Detalle por inversor</h3>
  <table>
    <thead>
      <tr>
        <th>Inversor</th>
        <th>Condición</th>
        <th style="text-align:right;">Cuota</th>
        <th style="text-align:right;">Capital neto</th>
        <th style="text-align:right;">Resultado neto</th>
        <th style="text-align:right;">Saldo actual</th>
      </tr>
    </thead>
    <tbody>
      ${investorRows}
    </tbody>
  </table>

  <p style="margin-top:28px;font-size:12px;color:#5D5F5D;border-top:1px solid #DCE4E0;padding-top:12px;">
    Reporte interno confidencial generado desde Administración · SILVEN TRADING Argentina.
  </p>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `SILVEN_TRADING_Reporte_Admin_${new Date().toISOString().slice(0, 10)}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
