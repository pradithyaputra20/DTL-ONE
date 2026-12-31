import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

export const OTP_EXPIRY_MINUTES = 10;
export const OTP_EXPIRY_SECONDS = OTP_EXPIRY_MINUTES * 60;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

export function generateNumericOtp(): string {
  return String(randomInt(100000, 1000000));
}

export function hashOtpCode(email: string, code: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();
  return createHash('sha256').update(`dtl-otp-v1:${normalizedEmail}:${cleanCode}`).digest('hex');
}

export function verifyOtpHash(email: string, code: string, expectedHash: string): boolean {
  const providedHash = hashOtpCode(email, code);
  const a = Buffer.from(providedHash, 'utf8');
  const b = Buffer.from(expectedHash, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
