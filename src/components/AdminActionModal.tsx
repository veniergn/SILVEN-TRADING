import React, { useEffect, useState } from 'react';
import { useFund } from '../context/FundContext';
import type { ComputedInvestor } from '../types/fund';
import { formatARS, formatDateTimeAR } from '../utils/formatters';

export type AdminActionType =
  | 'aporte'
  | 'retiro'
  | 'ajuste'
  | 'editar_valores'
  | 'inversor'
  | 'comision_inversor'
  | 'silven_tesoreria'
  | 'tipo_cambio'
  | 'cambiar_pin'
  | null;

interface AdminActionModalProps {
  action: AdminActionType;
  selectedInvestor?: ComputedInvestor | null;
  onClose: () => void;
}

export const AdminActionModal: React.FC<AdminActionModalProps> = ({
  action,
  selectedInvestor,
  onClose,
}) => {
  const {
    adminData,
    addInvestor,
    recordContribution,
    recordWithdrawal,
    recordAdjustment,
    updateInvestorCommission,
    updateInvestorValues,
    recordSilvenTreasury,
    updateExchangeRate,
    changeAdminPin,
  } = useFund();

  const [investorId, setInvestorId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');

  // New investor fields
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newCategory, setNewCategory] = useState<'external' | 'founder'>('external');
  const [commissionRate, setCommissionRate] = useState('60');

  // Edit investor direct values fields
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editInitialCapital, setEditInitialCapital] = useState('');
  const [editTotalContributions, setEditTotalContributions] = useState('');
  const [editTotalWithdrawals, setEditTotalWithdrawals] = useState('');
  const [editCurrentBalance, setEditCurrentBalance] = useState('');

  // SILVEN treasury
  const [treasuryAction, setTreasuryAction] = useState<'withdraw' | 'reinvest'>('withdraw');

  // PIN change
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!action || !adminData) return;
    setError('');
    setAmount('');
    setNote('');
    setDate(new Date().toISOString().slice(0, 10));
    setNewName('');
    setNewEmail('');
    setNewPassword('');
    setNewCategory('external');
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');

    if (action === 'editar_valores' && selectedInvestor) {
      setInvestorId(selectedInvestor.id);
      setEditName(selectedInvestor.name);
      setEditUsername(selectedInvestor.username || '');
      setEditInitialCapital(String(selectedInvestor.initialCapitalARS));
      setEditTotalContributions(String(selectedInvestor.totalContributionsARS));
      setEditTotalWithdrawals(String(selectedInvestor.totalWithdrawalsARS));
      setEditCurrentBalance(String(selectedInvestor.currentBalanceARS));
      setCommissionRate(String(selectedInvestor.commissionRate));
    } else if (action === 'comision_inversor' && selectedInvestor) {
      setInvestorId(selectedInvestor.id);
      setCommissionRate(String(selectedInvestor.commissionRate));
    } else if (adminData.investors[0]) {
      setInvestorId(selectedInvestor?.id || adminData.investors[0].id);
      setCommissionRate('60');
    }

    if (action === 'tipo_cambio') {
      setAmount(String(Math.round(adminData.exchangeRate * 100) / 100));
    }
  }, [action, selectedInvestor, adminData]);

  if (!action || !adminData) return null;

  const titles: Record<Exclude<AdminActionType, null>, string> = {
    aporte: 'Registrar aporte',
    retiro: 'Registrar retiro',
    ajuste: 'Movimiento de ajuste auditable',
    editar_valores: 'Editar valores del usuario',
    inversor: 'Agregar inversor',
    comision_inversor: 'Condición de comisión individual',
    silven_tesoreria: 'Movimiento cuenta SILVEN TRADING',
    tipo_cambio: 'Actualizar tipo de cambio',
    cambiar_pin: 'Cambiar PIN administrativo',
  };

  const targetInvestor = adminData.investors.find((i) => i.id === investorId);
  const investorCommHistory = adminData.commissionHistory.filter(
    (c) => c.investorId === investorId
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (action === 'aporte') {
        const val = parseFloat(amount);
        if (Number.isNaN(val) || val <= 0) throw new Error('Ingresá un monto de aporte válido.');
        await recordContribution({ investorId, amountARS: val, date, note: note.trim() });
      } else if (action === 'retiro') {
        const val = parseFloat(amount);
        if (Number.isNaN(val) || val <= 0) throw new Error('Ingresá un monto de retiro válido.');
        await recordWithdrawal({ investorId, amountARS: val, date, note: note.trim() });
      } else if (action === 'ajuste') {
        const val = parseFloat(amount);
        if (Number.isNaN(val) || val === 0) {
          throw new Error('Ingresá un monto de ajuste positivo o negativo distinto de 0.');
        }
        if (note.trim().length < 8) {
          throw new Error('Ingresá un motivo detallado (mínimo 8 caracteres) para auditoría.');
        }
        await recordAdjustment({ investorId, amountARS: val, reason: note.trim(), date });
      } else if (action === 'editar_valores') {
        const initCap = parseFloat(editInitialCapital);
        const totContrib = parseFloat(editTotalContributions);
        const totWd = parseFloat(editTotalWithdrawals);
        const curBal = parseFloat(editCurrentBalance);
        const rate = parseFloat(commissionRate);
        if (
          Number.isNaN(initCap) || initCap < 0 ||
          Number.isNaN(totContrib) || totContrib < 0 ||
          Number.isNaN(totWd) || totWd < 0 ||
          Number.isNaN(curBal) || curBal < 0 ||
          Number.isNaN(rate) || rate < 0 || rate > 100
        ) {
          throw new Error('Verificá que todos los valores sean números válidos (>= 0).');
        }
        await updateInvestorValues(investorId, {
          name: editName.trim() || undefined,
          username: editUsername.trim() || undefined,
          initialCapitalARS: initCap,
          totalContributionsARS: totContrib,
          totalWithdrawalsARS: totWd,
          currentBalanceARS: curBal,
          commissionRate: rate,
          note: note.trim() || 'Actualización directa de valores desde Administración',
        });
      } else if (action === 'inversor') {
        const cap = parseFloat(amount);
        const rate = newCategory === 'founder' ? 0 : parseFloat(commissionRate);
        if (!newName.trim() || !newEmail.trim()) {
          throw new Error('Completá nombre y correo electrónico del inversor.');
        }
        if (newPassword.trim().length < 8) {
          throw new Error('Definí una contraseña inicial segura de al menos 8 caracteres.');
        }
        if (Number.isNaN(cap) || cap <= 0) {
          throw new Error('Ingresá un capital inicial válido en ARS.');
        }
        await addInvestor({
          name: newName.trim(),
          email: newEmail.trim(),
          password: newPassword.trim(),
          category: newCategory,
          commissionRate: Number.isNaN(rate) ? 60 : rate,
          initialCapitalARS: cap,
          date,
        });
      } else if (action === 'comision_inversor') {
        const rate = parseFloat(commissionRate);
        if (Number.isNaN(rate) || rate < 0 || rate > 100) {
          throw new Error('El porcentaje debe estar entre 0% y 100%.');
        }
        await updateInvestorCommission(investorId, rate, note.trim() || 'Acuerdo individual actualizado');
      } else if (action === 'silven_tesoreria') {
        const val = parseFloat(amount);
        if (Number.isNaN(val) || val <= 0) throw new Error('Ingresá un monto válido.');
        await recordSilvenTreasury(treasuryAction, val, note.trim());
      } else if (action === 'tipo_cambio') {
        const val = parseFloat(amount);
        if (Number.isNaN(val) || val <= 0) throw new Error('Ingresá un tipo de cambio válido.');
        await updateExchangeRate(val);
      } else if (action === 'cambiar_pin') {
        if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) {
          throw new Error('Los PIN deben tener exactamente 4 dígitos numéricos.');
        }
        if (newPin !== confirmPin) {
          throw new Error('La confirmación del nuevo PIN no coincide.');
        }
        await changeAdminPin(currentPin, newPin);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la operación.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-light-surface dark:bg-dark-surface rounded-t-3xl sm:rounded-2xl p-6 shadow-2xl border border-light-outline dark:border-dark-outline flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-light-on-surface dark:text-dark-on-surface">
            {titles[action]}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {(action === 'aporte' || action === 'retiro') && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Inversor
                </label>
                <select
                  value={investorId}
                  onChange={(e) => setInvestorId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-medium"
                >
                  {adminData.investors.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} — Saldo: {formatARS(inv.currentBalanceARS)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Monto en ARS
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="500000"
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Fecha del movimiento
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                    required
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Observación (opcional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={action === 'aporte' ? 'Ej: Transferencia bancaria' : 'Ej: Retiro parcial'}
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                />
              </div>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Las cuotas de participación se recalculan automáticamente sobre el patrimonio neto valuado actual, sin diluir ganancias anteriores.
              </p>
            </>
          )}

          {action === 'ajuste' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Inversor
                </label>
                <select
                  value={investorId}
                  onChange={(e) => setInvestorId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-medium"
                >
                  {adminData.investors.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} — Saldo: {formatARS(inv.currentBalanceARS)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Monto del ajuste en ARS (+ o -)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="Ej: 15000 o -15000"
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Fecha del ajuste
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                    required
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Motivo obligatorio para auditoría (mín. 8 caracteres)
                </label>
                <input
                  type="text"
                  minLength={8}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ej: Corrección por diferencia de redondeo en transferencia"
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                  required
                />
              </div>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Este movimiento no sobrescribe cierres pasados: queda registrado de forma inmutable en el historial de auditoría y notifica al inversor.
              </p>
            </>
          )}

          {action === 'editar_valores' && targetInvestor && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Usuario a editar
                </label>
                <select
                  value={investorId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setInvestorId(nextId);
                    const found = adminData.investors.find((i) => i.id === nextId);
                    if (found) {
                      setEditName(found.name);
                      setEditUsername(found.username || '');
                      setEditInitialCapital(String(found.initialCapitalARS));
                      setEditTotalContributions(String(found.totalContributionsARS));
                      setEditTotalWithdrawals(String(found.totalWithdrawalsARS));
                      setEditCurrentBalance(String(found.currentBalanceARS));
                      setCommissionRate(String(found.commissionRate));
                    }
                  }}
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold"
                >
                  {adminData.investors.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} ({inv.username || inv.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Nombre visible
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Usuario corto (login)
                  </label>
                  <input
                    type="text"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    placeholder="ej. silvina"
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-light-secondary dark:text-dark-secondary">
                  Saldo actual valuado en ARS (lo que ve en su pantalla)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editCurrentBalance}
                  onChange={(e) => setEditCurrentBalance(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-xl border-2 border-brand-green/60 bg-light-surface dark:bg-dark-surface-container text-base font-extrabold tabular-nums"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Inversión inicial (ARS)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editInitialCapital}
                    onChange={(e) => setEditInitialCapital(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Aportes totales (ARS)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editTotalContributions}
                    onChange={(e) => setEditTotalContributions(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Retiros totales (ARS)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editTotalWithdrawals}
                    onChange={(e) => setEditTotalWithdrawals(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Comisión SILVEN (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    value={commissionRate}
                    onChange={(e) => setCommissionRate(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Motivo / Nota (auditoría)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ej: Actualización semanal de saldo"
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                  />
                </div>
              </div>

              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Las participaciones (%) y ganancias netas de todos los usuarios se recalculan automáticamente y el cambio queda registrado en auditoría.
              </p>
            </>
          )}

          {action === 'inversor' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Nombre completo
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: Martín Pérez"
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Correo electrónico de acceso
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="inversor@correo.com"
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Categoría
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => {
                      const cat = e.target.value as 'external' | 'founder';
                      setNewCategory(cat);
                      setCommissionRate(cat === 'founder' ? '0' : '60');
                    }}
                    className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-medium"
                  >
                    <option value="external">Inversor externo</option>
                    <option value="founder">Socio fundador</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Comisión SILVEN (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    disabled={newCategory === 'founder'}
                    value={newCategory === 'founder' ? '0' : commissionRate}
                    onChange={(e) => setCommissionRate(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums disabled:opacity-60"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Capital inicial (ARS)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="1000000"
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Fecha de ingreso
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Contraseña inicial (obligatoria, mínimo 8 caracteres)
                </label>
                <input
                  type="password"
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Definí una contraseña privada segura"
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                />
              </div>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                El inversor ingresa a valuación actual: no participa de ganancias previas y recibe su cuota proporcional sobre el capital común.
              </p>
            </>
          )}

          {action === 'comision_inversor' && targetInvestor && (
            <>
              <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline">
                <p className="text-sm font-bold">{targetInvestor.name}</p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {targetInvestor.category === 'founder' ? 'Socio fundador (0% fijo)' : `Inversor externo · Actual: ${targetInvestor.commissionRate}% SILVEN / ${100 - targetInvestor.commissionRate}% inversor`}
                </p>
              </div>
              {targetInvestor.category === 'external' ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Nuevo porcentaje de comisión SILVEN (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={commissionRate}
                      onChange={(e) => setCommissionRate(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-bold tabular-nums"
                      required
                    />
                    <span className="text-xs text-light-secondary dark:text-dark-secondary">
                      El inversor recibirá {Math.max(0, 100 - (parseFloat(commissionRate) || 0))}% de la ganancia neta elegible (0% sobre pérdidas).
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Motivo del acuerdo
                    </label>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Ej: Acuerdo preferencial por volumen"
                      className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                    />
                  </div>
                </>
              ) : (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Los socios fundadores mantienen 0% de comisión de gestión por política del fondo.
                </p>
              )}

              {investorCommHistory.length > 0 && (
                <div className="flex flex-col gap-1.5 pt-2 border-t border-light-outline dark:border-dark-outline">
                  <span className="text-xs font-semibold">Historial de comisiones acordadas</span>
                  <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                    {investorCommHistory.map((h) => (
                      <div
                        key={h.id}
                        className="text-xs p-2 rounded-lg bg-light-surface-container dark:bg-dark-surface-container flex justify-between gap-2"
                      >
                        <div>
                          <span className="font-semibold">
                            {h.oldRate}% → {h.newRate}%
                          </span>
                          <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {h.note}
                          </p>
                        </div>
                        <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                          {formatDateTimeAR(h.changedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {action === 'silven_tesoreria' && (
            <>
              <div className="p-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline flex justify-between items-center">
                <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Comisiones liquidadas pendientes
                </span>
                <span className="text-sm font-bold tabular-nums text-light-secondary dark:text-dark-secondary">
                  {formatARS(adminData.summary.silvenPendingCommissionsARS)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTreasuryAction('withdraw')}
                  className={`h-11 rounded-xl text-xs font-semibold border transition-all ${
                    treasuryAction === 'withdraw'
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-transparent'
                      : 'border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  Retirar comisiones
                </button>
                <button
                  type="button"
                  onClick={() => setTreasuryAction('reinvest')}
                  className={`h-11 rounded-xl text-xs font-semibold border transition-all ${
                    treasuryAction === 'reinvest'
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-transparent'
                      : 'border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  Reinvertir comisiones
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Monto en ARS
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Monto a movilizar"
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Detalle (opcional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ej: Retiro tesorería mensual"
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm"
                />
              </div>
            </>
          )}

          {action === 'tipo_cambio' && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Cotización ARS por 1 {adminData.currency}
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-sm font-semibold tabular-nums"
                required
              />
            </div>
          )}

          {action === 'cambiar_pin' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  PIN actual (4 dígitos)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-base tracking-[0.4em] font-bold tabular-nums"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Nuevo PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-base tracking-[0.4em] font-bold tabular-nums"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Confirmar PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full h-11 px-3.5 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container text-base tracking-[0.4em] font-bold tabular-nums"
                    required
                  />
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-negative-bg dark:bg-loss/15 border border-loss/30 text-xs font-medium text-loss">
              {error}
            </div>
          )}

          {!(action === 'comision_inversor' && targetInvestor?.category === 'founder') && (
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {submitting ? 'Procesando...' : 'Confirmar'}
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
