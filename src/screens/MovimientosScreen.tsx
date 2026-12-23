import React, { useMemo, useState } from 'react';
import { useFund } from '../context/FundContext';
import type { MovementKind } from '../types/fund';
import { formatARS, formatSignedARS } from '../utils/formatters';

type MovFilter = 'all' | 'ganancia' | 'perdida' | 'aporte' | 'comision' | 'retiro';

export const MovimientosScreen: React.FC = () => {
  const { investorData, navigateTo } = useFund();
  const [filter, setFilter] = useState<MovFilter>('all');

  const movements = investorData?.movements || [];

  const filteredMovements = useMemo(() => {
    if (filter === 'all') return movements;
    return movements.filter((m) => m.kind === filter);
  }, [movements, filter]);

  const filters: { id: MovFilter; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'ganancia', label: 'Ganancias' },
    { id: 'perdida', label: 'Pérdidas' },
    { id: 'aporte', label: 'Aportes' },
    { id: 'comision', label: 'Comisiones' },
    { id: 'retiro', label: 'Retiros' },
  ];

  const getIconContainerStyle = (kind: MovementKind) => {
    if (kind === 'ganancia' || kind === 'aporte') {
      return 'bg-positive-bg dark:bg-brand-green/15 text-light-secondary dark:text-dark-secondary';
    }
    if (kind === 'perdida' || kind === 'retiro' || kind === 'comision') {
      return 'bg-negative-bg dark:bg-loss/20 text-loss';
    }
    return 'bg-light-surface-container dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant';
  };

  const getAmountClass = (amount: number) => {
    if (amount > 0) return 'text-light-secondary dark:text-dark-secondary';
    if (amount < 0) return 'text-loss';
    return 'text-light-on-surface dark:text-dark-on-surface';
  };

  return (
    <div className="flex flex-col">
      {/* Header */}
      <header className="px-4 lg:px-8 pt-4 lg:pt-8 pb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigateTo('inicio')}
          aria-label="Volver al inicio"
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface dark:text-dark-on-surface active:scale-95 transition-transform duration-100"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back_ios_new</span>
        </button>

        <h1 className="text-base lg:text-2xl font-bold text-light-on-surface dark:text-dark-on-surface">
          Movimientos personales
        </h1>

        <div className="w-11 lg:hidden" />
      </header>

      <main className="flex flex-col gap-3 lg:gap-5 px-4 lg:px-8 pt-1">
        {/* Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {filters.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-brand-green text-on-brand-green'
                    : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {/* Chronological Private List */}
        {filteredMovements.length === 0 ? (
          <div className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-8 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              history
            </span>
            <p className="text-sm font-semibold">No hay movimientos en esta categoría</p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-xs font-semibold text-light-secondary dark:text-dark-secondary hover:underline"
            >
              Mostrar todos
            </button>
          </div>
        ) : (
          <section className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl divide-y divide-light-outline dark:divide-dark-outline shadow-xs">
            {filteredMovements.map((mov) => (
              <article key={mov.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${getIconContainerStyle(
                      mov.kind
                    )}`}
                  >
                    <span className="material-symbols-outlined text-[19px]">{mov.icon}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                        {mov.title}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-light-surface-container dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {mov.status === 'provisional' ? 'Provisional' : 'Definitivo'}
                      </span>
                    </div>
                    <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
                      {mov.subtitle} · {mov.movementDate}
                    </p>
                  </div>
                </div>

                <div className="text-right tabular-nums shrink-0">
                  <p className={`text-sm font-semibold ${getAmountClass(mov.amountARS)}`}>
                    {formatSignedARS(mov.amountARS)}
                  </p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    Saldo: {formatARS(mov.resultingBalanceARS)}
                  </p>
                </div>
              </article>
            ))}
          </section>
        )}
      </main>
    </div>
  );
};
