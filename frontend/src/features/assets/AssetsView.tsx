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
import type {
  AssetRecord,
  DebtRecord,
  InstallmentRecord,
  InvestmentHoldingRecord,
  WalletRecord,
} from '@/types/finance';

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

interface NetWorthSnapshot {
  liquidAssetsMinor: number;
  investmentMinor: number;
  fixedAssetsMinor: number;
  totalAssetsMinor: number;
  totalLiabilitiesMinor: number;
  netWorthMinor: number;
}

export function AssetsView() {
  const { hideBalance, user, dataVersion, bumpDataVersion, notify } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [holdings, setHoldings] = useState<InvestmentHoldingRecord[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [debts, setDebts] = useState<DebtRecord[]>([]);
  const [installments, setInstallments] = useState<InstallmentRecord[]>([]);
  const [serverNw, setServerNw] = useState<NetWorthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetRecord | null>(null);
  const [aName, setAName] = useState('');
  const [aType, setAType] = useState<AssetRecord['assetType']>('property');
  const [aPurchase, setAPurchase] = useState('');
  const [aCurrent, setACurrent] = useState('');
  const [aDate, setADate] = useState(getTodayIso());
  const [aWalletId, setAWalletId] = useState('');
  const [aSaving, setASaving] = useState(false);
  const [aError, setAError] = useState<string | null>(null);

  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [editingHold, setEditingHold] = useState<InvestmentHoldingRecord | null>(null);
  const [hType, setHType] = useState<InvestmentHoldingRecord['assetType']>('stock');
  const [hSymbol, setHSymbol] = useState('');
  const [hName, setHName] = useState('');
  const [hQty, setHQty] = useState('');
  const [hAvg, setHAvg] = useState('');
  const [hCurr, setHCurr] = useState('');
  const [hSaving, setHSaving] = useState(false);
  const [hError, setHError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [aRes, hRes, wRes, dRes, iRes] = await Promise.all([
      apiFetch<AssetRecord[] | { assets: AssetRecord[]; netWorth?: NetWorthSnapshot }>(
        '/api/v1/assets'
      ),
      apiFetch<InvestmentHoldingRecord[] | { holdings: InvestmentHoldingRecord[] }>(
        '/api/v1/investments'
      ),
      apiFetch<WalletRecord[] | { wallets: WalletRecord[] }>('/api/v1/wallets'),
      apiFetch<DebtRecord[] | { debts: DebtRecord[] }>('/api/v1/debts'),
      apiFetch<InstallmentRecord[] | { installments: InstallmentRecord[] }>('/api/v1/installments'),
    ]);
    if (!aRes.success) {
      setError(aRes.message || 'Failed to load assets');
      setLoading(false);
      return;
    }
    setAssets(extractList<AssetRecord>(aRes.data, 'assets'));
    if (aRes.data && typeof aRes.data === 'object' && !Array.isArray(aRes.data) && aRes.data.netWorth) {
      setServerNw(aRes.data.netWorth);
    } else {
      setServerNw(null);
    }
    setHoldings(
      hRes.success ? extractList<InvestmentHoldingRecord>(hRes.data, 'holdings') : []
    );
    setWallets(wRes.success ? extractList<WalletRecord>(wRes.data, 'wallets') : []);
    setDebts(dRes.success ? extractList<DebtRecord>(dRes.data, 'debts') : []);
    setInstallments(
      iRes.success ? extractList<InstallmentRecord>(iRes.data, 'installments') : []
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const netWorth = useMemo<NetWorthSnapshot>(() => {
    if (serverNw) return serverNw;
    let liquid = 0;
    let cardLiability = 0;
    for (const w of wallets) {
      if (w.walletType === 'credit_card' || w.walletType === 'paylater') {
        cardLiability += Math.max(0, -w.convertedIdrMinor);
      } else if (w.convertedIdrMinor >= 0) {
        liquid += w.convertedIdrMinor;
      } else {
        cardLiability += Math.abs(w.convertedIdrMinor);
      }
    }
    const fixed = assets
      .filter((a) => a.walletId === null)
      .reduce((sum, a) => sum + a.currentValueMinor, 0);
    const inv = holdings.reduce(
      (sum, h) => sum + Math.round(h.quantity * h.currentPriceMinor),
      0
    );
    const debtLiab = debts
      .filter((d) => d.recordKind === 'debt' && d.status !== 'settled')
      .reduce((sum, d) => sum + d.outstandingAmountMinor, 0);
    const instLiab = installments
      .filter((i) => i.status === 'active')
      .reduce((sum, i) => sum + i.installmentAmountMinor * i.remainingInstallments, 0);
    const totalAssetsMinor = liquid + inv + fixed;
    const totalLiabilitiesMinor = cardLiability + debtLiab + instLiab;
    return {
      liquidAssetsMinor: liquid,
      investmentMinor: inv,
      fixedAssetsMinor: fixed,
      totalAssetsMinor,
      totalLiabilitiesMinor,
      netWorthMinor: totalAssetsMinor - totalLiabilitiesMinor,
    };
  }, [serverNw, wallets, assets, holdings, debts, installments]);

  const allocation = useMemo(() => {
    const total = Math.max(1, netWorth.totalAssetsMinor);
    return {
      liquidPct: Math.round((netWorth.liquidAssetsMinor / total) * 1000) / 10,
      invPct: Math.round((netWorth.investmentMinor / total) * 1000) / 10,
      fixedPct: Math.round((netWorth.fixedAssetsMinor / total) * 1000) / 10,
    };
  }, [netWorth]);

  const openCreateAsset = () => {
    setEditingAsset(null);
    setAName('');
    setAType('property');
    setAPurchase('');
    setACurrent('');
    setADate(getTodayIso());
    setAWalletId('');
    setAError(null);
    setAssetModalOpen(true);
  };

  const openEditAsset = (asset: AssetRecord) => {
    setEditingAsset(asset);
    setAName(asset.name);
    setAType(asset.assetType);
    setAPurchase(String(asset.purchasePriceMinor / 100));
    setACurrent(String(asset.currentValueMinor / 100));
    setADate(asset.purchaseDate.slice(0, 10));
    setAWalletId(asset.walletId ? String(asset.walletId) : '');
    setAError(null);
    setAssetModalOpen(true);
  };

  const saveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const purchNum = Number(aPurchase.replaceAll(',', '').trim() || '0');
    const currNum = Number(aCurrent.replaceAll(',', '').trim());
    if (!aName.trim() || !Number.isFinite(currNum) || currNum < 0) {
      setAError('Provide an asset name and valid current value.');
      return;
    }
    setASaving(true);
    setAError(null);
    const payload = {
      name: aName.trim(),
      assetType: aType,
      purchasePriceMinor: Math.max(0, Math.round(purchNum * 100)),
      currentValueMinor: Math.round(currNum * 100),
      purchaseDate: aDate,
      currencyCode: currency,
      walletId: aWalletId ? Number(aWalletId) : null,
    };
    const res = editingAsset
      ? await apiFetch<AssetRecord>(`/api/v1/assets/${editingAsset.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch<AssetRecord>('/api/v1/assets', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
    setASaving(false);
    if (!res.success) {
      setAError(res.message || 'Could not save asset.');
      return;
    }
    setAssetModalOpen(false);
    notify(editingAsset ? 'Asset updated.' : 'Asset added.', 'success');
    bumpDataVersion();
  };

  const deleteAsset = async (asset: AssetRecord) => {
    const res = await apiFetch<null>(`/api/v1/assets/${asset.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Could not delete asset.', 'error');
      return;
    }
    notify('Asset deleted.', 'success');
    bumpDataVersion();
  };

  const openCreateHolding = () => {
    setEditingHold(null);
    setHType('stock');
    setHSymbol('');
    setHName('');
    setHQty('');
    setHAvg('');
    setHCurr('');
    setHError(null);
    setHoldModalOpen(true);
  };

  const openEditHolding = (h: InvestmentHoldingRecord) => {
    setEditingHold(h);
    setHType(h.assetType);
    setHSymbol(h.symbol);
    setHName(h.assetName);
    setHQty(String(h.quantity));
    setHAvg(String(h.averagePriceMinor / 100));
    setHCurr(String(h.currentPriceMinor / 100));
    setHError(null);
    setHoldModalOpen(true);
  };

  const saveHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(hQty);
    const avgNum = Number(hAvg.replaceAll(',', '').trim());
    const currNum = Number(hCurr.replaceAll(',', '').trim());
    if (!hSymbol.trim() || !hName.trim() || !Number.isFinite(qtyNum) || qtyNum <= 0) {
      setHError('Fill in symbol, asset name, and positive quantity.');
      return;
    }
    if (!Number.isFinite(avgNum) || avgNum < 0 || !Number.isFinite(currNum) || currNum < 0) {
      setHError('Prices must be valid non-negative numbers.');
      return;
    }
    setHSaving(true);
    setHError(null);
    const payload = {
      assetType: hType,
      symbol: hSymbol.trim().toUpperCase(),
      assetName: hName.trim(),
      quantity: qtyNum,
      averagePriceMinor: Math.round(avgNum * 100),
      currentPriceMinor: Math.round(currNum * 100),
      currencyCode: currency,
    };
    const res = editingHold
      ? await apiFetch<InvestmentHoldingRecord>(`/api/v1/investments/${editingHold.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch<InvestmentHoldingRecord>('/api/v1/investments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
    setHSaving(false);
    if (!res.success) {
      setHError(res.message || 'Could not save holding.');
      return;
    }
    setHoldModalOpen(false);
    notify(editingHold ? 'Holding updated.' : 'Holding added.', 'success');
    bumpDataVersion();
  };

  const deleteHolding = async (h: InvestmentHoldingRecord) => {
    const res = await apiFetch<null>(`/api/v1/investments/${h.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Could not delete holding.', 'error');
      return;
    }
    notify('Holding deleted.', 'success');
    bumpDataVersion();
  };

  return (
    <div className="space-y-6">
      {loading ? (
        <LoadingSkeleton rows={5} height="h-24" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <section className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-[12px] font-medium text-dtl-muted-nav">
                  Consolidated Net Worth
                </p>
                <p className="mt-1 text-[32px] font-bold tracking-tight tabular-nums">
                  {formatMoney(netWorth.netWorthMinor, currency, { hidden: hideBalance })}
                </p>
                <p className="mt-1.5 text-[12px] text-primary">
                  Wallet-linked assets excluded to prevent double counting
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
                <div className="rounded-xl bg-dtl-navy-dark border border-dtl-navy-hover px-3.5 py-2.5">
                  <p className="text-dtl-muted-nav">Liquid Wallets</p>
                  <p className="mt-0.5 font-semibold text-on-sidebar tabular-nums">
                    {formatMoney(netWorth.liquidAssetsMinor, currency, { hidden: hideBalance, compact: true })}
                  </p>
                </div>
                <div className="rounded-xl bg-dtl-navy-dark border border-dtl-navy-hover px-3.5 py-2.5">
                  <p className="text-dtl-muted-nav">Investments</p>
                  <p className="mt-0.5 font-semibold text-on-sidebar tabular-nums">
                    {formatMoney(netWorth.investmentMinor, currency, { hidden: hideBalance, compact: true })}
                  </p>
                </div>
                <div className="rounded-xl bg-dtl-navy-dark border border-dtl-navy-hover px-3.5 py-2.5">
                  <p className="text-dtl-muted-nav">Fixed Assets</p>
                  <p className="mt-0.5 font-semibold text-on-sidebar tabular-nums">
                    {formatMoney(netWorth.fixedAssetsMinor, currency, { hidden: hideBalance, compact: true })}
                  </p>
                </div>
                <div className="rounded-xl bg-dtl-navy-dark border border-dtl-navy-hover px-3.5 py-2.5">
                  <p className="text-dtl-muted-nav">Liabilities</p>
                  <p className="mt-0.5 font-semibold text-expense tabular-nums">
                    -{formatMoney(netWorth.totalLiabilitiesMinor, currency, { hidden: hideBalance, compact: true })}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-dtl-navy-dark">
                <div
                  className="bg-primary h-full transition-all"
                  style={{ width: `${allocation.liquidPct}%` }}
                  title={`Liquid Wallets ${allocation.liquidPct}%`}
                />
                <div
                  className="bg-income h-full transition-all"
                  style={{ width: `${allocation.invPct}%` }}
                  title={`Investments ${allocation.invPct}%`}
                />
                <div
                  className="bg-warning h-full transition-all"
                  style={{ width: `${allocation.fixedPct}%` }}
                  title={`Fixed Assets ${allocation.fixedPct}%`}
                />
              </div>
              <div className="flex flex-wrap gap-4 text-[12px] text-dtl-muted-nav tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary" /> Liquid Wallets ({allocation.liquidPct}%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-income" /> Investments ({allocation.invPct}%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-warning" /> Fixed Assets ({allocation.fixedPct}%)
                </span>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-on-surface">
                Investment Holdings ({holdings.length})
              </h2>
              <button
                type="button"
                onClick={openCreateHolding}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                Add Holding
              </button>
            </div>

            {holdings.length === 0 ? (
              <EmptyState
                icon="trending_up"
                title="No investment holdings tracked"
                description="Add stocks, mutual funds, ETFs, gold, or bonds to monitor market value, P/L, and ROI."
                actionLabel="Add Holding"
                onAction={openCreateHolding}
              />
            ) : (
              <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[720px]">
                    <thead>
                      <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                        <th className="py-3 px-4">Asset</th>
                        <th className="py-3 px-4 text-right">Quantity</th>
                        <th className="py-3 px-4 text-right">Avg Price</th>
                        <th className="py-3 px-4 text-right">Current Price</th>
                        <th className="py-3 px-4 text-right">Value</th>
                        <th className="py-3 px-4 text-right">P/L</th>
                        <th className="py-3 px-4 text-right">ROI %</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {holdings.map((h) => {
                        const cost = h.totalCostMinor || Math.round(h.quantity * h.averagePriceMinor);
                        const val = h.currentValueMinor || Math.round(h.quantity * h.currentPriceMinor);
                        const pnl = h.unrealizedPnlMinor ?? val - cost;
                        const roi =
                          typeof h.roiPercent === 'number'
                            ? h.roiPercent
                            : cost > 0
                              ? Math.round((pnl / cost) * 1000) / 10
                              : 0;
                        return (
                          <tr key={h.id} className="hover:bg-surface-container/60">
                            <td className="py-3 px-4">
                              <p className="text-[13px] font-semibold text-on-surface">
                                {h.symbol}
                              </p>
                              <p className="text-[11px] text-on-surface-variant">
                                {h.assetName} | {h.assetType.replaceAll('_', ' ')}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-right text-[13px] text-on-surface tabular-nums">
                              {h.quantity}
                            </td>
                            <td className="py-3 px-4 text-right text-[13px] text-on-surface-variant tabular-nums">
                              {formatMoney(h.averagePriceMinor, h.currencyCode, { hidden: hideBalance })}
                            </td>
                            <td className="py-3 px-4 text-right text-[13px] text-on-surface tabular-nums">
                              {formatMoney(h.currentPriceMinor, h.currencyCode, { hidden: hideBalance })}
                            </td>
                            <td className="py-3 px-4 text-right text-[13px] font-semibold text-on-surface tabular-nums">
                              {formatMoney(val, h.currencyCode, { hidden: hideBalance })}
                            </td>
                            <td
                              className={`py-3 px-4 text-right text-[13px] font-semibold tabular-nums ${
                                pnl >= 0 ? 'text-income' : 'text-expense'
                              }`}
                            >
                              {formatMoney(pnl, h.currencyCode, { hidden: hideBalance, signed: true })}
                            </td>
                            <td
                              className={`py-3 px-4 text-right text-[13px] font-semibold tabular-nums ${
                                roi >= 0 ? 'text-income' : 'text-expense'
                              }`}
                            >
                              {roi >= 0 ? `+${roi.toFixed(1)}%` : `${roi.toFixed(1)}%`}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditHolding(h)}
                                  aria-label={`Edit ${h.symbol}`}
                                  className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface"
                                >
                                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                    edit
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteHolding(h)}
                                  aria-label={`Delete ${h.symbol}`}
                                  className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant"
                                >
                                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                    delete
                                  </span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-on-surface">
                Fixed Assets ({assets.length})
              </h2>
              <button
                type="button"
                onClick={openCreateAsset}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                Add Fixed Asset
              </button>
            </div>

            {assets.length === 0 ? (
              <EmptyState
                icon="account_balance"
                title="No fixed assets recorded"
                description="Track property, vehicles, physical gold, or deposits alongside your liquid wallets."
                actionLabel="Add Fixed Asset"
                onAction={openCreateAsset}
              />
            ) : (
              <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                        <th className="py-3 px-4">Asset Name</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Acquired</th>
                        <th className="py-3 px-4 text-right">Purchase Price</th>
                        <th className="py-3 px-4 text-right">Current Value</th>
                        <th className="py-3 px-4">Counting</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {assets.map((asset) => (
                        <tr key={asset.id} className="hover:bg-surface-container/60">
                          <td className="py-3 px-4 text-[13px] font-semibold text-on-surface">
                            {asset.name}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface-variant capitalize">
                            {asset.assetType.replaceAll('_', ' ')}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface-variant tabular-nums">
                            {formatShortDate(asset.purchaseDate)}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] text-on-surface-variant tabular-nums">
                            {formatMoney(asset.purchasePriceMinor, asset.currencyCode, { hidden: hideBalance })}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] font-semibold text-on-surface tabular-nums">
                            {formatMoney(asset.currentValueMinor, asset.currencyCode, { hidden: hideBalance })}
                          </td>
                          <td className="py-3 px-4">
                            {asset.walletId ? (
                              <StatusBadge tone="neutral">Wallet-linked (excluded)</StatusBadge>
                            ) : (
                              <StatusBadge tone="income">Included</StatusBadge>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditAsset(asset)}
                                aria-label={`Edit ${asset.name}`}
                                className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface"
                              >
                                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                  edit
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteAsset(asset)}
                                aria-label={`Delete ${asset.name}`}
                                className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant"
                              >
                                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                  delete
                                </span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      <Modal
        open={assetModalOpen}
        title={editingAsset ? 'Edit Fixed Asset' : 'Add Fixed Asset'}
        onClose={() => setAssetModalOpen(false)}
      >
        <form onSubmit={saveAsset} className="space-y-4">
          {aError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {aError}
            </p>
          ) : null}
          <div>
            <label htmlFor="asset-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Asset Name
            </label>
            <input
              id="asset-name"
              type="text"
              value={aName}
              onChange={(e) => setAName(e.target.value)}
              placeholder="Physical Gold 10g"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="asset-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                Asset Type
              </label>
              <select
                id="asset-type"
                value={aType}
                onChange={(e) => setAType(e.target.value as AssetRecord['assetType'])}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="gold">Gold</option>
                <option value="property">Property</option>
                <option value="vehicle">Vehicle</option>
                <option value="deposit">Time Deposit</option>
                <option value="other_asset">Other Asset</option>
              </select>
            </div>
            <div>
              <label htmlFor="asset-date" className="block text-[12px] font-semibold text-on-surface mb-1">
                Purchase Date
              </label>
              <input
                id="asset-date"
                type="date"
                value={aDate}
                onChange={(e) => setADate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="asset-purchase" className="block text-[12px] font-semibold text-on-surface mb-1">
                Purchase Price ({currency})
              </label>
              <FormattedNumberInput
                id="asset-purchase"
                padDecimals={2}
                maxDecimals={2}
                value={aPurchase}
                onValueChange={(canonical) => setAPurchase(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="asset-current" className="block text-[12px] font-semibold text-on-surface mb-1">
                Current Value ({currency})
              </label>
              <FormattedNumberInput
                id="asset-current"
                padDecimals={2}
                maxDecimals={2}
                value={aCurrent}
                onValueChange={(canonical) => setACurrent(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="asset-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
              Linked Wallet (optional)
            </label>
            <select
              id="asset-wallet"
              value={aWalletId}
              onChange={(e) => setAWalletId(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
            >
              <option value="">Standalone asset (include in Net Worth)</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  Linked to {w.name} (excluded to prevent double counting)
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssetModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={aSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {aSaving ? 'Saving...' : editingAsset ? 'Save Changes' : 'Add Asset'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={holdModalOpen}
        title={editingHold ? 'Edit Investment Holding' : 'Add Investment Holding'}
        onClose={() => setHoldModalOpen(false)}
      >
        <form onSubmit={saveHolding} className="space-y-4">
          {hError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {hError}
            </p>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="hold-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                Asset Class
              </label>
              <select
                id="hold-type"
                value={hType}
                onChange={(e) => setHType(e.target.value as InvestmentHoldingRecord['assetType'])}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="stock">Stock</option>
                <option value="mutual_fund">Mutual Fund</option>
                <option value="etf">ETF</option>
                <option value="gold">Gold</option>
                <option value="bond">Bond</option>
                <option value="crypto">Crypto</option>
                <option value="deposit">Deposit</option>
              </select>
            </div>
            <div>
              <label htmlFor="hold-symbol" className="block text-[12px] font-semibold text-on-surface mb-1">
                Symbol / Ticker
              </label>
              <input
                id="hold-symbol"
                type="text"
                value={hSymbol}
                onChange={(e) => setHSymbol(e.target.value)}
                placeholder="BBCA"
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface uppercase"
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="hold-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Asset Name
            </label>
            <input
              id="hold-name"
              type="text"
              value={hName}
              onChange={(e) => setHName(e.target.value)}
              placeholder="Bank Central Asia Tbk"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="hold-qty" className="block text-[12px] font-semibold text-on-surface mb-1">
                Quantity
              </label>
              <FormattedNumberInput
                id="hold-qty"
                maxDecimals={6}
                value={hQty}
                onValueChange={(canonical) => setHQty(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="hold-avg" className="block text-[12px] font-semibold text-on-surface mb-1">
                Avg Price ({currency})
              </label>
              <FormattedNumberInput
                id="hold-avg"
                padDecimals={2}
                maxDecimals={2}
                value={hAvg}
                onValueChange={(canonical) => setHAvg(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="hold-curr" className="block text-[12px] font-semibold text-on-surface mb-1">
                Current Price ({currency})
              </label>
              <FormattedNumberInput
                id="hold-curr"
                padDecimals={2}
                maxDecimals={2}
                value={hCurr}
                onValueChange={(canonical) => setHCurr(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setHoldModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={hSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {hSaving ? 'Saving...' : editingHold ? 'Save Changes' : 'Add Holding'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
