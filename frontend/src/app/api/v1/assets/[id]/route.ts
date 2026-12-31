import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UpdateAssetBody {
  kind?: 'asset' | 'investment';
  name?: string;
  assetType?: string;
  purchasePrice?: number;
  purchasePriceMinor?: number;
  currentValue?: number;
  currentValueMinor?: number;
  purchaseDate?: string;
  symbol?: string;
  assetName?: string;
  quantity?: number;
  averagePrice?: number;
  averagePriceMinor?: number;
  currentPrice?: number;
  currentPriceMinor?: number;
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const itemId = parseIntId(rawId);
  if (!itemId) return fail('Invalid ID', 400);

  const body = (await req.json().catch(() => null)) as UpdateAssetBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const kind = (req.nextUrl.searchParams.get('kind') ?? body.kind ?? 'asset') === 'investment' ? 'investment' : 'asset';
  const db = await getDb();

  if (kind === 'investment') {
    const existing = await db.get<Record<string, unknown>>(
      `
        SELECT id, asset_type, symbol, asset_name, quantity, average_price_minor, current_price_minor
        FROM investment_holdings
        WHERE id = ? AND workspace_id = ?
      `,
      itemId,
      auth.workspaceId
    );

    if (!existing) return fail('Investment holding not found', 404);

    const symbol = body.symbol !== undefined ? body.symbol.trim().toUpperCase() : String(existing.symbol);
    const assetName =
      body.assetName !== undefined
        ? body.assetName.trim()
        : body.name !== undefined
          ? body.name.trim()
          : String(existing.asset_name);
    const assetType = body.assetType ?? String(existing.asset_type);
    const quantity = body.quantity !== undefined ? Number(body.quantity) : Number(existing.quantity);
    const resolvedAvg = resolveMinorAmount(body.averagePriceMinor, body.averagePrice);
    const avgMinor = resolvedAvg !== undefined ? resolvedAvg : Number(existing.average_price_minor);
    const resolvedCur = resolveMinorAmount(body.currentPriceMinor, body.currentPrice);
    const curMinor = resolvedCur !== undefined ? resolvedCur : Number(existing.current_price_minor);

    if (!symbol || !assetName) return fail('Symbol and asset name are required', 400);
    if (!Number.isFinite(quantity) || quantity <= 0) return fail('Quantity must be greater than zero', 400);
    if (avgMinor < 0 || curMinor < 0) return fail('Prices cannot be negative', 400);

    await db.run(
      `
        UPDATE investment_holdings
        SET asset_type = ?, symbol = ?, asset_name = ?, quantity = ?,
            average_price_minor = ?, current_price_minor = ?, updated_at = ?
        WHERE id = ? AND workspace_id = ?
      `,
      assetType,
      symbol,
      assetName,
      quantity,
      avgMinor,
      curMinor,
      new Date().toISOString(),
      itemId,
      auth.workspaceId
    );

    return ok({ id: itemId, kind: 'investment' }, 'Investment holding updated');
  }

  const existing = await db.get<Record<string, unknown>>(
    `
      SELECT id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date
      FROM assets
      WHERE id = ? AND workspace_id = ?
    `,
    itemId,
    auth.workspaceId
  );

  if (!existing) return fail('Asset not found', 404);

  const name = body.name !== undefined ? body.name.trim() : String(existing.name);
  const assetType = body.assetType ?? String(existing.asset_type);
  const resolvedPurchase = resolveMinorAmount(body.purchasePriceMinor, body.purchasePrice);
  const purchaseMinor = resolvedPurchase !== undefined ? resolvedPurchase : Number(existing.purchase_price_minor);
  const resolvedCurVal = resolveMinorAmount(body.currentValueMinor, body.currentValue);
  const currentMinor = resolvedCurVal !== undefined ? resolvedCurVal : Number(existing.current_value_minor);
  const purchaseDate = body.purchaseDate
    ? String(body.purchaseDate).slice(0, 10)
    : String(existing.purchase_date).slice(0, 10);

  if (!name) return fail('Asset name cannot be empty', 400);
  if (purchaseMinor < 0 || currentMinor < 0) return fail('Asset values cannot be negative', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) return fail('Invalid purchaseDate format', 400);

  await db.run(
    `
      UPDATE assets
      SET name = ?, asset_type = ?, purchase_price_minor = ?, current_value_minor = ?, purchase_date = ?
      WHERE id = ? AND workspace_id = ?
    `,
    name,
    assetType,
    purchaseMinor,
    currentMinor,
    purchaseDate,
    itemId,
    auth.workspaceId
  );

  return ok({ id: itemId, kind: 'asset' }, 'Asset updated');
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const itemId = parseIntId(rawId);
  if (!itemId) return fail('Invalid ID', 400);

  const kind = req.nextUrl.searchParams.get('kind') === 'investment' ? 'investment' : 'asset';
  const db = await getDb();

  const table = kind === 'investment' ? 'investment_holdings' : 'assets';
  const res = await db.run(`DELETE FROM ${table} WHERE id = ? AND workspace_id = ?`, itemId, auth.workspaceId);

  if (Number(res.changes) === 0) {
    return fail(kind === 'investment' ? 'Investment holding not found' : 'Asset not found', 404);
  }
  return ok({ id: itemId, kind }, kind === 'investment' ? 'Investment holding deleted' : 'Asset deleted');
}
