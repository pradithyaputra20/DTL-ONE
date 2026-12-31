import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import {
  normalizePhoneID,
  validateAccountHandle,
  validatePasswordRules,
} from '@/lib/auth/accountValidation';
import {
  generateNumericOtp,
  hashOtpCode,
  OTP_EXPIRY_MINUTES,
  OTP_EXPIRY_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
} from '@/lib/auth/otp';
import { hashPassword } from '@/lib/auth/password';
import { getDb } from '@/lib/db/client';
import { sendOtpVerificationEmail } from '@/lib/mail/mailer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      firstName?: unknown;
      lastName?: unknown;
      name?: unknown;
      email?: unknown;
      phone?: unknown;
      accountName?: unknown;
      password?: unknown;
      role?: unknown;
      authCode?: unknown;
    } | null;

    let firstName = typeof body?.firstName === 'string' ? body.firstName.trim() : '';
    let lastName = typeof body?.lastName === 'string' ? body.lastName.trim() : '';
    if (!firstName && typeof body?.name === 'string') {
      const parts = body.name.trim().split(/\s+/).filter(Boolean);
      firstName = parts[0] ?? '';
      lastName = parts.slice(1).join(' ');
    }

    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawPhone = typeof body?.phone === 'string' ? body.phone : '';
    const rawAccount =
      typeof body?.accountName === 'string' && body.accountName.trim()
        ? body.accountName
        : email.split('@')[0] || '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const requestedRole = body?.role === 'super_admin' ? 'super_admin' : 'admin';
    const authCode =
      typeof body?.authCode === 'string' && body.authCode.trim()
        ? body.authCode.trim().toUpperCase().slice(0, 32)
        : null;

    const errors: Record<string, string[]> = {};
    if (firstName.length < 2 || firstName.length > 50) {
      errors.firstName = ['First name must be between 2 and 50 characters.'];
    }
    if (lastName.length > 50) {
      errors.lastName = ['Last name must be 50 characters or fewer.'];
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = ['Please provide a valid email address.'];
    }

    const phoneRes = normalizePhoneID(rawPhone);
    if (!phoneRes.valid || !phoneRes.phone) {
      errors.phone = [phoneRes.error ?? 'Enter a valid Indonesian phone number.'];
    }

    const accountRes = validateAccountHandle(rawAccount);
    if (!accountRes.valid || !accountRes.username) {
      errors.accountName = [accountRes.error ?? 'Invalid account username.'];
    }

    const passwordErr = validatePasswordRules(password);
    if (passwordErr) {
      errors.password = [passwordErr];
    }

    if (Object.keys(errors).length > 0) {
      const firstMsg = Object.values(errors)[0]?.[0] || 'Please fix the highlighted fields.';
      return fail(firstMsg, 400, errors);
    }

    const username = accountRes.username!;
    const phone = phoneRes.phone!;
    const db = await getDb();

    const allowRow = await db.get<{
      id: number;
      invitation_status: string;
      invited_role: string | null;
      expires_at: string | null;
    }>(
      'SELECT id, invitation_status, invited_role, expires_at FROM allowed_emails WHERE LOWER(email) = ?',
      email
    );

    if (allowRow) {
      if (allowRow.invitation_status === 'revoked') {
        return fail('The invitation for this email has been revoked.', 403);
      }
      if (allowRow.expires_at && new Date(allowRow.expires_at).getTime() <= Date.now()) {
        return fail('The invitation for this email has expired.', 403);
      }
    }

    const existingEmail = await db.get('SELECT id FROM users WHERE LOWER(email) = ?', email);
    if (existingEmail) {
      return fail('An account with this email already exists.', 409, {
        email: ['This email is already registered.'],
      });
    }

    const existingUsername = await db.get('SELECT id FROM users WHERE LOWER(username) = ?', username.toLowerCase());
    if (existingUsername) {
      return fail('This @DTL.Id account name is already taken.', 409, {
        accountName: [`${username} is already registered.`],
      });
    }

    // Check if another pending registration holds this username for a different email.
    const pendingUsername = await db.get<{ email: string; otp_expires_at: string }>(
      'SELECT email, otp_expires_at FROM pending_registrations WHERE LOWER(username) = ?',
      username.toLowerCase()
    );
    if (
      pendingUsername &&
      pendingUsername.email.toLowerCase() !== email &&
      new Date(pendingUsername.otp_expires_at).getTime() > Date.now()
    ) {
      return fail('This @DTL.Id account name is currently reserved. Please choose another or wait 10 minutes.', 409, {
        accountName: [`${username} is temporarily reserved.`],
      });
    }

    // Remove stale expired pending row holding this username if owned by another email.
    if (pendingUsername && pendingUsername.email.toLowerCase() !== email) {
      await db.run('DELETE FROM pending_registrations WHERE LOWER(username) = ?', username.toLowerCase());
    }

    const otpCode = generateNumericOtp();
    const otpHash = hashOtpCode(email, otpCode);
    const passwordHash = hashPassword(password);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const otpExpiresAt = new Date(nowMs + OTP_EXPIRY_SECONDS * 1000).toISOString();
    const resendAvailableAt = new Date(nowMs + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();

    let mailResult: { delivered: boolean; provider: 'resend' | 'smtp' | 'none'; devMode: boolean };
    try {
      mailResult = await sendOtpVerificationEmail({
        to: email,
        firstName,
        username,
        otpCode,
        expiresMinutes: OTP_EXPIRY_MINUTES,
      });
    } catch (mailErr) {
      console.error('OTP email delivery error:', mailErr);
      return fail(
        mailErr instanceof Error
          ? mailErr.message
          : 'Failed to send verification code email. Please check email configuration.',
        503
      );
    }

    await db.run(
      `
        INSERT INTO pending_registrations (
          email, username, first_name, last_name, phone, password_hash,
          requested_role, auth_code, otp_hash, otp_expires_at, attempts, resend_available_at,
          created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET
          username = excluded.username,
          first_name = excluded.first_name,
          last_name = excluded.last_name,
          phone = excluded.phone,
          password_hash = excluded.password_hash,
          requested_role = excluded.requested_role,
          auth_code = excluded.auth_code,
          otp_hash = excluded.otp_hash,
          otp_expires_at = excluded.otp_expires_at,
          attempts = 0,
          resend_available_at = excluded.resend_available_at,
          updated_at = excluded.updated_at
      `,
      email,
      username,
      firstName,
      lastName,
      phone,
      passwordHash,
      requestedRole,
      authCode,
      otpHash,
      otpExpiresAt,
      resendAvailableAt,
      now,
      now
    );

    return ok(
      {
        pending: true,
        email,
        username,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        emailProvider: mailResult.provider,
        emailDelivered: mailResult.delivered,
        ...(mailResult.devMode ? { devOtpCode: otpCode } : {}),
      },
      mailResult.delivered
        ? `A 6-digit verification code has been sent to ${email}.`
        : 'Development mode: email provider is not configured. Use the displayed 6-digit code to finish creating your account.',
      200
    );
  } catch (err) {
    console.error('POST /api/v1/auth/register error:', err);
    return fail('Unable to start registration right now', 500);
  }
}
