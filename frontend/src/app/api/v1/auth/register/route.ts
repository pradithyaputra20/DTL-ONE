import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { hashPassword } from '@/lib/auth/password';
import {
  cookieOptions,
  createSession,
  loadUserWithWorkspaces,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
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

function seedDefaultCategories(db: DatabaseSync, workspaceId: number): void {
  const stmt = db.prepare(`
    INSERT INTO transaction_categories (workspace_id, name, type, kind, icon, color, sort_order, is_favorite, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  DEFAULT_CATEGORIES.forEach(([name, type, kind, icon, color, fav], idx) => {
    stmt.run(workspaceId, name, type, kind, icon, color, idx + 1, fav);
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      name?: unknown;
      email?: unknown;
      password?: unknown;
    } | null;

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (name.length < 2 || name.length > 80) {
      return fail('Name must be between 2 and 80 characters', 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('Please provide a valid email address', 400);
    }
    if (password.length < 8) {
      return fail('Password must be at least 8 characters long', 400);
    }

    const db = getDb();
    const allowRow = db
      .prepare('SELECT id, invitation_status, expires_at FROM allowed_emails WHERE email = ?')
      .get(email) as { id: number; invitation_status: string; expires_at: string | null } | undefined;

    if (!allowRow) {
      return fail('This email is not on the invitation allowlist', 403);
    }
    if (allowRow.invitation_status === 'revoked') {
      return fail('The invitation for this email has been revoked', 403);
    }
    if (allowRow.expires_at && new Date(allowRow.expires_at).getTime() <= Date.now()) {
      return fail('The invitation for this email has expired', 403);
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
    if (existingUser || allowRow.invitation_status === 'registered') {
      return fail('An account with this email already exists', 409);
    }

    const now = new Date().toISOString();
    let userId = 0;
    let workspaceId = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      const userRes = db
        .prepare(`
          INSERT INTO users (public_id, name, email, password_hash, role, status, last_login_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'user', 'active', ?, ?, ?)
        `)
        .run(randomUUID(), name, email, hashPassword(password), now, now, now);
      userId = Number(userRes.lastInsertRowid);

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
      workspaceId = Number(wsRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
        VALUES (?, ?, 'workspace_owner', 'active', ?)
      `).run(workspaceId, userId, now);

      seedDefaultCategories(db, workspaceId);

      db.prepare("UPDATE allowed_emails SET invitation_status = 'registered' WHERE id = ?").run(Number(allowRow.id));

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const { token, expiresAt } = createSession(userId, workspaceId, db);
    const sessionUser = loadUserWithWorkspaces(userId, workspaceId, db);
    if (!sessionUser) {
      return fail('Account created, but failed to initialize session', 500);
    }

    const response = ok(sessionUser, 'Account created', 201);
    response.cookies.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
    return response;
  } catch (err) {
    console.error('POST /api/v1/auth/register error:', err);
    return fail('Unable to create account right now', 500);
  }
}
