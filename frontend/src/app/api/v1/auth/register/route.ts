import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import {
  normalizePhoneID,
  validateAccountHandle,
  validatePasswordRules,
} from '@/lib/auth/accountValidation';
import { generateActionToken } from '@/lib/auth/tokens';
import { hashPassword } from '@/lib/auth/password';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_CATEGORIES: Array<[string, 'income' | 'expense', 'need' | 'want' | 'savings' | 'income', string, string, number]> = [
  ['Food & Dining', 'expense', 'need', 'restaurant', '#C93B3B', 1],
  ['Equipment', 'expense', 'need', 'laptop_mac', '#1B1E17', 1],
  ['Bills & Transit', 'expense', 'need', 'receipt_long', '#9B6E24', 1],
  ['Software & AI', 'expense', 'want', 'terminal', '#1B1E17', 1],
  ['Health', 'expense', 'need', 'medical_services', '#2E7D42', 0],
  ['Education', 'expense', 'need', 'school', '#1B1E17', 0],
  ['Entertainment', 'expense', 'want', 'movie', '#855C18', 0],
  ['Shopping', 'expense', 'want', 'shopping_bag', '#B93232', 0],
  ['Housing', 'expense', 'need', 'home', '#1B1E17', 0],
  ['Salary', 'income', 'income', 'payments', '#2E7D42', 1],
  ['Project Reimbursement', 'income', 'income', 'account_balance_wallet', '#2E7D42', 1],
  ['Business Income', 'income', 'income', 'storefront', '#2E7D42', 0],
  ['Investment Income', 'income', 'income', 'trending_up', '#2E7D42', 0],
];

const DEFAULT_MAINTENANCE_CATEGORIES: Array<[string, string, string, string]> = [
  ['Engine', 'cog', '#1B1E17', 'Engine blocks, bolts, belts, and mechanical assemblies'],
  ['Lubricant', 'droplets', '#9B6E24', 'Engine oils, transmission fluids, and chassis grease'],
  ['Tire', 'disc', '#2B3025', 'Fleet tires, inner tubes, and valve assemblies'],
  ['Electrical', 'zap', '#855C18', 'Batteries, alternators, lamps, and wiring harnesses'],
  ['Brake System', 'shield', '#C93B3B', 'Brake pads, linings, drums, and hydraulic components'],
  ['Cooling System', 'thermometer', '#2E7D42', 'Radiator coolants, hoses, and thermostats'],
  ['Filter', 'filter', '#4F5648', 'Oil filters, fuel filters, and air intake filters'],
  ['Other', 'package', '#6B7280', 'General workshop consumables and miscellaneous items'],
];

function seedDefaultCategories(db: DatabaseSync, workspaceId: number, now: string): void {
  const stmt = db.prepare(`
    INSERT INTO transaction_categories (workspace_id, name, type, kind, icon, color, sort_order, is_favorite, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  DEFAULT_CATEGORIES.forEach(([name, type, kind, icon, color, fav], idx) => {
    stmt.run(workspaceId, name, type, kind, icon, color, idx + 1, fav);
  });

  const mcStmt = db.prepare(`
    INSERT OR IGNORE INTO maintenance_categories (workspace_id, name, icon, color, description, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const [name, icon, color, desc] of DEFAULT_MAINTENANCE_CATEGORIES) {
    mcStmt.run(workspaceId, name, icon, color, desc, now, now);
  }
}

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

    const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
    const username = accountRes.username!;
    const phone = phoneRes.phone!;

    const db = getDb();
    const allowRow = db
      .prepare('SELECT id, invitation_status, invited_role, expires_at FROM allowed_emails WHERE email = ?')
      .get(email) as
      | { id: number; invitation_status: string; invited_role: string | null; expires_at: string | null }
      | undefined;

    if (allowRow) {
      if (allowRow.invitation_status === 'revoked') {
        return fail('The invitation for this email has been revoked.', 403);
      }
      if (allowRow.expires_at && new Date(allowRow.expires_at).getTime() <= Date.now()) {
        return fail('The invitation for this email has expired.', 403);
      }
    }

    const existingEmail = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(email) as { id: number } | undefined;
    if (existingEmail) {
      return fail('An account with this email already exists.', 409, {
        email: ['This email is already registered.'],
      });
    }

    const existingUsername = db
      .prepare('SELECT id FROM users WHERE LOWER(username) = ?')
      .get(username.toLowerCase()) as { id: number } | undefined;
    if (existingUsername) {
      return fail('This @DTL.Id account name is already taken.', 409, {
        accountName: [`${username} is already registered.`],
      });
    }

    // Security requirement: browser role selection NEVER grants super_admin directly.
    // Only an active invitation pre-authorized with invited_role = 'super_admin' qualifies.
    const preAuthorizedSuperAdmin =
      allowRow?.invitation_status === 'invited' && allowRow?.invited_role === 'super_admin';
    const assignedRole = preAuthorizedSuperAdmin ? 'super_admin' : 'admin';
    const roleApprovalStatus =
      requestedRole === 'super_admin' && !preAuthorizedSuperAdmin ? 'pending' : 'approved';

    const { raw: verificationToken, hash: verificationHash } = generateActionToken();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      const userRes = db
        .prepare(`
          INSERT INTO users (
            public_id, name, first_name, last_name, phone, username, email,
            password_hash, role, requested_role, role_approval_status,
            email_verified_at, verification_token_hash, verification_expires_at,
            status, last_login_at, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'active', NULL, ?, ?)
        `)
        .run(
          randomUUID(),
          fullName,
          firstName,
          lastName,
          phone,
          username,
          email,
          hashPassword(password),
          assignedRole,
          requestedRole,
          roleApprovalStatus,
          verificationHash,
          expiresAt,
          now,
          now
        );
      const userId = Number(userRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO user_settings (user_id, default_currency, timezone, date_format, theme, hide_balance, payday_day, updated_at)
        VALUES (?, 'IDR', 'Asia/Jakarta', 'DD/MM/YYYY', 'light', 0, 25, ?)
      `).run(userId, now);

      const wsRes = db
        .prepare(`
          INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
          VALUES (?, 'Personal', 'personal', ?, 'IDR', ?, ?)
        `)
        .run(randomUUID(), userId, now, now);
      const workspaceId = Number(wsRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
        VALUES (?, ?, 'workspace_owner', 'active', ?)
      `).run(workspaceId, userId, now);

      seedDefaultCategories(db, workspaceId, now);

      if (allowRow) {
        db.prepare("UPDATE allowed_emails SET invitation_status = 'registered' WHERE id = ?").run(
          Number(allowRow.id)
        );
      }

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const verificationPreviewUrl =
      !process.env.SMTP_HOST || process.env.DTL_ENABLE_LOCAL_SEED === 'true'
        ? `/verify-email?token=${encodeURIComponent(verificationToken)}`
        : undefined;

    return ok(
      {
        email,
        username,
        role: assignedRole,
        requestedRole,
        roleApprovalStatus,
        verificationSent: true,
        verificationPreviewUrl,
      },
      roleApprovalStatus === 'pending'
        ? 'Account created. Verify your email to sign in. Your Super Admin request is pending approval by an existing Super Admin.'
        : 'Account created. Please verify your email address to activate your account.',
      201
    );
  } catch (err) {
    console.error('POST /api/v1/auth/register error:', err);
    return fail('Unable to create account right now', 500);
  }
}
