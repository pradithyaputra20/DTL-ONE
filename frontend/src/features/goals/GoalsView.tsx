'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { formatMoney, formatShortDate } from '@/lib/formatters/client';
import type { GoalRecord, WalletRecord } from '@/types/finance';

function extractList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && key in data) {
    const val = (data as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val as T[];
  }
  return [];
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function GoalsView() {
  const {
    hideBalance,
    user,
    dataVersion,
    bumpDataVersion,
    refreshShell,
    notify,
  } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [goals, setGoals] = useState<GoalRecord[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalRecord | null>(null);
  const [gName, setGName] = useState('');
  const [gType, setGType] = useState<'savings' | 'emergency_fund'>('savings');
  const [gTarget, setGTarget] = useState('');
  const [gCurrent, setGCurrent] = useState('0');
  const [gDate, setGDate] = useState('');
  const [gSaving, setGSaving] = useState(false);
  const [gError, setGError] = useState<string | null>(null);

  const [fundGoal, setFundGoal] = useState<GoalRecord | null>(null);
  const [fundDirection, setFundDirection] = useState<'deposit' | 'withdraw'>('deposit');
  const [fundWalletId, setFundWalletId] = useState<string>('');
  const [fundAmount, setFundAmount] = useState('');
  const [fundDate, setFundDate] = useState(getTodayIso());
  const [fundNotes, setFundNotes] = useState('');
  const [fundSaving, setFundSaving] = useState(false);
  const [fundError, setFundError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [gRes, wRes] = await Promise.all([
      apiFetch<GoalRecord[] | { goals: GoalRecord[] }>('/api/v1/goals'),
      apiFetch<WalletRecord[] | { wallets: WalletRecord[] }>('/api/v1/wallets'),
    ]);
    if (!gRes.success) {
      setError(gRes.message || 'Failed to load goals');
      setLoading(false);
      return;
    }
    setGoals(extractList<GoalRecord>(gRes.data, 'goals'));
    const wList = wRes.success ? extractList<WalletRecord>(wRes.data, 'wallets') : [];
    setWallets(wList);
    if (wList.length > 0 && !fundWalletId) {
      setFundWalletId(String(wList[0].id));
    }
    setLoading(false);
  }, [fundWalletId]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const visibleGoals = useMemo(
    () => (showArchived ? goals : goals.filter((g) => g.status !== 'archived')),
    [goals, showArchived]
  );

  const summary = useMemo(() => {
    const active = goals.filter((g) => g.status !== 'archived');
    const saved = active.reduce((sum, g) => sum + g.currentAmountMinor, 0);
    const target = active.reduce((sum, g) => sum + g.targetAmountMinor, 0);
    const emergencySaved = active
      .filter((g) => g.goalType === 'emergency_fund')
      .reduce((sum, g) => sum + g.currentAmountMinor, 0);
    return {
      activeCount: active.length,
      saved,
      target,
      pct: target > 0 ? Math.round((saved / target) * 100) : 0,
      emergencySaved,
    };
  }, [goals]);

  const openCreateGoal = () => {
    setEditingGoal(null);
    setGName('');
    setGType('savings');
    setGTarget('');
    setGCurrent('0');
    setGDate('');
    setGError(null);
    setGoalModalOpen(true);
  };

  const openEditGoal = (goal: GoalRecord) => {
    setEditingGoal(goal);
    setGName(goal.name);
    setGType(goal.goalType);
    setGTarget(String(goal.targetAmountMinor / 100));
    setGCurrent(String(goal.currentAmountMinor / 100));
    setGDate(goal.targetDate ? goal.targetDate.slice(0, 10) : '');
    setGError(null);
    setGoalModalOpen(true);
  };

  const saveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetNum = Number(gTarget.replaceAll(',', '').trim());
    const currentNum = Number(gCurrent.replaceAll(',', '').trim() || '0');
    if (!gName.trim()) {
      setGError('Goal name is required.');
      return;
    }
    if (!Number.isFinite(targetNum) || targetNum <= 0) {
      setGError('Target amount must be positive.');
      return;
    }
    setGSaving(true);
    setGError(null);
    const payload = {
      name: gName.trim(),
      goalType: gType,
      targetAmountMinor: Math.round(targetNum * 100),
      currentAmountMinor: Math.max(0, Math.round(currentNum * 100)),
      currencyCode: currency,
      targetDate: gDate || null,
    };
    const res = editingGoal
      ? await apiFetch<GoalRecord>(`/api/v1/goals/${editingGoal.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch<GoalRecord>('/api/v1/goals', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
    setGSaving(false);
    if (!res.success) {
      setGError(res.message || 'Could not save goal.');
      return;
    }
    setGoalModalOpen(false);
    notify(editingGoal ? 'Goal updated.' : 'Goal created.', 'success');
    bumpDataVersion();
  };

  const toggleArchive = async (goal: GoalRecord) => {
    const nextStatus = goal.status === 'archived' ? 'active' : 'archived';
    const res = await apiFetch<GoalRecord>(`/api/v1/goals/${goal.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    if (!res.success) {
      notify(res.message || 'Could not update goal status.', 'error');
      return;
    }
    notify(nextStatus === 'archived' ? 'Goal archived.' : 'Goal restored.', 'success');
    bumpDataVersion();
  };

  const openContribute = (goal: GoalRecord, direction: 'deposit' | 'withdraw') => {
    setFundGoal(goal);
    setFundDirection(direction);
    setFundWalletId(wallets[0] ? String(wallets[0].id) : '');
    setFundAmount('');
    setFundDate(getTodayIso());
    setFundNotes('');
    setFundError(null);
  };

  const submitContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fundGoal) return;
    const amtNum = Number(fundAmount.replaceAll(',', '').trim());
    if (!fundWalletId) {
      setFundError('Select a wallet to link this movement.');
      return;
    }
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setFundError('Enter a valid positive amount.');
      return;
    }
    if (fundDirection === 'withdraw' && Math.round(amtNum * 100) > fundGoal.currentAmountMinor) {
      setFundError('Withdrawal amount exceeds current saved balance.');
      return;
    }
    setFundSaving(true);
    setFundError(null);
    const res = await apiFetch<GoalRecord>(`/api/v1/goals/${fundGoal.id}/contribute`, {
      method: 'POST',
      body: JSON.stringify({
        walletId: Number(fundWalletId),
        amountMinor: Math.round(amtNum * 100),
        direction: fundDirection,
        contributionDate: fundDate,
        notes: fundNotes.trim() || null,
      }),
    });
    setFundSaving(false);
    if (!res.success) {
      setFundError(res.message || 'Could not record movement.');
      return;
    }
    setFundGoal(null);
    notify(
      fundDirection === 'deposit' ? 'Contribution added and wallet updated.' : 'Withdrawal recorded and wallet updated.',
      'success'
    );
    bumpDataVersion();
    void refreshShell();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <label className="inline-flex items-center gap-2 text-[13px] font-medium text-on-surface-variant">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="rounded border-outline-strong"
          />
          Show archived goals
        </label>
        <button
          type="button"
          onClick={openCreateGoal}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          New Goal
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-24" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-5">
              <p className="text-[12px] text-dtl-muted-nav">Total Saved</p>
              <p className="mt-2 text-[24px] font-bold tabular-nums">
                {formatMoney(summary.saved, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-dtl-muted-nav tabular-nums">
                {summary.pct}% of combined targets
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Total Target</p>
              <p className="mt-2 text-[24px] font-bold text-on-surface tabular-nums">
                {formatMoney(summary.target, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">Active goals combined</p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Emergency Fund</p>
              <p className="mt-2 text-[24px] font-bold text-income tabular-nums">
                {formatMoney(summary.emergencySaved, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">Dedicated reserve</p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Active Goals</p>
              <p className="mt-2 text-[24px] font-bold text-on-surface tabular-nums">
                {summary.activeCount}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">Tracking in workspace</p>
            </div>
          </div>

          {visibleGoals.length === 0 ? (
            <EmptyState
              icon="flag"
              title="No savings goals yet"
              description="Create a savings goal or emergency fund and contribute directly from your wallets."
              actionLabel="New Goal"
              onAction={openCreateGoal}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleGoals.map((goal) => {
                const pct = Math.min(100, Math.max(0, goal.percentage));
                const remaining = Math.max(0, goal.targetAmountMinor - goal.currentAmountMinor);
                return (
                  <article
                    key={goal.id}
                    className={`bg-surface border border-outline rounded-2xl p-5 flex flex-col gap-4 ${
                      goal.status === 'archived' ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            goal.goalType === 'emergency_fund'
                              ? 'bg-income-bg text-income'
                              : 'bg-surface-container-high text-on-surface'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                            {goal.goalType === 'emergency_fund' ? 'health_and_safety' : 'savings'}
                          </span>
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[16px] font-semibold text-on-surface truncate">
                              {goal.name}
                            </h3>
                            <StatusBadge
                              tone={
                                goal.status === 'completed'
                                  ? 'income'
                                  : goal.status === 'archived'
                                    ? 'neutral'
                                    : goal.goalType === 'emergency_fund'
                                      ? 'lime'
                                      : 'warning'
                              }
                            >
                              {goal.status === 'completed'
                                ? 'Completed'
                                : goal.status === 'archived'
                                  ? 'Archived'
                                  : goal.goalType === 'emergency_fund'
                                    ? 'Emergency'
                                    : 'Active'}
                            </StatusBadge>
                          </div>
                          <p className="text-[12px] text-on-surface-variant mt-0.5">
                            {goal.targetDate
                              ? `Target date: ${formatShortDate(goal.targetDate)}`
                              : 'No target date'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditGoal(goal)}
                          aria-label={`Edit ${goal.name}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleArchive(goal)}
                          aria-label={goal.status === 'archived' ? `Restore ${goal.name}` : `Archive ${goal.name}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface-variant"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            {goal.status === 'archived' ? 'unarchive' : 'archive'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[20px] font-bold text-on-surface tabular-nums">
                          {formatMoney(goal.currentAmountMinor, goal.currencyCode, {
                            hidden: hideBalance,
                          })}
                        </p>
                        <p className="text-[13px] font-semibold text-on-surface-variant tabular-nums">
                          {Math.round(goal.percentage)}%
                        </p>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            goal.percentage >= 100 ? 'bg-income' : 'bg-secondary'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-on-surface-variant tabular-nums">
                        <span>
                          Target: {formatMoney(goal.targetAmountMinor, goal.currencyCode, { hidden: hideBalance })}
                        </span>
                        <span>
                          Remaining: {formatMoney(remaining, goal.currencyCode, { hidden: hideBalance })}
                        </span>
                      </div>
                    </div>

                    {goal.status !== 'archived' ? (
                      <div className="flex gap-2 pt-2 border-t border-outline">
                        <button
                          type="button"
                          onClick={() => openContribute(goal, 'deposit')}
                          className="flex-1 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
                        >
                          Contribute
                        </button>
                        <button
                          type="button"
                          onClick={() => openContribute(goal, 'withdraw')}
                          className="flex-1 py-2 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high"
                        >
                          Withdraw
                        </button>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <Modal
        open={goalModalOpen}
        title={editingGoal ? 'Edit Goal' : 'Create Goal'}
        onClose={() => setGoalModalOpen(false)}
      >
        <form onSubmit={saveGoal} className="space-y-4">
          {gError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {gError}
            </p>
          ) : null}
          <div>
            <label htmlFor="goal-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Goal Name
            </label>
            <input
              id="goal-name"
              type="text"
              value={gName}
              onChange={(e) => setGName(e.target.value)}
              placeholder="Emergency Fund 6 Months"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="goal-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                Goal Type
              </label>
              <select
                id="goal-type"
                value={gType}
                onChange={(e) => setGType(e.target.value as 'savings' | 'emergency_fund')}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="savings">Savings Goal</option>
                <option value="emergency_fund">Emergency Fund</option>
              </select>
            </div>
            <div>
              <label htmlFor="goal-date" className="block text-[12px] font-semibold text-on-surface mb-1">
                Target Date
              </label>
              <input
                id="goal-date"
                type="date"
                value={gDate}
                onChange={(e) => setGDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="goal-target" className="block text-[12px] font-semibold text-on-surface mb-1">
                Target Amount ({currency})
              </label>
              <FormattedNumberInput
                id="goal-target"
                padDecimals={2}
                maxDecimals={2}
                value={gTarget}
                onValueChange={(canonical) => setGTarget(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="goal-current" className="block text-[12px] font-semibold text-on-surface mb-1">
                Current Saved ({currency})
              </label>
              <FormattedNumberInput
                id="goal-current"
                padDecimals={2}
                maxDecimals={2}
                value={gCurrent}
                onValueChange={(canonical) => setGCurrent(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGoalModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={gSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {gSaving ? 'Saving...' : editingGoal ? 'Save Changes' : 'Create Goal'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(fundGoal)}
        title={
          fundGoal
            ? `${fundDirection === 'deposit' ? 'Contribute to' : 'Withdraw from'} ${fundGoal.name}`
            : 'Goal Movement'
        }
        onClose={() => setFundGoal(null)}
      >
        <form onSubmit={submitContribution} className="space-y-4">
          {fundError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {fundError}
            </p>
          ) : null}
          <div>
            <label htmlFor="fund-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
              {fundDirection === 'deposit' ? 'Source Wallet' : 'Destination Wallet'}
            </label>
            <select
              id="fund-wallet"
              value={fundWalletId}
              onChange={(e) => setFundWalletId(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMoney(w.currentBalanceMinor, w.currencyCode)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="fund-amount" className="block text-[12px] font-semibold text-on-surface mb-1">
                Amount ({fundGoal?.currencyCode || currency})
              </label>
              <FormattedNumberInput
                id="fund-amount"
                padDecimals={2}
                maxDecimals={2}
                value={fundAmount}
                onValueChange={(canonical) => setFundAmount(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="fund-date" className="block text-[12px] font-semibold text-on-surface mb-1">
                Date
              </label>
              <input
                id="fund-date"
                type="date"
                value={fundDate}
                onChange={(e) => setFundDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="fund-notes" className="block text-[12px] font-semibold text-on-surface mb-1">
              Notes (optional)
            </label>
            <input
              id="fund-notes"
              type="text"
              value={fundNotes}
              onChange={(e) => setFundNotes(e.target.value)}
              placeholder="Monthly reserve allocation"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFundGoal(null)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={fundSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {fundSaving
                ? 'Processing...'
                : fundDirection === 'deposit'
                  ? 'Confirm Contribution'
                  : 'Confirm Withdrawal'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
