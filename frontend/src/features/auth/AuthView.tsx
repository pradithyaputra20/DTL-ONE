'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  buildFullUsername,
  checkPasswordStrength,
  normalizeAccountHandle,
  USERNAME_SUFFIX,
} from '@/lib/auth/accountValidation';

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.83z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.96H1.26v3.11A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.6H1.26A12 12 0 0 0 0 12c0 1.94.46 3.77 1.26 5.4l4.01-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.26 6.6l4.01 3.11c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthView({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Signup fields (Step 1)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [accountName, setAccountName] = useState('');
  const [selectedRole, setSelectedRole] = useState<'admin' | 'super_admin'>('admin');
  const [authCode, setAuthCode] = useState('');

  // Signup 6-digit OTP verification (Step 2)
  const [signupStep, setSignupStep] = useState<'form' | 'otp' | 'pending_approval'>('form');
  const [pendingEmail, setPendingEmail] = useState('');
  const [pendingUsername, setPendingUsername] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Shared fields
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const googleState = params.get('google');
    if (googleState === 'unconfigured') {
      setNotice(
        'Google Sign-In is not configured on this server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it.'
      );
    } else if (googleState === 'failed') {
      setError('Google authentication could not be completed. Please try again.');
    } else if (googleState === 'unverified') {
      setError('Your Google account email must be verified before signing in.');
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const usernamePreview = buildFullUsername(accountName);
  const pwChecks = checkPasswordStrength(password);
  const otpValue = otpDigits.join('');

  const handleLogin = async () => {
    if (!identifier.trim() || !password) {
      setError('Please enter your email or @DTL.Id username and password.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{ id: number; redirectTo?: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: identifier.trim(),
        password,
        rememberMe,
      }),
    });
    setSubmitting(false);

    if (!res.success) {
      setError(res.message || 'Sign in failed. Check your credentials.');
      if (res.errors?.code?.[0] === 'EMAIL_NOT_VERIFIED' && res.errors.email?.[0]) {
        setUnverifiedEmail(res.errors.email[0]);
      }
      return;
    }

    // Full navigation ensures HttpOnly session cookie is sent to SSR immediately.
    window.location.assign(res.data?.redirectTo || '/');
  };

  const handleSendOtp = async () => {
    const localErrors: Record<string, string[]> = {};
    if (firstName.trim().length < 2) {
      localErrors.firstName = ['First name must be at least 2 characters.'];
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      localErrors.email = ['Enter a valid email address.'];
    }
    if (phone.replace(/\D/g, '').length < 8) {
      localErrors.phone = ['Enter a valid Indonesian phone number.'];
    }
    if (normalizeAccountHandle(accountName).length < 3) {
      localErrors.accountName = ['Account name must be at least 3 characters.'];
    }
    if (!pwChecks.allValid) {
      localErrors.password = ['Password must be at least 8 characters with an uppercase letter and a number.'];
    }

    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setError('Please review the highlighted fields before continuing.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{
      pending: boolean;
      email: string;
      username: string;
      resendCooldownSeconds?: number;
      devOtpCode?: string;
    }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: `+62${phone.replace(/^\+?62/, '').replace(/^0+/, '').replace(/\D/g, '')}`,
        accountName: normalizeAccountHandle(accountName),
        password,
        role: selectedRole,
        ...(selectedRole === 'admin' && authCode.trim() ? { authCode: authCode.trim().toUpperCase() } : {}),
      }),
    });
    setSubmitting(false);

    if (!res.success || !res.data) {
      setError(res.message || 'Could not send verification code.');
      if (res.errors) setFieldErrors(res.errors);
      return;
    }

    setPendingEmail(res.data.email);
    setPendingUsername(res.data.username);
    setOtpDigits(['', '', '', '', '', '']);
    setResendCooldown(res.data.resendCooldownSeconds ?? 60);
    setDevOtpCode(res.data.devOtpCode ?? null);
    setNotice(res.message || `We sent a 6-digit verification code to ${res.data.email}.`);
    setSignupStep('otp');
    window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
  };

  const handleVerifyOtp = async () => {
    if (!/^\d{6}$/.test(otpValue)) {
      setFieldErrors({ otp: ['Enter all 6 numeric digits from your email.'] });
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{
      user?: { id: number };
      role: string;
      roleApprovalStatus: string;
      pendingSuperAdminApproval?: boolean;
      redirectTo?: string;
    }>('/api/v1/auth/register/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        email: pendingEmail,
        otp: otpValue,
      }),
    });
    setSubmitting(false);

    if (!res.success) {
      setError(res.message || 'Verification failed. Please check your 6-digit code.');
      if (res.errors) setFieldErrors(res.errors);
      return;
    }

    if (res.data?.pendingSuperAdminApproval) {
      setNotice(
        res.message ||
          'Your email is verified. A Super Admin must authorize your account before your first sign-in.'
      );
      setSignupStep('pending_approval');
      return;
    }

    // Account is now created and session cookie is set — route to role portal immediately.
    window.location.assign(res.data?.redirectTo || '/');
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending || !pendingEmail) return;
    setError(null);
    setNotice(null);
    setFieldErrors({});
    setResending(true);

    const res = await apiFetch<{
      resendCooldownSeconds?: number;
      devOtpCode?: string;
    }>('/api/v1/auth/register/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ email: pendingEmail }),
    });
    setResending(false);

    if (!res.success) {
      setError(res.message || 'Failed to resend verification code.');
      return;
    }

    setOtpDigits(['', '', '', '', '', '']);
    setResendCooldown(res.data?.resendCooldownSeconds ?? 60);
    setDevOtpCode(res.data?.devOtpCode ?? null);
    setNotice(res.message || 'A fresh 6-digit code has been sent.');
    window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
  };

  const handleOtpChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (cleaned.length > 1) {
      const next = [...otpDigits];
      for (let i = 0; i < 6; i++) {
        next[i] = cleaned[i] ?? '';
      }
      setOtpDigits(next);
      const focusIdx = Math.min(5, cleaned.length - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...otpDigits];
    next[index] = cleaned.slice(-1);
    setOtpDigits(next);
    if (cleaned && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setOtpDigits(next);
    const focusIdx = Math.min(5, pasted.length - 1);
    otpRefs.current[focusIdx]?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setUnverifiedEmail(null);
    setFieldErrors({});
    if (isLogin) {
      await handleLogin();
    } else if (signupStep === 'form') {
      await handleSendOtp();
    } else {
      await handleVerifyOtp();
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

        <div className="flex flex-col gap-5 max-w-md">
          <h1 className="font-display text-[30px] lg:text-[36px] font-bold leading-tight tracking-tight text-on-sidebar">
            Finance and fleet operations in one unified workspace.
          </h1>
          <p className="text-[14px] leading-relaxed text-dtl-muted-nav">
            Manage multi-currency wallets, budgets, and reports alongside sparepart inventory, vehicle KIR/STNK schedules, and stock movement records.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="rounded-[12px] bg-secondary border border-dtl-navy-hover p-3.5">
              <span className="material-symbols-outlined text-primary text-[20px]" aria-hidden="true">
                account_balance_wallet
              </span>
              <p className="mt-2 text-[13px] font-semibold text-on-sidebar">Financial Ledger</p>
              <p className="text-[12px] text-dtl-muted-nav mt-0.5">Multi-currency workspaces</p>
            </div>
            <div className="rounded-[12px] bg-secondary border border-dtl-navy-hover p-3.5">
              <span className="material-symbols-outlined text-primary text-[20px]" aria-hidden="true">
                local_shipping
              </span>
              <p className="mt-2 text-[13px] font-semibold text-on-sidebar">Maintenance Center</p>
              <p className="text-[12px] text-dtl-muted-nav mt-0.5">Stock, vehicles & KIR/STNK</p>
            </div>
          </div>
        </div>

        <p className="text-[12px] text-dtl-muted-nav">
          DTL ONE Platform | Asia/Jakarta (WIB)
        </p>
      </section>

      <section className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10 bg-surface overflow-y-auto">
        <div className={`w-full ${isLogin || signupStep !== 'form' ? 'max-w-md' : 'max-w-xl'} flex flex-col gap-5`}>
          <div className="flex flex-col gap-1.5">
            <h2 className="font-display text-[26px] font-bold tracking-tight text-on-surface">
              {isLogin
                ? 'Sign in to DTL ONE'
                : signupStep === 'pending_approval'
                  ? 'Awaiting Super Admin approval'
                  : signupStep === 'otp'
                    ? 'Verify your email'
                    : 'Create your DTL ONE account'}
            </h2>
            <p className="text-[14px] text-on-surface-variant">
              {isLogin
                ? 'Enter your email or @DTL.Id username to access your workspaces.'
                : signupStep === 'pending_approval'
                  ? `Email verified for ${pendingUsername}. Once authorized by Super Admin, you can sign in to your portal.`
                  : signupStep === 'otp'
                    ? `Enter the 6-digit verification code sent to ${pendingEmail}. Your account is created only after verification.`
                    : 'Complete the details below. We will send a 6-digit numeric code to verify your email before creating your account.'}
            </p>
          </div>

          {notice ? (
            <div
              role="status"
              className="rounded-[12px] bg-warning-bg border border-warning/30 px-4 py-3 flex items-start gap-2.5 text-[13px] text-on-surface"
            >
              <span className="material-symbols-outlined text-warning text-[18px] mt-0.5 shrink-0" aria-hidden="true">
                info
              </span>
              <span>{notice}</span>
            </div>
          ) : null}

          {devOtpCode && signupStep === 'otp' ? (
            <div
              role="status"
              className="rounded-[12px] bg-surface-container border border-outline-strong px-4 py-3 flex items-center justify-between gap-3 text-[13px] text-on-surface"
            >
              <div>
                <p className="font-semibold text-[12px] uppercase tracking-wider text-on-surface-variant">
                  Local Dev Verification Code
                </p>
                <p className="text-[12px] text-on-surface-variant mt-0.5">
                  No email server configured locally. Code:
                </p>
              </div>
              <span className="font-mono text-[22px] font-bold tracking-[0.2em] text-on-surface bg-surface px-3 py-1 rounded-[8px] border border-outline">
                {devOtpCode}
              </span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-[12px] bg-expense-bg border border-expense/30 px-4 py-3 flex flex-col gap-2 text-[13px] text-on-surface"
            >
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-expense text-[18px] mt-0.5 shrink-0" aria-hidden="true">
                  error
                </span>
                <span>{error}</span>
              </div>
              {unverifiedEmail ? (
                <Link
                  href={`/verify-email?status=expired&email=${encodeURIComponent(unverifiedEmail)}`}
                  className="ml-7 text-[12px] font-semibold underline underline-offset-2 text-on-surface hover:opacity-80"
                >
                  Resend verification email
                </Link>
              ) : null}
            </div>
          ) : null}

          {signupStep === 'pending_approval' ? (
            <div className="rounded-[12px] bg-surface-container border border-outline p-5 flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-warning text-[24px] shrink-0" aria-hidden="true">
                  admin_panel_settings
                </span>
                <div className="space-y-1 text-[13px] text-on-surface">
                  <p className="font-semibold">Super Admin authorization required</p>
                  <p className="text-on-surface-variant leading-relaxed">
                    Your account (<strong className="font-mono text-on-surface">{pendingUsername}</strong>) is verified and listed under the Super Admin approvals panel. After approval, sign in to access your portal.
                  </p>
                </div>
              </div>
              <Link
                href="/login"
                className="h-11 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95 transition-all inline-flex items-center justify-center gap-2"
              >
                <span>Back to Sign In</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </Link>
            </div>
          ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
            {isLogin ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-identifier" className="text-[13px] font-medium text-on-surface">
                  Email or Account Username
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="name@example.com, NamaAkun, or NamaAkun@DTL.Id"
                  className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                />
              </div>
            ) : signupStep === 'otp' ? (
              <div className="flex flex-col gap-4">
                <div className="rounded-[12px] bg-surface-container border border-outline p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] text-on-surface-variant">Account to create</p>
                    <p className="text-[14px] font-semibold text-on-surface font-mono truncate">
                      {pendingUsername}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSignupStep('form');
                      setError(null);
                      setNotice(null);
                      setDevOtpCode(null);
                      setFieldErrors({});
                    }}
                    className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface underline underline-offset-2 shrink-0"
                  >
                    Edit details
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-[13px] font-medium text-on-surface">
                    6-Digit Verification Code
                  </label>
                  <div className="grid grid-cols-6 gap-2 sm:gap-3" role="group" aria-label="6-digit OTP code">
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        maxLength={6}
                        aria-label={`Verification digit ${idx + 1}`}
                        value={digit}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        onPaste={handleOtpPaste}
                        className="h-14 w-full text-center font-mono text-[24px] font-bold rounded-[12px] border border-outline-strong bg-surface text-on-surface focus:outline-none focus:ring-2 focus:ring-[var(--dtl-focus-ring)]"
                      />
                    ))}
                  </div>
                  {fieldErrors.otp?.[0] ? (
                    <p className="text-[12px] text-expense">{fieldErrors.otp[0]}</p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-on-surface-variant">Didn&apos;t receive the code?</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={() => void handleResendOtp()}
                    className="font-semibold text-on-surface underline underline-offset-2 disabled:opacity-50 disabled:no-underline"
                  >
                    {resending
                      ? 'Sending...'
                      : resendCooldown > 0
                        ? `Resend in ${resendCooldown}s`
                        : 'Resend code'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="reg-first-name" className="text-[13px] font-medium text-on-surface">
                      First Name
                    </label>
                    <input
                      id="reg-first-name"
                      type="text"
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="First name"
                      className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                    />
                    {fieldErrors.firstName?.[0] ? (
                      <p className="text-[12px] text-expense">{fieldErrors.firstName[0]}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="reg-last-name" className="text-[13px] font-medium text-on-surface">
                      Last Name
                    </label>
                    <input
                      id="reg-last-name"
                      type="text"
                      autoComplete="family-name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Last name"
                      className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                    />
                    {fieldErrors.lastName?.[0] ? (
                      <p className="text-[12px] text-expense">{fieldErrors.lastName[0]}</p>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="reg-email" className="text-[13px] font-medium text-on-surface">
                      Email Address
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="active@example.com"
                      className="h-11 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                    />
                    {fieldErrors.email?.[0] ? (
                      <p className="text-[12px] text-expense">{fieldErrors.email[0]}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="reg-phone" className="text-[13px] font-medium text-on-surface">
                      Phone Number
                    </label>
                    <div className="flex h-11 rounded-[10px] border border-outline-strong bg-surface overflow-hidden focus-within:outline focus-within:outline-2 focus-within:outline-[var(--dtl-focus-ring)]">
                      <span className="px-3 flex items-center justify-center bg-surface-container text-[13px] font-semibold text-on-surface-variant border-r border-outline shrink-0">
                        +62
                      </span>
                      <input
                        id="reg-phone"
                        type="tel"
                        autoComplete="tel-national"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value.replace(/[^0-9\s-]/g, ''))}
                        placeholder="812 3456 7890"
                        className="flex-1 min-w-0 px-3 bg-transparent text-[14px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                      />
                    </div>
                    {fieldErrors.phone?.[0] ? (
                      <p className="text-[12px] text-expense">{fieldErrors.phone[0]}</p>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="reg-account" className="text-[13px] font-medium text-on-surface">
                    New Account Username
                  </label>
                  <div className="flex h-11 rounded-[10px] border border-outline-strong bg-surface overflow-hidden focus-within:outline focus-within:outline-2 focus-within:outline-[var(--dtl-focus-ring)]">
                    <input
                      id="reg-account"
                      type="text"
                      value={accountName}
                      onChange={(e) => setAccountName(normalizeAccountHandle(e.target.value))}
                      placeholder="NamaAkun"
                      className="flex-1 min-w-0 px-3.5 bg-transparent text-[14px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                    />
                    <span className="px-3.5 flex items-center bg-surface-container border-l border-outline text-[13px] font-semibold text-on-surface shrink-0">
                      {USERNAME_SUFFIX}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-on-surface-variant">
                      Preview:{' '}
                      <strong className="text-on-surface font-mono">
                        {usernamePreview || `NamaAkun${USERNAME_SUFFIX}`}
                      </strong>
                    </span>
                  </div>
                  {fieldErrors.accountName?.[0] ? (
                    <p className="text-[12px] text-expense">{fieldErrors.accountName[0]}</p>
                  ) : null}
                </div>
              </>
            )}

            {isLogin || signupStep === 'form' ? (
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
                    placeholder={isLogin ? 'Enter your password' : 'Create a strong password'}
                    className="w-full h-11 pl-3.5 pr-11 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface placeholder:text-on-surface-variant"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
                {!isLogin ? (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-[12px]">
                    <span className={pwChecks.minLength ? 'text-income font-medium' : 'text-on-surface-variant'}>
                      {pwChecks.minLength ? '✓' : '•'} Min 8 characters
                    </span>
                    <span className={pwChecks.hasUppercase ? 'text-income font-medium' : 'text-on-surface-variant'}>
                      {pwChecks.hasUppercase ? '✓' : '•'} 1 uppercase letter
                    </span>
                    <span className={pwChecks.hasNumber ? 'text-income font-medium' : 'text-on-surface-variant'}>
                      {pwChecks.hasNumber ? '✓' : '•'} 1 number
                    </span>
                  </div>
                ) : null}
                {fieldErrors.password?.[0] ? (
                  <p className="text-[12px] text-expense">{fieldErrors.password[0]}</p>
                ) : null}
              </div>
            ) : null}

            {!isLogin && signupStep === 'form' ? (
              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-medium text-on-surface">Role Selection</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Account role">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedRole === 'super_admin'}
                    onClick={() => setSelectedRole('super_admin')}
                    className={`dtl-card-hover text-left p-3.5 rounded-[12px] border flex flex-col gap-1.5 transition-all ${
                      selectedRole === 'super_admin'
                        ? 'border-primary bg-dtl-light-blue/50'
                        : 'border-outline bg-surface hover:bg-surface-container'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-on-surface">
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          admin_panel_settings
                        </span>
                        Super Admin
                      </span>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          selectedRole === 'super_admin' ? 'border-on-primary bg-primary' : 'border-outline-strong'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                    <p className="text-[12px] text-on-surface-variant leading-snug">
                      Full access across Finance &amp; Maintenance Center, plus Admin authorization &amp; approvals.
                    </p>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedRole === 'admin'}
                    onClick={() => setSelectedRole('admin')}
                    className={`dtl-card-hover text-left p-3.5 rounded-[12px] border flex flex-col gap-1.5 transition-all ${
                      selectedRole === 'admin'
                        ? 'border-primary bg-dtl-light-blue/50'
                        : 'border-outline bg-surface hover:bg-surface-container'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-on-surface">
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          badge
                        </span>
                        Admin
                      </span>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          selectedRole === 'admin' ? 'border-on-primary bg-primary' : 'border-outline-strong'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                    <p className="text-[12px] text-on-surface-variant leading-snug">
                      Maintenance Center only (Stock, History, Reports, Vehicles). Requires Super Admin authorization.
                    </p>
                  </button>
                </div>
                {selectedRole === 'admin' ? (
                  <div className="flex flex-col gap-1.5 pt-1">
                    <label htmlFor="reg-auth-code" className="text-[12px] font-medium text-on-surface">
                      Super Admin Authorization Code (optional)
                    </label>
                    <input
                      id="reg-auth-code"
                      type="text"
                      value={authCode}
                      onChange={(e) => setAuthCode(e.target.value.toUpperCase())}
                      placeholder="DTL-XXXX-XXXX"
                      className="h-10 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-[13px] font-mono text-on-surface placeholder:text-on-surface-variant"
                    />
                    <p className="text-[12px] text-on-surface-variant leading-snug">
                      Enter a code from Super Admin for instant Maintenance Portal access, or leave blank to wait for Super Admin approval after OTP verification.
                    </p>
                  </div>
                ) : (
                  <p className="text-[12px] text-warning leading-snug">
                    Security note: the first Super Admin is activated automatically; additional Super Admin requests require invite code or approval from an existing Super Admin.
                  </p>
                )}
              </div>
            ) : isLogin ? (
              <label className="inline-flex items-center gap-2 text-[13px] text-on-surface-variant select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-outline-strong accent-[var(--dtl-secondary)]"
                />
                <span>Remember me for 30 days</span>
              </label>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="h-11 mt-1 rounded-[10px] bg-primary text-on-primary text-[14px] font-semibold hover:brightness-95 transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>
                {submitting
                  ? isLogin
                    ? 'Signing in...'
                    : signupStep === 'form'
                      ? 'Sending verification code...'
                      : 'Verifying & creating account...'
                  : isLogin
                    ? 'Login'
                    : signupStep === 'form'
                      ? 'Send 6-Digit Verification Code'
                      : 'Verify & Create Account'}
              </span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </form>
          )}

          {isLogin || signupStep === 'form' ? (
            <>
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-outline" />
                <span className="text-[11px] uppercase tracking-wider text-on-surface-variant font-medium">
                  or
                </span>
                <div className="h-px flex-1 bg-outline" />
              </div>

              <a
                href={`/api/v1/auth/google?mode=${isLogin ? 'login' : 'register'}`}
                className="h-11 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[14px] font-medium hover:bg-surface-container transition-colors inline-flex items-center justify-center gap-2.5"
              >
                <GoogleIcon />
                <span>{isLogin ? 'Login with Google' : 'Sign up with Google'}</span>
              </a>
            </>
          ) : null}

          <p className="text-[13px] text-on-surface-variant text-center">
            {isLogin ? (
              <>
                Need an account?{' '}
                <Link href="/register" className="font-semibold text-on-surface underline underline-offset-2">
                  Sign up
                </Link>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <Link href="/login" className="font-semibold text-on-surface underline underline-offset-2">
                  Login
                </Link>
              </>
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
