'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppContext } from '@/components/layout/AppContext';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { formatShortDate } from '@/lib/formatters/client';
import type { ExchangeRateRecord, SessionUser, WorkspaceType } from '@/types/finance';

interface AllowedEmailRecord {
  id: number;
  email: string;
  invitationStatus: string;
  invitedRole?: string;
  createdAt: string;
}

interface AdminUserRecord {
  id: number;
  name: string;
  username: string | null;
  email: string;
  phone: string | null;
  role: string;
  requestedRole: string | null;
  roleApprovalStatus: string;
  emailVerified: boolean;
  status: string;
  createdAt: string;
}

function extractList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && key in data) {
    const val = (data as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val as T[];
  }
  return [];
}

export function SettingsView() {
  const router = useRouter();
  const {
    user,
    setUser,
    activeWorkspaceId,
    switchWorkspace,
    theme,
    toggleTheme,
    hideBalance,
    toggleHideBalance,
    exchangeRates,
    refreshShell,
    notify,
  } = useAppContext();

  const isSuperAdmin = user.role === 'super_admin';

  const [name, setName] = useState(user.name);
  const [defaultCurrency, setDefaultCurrency] = useState(user.defaultCurrency);
  const [timezone, setTimezone] = useState(user.timezone);
  const [paydayDay, setPaydayDay] = useState(String(user.paydayDay || 25));
  const [savingProfile, setSavingProfile] = useState(false);

  const [wsName, setWsName] = useState('');
  const [wsType, setWsType] = useState<WorkspaceType>('personal');
  const [wsCurrency, setWsCurrency] = useState('IDR');
  const [creatingWs, setCreatingWs] = useState(false);

  const [rates, setRates] = useState<ExchangeRateRecord[]>(exchangeRates);
  const [rateInputs, setRateInputs] = useState<Record<string, string>>({});
  const [savingRatePair, setSavingRatePair] = useState<string | null>(null);

  const [allowedEmails, setAllowedEmails] = useState<AllowedEmailRecord[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newInviteRole, setNewInviteRole] = useState<'admin' | 'super_admin'>('admin');
  const [addingEmail, setAddingEmail] = useState(false);
  const [decidingUserId, setDecidingUserId] = useState<number | null>(null);

  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setName(user.name);
    setDefaultCurrency(user.defaultCurrency);
    setTimezone(user.timezone);
    setPaydayDay(String(user.paydayDay || 25));
  }, [user]);

  useEffect(() => {
    setRates(exchangeRates);
    const map: Record<string, string> = {};
    for (const r of exchangeRates) {
      map[r.pair] = String(r.rateDisplay);
    }
    setRateInputs(map);
  }, [exchangeRates]);

  const loadAllowedEmails = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoadingAdmin(true);
    setAdminError(null);
    const [res, usersRes] = await Promise.all([
      apiFetch<AllowedEmailRecord[] | { emails: AllowedEmailRecord[] }>('/api/v1/admin/allowed-emails'),
      apiFetch<AdminUserRecord[]>('/api/v1/admin/users'),
    ]);
    if (!res.success) {
      setAdminError(res.message || 'Could not load allowlist.');
      setLoadingAdmin(false);
      return;
    }
    setAllowedEmails(extractList<AllowedEmailRecord>(res.data, 'emails'));
    if (usersRes.success && Array.isArray(usersRes.data)) {
      setAdminUsers(usersRes.data);
    }
    setLoadingAdmin(false);
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadAllowedEmails();
  }, [loadAllowedEmails]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Display name is required.', 'error');
      return;
    }
    setSavingProfile(true);
    const res = await apiFetch<SessionUser>('/api/v1/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        name: name.trim(),
        defaultCurrency,
        timezone,
        paydayDay: Math.min(28, Math.max(1, Number(paydayDay) || 25)),
      }),
    });
    setSavingProfile(false);
    if (!res.success) {
      notify(res.message || 'Failed to update profile.', 'error');
      return;
    }
    if (res.data) {
      setUser(res.data);
    } else {
      setUser({
        ...user,
        name: name.trim(),
        defaultCurrency,
        timezone,
        paydayDay: Math.min(28, Math.max(1, Number(paydayDay) || 25)),
      });
    }
    notify('Profile preferences saved.', 'success');
    void refreshShell();
  };

  const createWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) {
      notify('Workspace name is required.', 'error');
      return;
    }
    setCreatingWs(true);
    const res = await apiFetch<{ id: number }>('/api/v1/workspaces', {
      method: 'POST',
      body: JSON.stringify({
        name: wsName.trim(),
        type: wsType,
        defaultCurrency: wsCurrency,
      }),
    });
    setCreatingWs(false);
    if (!res.success) {
      notify(res.message || 'Failed to create workspace.', 'error');
      return;
    }
    setWsName('');
    notify('Workspace created.', 'success');
    await refreshShell();
  };

  const updateRate = async (pair: string) => {
    const val = Number(rateInputs[pair]);
    if (!Number.isFinite(val) || val <= 0) {
      notify('Enter a valid positive exchange rate.', 'error');
      return;
    }
    setSavingRatePair(pair);
    const res = await apiFetch<ExchangeRateRecord>('/api/v1/exchange-rates', {
      method: 'PATCH',
      body: JSON.stringify({ pair, rateDisplay: val, rateMicros: Math.round(val * 1_000_000) }),
    });
    setSavingRatePair(null);
    if (!res.success) {
      notify(res.message || 'Could not update exchange rate.', 'error');
      return;
    }
    notify(`Updated reference rate ${pair}.`, 'success');
    void refreshShell();
  };

  const addAllowedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      notify('Enter a valid email address.', 'error');
      return;
    }
    setAddingEmail(true);
    const res = await apiFetch<AllowedEmailRecord>('/api/v1/admin/allowed-emails', {
      method: 'POST',
      body: JSON.stringify({ email: cleaned, invitedRole: newInviteRole }),
    });
    setAddingEmail(false);
    if (!res.success) {
      notify(res.message || 'Could not add email.', 'error');
      return;
    }
    setNewEmail('');
    setNewInviteRole('admin');
    notify(`Added ${cleaned} to allowlist.`, 'success');
    void loadAllowedEmails();
  };

  const handleRoleDecision = async (
    targetUserId: number,
    decision: 'approve_super_admin' | 'reject_super_admin'
  ) => {
    setDecidingUserId(targetUserId);
    const res = await apiFetch('/api/v1/admin/users', {
      method: 'PATCH',
      body: JSON.stringify({ userId: targetUserId, decision }),
    });
    setDecidingUserId(null);
    if (!res.success) {
      notify(res.message || 'Failed to update user role.', 'error');
      return;
    }
    notify(res.message || 'User role updated.', 'success');
    void loadAllowedEmails();
  };

  const removeAllowedEmail = async (item: AllowedEmailRecord) => {
    const res = await apiFetch<null>(`/api/v1/admin/allowed-emails?id=${item.id}`, {
      method: 'DELETE',
    });
    if (!res.success) {
      notify(res.message || 'Could not remove email.', 'error');
      return;
    }
    notify(`Removed ${item.email}.`, 'success');
    void loadAllowedEmails();
  };

  const handleSignOut = async (allDevices: boolean) => {
    setSigningOut(true);
    const res = await apiFetch<null>('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ allDevices }),
    });
    setSigningOut(false);
    if (!res.success) {
      notify(res.message || 'Sign out failed.', 'error');
      return;
    }
    router.push('/login');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={saveProfile}
          className="lg:col-span-7 bg-surface border border-outline rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-outline">
            <div>
              <h2 className="text-[16px] font-semibold text-on-surface">
                Profile & Preferences
              </h2>
              <p className="text-[12px] text-on-surface-variant">{user.email}</p>
            </div>
            <StatusBadge tone={isSuperAdmin ? 'lime' : 'neutral'}>
              {user.role.replaceAll('_', ' ')}
            </StatusBadge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-name" className="block text-[12px] font-semibold text-on-surface mb-1">
                Display Name
              </label>
              <input
                id="set-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
            <div>
              <label htmlFor="set-curr" className="block text-[12px] font-semibold text-on-surface mb-1">
                Default Currency
              </label>
              <select
                id="set-curr"
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="IDR">IDR (Indonesian Rupiah)</option>
                <option value="USD">USD (US Dollar)</option>
                <option value="SGD">SGD (Singapore Dollar)</option>
                <option value="EUR">EUR (Euro)</option>
                <option value="KRW">KRW (Korean Won)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-tz" className="block text-[12px] font-semibold text-on-surface mb-1">
                Timezone
              </label>
              <select
                id="set-tz"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="Asia/Jakarta">Asia/Jakarta (WIB, UTC+7)</option>
                <option value="Asia/Makassar">Asia/Makassar (WITA, UTC+8)</option>
                <option value="Asia/Jayapura">Asia/Jayapura (WIT, UTC+9)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+8)</option>
                <option value="Asia/Seoul">Asia/Seoul (KST, UTC+9)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label htmlFor="set-payday" className="block text-[12px] font-semibold text-on-surface mb-1">
                Payday Day (1 to 28)
              </label>
              <FormattedNumberInput
                id="set-payday"
                allowDecimal={false}
                value={paydayDay}
                onValueChange={(canonical) => setPaydayDay(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-outline flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void toggleTheme()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] border border-outline-strong bg-surface-container text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {theme === 'dark' ? 'light_mode' : 'dark_mode'}
              </span>
              Theme: {theme === 'dark' ? 'Dark' : 'Light'}
            </button>
            <button
              type="button"
              onClick={() => void toggleHideBalance()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] border border-outline-strong bg-surface-container text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {hideBalance ? 'visibility' : 'visibility_off'}
              </span>
              Balances: {hideBalance ? 'Hidden' : 'Visible'}
            </button>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {savingProfile ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>

        <section className="lg:col-span-5 bg-surface border border-outline rounded-2xl p-5 space-y-4">
          <h2 className="text-[16px] font-semibold text-on-surface">
            Workspaces ({user.workspaces.length})
          </h2>
          <ul className="divide-y divide-outline">
            {user.workspaces.map((ws) => {
              const active = ws.id === activeWorkspaceId;
              return (
                <li key={ws.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-on-surface truncate">{ws.name}</p>
                    <p className="text-[11px] text-on-surface-variant capitalize">
                      {ws.type} | {ws.defaultCurrency} | {ws.role.replaceAll('_', ' ')}
                    </p>
                  </div>
                  {active ? (
                    <StatusBadge tone="lime">Active</StatusBadge>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void switchWorkspace(ws.id)}
                      className="px-3 py-1.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] font-semibold text-on-surface hover:bg-surface-container-high"
                    >
                      Switch
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          <form onSubmit={createWorkspace} className="pt-3 border-t border-outline space-y-3">
            <p className="text-[12px] font-semibold text-on-surface">Create New Workspace</p>
            <input
              type="text"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              placeholder="Side Business"
              aria-label="New workspace name"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={wsType}
                onChange={(e) => setWsType(e.target.value as WorkspaceType)}
                aria-label="Workspace type"
                className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                <option value="personal">Personal</option>
                <option value="couple">Couple</option>
                <option value="business">Business</option>
              </select>
              <select
                value={wsCurrency}
                onChange={(e) => setWsCurrency(e.target.value)}
                aria-label="Workspace currency"
                className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                <option value="IDR">IDR</option>
                <option value="USD">USD</option>
                <option value="SGD">SGD</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={creatingWs}
              className="w-full py-2 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold hover:opacity-90"
            >
              {creatingWs ? 'Creating...' : 'Create Workspace'}
            </button>
          </form>
        </section>
      </div>

      <section className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-[16px] font-semibold text-on-surface">
            Reference Exchange Rates
          </h2>
          <p className="text-[12px] text-on-surface-variant">
            Used for consolidated multi-currency Net Worth and ticker display.
          </p>
        </div>
        {rates.length === 0 ? (
          <EmptyState
            icon="currency_exchange"
            title="No exchange rates configured"
            description="Reference FX rates will appear here once initialized."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[520px]">
              <thead>
                <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                  <th className="py-2.5 px-4">Pair</th>
                  <th className="py-2.5 px-4">Rate</th>
                  <th className="py-2.5 px-4">Updated</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {rates.map((r) => (
                  <tr key={r.pair}>
                    <td className="py-2.5 px-4 font-mono text-[13px] font-semibold text-on-surface">
                      {r.pair}
                    </td>
                    <td className="py-2.5 px-4">
                      <FormattedNumberInput
                        maxDecimals={6}
                        value={rateInputs[r.pair] ?? ''}
                        onValueChange={(canonical) =>
                          setRateInputs((prev) => ({ ...prev, [r.pair]: canonical }))
                        }
                        ariaLabel={`Rate for ${r.pair}`}
                        className="w-36 px-2.5 py-1.5 rounded-[8px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
                      />
                    </td>
                    <td className="py-2.5 px-4 text-[12px] text-on-surface-variant">
                      {formatShortDate(r.updatedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        disabled={savingRatePair === r.pair}
                        onClick={() => void updateRate(r.pair)}
                        className="px-3 py-1.5 rounded-[8px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
                      >
                        {savingRatePair === r.pair ? 'Saving...' : 'Update'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isSuperAdmin ? (
        <>
        <section className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">
              User Accounts & Role Approvals (Super Admin)
            </h2>
            <p className="text-[12px] text-on-surface-variant">
              Review pending Super Admin requests and monitor verified @DTL.Id accounts.
            </p>
          </div>
          {loadingAdmin ? (
            <LoadingSkeleton rows={2} height="h-10" />
          ) : adminUsers.length === 0 ? (
            <EmptyState
              icon="group"
              title="No accounts found"
              description="Registered user accounts will appear here."
            />
          ) : (
            <ul className="divide-y divide-outline border border-outline rounded-xl">
              {adminUsers.map((u) => (
                <li
                  key={u.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[13px] font-semibold text-on-surface truncate">
                        {u.name}
                      </p>
                      <StatusBadge tone={u.role === 'super_admin' ? 'lime' : 'neutral'}>
                        {u.role.replaceAll('_', ' ')}
                      </StatusBadge>
                      {u.roleApprovalStatus === 'pending' ? (
                        <StatusBadge tone="warning">Pending Super Admin</StatusBadge>
                      ) : null}
                      {!u.emailVerified ? (
                        <StatusBadge tone="expense">Unverified</StatusBadge>
                      ) : null}
                    </div>
                    <p className="text-[12px] text-on-surface-variant truncate mt-0.5">
                      {u.username ? `${u.username} | ` : ''}{u.email}
                      {u.phone ? ` | ${u.phone}` : ''}
                    </p>
                  </div>
                  {u.roleApprovalStatus === 'pending' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={decidingUserId === u.id}
                        onClick={() => void handleRoleDecision(u.id, 'approve_super_admin')}
                        className="px-3 py-1.5 rounded-[8px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={decidingUserId === u.id}
                        onClick={() => void handleRoleDecision(u.id, 'reject_super_admin')}
                        className="px-3 py-1.5 rounded-[8px] border border-outline bg-surface-container text-[12px] font-medium text-expense hover:bg-expense-bg"
                      >
                        Decline
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">
              Allowed Emails Allowlist (Super Admin)
            </h2>
            <p className="text-[12px] text-on-surface-variant">
              Pre-authorize invited email addresses and optional Super Admin privileges.
            </p>
          </div>
          <form onSubmit={addAllowedEmail} className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="teammate@dtlone.app"
              aria-label="Invite email address"
              className="flex-1 px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              required
            />
            <select
              value={newInviteRole}
              onChange={(e) => setNewInviteRole(e.target.value as 'admin' | 'super_admin')}
              aria-label="Invited role"
              className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            >
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
            <button
              type="submit"
              disabled={addingEmail}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 shrink-0"
            >
              {addingEmail ? 'Adding...' : 'Add Email'}
            </button>
          </form>

          {loadingAdmin ? (
            <LoadingSkeleton rows={2} height="h-10" />
          ) : adminError ? (
            <ErrorState message={adminError} onRetry={loadAllowedEmails} />
          ) : allowedEmails.length === 0 ? (
            <EmptyState
              icon="mail"
              title="Allowlist is empty"
              description="Add invited emails above to grant access."
            />
          ) : (
            <ul className="divide-y divide-outline border border-outline rounded-xl">
              {allowedEmails.map((item) => (
                <li
                  key={item.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-on-surface truncate">
                      {item.email}
                    </p>
                    <p className="text-[11px] text-on-surface-variant">
                      {item.invitationStatus} | {item.invitedRole || 'admin'} | Added {formatShortDate(item.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeAllowedEmail(item)}
                    aria-label={`Remove ${item.email}`}
                    className="px-3 py-1 rounded-[8px] border border-outline bg-surface-container text-[12px] font-medium text-expense hover:bg-expense-bg"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        </>
      ) : null}

      <section className="bg-surface border border-outline rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[16px] font-semibold text-on-surface">Session Security</h2>
          <p className="text-[12px] text-on-surface-variant">
            End your current session or revoke all active sessions across devices.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut(false)}
            className="px-4 py-2 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high"
          >
            Sign out
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut(true)}
            className="px-4 py-2 rounded-[10px] bg-expense-bg border border-expense/30 text-expense text-[13px] font-semibold hover:opacity-90"
          >
            Sign out all devices
          </button>
        </div>
      </section>
    </div>
  );
}
