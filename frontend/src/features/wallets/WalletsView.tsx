'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAppContext } from '@/components/layout/AppContext';
import { IconPicker } from '@/components/categories/IconPicker';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { EmptyState, ErrorState, LoadingSkeleton, Modal, StatusBadge } from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { formatMoney } from '@/lib/formatters/client';
import type { WalletFolder, WalletRecord, WalletType } from '@/types/finance';

const WALLET_TYPE_OPTIONS: Array<{ value: WalletType; label: string }> = [
  { value: 'bank', label: 'Bank Account' },
  { value: 'cash', label: 'Cash' },
  { value: 'e_wallet', label: 'E-Wallet' },
  { value: 'savings', label: 'Savings' },
  { value: 'foreign_currency', label: 'Foreign Currency' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'paylater', label: 'PayLater' },
  { value: 'gold', label: 'Gold' },
  { value: 'investment', label: 'Investment' },
  { value: 'crypto', label: 'Crypto' },
  { value: 'other_asset', label: 'Other Asset' },
];

const CURRENCY_OPTIONS = ['IDR', 'USD', 'SGD', 'EUR', 'KRW', 'JPY'];

function SparklineSvg({ points, currency }: { points: Array<{ date: string; balanceMinor: number }>; currency: string }) {
  const width = 320;
  const height = 84;
  const pad = 8;

  if (!points || points.length < 2) {
    return (
      <div className="h-[84px] rounded-[10px] bg-dtl-navy-dark border border-dtl-navy-hover flex items-center justify-center text-[12px] text-dtl-muted-nav">
        Not enough balance history yet
      </div>
    );
  }

  const values = points.map((p) => p.balanceMinor);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || 1;

  const coords = points.map((p, idx) => {
    const x = pad + (idx / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((p.balanceMinor - minVal) / span) * (height - pad * 2);
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height - pad} L${coords[0].x.toFixed(1)},${height - pad} Z`;
  const last = coords[coords.length - 1];

  return (
    <div className="rounded-[10px] bg-dtl-navy-dark border border-dtl-navy-hover p-2.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[84px] overflow-visible"
        role="img"
        aria-label={`Balance trend from ${formatMoney(minVal, currency)} to ${formatMoney(maxVal, currency)}`}
      >
        <path d={areaPath} fill="rgba(215, 255, 69, 0.12)" />
        <path d={linePath} fill="none" stroke="#D7FF45" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={last.x} cy={last.y} r="3.5" fill="#D7FF45" />
      </svg>
    </div>
  );
}

export function WalletsView() {
  const { activeWorkspaceId, hideBalance, dataVersion, bumpDataVersion, notify } = useAppContext();

  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [folders, setFolders] = useState<WalletFolder[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'wallets' | 'credit_cards'>('wallets');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Modals
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<WalletRecord | null>(null);
  const [wName, setWName] = useState('');
  const [wIcon, setWIcon] = useState('account_balance_wallet');
  const [wType, setWType] = useState<WalletType>('bank');
  const [wCurrency, setWCurrency] = useState('IDR');
  const [wOpening, setWOpening] = useState('0');
  const [wFolderId, setWFolderId] = useState('');
  const [wInstitution, setWInstitution] = useState('');
  const [wInclude, setWInclude] = useState(true);
  const [wCreditLimit, setWCreditLimit] = useState('');
  const [wBillingDay, setWBillingDay] = useState('25');
  const [wDueDay, setWDueDay] = useState('5');

  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [trDestId, setTrDestId] = useState('');
  const [trAmount, setTrAmount] = useState('');
  const [trFee, setTrFee] = useState('');
  const [trNotes, setTrNotes] = useState('');

  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjDirection, setAdjDirection] = useState<'increase' | 'decrease'>('increase');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const [archiveConfirm, setArchiveConfirm] = useState<WalletRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWallets = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<{ wallets: WalletRecord[]; folders: WalletFolder[] }>('/api/v1/wallets');
    if (!res.success || !res.data) {
      setError(res.message || 'Could not load wallets.');
      setLoading(false);
      return;
    }
    setWallets(res.data.wallets);
    setFolders(res.data.folders);
    setSelectedId((prev) => {
      if (prev && res.data?.wallets.some((w) => w.id === prev)) return prev;
      return res.data?.wallets[0]?.id ?? null;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadWallets();
  }, [loadWallets, activeWorkspaceId, dataVersion]);

  const totalIncludedMinor = useMemo(
    () => wallets.filter((w) => w.includeInTotal).reduce((sum, w) => sum + w.convertedIdrMinor, 0),
    [wallets]
  );

  const creditCards = useMemo(
    () => wallets.filter((w) => w.walletType === 'credit_card' || w.walletType === 'paylater'),
    [wallets]
  );

  const regularWallets = useMemo(
    () => wallets.filter((w) => w.walletType !== 'credit_card' && w.walletType !== 'paylater'),
    [wallets]
  );

  const visibleList = activeTab === 'credit_cards' ? creditCards : regularWallets;

  const groupedFolders = useMemo(() => {
    const map = new Map<string, { key: string; name: string; items: WalletRecord[] }>();
    for (const f of folders) {
      map.set(`f-${f.id}`, { key: `f-${f.id}`, name: f.name, items: [] });
    }
    for (const w of visibleList) {
      const key = w.folderId ? `f-${w.folderId}` : 'unfoldered';
      const label = w.folderName || (activeTab === 'credit_cards' ? 'Credit & PayLater Accounts' : 'Other Wallets');
      if (!map.has(key)) {
        map.set(key, { key, name: label, items: [] });
      }
      map.get(key)!.items.push(w);
    }
    return Array.from(map.values()).filter((g) => g.items.length > 0);
  }, [folders, visibleList, activeTab]);

  const selectedWallet = useMemo(
    () => wallets.find((w) => w.id === selectedId) ?? visibleList[0] ?? wallets[0] ?? null,
    [wallets, visibleList, selectedId]
  );

  const creditSummary = useMemo(() => {
    let totalLimit = 0;
    let totalUsed = 0;
    for (const cc of creditCards) {
      totalLimit += cc.creditCard?.creditLimitMinor ?? 0;
      totalUsed += Math.max(0, -cc.currentBalanceMinor);
    }
    const pct = totalLimit > 0 ? Math.min(100, (totalUsed / totalLimit) * 100) : 0;
    return { totalLimit, totalUsed, pct };
  }, [creditCards]);

  const openAddWallet = () => {
    setEditingWallet(null);
    setWName('');
    setWIcon('account_balance_wallet');
    setWType(activeTab === 'credit_cards' ? 'credit_card' : 'bank');
    setWCurrency('IDR');
    setWOpening('0');
    setWFolderId(folders[0]?.id ? String(folders[0].id) : '');
    setWInstitution('');
    setWInclude(activeTab !== 'credit_cards');
    setWCreditLimit('');
    setWBillingDay('25');
    setWDueDay('5');
    setWalletModalOpen(true);
  };

  const openEditWallet = (wallet: WalletRecord) => {
    setEditingWallet(wallet);
    setWName(wallet.name);
    setWIcon(wallet.icon || 'account_balance_wallet');
    setWType(wallet.walletType);
    setWCurrency(wallet.currencyCode);
    setWOpening(String(wallet.openingBalanceMinor / 100));
    setWFolderId(wallet.folderId ? String(wallet.folderId) : '');
    setWInstitution(wallet.institutionName ?? '');
    setWInclude(wallet.includeInTotal);
    setWCreditLimit(wallet.creditCard ? String(wallet.creditCard.creditLimitMinor / 100) : '');
    setWBillingDay(wallet.creditCard ? String(wallet.creditCard.billingDay) : '25');
    setWDueDay(wallet.creditCard ? String(wallet.creditCard.dueDay) : '5');
    setWalletModalOpen(true);
  };

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy(true);
    const res = await apiFetch<WalletFolder>('/api/v1/wallets/folders', {
      method: 'POST',
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Could not create folder', 'error');
      return;
    }
    notify('Folder created', 'success');
    setNewFolderName('');
    setFolderModalOpen(false);
    bumpDataVersion();
  };

  const handleSaveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wName.trim()) {
      notify('Wallet name is required', 'error');
      return;
    }
    setBusy(true);
    const isCredit = wType === 'credit_card' || wType === 'paylater';
    const creditCardPayload = isCredit
      ? {
          creditLimit: Number(wCreditLimit || 0),
          billingDay: Number(wBillingDay || 25),
          dueDay: Number(wDueDay || 5),
        }
      : undefined;

    if (editingWallet) {
      const res = await apiFetch<WalletRecord>(`/api/v1/wallets/${editingWallet.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: wName.trim(),
          icon: wIcon || null,
          folderId: wFolderId ? Number(wFolderId) : null,
          includeInTotal: wInclude,
          institutionName: wInstitution.trim() || null,
          creditCard: creditCardPayload,
        }),
      });
      setBusy(false);
      if (!res.success) {
        notify(res.message || 'Failed to update wallet', 'error');
        return;
      }
      notify('Wallet updated', 'success');
    } else {
      const res = await apiFetch<WalletRecord>('/api/v1/wallets', {
        method: 'POST',
        body: JSON.stringify({
          name: wName.trim(),
          icon: wIcon || null,
          walletType: wType,
          currencyCode: wCurrency,
          openingBalance: Number(wOpening || 0),
          folderId: wFolderId ? Number(wFolderId) : null,
          includeInTotal: wInclude,
          institutionName: wInstitution.trim() || null,
          creditCard: creditCardPayload,
        }),
      });
      setBusy(false);
      if (!res.success) {
        notify(res.message || 'Failed to create wallet', 'error');
        return;
      }
      if (res.data?.id) setSelectedId(res.data.id);
      notify('Wallet created', 'success');
    }

    setWalletModalOpen(false);
    bumpDataVersion();
  };

  const handleArchiveWallet = async () => {
    if (!archiveConfirm) return;
    setBusy(true);
    const res = await apiFetch(`/api/v1/wallets/${archiveConfirm.id}`, { method: 'DELETE' });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Could not archive wallet', 'error');
      return;
    }
    notify(`${archiveConfirm.name} archived`, 'success');
    setArchiveConfirm(null);
    bumpDataVersion();
  };

  const handleReconcile = async (wallet: WalletRecord) => {
    setBusy(true);
    const res = await apiFetch<{ corrected: boolean }>(`/api/v1/wallets/${wallet.id}/reconcile`, {
      method: 'POST',
    });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Reconciliation failed', 'error');
      return;
    }
    notify(res.message || 'Balance reconciled', 'success');
    bumpDataVersion();
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWallet) return;
    const amt = Number(trAmount);
    const destId = Number(trDestId);
    if (!Number.isFinite(amt) || amt <= 0 || !Number.isInteger(destId) || destId <= 0) {
      notify('Enter a valid amount and destination wallet', 'error');
      return;
    }
    setBusy(true);
    const res = await apiFetch('/api/v1/wallets/transfer', {
      method: 'POST',
      body: JSON.stringify({
        sourceWalletId: selectedWallet.id,
        destinationWalletId: destId,
        amount: amt,
        fee: Number(trFee || 0),
        notes: trNotes.trim() || null,
      }),
    });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Transfer failed', 'error');
      return;
    }
    notify('Transfer completed', 'success');
    setTransferModalOpen(false);
    setTrAmount('');
    setTrFee('');
    setTrNotes('');
    bumpDataVersion();
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWallet) return;
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || amt <= 0 || !adjReason.trim()) {
      notify('Enter a positive amount and adjustment reason', 'error');
      return;
    }
    setBusy(true);
    const res = await apiFetch(`/api/v1/wallets/${selectedWallet.id}/adjust-balance`, {
      method: 'POST',
      body: JSON.stringify({
        direction: adjDirection,
        amount: amt,
        reason: adjReason.trim(),
      }),
    });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Adjustment failed', 'error');
      return;
    }
    notify('Balance adjusted', 'success');
    setAdjustModalOpen(false);
    setAdjAmount('');
    setAdjReason('');
    bumpDataVersion();
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <LoadingSkeleton rows={1} height="h-20" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <LoadingSkeleton rows={4} height="h-20" />
          </div>
          <div className="lg:col-span-5">
            <LoadingSkeleton rows={1} height="h-80" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return <ErrorState title="Could not load wallets" message={error} onRetry={() => void loadWallets()} />;
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Summary Action Bar */}
      <section className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">
            Total balance (included wallets)
          </span>
          <div className="flex flex-wrap items-baseline gap-3">
            <p className="font-display text-[28px] font-bold tracking-tight text-on-surface tabular-nums">
              {formatMoney(totalIncludedMinor, 'IDR', { hidden: hideBalance })}
            </p>
            <StatusBadge tone="neutral">{wallets.length} active accounts</StatusBadge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-full bg-surface-container border border-outline">
            <button
              type="button"
              onClick={() => setActiveTab('wallets')}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                activeTab === 'wallets' ? 'bg-secondary text-on-secondary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Wallets ({regularWallets.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('credit_cards')}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                activeTab === 'credit_cards' ? 'bg-secondary text-on-secondary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Credit Cards ({creditCards.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFolderModalOpen(true)}
            className="h-9 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container transition-colors inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              create_new_folder
            </span>
            <span>New Folder</span>
          </button>

          <button
            type="button"
            onClick={openAddWallet}
            className="h-9 px-3.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              add
            </span>
            <span>Add Wallet</span>
          </button>
        </div>
      </section>

      {/* 7 / 5 Split Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 flex flex-col gap-5">
          {visibleList.length === 0 ? (
            <EmptyState
              icon={activeTab === 'credit_cards' ? 'credit_card' : 'account_balance_wallet'}
              title={activeTab === 'credit_cards' ? 'No credit cards added' : 'No wallets found'}
              description={
                activeTab === 'credit_cards'
                  ? 'Add a credit card or PayLater account to track utilization and due dates.'
                  : 'Create your first wallet to start recording transactions and transfers.'
              }
              actionLabel="Add Wallet"
              onAction={openAddWallet}
            />
          ) : (
            groupedFolders.map((group) => (
              <div key={group.key} className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-[12px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    {group.name}
                  </h2>
                  <span className="text-[12px] text-on-surface-variant tabular-nums">
                    {group.items.length} account{group.items.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {group.items.map((w) => {
                    const isSelected = selectedWallet?.id === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSelectedId(w.id)}
                        className={`rounded-[12px] bg-surface border p-4 text-left flex flex-col justify-between gap-3 transition-all ${
                          isSelected
                            ? 'border-primary ring-2 ring-primary'
                            : 'border-outline hover:border-outline-strong'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-9 h-9 rounded-[10px] bg-surface-container border border-outline flex items-center justify-center text-on-surface shrink-0">
                              <CategoryIcon
                                icon={w.icon || (w.walletType === 'credit_card' || w.walletType === 'paylater' ? 'credit_card' : 'account_balance_wallet')}
                                sizeClass="text-[19px]"
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[15px] font-bold text-on-surface truncate">{w.name}</p>
                              <p className="text-[12px] text-on-surface-variant truncate">
                                {w.institutionName || w.walletType.replaceAll('_', ' ')}
                              </p>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant text-[11px] font-semibold shrink-0">
                            {w.currencyCode}
                          </span>
                        </div>
                        <div className="flex items-end justify-between gap-2">
                          <p className="font-display text-[19px] font-bold text-on-surface tabular-nums">
                            {formatMoney(w.currentBalanceMinor, w.currencyCode, { hidden: hideBalance })}
                          </p>
                          <span className={`text-[11px] font-semibold tabular-nums ${
                            w.delta30dMinor >= 0 ? 'text-income' : 'text-expense'
                          }`}>
                            {formatMoney(w.delta30dMinor, w.currencyCode, { hidden: hideBalance, signed: true, compact: true })} 30d
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-on-surface-variant pt-2 border-t border-outline">
                          <span>{w.includeInTotal ? 'Included in total' : 'Excluded from total'}</span>
                          {w.currencyCode !== 'IDR' ? (
                            <span className="tabular-nums">
                              ~{formatMoney(w.convertedIdrMinor, 'IDR', { hidden: hideBalance, compact: true })}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {selectedWallet ? (
            <div className="rounded-[16px] bg-dtl-deep-navy text-on-sidebar border border-dtl-navy-hover p-5 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-dtl-muted-nav">
                    Selected Wallet | {selectedWallet.walletType.replaceAll('_', ' ')}
                  </span>
                  <h2 className="font-display text-[20px] font-bold text-on-sidebar truncate mt-0.5">
                    {selectedWallet.name}
                  </h2>
                  <p className="text-[12px] text-dtl-muted-nav truncate">
                    {selectedWallet.institutionName || 'No institution specified'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditWallet(selectedWallet)}
                    aria-label="Edit wallet"
                    title="Edit wallet"
                    className="w-8 h-8 rounded-[8px] bg-dtl-navy-hover text-on-sidebar flex items-center justify-center hover:opacity-90"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      edit
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReconcile(selectedWallet)}
                    disabled={busy}
                    aria-label="Reconcile balance"
                    title="Reconcile balance from ledger"
                    className="w-8 h-8 rounded-[8px] bg-dtl-navy-hover text-on-sidebar flex items-center justify-center hover:opacity-90"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      sync
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setArchiveConfirm(selectedWallet)}
                    aria-label="Archive wallet"
                    title="Archive wallet"
                    className="w-8 h-8 rounded-[8px] bg-dtl-navy-hover text-dtl-soft-red flex items-center justify-center hover:opacity-90"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      archive
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <p className="font-display text-[30px] font-bold tracking-tight text-on-sidebar tabular-nums">
                  {formatMoney(selectedWallet.currentBalanceMinor, selectedWallet.currencyCode, { hidden: hideBalance })}
                </p>
                <p className="text-[12px] text-dtl-muted-nav mt-1 tabular-nums">
                  30-day change:{' '}
                  <span className={selectedWallet.delta30dMinor >= 0 ? 'text-primary' : 'text-dtl-soft-red'}>
                    {formatMoney(selectedWallet.delta30dMinor, selectedWallet.currencyCode, { hidden: hideBalance, signed: true })}
                  </span>
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-dtl-muted-nav">30-Day Balance Trend</span>
                <SparklineSvg points={selectedWallet.sparkline} currency={selectedWallet.currencyCode} />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const other = wallets.find((w) => w.id !== selectedWallet.id);
                    setTrDestId(other ? String(other.id) : '');
                    setTransferModalOpen(true);
                  }}
                  disabled={wallets.length < 2}
                  className="h-10 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all inline-flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    swap_horiz
                  </span>
                  <span>Transfer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(true)}
                  className="h-10 rounded-[10px] bg-dtl-navy-hover text-on-sidebar border border-dtl-navy-hover text-[13px] font-semibold hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    tune
                  </span>
                  <span>Adjust Balance</span>
                </button>
              </div>

              <Link
                href={`/transactions?walletId=${selectedWallet.id}`}
                className="text-[12px] font-semibold text-primary inline-flex items-center justify-center gap-1 hover:underline pt-1"
              >
                <span>View transactions for this wallet</span>
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  arrow_forward
                </span>
              </Link>
            </div>
          ) : null}

          {/* Credit Card Utilization Card */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-on-surface">Credit Card Utilization</h3>
              <span className="text-[12px] font-semibold text-on-surface-variant tabular-nums">
                {creditSummary.pct.toFixed(1)}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-surface-container-high overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  creditSummary.pct >= 70 ? 'bg-expense' : creditSummary.pct >= 30 ? 'bg-warning' : 'bg-income'
                }`}
                style={{ width: `${creditSummary.pct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[12px] text-on-surface-variant tabular-nums">
              <span>Used: {formatMoney(creditSummary.totalUsed, 'IDR', { hidden: hideBalance })}</span>
              <span>Limit: {formatMoney(creditSummary.totalLimit, 'IDR', { hidden: hideBalance })}</span>
            </div>
          </div>

          {/* Import Statement Card */}
          <Link
            href="/import-export"
            className="rounded-[16px] bg-surface border border-outline p-5 flex items-center justify-between gap-4 hover:border-outline-strong transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-dtl-light-blue text-on-surface flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  upload_file
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-on-surface">Import Statement</p>
                <p className="text-[12px] text-on-surface-variant">Upload CSV or XLSX bank statements</p>
              </div>
            </div>
            <span className="material-symbols-outlined text-on-surface-variant shrink-0" aria-hidden="true">
              chevron_right
            </span>
          </Link>
        </div>
      </section>

      {/* New Folder Modal */}
      <Modal open={folderModalOpen} title="Create Wallet Folder" onClose={() => setFolderModalOpen(false)} maxWidth="max-w-sm">
        <form onSubmit={(e) => void handleSaveFolder(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="folder-name" className="text-[13px] font-medium text-on-surface">
              Folder name
            </label>
            <input
              id="folder-name"
              type="text"
              required
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Digital Banks"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFolderModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {busy ? 'Creating...' : 'Create Folder'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Wallet Modal */}
      <Modal
        open={walletModalOpen}
        title={editingWallet ? 'Edit Wallet' : 'Add Wallet'}
        onClose={() => setWalletModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSaveWallet(e)} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="w-name" className="text-[13px] font-medium text-on-surface">
              Wallet name
            </label>
            <input
              id="w-name"
              type="text"
              required
              value={wName}
              onChange={(e) => setWName(e.target.value)}
              placeholder="BCA Main"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <IconPicker
            label="Wallet Icon"
            modalTitle="Choose wallet emoji or icon"
            value={wIcon}
            onChange={setWIcon}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="w-type" className="text-[13px] font-medium text-on-surface">
                Type
              </label>
              <select
                id="w-type"
                disabled={Boolean(editingWallet)}
                value={wType}
                onChange={(e) => setWType(e.target.value as WalletType)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                {WALLET_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="w-currency" className="text-[13px] font-medium text-on-surface">
                Currency
              </label>
              <select
                id="w-currency"
                disabled={Boolean(editingWallet)}
                value={wCurrency}
                onChange={(e) => setWCurrency(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!editingWallet ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="w-opening" className="text-[13px] font-medium text-on-surface">
                  Opening balance ({wCurrency})
                </label>
                <FormattedNumberInput
                  id="w-opening"
                  allowNegative
                  padDecimals={2}
                  maxDecimals={2}
                  value={wOpening}
                  onValueChange={(canonical) => setWOpening(canonical)}
                  className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="w-folder" className="text-[13px] font-medium text-on-surface">
                Folder
              </label>
              <select
                id="w-folder"
                value={wFolderId}
                onChange={(e) => setWFolderId(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                <option value="">No folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="w-inst" className="text-[13px] font-medium text-on-surface">
              Institution (optional)
            </label>
            <input
              id="w-inst"
              type="text"
              value={wInstitution}
              onChange={(e) => setWInstitution(e.target.value)}
              placeholder="Bank Central Asia"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          {wType === 'credit_card' || wType === 'paylater' ? (
            <div className="grid grid-cols-3 gap-2.5 p-3 rounded-[10px] bg-surface-container border border-outline">
              <div className="flex flex-col gap-1">
                <label htmlFor="w-limit" className="text-[11px] font-medium text-on-surface-variant">
                  Credit limit
                </label>
                <FormattedNumberInput
                  id="w-limit"
                  padDecimals={2}
                  maxDecimals={2}
                  value={wCreditLimit}
                  onValueChange={(canonical) => setWCreditLimit(canonical)}
                  className="h-9 px-2 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="w-bill" className="text-[11px] font-medium text-on-surface-variant">
                  Billing day
                </label>
                <FormattedNumberInput
                  id="w-bill"
                  allowDecimal={false}
                  value={wBillingDay}
                  onValueChange={(canonical) => setWBillingDay(canonical)}
                  className="h-9 px-2 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="w-due" className="text-[11px] font-medium text-on-surface-variant">
                  Due day
                </label>
                <FormattedNumberInput
                  id="w-due"
                  allowDecimal={false}
                  value={wDueDay}
                  onValueChange={(canonical) => setWDueDay(canonical)}
                  className="h-9 px-2 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
                />
              </div>
            </div>
          ) : null}

          <label htmlFor="w-include" className="inline-flex items-center gap-2 text-[13px] text-on-surface">
            <input
              id="w-include"
              type="checkbox"
              checked={wInclude}
              onChange={(e) => setWInclude(e.target.checked)}
              className="w-4 h-4 accent-secondary"
            />
            <span>Include in total recorded balance</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWalletModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {busy ? 'Saving...' : editingWallet ? 'Save Changes' : 'Create Wallet'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        open={transferModalOpen}
        title={selectedWallet ? `Transfer from ${selectedWallet.name}` : 'Transfer'}
        onClose={() => setTransferModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={(e) => void handleTransferSubmit(e)} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tr-dest" className="text-[13px] font-medium text-on-surface">
              Destination wallet
            </label>
            <select
              id="tr-dest"
              required
              value={trDestId}
              onChange={(e) => setTrDestId(e.target.value)}
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            >
              <option value="">Select destination...</option>
              {wallets
                .filter((w) => w.id !== selectedWallet?.id)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.currencyCode})
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="tr-amt" className="text-[13px] font-medium text-on-surface">
                Amount ({selectedWallet?.currencyCode ?? 'IDR'})
              </label>
              <FormattedNumberInput
                id="tr-amt"
                required
                padDecimals={2}
                maxDecimals={2}
                value={trAmount}
                onValueChange={(canonical) => setTrAmount(canonical)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="tr-fee" className="text-[13px] font-medium text-on-surface">
                Fee (optional)
              </label>
              <FormattedNumberInput
                id="tr-fee"
                padDecimals={2}
                maxDecimals={2}
                value={trFee}
                onValueChange={(canonical) => setTrFee(canonical)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tr-notes" className="text-[13px] font-medium text-on-surface">
              Notes (optional)
            </label>
            <input
              id="tr-notes"
              type="text"
              value={trNotes}
              onChange={(e) => setTrNotes(e.target.value)}
              placeholder="Monthly reserve transfer"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {busy ? 'Transferring...' : 'Confirm Transfer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Balance Modal */}
      <Modal
        open={adjustModalOpen}
        title={selectedWallet ? `Adjust Balance | ${selectedWallet.name}` : 'Adjust Balance'}
        onClose={() => setAdjustModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={(e) => void handleAdjustSubmit(e)} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-2 gap-2">
            {(['increase', 'decrease'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setAdjDirection(dir)}
                className={`h-10 rounded-[10px] border text-[13px] font-semibold ${
                  adjDirection === dir
                    ? dir === 'increase'
                      ? 'bg-income-bg border-income text-income'
                      : 'bg-expense-bg border-expense text-expense'
                    : 'bg-surface border-outline text-on-surface-variant'
                }`}
              >
                {dir === 'increase' ? 'Increase' : 'Decrease'}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="adj-amt" className="text-[13px] font-medium text-on-surface">
              Adjustment amount ({selectedWallet?.currencyCode ?? 'IDR'})
            </label>
            <FormattedNumberInput
              id="adj-amt"
              required
              padDecimals={2}
              maxDecimals={2}
              value={adjAmount}
              onValueChange={(canonical) => setAdjAmount(canonical)}
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="adj-reason" className="text-[13px] font-medium text-on-surface">
              Reason (required)
            </label>
            <input
              id="adj-reason"
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Statement reconciliation difference"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdjustModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {busy ? 'Adjusting...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Archive Confirmation Modal */}
      <Modal
        open={Boolean(archiveConfirm)}
        title="Archive Wallet"
        onClose={() => setArchiveConfirm(null)}
        maxWidth="max-w-sm"
      >
        <p className="text-[13px] text-on-surface-variant">
          Archive <strong className="text-on-surface">{archiveConfirm?.name}</strong>? Historical transactions remain preserved in the ledger, and the wallet will be hidden from active balances.
        </p>
        <div className="flex justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={() => setArchiveConfirm(null)}
            className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleArchiveWallet()}
            className="h-9 px-4 rounded-[10px] bg-expense text-white text-[13px] font-semibold"
          >
            {busy ? 'Archiving...' : 'Archive'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
