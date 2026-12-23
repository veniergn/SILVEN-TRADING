import React, { useMemo, useState } from 'react';
import { useFund } from '../context/FundContext';
import { formatARS, formatPct, formatSignedARS } from '../utils/formatters';

type OpFilter = 'all' | 'win' | 'loss' | 'open';

export const OperacionesScreen: React.FC = () => {
  const { investorData, navigateTo, refreshInvestorData } = useFund();
  const [filter, setFilter] = useState<OpFilter>('all');
  const [loading, setLoading] = useState(false);

  const operations = investorData?.operations || [];

  const filteredOps = useMemo(() => {
    return operations.filter((op) => {
      if (filter === 'all') return true;
      if (filter === 'open') return op.status === 'Abierta';
      if (filter === 'win') return op.resultARS >= 0;
      return op.resultARS < 0;
    });
  }, [operations, filter]);

  const triggerRefresh = async () => {
    setLoading(true);
    try {
      await refreshInvestorData();
    } finally {
      setTimeout(() => setLoading(false), 350);
    }
  };

  const filters: { id: OpFilter; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'win', label: 'Ganancias' },
    { id: 'loss', label: 'Pérdidas' },
    { id: 'open', label: 'Abiertas' },
  ];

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
          Operaciones
        </h1>

        <button
          type="button"
          onClick={() => void triggerRefresh()}
          aria-label="Actualizar operaciones"
          className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
        >
          <span
            className={`material-symbols-outlined text-[20px] ${loading ? 'animate-spin' : ''}`}
          >
            sync
          </span>
        </button>
      </header>

      <main className="flex flex-col gap-3 lg:gap-5 px-4 lg:px-8 pt-1">
        {/* Result & Status Filters */}
        <div
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
          role="group"
          aria-label="Filtros de resultado"
        >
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

        {/* Skeleton Loading State */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
            <div className="h-32 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container animate-pulse" />
            <div className="h-32 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container animate-pulse" />
            <div className="h-32 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container animate-pulse" />
            <div className="hidden lg:block h-32 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container animate-pulse" />
          </div>
        ) : filteredOps.length === 0 ? (
          <div className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-8 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              candlestick_chart
            </span>
            <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
              Sin operaciones en esta categoría
            </p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="mt-1 text-xs font-semibold text-light-secondary dark:text-dark-secondary hover:underline"
            >
              Ver todas las operaciones
            </button>
          </div>
        ) : (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
            {filteredOps.map((op) => {
              const isWin = op.resultARS >= 0;
              const isOpen = op.status === 'Abierta';
              return (
                <article
                  key={op.id}
                  className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 shadow-xs flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          isWin
                            ? 'bg-positive-bg dark:bg-brand-green/15 text-light-secondary dark:text-dark-secondary'
                            : 'bg-negative-bg dark:bg-loss/20 text-loss'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[19px]">{op.icon}</span>
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                          {op.asset}
                        </h2>
                        <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {op.dateLabel} · {op.timeLabel} · {op.typeLabel}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${
                        isOpen
                          ? 'bg-brand-green text-on-brand-green'
                          : isWin
                          ? 'bg-positive-bg dark:bg-brand-green/15 text-light-secondary dark:text-dark-secondary'
                          : 'bg-negative-bg dark:bg-loss/20 text-loss'
                      }`}
                    >
                      {op.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-light-outline dark:border-dark-outline tabular-nums">
                    <div>
                      <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Capital utilizado
                      </p>
                      <p className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface mt-0.5">
                        {formatARS(op.capitalARS)} ARS
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`text-sm font-bold ${
                          isWin
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatSignedARS(op.resultARS)} ARS
                      </p>
                      <p
                        className={`text-xs font-medium ${
                          isWin
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-loss'
                        }`}
                      >
                        {formatPct(op.resultPct)}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>
    </div>
  );
};
