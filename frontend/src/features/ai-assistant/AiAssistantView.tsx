'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatShortDate } from '@/lib/formatters/client';

const QUICK_PROMPTS = [
  'Analyze my spending',
  'Check budget status',
  'How is my cash flow?',
  'Savings plan',
  'Draft: Record lunch 45000 from Cash Rupiah',
];

interface DraftTransaction {
  walletId?: number;
  walletName?: string;
  transactionType: 'income' | 'expense';
  categoryId?: number | null;
  categoryName?: string | null;
  description: string;
  amountMinor: number;
  currencyCode?: string;
  transactionDate?: string;
  notes?: string | null;
}

interface AiMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  draftJson: string | null;
  createdAt: string;
}

function parseDraft(raw: string | null): DraftTransaction | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DraftTransaction>;
    if (!parsed || typeof parsed.description !== 'string' || typeof parsed.amountMinor !== 'number') {
      return null;
    }
    return {
      walletId: parsed.walletId,
      walletName: parsed.walletName,
      transactionType: parsed.transactionType === 'income' ? 'income' : 'expense',
      categoryId: parsed.categoryId ?? null,
      categoryName: parsed.categoryName ?? null,
      description: parsed.description,
      amountMinor: parsed.amountMinor,
      currencyCode: parsed.currencyCode || 'IDR',
      transactionDate: parsed.transactionDate,
      notes: parsed.notes ?? null,
    };
  } catch {
    return null;
  }
}

function extractMessages(data: unknown): AiMessage[] {
  if (Array.isArray(data)) return data as AiMessage[];
  if (data && typeof data === 'object' && 'messages' in data) {
    const m = (data as { messages?: unknown }).messages;
    if (Array.isArray(m)) return m as AiMessage[];
  }
  return [];
}

