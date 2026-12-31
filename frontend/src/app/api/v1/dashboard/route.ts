import { NextRequest } from 'next/server';
import { ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import {
  computeNetWorth,
  getActivityStreakDays,
  getExchangeRates,
  getFinancialReport,
  listWallets,
} from '@/lib/finance/reports';
import type { AdjustmentDirection, TransactionRecord, TransactionType } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const rawMonth = req.nextUrl.searchParams.get('month') ?? '';
  const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : todayJakartaISO().slice(0, 7);
  const db = await getDb();

  const report = await getFinancialReport(auth.workspaceId, 'month', month, undefined, undefined, db);
  const wallets = await listWallets(auth.workspaceId, db);
  const exchangeRates = await getExchangeRates(db);
  const streakDays = await getActivityStreakDays(auth.workspaceId, db);
  const netWorth = await computeNetWorth(auth.workspaceId, db);

  const sidebarBalanceMinor = wallets
    .filter((w) => w.includeInTotal)
    .reduce((acc, w) => acc + w.convertedIdrMinor, 0);

  const recentRows = await db.all(`
      SELECT
        t.*,
        w.name AS wallet_name,
        dw.name AS destination_wallet_name,
        c.name AS category_name,
        c.icon AS category_icon,
        c.kind AS category_kind,
        (SELECT a.id FROM transaction_attachments a WHERE a.transaction_id = t.id ORDER BY a.id DESC LIMIT 1) AS attachment_id,
        (SELECT a.original_filename FROM transaction_attachments a WHERE a.transaction_id = t.id ORDER BY a.id DESC LIMIT 1) AS attachment_filename
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN wallets dw ON dw.id = t.destination_wallet_id
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.workspace_id = ? AND t.deleted_at IS NULL
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT 8
    `, auth.workspaceId) as Array<Record<string, unknown>>;

  const tagsByTx = new Map<number, string[]>();
  if (recentRows.length > 0) {
    const ids = recentRows.map((r) => Number(r.id));
    const placeholders = ids.map(() => '?').join(',');
    const tagRows = await db.all(`
        SELECT r.transaction_id, tg.name
        FROM transaction_tag_relations r
        JOIN transaction_tags tg ON tg.id = r.tag_id
        WHERE r.transaction_id IN (${placeholders})
      `, ...ids) as Array<{ transaction_id: number; name: string }>;
    for (const tr of tagRows) {
      const list = tagsByTx.get(Number(tr.transaction_id)) ?? [];
      list.push(tr.name);
      tagsByTx.set(Number(tr.transaction_id), list);
    }
  }

  const recentTransactions: TransactionRecord[] = recentRows.map((r) => {
    const txId = Number(r.id);
    return {
      id: txId,
      publicId: String(r.public_id),
      workspaceId: Number(r.workspace_id),
      walletId: Number(r.wallet_id),
      walletName: String(r.wallet_name),
      destinationWalletId: r.destination_wallet_id ? Number(r.destination_wallet_id) : null,
      destinationWalletName: r.destination_wallet_name ? String(r.destination_wallet_name) : null,
      transactionGroupId: r.transaction_group_id ? String(r.transaction_group_id) : null,
      transactionNumber: String(r.transaction_number),
      transactionType: String(r.transaction_type) as TransactionType,
      transferDirection: r.transfer_direction ? (String(r.transfer_direction) as 'out' | 'in') : null,
      adjustmentDirection: r.adjustment_direction ? (String(r.adjustment_direction) as AdjustmentDirection) : null,
      categoryId: r.category_id ? Number(r.category_id) : null,
      categoryName: r.category_name ? String(r.category_name) : null,
      categoryIcon: r.category_icon ? String(r.category_icon) : null,
      categoryKind: r.category_kind ? (String(r.category_kind) as TransactionRecord['categoryKind']) : null,
      description: String(r.description),
      amountMinor: Number(r.amount_minor),
      currencyCode: String(r.currency_code),
      transactionDate: String(r.transaction_date),
      notes: r.notes ? String(r.notes) : null,
      tags: tagsByTx.get(txId) ?? [],
      attachmentId: r.attachment_id ? Number(r.attachment_id) : null,
      attachmentFilename: r.attachment_filename ? String(r.attachment_filename) : null,
      status: String(r.status) as TransactionRecord['status'],
      createdAt: String(r.created_at),
    };
  });

  const unreadRow = await db.get(`
      SELECT COUNT(*) AS cnt
      FROM notifications
      WHERE user_id = ? AND read_at IS NULL AND (workspace_id = ? OR workspace_id IS NULL)
    `, auth.user.id, auth.workspaceId) as { cnt: number };
  const unreadCount = Number(unreadRow.cnt);

  const yearPrefix = month.slice(0, 4);
  const yearReport = await getFinancialReport(auth.workspaceId, 'year', month, undefined, undefined, db);
  const annualSummary = {
    year: Number(yearPrefix),
    incomeMinor: yearReport.incomeMinor,
    expenseMinor: yearReport.expenseMinor,
    netFlowMinor: yearReport.netFlowMinor,
    savingsRate: yearReport.savingsRate,
    transactionCount: yearReport.transactionCount,
    monthlyComparison: yearReport.monthlyComparison.filter((m) => m.month.startsWith(yearPrefix)),
  };

  return ok({
    month,
    report,
    wallets,
    recentTransactions,
    exchangeRates,
    streakDays,
    notifications: { unreadCount },
    unreadCount,
    netWorth,
    sidebarBalanceMinor,
    annualSummary,
  });
}
