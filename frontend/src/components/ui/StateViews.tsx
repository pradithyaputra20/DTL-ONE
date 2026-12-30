'use client';

import { useEffect } from 'react';

export function LoadingSkeleton({ rows = 4, height = 'h-14' }: { rows?: number; height?: string }) {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`dtl-skeleton w-full ${height} rounded-md`} />
      ))}
    </div>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-surface border border-outline rounded-lg px-6 py-10 text-center flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-full bg-surface-container-high text-on-surface-variant flex items-center justify-center">
        <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
          {icon}
        </span>
      </div>
      <h3 className="text-[16px] font-semibold text-on-surface">{title}</h3>
      <p className="text-[13px] text-on-surface-variant max-w-sm">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function ErrorState({
  title = 'Could not load data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="bg-expense-bg border border-expense/30 rounded-lg px-5 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined text-expense mt-0.5" aria-hidden="true">
          error
        </span>
        <div>
          <h3 className="text-[15px] font-semibold text-on-surface">{title}</h3>
          <p className="text-[13px] text-on-surface-variant mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center justify-center px-4 py-2 rounded-[10px] bg-surface border border-outline-strong text-on-surface text-[13px] font-semibold hover:bg-surface-container-high transition-colors"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--dtl-scrim)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`dtl-modal-enter dtl-glass w-full ${maxWidth} max-h-[90vh] overflow-y-auto text-on-surface border border-outline rounded-lg`}
        style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
      >
        <div className="px-5 py-4 border-b border-outline flex items-center justify-between gap-3 sticky top-0 dtl-glass z-10">
          <h2 className="text-[17px] font-semibold text-on-surface">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-8 h-8 rounded-full bg-surface-container border border-outline text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: 'income' | 'expense' | 'warning' | 'neutral' | 'lime';
  children: React.ReactNode;
}) {
  const styles: Record<typeof tone, string> = {
    income: 'bg-income-bg text-income',
    expense: 'bg-expense-bg text-expense',
    warning: 'bg-warning-bg text-warning',
    neutral: 'bg-surface-container-high text-on-surface-variant',
    lime: 'bg-primary text-on-primary',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${styles[tone]}`}>
      {children}
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm Delete',
  cancelLabel = 'Cancel',
  danger = true,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <div className="flex flex-col gap-5">
        <p className="text-[14px] text-on-surface-variant leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="h-10 px-4 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`h-10 px-4 rounded-[10px] text-[13px] font-semibold transition-all ${
              danger
                ? 'bg-expense text-white hover:brightness-95'
                : 'bg-primary text-on-primary hover:brightness-95'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
