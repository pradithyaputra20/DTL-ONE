import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { OTP_MAX_ATTEMPTS, verifyOtpHash } from '@/lib/auth/otp';
import { getHomePathForRole } from '@/lib/auth/roles';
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
  auth_code: string | null;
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
               requested_role, auth_code, otp_hash, otp_expires_at, attempts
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
      const superAdminCountRow = await tx.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND status = 'active'"
      );
      const superAdminCount = Number(superAdminCountRow?.cnt ?? 0);

      // Match active allowlist invite by email first, or by Super Admin Authorization Code.
      const inviteByEmail = await tx.get<{
        id: number;
        invitation_status: string;
        invited_role: string | null;
        workspace_id: number | null;
        expires_at: string | null;
      }>(
        'SELECT id, invitation_status, invited_role, workspace_id, expires_at FROM allowed_emails WHERE LOWER(email) = ?',
        email
      );

      let matchedInvite =
        inviteByEmail &&
        inviteByEmail.invitation_status === 'invited' &&
        (!inviteByEmail.expires_at || new Date(inviteByEmail.expires_at).getTime() > Date.now())
          ? inviteByEmail
          : undefined;

      if (!matchedInvite && pending.auth_code) {
        const inviteByCode = await tx.get<{
          id: number;
          invitation_status: string;
          invited_role: string | null;
          workspace_id: number | null;
          expires_at: string | null;
        }>(
          "SELECT id, invitation_status, invited_role, workspace_id, expires_at FROM allowed_emails WHERE UPPER(auth_code) = ? AND invitation_status = 'invited'",
          pending.auth_code.trim().toUpperCase()
        );
        if (inviteByCode && (!inviteByCode.expires_at || new Date(inviteByCode.expires_at).getTime() > Date.now())) {
          matchedInvite = inviteByCode;
        }
      }

      const primarySaWs =
        (await tx.get<{ id: number }>(
          `
            SELECT w.id
            FROM workspaces w
            JOIN users u ON u.id = w.owner_user_id
            WHERE u.role = 'super_admin' AND u.status = 'active'
            ORDER BY w.id ASC
            LIMIT 1
          `
        )) ?? (await tx.get<{ id: number }>('SELECT id FROM workspaces ORDER BY id ASC LIMIT 1'));

      let finalRole: 'super_admin' | 'admin' = 'admin';
      let approvalStatus: 'approved' | 'pending' = 'pending';

      if (requestedRole === 'super_admin') {
        const bootstrapFirstSuperAdmin = superAdminCount === 0;
        const preAuthorizedSuperAdmin = matchedInvite?.invited_role === 'super_admin';
        if (bootstrapFirstSuperAdmin || preAuthorizedSuperAdmin) {
          finalRole = 'super_admin';
          approvalStatus = 'approved';
        } else {
          finalRole = 'admin';
          approvalStatus = 'pending';
        }
      } else {
        // Admin (Maintenance-only) requires Super Admin authorization (invite or authCode) before first login.
        finalRole = 'admin';
        approvalStatus = matchedInvite ? 'approved' : 'pending';
      }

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
        approvalStatus === 'approved' ? now : null,
        now,
        now
      );
      const newUserId = Number(userRes.lastInsertRowid);

      await tx.run(
        `
          INSERT INTO user_settings (user_id, default_currency, timezone, date_format, language, theme, hide_balance, payday_day, updated_at)
          VALUES (?, 'IDR', 'Asia/Jakarta', 'DD/MM/YYYY', 'en', 'light', 0, 25, ?)
        `,
        newUserId,
        now
      );

      let targetWsId: number | null = null;
      if (finalRole === 'super_admin') {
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
        targetWsId = Number(wsRes.lastInsertRowid);
        await tx.run(
          `
            INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
            VALUES (?, ?, 'workspace_owner', 'active', ?)
          `,
          targetWsId,
          newUserId,
          now
        );
        await seedWorkspaceStarters(tx, targetWsId, 'IDR', true);
      } else {
        // Admin shares the Super Admin workspace so Maintenance Center data is live and shared!
        const sharedWsId = matchedInvite?.workspace_id ?? primarySaWs?.id ?? null;
        if (sharedWsId) {
          targetWsId = Number(sharedWsId);
          await tx.run(
            `
              INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, status, joined_at)
              VALUES (?, ?, 'admin', 'active', ?)
            `,
            targetWsId,
            newUserId,
            now
          );
        } else if (approvalStatus === 'approved') {
          const wsRes = await tx.run(
            `
              INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
              VALUES (?, 'Maintenance Center', 'business', ?, 'IDR', ?, ?)
            `,
            randomUUID(),
            newUserId,
            now,
            now
          );
          targetWsId = Number(wsRes.lastInsertRowid);
          await tx.run(
            `
              INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
              VALUES (?, ?, 'admin', 'active', ?)
            `,
            targetWsId,
            newUserId,
            now
          );
          await seedWorkspaceStarters(tx, targetWsId, 'IDR', false);
        }
      }

      if (matchedInvite) {
        await tx.run("UPDATE allowed_emails SET invitation_status = 'registered' WHERE id = ?", Number(matchedInvite.id));
      }

      await tx.run('DELETE FROM pending_registrations WHERE id = ?', pending.id);

      return {
        userId: newUserId,
        workspaceId: targetWsId,
        assignedRole: finalRole,
        roleApprovalStatus: approvalStatus,
      };
    });

    // Unapproved Admin or pending Super Admin request: do NOT issue a session cookie yet!
    if (roleApprovalStatus !== 'approved') {
      return ok(
        {
          pendingSuperAdminApproval: true,
          email,
          username: pending.username,
          role: assignedRole,
          requestedRole,
          roleApprovalStatus,
        },
        requestedRole === 'super_admin'
          ? 'Email verified. Your Super Admin request is awaiting approval by an existing Super Admin before you can sign in.'
          : 'Email verified. Your Admin account is awaiting Super Admin authorization before you can sign in to the Maintenance Portal.',
        201
      );
    }

    const { token, expiresAt } = await createSession(userId, workspaceId ?? undefined, db, { rememberMe: true });
    const sessionUser = await loadUserWithWorkspaces(userId, workspaceId, db);
    if (!sessionUser) {
      return fail('Account created, but failed to load profile. Please sign in.', 500);
    }

    const redirectTo = getHomePathForRole(assignedRole);
    const response = ok(
      {
        user: sessionUser,
        role: assignedRole,
        roleApprovalStatus,
        redirectTo,
      },
      assignedRole === 'super_admin'
        ? 'Email verified and Super Admin account created!'
        : 'Email verified! Redirecting to the Maintenance Center portal.',
      201
    );
    response.cookies.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
    return response;
  } catch (err) {
    console.error('POST /api/v1/auth/register/verify-otp error:', err);
    return fail('Unable to verify code right now', 500);
  }
}
