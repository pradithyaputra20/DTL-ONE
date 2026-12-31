import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import {
  generateNumericOtp,
  hashOtpCode,
  OTP_EXPIRY_MINUTES,
  OTP_EXPIRY_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
} from '@/lib/auth/otp';
import { getDb } from '@/lib/db/client';
import { sendOtpVerificationEmail } from '@/lib/mail/mailer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('Please provide a valid email address.', 400);
    }

    const db = await getDb();
    const pending = await db.get<{
      id: number;
      first_name: string;
      username: string;
      resend_available_at: string;
    }>(
      'SELECT id, first_name, username, resend_available_at FROM pending_registrations WHERE LOWER(email) = ?',
      email
    );

    if (!pending) {
      return fail('No pending registration found for this email. Please submit the signup form again.', 404);
    }

    const nowMs = Date.now();
    const cooldownEndMs = new Date(pending.resend_available_at).getTime();
    if (cooldownEndMs > nowMs) {
      const waitSec = Math.ceil((cooldownEndMs - nowMs) / 1000);
      return fail(`Please wait ${waitSec} seconds before requesting a new code.`, 429);
    }

    const otpCode = generateNumericOtp();
    const otpHash = hashOtpCode(email, otpCode);
    const otpExpiresAt = new Date(nowMs + OTP_EXPIRY_SECONDS * 1000).toISOString();
    const resendAvailableAt = new Date(nowMs + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();
    const now = new Date(nowMs).toISOString();

    let mailResult: { delivered: boolean; provider: 'resend' | 'smtp' | 'none'; devMode: boolean };
    try {
      mailResult = await sendOtpVerificationEmail({
        to: email,
        firstName: pending.first_name,
        username: pending.username,
        otpCode,
        expiresMinutes: OTP_EXPIRY_MINUTES,
      });
    } catch (mailErr) {
      console.error('Resend OTP email error:', mailErr);
      return fail(
        mailErr instanceof Error ? mailErr.message : 'Failed to resend verification email.',
        503
      );
    }

    await db.run(
      `
        UPDATE pending_registrations
        SET otp_hash = ?, otp_expires_at = ?, attempts = 0, resend_available_at = ?, updated_at = ?
        WHERE id = ?
      `,
      otpHash,
      otpExpiresAt,
      resendAvailableAt,
      now,
      pending.id
    );

    return ok(
      {
        email,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        emailProvider: mailResult.provider,
        emailDelivered: mailResult.delivered,
        ...(mailResult.devMode ? { devOtpCode: otpCode } : {}),
      },
      mailResult.delivered
        ? `A new 6-digit verification code has been sent to ${email}.`
        : 'Development mode: new 6-digit verification code generated.'
    );
  } catch (err) {
    console.error('POST /api/v1/auth/register/resend-otp error:', err);
    return fail('Unable to resend verification code right now', 500);
  }
}
