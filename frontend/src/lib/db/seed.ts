import { randomUUID } from 'node:crypto';
import type { DbClient } from '@/lib/db/client';
import { hashPassword } from '@/lib/auth/password';
import { toMinor } from '@/lib/finance/money';

export const DEFAULT_REFERENCE_RATES: Array<[string, string, string, number, number]> = [
  ['USD/IDR', 'USD', 'IDR', 16_245_000_000, 0.12],
  ['EUR/IDR', 'EUR', 'IDR', 17_580_000_000, -0.08],
  ['SGD/IDR', 'SGD', 'IDR', 12_050_000_000, 0.05],
  ['KRW/IDR', 'KRW', 'IDR', 11_400_000, 0.0],
  ['XAU/IDR', 'XAU', 'IDR', 1_540_000_000_000, 0.42],
  ['BTC/IDR', 'BTC', 'IDR', 1_510_000_000_000_000, 1.09],
  ['ETH/IDR', 'ETH', 'IDR', 54_200_000_000_000, 1.39],
];

/**
 * Always ensures baseline FX rates exist even in production when demo seeding is disabled,
 * so real user accounts always see valid multi-currency conversions and ticker quotes.
 */
export async function ensureReferenceRates(db: DbClient): Promise<void> {
  const countRow = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM exchange_rates');
  if (countRow && Number(countRow.cnt) > 0) return;

  const now = new Date().toISOString();
  for (const [pair, base, quote, micros, chg] of DEFAULT_REFERENCE_RATES) {
    await db.run(
      `INSERT OR IGNORE INTO exchange_rates (pair, base_currency, quote_currency, rate_micros, change_percent, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      pair,
      base,
      quote,
      micros,
      chg,
      now
    );
  }
}

export const DEFAULT_FINANCE_CATEGORIES: Array<
  [string, 'income' | 'expense', 'need' | 'want' | 'savings' | 'income', string, string, number]
> = [
  ['Food & Dining', 'expense', 'need', 'utensils', '#C93B3B', 1],
  ['Equipment', 'expense', 'need', 'laptop', '#1B1E17', 1],
  ['Bills & Transit', 'expense', 'need', 'receipt', '#9B6E24', 1],
  ['Software & AI', 'expense', 'want', 'terminal', '#1B1E17', 1],
  ['Health', 'expense', 'need', 'heart-pulse', '#2E7D42', 0],
  ['Education', 'expense', 'need', 'graduation-cap', '#1B1E17', 0],
  ['Entertainment', 'expense', 'want', 'film', '#855C18', 0],
  ['Shopping', 'expense', 'want', 'shopping-bag', '#B93232', 0],
  ['Housing', 'expense', 'need', 'house', '#1B1E17', 0],
  ['Salary', 'income', 'income', 'banknote', '#2E7D42', 1],
  ['Project Reimbursement', 'income', 'income', 'wallet', '#2E7D42', 1],
  ['Business Income', 'income', 'income', 'store', '#2E7D42', 0],
  ['Investment Income', 'income', 'income', 'trending-up', '#2E7D42', 0],
];

export const DEFAULT_MAINTENANCE_CATEGORIES: Array<[string, string, string, string]> = [
  ['Engine', 'cog', '#1B1E17', 'Engine blocks, bolts, belts, and mechanical assemblies'],
  ['Lubricant', 'droplets', '#9B6E24', 'Engine oils, transmission fluids, and chassis grease'],
  ['Tire', 'disc', '#2B3025', 'Fleet tires, inner tubes, and valve assemblies'],
  ['Electrical', 'zap', '#855C18', 'Batteries, alternators, lamps, and wiring harnesses'],
  ['Brake System', 'shield', '#C93B3B', 'Brake pads, linings, drums, and hydraulic components'],
  ['Cooling System', 'thermometer', '#2E7D42', 'Radiator coolants, hoses, and thermostats'],
  ['Filter', 'filter', '#4F5648', 'Oil filters, fuel filters, and air intake filters'],
  ['Other', 'package', '#6B7280', 'General workshop consumables and miscellaneous items'],
];

export async function seedWorkspaceStarters(
  db: DbClient,
  workspaceId: number,
  currencyCode = 'IDR',
  includeStarterWallet = true
): Promise<void> {
  const now = new Date().toISOString();

  for (let idx = 0; idx < DEFAULT_FINANCE_CATEGORIES.length; idx++) {
    const [name, type, kind, icon, color, fav] = DEFAULT_FINANCE_CATEGORIES[idx];
    await db.run(
      `INSERT INTO transaction_categories (workspace_id, name, type, kind, icon, color, sort_order, is_favorite, is_default)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      workspaceId,
      name,
      type,
      kind,
      icon,
      color,
      idx + 1,
      fav
    );
  }

  for (const [name, icon, color, desc] of DEFAULT_MAINTENANCE_CATEGORIES) {
    await db.run(
      `INSERT OR IGNORE INTO maintenance_categories (workspace_id, name, icon, color, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      workspaceId,
      name,
      icon,
      color,
      desc,
      now,
      now
    );
  }

  if (includeStarterWallet) {
    const wCount = await db.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM wallets WHERE workspace_id = ?',
      workspaceId
    );
    if (!wCount || Number(wCount.cnt) === 0) {
      const wRes = await db.run(
        `INSERT INTO wallets (
          public_id, workspace_id, folder_id, name, icon, wallet_type, currency_code,
          opening_balance_minor, current_balance_minor, include_in_total, institution_name,
          is_active, created_at, updated_at
        ) VALUES (?, ?, NULL, 'Cash', 'wallet', 'cash', ?, 0, 0, 1, 'Cash Wallet', 1, ?, ?)`,
        randomUUID(),
        workspaceId,
        currencyCode,
        now,
        now
      );
      await db.run(
        `INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source)
         VALUES (?, 0, ?, 'opening')`,
        wRes.lastInsertRowid,
        now
      );
    }
  }
}

export async function seedIfEmpty(db: DbClient): Promise<void> {
  // Never seed development demo accounts automatically in production.
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.DTL_ENABLE_LOCAL_SEED !== 'true' &&
    process.env.ALLOW_INSECURE_COOKIE !== 'true'
  ) {
    return;
  }
  const existing = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
  if (existing && Number(existing.cnt) > 0) return;

  const now = '2026-12-27T15:50:00+07:00';

  await db.transaction(async (tx) => {
    for (const [pair, base, quote, micros, chg] of DEFAULT_REFERENCE_RATES) {
      await tx.run(
        `INSERT OR IGNORE INTO exchange_rates (pair, base_currency, quote_currency, rate_micros, change_percent, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        pair,
        base,
        quote,
        micros,
        chg,
        now
      );
    }

    const adminId = (
      await tx.run(
        `INSERT INTO users (
          public_id, name, first_name, last_name, phone, username, email, password_hash,
          role, requested_role, role_approval_status, email_verified_at, status,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, 'active', ?, ?, ?)`,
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
      )
    ).lastInsertRowid;

    const dithsyaId = (
      await tx.run(
        `INSERT INTO users (
          public_id, name, first_name, last_name, phone, username, email, password_hash,
          role, requested_role, role_approval_status, email_verified_at, status,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, 'active', ?, ?, ?)`,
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
      )
    ).lastInsertRowid;

    const partnerId = (
      await tx.run(
        `INSERT INTO users (
          public_id, name, first_name, last_name, phone, username, email, password_hash,
          role, requested_role, role_approval_status, email_verified_at, status,
          last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, 'active', ?, ?, ?)`,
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
      )
    ).lastInsertRowid;

    const allowRows: Array<[string, string, string]> = [
      ['admin@dtlone.app', 'registered', '2027-12-31T23:59:59+07:00'],
      ['dithsya@dtlone.app', 'registered', '2027-12-31T23:59:59+07:00'],
      ['partner@dtlone.app', 'registered', '2027-12-31T23:59:59+07:00'],
      ['invited@dtlone.app', 'invited', '2027-06-30T23:59:59+07:00'],
    ];
    for (const [email, status, exp] of allowRows) {
      await tx.run(
        `INSERT OR IGNORE INTO allowed_emails (email, invitation_status, invited_by, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        email,
        status,
        adminId,
        exp,
        now
      );
    }

    for (const uid of [adminId, dithsyaId, partnerId]) {
      await tx.run(
        `INSERT INTO user_settings (user_id, default_currency, timezone, date_format, theme, hide_balance, payday_day, updated_at)
         VALUES (?, 'IDR', 'Asia/Jakarta', 'DD/MM/YYYY', 'light', 0, 25, ?)`,
        uid,
        now
      );
    }

    const personalWsId = (
      await tx.run(
        `INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
         VALUES (?, 'Personal', 'personal', ?, 'IDR', ?, ?)`,
        randomUUID(),
        dithsyaId,
        now,
        now
      )
    ).lastInsertRowid;
    const coupleWsId = (
      await tx.run(
        `INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
         VALUES (?, 'Couple', 'couple', ?, 'IDR', ?, ?)`,
        randomUUID(),
        dithsyaId,
        now,
        now
      )
    ).lastInsertRowid;
    const businessWsId = (
      await tx.run(
        `INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
         VALUES (?, 'Business', 'business', ?, 'IDR', ?, ?)`,
        randomUUID(),
        dithsyaId,
        now,
        now
      )
    ).lastInsertRowid;
    const partnerWsId = (
      await tx.run(
        `INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
         VALUES (?, 'Nadia Personal', 'personal', ?, 'IDR', ?, ?)`,
        randomUUID(),
        partnerId,
        now,
        now
      )
    ).lastInsertRowid;

    await tx.run(`INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, personalWsId, adminId, now);
    await tx.run(`INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, coupleWsId, adminId, now);
    await tx.run(`INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, businessWsId, adminId, now);
    await tx.run(`INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, personalWsId, dithsyaId, now);
    await tx.run(`INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, coupleWsId, dithsyaId, now);
    await tx.run(`INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_member', 'active', ?)`, coupleWsId, partnerId, now);
    await tx.run(`INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, businessWsId, dithsyaId, now);
    await tx.run(`INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at) VALUES (?, ?, 'workspace_owner', 'active', ?)`, partnerWsId, partnerId, now);

    const seedCategories = async (wsId: number): Promise<Record<string, number>> => {
      const map: Record<string, number> = {};
      for (let idx = 0; idx < DEFAULT_FINANCE_CATEGORIES.length; idx++) {
        const [name, type, kind, icon, color, fav] = DEFAULT_FINANCE_CATEGORIES[idx];
        const res = await tx.run(
          `INSERT INTO transaction_categories (workspace_id, name, type, kind, icon, color, sort_order, is_favorite, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          wsId,
          name,
          type,
          kind,
          icon,
          color,
          idx + 1,
          fav
        );
        map[name] = res.lastInsertRowid;
      }
      return map;
    };

    const cats = await seedCategories(personalWsId);
    const coupleCats = await seedCategories(coupleWsId);
    const bizCats = await seedCategories(businessWsId);
    await seedCategories(partnerWsId);

    const bankFolderId = (
      await tx.run(`INSERT INTO wallet_folders (workspace_id, name, sort_order, created_at) VALUES (?, 'Bank Accounts', 1, ?)`, personalWsId, now)
    ).lastInsertRowid;
    const savingsFolderId = (
      await tx.run(`INSERT INTO wallet_folders (workspace_id, name, sort_order, created_at) VALUES (?, 'Savings & Multi-Currency', 2, ?)`, personalWsId, now)
    ).lastInsertRowid;

    const addWallet = async (
      wsId: number,
      folderId: number | null,
      name: string,
      type: string,
      currency: string,
      bal: number,
      include: number,
      inst: string
    ) =>
      (
        await tx.run(
          `INSERT INTO wallets (public_id, workspace_id, folder_id, name, wallet_type, currency_code, opening_balance_minor, current_balance_minor, include_in_total, institution_name, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          randomUUID(),
          wsId,
          folderId,
          name,
          type,
          currency,
          toMinor(bal),
          toMinor(bal),
          include,
          inst,
          now,
          now
        )
      ).lastInsertRowid;

    const bcaId = await addWallet(personalWsId, bankFolderId, 'BCA', 'bank', 'IDR', 6_867_115, 1, 'Bank Central Asia');
    const mandiriId = await addWallet(personalWsId, bankFolderId, 'Mandiri', 'bank', 'IDR', 1_248_162, 1, 'Bank Mandiri');
    const cashId = await addWallet(personalWsId, savingsFolderId, 'Cash Rupiah', 'cash', 'IDR', 4_365_000, 1, 'Wallet');
    const usdId = await addWallet(personalWsId, savingsFolderId, 'USD Reserve', 'foreign_currency', 'USD', 232, 0, 'Multi-Currency');
    await addWallet(personalWsId, savingsFolderId, 'SGD Reserve', 'foreign_currency', 'SGD', 87, 0, 'Multi-Currency');
    await addWallet(personalWsId, savingsFolderId, 'KRW Reserve', 'foreign_currency', 'KRW', 11_000, 0, 'Multi-Currency');
    const ccId = await addWallet(personalWsId, null, 'BCA Visa Platinum', 'credit_card', 'IDR', -2_150_000, 0, 'Bank Central Asia');

    await tx.run(
      `INSERT INTO credit_cards (wallet_id, credit_limit_minor, billing_day, due_day, minimum_payment_minor)
       VALUES (?, ?, 25, 5, ?)`,
      ccId,
      toMinor(25_000_000),
      toMinor(215_000)
    );

    const coupleWalletId = await addWallet(coupleWsId, null, 'Shared BCA Joint', 'bank', 'IDR', 7_650_000, 1, 'Bank Central Asia');
    const bizWalletId = await addWallet(businessWsId, null, 'DTL Studio Operating', 'bank', 'IDR', 24_200_000, 1, 'Bank Mandiri');
    await addWallet(partnerWsId, null, 'Nadia Secret Savings', 'savings', 'IDR', 9_900_000, 1, 'Bank BCA');

    let txSeq = 1;
    const addTx = async (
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
    ) => {
      const compactDate = date.slice(0, 10).replaceAll('-', '');
      const num = `TXN-${compactDate}-${String(txSeq++).padStart(4, '0')}`;
      await tx.run(
        `INSERT INTO transactions (
          public_id, workspace_id, wallet_id, destination_wallet_id, transaction_group_id,
          transaction_number, transaction_type, transfer_direction, adjustment_direction,
          category_id, description, amount_minor, currency_code, transaction_date, notes,
          status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IDR', ?, ?, 'posted', ?, ?, ?)`,
        randomUUID(),
        wsId,
        wId,
        destId,
        groupId,
        num,
        type,
        transferDir,
        adjDir,
        catId,
        desc,
        toMinor(amount),
        date,
        notes,
        dithsyaId,
        now,
        now
      );
    };

    await addTx(personalWsId, bcaId, 'income', cats['Project Reimbursement'], 'Project Reimbursement', 6_000_000, '2026-12-20T14:20:00+07:00', 'Q4 design consulting reimbursement');
    await addTx(personalWsId, mandiriId, 'income', cats['Investment Income'], 'Monthly Bond Coupon', 400_000, '2026-12-10T09:00:00+07:00', 'Retail government bond coupon');
    await addTx(personalWsId, bcaId, 'expense', cats['Equipment'], 'Workstation Laptop Upgrade', 4_000_000, '2026-12-17T16:15:00+07:00', 'Memory and NVMe storage upgrade');
    await addTx(personalWsId, mandiriId, 'expense', cats['Food & Dining'], 'Team Lunch & Coffee', 185_000, '2026-12-16T12:40:00+07:00', 'Menteng lunch meeting');
    await addTx(personalWsId, mandiriId, 'expense', cats['Software & AI'], 'Cloud & Developer Tools', 320_000, '2026-12-13T08:05:00+07:00', 'Monthly cloud hosting and tooling');
    await addTx(personalWsId, cashId, 'expense', cats['Food & Dining'], 'Groceries & Produce', 290_000, '2026-12-11T17:30:00+07:00', 'Weekly household groceries');
    await addTx(personalWsId, mandiriId, 'expense', cats['Bills & Transit'], 'Commuter & Toll Pass', 210_000, '2026-12-08T07:50:00+07:00', 'Highway e-toll top up');
    await addTx(personalWsId, mandiriId, 'expense', cats['Food & Dining'], 'Weekend Dinner', 133_300, '2026-12-06T20:10:00+07:00', 'South Jakarta dining');
    await addTx(personalWsId, cashId, 'expense', cats['Food & Dining'], 'Morning Coffee Beans', 110_000, '2026-12-05T08:45:00+07:00', 'Local roastery');
    await addTx(personalWsId, bcaId, 'expense', cats['Bills & Transit'], 'Mobile Postpaid Plan', 120_000, '2026-12-03T10:00:00+07:00', 'Monthly mobile data');
    await addTx(personalWsId, cashId, 'expense', cats['Food & Dining'], 'Bakery & Snacks', 126_700, '2026-12-02T15:10:00+07:00', 'Office snacks');
    await addTx(personalWsId, bcaId, 'expense', cats['Bills & Transit'], 'Water Utility Bill', 93_300, '2026-12-01T09:15:00+07:00', 'Monthly water bill');

    const trGroup = randomUUID();
    await addTx(personalWsId, bcaId, 'transfer', null, 'Top-up Cash Wallet', 500_000, '2026-12-15T11:00:00+07:00', 'ATM withdrawal for daily cash', cashId, trGroup, 'out', null);
    await addTx(personalWsId, cashId, 'transfer', null, 'Top-up Cash Wallet', 500_000, '2026-12-15T11:00:00+07:00', 'Received from BCA', bcaId, trGroup, 'in', null);
    await tx.run(
      `INSERT INTO wallet_transfers (workspace_id, source_wallet_id, destination_wallet_id, source_amount_minor, destination_amount_minor, source_currency, destination_currency, exchange_rate_micros, transfer_fee_minor, transfer_date, transaction_group_id, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, 'IDR', 'IDR', 1000000, 0, '2026-12-15T11:00:00+07:00', ?, 'ATM withdrawal for daily cash', ?, ?)`,
      personalWsId,
      bcaId,
      cashId,
      toMinor(500_000),
      toMinor(500_000),
      trGroup,
      dithsyaId,
      now
    );

    await addTx(personalWsId, bcaId, 'income', cats['Salary'], 'November Salary', 6_200_000, '2026-11-25T09:00:00+07:00', 'Monthly payroll');
    await addTx(personalWsId, bcaId, 'expense', cats['Housing'], 'Apartment Maintenance', 1_850_000, '2026-11-05T10:00:00+07:00', 'Monthly IPL fee');
    await addTx(personalWsId, mandiriId, 'expense', cats['Food & Dining'], 'November Groceries & Dining', 1_620_000, '2026-11-14T18:00:00+07:00', 'Monthly food total');
    await addTx(personalWsId, bcaId, 'expense', cats['Bills & Transit'], 'November Utilities & Internet', 1_090_000, '2026-11-18T09:30:00+07:00', 'Electricity + fiber + mobile');
    await addTx(personalWsId, mandiriId, 'expense', cats['Entertainment'], 'Cinema & Weekend Outing', 350_000, '2026-11-22T19:45:00+07:00', 'Weekend activities');

    await addTx(coupleWsId, coupleWalletId, 'expense', coupleCats['Food & Dining'], 'Monthly Household Groceries', 850_000, '2026-12-12T17:00:00+07:00', 'Shared pantry stock');
    await addTx(businessWsId, bizWalletId, 'income', bizCats['Business Income'], 'Client Retainer Invoice #204', 7_500_000, '2026-12-18T11:20:00+07:00', 'Web design retainer');
    await addTx(businessWsId, bizWalletId, 'expense', bizCats['Software & AI'], 'Annual Domain & Hosting', 1_300_000, '2026-12-09T14:00:00+07:00', 'Production infrastructure');

    const targetBalances: Array<[number, number]> = [
      [bcaId, toMinor(6_867_115)],
      [mandiriId, toMinor(1_248_162)],
      [cashId, toMinor(4_365_000)],
      [usdId, toMinor(232)],
      [coupleWalletId, toMinor(7_650_000)],
      [bizWalletId, toMinor(24_200_000)],
    ];
    for (const [wId, targetMinor] of targetBalances) {
      const txs = await tx.all<{
        transaction_type: string;
        transfer_direction: string | null;
        adjustment_direction: string | null;
        amount_minor: number;
      }>(`SELECT transaction_type, transfer_direction, adjustment_direction, amount_minor FROM transactions WHERE wallet_id = ? AND deleted_at IS NULL`, wId);
      let net = 0;
      for (const t of txs) {
        if (t.transaction_type === 'income' || t.transaction_type === 'debt_receipt' || t.transaction_type === 'investment_sale' || t.transaction_type === 'asset_sale') {
          net += Number(t.amount_minor);
        } else if (t.transaction_type === 'expense' || t.transaction_type === 'debt_payment' || t.transaction_type === 'investment_purchase' || t.transaction_type === 'asset_purchase') {
          net -= Number(t.amount_minor);
        } else if (t.transaction_type === 'transfer') {
          net += t.transfer_direction === 'in' ? Number(t.amount_minor) : -Number(t.amount_minor);
        } else if (t.transaction_type === 'balance_adjustment') {
          net += t.adjustment_direction === 'increase' ? Number(t.amount_minor) : -Number(t.amount_minor);
        }
      }
      await tx.run('UPDATE wallets SET opening_balance_minor = ?, current_balance_minor = ? WHERE id = ?', targetMinor - net, targetMinor, wId);
    }

    const bcaHist: Array<[string, number]> = [
      ['2026-11-28', 8_060_365],
      ['2026-12-03', 7_940_365],
      ['2026-12-10', 7_847_065],
      ['2026-12-15', 7_347_065],
      ['2026-12-17', 3_347_065],
      ['2026-12-20', 6_867_115],
      ['2026-12-27', 6_867_115],
    ];
    for (const [d, bal] of bcaHist) {
      await tx.run(`INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source) VALUES (?, ?, ?, 'snapshot')`, bcaId, toMinor(bal), `${d}T23:59:00+07:00`);
    }
    for (const [d, bal] of [['2026-12-01', 1_450_000], ['2026-12-10', 1_850_000], ['2026-12-16', 1_558_162], ['2026-12-27', 1_248_162]] as Array<[string, number]>) {
      await tx.run(`INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source) VALUES (?, ?, ?, 'snapshot')`, mandiriId, toMinor(bal), `${d}T23:59:00+07:00`);
    }
    for (const [d, bal] of [['2026-12-01', 3_865_000], ['2026-12-11', 3_575_000], ['2026-12-15', 4_075_000], ['2026-12-27', 4_365_000]] as Array<[string, number]>) {
      await tx.run(`INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source) VALUES (?, ?, ?, 'snapshot')`, cashId, toMinor(bal), `${d}T23:59:00+07:00`);
    }

    const budgetId = (
      await tx.run(
        `INSERT INTO budgets (workspace_id, name, budget_type, period_type, start_date, end_date, total_limit_minor, currency_code, alert_threshold, status, created_at)
         VALUES (?, 'December 2026 Spending Plan', 'monthly', 'monthly', '2026-12-01', '2026-12-31', ?, 'IDR', 80, 'active', ?)`,
        personalWsId,
        toMinor(7_000_000),
        now
      )
    ).lastInsertRowid;
    await tx.run(`INSERT INTO budget_categories (budget_id, category_id, limit_amount_minor) VALUES (?, ?, ?)`, budgetId, cats['Equipment'], toMinor(4_200_000));
    await tx.run(`INSERT INTO budget_categories (budget_id, category_id, limit_amount_minor) VALUES (?, ?, ?)`, budgetId, cats['Food & Dining'], toMinor(1_200_000));
    await tx.run(`INSERT INTO budget_categories (budget_id, category_id, limit_amount_minor) VALUES (?, ?, ?)`, budgetId, cats['Software & AI'], toMinor(500_000));
    await tx.run(`INSERT INTO budget_categories (budget_id, category_id, limit_amount_minor) VALUES (?, ?, ?)`, budgetId, cats['Bills & Transit'], toMinor(1_100_000));

    const efGoalId = (
      await tx.run(
        `INSERT INTO savings_goals (workspace_id, name, goal_type, target_amount_minor, current_amount_minor, currency_code, target_date, status, created_at)
         VALUES (?, 'Emergency Fund (6 Months)', 'emergency_fund', ?, ?, 'IDR', '2027-09-30', 'active', ?)`,
        personalWsId,
        toMinor(36_000_000),
        toMinor(23_500_000),
        now
      )
    ).lastInsertRowid;
    await tx.run(
      `INSERT INTO savings_goals (workspace_id, name, goal_type, target_amount_minor, current_amount_minor, currency_code, target_date, status, created_at)
       VALUES (?, 'Home Studio Monitor & Desk', 'savings', ?, ?, 'IDR', '2027-05-31', 'active', ?)`,
      personalWsId,
      toMinor(15_000_000),
      toMinor(6_500_000),
      now
    );
    await tx.run(
      `INSERT INTO savings_contributions (goal_id, wallet_id, amount_minor, direction, contribution_date, notes, created_at)
       VALUES (?, ?, ?, 'deposit', '2026-12-20', 'Allocated from reimbursement', ?)`,
      efGoalId,
      bcaId,
      toMinor(1_500_000),
      now
    );

    await tx.run(
      `INSERT INTO debts (workspace_id, record_kind, counterparty_name, principal_amount_minor, outstanding_amount_minor, interest_rate, start_date, due_date, status, notes, created_at)
       VALUES (?, 'debt', 'Laptop Credit Installment', ?, ?, 0.0, '2026-08-01', '2027-02-01', 'active', '0% merchant installment', ?)`,
      personalWsId,
      toMinor(6_000_000),
      toMinor(2_000_000),
      now
    );
    await tx.run(
      `INSERT INTO debts (workspace_id, record_kind, counterparty_name, principal_amount_minor, outstanding_amount_minor, interest_rate, start_date, due_date, status, notes, created_at)
       VALUES (?, 'receivable', 'Reza Pratama', ?, ?, 0.0, '2026-12-10', '2027-01-10', 'active', 'Shared conference hotel booking', ?)`,
      personalWsId,
      toMinor(1_250_000),
      toMinor(1_250_000),
      now
    );

    const sbId = (
      await tx.run(
        `INSERT INTO split_bills (workspace_id, title, split_method, total_amount_minor, currency_code, paid_by, bill_date, status, created_at)
         VALUES (?, 'Year-End Team Dinner', 'equal', ?, 'IDR', 'Dithsya', '2026-12-16', 'open', ?)`,
        personalWsId,
        toMinor(740_000),
        now
      )
    ).lastInsertRowid;
    for (const [pName, paid, st] of [
      ['Dithsya', 185_000, 'settled'],
      ['Nadia', 185_000, 'settled'],
      ['Bima', 0, 'unpaid'],
      ['Tari', 0, 'unpaid'],
    ] as Array<[string, number, string]>) {
      await tx.run(
        `INSERT INTO split_bill_participants (split_bill_id, participant_name, share_amount_minor, paid_amount_minor, settlement_status)
         VALUES (?, ?, ?, ?, ?)`,
        sbId,
        pName,
        toMinor(185_000),
        toMinor(paid),
        st
      );
    }

    await tx.run(
      `INSERT INTO recurring_transactions (workspace_id, title, transaction_type, wallet_id, category_id, amount_minor, currency_code, frequency, interval_value, start_date, next_execution_date, confirmation_required, status, created_at)
       VALUES (?, 'Home Internet Fiber', 'expense', ?, ?, ?, 'IDR', 'monthly', 1, '2026-01-01', '2026-12-29', 1, 'active', ?)`,
      personalWsId,
      bcaId,
      cats['Bills & Transit'],
      toMinor(425_000),
      now
    );
    await tx.run(
      `INSERT INTO recurring_transactions (workspace_id, title, transaction_type, wallet_id, category_id, amount_minor, currency_code, frequency, interval_value, start_date, next_execution_date, confirmation_required, status, created_at)
       VALUES (?, 'Electricity Postpaid', 'expense', ?, ?, ?, 'IDR', 'monthly', 1, '2026-01-01', '2027-01-02', 1, 'active', ?)`,
      personalWsId,
      mandiriId,
      cats['Bills & Transit'],
      toMinor(650_000),
      now
    );

    await tx.run(
      `INSERT INTO installments (workspace_id, name, wallet_id, principal_amount_minor, interest_rate, total_installments, installment_amount_minor, remaining_installments, start_date, due_day, status, created_at)
       VALUES (?, 'Ergonomic Chair Plan', ?, ?, 0.0, 12, ?, 4, '2026-05-05', 5, 'active', ?)`,
      personalWsId,
      bcaId,
      toMinor(4_800_000),
      toMinor(400_000),
      now
    );

    await tx.run(
      `INSERT INTO assets (workspace_id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date, currency_code, wallet_id, created_at)
       VALUES (?, 'Physical Gold 10g (Antam)', 'gold', ?, ?, '2025-11-10', 'IDR', NULL, ?)`,
      personalWsId,
      toMinor(12_800_000),
      toMinor(15_400_000),
      now
    );
    await tx.run(
      `INSERT INTO assets (workspace_id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date, currency_code, wallet_id, created_at)
       VALUES (?, 'MacBook Workstation', 'other_asset', ?, ?, '2025-06-01', 'IDR', NULL, ?)`,
      personalWsId,
      toMinor(16_000_000),
      toMinor(12_200_000),
      now
    );

    await tx.run(
      `INSERT INTO investment_holdings (workspace_id, asset_type, symbol, asset_name, quantity, average_price_minor, current_price_minor, currency_code, created_at, updated_at)
       VALUES (?, 'stock', 'BBCA', 'Bank Central Asia Tbk', 600, ?, ?, 'IDR', ?, ?)`,
      personalWsId,
      toMinor(9_100),
      toMinor(9_950),
      now,
      now
    );
    await tx.run(
      `INSERT INTO investment_holdings (workspace_id, asset_type, symbol, asset_name, quantity, average_price_minor, current_price_minor, currency_code, created_at, updated_at)
       VALUES (?, 'mutual_fund', 'SRDN', 'Fixed Income Index Fund', 5000, ?, ?, 'IDR', ?, ?)`,
      personalWsId,
      toMinor(1_420),
      toMinor(1_520),
      now,
      now
    );

    await tx.run(
      `INSERT INTO evaluation_notes (workspace_id, period_key, content, updated_at)
       VALUES (?, '2026-12', 'Equipment spending spiked due to the one-time workstation upgrade. Core living expenses stayed within plan.', ?)`,
      personalWsId,
      now
    );

    for (const [title, msg, kind] of [
      ['Budget approaching limit', 'December spending reached 79.8% of your IDR 7,000,000 monthly budget.', 'budget'],
      ['Upcoming bill: Home Internet Fiber', 'IDR 425,000 scheduled on Dec 29, 2026 from BCA.', 'bill'],
      ['Upcoming bill: Electricity Postpaid', 'IDR 650,000 scheduled on Jan 02, 2027 from Mandiri.', 'bill'],
      ['Goal milestone reached', 'Emergency Fund crossed 65% of your IDR 36,000,000 target.', 'goal'],
    ] as Array<[string, string, string]>) {
      await tx.run(
        `INSERT INTO notifications (user_id, workspace_id, title, message, notification_type, read_at, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`,
        dithsyaId,
        personalWsId,
        title,
        msg,
        kind,
        now
      );
    }

    await seedMaintenanceForWorkspace(tx, personalWsId, dithsyaId);
  });
}

