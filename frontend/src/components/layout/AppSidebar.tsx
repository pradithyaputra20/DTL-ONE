'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAppContext } from '@/components/layout/AppContext';
import { formatMoney } from '@/lib/formatters/client';

interface NavItem {
  href: string;
  label: string;
  icon: string;
}

const PRIMARY_NAV: NavItem[] = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/wallets', label: 'Wallets', icon: 'account_balance_wallet' },
  { href: '/transactions', label: 'Transactions', icon: 'receipt_long' },
  { href: '/reports', label: 'Reports', icon: 'bar_chart' },
  { href: '/budget', label: 'Budget & Categories', icon: 'pie_chart' },
  { href: '/calendar', label: 'Calendar', icon: 'calendar_month' },
];

const SECONDARY_NAV: NavItem[] = [
  { href: '/goals', label: 'Goals', icon: 'flag' },
  { href: '/debts', label: 'Debts & Receivables', icon: 'handshake' },
  { href: '/split-bills', label: 'Split Bills', icon: 'call_split' },
  { href: '/recurring', label: 'Recurring & Installments', icon: 'event_repeat' },
  { href: '/assets', label: 'Assets & Investments', icon: 'trending_up' },
  { href: '/import-export', label: 'Import & Export', icon: 'import_export' },
  { href: '/ai-assistant', label: 'AI Assistant', icon: 'forum' },
];

