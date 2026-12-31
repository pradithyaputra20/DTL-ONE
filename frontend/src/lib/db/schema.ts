import type { DbClient } from './client';

export async function initSchema(db: DbClient): Promise<void> {
  if (!db.isRemote) {
    await db.exec('PRAGMA journal_mode = WAL;');
  }
  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      active_workspace_id INTEGER,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS allowed_emails (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      invitation_status TEXT NOT NULL DEFAULT 'invited',
      invited_by INTEGER,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      default_currency TEXT NOT NULL DEFAULT 'IDR',
      timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
      date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
      theme TEXT NOT NULL DEFAULT 'light',
      hide_balance INTEGER NOT NULL DEFAULT 0,
      payday_day INTEGER NOT NULL DEFAULT 25,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'personal',
      owner_user_id INTEGER NOT NULL,
      default_currency TEXT NOT NULL DEFAULT 'IDR',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS workspace_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'workspace_member',
      status TEXT NOT NULL DEFAULT 'active',
      joined_at TEXT NOT NULL,
      UNIQUE (workspace_id, user_id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      workspace_id INTEGER NOT NULL,
      folder_id INTEGER,
      name TEXT NOT NULL,
      wallet_type TEXT NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      opening_balance_minor INTEGER NOT NULL DEFAULT 0,
      current_balance_minor INTEGER NOT NULL DEFAULT 0,
      include_in_total INTEGER NOT NULL DEFAULT 1,
      institution_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (folder_id) REFERENCES wallet_folders(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_balance_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id INTEGER NOT NULL,
      balance_minor INTEGER NOT NULL,
      recorded_at TEXT NOT NULL,
      source TEXT NOT NULL,
      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS credit_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id INTEGER NOT NULL UNIQUE,
      credit_limit_minor INTEGER NOT NULL DEFAULT 0,
      billing_day INTEGER NOT NULL DEFAULT 25,
      due_day INTEGER NOT NULL DEFAULT 5,
      minimum_payment_minor INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transaction_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'need',
      icon TEXT NOT NULL DEFAULT 'category',
      color TEXT NOT NULL DEFAULT '#1B1E17',
      parent_id INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      workspace_id INTEGER NOT NULL,
      wallet_id INTEGER NOT NULL,
      destination_wallet_id INTEGER,
      transaction_group_id TEXT,
      transaction_number TEXT NOT NULL UNIQUE,
      transaction_type TEXT NOT NULL,
      transfer_direction TEXT,
      adjustment_direction TEXT,
      category_id INTEGER,
      description TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      transaction_date TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'posted',
      idempotency_key TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT,
      FOREIGN KEY (destination_wallet_id) REFERENCES wallets(id) ON DELETE SET NULL,
      FOREIGN KEY (category_id) REFERENCES transaction_categories(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      source_wallet_id INTEGER NOT NULL,
      destination_wallet_id INTEGER NOT NULL,
      source_amount_minor INTEGER NOT NULL,
      destination_amount_minor INTEGER NOT NULL,
      source_currency TEXT NOT NULL,
      destination_currency TEXT NOT NULL,
      exchange_rate_micros INTEGER NOT NULL DEFAULT 1000000,
      transfer_fee_minor INTEGER NOT NULL DEFAULT 0,
      transfer_date TEXT NOT NULL,
      transaction_group_id TEXT NOT NULL UNIQUE,
      notes TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (source_wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT,
      FOREIGN KEY (destination_wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS transaction_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      uploaded_by INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transaction_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      UNIQUE (workspace_id, name),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transaction_tag_relations (
      transaction_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (transaction_id, tag_id),
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES transaction_tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transaction_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER,
      workspace_id INTEGER NOT NULL,
      changed_by INTEGER,
      action TEXT NOT NULL,
      old_values TEXT,
      new_values TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      budget_type TEXT NOT NULL DEFAULT 'monthly',
      period_type TEXT NOT NULL DEFAULT 'monthly',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      total_limit_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      alert_threshold INTEGER NOT NULL DEFAULT 80,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS budget_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      budget_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      limit_amount_minor INTEGER NOT NULL,
      UNIQUE (budget_id, category_id),
      FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES transaction_categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS savings_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      goal_type TEXT NOT NULL DEFAULT 'savings',
      target_amount_minor INTEGER NOT NULL,
      current_amount_minor INTEGER NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      target_date TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS savings_contributions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER NOT NULL,
      wallet_id INTEGER,
      amount_minor INTEGER NOT NULL,
      direction TEXT NOT NULL DEFAULT 'deposit',
      contribution_date TEXT NOT NULL,
      notes TEXT,
      transaction_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (goal_id) REFERENCES savings_goals(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS debts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      record_kind TEXT NOT NULL DEFAULT 'debt',
      counterparty_name TEXT NOT NULL,
      principal_amount_minor INTEGER NOT NULL,
      outstanding_amount_minor INTEGER NOT NULL,
      interest_rate REAL NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS debt_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      debt_id INTEGER NOT NULL,
      amount_minor INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      wallet_id INTEGER NOT NULL,
      transaction_id INTEGER,
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS split_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      split_method TEXT NOT NULL DEFAULT 'equal',
      total_amount_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      paid_by TEXT NOT NULL,
      bill_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS split_bill_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      split_bill_id INTEGER NOT NULL,
      participant_name TEXT NOT NULL,
      share_amount_minor INTEGER NOT NULL,
      paid_amount_minor INTEGER NOT NULL DEFAULT 0,
      settlement_status TEXT NOT NULL DEFAULT 'unpaid',
      FOREIGN KEY (split_bill_id) REFERENCES split_bills(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recurring_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      transaction_type TEXT NOT NULL,
      wallet_id INTEGER NOT NULL,
      category_id INTEGER,
      amount_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      frequency TEXT NOT NULL DEFAULT 'monthly',
      interval_value INTEGER NOT NULL DEFAULT 1,
      start_date TEXT NOT NULL,
      next_execution_date TEXT NOT NULL,
      confirmation_required INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      wallet_id INTEGER NOT NULL,
      principal_amount_minor INTEGER NOT NULL,
      interest_rate REAL NOT NULL DEFAULT 0,
      total_installments INTEGER NOT NULL,
      installment_amount_minor INTEGER NOT NULL,
      remaining_installments INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      due_day INTEGER NOT NULL DEFAULT 5,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      purchase_price_minor INTEGER NOT NULL DEFAULT 0,
      current_value_minor INTEGER NOT NULL DEFAULT 0,
      purchase_date TEXT NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      wallet_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS investment_holdings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      asset_type TEXT NOT NULL,
      symbol TEXT NOT NULL,
      asset_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      average_price_minor INTEGER NOT NULL,
      current_price_minor INTEGER NOT NULL,
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      workspace_id INTEGER,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      notification_type TEXT NOT NULL DEFAULT 'system',
      read_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS import_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      workspace_id INTEGER NOT NULL,
      source_filename TEXT NOT NULL,
      status TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      successful_rows INTEGER NOT NULL DEFAULT 0,
      duplicate_rows INTEGER NOT NULL DEFAULT 0,
      failed_rows INTEGER NOT NULL DEFAULT 0,
      errors_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS export_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      workspace_id INTEGER NOT NULL,
      format TEXT NOT NULL,
      period_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      wallet_id INTEGER,
      category_id INTEGER,
      transaction_type TEXT,
      filename TEXT NOT NULL,
      row_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'completed',
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exchange_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pair TEXT NOT NULL UNIQUE,
      base_currency TEXT NOT NULL,
      quote_currency TEXT NOT NULL,
      rate_micros INTEGER NOT NULL,
      change_percent REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evaluation_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      period_key TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (workspace_id, period_key),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      workspace_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      draft_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_tx_workspace_date ON transactions(workspace_id, transaction_date);
    CREATE INDEX IF NOT EXISTS idx_tx_wallet ON transactions(wallet_id);
    CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions(transaction_type);
    CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);
    CREATE INDEX IF NOT EXISTS idx_tx_idempotency ON transactions(workspace_id, idempotency_key);
    CREATE INDEX IF NOT EXISTS idx_wallets_workspace ON wallets(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_budgets_workspace ON budgets(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

    CREATE TABLE IF NOT EXISTS maintenance_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'package',
      color TEXT NOT NULL DEFAULT '#1B1E17',
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (workspace_id, name),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS spareparts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      workspace_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      item_type TEXT NOT NULL DEFAULT 'solid',
      unit TEXT NOT NULL,
      current_stock REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 0,
      description TEXT,
      image_path TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES maintenance_categories(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      workspace_id INTEGER NOT NULL,
      plate_number TEXT NOT NULL,
      name TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      specification TEXT,
      driver TEXT NOT NULL,
      icon_type TEXT NOT NULL DEFAULT 'preset',
      icon_value TEXT NOT NULL DEFAULT 'truck',
      kir_due_date TEXT NOT NULL,
      stnk_due_date TEXT NOT NULL,
      reminder_days_json TEXT NOT NULL DEFAULT '[30,14,7,1]',
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS maintenance_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      transaction_code TEXT NOT NULL,
      workspace_id INTEGER NOT NULL,
      user_id INTEGER,
      type TEXT NOT NULL,
      vehicle_id INTEGER,
      driver_name TEXT,
      transaction_date TEXT NOT NULL,
      transaction_time TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      sparepart_id INTEGER,
      category_id INTEGER,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      sparepart_name_snapshot TEXT NOT NULL,
      category_name_snapshot TEXT NOT NULL,
      FOREIGN KEY (transaction_id) REFERENCES maintenance_transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (sparepart_id) REFERENCES spareparts(id) ON DELETE SET NULL,
      FOREIGN KEY (category_id) REFERENCES maintenance_categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      stored_path TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (transaction_id) REFERENCES maintenance_transactions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_mc_cat_workspace ON maintenance_categories(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_spareparts_workspace ON spareparts(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_spareparts_category ON spareparts(category_id);
    CREATE INDEX IF NOT EXISTS idx_vehicles_workspace ON vehicles(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_mtx_workspace_date ON maintenance_transactions(workspace_id, transaction_date);
    CREATE INDEX IF NOT EXISTS idx_mtx_vehicle ON maintenance_transactions(vehicle_id);
    CREATE INDEX IF NOT EXISTS idx_mtx_items_tx ON maintenance_transaction_items(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_mtx_items_sparepart ON maintenance_transaction_items(sparepart_id);

    CREATE TABLE IF NOT EXISTS pending_registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      requested_role TEXT NOT NULL DEFAULT 'admin',
      otp_hash TEXT NOT NULL,
      otp_expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      resend_available_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const ensureColumn = async (table: string, column: string, definition: string): Promise<void> => {
    const cols = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
    if (!cols.some((c) => c.name === column)) {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  await ensureColumn('users', 'first_name', 'TEXT');
  await ensureColumn('users', 'last_name', 'TEXT');
  await ensureColumn('users', 'phone', 'TEXT');
  await ensureColumn('users', 'username', 'TEXT');
  await ensureColumn('users', 'email_verified_at', 'TEXT');
  await ensureColumn('users', 'verification_token_hash', 'TEXT');
  await ensureColumn('users', 'verification_expires_at', 'TEXT');
  await ensureColumn('users', 'reset_token_hash', 'TEXT');
  await ensureColumn('users', 'reset_expires_at', 'TEXT');
  await ensureColumn('users', 'google_id', 'TEXT');
  await ensureColumn('users', 'requested_role', 'TEXT');
  await ensureColumn('users', 'role_approval_status', "TEXT DEFAULT 'approved'");
  await ensureColumn('allowed_emails', 'invited_role', "TEXT DEFAULT 'admin'");
  await ensureColumn('allowed_emails', 'workspace_id', 'INTEGER');
  await ensureColumn('allowed_emails', 'auth_code', 'TEXT');
  await ensureColumn('pending_registrations', 'auth_code', 'TEXT');
  await ensureColumn('user_settings', 'language', "TEXT NOT NULL DEFAULT 'en'");
  await ensureColumn('wallets', 'icon', 'TEXT');
  await ensureColumn('spareparts', 'icon', 'TEXT');
  await ensureColumn('maintenance_transactions', 'supplier_name', 'TEXT');
  await ensureColumn('maintenance_transactions', 'supplier_origin', 'TEXT');
  await ensureColumn('maintenance_transactions', 'invoice_number', 'TEXT');

  await db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
  `);

  // Safe backfill for pre-existing users so upgraded DBs remain immediately usable.
  const existingUsers = await db.all<{
    id: number;
    name: string;
    email: string;
    first_name: string | null;
    last_name: string | null;
    username: string | null;
    email_verified_at: string | null;
    verification_token_hash: string | null;
    created_at: string;
  }>(
    'SELECT id, name, email, first_name, last_name, username, email_verified_at, verification_token_hash, created_at FROM users'
  );

  const usedUsernames = new Set(
    existingUsers.map((u) => u.username?.toLowerCase()).filter((u): u is string => Boolean(u))
  );

  for (const u of existingUsers) {
    const needsUpdate =
      !u.first_name ||
      !u.username ||
      (!u.email_verified_at && !u.verification_token_hash);
    if (!needsUpdate) continue;

    const parts = String(u.name ?? '').trim().split(/\s+/).filter(Boolean);
    const firstName = u.first_name || parts[0] || 'User';
    const lastName = u.last_name ?? (parts.length > 1 ? parts.slice(1).join(' ') : '');

    let username = u.username;
    if (!username) {
      const localBase = (String(u.email ?? '').split('@')[0] || `user${u.id}`).replace(/[^a-zA-Z0-9._-]/g, '');
      let candidate = `${localBase}@DTL.Id`;
      if (usedUsernames.has(candidate.toLowerCase())) {
        candidate = `${localBase}${u.id}@DTL.Id`;
      }
      usedUsernames.add(candidate.toLowerCase());
      username = candidate;
    }

    const verifiedAt = u.email_verified_at ?? (u.verification_token_hash ? null : u.created_at);
    await db.run(
      `
      UPDATE users
      SET first_name = ?,
          last_name = ?,
          username = ?,
          email_verified_at = ?
      WHERE id = ?
      `,
      firstName,
      lastName,
      username,
      verifiedAt,
      Number(u.id)
    );
  }
}