export function AiAssistantView() {
  const { user, bumpDataVersion, refreshShell, notify } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedIds, setConfirmedIds] = useState<Record<number, boolean>>({});
  const [savingDraftId, setSavingDraftId] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<AiMessage[] | { messages: AiMessage[] }>('/api/v1/ai');
    if (!res.success) {
      setError(res.message || 'Failed to load assistant history');
      setLoading(false);
      return;
    }
    setMessages(extractMessages(res.data));
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setInput('');
    const res = await apiFetch<
      AiMessage | { userMessage?: AiMessage; assistantMessage?: AiMessage; messages?: AiMessage[] }
    >('/api/v1/ai', {
      method: 'POST',
      body: JSON.stringify({ prompt: trimmed, message: trimmed }),
    });
    setSending(false);
    if (!res.success) {
      notify(res.message || 'Assistant request failed.', 'error');
      return;
    }
    if (res.data && typeof res.data === 'object' && 'messages' in res.data && Array.isArray(res.data.messages)) {
      setMessages(res.data.messages);
    } else if (
      res.data &&
      typeof res.data === 'object' &&
      'assistantMessage' in res.data &&
      res.data.assistantMessage
    ) {
      const next: AiMessage[] = [];
      if (res.data.userMessage) next.push(res.data.userMessage);
      next.push(res.data.assistantMessage);
      setMessages((prev) => [...prev, ...next]);
    } else {
      await loadHistory();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const confirmDraftTransaction = async (msgId: number, draft: DraftTransaction) => {
    if (!draft.walletId) {
      notify('Draft is missing a wallet ID. Please specify a valid wallet name.', 'error');
      return;
    }
    setSavingDraftId(msgId);
    const res = await apiFetch<{ id: number }>('/api/v1/transactions', {
      method: 'POST',
      body: JSON.stringify({
        walletId: draft.walletId,
        transactionType: draft.transactionType,
        categoryId: draft.categoryId ?? null,
        description: draft.description,
        amountMinor: draft.amountMinor,
        transactionDate: draft.transactionDate || new Date().toISOString(),
        notes: draft.notes || 'Confirmed from DTL ONE local assistant draft',
      }),
    });
    setSavingDraftId(null);
    if (!res.success) {
      notify(res.message || 'Could not save drafted transaction.', 'error');
      return;
    }
    setConfirmedIds((prev) => ({ ...prev, [msgId]: true }));
    notify('Draft confirmed and saved to ledger.', 'success');
    bumpDataVersion();
    void refreshShell();
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-outline rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-sidebar text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              shield
            </span>
          </div>
          <div>
            <h2 className="text-[15px] font-semibold text-on-surface">
              Local Workspace Financial Analyzer
            </h2>
            <p className="text-[12px] text-on-surface-variant">
              All financial data stays local in your SQLite workspace analyzer. Drafted transactions are never saved without your explicit confirmation.
            </p>
          </div>
        </div>
        <StatusBadge tone="income">Local Only</StatusBadge>
      </div>

      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={sending}
            onClick={() => void sendMessage(prompt)}
            className="px-3.5 py-1.5 rounded-full border border-outline-strong bg-surface text-[12px] font-medium text-on-surface hover:bg-primary hover:text-on-primary hover:border-primary transition-colors"
          >
            {prompt}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-16" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadHistory} />
      ) : (
        <div className="bg-surface border border-outline rounded-2xl flex flex-col min-h-[460px] max-h-[calc(100dvh-250px)]">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 ? (
              <EmptyState
                icon="chat"
                title="Start a financial check-in"
                description="Use a quick prompt above or ask about spending, budgets, cash flow, or draft a transaction from plain text."
              />
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const draft = !isUser ? parseDraft(msg.draftJson) : null;
                const confirmed = Boolean(confirmedIds[msg.id]);

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 space-y-3 ${
                        isUser
                          ? 'bg-sidebar text-on-sidebar'
                          : 'bg-surface-container border border-outline text-on-surface'
                      }`}
                    >
                      <p className="text-[13px] whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </p>

                      {draft ? (
                        <div className="rounded-xl bg-surface border border-outline-strong p-3.5 space-y-2.5 text-on-surface">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant flex items-center gap-1">
                              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                receipt_long
                              </span>
                              Transaction Draft
                            </span>
                            <StatusBadge tone={draft.transactionType === 'income' ? 'income' : 'expense'}>
                              {draft.transactionType}
                            </StatusBadge>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-[12px]">
                            <div>
                              <p className="text-on-surface-variant">Description</p>
                              <p className="font-semibold text-on-surface">{draft.description}</p>
                            </div>
                            <div className="text-right">
                              <p className="text-on-surface-variant">Amount</p>
                              <p className="font-bold text-on-surface tabular-nums">
                                {formatMoney(draft.amountMinor, draft.currencyCode || currency)}
                              </p>
                            </div>
                            <div>
                              <p className="text-on-surface-variant">Wallet</p>
                              <p className="font-medium text-on-surface">
                                {draft.walletName || `Wallet #${draft.walletId ?? '?'}`}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-on-surface-variant">Date</p>
                              <p className="font-medium text-on-surface">
                                {draft.transactionDate ? formatShortDate(draft.transactionDate) : 'Today'}
                              </p>
                            </div>
                          </div>
                          {confirmed ? (
                            <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-income">
                              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                check_circle
                              </span>
                              Saved to ledger
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={savingDraftId === msg.id}
                              onClick={() => void confirmDraftTransaction(msg.id, draft)}
                              className="w-full py-2 rounded-[10px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
                            >
                              {savingDraftId === msg.id
                                ? 'Saving...'
                                : 'Confirm & Save Transaction'}
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-outline flex items-center gap-2 bg-surface rounded-b-2xl"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about spending, budgets, or write: Record lunch 45000 from Cash Rupiah"
              aria-label="Message financial assistant"
              className="flex-1 px-3.5 py-2.5 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send message"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                send
              </span>
              {sending ? 'Sending...' : 'Send'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
