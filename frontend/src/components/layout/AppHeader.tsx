'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAppContext } from '@/components/layout/AppContext';
import { apiFetch } from '@/lib/api/client';
import { isAdminOnlyRole } from '@/lib/auth/roles';
import { formatMonthLabel, formatRateDisplay, formatShortDate, shiftMonthKey } from '@/lib/formatters/client';
import type { TranslationKey } from '@/lib/i18n/translations';

const PAGE_TITLES: Array<{ match: string; titleKey: TranslationKey }> = [
  { match: '/wallets', titleKey: 'page.wallets' },
  { match: '/transactions', titleKey: 'page.transactions' },
  { match: '/reports', titleKey: 'page.reports' },
  { match: '/budget', titleKey: 'page.budget' },
  { match: '/calendar', titleKey: 'page.calendar' },
  { match: '/goals', titleKey: 'page.goals' },
  { match: '/debts', titleKey: 'page.debts' },
  { match: '/split-bills', titleKey: 'page.splitBills' },
  { match: '/recurring', titleKey: 'page.recurring' },
  { match: '/assets', titleKey: 'page.assets' },
  { match: '/import-export', titleKey: 'page.importExport' },
  { match: '/ai-assistant', titleKey: 'page.aiAssistant' },
  { match: '/settings', titleKey: 'page.settings' },
  { match: '/maintenance/stock', titleKey: 'page.maintenanceStock' },
  { match: '/maintenance/history', titleKey: 'page.maintenanceHistory' },
  { match: '/maintenance/reports', titleKey: 'page.maintenanceReports' },
  { match: '/maintenance/categories', titleKey: 'page.maintenanceCategories' },
  { match: '/maintenance/vehicles/', titleKey: 'page.vehicleDetail' },
  { match: '/maintenance/vehicles', titleKey: 'page.maintenanceVehicles' },
  { match: '/maintenance', titleKey: 'page.maintenance' },
];

function resolvePageTitle(pathname: string, t: (k: TranslationKey) => string): string {
  if (pathname === '/' || pathname === '/dashboard') return t('page.overview');
  const found = PAGE_TITLES.find((item) => pathname === item.match || pathname.startsWith(`${item.match}/`));
  return found ? t(found.titleKey) : 'DTL ONE';
}

const TICKER_ORDER = ['USD/IDR', 'EUR/IDR', 'SGD/IDR', 'XAU/IDR', 'BTC/IDR', 'ETH/IDR'];

