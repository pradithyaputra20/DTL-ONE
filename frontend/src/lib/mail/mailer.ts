import nodemailer from 'nodemailer';

export interface EmailConfigStatus {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  from: string;
}

export function getEmailConfigStatus(): EmailConfigStatus {
  const from = process.env.EMAIL_FROM?.trim() || 'DTL ONE <onboarding@resend.dev>';
  if (process.env.RESEND_API_KEY?.trim()) {
    return { configured: true, provider: 'resend', from };
  }
  if (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()) {
    return {
      configured: true,
      provider: 'smtp',
      from: process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER.trim(),
    };
  }
  return { configured: false, provider: 'none', from };
}

interface SendEmailResult {
  delivered: boolean;
  provider: 'resend' | 'smtp' | 'none';
  devMode: boolean;
}

async function sendMailRaw(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendEmailResult> {
  const status = getEmailConfigStatus();

  if (status.provider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY!.trim();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: status.from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Email delivery failed via Resend (${res.status}): ${errBody.slice(0, 200)}`);
    }
    return { delivered: true, provider: 'resend', devMode: false };
  }

  if (status.provider === 'smtp') {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure =
      process.env.SMTP_SECURE === 'true' || port === 465;
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST!.trim(),
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!.trim(),
      },
    });
    await transporter.sendMail({
      from: status.from,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
    });
    return { delivered: true, provider: 'smtp', devMode: false };
  }

  // No email provider configured.
  const isStrictProduction =
    process.env.NODE_ENV === 'production' &&
    process.env.DTL_ENABLE_LOCAL_SEED !== 'true' &&
    process.env.ALLOW_INSECURE_COOKIE !== 'true';
  if (isStrictProduction) {
    throw new Error(
      'Email verification service is not configured. Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in environment variables.'
    );
  }
  return { delivered: false, provider: 'none', devMode: true };
}

export async function sendOtpVerificationEmail(params: {
  to: string;
  firstName: string;
  username: string;
  otpCode: string;
  expiresMinutes: number;
}): Promise<SendEmailResult> {
  const subject = `${params.otpCode} is your DTL ONE verification code`;
  const text = [
    `Hello ${params.firstName},`,
    '',
    `Your DTL ONE 6-digit verification code for ${params.username} is:`,
    '',
    `    ${params.otpCode}`,
    '',
    `This code expires in ${params.expiresMinutes} minutes. Do not share this code with anyone.`,
    '',
    'If you did not request this registration, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
      <div style="margin-bottom: 16px;">
        <span style="font-size: 20px; font-weight: 800; color: #1b1e17;">DTL ONE</span><span style="font-size: 20px; font-weight: 800; color: #84a800;">.</span>
      </div>
      <h1 style="font-size: 18px; margin: 0 0 8px; color: #1b1e17;">Verify your email address</h1>
      <p style="font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 18px;">
        Hello <strong>${params.firstName.replace(/[<>&]/g, '')}</strong>, enter this 6-digit code in DTL ONE to finish creating your account (<strong>${params.username.replace(/[<>&]/g, '')}</strong>):
      </p>
      <div style="background: #f5f5f2; border: 1px solid #d7d7d0; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 18px;">
        <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #1b1e17;">${params.otpCode}</span>
      </div>
      <p style="font-size: 12px; color: #6b7280; margin: 0;">
        This code expires in ${params.expiresMinutes} minutes. If you did not request this account, ignore this email.
      </p>
    </div>
  `;

  return sendMailRaw({ to: params.to, subject, html, text });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  resetUrl: string;
}): Promise<SendEmailResult> {
  const subject = 'Reset your DTL ONE password';
  const text = `Use this link to reset your DTL ONE password (expires in 1 hour):\n\n${params.resetUrl}\n\nIf you did not request this, ignore this email.`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
      <h1 style="font-size: 18px; margin: 0 0 8px; color: #1b1e17;">Reset your DTL ONE password</h1>
      <p style="font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 20px;">
        Click the button below to choose a new password. This link expires in 1 hour.
      </p>
      <a href="${params.resetUrl}" style="display: inline-block; padding: 12px 22px; background: #d7ff45; color: #1b1e17; font-weight: 700; font-size: 14px; text-decoration: none; border-radius: 10px;">Reset Password</a>
      <p style="font-size: 12px; color: #6b7280; margin-top: 20px;">
        If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
  `;
  return sendMailRaw({ to: params.to, subject, html, text });
}
