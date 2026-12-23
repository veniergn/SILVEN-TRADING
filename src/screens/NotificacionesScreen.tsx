import React from 'react';
import { useFund } from '../context/FundContext';

export const NotificacionesScreen: React.FC = () => {
  const {
    investorData,
    unreadCount,
    navigateTo,
    markAllNotificationsRead,
    markNotificationRead,
    togglePushEnabled,
  } = useFund();

  const pushEnabled = investorData?.investor.pushEnabled ?? true;
  const notifications = investorData?.notifications || [];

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
          Notificaciones
        </h1>

        <button
          type="button"
          onClick={() => void markAllNotificationsRead()}
          disabled={unreadCount === 0}
          className="text-xs font-semibold text-light-secondary dark:text-dark-secondary disabled:opacity-40 hover:underline px-2 py-2 whitespace-nowrap"
        >
          Leer todas
        </button>
      </header>

      <main className="flex flex-col gap-3 lg:gap-4 px-4 lg:px-8 pt-1 max-w-2xl">
        {/* Push Settings Banner */}
        <div className="bg-light-surface-container dark:bg-dark-surface-container rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[20px] text-light-secondary dark:text-dark-secondary">
              {pushEnabled ? 'notifications_active' : 'notifications_off'}
            </span>
            <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
              Notificaciones push
            </span>
          </div>

          <button
            type="button"
            onClick={() => void togglePushEnabled()}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              pushEnabled
                ? 'bg-positive-bg dark:bg-brand-green/15 text-light-secondary dark:text-dark-secondary'
                : 'bg-light-surface dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline dark:border-dark-outline'
            }`}
          >
            {pushEnabled ? 'Activadas' : 'Pausadas'}
          </button>
        </div>

        {/* Notification Cards */}
        <section className="flex flex-col gap-2.5">
          {notifications.length === 0 ? (
            <div className="bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              No tenés notificaciones por el momento.
            </div>
          ) : (
            notifications.map((notif) => (
              <button
                key={notif.id}
                type="button"
                onClick={() => void markNotificationRead(notif.id)}
                className="w-full text-left bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline rounded-2xl p-4 shadow-xs flex items-start gap-3 hover:border-brand-green/60 transition-colors"
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    notif.tone === 'positive'
                      ? 'bg-positive-bg dark:bg-brand-green/15 text-light-secondary dark:text-dark-secondary'
                      : 'bg-light-surface-container dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  <span className="material-symbols-outlined text-[19px]">{notif.icon}</span>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                      {notif.title}
                    </h2>
                    {notif.unread && (
                      <span
                        aria-label="Sin leer"
                        className="w-2 h-2 rounded-full bg-brand-green shrink-0"
                      />
                    )}
                  </div>
                  <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    {notif.message}
                  </p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1.5">
                    {notif.timeLabel}
                  </p>
                </div>
              </button>
            ))
          )}
        </section>
      </main>
    </div>
  );
};
