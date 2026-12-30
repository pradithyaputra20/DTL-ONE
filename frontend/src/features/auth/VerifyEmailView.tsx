'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';

type ViewState = 'idle' | 'sent' | 'verifying' | 'verified' | 'expired' | 'invalid';

export function VerifyEmailView() {
  const searchParams = useSearchParams();
  const tokenParam = searchParams.get('token') ?? '';
  const statusParam = searchParams.get('status') ?? '';
  const emailParam = searchParams.get('email') ?? '';
  const approvalParam = searchParams.get('approval') ?? '';
  const previewToken = searchParams.get('previewToken') ?? '';

  const [state, setState] = useState<ViewState>(() => {
    if (tokenParam) return 'verifying';
    if (statusParam === 'sent') return 'sent';
    if (statusParam === 'expired') return 'expired';
    if (statusParam === 'verified') return 'verified';
    return 'idle';
  });
  const [email, setEmail] = useState(emailParam);
  const [message, setMessage] = useState('');
  const [resending, setResending] = useState(false);
  const [resendPreviewUrl, setResendPreviewUrl] = useState<string | null>(
    previewToken ? `/verify-email?token=${encodeURIComponent(previewToken)}` : null
  );

  useEffect(() => {
    if (!tokenParam) return;
    let active = true;
    setState('verifying');
    void (async () => {
      const res = await apiFetch<{ status?: string; email?: string }>('/api/v1/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: tokenParam }),
      });
      if (!active) return;
      if (res.success) {
        setState('verified');
        setMessage(res.message || 'Email verified successfully.');
        if (res.data?.email) setEmail(res.data.email);
      } else {
        const errStatus = res.errors?.status?.[0];
        if (errStatus === 'expired') {
          setState('expired');
          if (res.errors?.email?.[0]) setEmail(res.errors.email[0]);
        } else {
          setState('invalid');
        }
        setMessage(res.message || 'Verification failed.');
      }
    })();
    return () => {
      active = false;
    };
  }, [tokenParam]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setResending(true);
    setMessage('');
    const res = await apiFetch<{ sent?: boolean; alreadyVerified?: boolean; verificationPreviewUrl?: string }>(
      '/api/v1/auth/verify-email',
      {
        method: 'POST',
        body: JSON.stringify({ action: 'resend', email: email.trim() }),
      }
    );
    setResending(false);
    if (res.success) {
      if (res.data?.alreadyVerified) {
        setState('verified');
      } else {
        setState('sent');
      }
      setMessage(res.message || 'Verification email resent.');
      if (res.data?.verificationPreviewUrl) {
        setResendPreviewUrl(res.data.verificationPreviewUrl);
      }
    } else {
      setMessage(res.message || 'Could not resend verification email.');
    }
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

        {state === 'verifying' ? (
          <div className="flex flex-col items-center text-center gap-3 py-6">
            <div className="dtl-skeleton w-12 h-12 rounded-full" />
            <h1 className="font-display text-[22px] font-bold text-on-surface">Verifying your email...</h1>
            <p className="text-[13px] text-on-surface-variant">Checking your verification token securely.</p>
          </div>
        ) : state === 'verified' ? (
          <div className="flex flex-col gap-4">
            <div className="w-12 h-12 rounded-full bg-income-bg text-income flex items-center justify-center">
              <span className="material-symbols-outlined text-[26px]" aria-hidden="true">check_circle</span>
            </div>
            <div>
              <h1 className="font-display text-[22px] font-bold text-on-surface">Email verified</h1>
              <p className="text-[14px] text-on-surface-variant mt-1">
                {message || 'Your account is active and ready to sign in.'}
              </p>
            </div>
            <Link
              href="/login"
              className="h-11 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold flex items-center justify-center hover:brightness-95"
            >
              Proceed to Login
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div
              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                state === 'expired' || state === 'invalid'
                  ? 'bg-expense-bg text-expense'
                  : 'bg-warning-bg text-warning'
              }`}
            >
              <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
                {state === 'expired' || state === 'invalid' ? 'mark_email_unread' : 'forward_to_inbox'}
              </span>
            </div>

            <div>
              <h1 className="font-display text-[22px] font-bold text-on-surface">
                {state === 'sent'
                  ? 'Verification email sent'
                  : state === 'expired'
                    ? 'Verification link expired'
                    : state === 'invalid'
                      ? 'Invalid verification link'
                      : 'Verify your email'}
              </h1>
              <p className="text-[14px] text-on-surface-variant mt-1">
                {message ||
                  (state === 'sent'
                    ? `We sent a verification link to ${email || 'your email address'}. Open it to activate your account.`
                    : 'Request a fresh verification link below to activate your DTL ONE account.')}
              </p>
            </div>

            {approvalParam === 'pending' ? (
              <div className="rounded-[10px] bg-warning-bg border border-warning/30 px-3.5 py-2.5 text-[12px] text-on-surface">
                Your request for <strong>Super Admin</strong> access is pending approval by an existing Super Admin. You can sign in as Admin after verifying your email.
              </div>
            ) : null}

            {resendPreviewUrl ? (
              <div className="rounded-[10px] bg-surface-container border border-outline px-3.5 py-3 text-[12px] text-on-surface flex flex-col gap-2">
                <span className="text-on-surface-variant">
                  SMTP mail delivery is not configured in this environment. Use this direct verification link:
                </span>
                <Link
                  href={resendPreviewUrl}
                  className="font-semibold underline underline-offset-2 text-on-surface break-all"
                >
                  Open verification link
                </Link>
              </div>
            ) : null}

            <form onSubmit={(e) => void handleResend(e)} className="flex flex-col gap-3 pt-1">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="resend-email" className="text-[13px] font-medium text-on-surface">
                  Email address
                </label>
                <input
                  id="resend-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                />
              </div>
              <button
                type="submit"
                disabled={resending}
                className="h-11 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95"
              >
                {resending ? 'Sending...' : 'Resend Verification Email'}
              </button>
            </form>

            <Link
              href="/login"
              className="text-center text-[13px] font-medium text-on-surface-variant hover:text-on-surface underline underline-offset-2"
            >
              Back to Login
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