export function AppHeader({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    periodMonth,
    setPeriodMonth,
    exchangeRates,
    notifications,
    refreshShell,
    searchQuery,
    setSearchQuery,
    theme,
    toggleTheme,
    t,
    notify,
  } = useAppContext();

  const isAdminOnly = isAdminOnlyRole(user.role);

  const [notifOpen, setNotifOpen] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [tickerPaused, setTickerPaused] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const pageTitle = resolvePageTitle(pathname, t);

  const tickerRates = TICKER_ORDER.map((pair) => exchangeRates.find((r) => r.pair === pair)).filter(
    (r): r is NonNullable<typeof r> => Boolean(r)
  );
  const visibleRates = tickerRates.length > 0 ? tickerRates : exchangeRates.slice(0, 6);

  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [notifOpen]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (pathname !== '/transactions') {
      router.push(trimmed ? `/transactions?q=${encodeURIComponent(trimmed)}` : '/transactions');
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingRead(true);
    const res = await apiFetch('/api/v1/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ markAllRead: true }),
    });
    setMarkingRead(false);
    if (res.success) {
      notify('All notifications marked as read', 'success');
      await refreshShell();
    } else {
      notify(res.message || 'Could not update notifications', 'error');
    }
  };

  return (
    <div className="sticky top-0 z-30">
      {!isAdminOnly ? (
        <div className="bg-dtl-navy-dark text-on-sidebar border-b border-dtl-navy-hover h-9 flex items-center overflow-hidden">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-dtl-muted-nav whitespace-nowrap shrink-0 px-4 lg:px-6 h-full flex items-center border-r border-dtl-navy-hover bg-dtl-navy-dark z-10">
            {t('header.refRates')}
          </span>
          {visibleRates.length === 0 ? (
            <div className="px-4">
              <span className="font-mono text-[11px] text-dtl-muted-nav whitespace-nowrap">
                {t('header.noQuotes')}
              </span>
            </div>
          ) : (
            <div className="dtl-marquee-viewport h-full flex items-center">
              <div className="dtl-marquee-track" data-paused={tickerPaused ? 'true' : 'false'}>
                {[0, 1].map((dupIdx) => (
                  <div
                    key={dupIdx}
                    aria-hidden={dupIdx === 1}
                    className="flex items-center gap-6 pr-6 shrink-0"
                  >
                    {visibleRates.map((rate) => {
                      const label =
                        rate.pair === 'BTC/IDR' ? 'BTC' : rate.pair === 'ETH/IDR' ? 'ETH' : rate.pair;
                      const positive = rate.changePercent > 0;
                      const negative = rate.changePercent < 0;
                      return (
                        <div key={`${dupIdx}-${rate.pair}`} className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                          <span className="text-[11px] font-medium text-dtl-muted-nav">{label}</span>
                          <span className="font-mono text-[11px] font-medium text-on-sidebar tabular-nums">
                            {formatRateDisplay(rate.pair, rate.rateDisplay)}
                          </span>
                          {rate.changePercent !== 0 ? (
                            <span
                              className={`font-mono text-[10px] tabular-nums ${
                                positive ? 'text-primary' : negative ? 'text-dtl-soft-red' : 'text-dtl-muted-nav'
                              }`}
                            >
                              {positive ? '+' : ''}
                              {rate.changePercent.toFixed(2)}%
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          {visibleRates.length > 0 ? (
            <button
              type="button"
              onClick={() => setTickerPaused((prev) => !prev)}
              aria-label={tickerPaused ? 'Resume market ticker' : 'Pause market ticker'}
              title={tickerPaused ? 'Resume market ticker' : 'Pause market ticker'}
              className="shrink-0 w-9 h-full border-l border-dtl-navy-hover bg-dtl-navy-dark text-dtl-muted-nav hover:text-on-sidebar flex items-center justify-center transition-colors z-10"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                {tickerPaused ? 'play_arrow' : 'pause'}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      <header className="bg-surface border-b border-outline px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label={t('nav.openMenu')}
            className="lg:hidden dtl-tap w-9 h-9 rounded-[10px] bg-surface-container border border-outline text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              menu
            </span>
          </button>
          <h1 className="font-display text-[20px] sm:text-[22px] font-bold tracking-tight text-on-surface truncate">
            {pageTitle}
          </h1>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
          <div className="inline-flex items-center rounded-[10px] border border-outline bg-surface-container h-9 px-1">
            <button
              type="button"
              onClick={() => setPeriodMonth(shiftMonthKey(periodMonth, -1))}
              aria-label={t('header.prevMonth')}
              className="w-7 h-7 rounded-[8px] flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                chevron_left
              </span>
            </button>
            <span className="px-2 text-[12px] sm:text-[13px] font-semibold text-on-surface whitespace-nowrap tabular-nums">
              {formatMonthLabel(periodMonth)}
            </span>
            <button
              type="button"
              onClick={() => setPeriodMonth(shiftMonthKey(periodMonth, 1))}
              aria-label={t('header.nextMonth')}
              className="w-7 h-7 rounded-[8px] flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                chevron_right
              </span>
            </button>
          </div>

          {!isAdminOnly ? (
            <form onSubmit={handleSearchSubmit} className="hidden md:flex items-center relative">
              <span
                className="material-symbols-outlined text-[17px] text-on-surface-variant absolute left-2.5 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('header.searchTransactions')}
                aria-label={t('header.searchTransactions')}
                className="h-9 w-48 lg:w-56 pl-8 pr-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface placeholder:text-on-surface-variant"
              />
            </form>
          ) : null}

          <button
            type="button"
            onClick={() => void toggleTheme()}
            aria-label={theme === 'dark' ? t('header.lightMode') : t('header.darkMode')}
            title={theme === 'dark' ? t('header.lightMode') : t('header.darkMode')}
            className="dtl-tap w-9 h-9 rounded-[10px] border border-outline bg-surface-container text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
              {theme === 'dark' ? 'light_mode' : 'dark_mode'}
            </span>
          </button>

          <div className="relative" ref={popoverRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label={`${t('header.notifications')}${unreadCount > 0 ? `, ${unreadCount}` : ''}`}
              aria-expanded={notifOpen}
              className="dtl-tap w-9 h-9 rounded-[10px] border border-outline bg-surface-container text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors relative shrink-0"
            >
              <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                notifications
              </span>
              {unreadCount > 0 ? (
                <span className="w-4 h-4 rounded-full bg-expense text-white text-[10px] font-bold flex items-center justify-center absolute -top-1 -right-1 tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              ) : null}
            </button>

            {notifOpen ? (
              <div
                role="region"
                aria-label={t('header.notifications')}
                className="dtl-glass absolute right-0 mt-2 w-80 max-w-[90vw] rounded-[12px] border border-outline overflow-hidden z-40"
                style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
              >
                <div className="px-4 py-3 border-b border-outline flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-on-surface">{t('header.notifications')}</span>
                  <button
                    type="button"
                    disabled={markingRead || unreadCount === 0}
                    onClick={() => void handleMarkAllRead()}
                    className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface disabled:opacity-40"
                  >
                    {markingRead ? t('common.saving') : t('header.markAllRead')}
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-outline">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-[13px] text-on-surface-variant">
                      {t('header.noNotifications')}
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-3 flex flex-col gap-1 ${n.isRead ? 'bg-surface' : 'bg-dtl-light-blue/60'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[13px] font-semibold text-on-surface">{n.title}</span>
                          {!n.isRead ? (
                            <span className="w-2 h-2 rounded-full bg-primary mt-1.5 shrink-0" aria-hidden="true" />
                          ) : null}
                        </div>
                        <p className="text-[12px] text-on-surface-variant">{n.message}</p>
                        <span className="text-[11px] text-on-surface-variant tabular-nums">
                          {formatShortDate(n.createdAt)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>
    </div>
  );
}
