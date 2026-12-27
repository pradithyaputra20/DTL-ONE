import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { loadUserWithWorkspaces } from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';
import { getExchangeRates } from '@/lib/finance/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const db = getDb();
  const settingsRow = db
    .prepare(`
      SELECT default_currency, timezone, date_format, theme, hide_balance, payday_day, updated_at
      FROM user_settings
      WHERE user_id = ?
    `)
    .get(auth.user.id) as {
    default_currency: string;
    timezone: string;
    date_format: string;
    theme: string;
    hide_balance: number;
    payday_day: number;
    updated_at: string;
  } | undefined;

  const settings = {
    name: auth.user.name,
    email: auth.user.email,
    role: auth.user.role,
    defaultCurrency: settingsRow?.default_currency ?? auth.user.defaultCurrency,
    timezone: settingsRow?.timezone ?? auth.user.timezone,
    dateFormat: settingsRow?.date_format ?? auth.user.dateFormat,
    theme: (settingsRow?.theme === 'dark' ? 'dark' : 'light') as 'light' | 'dark',
    hideBalance: Boolean(settingsRow?.hide_balance ?? auth.user.hideBalance),
    paydayDay: Number(settingsRow?.payday_day ?? auth.user.paydayDay),
    updatedAt: settingsRow?.updated_at ?? null,
  };

  const exchangeRates = getExchangeRates(db);

  if (auth.user.role === 'super_admin') {
    const allowedRows = db
      .prepare(`
        SELECT id, email, invitation_status, invited_by, expires_at, created_at
        FROM allowed_emails
        ORDER BY created_at DESC, id DESC
      `)
      .all() as Array<{
      id: number;
      email: string;
      invitation_status: string;
      invited_by: number | null;
      expires_at: string | null;
      created_at: string;
    }>;

    const allowedEmails = allowedRows.map((r) => ({
      id: Number(r.id),
      email: String(r.email),
      invitationStatus: String(r.invitation_status),
      invitedBy: r.invited_by ? Number(r.invited_by) : null,
      expiresAt: r.expires_at,
      createdAt: String(r.created_at),
    }));

    return ok({ settings, exchangeRates, allowedEmails });
  }

  return ok({ settings, exchangeRates });
}

