import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import { computeNetWorth } from '@/lib/finance/reports';
import type { AssetRecord, InvestmentHoldingRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();

  const assetRows = await db.all<Record<string, unknown>>(
    `
      SELECT id, workspace_id, name, asset_type, purchase_price_minor,
             current_value_minor, purchase_date, currency_code, wallet_id
      FROM assets
      WHERE workspace_id = ?
      ORDER BY current_value_minor DESC, id DESC
    `,
    auth.workspaceId
  );

  const assets: AssetRecord[] = assetRows.map((a) => ({
    id: Number(a.id),
    workspaceId: Number(a.workspace_id),
    name: String(a.name),
    assetType: String(a.asset_type) as AssetRecord['assetType'],
    purchasePriceMinor: Number(a.purchase_price_minor),
    currentValueMinor: Number(a.current_value_minor),
    purchaseDate: String(a.purchase_date).slice(0, 10),
    currencyCode: String(a.currency_code),
    walletId: a.wallet_id ? Number(a.wallet_id) : null,
  }));

  const invRows = await db.all<Record<string, unknown>>(
    `
      SELECT id, workspace_id, asset_type, symbol, asset_name, quantity,
             average_price_minor, current_price_minor, currency_code
      FROM investment_holdings
      WHERE workspace_id = ?
      ORDER BY (quantity * current_price_minor) DESC, id DESC
    `,
    auth.workspaceId
  );

  const investments: InvestmentHoldingRecord[] = invRows.map((h) => {
    const qty = Number(h.quantity);
    const avgMinor = Number(h.average_price_minor);
    const curMinor = Number(h.current_price_minor);
    const totalCostMinor = Math.round(qty * avgMinor);
    const currentValueMinor = Math.round(qty * curMinor);
    const unrealizedPnlMinor = currentValueMinor - totalCostMinor;
    const roiPercent = totalCostMinor > 0 ? Math.round((unrealizedPnlMinor / totalCostMinor) * 1000) / 10 : 0;

    return {
      id: Number(h.id),
      workspaceId: Number(h.workspace_id),
      assetType: String(h.asset_type) as InvestmentHoldingRecord['assetType'],
      symbol: String(h.symbol),
      assetName: String(h.asset_name),
      quantity: qty,
      averagePriceMinor: avgMinor,
      currentPriceMinor: curMinor,
      currencyCode: String(h.currency_code),
      totalCostMinor,
      currentValueMinor,
      unrealizedPnlMinor,
      roiPercent,
    };
  });

  const netWorth = await computeNetWorth(auth.workspaceId, db);

  return ok({ assets, investments, netWorth });
}

interface CreateAssetBody {
  kind?: 'asset' | 'investment';
  name?: string;
  assetType?: string;
  purchasePrice?: number;
  purchasePriceMinor?: number;
  currentValue?: number;
  currentValueMinor?: number;
  purchaseDate?: string;
  currencyCode?: string;
  walletId?: number | null;
  symbol?: string;
  assetName?: string;
  quantity?: number;
  averagePrice?: number;
  averagePriceMinor?: number;
  currentPrice?: number;
  currentPriceMinor?: number;
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateAssetBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const kind = body.kind === 'investment' ? 'investment' : 'asset';
  const currencyCode = (body.currencyCode ?? auth.user.defaultCurrency ?? 'IDR').toUpperCase();
  const now = new Date().toISOString();
  const db = await getDb();

  if (kind === 'investment') {
    const symbol = (body.symbol ?? '').trim().toUpperCase();
    const assetName = (body.assetName ?? body.name ?? '').trim();
    const allowedInvTypes = new Set(['stock', 'mutual_fund', 'etf', 'gold', 'bond', 'crypto', 'deposit']);
    const assetType = allowedInvTypes.has(body.assetType ?? '') ? body.assetType! : 'stock';
    const quantity = Number(body.quantity ?? 0);
    const avgMinor = resolveMinorAmount(body.averagePriceMinor, body.averagePrice) ?? 0;
    const resolvedCur = resolveMinorAmount(body.currentPriceMinor, body.currentPrice);
    const curMinor = resolvedCur !== undefined ? resolvedCur : avgMinor;

    if (!symbol) return fail('Investment symbol is required', 400);
    if (!assetName) return fail('Investment name is required', 400);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return fail('quantity must be greater than zero', 400);
    }
    if (!Number.isFinite(avgMinor) || avgMinor < 0 || !Number.isFinite(curMinor) || curMinor < 0) {
      return fail('Prices cannot be negative', 400);
    }

    const res = await db.run(
      `
        INSERT INTO investment_holdings (
          workspace_id, asset_type, symbol, asset_name, quantity,
          average_price_minor, current_price_minor, currency_code, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      auth.workspaceId,
      assetType,
      symbol,
      assetName,
      quantity,
      avgMinor,
      curMinor,
      currencyCode,
      now,
      now
    );

    return ok({ id: Number(res.lastInsertRowid), kind: 'investment' }, 'Investment holding added', 201);
  }

  const name = (body.name ?? body.assetName ?? '').trim();
  const allowedAssetTypes = new Set(['gold', 'property', 'vehicle', 'deposit', 'other_asset']);
  const assetType = allowedAssetTypes.has(body.assetType ?? '') ? body.assetType! : 'other_asset';
  const purchaseMinor = resolveMinorAmount(body.purchasePriceMinor, body.purchasePrice) ?? 0;
  const resolvedVal = resolveMinorAmount(body.currentValueMinor, body.currentValue);
  const currentMinor = resolvedVal !== undefined ? resolvedVal : purchaseMinor;
  const purchaseDate = (body.purchaseDate ?? todayJakartaISO()).slice(0, 10);
  const walletId = body.walletId ? Number(body.walletId) : null;

  if (!name) return fail('Asset name is required', 400);
  if (!Number.isFinite(purchaseMinor) || purchaseMinor < 0 || !Number.isFinite(currentMinor) || currentMinor < 0) {
    return fail('Asset values cannot be negative', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    return fail('Invalid purchaseDate format (expected YYYY-MM-DD)', 400);
  }

  const res = await db.run(
    `
      INSERT INTO assets (
        workspace_id, name, asset_type, purchase_price_minor,
        current_value_minor, purchase_date, currency_code, wallet_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    auth.workspaceId,
    name,
    assetType,
    purchaseMinor,
    currentMinor,
    purchaseDate,
    currencyCode,
    walletId,
    now
  );

  return ok({ id: Number(res.lastInsertRowid), kind: 'asset' }, 'Asset added', 201);
}
