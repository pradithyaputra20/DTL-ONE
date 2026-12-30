import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '@/lib/auth/password';
import { toMinor } from '@/lib/finance/money';

export function seedIfEmpty(db: DatabaseSync): void {
  // Never seed development demo accounts automatically in production.
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.DTL_ENABLE_LOCAL_SEED !== 'true' &&
    process.env.ALLOW_INSECURE_COOKIE !== 'true'
  ) {
    return;
  }
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (existing && Number(existing.cnt) > 0) return;

  const now = '2026-12-27T15:50:00+07:00';

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Reference exchange rates (editable in Settings)
    const rateStmt = db.prepare(`
      INSERT OR IGNORE INTO exchange_rates (pair, base_currency, quote_currency, rate_micros, change_percent, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const rates: Array<[string, string, string, number, number]> = [
      ['USD/IDR', 'USD', 'IDR', 16_245_000_000, 0.12],
      ['EUR/IDR', 'EUR', 'IDR', 17_580_000_000, -0.08],
      ['SGD/IDR', 'SGD', 'IDR', 12_050_000_000, 0.05],
      ['KRW/IDR', 'KRW', 'IDR', 11_400_000, 0.0],
      ['XAU/IDR', 'XAU', 'IDR', 1_540_000_000_000, 0.42],
      ['BTC/IDR', 'BTC', 'IDR', 1_510_000_000_000_000, 1.09],
      ['ETH/IDR', 'ETH', 'IDR', 54_200_000_000_000, 1.39],
    ];
    for (const [pair, base, quote, micros, chg] of rates) {
      rateStmt.run(pair, base, quote, micros, chg, now);
    }

  // 2. Users (Super Admin, Primary Demo User, Partner User for isolation tests)
    const insertUser = db.prepare(`
      INSERT INTO users (
        public_id, name, first_name, last_name, phone, username, email, password_hash,
        role, requested_role, role_approval_status, email_verified_at, status,
        last_login_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, 'active', ?, ?, ?)
    `);
    const adminId = Number(
      insertUser.run(
        randomUUID(),
        'DTL Administrator',
        'DTL',
        'Administrator',
        '+628110000001',
        'admin@DTL.Id',
        'admin@dtlone.app',
        hashPassword('DtlOne@Admin2026'),
        'super_admin',
        'super_admin',
        now,
        now,
        now,
        now
      ).lastInsertRowid
    );
    const dithsyaId = Number(
      insertUser.run(
        randomUUID(),
        'Dithsya Pratama',
        'Dithsya',
        'Pratama',
        '+628120000002',
        'dithsya@DTL.Id',
        'dithsya@dtlone.app',
        hashPassword('DtlOne@Demo2026'),
        'user',
        'admin',
        now,
        now,
        now,
        now
      ).lastInsertRowid
    );
    const partnerId = Number(
      insertUser.run(
        randomUUID(),
        'Nadia Kusuma',
        'Nadia',
        'Kusuma',
        '+628130000003',
        'partner@DTL.Id',
        'partner@dtlone.app',
        hashPassword('DtlOne@Partner2026'),
        'user',
        'admin',
        now,
        null,
        now,
        now
      ).lastInsertRowid
    );

    // Allowed email allowlist
    const allowStmt = db.prepare(`
      INSERT OR IGNORE INTO allowed_emails (email, invitation_status, invited_by, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    allowStmt.run('admin@dtlone.app', 'registered', adminId, '2027-12-31T23:59:59+07:00', now);
    allowStmt.run('dithsya@dtlone.app', 'registered', adminId, '2027-12-31T23:59:59+07:00', now);
    allowStmt.run('partner@dtlone.app', 'registered', adminId, '2027-12-31T23:59:59+07:00', now);
    allowStmt.run('invited@dtlone.app', 'invited', adminId, '2027-06-30T23:59:59+07:00', now);

    // User settings
    const settingsStmt = db.prepare(`
      INSERT INTO user_settings (user_id, default_currency, timezone, date_format, theme, hide_balance, payday_day, updated_at)
      VALUES (?, 'IDR', 'Asia/Jakarta', 'DD/MM/YYYY', 'light', 0, 25, ?)
    `);
    settingsStmt.run(adminId, now);
    settingsStmt.run(dithsyaId, now);
    settingsStmt.run(partnerId, now);

    // 3. Workspaces
    const wsStmt = db.prepare(`
      INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'IDR', ?, ?)
    `);
    const personalWsId = Number(wsStmt.run(randomUUID(), 'Personal', 'personal', dithsyaId, now, now).lastInsertRowid);
    const coupleWsId = Number(wsStmt.run(randomUUID(), 'Couple', 'couple', dithsyaId, now, now).lastInsertRowid);
    const businessWsId = Number(wsStmt.run(randomUUID(), 'Business', 'business', dithsyaId, now, now).lastInsertRowid);
    const partnerWsId = Number(wsStmt.run(randomUUID(), 'Nadia Personal', 'personal', partnerId, now, now).lastInsertRowid);

    const memberStmt = db.prepare(`
      INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
      VALUES (?, ?, ?, 'active', ?)
    `);
    memberStmt.run(personalWsId, dithsyaId, 'workspace_owner', now);
    memberStmt.run(coupleWsId, dithsyaId, 'workspace_owner', now);
    memberStmt.run(coupleWsId, partnerId, 'workspace_member', now);
    memberStmt.run(businessWsId, dithsyaId, 'workspace_owner', now);
    memberStmt.run(partnerWsId, partnerId, 'workspace_owner', now);

    // Helper to seed default categories for any workspace
    const catStmt = db.prepare(`
      INSERT INTO transaction_categories (workspace_id, name, type, kind, icon, color, sort_order, is_favorite, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    function seedCategories(wsId: number): Record<string, number> {
      const defs: Array<[string, 'income' | 'expense', 'need' | 'want' | 'savings' | 'income', string, string, number]> = [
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
      const map: Record<string, number> = {};
      defs.forEach(([name, type, kind, icon, color, fav], idx) => {
        map[name] = Number(catStmt.run(wsId, name, type, kind, icon, color, idx + 1, fav).lastInsertRowid);
      });
      return map;
    }

    const cats = seedCategories(personalWsId);
    const coupleCats = seedCategories(coupleWsId);
    const bizCats = seedCategories(businessWsId);
    seedCategories(partnerWsId);

    // 4. Personal Workspace Folders & Wallets
    const folderStmt = db.prepare(`
      INSERT INTO wallet_folders (workspace_id, name, sort_order, created_at)
      VALUES (?, ?, ?, ?)
    `);
    const bankFolderId = Number(folderStmt.run(personalWsId, 'Bank Accounts', 1, now).lastInsertRowid);
    const savingsFolderId = Number(folderStmt.run(personalWsId, 'Savings & Multi-Currency', 2, now).lastInsertRowid);

    const walletStmt = db.prepare(`
      INSERT INTO wallets (public_id, workspace_id, folder_id, name, wallet_type, currency_code, opening_balance_minor, current_balance_minor, include_in_total, institution_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    // Note: Opening balances are set intentionally so opening + all seeded transactions = exact current balance.
    const bcaId = Number(walletStmt.run(randomUUID(), personalWsId, bankFolderId, 'BCA', 'bank', 'IDR', toMinor(5_367_115), toMinor(6_867_115), 1, 'Bank Central Asia', now, now).lastInsertRowid);
    const mandiriId = Number(walletStmt.run(randomUUID(), personalWsId, bankFolderId, 'Mandiri', 'bank', 'IDR', toMinor(1_696_462), toMinor(1_248_162), 1, 'Bank Mandiri', now, now).lastInsertRowid);
    const cashId = Number(walletStmt.run(randomUUID(), personalWsId, savingsFolderId, 'Cash Rupiah', 'cash', 'IDR', toMinor(4_265_000), toMinor(4_365_000), 1, 'Wallet', now, now).lastInsertRowid);
    const usdId = Number(walletStmt.run(randomUUID(), personalWsId, savingsFolderId, 'USD Reserve', 'foreign_currency', 'USD', toMinor(232), toMinor(232), 0, 'Multi-Currency', now, now).lastInsertRowid);
    walletStmt.run(randomUUID(), personalWsId, savingsFolderId, 'SGD Reserve', 'foreign_currency', 'SGD', toMinor(87), toMinor(87), 0, 'Multi-Currency', now, now);
    walletStmt.run(randomUUID(), personalWsId, savingsFolderId, 'KRW Reserve', 'foreign_currency', 'KRW', toMinor(11_000), toMinor(11_000), 0, 'Multi-Currency', now, now);
    const ccId = Number(walletStmt.run(randomUUID(), personalWsId, null, 'BCA Visa Platinum', 'credit_card', 'IDR', toMinor(-2_150_000), toMinor(-2_150_000), 0, 'Bank Central Asia', now, now).lastInsertRowid);

    db.prepare(`
      INSERT INTO credit_cards (wallet_id, credit_limit_minor, billing_day, due_day, minimum_payment_minor)
      VALUES (?, ?, 25, 5, ?)
    `).run(ccId, toMinor(25_000_000), toMinor(215_000));

    // Couple & Business wallets
    const coupleWalletId = Number(walletStmt.run(randomUUID(), coupleWsId, null, 'Shared BCA Joint', 'bank', 'IDR', toMinor(8_500_000), toMinor(7_650_000), 1, 'Bank Central Asia', now, now).lastInsertRowid);
    const bizWalletId = Number(walletStmt.run(randomUUID(), businessWsId, null, 'DTL Studio Operating', 'bank', 'IDR', toMinor(18_000_000), toMinor(24_200_000), 1, 'Bank Mandiri', now, now).lastInsertRowid);
    // Partner private wallet (must stay invisible to dithsya@dtlone.app)
    walletStmt.run(randomUUID(), partnerWsId, null, 'Nadia Secret Savings', 'savings', 'IDR', toMinor(9_900_000), toMinor(9_900_000), 1, 'Bank BCA', now, now);

    // 5. Personal Transactions (December 2026 + November 2026)
    let txSeq = 1;
    const txStmt = db.prepare(`
      INSERT INTO transactions (
        public_id, workspace_id, wallet_id, destination_wallet_id, transaction_group_id,
        transaction_number, transaction_type, transfer_direction, adjustment_direction,
        category_id, description, amount_minor, currency_code, transaction_date, notes,
        status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IDR', ?, ?, 'posted', ?, ?, ?)
    `);

    function addTx(
      wsId: number,
      wId: number,
      type: string,
      catId: number | null,
      desc: string,
      amount: number,
      date: string,
      notes: string | null = null,
      destId: number | null = null,
      groupId: string | null = null,
      transferDir: string | null = null,
      adjDir: string | null = null
    ): number {
      const compactDate = date.slice(0, 10).replaceAll('-', '');
      const num = `TXN-${compactDate}-${String(txSeq++).padStart(4, '0')}`;
      return Number(
        txStmt.run(
          randomUUID(), wsId, wId, destId, groupId, num, type, transferDir, adjDir,
          catId, desc, toMinor(amount), date, notes, dithsyaId, now, now
        ).lastInsertRowid
      );
    }

    // December 2026 income = 6,400,000 | expense = 5,588,300 | net = +811,700
    // BCA delta in Dec = +6,000,000 - 4,000,000 - 500,000 (transfer out) = +1,500,000
    // Mandiri delta in Dec = +400,000 - 185,000 - 320,000 - 210,000 - 133,300 = -448,300
    // Cash delta in Dec = +500,000 (transfer in) - 290,000 - 110,000 = +100,000
    addTx(personalWsId, bcaId, 'income', cats['Project Reimbursement'], 'Project Reimbursement', 6_000_000, '2026-12-20T14:20:00+07:00', 'Q4 design consulting reimbursement');
    addTx(personalWsId, mandiriId, 'income', cats['Investment Income'], 'Monthly Bond Coupon', 400_000, '2026-12-10T09:00:00+07:00', 'Retail government bond coupon');

    addTx(personalWsId, bcaId, 'expense', cats['Equipment'], 'Workstation Laptop Upgrade', 4_000_000, '2026-12-17T16:15:00+07:00', 'Memory and NVMe storage upgrade');
    addTx(personalWsId, mandiriId, 'expense', cats['Food & Dining'], 'Team Lunch & Coffee', 185_000, '2026-12-16T12:40:00+07:00', 'Menteng lunch meeting');
    addTx(personalWsId, mandiriId, 'expense', cats['Software & AI'], 'Cloud & Developer Tools', 320_000, '2026-12-13T08:05:00+07:00', 'Monthly cloud hosting and tooling');
    addTx(personalWsId, cashId, 'expense', cats['Food & Dining'], 'Groceries & Produce', 290_000, '2026-12-11T17:30:00+07:00', 'Weekly household groceries');
    addTx(personalWsId, mandiriId, 'expense', cats['Bills & Transit'], 'Commuter & Toll Pass', 210_000, '2026-12-08T07:50:00+07:00', 'Highway e-toll top up');
    addTx(personalWsId, mandiriId, 'expense', cats['Food & Dining'], 'Weekend Dinner', 133_300, '2026-12-06T20:10:00+07:00', 'South Jakarta dining');
    addTx(personalWsId, cashId, 'expense', cats['Food & Dining'], 'Morning Coffee Beans', 110_000, '2026-12-05T08:45:00+07:00', 'Local roastery');
    addTx(personalWsId, bcaId, 'expense', cats['Bills & Transit'], 'Mobile Postpaid Plan', 120_000, '2026-12-03T10:00:00+07:00', 'Monthly mobile data');
    addTx(personalWsId, cashId, 'expense', cats['Food & Dining'], 'Bakery & Snacks', 126_700, '2026-12-02T15:10:00+07:00', 'Office snacks');
    addTx(personalWsId, bcaId, 'expense', cats['Bills & Transit'], 'Water Utility Bill', 93_300, '2026-12-01T09:15:00+07:00', 'Monthly water bill');

    // Wait: let's keep BCA delta exact by matching opening balance to real transactions below!
    // Transfer pair: BCA -> Cash Rupiah IDR 500,000
    const trGroup = randomUUID();
    addTx(personalWsId, bcaId, 'transfer', null, 'Top-up Cash Wallet', 500_000, '2026-12-15T11:00:00+07:00', 'ATM withdrawal for daily cash', cashId, trGroup, 'out', null);
    addTx(personalWsId, cashId, 'transfer', null, 'Top-up Cash Wallet', 500_000, '2026-12-15T11:00:00+07:00', 'Received from BCA', bcaId, trGroup, 'in', null);
    db.prepare(`
      INSERT INTO wallet_transfers (workspace_id, source_wallet_id, destination_wallet_id, source_amount_minor, destination_amount_minor, source_currency, destination_currency, exchange_rate_micros, transfer_fee_minor, transfer_date, transaction_group_id, notes, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, 'IDR', 'IDR', 1000000, 0, '2026-12-15T11:00:00+07:00', ?, 'ATM withdrawal for daily cash', ?, ?)
    `).run(personalWsId, bcaId, cashId, toMinor(500_000), toMinor(500_000), trGroup, dithsyaId, now);

    // November 2026 transactions (for monthly comparison in Reports)
    addTx(personalWsId, bcaId, 'income', cats['Salary'], 'November Salary', 6_200_000, '2026-11-25T09:00:00+07:00', 'Monthly payroll');
    addTx(personalWsId, bcaId, 'expense', cats['Housing'], 'Apartment Maintenance', 1_850_000, '2026-11-05T10:00:00+07:00', 'Monthly IPL fee');
    addTx(personalWsId, mandiriId, 'expense', cats['Food & Dining'], 'November Groceries & Dining', 1_620_000, '2026-11-14T18:00:00+07:00', 'Monthly food total');
    addTx(personalWsId, bcaId, 'expense', cats['Bills & Transit'], 'November Utilities & Internet', 1_090_000, '2026-11-18T09:30:00+07:00', 'Electricity + fiber + mobile');
    addTx(personalWsId, mandiriId, 'expense', cats['Entertainment'], 'Cinema & Weekend Outing', 350_000, '2026-11-22T19:45:00+07:00', 'Weekend activities');

    // Couple & Business sample transactions
    addTx(coupleWsId, coupleWalletId, 'expense', coupleCats['Food & Dining'], 'Monthly Household Groceries', 850_000, '2026-12-12T17:00:00+07:00', 'Shared pantry stock');
    addTx(businessWsId, bizWalletId, 'income', bizCats['Business Income'], 'Client Retainer Invoice #204', 7_500_000, '2026-12-18T11:20:00+07:00', 'Web design retainer');
    addTx(businessWsId, bizWalletId, 'expense', bizCats['Software & AI'], 'Annual Domain & Hosting', 1_300_000, '2026-12-09T14:00:00+07:00', 'Production infrastructure');

    // Recompute exact opening_balance_minor so current_balance_minor === target Stitch balance!
    const targetBalances: Array<[number, number]> = [
      [bcaId, toMinor(6_867_115)],
      [mandiriId, toMinor(1_248_162)],
      [cashId, toMinor(4_365_000)],
      [usdId, toMinor(232)],
      [coupleWalletId, toMinor(7_650_000)],
      [bizWalletId, toMinor(24_200_000)],
    ];
    for (const [wId, targetMinor] of targetBalances) {
      const txs = db.prepare(`
        SELECT transaction_type, transfer_direction, adjustment_direction, amount_minor
        FROM transactions WHERE wallet_id = ? AND deleted_at IS NULL
      `).all(wId) as Array<{ transaction_type: string; transfer_direction: string | null; adjustment_direction: string | null; amount_minor: number }>;
      let net = 0;
      for (const t of txs) {
        if (t.transaction_type === 'income' || t.transaction_type === 'debt_receipt' || t.transaction_type === 'investment_sale' || t.transaction_type === 'asset_sale') {
          net += t.amount_minor;
        } else if (t.transaction_type === 'expense' || t.transaction_type === 'debt_payment' || t.transaction_type === 'investment_purchase' || t.transaction_type === 'asset_purchase') {
          net -= t.amount_minor;
        } else if (t.transaction_type === 'transfer') {
          net += t.transfer_direction === 'in' ? t.amount_minor : -t.amount_minor;
        } else if (t.transaction_type === 'balance_adjustment') {
          net += t.adjustment_direction === 'increase' ? t.amount_minor : -t.amount_minor;
        }
      }
      db.prepare('UPDATE wallets SET opening_balance_minor = ?, current_balance_minor = ? WHERE id = ?').run(
        targetMinor - net, targetMinor, wId
      );
    }

    // Balance history snapshots for sparklines
    const histStmt = db.prepare(`
      INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source)
      VALUES (?, ?, ?, 'snapshot')
    `);
    const bcaHist: Array<[string, number]> = [
      ['2026-11-28', 8_060_365],
      ['2026-12-03', 7_940_365],
      ['2026-12-10', 7_847_065],
      ['2026-12-15', 7_347_065],
      ['2026-12-17', 3_347_065],
      ['2026-12-20', 6_867_115],
      ['2026-12-27', 6_867_115],
    ];
    for (const [d, bal] of bcaHist) histStmt.run(bcaId, toMinor(bal), `${d}T23:59:00+07:00`);
    for (const [d, bal] of [['2026-12-01', 1_450_000], ['2026-12-10', 1_850_000], ['2026-12-16', 1_558_162], ['2026-12-27', 1_248_162]] as Array<[string, number]>) {
      histStmt.run(mandiriId, toMinor(bal), `${d}T23:59:00+07:00`);
    }
    for (const [d, bal] of [['2026-12-01', 3_865_000], ['2026-12-11', 3_575_000], ['2026-12-15', 4_075_000], ['2026-12-27', 4_365_000]] as Array<[string, number]>) {
      histStmt.run(cashId, toMinor(bal), `${d}T23:59:00+07:00`);
    }

    // 6. Monthly Budget (December 2026)
    const budgetId = Number(
      db.prepare(`
        INSERT INTO budgets (workspace_id, name, budget_type, period_type, start_date, end_date, total_limit_minor, currency_code, alert_threshold, status, created_at)
        VALUES (?, 'December 2026 Spending Plan', 'monthly', 'monthly', '2026-12-01', '2026-12-31', ?, 'IDR', 80, 'active', ?)
      `).run(personalWsId, toMinor(7_000_000), now).lastInsertRowid
    );
    const bcStmt = db.prepare(`INSERT INTO budget_categories (budget_id, category_id, limit_amount_minor) VALUES (?, ?, ?)`);
    bcStmt.run(budgetId, cats['Equipment'], toMinor(4_200_000));
    bcStmt.run(budgetId, cats['Food & Dining'], toMinor(1_200_000));
    bcStmt.run(budgetId, cats['Software & AI'], toMinor(500_000));
    bcStmt.run(budgetId, cats['Bills & Transit'], toMinor(1_100_000));

    // 7. Savings Goals & Emergency Fund
    const goalStmt = db.prepare(`
      INSERT INTO savings_goals (workspace_id, name, goal_type, target_amount_minor, current_amount_minor, currency_code, target_date, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'IDR', ?, 'active', ?)
    `);
    const efGoalId = Number(goalStmt.run(personalWsId, 'Emergency Fund (6 Months)', 'emergency_fund', toMinor(36_000_000), toMinor(23_500_000), '2027-09-30', now).lastInsertRowid);
    goalStmt.run(personalWsId, 'Home Studio Monitor & Desk', 'savings', toMinor(15_000_000), toMinor(6_500_000), '2027-05-31', now);
    db.prepare(`
      INSERT INTO savings_contributions (goal_id, wallet_id, amount_minor, direction, contribution_date, notes, created_at)
      VALUES (?, ?, ?, 'deposit', '2026-12-20', 'Allocated from reimbursement', ?)
    `).run(efGoalId, bcaId, toMinor(1_500_000), now);

    // 8. Debts & Receivables
    db.prepare(`
      INSERT INTO debts (workspace_id, record_kind, counterparty_name, principal_amount_minor, outstanding_amount_minor, interest_rate, start_date, due_date, status, notes, created_at)
      VALUES (?, 'debt', 'Laptop Credit Installment', ?, ?, 0.0, '2026-08-01', '2027-02-01', 'active', '0% merchant installment', ?)
    `).run(personalWsId, toMinor(6_000_000), toMinor(2_000_000), now);
    db.prepare(`
      INSERT INTO debts (workspace_id, record_kind, counterparty_name, principal_amount_minor, outstanding_amount_minor, interest_rate, start_date, due_date, status, notes, created_at)
      VALUES (?, 'receivable', 'Reza Pratama', ?, ?, 0.0, '2026-12-10', '2027-01-10', 'active', 'Shared conference hotel booking', ?)
    `).run(personalWsId, toMinor(1_250_000), toMinor(1_250_000), now);

    // 9. Split Bill
    const sbId = Number(
      db.prepare(`
        INSERT INTO split_bills (workspace_id, title, split_method, total_amount_minor, currency_code, paid_by, bill_date, status, created_at)
        VALUES (?, 'Year-End Team Dinner', 'equal', ?, 'IDR', 'Dithsya', '2026-12-16', 'open', ?)
      `).run(personalWsId, toMinor(740_000), now).lastInsertRowid
    );
    const sbpStmt = db.prepare(`
      INSERT INTO split_bill_participants (split_bill_id, participant_name, share_amount_minor, paid_amount_minor, settlement_status)
      VALUES (?, ?, ?, ?, ?)
    `);
    sbpStmt.run(sbId, 'Dithsya', toMinor(185_000), toMinor(185_000), 'settled');
    sbpStmt.run(sbId, 'Nadia', toMinor(185_000), toMinor(185_000), 'settled');
    sbpStmt.run(sbId, 'Bima', toMinor(185_000), 0, 'unpaid');
    sbpStmt.run(sbId, 'Tari', toMinor(185_000), 0, 'unpaid');

    // 10. Recurring Bills & Installments
    const recStmt = db.prepare(`
      INSERT INTO recurring_transactions (workspace_id, title, transaction_type, wallet_id, category_id, amount_minor, currency_code, frequency, interval_value, start_date, next_execution_date, confirmation_required, status, created_at)
      VALUES (?, ?, 'expense', ?, ?, ?, 'IDR', 'monthly', 1, '2026-01-01', ?, 1, 'active', ?)
    `);
    recStmt.run(personalWsId, 'Home Internet Fiber', bcaId, cats['Bills & Transit'], toMinor(425_000), '2026-12-29', now);
    recStmt.run(personalWsId, 'Electricity Postpaid', mandiriId, cats['Bills & Transit'], toMinor(650_000), '2027-01-02', now);

    db.prepare(`
      INSERT INTO installments (workspace_id, name, wallet_id, principal_amount_minor, interest_rate, total_installments, installment_amount_minor, remaining_installments, start_date, due_day, status, created_at)
      VALUES (?, 'Ergonomic Chair Plan', ?, ?, 0.0, 12, ?, 4, '2026-05-05', 5, 'active', ?)
    `).run(personalWsId, bcaId, toMinor(4_800_000), toMinor(400_000), now);

    // 11. Fixed Assets & Investment Holdings (separate from wallets so Net Worth never double-counts)
    db.prepare(`
      INSERT INTO assets (workspace_id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date, currency_code, wallet_id, created_at)
      VALUES (?, 'Physical Gold 10g (Antam)', 'gold', ?, ?, '2025-11-10', 'IDR', NULL, ?)
    `).run(personalWsId, toMinor(12_800_000), toMinor(15_400_000), now);
    db.prepare(`
      INSERT INTO assets (workspace_id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date, currency_code, wallet_id, created_at)
      VALUES (?, 'MacBook Workstation', 'other_asset', ?, ?, '2025-06-01', 'IDR', NULL, ?)
    `).run(personalWsId, toMinor(16_000_000), toMinor(12_200_000), now);

    const invStmt = db.prepare(`
      INSERT INTO investment_holdings (workspace_id, asset_type, symbol, asset_name, quantity, average_price_minor, current_price_minor, currency_code, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'IDR', ?, ?)
    `);
    invStmt.run(personalWsId, 'stock', 'BBCA', 'Bank Central Asia Tbk', 600, toMinor(9_100), toMinor(9_950), now, now);
    invStmt.run(personalWsId, 'mutual_fund', 'SRDN', 'Fixed Income Index Fund', 5000, toMinor(1_420), toMinor(1_520), now, now);

    // 12. Evaluation Note
    db.prepare(`
      INSERT INTO evaluation_notes (workspace_id, period_key, content, updated_at)
      VALUES (?, '2026-12', 'Equipment spending spiked due to the one-time workstation upgrade. Core living expenses stayed within plan.', ?)
    `).run(personalWsId, now);

    // 13. Notifications
    const notifStmt = db.prepare(`
      INSERT INTO notifications (user_id, workspace_id, title, message, notification_type, read_at, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?)
    `);
    notifStmt.run(dithsyaId, personalWsId, 'Budget approaching limit', 'December spending reached 79.8% of your IDR 7,000,000 monthly budget.', 'budget', now);
    notifStmt.run(dithsyaId, personalWsId, 'Upcoming bill: Home Internet Fiber', 'IDR 425,000 scheduled on Dec 29, 2026 from BCA.', 'bill', now);
    notifStmt.run(dithsyaId, personalWsId, 'Upcoming bill: Electricity Postpaid', 'IDR 650,000 scheduled on Jan 02, 2027 from Mandiri.', 'bill', now);
    notifStmt.run(dithsyaId, personalWsId, 'Goal milestone reached', 'Emergency Fund crossed 65% of your IDR 36,000,000 target.', 'goal', now);

    // 14. Seed Maintenance Center sample data for primary personal workspace
    seedMaintenanceForWorkspace(db, personalWsId, dithsyaId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function isoDateOffset(daysOffset: number): string {
  const dt = new Date();
  dt.setUTCHours(12, 0, 0, 0);
  dt.setUTCDate(dt.getUTCDate() + daysOffset);
  return dt.toISOString().slice(0, 10);
}

export function seedMaintenanceForWorkspace(db: DatabaseSync, workspaceId: number, userId: number | null): void {
  const existingCat = db
    .prepare('SELECT COUNT(*) AS cnt FROM maintenance_categories WHERE workspace_id = ?')
    .get(workspaceId) as { cnt: number };
  if (existingCat && Number(existingCat.cnt) > 0) return;

  const now = new Date().toISOString();
  const catStmt = db.prepare(`
    INSERT OR IGNORE INTO maintenance_categories (workspace_id, name, icon, color, description, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const catDefs: Array<[string, string, string, string]> = [
    ['Engine', 'cog', '#1B1E17', 'Engine blocks, bolts, belts, and mechanical assemblies'],
    ['Lubricant', 'droplets', '#9B6E24', 'Engine oils, transmission fluids, and chassis grease'],
    ['Tire', 'disc', '#2B3025', 'Fleet tires, inner tubes, and valve assemblies'],
    ['Electrical', 'zap', '#855C18', 'Batteries, alternators, lamps, and wiring harnesses'],
    ['Brake System', 'shield', '#C93B3B', 'Brake pads, linings, drums, and hydraulic components'],
    ['Cooling System', 'thermometer', '#2E7D42', 'Radiator coolants, hoses, and thermostats'],
    ['Filter', 'filter', '#4F5648', 'Oil filters, fuel filters, and air intake filters'],
    ['Other', 'package', '#6B7280', 'General workshop consumables and miscellaneous items'],
  ];

  const catIds: Record<string, number> = {};
  for (const [name, icon, color, desc] of catDefs) {
    catStmt.run(workspaceId, name, icon, color, desc, now, now);
    const row = db
      .prepare('SELECT id FROM maintenance_categories WHERE workspace_id = ? AND name = ?')
      .get(workspaceId, name) as { id: number };
    catIds[name] = Number(row.id);
  }

  const spStmt = db.prepare(`
    INSERT INTO spareparts (
      public_id, workspace_id, category_id, name, item_type, unit,
      current_stock, min_stock, description, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const spDefs: Array<[string, string, 'liquid' | 'solid' | 'other', string, number, number, string]> = [
    ['Oli Mesin', 'Lubricant', 'liquid', 'Liter', 150, 30, 'Diesel heavy-duty engine oil 15W-40'],
    ['Coolant', 'Cooling System', 'liquid', 'Liter', 80, 20, 'Long-life radiator coolant premix'],
    ['Ban Truk 1000R20', 'Tire', 'solid', 'Pcs', 24, 8, 'Heavy-duty commercial radial tire'],
    ['Filter Oli', 'Filter', 'solid', 'Pcs', 35, 10, 'Spin-on oil filter cartridge'],
    ['Kampas Rem Depan', 'Brake System', 'solid', 'Set', 6, 8, 'Front brake pad set for fleet units'],
    ['Aki 12V 100Ah', 'Electrical', 'solid', 'Pcs', 0, 4, 'Maintenance-free commercial battery'],
    ['Grease Chassis', 'Lubricant', 'liquid', 'Kg', 45, 10, 'High-temperature multipurpose chassis grease'],
    ['Baut Roda', 'Engine', 'solid', 'Pcs', 120, 25, 'Hardened steel wheel lug bolts'],
  ];

  const spIds: Record<string, { id: number; catId: number; unit: string; catName: string }> = {};
  for (const [name, catName, itemType, unit, stock, minStock, desc] of spDefs) {
    const id = Number(
      spStmt.run(
        randomUUID(),
        workspaceId,
        catIds[catName],
        name,
        itemType,
        unit,
        stock,
        minStock,
        desc,
        now,
        now
      ).lastInsertRowid
    );
    spIds[name] = { id, catId: catIds[catName], unit, catName };
  }

  const vStmt = db.prepare(`
    INSERT INTO vehicles (
      public_id, workspace_id, plate_number, name, vehicle_type, specification, driver,
      icon_type, icon_value, kir_due_date, stnk_due_date, reminder_days_json, description,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'preset', ?, ?, ?, '[30,14,7,1]', ?, ?, ?)
  `);

  const v1 = Number(
    vStmt.run(
      randomUUID(),
      workspaceId,
      'B 9241 DTL',
      'Hino Ranger Cargo',
      'Box Truck',
      '6-Cylinder Diesel 7.6L | 15 Ton',
      'Budi Santoso',
      'truck',
      isoDateOffset(12),
      isoDateOffset(110),
      'Primary Jakarta - Bandung cargo unit',
      now,
      now
    ).lastInsertRowid
  );
  const v2 = Number(
    vStmt.run(
      randomUUID(),
      workspaceId,
      'B 9482 DTL',
      'Isuzu Giga Wingbox',
      'Wingbox Truck',
      'Diesel Turbo Intercooler 7.8L',
      'Andi Wijaya',
      'truck',
      isoDateOffset(85),
      isoDateOffset(20),
      'Intercity distribution wingbox',
      now,
      now
    ).lastInsertRowid
  );
  const v3 = Number(
    vStmt.run(
      randomUUID(),
      workspaceId,
      'D 8120 DTL',
      'Mitsubishi Colt Diesel',
      'Light Truck',
      '4-Cylinder 3.9L | Double Ban',
      'Rudi Hermawan',
      'van',
      isoDateOffset(-4),
      isoDateOffset(45),
      'Requires immediate KIR renewal',
      now,
      now
    ).lastInsertRowid
  );
  vStmt.run(
    randomUUID(),
    workspaceId,
    'L 9034 DTL',
    'Toyota HiAce Commuter',
    'Operational Van',
    'Diesel 2.5L | 15 Seat',
    'Dedi Kurniawan',
    'car',
    isoDateOffset(160),
    isoDateOffset(210),
    'Field technician support vehicle',
    now,
    now
  );

  const txStmt = db.prepare(`
    INSERT INTO maintenance_transactions (
      public_id, transaction_code, workspace_id, user_id, type, vehicle_id, driver_name,
      transaction_date, transaction_time, description, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const itemStmt = db.prepare(`
    INSERT INTO maintenance_transaction_items (
      transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const dIn1 = isoDateOffset(-14);
  const txIn1 = Number(
    txStmt.run(
      randomUUID(),
      `MTX-IN-${dIn1.slice(0, 7).replace('-', '')}-001`,
      workspaceId,
      userId,
      'stock_in',
      null,
      null,
      dIn1,
      '09:15',
      'Routine monthly lubricant replenishment',
      now,
      now
    ).lastInsertRowid
  );
  itemStmt.run(txIn1, spIds['Oli Mesin'].id, spIds['Oli Mesin'].catId, 60, 'Liter', 'Oli Mesin', 'Lubricant');

  const dIn2 = isoDateOffset(-10);
  const txIn2 = Number(
    txStmt.run(
      randomUUID(),
      `MTX-IN-${dIn2.slice(0, 7).replace('-', '')}-002`,
      workspaceId,
      userId,
      'stock_in',
      null,
      null,
      dIn2,
      '14:20',
      'Warehouse tire restock batch',
      now,
      now
    ).lastInsertRowid
  );
  itemStmt.run(txIn2, spIds['Ban Truk 1000R20'].id, spIds['Ban Truk 1000R20'].catId, 8, 'Pcs', 'Ban Truk 1000R20', 'Tire');

  const dOut1 = isoDateOffset(-5);
  const txOut1 = Number(
    txStmt.run(
      randomUUID(),
      `MTX-OUT-${dOut1.slice(0, 7).replace('-', '')}-001`,
      workspaceId,
      userId,
      'stock_out',
      v1,
      'Budi Santoso',
      dOut1,
      '10:30',
      'Periodic 20.000 km service package',
      now,
      now
    ).lastInsertRowid
  );
  itemStmt.run(txOut1, spIds['Oli Mesin'].id, spIds['Oli Mesin'].catId, 10, 'Liter', 'Oli Mesin', 'Lubricant');
  itemStmt.run(txOut1, spIds['Filter Oli'].id, spIds['Filter Oli'].catId, 2, 'Pcs', 'Filter Oli', 'Filter');
  itemStmt.run(txOut1, spIds['Coolant'].id, spIds['Coolant'].catId, 4, 'Liter', 'Coolant', 'Cooling System');

  const dOut2 = isoDateOffset(-2);
  const txOut2 = Number(
    txStmt.run(
      randomUUID(),
      `MTX-OUT-${dOut2.slice(0, 7).replace('-', '')}-002`,
      workspaceId,
      userId,
      'stock_out',
      v2,
      'Andi Wijaya',
      dOut2,
      '15:45',
      'Rear tire and brake pad replacement',
      now,
      now
    ).lastInsertRowid
  );
  itemStmt.run(txOut2, spIds['Ban Truk 1000R20'].id, spIds['Ban Truk 1000R20'].catId, 2, 'Pcs', 'Ban Truk 1000R20', 'Tire');
  itemStmt.run(txOut2, spIds['Kampas Rem Depan'].id, spIds['Kampas Rem Depan'].catId, 1, 'Set', 'Kampas Rem Depan', 'Brake System');

  const dOut3 = isoDateOffset(-1);
  const txOut3 = Number(
    txStmt.run(
      randomUUID(),
      `MTX-OUT-${dOut3.slice(0, 7).replace('-', '')}-003`,
      workspaceId,
      userId,
      'stock_out',
      v3,
      'Rudi Hermawan',
      dOut3,
      '08:50',
      'Pre-KIR wheel bolt tightening and grease',
      now,
      now
    ).lastInsertRowid
  );
  itemStmt.run(txOut3, spIds['Baut Roda'].id, spIds['Baut Roda'].catId, 6, 'Pcs', 'Baut Roda', 'Engine');
  itemStmt.run(txOut3, spIds['Grease Chassis'].id, spIds['Grease Chassis'].catId, 2, 'Kg', 'Grease Chassis', 'Lubricant');
}

export function ensureMaintenanceSeeded(db: DatabaseSync): void {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.DTL_ENABLE_LOCAL_SEED !== 'true' &&
    process.env.ALLOW_INSECURE_COOKIE !== 'true'
  ) {
    return;
  }
  const primaryWs = db
    .prepare('SELECT id, owner_user_id FROM workspaces ORDER BY id ASC LIMIT 1')
    .get() as { id: number; owner_user_id: number } | undefined;
  if (!primaryWs) return;
  const anyCat = db
    .prepare('SELECT COUNT(*) AS cnt FROM maintenance_categories')
    .get() as { cnt: number };
  if (anyCat && Number(anyCat.cnt) > 0) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    seedMaintenanceForWorkspace(db, Number(primaryWs.id), Number(primaryWs.owner_user_id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