export async function PUT(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    defaultCurrency?: unknown;
    timezone?: unknown;
    dateFormat?: unknown;
    theme?: unknown;
    hideBalance?: unknown;
    paydayDay?: unknown;
  } | null;

  if (!body) return fail('Invalid request body', 400);

  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT OR IGNORE INTO user_settings (user_id, default_currency, timezone, date_format, theme, hide_balance, payday_day, updated_at)
    VALUES (?, 'IDR', 'Asia/Jakarta', 'DD/MM/YYYY', 'light', 0, 25, ?)
  `).run(auth.user.id, now);

  const current = db
    .prepare('SELECT default_currency, timezone, date_format, theme, hide_balance, payday_day FROM user_settings WHERE user_id = ?')
    .get(auth.user.id) as {
    default_currency: string;
    timezone: string;
    date_format: string;
    theme: string;
    hide_balance: number;
    payday_day: number;
  };

  let nextName: string | null = null;
  if (body.name !== undefined) {
    const trimmed = typeof body.name === 'string' ? body.name.trim() : '';
    if (trimmed.length < 2 || trimmed.length > 80) {
      return fail('Name must be between 2 and 80 characters', 400);
    }
    nextName = trimmed;
  }

  let nextCurrency = current.default_currency;
  if (body.defaultCurrency !== undefined) {
    const code = typeof body.defaultCurrency === 'string' ? body.defaultCurrency.trim().toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(code)) {
      return fail('Default currency must be a 3-letter ISO code', 400);
    }
    nextCurrency = code;
  }

  let nextTimezone = current.timezone;
  if (body.timezone !== undefined) {
    const tz = typeof body.timezone === 'string' ? body.timezone.trim() : '';
    if (!tz || tz.length > 60) {
      return fail('Invalid timezone', 400);
    }
    nextTimezone = tz;
  }

  let nextDateFormat = current.date_format;
  if (body.dateFormat !== undefined) {
    const fmt = typeof body.dateFormat === 'string' ? body.dateFormat.trim() : '';
    if (!fmt || fmt.length > 20) {
      return fail('Invalid date format', 400);
    }
    nextDateFormat = fmt;
  }

  let nextTheme = current.theme === 'dark' ? 'dark' : 'light';
  if (body.theme !== undefined) {
    if (body.theme !== 'light' && body.theme !== 'dark') {
      return fail("Theme must be 'light' or 'dark'", 400);
    }
    nextTheme = body.theme;
  }

  const nextHideBalance = body.hideBalance !== undefined
    ? (body.hideBalance ? 1 : 0)
    : Number(current.hide_balance);

  let nextPaydayDay = Number(current.payday_day);
  if (body.paydayDay !== undefined) {
    const pd = Number(body.paydayDay);
    if (!Number.isInteger(pd) || pd < 1 || pd > 31) {
      return fail('Payday day must be an integer between 1 and 31', 400);
    }
    nextPaydayDay = pd;
  }

  if (nextName !== null) {
    db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(nextName, now, auth.user.id);
  }

  db.prepare(`
    UPDATE user_settings
    SET default_currency = ?, timezone = ?, date_format = ?, theme = ?,
        hide_balance = ?, payday_day = ?, updated_at = ?
    WHERE user_id = ?
  `).run(
    nextCurrency,
    nextTimezone,
    nextDateFormat,
    nextTheme,
    nextHideBalance,
    nextPaydayDay,
    now,
    auth.user.id
  );

  const updatedUser = loadUserWithWorkspaces(auth.user.id, auth.workspaceId, db);
  if (!updatedUser) {
    return fail('Failed to reload updated user profile', 500);
  }

  return ok(updatedUser, 'Settings updated');
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    action?: unknown;
    email?: unknown;
    expiresAt?: unknown;
    pair?: unknown;
    baseCurrency?: unknown;
    quoteCurrency?: unknown;
    rate?: unknown;
    changePercent?: unknown;
  } | null;

  const action = typeof body?.action === 'string' ? body.action.trim() : '';
  const db = getDb();
  const now = new Date().toISOString();

  if (action === 'add_allowed_email') {
    if (auth.user.role !== 'super_admin') {
      return fail('Super admin permission required', 403);
    }

    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('Please provide a valid email address', 400);
    }

    const existing = db.prepare('SELECT id FROM allowed_emails WHERE email = ?').get(email);
    if (existing) {
      return fail('This email is already on the allowlist', 409);
    }

    const expiresAt = typeof body?.expiresAt === 'string' && body.expiresAt.trim()
      ? body.expiresAt.trim()
      : null;

    const res = db
      .prepare(`
        INSERT INTO allowed_emails (email, invitation_status, invited_by, expires_at, created_at)
        VALUES (?, 'invited', ?, ?, ?)
      `)
      .run(email, auth.user.id, expiresAt, now);

    return ok(
      {
        id: Number(res.lastInsertRowid),
        email,
        invitationStatus: 'invited',
        invitedBy: auth.user.id,
        expiresAt,
        createdAt: now,
      },
      'Email added to allowlist',
      201
    );
  }

  if (action === 'update_rate') {
    const rawPair = typeof body?.pair === 'string' ? body.pair.trim().toUpperCase() : '';
    let pair = rawPair;
    let baseCurrency = typeof body?.baseCurrency === 'string' ? body.baseCurrency.trim().toUpperCase() : '';
    let quoteCurrency = typeof body?.quoteCurrency === 'string' ? body.quoteCurrency.trim().toUpperCase() : '';

    if (pair && pair.includes('/')) {
      const [b, q] = pair.split('/');
      baseCurrency = b ?? baseCurrency;
      quoteCurrency = q ?? quoteCurrency;
    } else if (baseCurrency && quoteCurrency) {
      pair = `${baseCurrency}/${quoteCurrency}`;
    }

    const rate = Number(body?.rate);
    if (!pair || !/^[A-Z]{3,5}\/[A-Z]{3,5}$/.test(pair)) {
      return fail('Provide a valid currency pair (for example USD/IDR)', 400);
    }
    if (!Number.isFinite(rate) || rate <= 0) {
      return fail('Exchange rate must be greater than zero', 400);
    }

    const rateMicros = Math.round(rate * 1_000_000);
    const prev = db
      .prepare('SELECT id, rate_micros FROM exchange_rates WHERE pair = ?')
      .get(pair) as { id: number; rate_micros: number } | undefined;

    let changePercent = 0;
    if (body?.changePercent !== undefined && Number.isFinite(Number(body.changePercent))) {
      changePercent = Math.round(Number(body.changePercent) * 100) / 100;
    } else if (prev && Number(prev.rate_micros) > 0) {
      changePercent = Math.round(((rateMicros - Number(prev.rate_micros)) / Number(prev.rate_micros)) * 10000) / 100;
    }

    if (prev) {
      db.prepare(`
        UPDATE exchange_rates
        SET rate_micros = ?, change_percent = ?, updated_at = ?
        WHERE pair = ?
      `).run(rateMicros, changePercent, now, pair);
    } else {
      db.prepare(`
        INSERT INTO exchange_rates (pair, base_currency, quote_currency, rate_micros, change_percent, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(pair, baseCurrency, quoteCurrency, rateMicros, changePercent, now);
    }

    return ok(
      {
        pair,
        baseCurrency,
        quoteCurrency,
        rateMicros,
        rateDisplay: rateMicros / 1_000_000,
        changePercent,
        updatedAt: now,
      },
      'Exchange rate updated'
    );
  }

  return fail("Invalid action. Expected 'add_allowed_email' or 'update_rate'", 400);
}
