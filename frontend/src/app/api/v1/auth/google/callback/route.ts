import { randomBytes, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { hashPassword } from '@/lib/auth/password';
import { getHomePathForRole } from '@/lib/auth/roles';
import { cookieOptions, createSession, loadUserWithWorkspaces, SESSION_COOKIE_NAME } from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';
import { seedWorkspaceStarters } from '@/lib/db/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL('/login?google=unconfigured', req.url));
  }

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const savedState = req.cookies.get('dtl_google_oauth_state')?.value;

  if (!code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(new URL('/login?google=failed', req.url));
  }

  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() || `${req.nextUrl.origin}/api/v1/auth/google/callback`;

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) {
      return NextResponse.redirect(new URL('/login?google=failed', req.url));
    }
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return NextResponse.redirect(new URL('/login?google=failed', req.url));
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileRes.ok) {
      return NextResponse.redirect(new URL('/login?google=failed', req.url));
    }
    const profile = (await profileRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      given_name?: string;
      family_name?: string;
      name?: string;
    };

    if (!profile.sub || !profile.email || !profile.email_verified) {
      return NextResponse.redirect(new URL('/login?google=unverified', req.url));
    }

    const db = await getDb();
    const email = profile.email.toLowerCase();
    const now = new Date().toISOString();

    const existing = await db.get<{ id: number; google_id: string | null; email_verified_at: string | null }>(
      'SELECT id, google_id, email_verified_at FROM users WHERE google_id = ? OR LOWER(email) = ?',
      profile.sub,
      email
    );

    let userId: number;
    if (existing) {
      userId = Number(existing.id);
      await db.run(
        `
          UPDATE users
          SET google_id = COALESCE(google_id, ?),
              email_verified_at = COALESCE(email_verified_at, ?),
              last_login_at = ?,
              updated_at = ?
          WHERE id = ?
        `,
        profile.sub,
        now,
        now,
        now,
        userId
      );
    } else {
      const firstName = profile.given_name || profile.name?.split(/\s+/)[0] || 'Google';
      const lastName = profile.family_name || '';
      const fullName = profile.name || [firstName, lastName].filter(Boolean).join(' ');
      const baseHandle = (email.split('@')[0] || 'user').replace(/[^a-zA-Z0-9._-]/g, '');
      let username = `${baseHandle}@DTL.Id`;
      const dup = await db.get('SELECT id FROM users WHERE LOWER(username) = ?', username.toLowerCase());
      if (dup) {
        username = `${baseHandle}${randomBytes(2).toString('hex')}@DTL.Id`;
      }

      userId = await db.transaction(async (tx) => {
        const res = await tx.run(
          `
            INSERT INTO users (
              public_id, name, first_name, last_name, username, email, google_id,
              password_hash, role, requested_role, role_approval_status,
              email_verified_at, status, last_login_at, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', 'admin', 'approved', ?, 'active', ?, ?, ?)
          `,
          randomUUID(),
          fullName,
          firstName,
          lastName,
          username,
          email,
          profile.sub,
          hashPassword(randomBytes(24).toString('hex')),
          now,
          now,
          now,
          now
        );
        const newUserId = Number(res.lastInsertRowid);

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
        const wsId = Number(wsRes.lastInsertRowid);

        await tx.run(
          `
            INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
            VALUES (?, ?, 'workspace_owner', 'active', ?)
          `,
          wsId,
          newUserId,
          now
        );

        await seedWorkspaceStarters(tx, wsId, 'IDR', true);
        return newUserId;
      });
    }

    const { token, expiresAt } = await createSession(userId, undefined, db, { rememberMe: true });
    const sessionUser = await loadUserWithWorkspaces(userId, null, db);
    const redirectPath = getHomePathForRole(sessionUser?.role);
    const response = NextResponse.redirect(new URL(redirectPath, req.url));
    response.cookies.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
    response.cookies.set('dtl_google_oauth_state', '', { path: '/', maxAge: 0 });
    return response;
  } catch (err) {
    console.error('GET /api/v1/auth/google/callback error:', err);
    return NextResponse.redirect(new URL('/login?google=failed', req.url));
  }
}
