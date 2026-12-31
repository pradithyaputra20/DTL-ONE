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
import { checkPasswordStrength } from '@/lib/auth/accountValidation';
import { isAdminOnlyRole, isSuperAdminRole } from '@/lib/auth/roles';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { formatShortDate } from '@/lib/formatters/client';
import type { AppLanguage } from '@/lib/i18n/translations';
import type { ExchangeRateRecord, SessionUser, WorkspaceType } from '@/types/finance';

interface AllowedEmailRecord {
  id: number;
  email: string;
  invitationStatus: string;
  invitedRole?: string;
  authCode?: string | null;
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
    language,
    setLanguage,
    t,
    theme,
    toggleTheme,
    hideBalance,
    toggleHideBalance,
    exchangeRates,
    refreshShell,
    notify,
  } = useAppContext();

  const isSuperAdmin = isSuperAdminRole(user.role);
  const isAdminOnly = isAdminOnlyRole(user.role);

  const [name, setName] = useState(user.name);
  const [defaultCurrency, setDefaultCurrency] = useState(user.defaultCurrency);
  const [timezone, setTimezone] = useState(user.timezone);
  const [paydayDay, setPaydayDay] = useState(String(user.paydayDay || 25));
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showOldPw, setShowOldPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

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
  const [copiedCodeId, setCopiedCodeId] = useState<number | null>(null);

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

  const pwChecks = checkPasswordStrength(newPassword);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Display name is required.', 'error');
      return;
    }
    setSavingProfile(true);
    const payload = isAdminOnly
      ? { name: name.trim(), timezone, language }
      : {
          name: name.trim(),
          defaultCurrency,
          timezone,
          language,
          paydayDay: Math.min(28, Math.max(1, Number(paydayDay) || 25)),
        };
    const res = await apiFetch<SessionUser>('/api/v1/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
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
        timezone,
        language,
        ...(!isAdminOnly
          ? {
              defaultCurrency,
              paydayDay: Math.min(28, Math.max(1, Number(paydayDay) || 25)),
            }
          : {}),
      });
    }
    notify('Profile preferences saved.', 'success');
    void refreshShell();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    if (!oldPassword || !newPassword || !confirmNewPassword) {
      setPwError('All password fields are required.');
      return;
    }
    if (!pwChecks.allValid) {
      setPwError('New password must be at least 8 characters with 1 uppercase letter and 1 number.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }

    setChangingPw(true);
    const res = await apiFetch<{ updated: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ oldPassword, newPassword, confirmNewPassword }),
    });
    setChangingPw(false);

    if (!res.success) {
      setPwError(res.message || 'Could not update password.');
      return;
    }

    setOldPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    notify(res.message || 'Password updated successfully.', 'success');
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
      body: JSON.stringify({ pair, rate: val, rateDisplay: val, rateMicros: Math.round(val * 1_000_000) }),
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
    notify(
      res.data?.authCode
        ? `Added ${cleaned} (Auth Code: ${res.data.authCode})`
        : `Added ${cleaned} to allowlist.`,
      'success'
    );
    void loadAllowedEmails();
  };

  const copyAuthCode = async (item: AllowedEmailRecord) => {
    if (!item.authCode) return;
    try {
      await navigator.clipboard.writeText(item.authCode);
      setCopiedCodeId(item.id);
      notify(`Copied ${item.authCode}`, 'success');
      window.setTimeout(() => setCopiedCodeId(null), 1800);
    } catch {
      notify(item.authCode, 'info');
    }
  };

  const handleRoleDecision = async (
    targetUserId: number,
    decision: 'approve_admin' | 'reject_admin' | 'approve_super_admin' | 'reject_super_admin'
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
                {t('settings.profileTitle')}
              </h2>
              <p className="text-[12px] text-on-surface-variant">
                {user.username ? `${user.username} | ` : ''}{user.email}
              </p>
            </div>
            <StatusBadge tone={isSuperAdmin ? 'lime' : 'neutral'}>
              {user.role.replaceAll('_', ' ')}
            </StatusBadge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-name" className="block text-[12px] font-semibold text-on-surface mb-1">
                {t('settings.displayName')}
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
              <label htmlFor="set-lang" className="block text-[12px] font-semibold text-on-surface mb-1">
                {t('settings.language')}
              </label>
              <select
                id="set-lang"
                value={language}
                onChange={(e) => void setLanguage(e.target.value === 'id' ? 'id' : 'en' as AppLanguage)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="en">English</option>
                <option value="id">Bahasa Indonesia</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-tz" className="block text-[12px] font-semibold text-on-surface mb-1">
                {t('settings.timezone')}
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

            {!isAdminOnly ? (
              <div>
                <label htmlFor="set-curr" className="block text-[12px] font-semibold text-on-surface mb-1">
                  {t('settings.defaultCurrency')}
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
            ) : null}
          </div>

          {!isAdminOnly ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="set-payday" className="block text-[12px] font-semibold text-on-surface mb-1">
                  {t('settings.paydayDay')}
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
          ) : null}

          <div className="pt-2 border-t border-outline flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void toggleTheme()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] border border-outline-strong bg-surface-container text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {theme === 'dark' ? 'light_mode' : 'dark_mode'}
              </span>
              {t('settings.theme')}: {theme === 'dark' ? t('common.dark') : t('common.light')}
            </button>
            {!isAdminOnly ? (
              <button
                type="button"
                onClick={() => void toggleHideBalance()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] border border-outline-strong bg-surface-container text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {hideBalance ? 'visibility' : 'visibility_off'}
                </span>
                {t('settings.balances')}: {hideBalance ? t('common.hidden') : t('common.visible')}
              </button>
            ) : null}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {savingProfile ? t('common.saving') : t('settings.savePreferences')}
            </button>
          </div>
        </form>

        <section className="lg:col-span-5 bg-surface border border-outline rounded-2xl p-5 space-y-4">
          <h2 className="text-[16px] font-semibold text-on-surface">
            {isAdminOnly
              ? t('settings.sharedWorkspaceTitle')
              : `${t('settings.workspacesTitle')} (${user.workspaces.length})`}
          </h2>
          {isAdminOnly ? (
            <p className="text-[12px] text-on-surface-variant leading-relaxed">
              {t('settings.sharedWorkspaceDesc')}
            </p>
          ) : null}
          <ul className="divide-y divide-outline">
            {user.workspaces.map((ws) => {
              const active = ws.id === activeWorkspaceId;
              return (
                <li key={ws.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-on-surface truncate">{ws.name}</p>
                    <p className="text-[11px] text-on-surface-variant capitalize">
                      {ws.type}{!isAdminOnly ? ` | ${ws.defaultCurrency}` : ''} | {ws.role.replaceAll('_', ' ')}
                    </p>
                  </div>
                  {active ? (
                    <StatusBadge tone="lime">{t('common.active')}</StatusBadge>
                  ) : !isAdminOnly ? (
                    <button
                      type="button"
                      onClick={() => void switchWorkspace(ws.id)}
                      className="px-3 py-1.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] font-semibold text-on-surface hover:bg-surface-container-high"
                    >
                      {t('common.switch')}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {!isAdminOnly ? (
            <form onSubmit={createWorkspace} className="pt-3 border-t border-outline space-y-3">
              <p className="text-[12px] font-semibold text-on-surface">{t('settings.createWorkspace')}</p>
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
                {creatingWs ? t('common.saving') : t('settings.createWorkspaceBtn')}
              </button>
            </form>
          ) : null}
        </section>
      </div>

      {/* Change Password Card (available to both Admin & Super Admin) */}
      <form
        onSubmit={handleChangePassword}
        className="bg-surface border border-outline rounded-2xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-[16px] font-semibold text-on-surface">
            {t('settings.changePasswordTitle')}
          </h2>
          <p className="text-[12px] text-on-surface-variant">
            {t('settings.changePasswordDesc')}
          </p>
        </div>

        {pwError ? (
          <div role="alert" className="rounded-[10px] bg-expense-bg border border-expense/30 px-3.5 py-2.5 text-[13px] text-on-surface">
            {pwError}
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pw-old" className="text-[12px] font-semibold text-on-surface">
              {t('settings.oldPassword')}
            </label>
            <div className="relative flex items-center">
              <input
                id="pw-old"
                type={showOldPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 pl-3 pr-10 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
              <button
                type="button"
                onClick={() => setShowOldPw((v) => !v)}
                aria-label={showOldPw ? 'Hide old password' : 'Show old password'}
                className="absolute right-2 w-7 h-7 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  {showOldPw ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pw-new" className="text-[12px] font-semibold text-on-surface">
              {t('settings.newPassword')}
            </label>
            <div className="relative flex items-center">
              <input
                id="pw-new"
                type={showNewPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 pl-3 pr-10 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                className="absolute right-2 w-7 h-7 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  {showNewPw ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pw-confirm" className="text-[12px] font-semibold text-on-surface">
              {t('settings.confirmNewPassword')}
            </label>
            <div className="relative flex items-center">
              <input
                id="pw-confirm"
                type={showConfirmPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 pl-3 pr-10 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPw((v) => !v)}
                aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-2 w-7 h-7 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  {showConfirmPw ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
            <span className={pwChecks.minLength ? 'text-income font-medium' : 'text-on-surface-variant'}>
              {pwChecks.minLength ? '✓' : '•'} Min 8 chars
            </span>
            <span className={pwChecks.hasUppercase ? 'text-income font-medium' : 'text-on-surface-variant'}>
              {pwChecks.hasUppercase ? '✓' : '•'} 1 uppercase
            </span>
            <span className={pwChecks.hasNumber ? 'text-income font-medium' : 'text-on-surface-variant'}>
              {pwChecks.hasNumber ? '✓' : '•'} 1 number
            </span>
            {confirmNewPassword ? (
              <span className={newPassword === confirmNewPassword ? 'text-income font-medium' : 'text-expense font-medium'}>
                {newPassword === confirmNewPassword ? '✓ Match' : '✕ Not matching'}
              </span>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={changingPw}
            className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
          >
            {changingPw ? t('common.saving') : t('settings.updatePassword')}
          </button>
        </div>
      </form>

      {!isAdminOnly ? (
        <section className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">
              {t('settings.fxTitle')}
            </h2>
            <p className="text-[12px] text-on-surface-variant">
              {t('settings.fxDesc')}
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
                          {savingRatePair === r.pair ? t('common.saving') : 'Update'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {isSuperAdmin ? (
        <>
          <section className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-[16px] font-semibold text-on-surface">
                {t('settings.approvalsTitle')}
              </h2>
              <p className="text-[12px] text-on-surface-variant">
                {t('settings.approvalsDesc')}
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
                {adminUsers.map((u) => {
                  const isPendingSa = u.roleApprovalStatus === 'pending' && u.requestedRole === 'super_admin';
                  const isPendingAdmin = u.roleApprovalStatus === 'pending' && u.requestedRole !== 'super_admin';
                  return (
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
                          {isPendingSa ? (
                            <StatusBadge tone="warning">Pending Super Admin</StatusBadge>
                          ) : isPendingAdmin ? (
                            <StatusBadge tone="warning">Pending Admin Auth</StatusBadge>
                          ) : u.roleApprovalStatus === 'rejected' ? (
                            <StatusBadge tone="expense">Declined</StatusBadge>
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
                      {isPendingSa ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={decidingUserId === u.id}
                            onClick={() => void handleRoleDecision(u.id, 'approve_super_admin')}
                            className="px-3 py-1.5 rounded-[8px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
                          >
                            {t('settings.approveSuperAdmin')}
                          </button>
                          <button
                            type="button"
                            disabled={decidingUserId === u.id}
                            onClick={() => void handleRoleDecision(u.id, 'reject_super_admin')}
                            className="px-3 py-1.5 rounded-[8px] border border-outline bg-surface-container text-[12px] font-medium text-expense hover:bg-expense-bg"
                          >
                            {t('settings.decline')}
                          </button>
                        </div>
                      ) : isPendingAdmin ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={decidingUserId === u.id}
                            onClick={() => void handleRoleDecision(u.id, 'approve_admin')}
                            className="px-3 py-1.5 rounded-[8px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
                          >
                            {t('settings.approveAdmin')}
                          </button>
                          <button
                            type="button"
                            disabled={decidingUserId === u.id}
                            onClick={() => void handleRoleDecision(u.id, 'reject_admin')}
                            className="px-3 py-1.5 rounded-[8px] border border-outline bg-surface-container text-[12px] font-medium text-expense hover:bg-expense-bg"
                          >
                            {t('settings.decline')}
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-[16px] font-semibold text-on-surface">
                {t('settings.allowlistTitle')}
              </h2>
              <p className="text-[12px] text-on-surface-variant">
                {t('settings.allowlistDesc')}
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
                <option value="admin">Admin (Maintenance)</option>
                <option value="super_admin">Super Admin</option>
              </select>
              <button
                type="submit"
                disabled={addingEmail}
                className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 shrink-0"
              >
                {addingEmail ? t('common.saving') : t('settings.addEmail')}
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
                description="Add invited emails above to generate authorization codes."
              />
            ) : (
              <ul className="divide-y divide-outline border border-outline rounded-xl">
                {allowedEmails.map((item) => (
                  <li
                    key={item.id}
                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-on-surface truncate">
                        {item.email}
                      </p>
                      <p className="text-[11px] text-on-surface-variant">
                        {item.invitationStatus} | {item.invitedRole || 'admin'} | Added {formatShortDate(item.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {item.authCode ? (
                        <button
                          type="button"
                          onClick={() => void copyAuthCode(item)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border border-outline-strong bg-surface-container text-[12px] font-mono font-semibold text-on-surface hover:bg-surface-container-high"
                        >
                          <span>{item.authCode}</span>
                          <span className="text-[11px] font-sans text-on-surface-variant">
                            {copiedCodeId === item.id ? t('common.copied') : t('common.copy')}
                          </span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void removeAllowedEmail(item)}
                        aria-label={`Remove ${item.email}`}
                        className="px-3 py-1 rounded-[8px] border border-outline bg-surface-container text-[12px] font-medium text-expense hover:bg-expense-bg"
                      >
                        {t('common.delete')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      <section className="bg-surface border border-outline rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[16px] font-semibold text-on-surface">{t('settings.sessionSecurityTitle')}</h2>
          <p className="text-[12px] text-on-surface-variant">
            {t('settings.sessionSecurityDesc')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut(false)}
            className="px-4 py-2 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high"
          >
            {t('settings.signOut')}
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut(true)}
            className="px-4 py-2 rounded-[10px] bg-expense-bg border border-expense/30 text-expense text-[13px] font-semibold hover:opacity-90"
          >
            {t('settings.signOutAll')}
          </button>
        </div>
      </section>
    </div>
  );
}
