'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import { IconPicker } from '@/components/categories/IconPicker';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatMonthLabel, formatShortDate } from '@/lib/formatters/client';
import type { BudgetRecord, CategoryRecord } from '@/types/finance';

type TabKey = 'budgets' | 'categories';
type BudgetType = BudgetRecord['budgetType'];
type CategoryKind = CategoryRecord['kind'];

const CATEGORY_COLORS = [
  '#1B1E17',
  '#246A37',
  '#B93232',
  '#855C18',
  '#3B5998',
  '#595954',
  '#4A6B2F',
  '#6E4C1E',
];

function extractList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && key in data) {
    const val = (data as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val as T[];
  }
  return [];
}

function getMonthBounds(monthKey: string): { startDate: string; endDate: string } {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) {
    const now = new Date();
    const cy = now.getFullYear();
    const cm = now.getMonth() + 1;
    const ld = new Date(Date.UTC(cy, cm, 0)).getUTCDate();
    return {
      startDate: `${cy}-${String(cm).padStart(2, '0')}-01`,
      endDate: `${cy}-${String(cm).padStart(2, '0')}-${String(ld).padStart(2, '0')}`,
    };
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    startDate: `${y}-${String(m).padStart(2, '0')}-01`,
    endDate: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function statusMeta(status: BudgetRecord['status']): {
  label: string;
  tone: 'income' | 'warning' | 'expense' | 'neutral';
  barColor: string;
} {
  switch (status) {
    case 'on_track':
      return { label: 'On Track', tone: 'income', barColor: 'bg-income' };
    case 'needs_attention':
      return { label: 'Needs Attention', tone: 'warning', barColor: 'bg-warning' };
    case 'over_budget':
      return { label: 'Over Budget', tone: 'expense', barColor: 'bg-expense' };
    default:
      return { label: 'No Limit', tone: 'neutral', barColor: 'bg-outline-strong' };
  }
}

export function BudgetView() {
  const { periodMonth, hideBalance, user, dataVersion, bumpDataVersion, notify } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [tab, setTab] = useState<TabKey>('budgets');
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetRecord | null>(null);
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [budgetFormError, setBudgetFormError] = useState<string | null>(null);
  const [bName, setBName] = useState('');
  const [bType, setBType] = useState<BudgetType>('monthly');
  const [bStart, setBStart] = useState('');
  const [bEnd, setBEnd] = useState('');
  const [bLimit, setBLimit] = useState('');
  const [bThreshold, setBThreshold] = useState('80');
  const [bCatLimits, setBCatLimits] = useState<Record<number, string>>({});

  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<CategoryRecord | null>(null);
  const [catSaving, setCatSaving] = useState(false);
  const [catFormError, setCatFormError] = useState<string | null>(null);
  const [cName, setCName] = useState('');
  const [cType, setCType] = useState<'income' | 'expense'>('expense');
  const [cKind, setCKind] = useState<CategoryKind>('need');
  const [cIcon, setCIcon] = useState('utensils');
  const [cParentId, setCParentId] = useState('');
  const [cColor, setCColor] = useState('#1B1E17');
  const [cFav, setCFav] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [bRes, cRes] = await Promise.all([
      apiFetch<BudgetRecord[] | { budgets: BudgetRecord[] }>(
        `/api/v1/budgets?month=${encodeURIComponent(periodMonth)}`
      ),
      apiFetch<CategoryRecord[] | { categories: CategoryRecord[] }>('/api/v1/categories'),
    ]);
    if (!bRes.success) {
      setError(bRes.message || 'Failed to load budgets');
      setLoading(false);
      return;
    }
    if (!cRes.success) {
      setError(cRes.message || 'Failed to load categories');
      setLoading(false);
      return;
    }
    setBudgets(extractList<BudgetRecord>(bRes.data, 'budgets'));
    setCategories(extractList<CategoryRecord>(cRes.data, 'categories'));
    setLoading(false);
  }, [periodMonth]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const summary = useMemo(() => {
    const totalLimitMinor = budgets.reduce((sum, b) => sum + b.totalLimitMinor, 0);
    const totalSpentMinor = budgets.reduce((sum, b) => sum + b.spentMinor, 0);
    const remainingMinor = Math.max(0, totalLimitMinor - totalSpentMinor);
    const safePerDayMinor = budgets.reduce((sum, b) => sum + b.safePerDayMinor, 0);
    return { totalLimitMinor, totalSpentMinor, remainingMinor, safePerDayMinor };
  }, [budgets]);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );
  const incomeCategories = useMemo(
    () => categories.filter((c) => c.type === 'income'),
    [categories]
  );

  const openCreateBudget = () => {
    const bounds = getMonthBounds(periodMonth);
    setEditingBudget(null);
    setBName(`${formatMonthLabel(periodMonth)} Budget`);
    setBType('monthly');
    setBStart(bounds.startDate);
    setBEnd(bounds.endDate);
    setBLimit('');
    setBThreshold('80');
    setBCatLimits({});
    setBudgetFormError(null);
    setBudgetModalOpen(true);
  };

  const openEditBudget = (budget: BudgetRecord) => {
    setEditingBudget(budget);
    setBName(budget.name);
    setBType(budget.budgetType);
    setBStart(budget.startDate);
    setBEnd(budget.endDate);
    setBLimit(String(budget.totalLimitMinor / 100));
    setBThreshold(String(budget.alertThreshold));
    const map: Record<number, string> = {};
    for (const cat of budget.categories) {
      map[cat.categoryId] = String(cat.limitMinor / 100);
    }
    setBCatLimits(map);
    setBudgetFormError(null);
    setBudgetModalOpen(true);
  };

  const saveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const limitNum = Number(bLimit.replaceAll(',', '').trim());
    const thresholdNum = Number(bThreshold);
    if (!bName.trim()) {
      setBudgetFormError('Budget name is required.');
      return;
    }
    if (!Number.isFinite(limitNum) || limitNum <= 0) {
      setBudgetFormError('Enter a valid positive total limit.');
      return;
    }
    if (!bStart || !bEnd || bEnd < bStart) {
      setBudgetFormError('End date must be on or after start date.');
      return;
    }
    setBudgetSaving(true);
    setBudgetFormError(null);

    const categoryAllocations = Object.entries(bCatLimits)
      .map(([cid, val]) => {
        const amt = Number(val.replaceAll(',', '').trim());
        return Number.isFinite(amt) && amt > 0
          ? { categoryId: Number(cid), limitAmountMinor: Math.round(amt * 100) }
          : null;
      })
      .filter((x): x is { categoryId: number; limitAmountMinor: number } => x !== null);

    const periodType: BudgetRecord['periodType'] =
      bType === 'weekly' ? 'weekly' : bType === 'custom' ? 'custom' : 'monthly';

    const payload = {
      name: bName.trim(),
      budgetType: bType,
      periodType,
      startDate: bStart,
      endDate: bEnd,
      totalLimitMinor: Math.round(limitNum * 100),
      currencyCode: currency,
      alertThreshold: Number.isFinite(thresholdNum) ? Math.min(100, Math.max(10, thresholdNum)) : 80,
      categories: categoryAllocations,
    };

    const res = editingBudget
      ? await apiFetch<BudgetRecord>(`/api/v1/budgets/${editingBudget.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch<BudgetRecord>('/api/v1/budgets', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

    setBudgetSaving(false);
    if (!res.success) {
      setBudgetFormError(res.message || 'Could not save budget.');
      return;
    }
    setBudgetModalOpen(false);
    notify(editingBudget ? 'Budget updated.' : 'Budget created.', 'success');
    bumpDataVersion();
  };

  const deleteBudget = async (budget: BudgetRecord) => {
    const res = await apiFetch<null>(`/api/v1/budgets/${budget.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Failed to delete budget.', 'error');
      return;
    }
    notify('Budget deleted.', 'success');
    bumpDataVersion();
  };

  const openCreateCategory = (defaultType: 'income' | 'expense' = 'expense') => {
    setEditingCat(null);
    setCName('');
    setCType(defaultType);
    setCKind(defaultType === 'income' ? 'income' : 'need');
    setCIcon(defaultType === 'income' ? 'wallet' : 'utensils');
    setCParentId('');
    setCColor(defaultType === 'income' ? '#246A37' : '#1B1E17');
    setCFav(false);
    setCatFormError(null);
    setCatModalOpen(true);
  };

  const openEditCategory = (cat: CategoryRecord) => {
    setEditingCat(cat);
    setCName(cat.name);
    setCType(cat.type);
    setCKind(cat.kind);
    setCIcon(cat.icon);
    setCParentId(cat.parentId ? String(cat.parentId) : '');
    setCColor(cat.color);
    setCFav(cat.isFavorite);
    setCatFormError(null);
    setCatModalOpen(true);
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) {
      setCatFormError('Category name is required.');
      return;
    }
    setCatSaving(true);
    setCatFormError(null);
    const payload = {
      name: cName.trim(),
      type: cType,
      kind: cType === 'income' ? 'income' : cKind === 'income' ? 'need' : cKind,
      icon: cIcon.trim() || (cType === 'income' ? 'wallet' : 'utensils'),
      color: cColor,
      parentId: cParentId ? Number(cParentId) : null,
      isFavorite: cFav,
    };
    const res = editingCat
      ? await apiFetch<CategoryRecord>(`/api/v1/categories/${editingCat.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch<CategoryRecord>('/api/v1/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
    setCatSaving(false);
    if (!res.success) {
      setCatFormError(res.message || 'Could not save category.');
      return;
    }
    const savedCat = res.data;
    if (savedCat && savedCat.id) {
      setCategories((prev) => {
        const idx = prev.findIndex((c) => c.id === savedCat.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = savedCat;
          return next;
        }
        return [...prev, savedCat];
      });
    }
    setCatModalOpen(false);
    notify(editingCat ? 'Category updated.' : 'Category created.', 'success');
    bumpDataVersion();
  };

  const toggleFavoriteCategory = async (cat: CategoryRecord) => {
    const res = await apiFetch<CategoryRecord>(`/api/v1/categories/${cat.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isFavorite: !cat.isFavorite }),
    });
    if (!res.success) {
      notify(res.message || 'Could not update category.', 'error');
      return;
    }
    bumpDataVersion();
  };

  const deleteCategory = async (cat: CategoryRecord) => {
    const res = await apiFetch<null>(`/api/v1/categories/${cat.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Failed to delete category.', 'error');
      return;
    }
    setCategories((prev) => prev.filter((c) => c.id !== cat.id));
    notify('Category deleted.', 'success');
    bumpDataVersion();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline w-fit" role="tablist" aria-label="Budget sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'budgets'}
            onClick={() => setTab('budgets')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'budgets'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Budgets
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'categories'}
            onClick={() => setTab('categories')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'categories'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Categories ({categories.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => (tab === 'budgets' ? openCreateBudget() : openCreateCategory('expense'))}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          {tab === 'budgets' ? 'Create Budget' : 'New Category'}
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-24" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : tab === 'budgets' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-5">
              <p className="text-[12px] font-medium text-dtl-muted-nav">Total Limit</p>
              <p className="mt-2 text-[24px] font-bold tracking-tight tabular-nums">
                {formatMoney(summary.totalLimitMinor, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-dtl-muted-nav">
                {formatMonthLabel(periodMonth)}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] font-medium text-on-surface-variant">Spent</p>
              <p className="mt-2 text-[24px] font-bold text-expense tracking-tight tabular-nums">
                {formatMoney(summary.totalSpentMinor, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant tabular-nums">
                {summary.totalLimitMinor > 0
                  ? `${Math.round((summary.totalSpentMinor / summary.totalLimitMinor) * 100)}% of limit`
                  : 'No active limit'}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] font-medium text-on-surface-variant">Remaining</p>
              <p className="mt-2 text-[24px] font-bold text-income tracking-tight tabular-nums">
                {formatMoney(summary.remainingMinor, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">
                Available headroom
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] font-medium text-on-surface-variant">Safe per Day</p>
              <p className="mt-2 text-[24px] font-bold text-on-surface tracking-tight tabular-nums">
                {formatMoney(summary.safePerDayMinor, currency, { hidden: hideBalance })}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">
                Daily spending target
              </p>
            </div>
          </div>

          {budgets.length === 0 ? (
            <EmptyState
              icon="pie_chart"
              title="No budgets configured for this period"
              description="Create a monthly, weekly, payday, or 50-30-20 budget to track spending limits and safe daily pace."
              actionLabel="Create Budget"
              onAction={openCreateBudget}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {budgets.map((budget) => {
                const meta = statusMeta(budget.status);
                const pct = Math.min(100, Math.max(0, budget.percentage));
                return (
                  <article
                    key={budget.id}
                    className="bg-surface border border-outline rounded-2xl p-5 flex flex-col gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold text-on-surface truncate">
                            {budget.name}
                          </h3>
                          <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                        </div>
                        <p className="text-[12px] text-on-surface-variant mt-1">
                          {budget.budgetType.replaceAll('_', '-').toUpperCase()} |{' '}
                          {formatShortDate(budget.startDate)} to {formatShortDate(budget.endDate)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditBudget(budget)}
                          aria-label={`Edit ${budget.name}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface transition-colors"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteBudget(budget)}
                          aria-label={`Delete ${budget.name}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant transition-colors"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            delete
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-on-surface-variant">
                          Spent{' '}
                          <strong className="text-on-surface tabular-nums">
                            {formatMoney(budget.spentMinor, currency, { hidden: hideBalance })}
                          </strong>
                        </span>
                        <span className="font-semibold text-on-surface tabular-nums">
                          {Math.round(budget.percentage)}%
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${meta.barColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-on-surface-variant tabular-nums">
                        <span>
                          Limit: {formatMoney(budget.totalLimitMinor, currency, { hidden: hideBalance })}
                        </span>
                        <span>
                          Safe/day: {formatMoney(budget.safePerDayMinor, currency, { hidden: hideBalance })}
                        </span>
                      </div>
                    </div>

                    {budget.categories.length > 0 ? (
                      <div className="pt-3 border-t border-outline space-y-2.5">
                        <p className="text-[12px] font-semibold text-on-surface-variant">
                          Category allocations
                        </p>
                        {budget.categories.map((cat) => {
                          const catMeta = statusMeta(cat.status);
                          return (
                            <div key={cat.categoryId} className="space-y-1">
                              <div className="flex items-center justify-between text-[12px] gap-2">
                                <span className="inline-flex items-center gap-1.5 text-on-surface min-w-0 truncate">
                                  <CategoryIcon
                                    icon={cat.categoryIcon}
                                    sizeClass="text-[15px]"
                                    className="text-on-surface-variant shrink-0"
                                  />
                                  {cat.categoryName}
                                </span>
                                <span className="tabular-nums text-on-surface-variant shrink-0">
                                  {formatMoney(cat.spentMinor, currency, { hidden: hideBalance })} /{' '}
                                  {formatMoney(cat.limitMinor, currency, { hidden: hideBalance })}
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${catMeta.barColor}`}
                                  style={{ width: `${Math.min(100, Math.max(0, cat.percentage))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : categories.length === 0 ? (
        <EmptyState
          icon="category"
          title="No categories found"
          description="Create income and expense categories to classify transactions and link budgets."
          actionLabel="New Category"
          onAction={() => openCreateCategory('expense')}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[
            { label: 'Expense Categories', type: 'expense' as const, items: expenseCategories },
            { label: 'Income Categories', type: 'income' as const, items: incomeCategories },
          ].map((group) => (
            <section
              key={group.type}
              className="bg-surface border border-outline rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-on-surface">
                  {group.label} ({group.items.length})
                </h3>
                <button
                  type="button"
                  onClick={() => openCreateCategory(group.type)}
                  className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    add
                  </span>
                  Add
                </button>
              </div>
              {group.items.length === 0 ? (
                <p className="text-[13px] text-on-surface-variant py-4 text-center">
                  No {group.type} categories yet.
                </p>
              ) : (
                <ul className="divide-y divide-outline">
                  {group.items.map((cat) => (
                    <li
                      key={cat.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: cat.color || '#1B1E17' }}
                        >
                          <CategoryIcon icon={cat.icon} sizeClass="text-[18px]" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-on-surface truncate">
                            {cat.name}
                          </p>
                          <p className="text-[11px] text-on-surface-variant uppercase tracking-wide">
                            {cat.kind}
                            {cat.parentId
                              ? ` | Sub of ${categories.find((p) => p.id === cat.parentId)?.name ?? 'Parent'}`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleFavoriteCategory(cat)}
                          aria-label={cat.isFavorite ? `Remove ${cat.name} from favorites` : `Mark ${cat.name} as favorite`}
                          className={`w-8 h-8 rounded-full flex items-center justify-center border border-outline transition-colors ${
                            cat.isFavorite
                              ? 'bg-primary text-on-primary border-primary'
                              : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            star
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCategory(cat)}
                          aria-label={`Edit ${cat.name}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteCategory(cat)}
                          aria-label={`Delete ${cat.name}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            delete
                          </span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      <Modal
        open={budgetModalOpen}
        title={editingBudget ? 'Edit Budget' : 'Create Budget'}
        onClose={() => setBudgetModalOpen(false)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={saveBudget} className="space-y-4">
          {budgetFormError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {budgetFormError}
            </p>
          ) : null}
          <div>
            <label htmlFor="budget-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Budget Name
            </label>
            <input
              id="budget-name"
              type="text"
              value={bName}
              onChange={(e) => setBName(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              placeholder="Monthly Household Budget"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="budget-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                Framework
              </label>
              <select
                id="budget-type"
                value={bType}
                onChange={(e) => setBType(e.target.value as BudgetType)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="payday">Payday Cycle</option>
                <option value="50_30_20">50-30-20</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div>
              <label htmlFor="budget-limit" className="block text-[12px] font-semibold text-on-surface mb-1">
                Total Limit ({currency})
              </label>
              <FormattedNumberInput
                id="budget-limit"
                padDecimals={2}
                maxDecimals={2}
                value={bLimit}
                onValueChange={(canonical) => setBLimit(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                placeholder="5.000.000,00"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="budget-start" className="block text-[12px] font-semibold text-on-surface mb-1">
                Start Date
              </label>
              <input
                id="budget-start"
                type="date"
                value={bStart}
                onChange={(e) => setBStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
            <div>
              <label htmlFor="budget-end" className="block text-[12px] font-semibold text-on-surface mb-1">
                End Date
              </label>
              <input
                id="budget-end"
                type="date"
                value={bEnd}
                onChange={(e) => setBEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
            <div>
              <label htmlFor="budget-alert" className="block text-[12px] font-semibold text-on-surface mb-1">
                Alert at (%)
              </label>
              <FormattedNumberInput
                id="budget-alert"
                allowDecimal={false}
                value={bThreshold}
                onValueChange={(canonical) => setBThreshold(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
          </div>

          {expenseCategories.length > 0 ? (
            <div className="pt-2 border-t border-outline space-y-2">
              <p className="text-[12px] font-semibold text-on-surface">
                Optional Category Limits ({currency})
              </p>
              <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                {expenseCategories.map((cat) => (
                  <div key={cat.id} className="flex items-center justify-between gap-3">
                    <label
                      htmlFor={`bcat-${cat.id}`}
                      className="text-[13px] text-on-surface-variant flex items-center gap-2 truncate"
                    >
                      <CategoryIcon icon={cat.icon} sizeClass="text-[16px]" className="shrink-0" />
                      {cat.name}
                    </label>
                    <FormattedNumberInput
                      id={`bcat-${cat.id}`}
                      padDecimals={2}
                      maxDecimals={2}
                      value={bCatLimits[cat.id] ?? ''}
                      onValueChange={(canonical) =>
                        setBCatLimits((prev) => ({ ...prev, [cat.id]: canonical }))
                      }
                      placeholder="0,00"
                      className="w-32 px-2.5 py-1.5 rounded-[8px] border border-outline-strong bg-surface text-[13px] text-on-surface text-right tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBudgetModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={budgetSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {budgetSaving ? 'Saving...' : editingBudget ? 'Save Changes' : 'Create Budget'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={catModalOpen}
        title={editingCat ? 'Edit Category' : 'New Category'}
        onClose={() => setCatModalOpen(false)}
      >
        <form onSubmit={saveCategory} className="space-y-4">
          {catFormError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {catFormError}
            </p>
          ) : null}
          <div>
            <label htmlFor="cat-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Category Name
            </label>
            <input
              id="cat-name"
              type="text"
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              placeholder="Groceries"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="cat-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                Type
              </label>
              <select
                id="cat-type"
                value={cType}
                onChange={(e) => {
                  const next = e.target.value as 'income' | 'expense';
                  setCType(next);
                  setCKind(next === 'income' ? 'income' : 'need');
                  setCParentId('');
                }}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>
            <div>
              <label htmlFor="cat-kind" className="block text-[12px] font-semibold text-on-surface mb-1">
                Allocation Kind
              </label>
              <select
                id="cat-kind"
                value={cType === 'income' ? 'income' : cKind}
                onChange={(e) => setCKind(e.target.value as CategoryKind)}
                disabled={cType === 'income'}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                {cType === 'income' ? (
                  <option value="income">Income</option>
                ) : (
                  <>
                    <option value="need">Need</option>
                    <option value="want">Want</option>
                    <option value="savings">Savings</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="cat-parent" className="block text-[12px] font-semibold text-on-surface mb-1">
              Parent Category (Optional Subcategory)
            </label>
            <select
              id="cat-parent"
              value={cParentId}
              onChange={(e) => setCParentId(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
            >
              <option value="">None (Top-level category)</option>
              {categories
                .filter((cat) => cat.type === cType && !cat.parentId && cat.id !== editingCat?.id)
                .map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
            </select>
          </div>

          <IconPicker value={cIcon} color={cColor} onChange={setCIcon} />

          <div>
            <p className="text-[12px] font-semibold text-on-surface mb-2">Color</p>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setCColor(hex)}
                  aria-label={`Select color ${hex}`}
                  className={`w-7 h-7 rounded-full border-2 ${
                    cColor === hex ? 'border-primary ring-2 ring-secondary' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-[13px] text-on-surface">
            <input
              type="checkbox"
              checked={cFav}
              onChange={(e) => setCFav(e.target.checked)}
              className="rounded border-outline-strong"
            />
            Pin as favorite category
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={catSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {catSaving ? 'Saving...' : editingCat ? 'Save Changes' : 'Create Category'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
