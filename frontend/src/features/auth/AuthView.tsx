'use client';

import { useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';

export function AuthView({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    if (!email.trim() || !password) {
      setError('Please enter your email address and password.');
      return;
    }
    if (!isLogin && name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }

    setSubmitting(true);
    const endpoint = isLogin ? '/api/v1/auth/login' : '/api/v1/auth/register';
    const body = isLogin
      ? { email: email.trim(), password }
      : { name: name.trim(), email: email.trim(), password };

    const res = await apiFetch<{ user?: { id: number } }>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setSubmitting(false);

    if (!res.success) {
      setError(res.message || (isLogin ? 'Sign in failed. Check your credentials.' : 'Registration failed.'));
      if (res.errors) setFieldErrors(res.errors);
      return;
    }

    // Full document navigation guarantees the newly set HttpOnly cookie is sent
    // cleanly to SSR without reusing any prefetched unauthenticated redirect.
    window.location.assign('/');
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-surface-container">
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

        <div className="flex flex-col gap-5 max-w-md">
          <h1 className="font-display text-[30px] lg:text-[36px] font-bold leading-tight tracking-tight text-on-sidebar">
            Personal, couple, and business finance in one workspace.
          </h1>
          <p className="text-[14px] leading-relaxed text-dtl-muted-nav">
            Track multi-currency wallets, reconcile transactions, enforce monthly budgets, monitor debts and assets, and export structured CSV or XLSX reports with zero guesswork.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="rounded-[12px] bg-secondary border border-dtl-navy-hover p-3.5">
              <span className="material-symbols-outlined text-primary text-[20px]" aria-hidden="true">
                account_balance_wallet
              </span>
              <p className="mt-2 text-[13px] font-semibold text-on-sidebar">Multi-currency</p>
              <p className="text-[12px] text-dtl-muted-nav mt-0.5">IDR, USD, SGD, EUR, KRW</p>
            </div>
            <div className="rounded-[12px] bg-secondary border border-dtl-navy-hover p-3.5">
              <span className="material-symbols-outlined text-primary text-[20px]" aria-hidden="true">
                shield
              </span>
              <p className="mt-2 text-[13px] font-semibold text-on-sidebar">Double-entry safe</p>
              <p className="text-[12px] text-dtl-muted-nav mt-0.5">Integer minor-unit ledger</p>
            </div>
          </div>
        </div>

        <p className="text-[12px] text-dtl-muted-nav">
          Private allowlist platform | Asia/Jakarta (WIB)
        </p>
      </section>

      <section className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10 bg-surface">
        <div className="w-full max-w-md flex flex-col gap-6">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-display text-[26px] font-bold tracking-tight text-on-surface">
              {isLogin ? 'Sign in to DTL ONE' : 'Create your account'}
            </h2>
            <p className="text-[14px] text-on-surface-variant">
              {isLogin
                ? 'Enter your credentials to access your financial workspaces.'
                : 'Register with an approved email address to get started.'}
            </p>
          </div>

          {!isLogin ? (
            <div
              role="note"
              className="rounded-[12px] bg-warning-bg border border-warning/30 px-4 py-3 flex items-start gap-2.5 text-[13px] text-on-surface"
            >
              <span className="material-symbols-outlined text-warning text-[18px] mt-0.5 shrink-0" aria-hidden="true">
                info
              </span>
              <span>
                Registration is restricted: your email address must already be on the approved allowlist.
              </span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-[12px] bg-expense-bg border border-expense/30 px-4 py-3 flex items-start gap-2.5 text-[13px] text-on-surface"
            >
              <span className="material-symbols-outlined text-expense text-[18px] mt-0.5 shrink-0" aria-hidden="true">
                error
              </span>
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
            {!isLogin ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-name" className="text-[13px] font-medium text-on-surface">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                />
                {fieldErrors.name?.[0] ? (
                  <p className="text-[12px] text-expense">{fieldErrors.name[0]}</p>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-email" className="text-[13px] font-medium text-on-surface">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
              />
              {fieldErrors.email?.[0] ? (
                <p className="text-[12px] text-expense">{fieldErrors.email[0]}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="auth-password" className="text-[13px] font-medium text-on-surface">
                  Password
                </label>
                {isLogin ? (
                  <Link
                    href="/forgot-password"
                    className="text-[12px] font-medium text-on-surface-variant hover:text-on-surface underline underline-offset-2"
                  >
                    Forgot password?
                  </Link>
                ) : null}
              </div>
              <div className="relative flex items-center">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isLogin ? 'Enter your password' : 'Minimum 8 characters'}
                  className="w-full h-11 pl-3.5 pr-11 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              {fieldErrors.password?.[0] ? (
                <p className="text-[12px] text-expense">{fieldErrors.password[0]}</p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="h-11 mt-1 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95 transition-all inline-flex items-center justify-center gap-2"
            >
              <span>{submitting ? (isLogin ? 'Signing in...' : 'Creating account...') : isLogin ? 'Sign In' : 'Create Account'}</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </form>

          <p className="text-[13px] text-on-surface-variant text-center">
            {isLogin ? (
              <>
                Have an invite?{' '}
                <Link href="/register" className="font-semibold text-on-surface underline underline-offset-2">
                  Register account
                </Link>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <Link href="/login" className="font-semibold text-on-surface underline underline-offset-2">
                  Sign in
                </Link>
              </>
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
