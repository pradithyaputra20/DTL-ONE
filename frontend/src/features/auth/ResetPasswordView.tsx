'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { checkPasswordStrength } from '@/lib/auth/accountValidation';

export function ResetPasswordView() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const checks = checkPasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('Reset token is missing. Request a new password reset link.');
      return;
    }
    if (!checks.allValid) {
      setError('Password must be at least 8 characters with at least one uppercase letter and one number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{ reset: boolean }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password, confirmPassword }),
    });
    setSubmitting(false);

    if (!res.success) {
      setError(res.message || 'Unable to reset password.');
      return;
    }
    setDone(true);
  };

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-surface-container">
      <div className="w-full max-w-md bg-surface border border-outline rounded-2xl p-8 flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <img
            src="/brand/logo-dithsya.png"
            alt="DTL ONE"
            width={36}
            height={36}
            className="w-9 h-9 rounded-[8px] object-contain bg-surface-container p-0.5"
          />
          <span className="font-display text-[20px] font-bold text-on-surface">
            DTL ONE<span className="text-primary">.</span>
          </span>
        </div>

        {done ? (
          <div className="flex flex-col gap-4">
            <div className="w-12 h-12 rounded-full bg-income-bg text-income flex items-center justify-center">
              <span className="material-symbols-outlined text-[26px]" aria-hidden="true">check_circle</span>
            </div>
            <div>
              <h1 className="font-display text-[22px] font-bold text-on-surface">Password reset complete</h1>
              <p className="text-[14px] text-on-surface-variant mt-1">
                Your password has been updated and previous sessions were signed out for security.
              </p>
            </div>
            <Link
              href="/login"
              className="h-11 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold flex items-center justify-center hover:brightness-95"
            >
              Sign in with new password
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
            <div>
              <h1 className="font-display text-[22px] font-bold text-on-surface">Set new password</h1>
              <p className="text-[13px] text-on-surface-variant mt-1">
                Choose a new password with at least one uppercase letter and one number.
              </p>
            </div>

            {error ? (
              <div role="alert" className="rounded-[10px] bg-expense-bg border border-expense/30 px-3.5 py-2.5 text-[13px] text-on-surface">
                {error}
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="new-pw" className="text-[13px] font-medium text-on-surface">
                New Password
              </label>
              <div className="relative flex items-center">
                <input
                  id="new-pw"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full h-11 pl-3.5 pr-11 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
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
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                <span className={checks.minLength ? 'text-income font-medium' : 'text-on-surface-variant'}>
                  {checks.minLength ? '✓' : '•'} Min 8 chars
                </span>
                <span className={checks.hasUppercase ? 'text-income font-medium' : 'text-on-surface-variant'}>
                  {checks.hasUppercase ? '✓' : '•'} Uppercase
                </span>
                <span className={checks.hasNumber ? 'text-income font-medium' : 'text-on-surface-variant'}>
                  {checks.hasNumber ? '✓' : '•'} Number
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="confirm-pw" className="text-[13px] font-medium text-on-surface">
                Confirm New Password
              </label>
              <input
                id="confirm-pw"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="h-11 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95"
            >
              {submitting ? 'Updating...' : 'Update Password'}
            </button>

            <Link
              href="/forgot-password"
              className="text-center text-[13px] font-medium text-on-surface-variant hover:text-on-surface underline underline-offset-2"
            >
              Request a new reset link
            </Link>
          </form>
        )}
      </div>
    </div>
  );
}
