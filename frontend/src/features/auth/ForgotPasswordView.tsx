'use client';

import { useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';

export function ForgotPasswordView() {
  const [identifier, setIdentifier] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [resetPreviewUrl, setResetPreviewUrl] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfirmation(null);
    setResetPreviewUrl(null);

    if (!identifier.trim()) {
      setError('Please enter your email address or @DTL.Id username.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{ requested: boolean; resetPreviewUrl?: string }>(
      '/api/v1/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim() }),
      }
    );
    setSubmitting(false);

    if (!res.success) {
      setError(res.message || 'Unable to process your request.');
      return;
    }

    setConfirmation(
      res.message ||
        'If an account exists for that identifier, password reset instructions have been queued.'
    );
    if (res.data?.resetPreviewUrl) {
      setResetPreviewUrl(res.data.resetPreviewUrl);
    }
  };

  return (
    <div className="min-h-[100dvh] grid grid-cols-1 lg:grid-cols-12 bg-surface-container">
      <section className="lg:col-span-5 bg-sidebar text-on-sidebar p-8 lg:p-12 flex flex-col justify-between gap-10 border-b lg:border-b-0 lg:border-r border-dtl-navy-hover">
        <div className="flex items-center gap-3">
          <img
            src="/brand/logo-dithsya.png"
            alt="DTL ONE official brand mark"
            width={44}
            height={44}
            fetchPriority="high"
            className="w-11 h-11 rounded-[10px] object-contain bg-surface p-1 shrink-0"
          />
          <span className="font-display text-[22px] font-bold tracking-tight text-on-sidebar">
            DTL ONE<span className="text-primary">.</span>
          </span>
        </div>

        <div className="flex flex-col gap-4 max-w-md">
          <h1 className="font-display text-[30px] lg:text-[34px] font-bold leading-tight tracking-tight text-on-sidebar">
            Recover access to your workspace.
          </h1>
          <p className="text-[14px] leading-relaxed text-dtl-muted-nav">
            Enter the email address or @DTL.Id username associated with your DTL ONE account.
          </p>
        </div>

        <p className="text-[12px] text-dtl-muted-nav">
          DTL ONE Platform | Asia/Jakarta (WIB)
        </p>
      </section>

      <section className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10 bg-surface">
        <div className="w-full max-w-md flex flex-col gap-6">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-display text-[26px] font-bold tracking-tight text-on-surface">
              Forgot password
            </h2>
            <p className="text-[14px] text-on-surface-variant">
              We will queue password reset instructions if your account is active.
            </p>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-[12px] bg-expense-bg border border-expense/30 px-4 py-3 text-[13px] text-on-surface"
            >
              {error}
            </div>
          ) : null}

          {confirmation ? (
            <div
              role="status"
              className="rounded-[12px] bg-income-bg border border-income/30 px-4 py-3 text-[13px] text-on-surface flex flex-col gap-2"
            >
              <span>{confirmation}</span>
              {resetPreviewUrl ? (
                <Link
                  href={resetPreviewUrl}
                  className="font-semibold underline underline-offset-2 text-on-surface"
                >
                  Open password reset page
                </Link>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="reset-email" className="text-[13px] font-medium text-on-surface">
                Email or @DTL.Id Account
              </label>
              <input
                id="reset-email"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="name@example.com or AccountName@DTL.Id"
                className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="h-11 mt-1 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95 transition-all"
            >
              {submitting ? 'Submitting...' : 'Send Reset Instructions'}
            </button>
          </form>

          <p className="text-[13px] text-on-surface-variant text-center">
            Remembered your password?{' '}
            <Link href="/login" className="font-semibold text-on-surface underline underline-offset-2">
              Back to Sign In
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
