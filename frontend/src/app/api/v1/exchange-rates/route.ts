import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { getExchangeRates } from '@/lib/finance/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rates = await getExchangeRates(db);
  return ok(rates);
}

export async function PATCH(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    pair?: unknown;
    baseCurrency?: unknown;
    quoteCurrency?: unknown;
    rate?: unknown;
    changePercent?: unknown;
  } | null;

  if (!body) return fail('Invalid JSON body', 400);

  const rawPair = typeof body.pair === 'string' ? body.pair.trim().toUpperCase() : '';
  let pair = rawPair;
  let baseCurrency = typeof body.baseCurrency === 'string' ? body.baseCurrency.trim().toUpperCase() : '';
  let quoteCurrency = typeof body.quoteCurrency === 'string' ? body.quoteCurrency.trim().toUpperCase() : '';

  if (pair && pair.includes('/')) {
    const [b, q] = pair.split('/');
    baseCurrency = b ?? baseCurrency;
    quoteCurrency = q ?? quoteCurrency;
  } else if (baseCurrency && quoteCurrency) {
    pair = `${baseCurrency}/${quoteCurrency}`;
  }

  const rate = Number(body.rate);
  if (!pair || !/^[A-Z]{3,5}\/[A-Z]{3,5}$/.test(pair)) {
    return fail('Provide a valid currency pair (for example USD/IDR)', 400);
  }
  if (!Number.isFinite(rate) || rate <= 0) {
    return fail('Exchange rate must be greater than zero', 400);
  }

  const db = await getDb();
  const now = new Date().toISOString();
  const rateMicros = Math.round(rate * 1_000_000);
  const prev = await db.get<{ id: number; rate_micros: number }>(
    'SELECT id, rate_micros FROM exchange_rates WHERE pair = ?',
    pair
  );

  let changePercent = 0;
  if (body.changePercent !== undefined && Number.isFinite(Number(body.changePercent))) {
    changePercent = Math.round(Number(body.changePercent) * 100) / 100;
  } else if (prev && Number(prev.rate_micros) > 0) {
    changePercent = Math.round(((rateMicros - Number(prev.rate_micros)) / Number(prev.rate_micros)) * 10000) / 100;
  }

  if (prev) {
    await db.run(
      'UPDATE exchange_rates SET rate_micros = ?, change_percent = ?, updated_at = ? WHERE pair = ?',
      rateMicros,
      changePercent,
      now,
      pair
    );
  } else {
    await db.run(
      'INSERT INTO exchange_rates (pair, base_currency, quote_currency, rate_micros, change_percent, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      pair,
      baseCurrency,
      quoteCurrency,
      rateMicros,
      changePercent,
      now
    );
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

export const PUT = PATCH;
