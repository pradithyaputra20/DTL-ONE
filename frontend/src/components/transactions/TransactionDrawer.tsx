'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppContext, type DrawerPrefill } from '@/components/layout/AppContext';
import { CategoryIcon, isEmojiIcon } from '@/components/ui/CategoryIcon';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { apiFetch } from '@/lib/api/client';
import { evaluateClientCalc, formatMoney } from '@/lib/formatters/client';
import {
  formatCanonicalToIndonesian,
  formatIndonesianBlur,
  formatLiveIndonesianInput,
  parsePastedIndonesianNumber,
  stripRedundantTrailingZeros,
} from '@/lib/formatters/indonesianNumber';
import type { CategoryRecord, TransactionRecord, WalletRecord } from '@/types/finance';

type DrawerMode = 'out' | 'in' | 'transfer' | 'adjustment';

const MODE_TABS: Array<{ id: DrawerMode; label: string; icon: string }> = [
  { id: 'out', label: 'Out', icon: 'arrow_upward' },
  { id: 'in', label: 'In', icon: 'arrow_downward' },
  { id: 'transfer', label: 'Transfer', icon: 'swap_horiz' },
  { id: 'adjustment', label: 'Adjust', icon: 'tune' },
];

const CALC_KEYS = ['(', ')', '÷', 'C', '7', '8', '9', '×', '4', '5', '6', '-', '1', '2', '3', '+', '0', ',', '000', '='];

function nowJakartaDateTimeLocal(): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    });
    const parts = fmt.formatToParts(new Date());
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
  } catch {
    return new Date().toISOString().slice(0, 16);
  }
}

function toDateTimeLocalValue(iso: string): string {
  if (!iso) return nowJakartaDateTimeLocal();
  if (iso.length === 10) return `${iso}T09:00`;
  return iso.slice(0, 16);
}

function toWibIso(localValue: string): string {
  if (!localValue) return `${nowJakartaDateTimeLocal()}:00+07:00`;
  return localValue.length === 16 ? `${localValue}:00+07:00` : localValue;
}