const MAINTENANCE_NAV: NavItem[] = [
  { href: '/maintenance', label: 'Maintenance Center', icon: 'build' },
  { href: '/maintenance/stock', label: 'Stock', icon: 'inventory_2' },
  { href: '/maintenance/history', label: 'History', icon: 'history' },
  { href: '/maintenance/reports', label: 'Report', icon: 'assessment' },
  { href: '/maintenance/categories', label: 'Stock & Categories', icon: 'category' },
  { href: '/maintenance/vehicles', label: 'Vehicle Status & Calendar', icon: 'local_shipping' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRoleLabel(role: string): string {
  return role
    .split('_')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : ''))
    .join(' ');
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const {
    user,
    activeWorkspaceId,
    switchWorkspace,
    sidebarBalanceMinor,
    hideBalance,
    toggleHideBalance,
    streakDays,
    openTransactionDrawer,
  } = useAppContext();

  const activeWorkspace = user.workspaces.find((w) => w.id === activeWorkspaceId) ?? user.workspaces[0];
  const currency = activeWorkspace?.defaultCurrency ?? user.defaultCurrency ?? 'IDR';

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/' || pathname === '/dashboard';
    if (href === '/maintenance') return pathname === '/maintenance';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const renderNavLink = (item: NavItem) => {
    const active = isActive(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={`flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13px] transition-colors ${
          active
            ? 'bg-surface text-on-surface font-semibold'
            : 'text-dtl-muted-nav hover:bg-dtl-navy-hover hover:text-on-sidebar font-medium'
        }`}
      >
        <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
          {item.icon}
        </span>
        <span className="truncate">{item.label}</span>
      </Link>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 flex flex-col gap-3.5 p-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            onClick={onNavigate}
            className="font-display text-[20px] font-bold tracking-tight text-on-sidebar inline-flex items-baseline"
          >
            <span>DTL ONE</span>
            <span className="text-primary">.</span>
          </Link>
          {onNavigate ? (
            <button
              type="button"
              onClick={onNavigate}
              aria-label="Close navigation menu"
              className="lg:hidden w-9 h-9 rounded-full bg-dtl-navy-hover text-on-sidebar flex items-center justify-center hover:opacity-90 transition-opacity"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                close
              </span>
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="workspace-switcher" className="text-[11px] font-medium uppercase tracking-wider text-dtl-muted-nav">
            Workspace
          </label>
          <select
            id="workspace-switcher"
            value={activeWorkspaceId}
            onChange={(e) => {
              const nextId = Number(e.target.value);
              if (Number.isFinite(nextId) && nextId > 0) {
                void switchWorkspace(nextId);
              }
            }}
            className="w-full px-3 py-2 rounded-[10px] bg-secondary border border-dtl-navy-hover text-on-sidebar text-[13px] font-medium focus-visible:outline-primary"
          >
            {user.workspaces.map((ws) => (
              <option key={ws.id} value={ws.id} className="bg-sidebar text-on-sidebar">
                {ws.name} ({ws.type[0].toUpperCase()}{ws.type.slice(1)})
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-[12px] bg-secondary border border-dtl-navy-hover p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-dtl-muted-nav">
              Recorded balance
            </span>
            <button
              type="button"
              onClick={() => void toggleHideBalance()}
              aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
              className="w-7 h-7 rounded-full hover:bg-dtl-navy-hover text-dtl-muted-nav hover:text-on-sidebar flex items-center justify-center transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {hideBalance ? 'visibility_off' : 'visibility'}
              </span>
            </button>
          </div>
          <p className="font-display text-[19px] font-bold tracking-tight text-on-sidebar tabular-nums truncate">
            {formatMoney(sidebarBalanceMinor, currency, { hidden: hideBalance })}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                openTransactionDrawer({ mode: 'out' });
              }}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                add
              </span>
              <span>Record</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                openTransactionDrawer({ mode: 'transfer' });
              }}
              aria-label="Quick transfer"
              title="Quick transfer"
              className="w-9 h-9 rounded-[10px] bg-dtl-navy-hover text-on-sidebar flex items-center justify-center hover:opacity-90 transition-opacity shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                swap_horiz
              </span>
            </button>
            {streakDays > 0 ? (
              <div
                title={`${streakDays} active recording days`}
                className="inline-flex items-center gap-0.5 px-2 h-9 rounded-[10px] bg-dtl-navy-hover text-primary text-[12px] font-semibold tabular-nums shrink-0"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  local_fire_department
                </span>
                <span>{streakDays}d</span>
              </div>
            ) : null}
          </div>
        </div>

      </div>

      <nav aria-label="Primary navigation" className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden dtl-no-scrollbar px-4 py-2 flex flex-col gap-0.5">
        {PRIMARY_NAV.map(renderNavLink)}
        <div className="my-2 border-t border-dtl-navy-hover" role="separator" />
        {SECONDARY_NAV.map(renderNavLink)}
        <div className="my-2 border-t border-dtl-navy-hover" role="separator" />
        <p className="px-3 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-dtl-muted-nav">
          Maintenance
        </p>
        {MAINTENANCE_NAV.map(renderNavLink)}
      </nav>

      <div className="shrink-0 p-4 border-t border-dtl-navy-hover flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-secondary border border-dtl-navy-hover text-primary text-[12px] font-bold flex items-center justify-center shrink-0">
            {getInitials(user.name)}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-on-sidebar truncate">{user.name}</p>
            <p className="text-[11px] text-dtl-muted-nav truncate">{formatRoleLabel(user.role)}</p>
          </div>
        </div>
        <Link
          href="/settings"
          onClick={onNavigate}
          aria-label="Settings"
          title="Settings"
          className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 transition-colors ${
            isActive('/settings')
              ? 'bg-surface text-on-surface'
              : 'text-dtl-muted-nav hover:bg-dtl-navy-hover hover:text-on-sidebar'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
            settings
          </span>
        </Link>
      </div>
    </div>
  );
}

export function AppSidebar({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  return (
    <>
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:h-[100dvh] bg-sidebar text-on-sidebar border-r border-dtl-navy-hover overflow-x-hidden">
        <SidebarContent />
      </aside>

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          style={{ backgroundColor: 'var(--dtl-scrim)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="w-72 max-w-[85vw] h-full bg-sidebar text-on-sidebar border-r border-dtl-navy-hover overflow-y-auto dtl-no-scrollbar"
            style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
          >
            <SidebarContent onNavigate={onCloseMobile} />
          </aside>
        </div>
      ) : null}
    </>
  );
}