function isoDateOffset(daysOffset: number): string {
  const dt = new Date();
  dt.setUTCHours(12, 0, 0, 0);
  dt.setUTCDate(dt.getUTCDate() + daysOffset);
  return dt.toISOString().slice(0, 10);
}

export async function seedMaintenanceForWorkspace(
  db: DbClient,
  workspaceId: number,
  userId: number | null
): Promise<void> {
  const existingCat = await db.get<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM maintenance_categories WHERE workspace_id = ?',
    workspaceId
  );
  if (existingCat && Number(existingCat.cnt) > 0) return;

  const now = new Date().toISOString();
  const catIds: Record<string, number> = {};
  for (const [name, icon, color, desc] of DEFAULT_MAINTENANCE_CATEGORIES) {
    await db.run(
      `INSERT OR IGNORE INTO maintenance_categories (workspace_id, name, icon, color, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      workspaceId,
      name,
      icon,
      color,
      desc,
      now,
      now
    );
    const row = await db.get<{ id: number }>(
      'SELECT id FROM maintenance_categories WHERE workspace_id = ? AND name = ?',
      workspaceId,
      name
    );
    if (row) catIds[name] = Number(row.id);
  }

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
    const res = await db.run(
      `INSERT INTO spareparts (public_id, workspace_id, category_id, name, item_type, unit, current_stock, min_stock, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    );
    spIds[name] = { id: res.lastInsertRowid, catId: catIds[catName], unit, catName };
  }

  const v1 = (
    await db.run(
      `INSERT INTO vehicles (public_id, workspace_id, plate_number, name, vehicle_type, specification, driver, icon_type, icon_value, kir_due_date, stnk_due_date, reminder_days_json, description, created_at, updated_at)
       VALUES (?, ?, 'B 9241 DTL', 'Hino Ranger Cargo', 'Box Truck', '6-Cylinder Diesel 7.6L | 15 Ton', 'Budi Santoso', 'preset', 'truck', ?, ?, '[30,14,7,1]', 'Primary Jakarta - Bandung cargo unit', ?, ?)`,
      randomUUID(),
      workspaceId,
      isoDateOffset(12),
      isoDateOffset(110),
      now,
      now
    )
  ).lastInsertRowid;
  const v2 = (
    await db.run(
      `INSERT INTO vehicles (public_id, workspace_id, plate_number, name, vehicle_type, specification, driver, icon_type, icon_value, kir_due_date, stnk_due_date, reminder_days_json, description, created_at, updated_at)
       VALUES (?, ?, 'B 9482 DTL', 'Isuzu Giga Wingbox', 'Wingbox Truck', 'Diesel Turbo Intercooler 7.8L', 'Andi Wijaya', 'preset', 'truck', ?, ?, '[30,14,7,1]', 'Intercity distribution wingbox', ?, ?)`,
      randomUUID(),
      workspaceId,
      isoDateOffset(85),
      isoDateOffset(20),
      now,
      now
    )
  ).lastInsertRowid;
  const v3 = (
    await db.run(
      `INSERT INTO vehicles (public_id, workspace_id, plate_number, name, vehicle_type, specification, driver, icon_type, icon_value, kir_due_date, stnk_due_date, reminder_days_json, description, created_at, updated_at)
       VALUES (?, ?, 'D 8120 DTL', 'Mitsubishi Colt Diesel', 'Light Truck', '4-Cylinder 3.9L | Double Ban', 'Rudi Hermawan', 'preset', 'van', ?, ?, '[30,14,7,1]', 'Requires immediate KIR renewal', ?, ?)`,
      randomUUID(),
      workspaceId,
      isoDateOffset(-4),
      isoDateOffset(45),
      now,
      now
    )
  ).lastInsertRowid;
  await db.run(
    `INSERT INTO vehicles (public_id, workspace_id, plate_number, name, vehicle_type, specification, driver, icon_type, icon_value, kir_due_date, stnk_due_date, reminder_days_json, description, created_at, updated_at)
     VALUES (?, ?, 'L 9034 DTL', 'Toyota HiAce Commuter', 'Operational Van', 'Diesel 2.5L | 15 Seat', 'Dedi Kurniawan', 'preset', 'car', ?, ?, '[30,14,7,1]', 'Field technician support vehicle', ?, ?)`,
    randomUUID(),
    workspaceId,
    isoDateOffset(160),
    isoDateOffset(210),
    now,
    now
  );

  const dIn1 = isoDateOffset(-14);
  const txIn1 = (
    await db.run(
      `INSERT INTO maintenance_transactions (public_id, transaction_code, workspace_id, user_id, type, vehicle_id, driver_name, transaction_date, transaction_time, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'stock_in', NULL, NULL, ?, '09:15', 'Routine monthly lubricant replenishment', ?, ?)`,
      randomUUID(),
      `MTX-IN-${dIn1.slice(0, 7).replace('-', '')}-001`,
      workspaceId,
      userId,
      dIn1,
      now,
      now
    )
  ).lastInsertRowid;
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 60, 'Liter', 'Oli Mesin', 'Lubricant')`, txIn1, spIds['Oli Mesin'].id, spIds['Oli Mesin'].catId);

  const dIn2 = isoDateOffset(-10);
  const txIn2 = (
    await db.run(
      `INSERT INTO maintenance_transactions (public_id, transaction_code, workspace_id, user_id, type, vehicle_id, driver_name, transaction_date, transaction_time, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'stock_in', NULL, NULL, ?, '14:20', 'Warehouse tire restock batch', ?, ?)`,
      randomUUID(),
      `MTX-IN-${dIn2.slice(0, 7).replace('-', '')}-002`,
      workspaceId,
      userId,
      dIn2,
      now,
      now
    )
  ).lastInsertRowid;
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 8, 'Pcs', 'Ban Truk 1000R20', 'Tire')`, txIn2, spIds['Ban Truk 1000R20'].id, spIds['Ban Truk 1000R20'].catId);

  const dOut1 = isoDateOffset(-5);
  const txOut1 = (
    await db.run(
      `INSERT INTO maintenance_transactions (public_id, transaction_code, workspace_id, user_id, type, vehicle_id, driver_name, transaction_date, transaction_time, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'stock_out', ?, 'Budi Santoso', ?, '10:30', 'Periodic 20.000 km service package', ?, ?)`,
      randomUUID(),
      `MTX-OUT-${dOut1.slice(0, 7).replace('-', '')}-001`,
      workspaceId,
      userId,
      v1,
      dOut1,
      now,
      now
    )
  ).lastInsertRowid;
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 10, 'Liter', 'Oli Mesin', 'Lubricant')`, txOut1, spIds['Oli Mesin'].id, spIds['Oli Mesin'].catId);
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 2, 'Pcs', 'Filter Oli', 'Filter')`, txOut1, spIds['Filter Oli'].id, spIds['Filter Oli'].catId);
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 4, 'Liter', 'Coolant', 'Cooling System')`, txOut1, spIds['Coolant'].id, spIds['Coolant'].catId);

  const dOut2 = isoDateOffset(-2);
  const txOut2 = (
    await db.run(
      `INSERT INTO maintenance_transactions (public_id, transaction_code, workspace_id, user_id, type, vehicle_id, driver_name, transaction_date, transaction_time, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'stock_out', ?, 'Andi Wijaya', ?, '15:45', 'Rear tire and brake pad replacement', ?, ?)`,
      randomUUID(),
      `MTX-OUT-${dOut2.slice(0, 7).replace('-', '')}-002`,
      workspaceId,
      userId,
      v2,
      dOut2,
      now,
      now
    )
  ).lastInsertRowid;
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 2, 'Pcs', 'Ban Truk 1000R20', 'Tire')`, txOut2, spIds['Ban Truk 1000R20'].id, spIds['Ban Truk 1000R20'].catId);
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 1, 'Set', 'Kampas Rem Depan', 'Brake System')`, txOut2, spIds['Kampas Rem Depan'].id, spIds['Kampas Rem Depan'].catId);

  const dOut3 = isoDateOffset(-1);
  const txOut3 = (
    await db.run(
      `INSERT INTO maintenance_transactions (public_id, transaction_code, workspace_id, user_id, type, vehicle_id, driver_name, transaction_date, transaction_time, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'stock_out', ?, 'Rudi Hermawan', ?, '08:50', 'Pre-KIR wheel bolt tightening and grease', ?, ?)`,
      randomUUID(),
      `MTX-OUT-${dOut3.slice(0, 7).replace('-', '')}-003`,
      workspaceId,
      userId,
      v3,
      dOut3,
      now,
      now
    )
  ).lastInsertRowid;
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 6, 'Pcs', 'Baut Roda', 'Engine')`, txOut3, spIds['Baut Roda'].id, spIds['Baut Roda'].catId);
  await db.run(`INSERT INTO maintenance_transaction_items (transaction_id, sparepart_id, category_id, quantity, unit, sparepart_name_snapshot, category_name_snapshot) VALUES (?, ?, ?, 2, 'Kg', 'Grease Chassis', 'Lubricant')`, txOut3, spIds['Grease Chassis'].id, spIds['Grease Chassis'].catId);
}

export async function ensureMaintenanceSeeded(db: DbClient): Promise<void> {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.DTL_ENABLE_LOCAL_SEED !== 'true' &&
    process.env.ALLOW_INSECURE_COOKIE !== 'true'
  ) {
    return;
  }
  const primaryWs = await db.get<{ id: number; owner_user_id: number }>(
    'SELECT id, owner_user_id FROM workspaces ORDER BY id ASC LIMIT 1'
  );
  if (!primaryWs) return;
  const anyCat = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM maintenance_categories');
  if (anyCat && Number(anyCat.cnt) > 0) return;

  await db.transaction(async (tx) => {
    await seedMaintenanceForWorkspace(tx, Number(primaryWs.id), Number(primaryWs.owner_user_id));
  });
}