export function TransactionDrawer({
  open,
  prefill,
  onClose,
}: {
  open: boolean;
  prefill?: DrawerPrefill;
  onClose: () => void;
}) {
  const { activeWorkspaceId, dataVersion, bumpDataVersion, notify } = useAppContext();

  const [mode, setMode] = useState<DrawerMode>('out');
  const [amountInput, setAmountInput] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [walletId, setWalletId] = useState<string>('');
  const [destinationWalletId, setDestinationWalletId] = useState<string>('');
  const [transferFee, setTransferFee] = useState<string>('');
  const [adjustmentDirection, setAdjustmentDirection] = useState<'increase' | 'decrease'>('increase');
  const [adjustmentReason, setAdjustmentReason] = useState<string>('');
  const [dateTime, setDateTime] = useState<string>(() => nowJakartaDateTimeLocal());
  const [notes, setNotes] = useState<string>('');
  const [tagsInput, setTagsInput] = useState<string>('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [showCalc, setShowCalc] = useState<boolean>(false);

  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loadingRefs, setLoadingRefs] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isEditing = Boolean(prefill?.transactionId);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    const [walletRes, catRes] = await Promise.all([
      apiFetch<WalletRecord[] | { wallets?: WalletRecord[] }>('/api/v1/wallets'),
      apiFetch<CategoryRecord[] | { categories?: CategoryRecord[] }>('/api/v1/categories'),
    ]);

    let loadedWallets: WalletRecord[] = [];
    if (walletRes.success && walletRes.data) {
      loadedWallets = Array.isArray(walletRes.data)
        ? walletRes.data
        : Array.isArray(walletRes.data.wallets)
          ? walletRes.data.wallets
          : [];
    }
    setWallets(loadedWallets);

    let loadedCats: CategoryRecord[] = [];
    if (catRes.success && catRes.data) {
      loadedCats = Array.isArray(catRes.data)
        ? catRes.data
        : Array.isArray(catRes.data.categories)
          ? catRes.data.categories
          : [];
    }
    setCategories(loadedCats);
    setLoadingRefs(false);

    return { loadedWallets, loadedCats };
  }, []);

  const resetForm = useCallback(
    (nextPrefill: DrawerPrefill | undefined, loadedWallets: WalletRecord[]) => {
      setError(null);
      setReceiptFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setMode(nextPrefill?.mode ?? 'out');
      setAmountInput(nextPrefill?.amount ?? '');
      setDescription(nextPrefill?.description ?? '');
      setCategoryId(nextPrefill?.categoryId ? String(nextPrefill.categoryId) : '');
      const defaultWallet = nextPrefill?.walletId ?? loadedWallets[0]?.id;
      setWalletId(defaultWallet ? String(defaultWallet) : '');
      const altWallet =
        nextPrefill?.destinationWalletId ??
        loadedWallets.find((w) => w.id !== defaultWallet)?.id;
      setDestinationWalletId(altWallet ? String(altWallet) : '');
      setTransferFee('');
      setAdjustmentDirection('increase');
      setAdjustmentReason('');
      setDateTime(nextPrefill?.date ? toDateTimeLocalValue(nextPrefill.date) : nowJakartaDateTimeLocal());
      setNotes(nextPrefill?.notes ?? '');
      setTagsInput('');
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    let active = true;

    const init = async () => {
      const { loadedWallets } = await loadRefs();
      if (!active) return;

      if (prefill?.transactionId) {
        const txRes = await apiFetch<TransactionRecord>(`/api/v1/transactions/${prefill.transactionId}`);
        if (!active) return;
        if (txRes.success && txRes.data) {
          const tx = txRes.data;
          setMode(
            tx.transactionType === 'income' || tx.transactionType === 'debt_receipt'
              ? 'in'
              : tx.transactionType === 'transfer'
                ? 'transfer'
                : tx.transactionType === 'balance_adjustment'
                  ? 'adjustment'
                  : 'out'
          );
          setAmountInput(String(tx.amountMinor / 100));
          setDescription(tx.description);
          setCategoryId(tx.categoryId ? String(tx.categoryId) : '');
          setWalletId(String(tx.walletId));
          setDestinationWalletId(tx.destinationWalletId ? String(tx.destinationWalletId) : '');
          setAdjustmentDirection(tx.adjustmentDirection ?? 'increase');
          setAdjustmentReason(tx.notes ?? '');
          setDateTime(toDateTimeLocalValue(tx.transactionDate));
          setNotes(tx.notes ?? '');
          setTagsInput(tx.tags.join(', '));
          setError(null);
          return;
        }
      }
      resetForm(prefill, loadedWallets);
    };

    void init();
    return () => {
      active = false;
    };
  }, [open, prefill, activeWorkspaceId, dataVersion, loadRefs, resetForm]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredCategories = useMemo(() => {
    const targetType = mode === 'in' ? 'income' : 'expense';
    return categories.filter((c) => c.type === targetType);
  }, [categories, mode]);

  const favoriteCategories = useMemo(() => {
    const favs = filteredCategories.filter((c) => c.isFavorite);
    return (favs.length >= 4 ? favs : filteredCategories).slice(0, 4);
  }, [filteredCategories]);

  const selectedWallet = wallets.find((w) => String(w.id) === walletId);
  const previewAmount = evaluateClientCalc(amountInput);

  const handleCalcKey = (key: string) => {
    if (key === 'C') {
      setAmountInput('');
      return;
    }
    if (key === '=') {
      const evaluated = evaluateClientCalc(amountInput);
      if (evaluated !== null) {
        setAmountInput(
          formatCanonicalToIndonesian(evaluated, {
            allowDecimal: true,
            allowNegative: false,
            maxDecimals: 2,
            padDecimals: 2,
          })
        );
      }
      return;
    }
    setAmountInput((prev) => {
      const next = `${prev}${key}`;
      if (/[+\-*/×÷()]/.test(next)) return next;
      return formatLiveIndonesianInput(next, next.length, {
        allowDecimal: true,
        allowNegative: false,
        maxDecimals: 2,
      }).formatted;
    });
  };

  const handleSave = async (addAnother: boolean) => {
    setError(null);
    const evaluated = evaluateClientCalc(amountInput);
    if (evaluated === null || evaluated <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }

    const wId = Number(walletId);
    if (!Number.isInteger(wId) || wId <= 0) {
      setError('Select a wallet.');
      return;
    }

    const isoDate = toWibIso(dateTime);
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      if (isEditing && prefill?.transactionId) {
        const res = await apiFetch<TransactionRecord>(`/api/v1/transactions/${prefill.transactionId}`, {
          method: 'PUT',
          body: JSON.stringify({
            walletId: wId,
            categoryId: categoryId ? Number(categoryId) : null,
            description: description.trim() || (mode === 'in' ? 'Income' : 'Expense'),
            amount: evaluated,
            transactionDate: isoDate,
            notes: notes.trim() || null,
            tags,
          }),
        });
        if (!res.success) {
          setError(res.message || 'Failed to update transaction.');
          return;
        }
        if (receiptFile) {
          notify('Receipt upload is supported when creating a new entry.', 'info');
        }
        notify('Transaction updated', 'success');
        bumpDataVersion();
        onClose();
        return;
      }

      if (mode === 'transfer') {
        const destId = Number(destinationWalletId);
        if (!Number.isInteger(destId) || destId <= 0) {
          setError('Select a destination wallet.');
          return;
        }
        if (destId === wId) {
          setError('Source and destination wallets must be different.');
          return;
        }
        const feeVal = transferFee.trim() ? evaluateClientCalc(transferFee) ?? 0 : 0;
        if (feeVal < 0) {
          setError('Transfer fee cannot be negative.');
          return;
        }

        const res = await apiFetch<{ outTxId?: number; id?: number }>('/api/v1/wallets/transfer', {
          method: 'POST',
          body: JSON.stringify({
            sourceWalletId: wId,
            destinationWalletId: destId,
            amount: evaluated,
            fee: feeVal > 0 ? feeVal : 0,
            date: isoDate,
            description: description.trim() || undefined,
            notes: notes.trim() || null,
          }),
        });
        if (!res.success) {
          setError(res.message || 'Failed to record transfer.');
          return;
        }
        notify('Transfer recorded', 'success');
      } else if (mode === 'adjustment') {
        if (!adjustmentReason.trim()) {
          setError('Balance adjustment requires a reason.');
          return;
        }
        const res = await apiFetch<{ id?: number }>(`/api/v1/wallets/${wId}/adjust-balance`, {
          method: 'POST',
          body: JSON.stringify({
            direction: adjustmentDirection,
            amount: evaluated,
            reason: adjustmentReason.trim(),
            date: isoDate,
          }),
        });
        if (!res.success) {
          setError(res.message || 'Failed to adjust balance.');
          return;
        }
        notify('Balance adjustment recorded', 'success');
      } else {
        let res;
        if (receiptFile) {
          const form = new FormData();
          form.append('walletId', String(wId));
          form.append('transactionType', mode === 'in' ? 'income' : 'expense');
          if (categoryId) form.append('categoryId', categoryId);
          form.append('description', description.trim() || (mode === 'in' ? 'Income' : 'Expense'));
          form.append('amount', String(evaluated));
          form.append('transactionDate', isoDate);
          if (notes.trim()) form.append('notes', notes.trim());
          if (tags.length > 0) form.append('tags', JSON.stringify(tags));
          form.append('receipt', receiptFile);
          res = await apiFetch<{ id?: number }>('/api/v1/transactions', {
            method: 'POST',
            body: form,
          });
        } else {
          res = await apiFetch<{ id?: number }>('/api/v1/transactions', {
            method: 'POST',
            body: JSON.stringify({
              walletId: wId,
              transactionType: mode === 'in' ? 'income' : 'expense',
              categoryId: categoryId ? Number(categoryId) : null,
              description: description.trim() || (mode === 'in' ? 'Income' : 'Expense'),
              amount: evaluated,
              transactionDate: isoDate,
              notes: notes.trim() || null,
              tags,
            }),
          });
        }
        if (!res.success) {
          setError(res.message || 'Failed to save transaction.');
          return;
        }
        notify(mode === 'in' ? 'Income recorded' : 'Expense recorded', 'success');
      }

      bumpDataVersion();
      if (addAnother) {
        resetForm({ mode, walletId: wId }, wallets);
      } else {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'var(--dtl-scrim)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? 'Edit transaction' : 'Record transaction'}
        className="dtl-drawer-enter w-full sm:max-w-md h-full bg-surface text-on-surface border-l border-outline flex flex-col"
        style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
      >
        <div className="px-5 py-4 border-b border-outline flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-[18px] font-bold text-on-surface">
              {isEditing ? 'Edit Transaction' : 'Record Transaction'}
            </h2>
            <p className="text-[12px] text-on-surface-variant">
              {isEditing ? 'Update ledger details and recalculate wallet balance.' : 'Add an entry with instant balance sync.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction drawer"
            className="dtl-tap w-9 h-9 rounded-full bg-surface-container border border-outline text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave(false);
          }}
          className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4"
        >
          <div role="tablist" aria-label="Transaction mode" className="grid grid-cols-4 gap-1 p-1 rounded-full bg-surface-container border border-outline">
            {MODE_TABS.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={isEditing && tab.id !== mode}
                  onClick={() => {
                    setMode(tab.id);
                    setCategoryId('');
                    setError(null);
                  }}
                  className={`h-9 rounded-full text-[12px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                    active
                      ? 'bg-secondary text-on-secondary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-[12px] bg-surface-container border border-outline p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="tx-amount" className="text-[12px] font-semibold uppercase tracking-wider text-on-surface-variant">
                Amount ({selectedWallet?.currencyCode ?? 'IDR'})
              </label>
              <button
                type="button"
                onClick={() => setShowCalc((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-on-surface hover:opacity-80"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  calculate
                </span>
                <span>{showCalc ? 'Hide keypad' : 'Keypad'}</span>
              </button>
            </div>
            <input
              id="tx-amount"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onFocus={() => {
                if (amountInput && !/[+\-*/×÷()]/.test(amountInput) && amountInput.includes(',')) {
                  setAmountInput(stripRedundantTrailingZeros(amountInput));
                }
              }}
              onBlur={() => {
                if (!amountInput.trim() || /[+\-*/×÷()]/.test(amountInput)) return;
                const blurred = formatIndonesianBlur(amountInput, {
                  allowDecimal: true,
                  allowNegative: false,
                  maxDecimals: 2,
                  padDecimals: 2,
                });
                if (blurred.formatted) setAmountInput(blurred.formatted);
              }}
              onKeyDown={(e) => {
                if (/[+\-*/×÷()]/.test(amountInput)) return;
                const el = e.currentTarget;
                if (e.key === 'Backspace' && el.selectionStart !== null && el.selectionStart === el.selectionEnd) {
                  const pos = el.selectionStart;
                  if (pos >= 2 && el.value[pos - 1] === '.') {
                    e.preventDefault();
                    const nextRaw = `${el.value.slice(0, pos - 2)}${el.value.slice(pos)}`;
                    const res = formatLiveIndonesianInput(nextRaw, pos - 2, {
                      allowDecimal: true,
                      allowNegative: false,
                      maxDecimals: 2,
                    });
                    setAmountInput(res.formatted);
                    requestAnimationFrame(() => {
                      try {
                        el.setSelectionRange(res.nextCursor, res.nextCursor);
                      } catch {
                        // ignore selection errors
                      }
                    });
                  }
                }
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text');
                if (!pasted || /[+\-*/×÷()]/.test(pasted)) return;
                e.preventDefault();
                const parsed = parsePastedIndonesianNumber(pasted, {
                  allowDecimal: true,
                  allowNegative: false,
                  maxDecimals: 2,
                });
                setAmountInput(parsed.formatted);
              }}
              onChange={(e) => {
                const raw = e.target.value;
                if (!raw.trim()) {
                  setAmountInput('');
                  return;
                }
                if (/[+\-*/×÷()]/.test(raw)) {
                  setAmountInput(raw);
                  return;
                }
                const el = e.currentTarget;
                const cursor = el.selectionStart ?? raw.length;
                const res = formatLiveIndonesianInput(raw, cursor, {
                  allowDecimal: true,
                  allowNegative: false,
                  maxDecimals: 2,
                });
                setAmountInput(res.formatted);
                requestAnimationFrame(() => {
                  try {
                    el.setSelectionRange(res.nextCursor, res.nextCursor);
                  } catch {
                    // ignore selection errors
                  }
                });
              }}
              placeholder="0,00"
              className="w-full h-14 px-3 rounded-[10px] bg-surface border border-outline-strong text-center font-display text-[28px] font-bold tracking-tight text-on-surface tabular-nums placeholder:text-on-surface-variant/50"
            />
            {previewAmount !== null && /[+\-*/×÷()]/.test(amountInput) ? (
              <p className="text-center text-[12px] text-on-surface-variant tabular-nums">
                Evaluates to{' '}
                <strong className="text-on-surface">
                  {formatMoney(Math.round(previewAmount * 100), selectedWallet?.currencyCode ?? 'IDR')}
                </strong>
              </p>
            ) : null}

            {showCalc ? (
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {CALC_KEYS.map((key) => {
                  const isEqual = key === '=';
                  const isClear = key === 'C';
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleCalcKey(key)}
                      className={`h-10 rounded-[8px] font-mono text-[14px] font-medium transition-colors tabular-nums ${
                        isEqual
                          ? 'bg-primary text-on-primary font-bold'
                          : isClear
                            ? 'bg-expense-bg text-expense'
                            : 'bg-surface border border-outline text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      {key}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {error ? (
            <div role="alert" className="rounded-[10px] bg-expense-bg border border-expense/30 px-3.5 py-2.5 text-[13px] text-on-surface flex items-start gap-2">
              <span className="material-symbols-outlined text-expense text-[18px] mt-0.5 shrink-0" aria-hidden="true">
                error
              </span>
              <span>{error}</span>
            </div>
          ) : null}

          {loadingRefs ? (
            <div className="dtl-skeleton h-10 rounded-[10px]" />
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="tx-wallet" className="text-[13px] font-medium text-on-surface">
                  {mode === 'transfer' ? 'From wallet' : 'Wallet'}
                </label>
                <select
                  id="tx-wallet"
                  value={walletId}
                  onChange={(e) => setWalletId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                >
                  <option value="">Select wallet...</option>
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({formatMoney(w.currentBalanceMinor, w.currencyCode)})
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'transfer' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="tx-dest-wallet" className="text-[13px] font-medium text-on-surface">
                      To wallet
                    </label>
                    <select
                      id="tx-dest-wallet"
                      value={destinationWalletId}
                      onChange={(e) => setDestinationWalletId(e.target.value)}
                      className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                    >
                      <option value="">Select wallet...</option>
                      {wallets
                        .filter((w) => String(w.id) !== walletId)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.currencyCode})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="tx-fee" className="text-[13px] font-medium text-on-surface">
                      Transfer fee (optional)
                    </label>
                    <FormattedNumberInput
                      id="tx-fee"
                      padDecimals={2}
                      maxDecimals={2}
                      value={transferFee}
                      onValueChange={(canonical) => setTransferFee(canonical)}
                      placeholder="0,00"
                      className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
                    />
                  </div>
                </div>
              ) : null}

              {mode === 'adjustment' ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-on-surface">Direction</span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['increase', 'decrease'] as const).map((dir) => (
                        <button
                          key={dir}
                          type="button"
                          onClick={() => setAdjustmentDirection(dir)}
                          className={`h-10 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                            adjustmentDirection === dir
                              ? dir === 'increase'
                                ? 'bg-income-bg border-income text-income'
                                : 'bg-expense-bg border-expense text-expense'
                              : 'bg-surface border-outline text-on-surface-variant'
                          }`}
                        >
                          {dir === 'increase' ? 'Increase balance' : 'Decrease balance'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="tx-adj-reason" className="text-[13px] font-medium text-on-surface">
                      Reason (required)
                    </label>
                    <input
                      id="tx-adj-reason"
                      type="text"
                      value={adjustmentReason}
                      onChange={(e) => setAdjustmentReason(e.target.value)}
                      placeholder="Reconciliation with bank statement"
                      className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                    />
                  </div>
                </div>
              ) : null}

              {mode !== 'adjustment' ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="tx-desc" className="text-[13px] font-medium text-on-surface">
                    Description
                  </label>
                  <input
                    id="tx-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={mode === 'in' ? 'Salary or client payment' : mode === 'transfer' ? 'Top-up Cash Wallet' : 'Lunch, groceries, bill...'}
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  />
                </div>
              ) : null}

              {mode === 'out' || mode === 'in' ? (
                <div className="flex flex-col gap-2">
                  <label htmlFor="tx-category" className="text-[13px] font-medium text-on-surface">
                    Category
                  </label>
                  {favoriteCategories.length > 0 ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      {favoriteCategories.map((cat) => {
                        const selected = categoryId === String(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setCategoryId(String(cat.id))}
                            className={`px-2.5 py-2 rounded-[10px] border text-left flex items-center gap-2 text-[12px] font-medium transition-colors ${
                              selected
                                ? 'bg-dtl-light-blue border-secondary text-on-surface font-semibold'
                                : 'bg-surface border-outline text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                            }`}
                          >
                            <CategoryIcon icon={cat.icon} sizeClass="text-[16px]" className="shrink-0" />
                            <span className="truncate">{cat.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                  <select
                    id="tx-category"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="">Uncategorized</option>
                    {filteredCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {isEmojiIcon(cat.icon) ? `${cat.icon} ` : ''}
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="tx-datetime" className="text-[13px] font-medium text-on-surface">
                  Date & time (WIB)
                </label>
                <input
                  id="tx-datetime"
                  type="datetime-local"
                  value={dateTime}
                  onChange={(e) => setDateTime(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="tx-notes" className="text-[13px] font-medium text-on-surface">
                  Notes
                </label>
                <textarea
                  id="tx-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional context or reference number"
                  className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface resize-none"
                />
              </div>

              {mode === 'out' || mode === 'in' ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="tx-tags" className="text-[13px] font-medium text-on-surface">
                    Tags (comma-separated)
                  </label>
                  <input
                    id="tx-tags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="work, reimbursable, december"
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  />
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="tx-receipt" className="text-[13px] font-medium text-on-surface">
                  Receipt attachment
                </label>
                <input
                  ref={fileInputRef}
                  id="tx-receipt"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                  className="text-[12px] text-on-surface-variant file:mr-3 file:px-3 file:py-1.5 file:rounded-[8px] file:border file:border-outline-strong file:bg-surface-container file:text-[12px] file:font-semibold file:text-on-surface hover:file:bg-surface-container-high"
                />
                {receiptFile ? (
                  <p className="text-[12px] text-on-surface-variant truncate">
                    Selected: {receiptFile.name}
                  </p>
                ) : null}
              </div>
            </>
          )}

          <div className="pt-2 mt-auto flex flex-col gap-2 sticky bottom-0 bg-surface pb-1 border-t border-outline">
            <button
              type="submit"
              disabled={saving}
              className="h-11 mt-2 w-full rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95 transition-all"
            >
              {saving ? 'Saving...' : isEditing ? 'Update Transaction' : 'Save Transaction'}
            </button>
            {!isEditing ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(true)}
                className="h-10 w-full rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container transition-colors"
              >
                Save & Add Another
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
