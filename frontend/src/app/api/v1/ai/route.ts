import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { formatMoney, todayJakartaISO } from '@/lib/finance/money';
import { computeNetWorth, getFinancialReport, listWallets } from '@/lib/finance/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface TransactionDraft {
  type: 'income' | 'expense';
  amount: number;
  description: string;
  categoryName: string | null;
  walletName: string | null;
  date: string;
}

function parseAmountToken(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  const suffixMatch = cleaned.match(/^([0-9]+(?:[.,][0-9]+)?)\s*(k|rb|ribu|jt|juta|m)?$/);
  if (!suffixMatch) return null;
  let numStr = suffixMatch[1];
  const suffix = suffixMatch[2] ?? '';
  if (suffix) {
    numStr = numStr.replace(',', '.');
  } else {
    numStr = numStr.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.');
  }
  const base = Number(numStr);
  if (!Number.isFinite(base) || base <= 0) return null;
  if (suffix === 'k' || suffix === 'rb' || suffix === 'ribu') return Math.round(base * 1_000);
  if (suffix === 'jt' || suffix === 'juta' || suffix === 'm') return Math.round(base * 1_000_000);
  return base;
}

function tryParseTransactionDraft(
  prompt: string,
  wallets: Array<{ name: string }>,
  categories: Array<{ name: string; type: string }>
): TransactionDraft | null {
  const trimmed = prompt.trim();
  const lower = trimmed.toLowerCase();

  const intentMatch = lower.match(
    /^(?:record|add|log|save|create|spent|spend|paid|pay|bought|buy|received|receive|earned|earn|income|expense|catat|tambah)\b/
  );
  if (!intentMatch) return null;

  const isIncome = /\b(?:income|salary|received|receive|earned|earn|bonus|refund|reimbursement|pemasukan)\b/.test(lower);
  const type: 'income' | 'expense' = isIncome ? 'income' : 'expense';

  // Extract amount token (prefer explicit currency or standalone number >= 100 or with k/rb/jt/m suffix).
  const amtMatches = [...trimmed.matchAll(/(?:rp\.?\s*|idr\s*)?([0-9][0-9.,]*\s*(?:k|rb|ribu|jt|juta|m)?)\b/gi)];
  let amount: number | null = null;
  let amountToken = '';
  for (const m of amtMatches) {
    const parsed = parseAmountToken(m[1]);
    if (parsed !== null && parsed > 0) {
      amount = parsed;
      amountToken = m[0];
      break;
    }
  }
  if (!amount) return null;

  // Match wallet name mentioned in prompt.
  let walletName: string | null = null;
  const walletSorted = [...wallets].sort((a, b) => b.name.length - a.name.length);
  for (const w of walletSorted) {
    if (lower.includes(w.name.toLowerCase())) {
      walletName = w.name;
      break;
    }
  }
  if (!walletName) {
    const fromMatch = trimmed.match(/\b(?:from|via|using|in|to|into|ke|dari)\s+([A-Za-z0-9 ]{2,30})$/i);
    if (fromMatch) {
      const candidate = fromMatch[1].trim().toLowerCase();
      const partial = walletSorted.find((w) => w.name.toLowerCase().includes(candidate) || candidate.includes(w.name.toLowerCase()));
      walletName = partial ? partial.name : fromMatch[1].trim();
    } else if (walletSorted.length > 0) {
      walletName = walletSorted[0].name;
    }
  }

  // Match category by name or common keyword heuristic.
  let categoryName: string | null = null;
  const typeCats = categories.filter((c) => c.type === type);
  for (const c of typeCats) {
    if (lower.includes(c.name.toLowerCase())) {
      categoryName = c.name;
      break;
    }
  }
  if (!categoryName) {
    const keywordMap: Array<[RegExp, string]> = [
      [/lunch|dinner|breakfast|coffee|food|meal|grocer|snack|makan|kopi/, 'Food & Dining'],
      [/taxi|grab|gojek|toll|commut|fuel|gas|bill|internet|electric|water|mobile|transit/, 'Bills & Transit'],
      [/laptop|monitor|keyboard|mouse|desk|chair|equipment|hardware/, 'Equipment'],
      [/cloud|software|ai|subscription|domain|hosting|saas/, 'Software & AI'],
      [/doctor|clinic|medicine|health|gym|pharmacy/, 'Health'],
      [/movie|cinema|game|entertainment|concert/, 'Entertainment'],
      [/shop|clothes|bag|shoes|beli/, 'Shopping'],
      [/rent|housing|apartment|ipl/, 'Housing'],
      [/salary|payroll|gaji/, 'Salary'],
      [/reimburse/, 'Project Reimbursement'],
      [/dividend|coupon|interest|yield/, 'Investment Income'],
      [/client|invoice|project|business/, 'Business Income'],
    ];
    for (const [re, targetName] of keywordMap) {
      if (re.test(lower) && typeCats.some((c) => c.name === targetName)) {
        categoryName = targetName;
        break;
      }
    }
  }
  if (!categoryName && typeCats.length > 0) {
    categoryName = typeCats[0].name;
  }

  // Build concise description by stripping leading command verb, amount, and trailing "from <wallet>".
  let desc = trimmed
    .replace(/^(?:record|add|log|save|create|spent|spend|paid|pay|bought|buy|received|receive|earned|earn|income|expense|catat|tambah)\s+(?:an?\s+)?(?:expense|income)?\s*/i, '')
    .replace(amountToken, '')
    .replace(/\b(?:from|via|using|in|to|into|ke|dari)\s+[A-Za-z0-9 ]{2,30}$/i, '')
    .replace(/\b(?:for|on|rp\.?|idr)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!desc) {
    desc = categoryName ?? (type === 'income' ? 'Recorded income' : 'Recorded expense');
  } else {
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  }

  return {
    type,
    amount,
    description: desc.slice(0, 120),
    categoryName,
    walletName,
    date: todayJakartaISO(),
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows = await db.all(`
      SELECT id, role, content, draft_json, created_at
      FROM ai_messages
      WHERE user_id = ? AND workspace_id = ?
      ORDER BY id ASC
      LIMIT 100
    `, auth.user.id, auth.workspaceId) as Array<Record<string, unknown>>;

  const messages = rows.map((r) => {
    let draftJson: TransactionDraft | null = null;
    if (typeof r.draft_json === 'string' && r.draft_json) {
      try {
        draftJson = JSON.parse(r.draft_json) as TransactionDraft;
      } catch {
        draftJson = null;
      }
    }
    return {
      id: Number(r.id),
      role: String(r.role) as 'user' | 'assistant',
      content: String(r.content),
      draftJson,
      createdAt: String(r.created_at),
    };
  });

  return ok(messages);
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { prompt?: string } | null;
  const prompt = (body?.prompt ?? '').trim();
  if (!prompt) return fail('Prompt cannot be empty', 400);
  if (prompt.length > 2000) return fail('Prompt is too long (max 2000 characters)', 400);

  const db = await getDb();
  const currentMonth = todayJakartaISO().slice(0, 7);
  const report = await getFinancialReport(auth.workspaceId, 'month', currentMonth, undefined, undefined, db);
  const netWorth = await computeNetWorth(auth.workspaceId, db);
  const wallets = await listWallets(auth.workspaceId, db);

  const categories = await db.all('SELECT name, type FROM transaction_categories WHERE workspace_id = ? ORDER BY sort_order ASC, id ASC', auth.workspaceId) as Array<{ name: string; type: string }>;

  const budgets = await db.all(`
      SELECT name, total_limit_minor, start_date, end_date
      FROM budgets
      WHERE workspace_id = ? AND status = 'active'
      ORDER BY start_date DESC
      LIMIT 5
    `, auth.workspaceId) as Array<{ name: string; total_limit_minor: number; start_date: string; end_date: string }>;

  const goals = await db.all(`
      SELECT name, target_amount_minor, current_amount_minor, status
      FROM savings_goals
      WHERE workspace_id = ? AND status != 'archived'
      ORDER BY id DESC
      LIMIT 5
    `, auth.workspaceId) as Array<{ name: string; target_amount_minor: number; current_amount_minor: number; status: string }>;

  const debts = await db.all(`
      SELECT record_kind, counterparty_name, outstanding_amount_minor, due_date
      FROM debts
      WHERE workspace_id = ? AND status != 'settled'
      ORDER BY due_date IS NULL ASC, due_date ASC
      LIMIT 5
    `, auth.workspaceId) as Array<{ record_kind: string; counterparty_name: string; outstanding_amount_minor: number; due_date: string | null }>;

  const draftJson = tryParseTransactionDraft(prompt, wallets, categories);
  const lower = prompt.toLowerCase();
  const currency = auth.user.defaultCurrency || 'IDR';

  let reply = '';
  if (draftJson) {
    reply =
      `I prepared a ${draftJson.type} draft without modifying your ledger yet. ` +
      `Please review and click Confirm & Save:\n` +
      `- Description: ${draftJson.description}\n` +
      `- Amount: ${currency} ${draftJson.amount.toLocaleString('en-US')}\n` +
      `- Category: ${draftJson.categoryName ?? 'Uncategorized'}\n` +
      `- Wallet: ${draftJson.walletName ?? 'Default'}\n` +
      `- Date: ${draftJson.date}`;
  } else if (/net\s*worth|asset|wealth|liabilit/.test(lower)) {
    reply =
      `Net Worth Summary:\n` +
      `- Net Worth: ${formatMoney(netWorth.netWorthMinor, currency)}\n` +
      `- Liquid Assets (Wallets): ${formatMoney(netWorth.liquidAssetsMinor, currency)}\n` +
      `- Investments: ${formatMoney(netWorth.investmentMinor, currency)}\n` +
      `- Fixed Assets: ${formatMoney(netWorth.fixedAssetsMinor, currency)}\n` +
      `- Total Liabilities: ${formatMoney(netWorth.totalLiabilitiesMinor, currency)} ` +
      `(Cards ${formatMoney(netWorth.creditCardLiabilityMinor, currency)}, Debts ${formatMoney(netWorth.debtLiabilityMinor, currency)}, Installments ${formatMoney(netWorth.installmentLiabilityMinor, currency)})`;
  } else if (/wallet|balance|account|cash|rekening/.test(lower)) {
    const lines = wallets.map(
      (w) => `- ${w.name} (${w.currencyCode}): ${formatMoney(w.currentBalanceMinor, w.currencyCode)}`
    );
    reply =
      wallets.length > 0
        ? `Active Wallets (${wallets.length}):\n${lines.join('\n')}\nLiquid total (IDR): ${formatMoney(netWorth.liquidAssetsMinor, 'IDR')}`
        : 'There are no active wallets in this workspace yet.';
  } else if (/budget|limit|safe|pace/.test(lower)) {
    if (budgets.length === 0) {
      reply = `No active budget is configured yet. Current ${report.range.label} expenses are ${formatMoney(report.expenseMinor, currency)}.`;
    } else {
      const b = budgets[0];
      const limitMinor = Number(b.total_limit_minor);
      const pct = limitMinor > 0 ? Math.round((report.expenseMinor / limitMinor) * 1000) / 10 : 0;
      const rem = limitMinor - report.expenseMinor;
      reply =
        `Budget Snapshot (${b.name}):\n` +
        `- Limit: ${formatMoney(limitMinor, currency)}\n` +
        `- Spent this period: ${formatMoney(report.expenseMinor, currency)} (${pct}%)\n` +
        `- Remaining: ${formatMoney(rem, currency)}\n` +
        `- Upcoming scheduled bills: ${formatMoney(report.forecastBillsMinor, currency)}\n` +
        `- Projected total: ${formatMoney(report.projectedTotalMinor, currency)}`;
    }
  } else if (/goal|saving|emergency/.test(lower)) {
    if (goals.length === 0) {
      reply = 'You have no savings goals yet. Create one in Goals to track your targets.';
    } else {
      const lines = goals.map((g) => {
        const tgt = Number(g.target_amount_minor);
        const cur = Number(g.current_amount_minor);
        const pct = tgt > 0 ? Math.round((cur / tgt) * 1000) / 10 : 0;
        return `- ${g.name}: ${formatMoney(cur, currency)} / ${formatMoney(tgt, currency)} (${pct}%)`;
      });
      reply = `Savings Goals:\n${lines.join('\n')}\nEmergency fund coverage: ${report.emergencyMonths} months at current spending pace.`;
    }
  } else if (/debt|loan|owe|receivable|utang|piutang/.test(lower)) {
    if (debts.length === 0) {
      reply = 'You have no unsettled debts or receivables in this workspace.';
    } else {
      const lines = debts.map(
        (d) =>
          `- ${d.record_kind === 'receivable' ? 'Receivable' : 'Debt'} | ${d.counterparty_name}: ${formatMoney(Number(d.outstanding_amount_minor), currency)}${d.due_date ? ` (due ${d.due_date.slice(0, 10)})` : ''}`
      );
      reply = `Open Debts & Receivables:\n${lines.join('\n')}`;
    }
  } else {
    const topCat = report.categories[0];
    const lines = [
      `Financial Snapshot for ${report.range.label}:`,
      `- Income: ${formatMoney(report.incomeMinor, currency)}`,
      `- Expense: ${formatMoney(report.expenseMinor, currency)}`,
      `- Net Flow: ${formatMoney(report.netFlowMinor, currency)} (savings rate ${report.savingsRate}%)`,
      `- Net Worth: ${formatMoney(netWorth.netWorthMinor, currency)}`,
      `- Health Score: ${report.healthScore}/100`,
    ];
    if (topCat) {
      lines.push(`- Top spending category: ${topCat.categoryName} (${formatMoney(topCat.amountMinor, currency)}, ${topCat.sharePercent}%)`);
    }
    if (report.budgetLimitMinor > 0) {
      lines.push(`- Budget used: ${report.budgetUsedPercent}% of ${formatMoney(report.budgetLimitMinor, currency)}`);
    }
    lines.push('Tip: You can ask about budgets, wallets, net worth, goals, debts, or say "record lunch 45000 from cash" to draft a transaction.');
    reply = lines.join('\n');
  }

  const now = new Date().toISOString();
  const userMsgRes = await db.run(
    `
      INSERT INTO ai_messages (user_id, workspace_id, role, content, draft_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
    auth.user.id,
    auth.workspaceId,
    'user',
    prompt,
    null,
    now
  );
  const userMsgId = Number(userMsgRes.lastInsertRowid);
  const assistantMsgRes = await db.run(
    `
      INSERT INTO ai_messages (user_id, workspace_id, role, content, draft_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
    auth.user.id,
    auth.workspaceId,
    'assistant',
    reply,
    draftJson ? JSON.stringify(draftJson) : null,
    now
  );
  const assistantMsgId = Number(assistantMsgRes.lastInsertRowid);

  return ok({
    userMessage: { id: userMsgId, role: 'user', content: prompt, draftJson: null, createdAt: now },
    assistantMessage: { id: assistantMsgId, role: 'assistant', content: reply, draftJson, createdAt: now },
    draftJson,
  });
}
