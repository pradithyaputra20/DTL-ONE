import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { OTP_MAX_ATTEMPTS, verifyOtpHash } from '@/lib/auth/otp';
import {
  cookieOptions,
  createSession,
  loadUserWithWorkspaces,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';
import { seedWorkspaceStarters } from '@/lib/db/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PendingRow {
  id: number;
  email: string;
  username: string;
  first_name: string;
  last_name: string;
  phone: string;
  password_hash: string;
  requested_role: string;
  otp_hash: string;
  otp_expires_at: string;
  attempts: number;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      email?: unknown;
      otp?: unknown;
      code?: unknown;
    } | null;

    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawCode =
      typeof body?.otp === 'string'
        ? body.otp.trim()
        : typeof body?.code === 'string'
          ? body.code.trim()
          : '';
    const code = rawCode.replace(/\D/g, '');

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('Please provide a valid email address.', 400);
    }
    if (!/^\d{6}$/.test(code)) {
      return fail('Please enter the 6-digit numeric verification code.', 400, {
        otp: ['Enter exactly 6 digits.'],
      });
    }

    const db = await getDb();
    const pending = await db.get<PendingRow>(
      `
        SELECT id, email, username, first_name, last_name, phone, password_hash,
               requested_role, otp_hash, otp_expires_at, attempts
        FROM pending_registrations
        WHERE LOWER(email) = ?
      `,
      email
    );

    if (!pending) {
      return fail('No pending registration found for this email. Please start sign up again.', 404);
    }

    if (new Date(pending.otp_expires_at).getTime() <= Date.now()) {
      return fail('Verification code has expired. Please request a new 6-digit code.', 410, {
        otp: ['Code expired. Click Resend Code.'],
      });
    }

    if (Number(pending.attempts) >= OTP_MAX_ATTEMPTS) {
      return fail('Too many incorrect attempts. Please request a new 6-digit verification code.', 429, {
        otp: ['Maximum attempts reached. Click Resend Code.'],
      });
    }

    if (!verifyOtpHash(email, code, pending.otp_hash)) {
      const nextAttempts = Number(pending.attempts) + 1;
      await db.run(
        'UPDATE pending_registrations SET attempts = ?, updated_at = ? WHERE id = ?',
        nextAttempts,
        new Date().toISOString(),
        pending.id
      );
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      return fail(
        remaining > 0
          ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many incorrect attempts. Please request a new 6-digit verification code.',
        400,
        { otp: ['Verification code does not match.'] }
      );
    }

    // Re-check uniqueness before creating the real verified account.
    const dupEmail = await db.get('SELECT id FROM users WHERE LOWER(email) = ?', email);
    if (dupEmail) {
      await db.run('DELETE FROM pending_registrations WHERE id = ?', pending.id);
      return fail('An account with this email already exists. Please sign in.', 409);
    }
    const dupUsername = await db.get(
      'SELECT id FROM users WHERE LOWER(username) = ?',
      pending.username.toLowerCase()
    );
    if (dupUsername) {
      return fail('This @DTL.Id account name was just claimed. Please register with a different username.', 409);
    }

    const now = new Date().toISOString();
    const fullName = [pending.first_name, pending.last_name].filter(Boolean).join(' ').trim();
    const requestedRole = pending.requested_role === 'super_admin' ? 'super_admin' : 'admin';

    const { userId, workspaceId, assignedRole, roleApprovalStatus } = await db.transaction(async (tx) => {
      const allowRow = await tx.get<{
        id: number;
        invitation_status: string;
        invited_role: string | null;
        expires_at: string | null;
      }>(
        'SELECT id, invitation_status, invited_role, expires_at FROM allowed_emails WHERE LOWER(email) = ?',
        email
      );

      // Server-side role security: browser role card NEVER directly grants super_admin.
      const preAuthorizedSuperAdmin =
        allowRow?.invitation_status === 'invited' &&
        allowRow?.invited_role === 'super_admin' &&
        (!allowRow.expires_at || new Date(allowRow.expires_at).getTime() > Date.now());

      const finalRole = preAuthorizedSuperAdmin ? 'super_admin' : 'admin';
      const approvalStatus =
        requestedRole === 'super_admin' && !preAuthorizedSuperAdmin ? 'pending' : 'approved';

      const userRes = await tx.run(
        `
          INSERT INTO users (
            public_id, name, first_name, last_name, phone, username, email,
            password_hash, role, requested_role, role_approval_status,
            email_verified_at, verification_token_hash, verification_expires_at,
            status, last_login_at, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'active', ?, ?, ?)
        `,
        randomUUID(),
        fullName,
        pending.first_name,
        pending.last_name,
        pending.phone,
        pending.username,
        email,
        pending.password_hash,
        finalRole,
        requestedRole,
        approvalStatus,
        now,
        now,
        now,
        now
      );
      const newUserId = Number(userRes.lastInsertRowid);

      await tx.run(
        `
          INSERT INTO user_settings (user_id, default_currency, timezone, date_format, theme, hide_balance, payday_day, updated_at)
          VALUES (?, 'IDR', 'Asia/Jakarta', 'DD/MM/YYYY', 'light', 0, 25, ?)
        `,
        newUserId,
        now
      );

      const wsRes = await tx.run(
        `
          INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
          VALUES (?, 'Personal', 'personal', ?, 'IDR', ?, ?)
        `,
        randomUUID(),
        newUserId,
        now,
        now
      );
      const newWsId = Number(wsRes.lastInsertRowid);

      await tx.run(
        `
          INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
          VALUES (?, ?, 'workspace_owner', 'active', ?)
        `,
        newWsId,
        newUserId,
        now
      );

      // Seed starter Cash wallet, Finance categories, and 8 Maintenance Center categories.
      await seedWorkspaceStarters(tx, newWsId, 'IDR', true);

      if (allowRow) {
        await tx.run("UPDATE allowed_emails SET invitation_status = 'registered' WHERE id = ?", Number(allowRow.id));
      }

      await tx.run('DELETE FROM pending_registrations WHERE id = ?', pending.id);

      return {
        userId: newUserId,
        workspaceId: newWsId,
        assignedRole: finalRole,
        roleApprovalStatus: approvalStatus,
      };
    });

    const { token, expiresAt } = await createSession(userId, workspaceId, db, { rememberMe: true });
    const sessionUser = await loadUserWithWorkspaces(userId, workspaceId, db);
    if (!sessionUser) {
      return fail('Account created, but failed to load profile. Please sign in.', 500);
    }

    const response = ok(
      {
        user: sessionUser,
        role: assignedRole,
        roleApprovalStatus,
      },
      roleApprovalStatus === 'pending'
        ? 'Email verified and account created. Your Super Admin request is pending approval.'
        : 'Email verified and account created successfully!',
      201
    );
    response.cookies.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
    return response;
  } catch (err) {
    console.error('POST /api/v1/auth/register/verify-otp error:', err);
    return fail('Unable to verify code right now', 500);
  }
}
