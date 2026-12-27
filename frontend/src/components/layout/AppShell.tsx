'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext, type DrawerPrefill, type ToastItem } from '@/components/layout/AppContext';
import { AppHeader } from '@/components/layout/AppHeader';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { PwaRegister } from '@/components/layout/PwaRegister';
import { TransactionDrawer } from '@/components/transactions/TransactionDrawer';
import { apiFetch } from '@/lib/api/client';
import type { ExchangeRateRecord, NotificationRecord, SessionUser } from '@/types/finance';

function currentJakartaMonthKey(): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
    const parts = fmt.formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    if (y && m) return `${y}-${m}`;
  } catch {
    // Fallback below
  }
  return new Date().toISOString().slice(0, 7);
}

interface DashboardShellData {
  sidebarBalanceMinor?: number;
  streakDays?: number;
  exchangeRates?: ExchangeRateRecord[];
  notifications?: NotificationRecord[] | { unreadCount?: number };
}

export function AppShell({
  initialUser,
  children,
}: {
  initialUser: SessionUser;
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<SessionUser>(initialUser);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<number>(initialUser.activeWorkspaceId);
  const [periodMonth, setPeriodMonth] = useState<string>(() => currentJakartaMonthKey());
  const [hideBalance, setHideBalance] = useState<boolean>(initialUser.hideBalance);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialUser.theme);
  const [sidebarBalanceMinor, setSidebarBalanceMinor] = useState<number>(0);
  const [streakDays, setStreakDays] = useState<number>(0);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRateRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [dataVersion, setDataVersion] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerPrefill, setDrawerPrefill] = useState<DrawerPrefill | undefined>(undefined);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('dtl-one-theme') : null;
    if (saved === 'dark' || saved === 'light') {
      setTheme(saved);
      document.documentElement.classList.toggle('dark', saved === 'dark');
    } else {
      document.documentElement.classList.toggle('dark', initialUser.theme === 'dark');
    }
  }, [initialUser.theme]);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    toastSeq.current += 1;
    const id = `toast-${toastSeq.current}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshShell = useCallback(async () => {
    const [dashRes, notifRes] = await Promise.all([
      apiFetch<DashboardShellData>(`/api/v1/dashboard?month=${encodeURIComponent(periodMonth)}`),
      apiFetch<NotificationRecord[] | { notifications?: NotificationRecord[]; items?: NotificationRecord[] }>('/api/v1/notifications'),
    ]);

    if (dashRes.success && dashRes.data) {
      if (typeof dashRes.data.sidebarBalanceMinor === 'number') {
        setSidebarBalanceMinor(dashRes.data.sidebarBalanceMinor);
      }
      if (typeof dashRes.data.streakDays === 'number') {
        setStreakDays(dashRes.data.streakDays);
      }
      if (Array.isArray(dashRes.data.exchangeRates)) {
        setExchangeRates(dashRes.data.exchangeRates);
      }
      if (Array.isArray(dashRes.data.notifications)) {
        setNotifications(dashRes.data.notifications);
      }
    }

    if (notifRes.success && notifRes.data) {
      if (Array.isArray(notifRes.data)) {
        setNotifications(notifRes.data);
      } else if (Array.isArray(notifRes.data.notifications)) {
        setNotifications(notifRes.data.notifications);
      } else if (Array.isArray(notifRes.data.items)) {
        setNotifications(notifRes.data.items);
      }
    }
  }, [periodMonth]);

  useEffect(() => {
    void refreshShell();
  }, [refreshShell, activeWorkspaceId, dataVersion]);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const toggleHideBalance = useCallback(async () => {
    const next = !hideBalance;
    setHideBalance(next);
    setUser((prev) => ({ ...prev, hideBalance: next }));
    const res = await apiFetch('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify({ hideBalance: next }),
    });
    if (!res.success) {
      // Fall back quietly for local UI state if settings endpoint rejects
      return;
    }
  }, [hideBalance]);

  const toggleTheme = useCallback(async () => {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setUser((prev) => ({ ...prev, theme: next }));
    if (typeof window !== 'undefined') {
      document.documentElement.classList.toggle('dark', next === 'dark');
      window.localStorage.setItem('dtl-one-theme', next);
    }
    await apiFetch('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify({ theme: next }),
    });
  }, [theme]);

  const switchWorkspace = useCallback(
    async (workspaceId: number) => {
      if (workspaceId === activeWorkspaceId) return;
      const res = await apiFetch<SessionUser>('/api/v1/workspaces/switch', {
        method: 'POST',
        body: JSON.stringify({ workspaceId }),
      });
      if (!res.success || !res.data) {
        notify(res.message || 'Could not switch workspace', 'error');
        return;
      }
      setUser(res.data);
      setActiveWorkspaceId(res.data.activeWorkspaceId);
      bumpDataVersion();
      const wsName = res.data.workspaces.find((w) => w.id === res.data?.activeWorkspaceId)?.name;
      notify(wsName ? `Switched to ${wsName} workspace` : 'Workspace switched', 'success');
    },
    [activeWorkspaceId, bumpDataVersion, notify]
  );

  const openTransactionDrawer = useCallback((prefill?: DrawerPrefill) => {
    setDrawerPrefill(prefill);
    setDrawerOpen(true);
  }, []);

  const closeTransactionDrawer = useCallback(() => {
    setDrawerOpen(false);
    setDrawerPrefill(undefined);
  }, []);

  const contextValue = useMemo(
    () => ({
      user,
      setUser,
      activeWorkspaceId,
      periodMonth,
      setPeriodMonth,
      hideBalance,
      toggleHideBalance,
      theme,
      toggleTheme,
      sidebarBalanceMinor,
      streakDays,
      exchangeRates,
      notifications,
      refreshShell,
      dataVersion,
      bumpDataVersion,
      switchWorkspace,
      openTransactionDrawer,
      searchQuery,
      setSearchQuery,
      notify,
    }),
    [
      user,
      activeWorkspaceId,
      periodMonth,
      hideBalance,
      toggleHideBalance,
      theme,
      toggleTheme,
      sidebarBalanceMinor,
      streakDays,
      exchangeRates,
      notifications,
      refreshShell,
      dataVersion,
      bumpDataVersion,
      switchWorkspace,
      openTransactionDrawer,
      searchQuery,
      notify,
    ]
  );

  return (
    <AppContext.Provider value={contextValue}>
      <PwaRegister />
      <div className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden flex flex-col lg:flex-row bg-surface-container text-on-surface w-full overflow-x-hidden">
        <AppSidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

        <div className="flex-1 min-w-0 lg:h-[100dvh] lg:overflow-y-auto overflow-x-hidden flex flex-col">
          <AppHeader onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-6">
            {children}
          </main>
        </div>
      </div>

      <TransactionDrawer
        open={drawerOpen}
        prefill={drawerPrefill}
        onClose={closeTransactionDrawer}
      />

      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-[320px] max-w-[calc(100vw-2rem)]"
        >
          {toasts.map((toast) => {
            const toneStyles =
              toast.tone === 'success'
                ? 'bg-sidebar text-on-sidebar border-primary/50'
                : toast.tone === 'error'
                  ? 'bg-expense text-white border-expense'
                  : 'bg-surface text-on-surface border-outline-strong';
            const icon =
              toast.tone === 'success' ? 'check_circle' : toast.tone === 'error' ? 'error' : 'info';
            return (
              <div
                key={toast.id}
                role="status"
                className={`flex items-center justify-between gap-2.5 px-4 py-3 rounded-[12px] border text-[13px] font-medium transition-all ${toneStyles}`}
                style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`material-symbols-outlined text-[18px] shrink-0 ${
                      toast.tone === 'success' ? 'text-primary' : ''
                    }`}
                    aria-hidden="true"
                  >
                    {icon}
                  </span>
                  <span className="truncate">{toast.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="opacity-75 hover:opacity-100 shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </AppContext.Provider>
  );
}
