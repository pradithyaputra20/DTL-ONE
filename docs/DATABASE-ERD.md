# DTL ONE Database ERD (MySQL 8.0+)

Matches PRD Section 3 and the three Laravel migrations in `backend/database/migrations/`.

## Database Conventions

- Engine: `InnoDB`
- Charset / Collation: `utf8mb4` / `utf8mb4_unicode_ci`
- Primary Keys: `BIGINT UNSIGNED` auto-increment (`id`)
- Public Identifiers: `ULID` (`public_id`) on exposed entities (`users`, `workspaces`, `wallets`, `transactions`)
- Monetary Precision: `DECIMAL(20,4)` (never `FLOAT` or `DOUBLE`); `DECIMAL(20,8)` for exchange rates and investment quantities; `DECIMAL(7,4)` for interest rates
- Default Timezone: `Asia/Jakarta`
- Default Currency: `IDR`
- Isolation: Every financial record is scoped by `workspace_id` or `user_id`

## Core Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o| user_settings : has
    users ||--o{ allowed_emails : invites
    users ||--o{ workspaces : owns
    users ||--o{ workspace_members : joins
    workspaces ||--o{ workspace_members : contains

    workspaces ||--o{ wallet_folders : groups
    wallet_folders ||--o{ wallets : organizes
    workspaces ||--o{ wallets : owns
    wallets ||--o{ wallet_balance_history : logs
    wallets ||--o| credit_cards : extends

    workspaces ||--o{ transaction_categories : defines
    transaction_categories ||--o{ transaction_categories : nests
    workspaces ||--o{ transactions : records
    wallets ||--o{ transactions : affects
    transaction_categories ||--o{ transactions : classifies
    transactions ||--o{ transaction_attachments : attaches
    workspaces ||--o{ transaction_tags : defines
    transactions ||--o{ transaction_tag_relations : tags
    transaction_tags ||--o{ transaction_tag_relations : applies
    transactions ||--o{ transaction_audits : audits

    workspaces ||--o{ wallet_transfers : tracks
    wallets ||--o{ wallet_transfers : source_or_dest

    workspaces ||--o{ budgets : sets
    budgets ||--o{ budget_categories : caps
    transaction_categories ||--o{ budget_categories : limits
    budgets ||--o{ budget_alerts : notifies

    workspaces ||--o{ savings_goals : tracks
    savings_goals ||--o{ savings_contributions : receives
    wallets ||--o{ savings_contributions : funds

    workspaces ||--o{ debts : tracks
    debts ||--o{ debt_payments : reduces
    transactions ||--o{ debt_payments : links
    workspaces ||--o{ receivables : tracks
    receivables ||--o{ receivable_payments : reduces
    transactions ||--o{ receivable_payments : links

    workspaces ||--o{ recurring_transactions : schedules
    recurring_transactions ||--o{ recurring_occurrences : generates
    transactions ||--o{ recurring_occurrences : posts
    workspaces ||--o{ installments : tracks
    installments ||--o{ installment_payments : schedules
    transactions ||--o{ installment_payments : links

    workspaces ||--o{ assets : owns
    wallets ||--o{ assets : optional_link
    workspaces ||--o{ investment_holdings : holds
    investment_holdings ||--o{ investment_transactions : records
    investment_holdings ||--o{ investment_prices : quotes

    workspaces ||--o{ split_bills : tracks
    split_bills ||--o{ split_bill_participants : divides
    workspaces ||--o{ calendar_events : displays
    users ||--o{ notifications : receives

    workspaces ||--o{ import_jobs : ingests
    workspaces ||--o{ export_jobs : generates
    export_jobs ||--o| export_history : counts_downloads

    users ||--o{ ai_conversations : starts
    ai_conversations ||--o{ ai_messages : stores
    users ||--o{ ai_action_requests : approves
```

## Table Reference by Migration

### Migration 1: `2026_12_27_000001_create_users_and_workspaces_tables.php` (5 tables)

| Table | Purpose | Key Constraints & Notes |
| :--- | :--- | :--- |
| `users` | Authenticated accounts | `public_id` ULID unique, `email` unique, `softDeletes` |
| `allowed_emails` | Registration allowlist and invitations | `email` unique, hashed invitation token, `expires_at` |
| `user_settings` | Currency, timezone, theme, payday day | One-to-one with `users`, defaults `IDR` / `Asia/Jakarta` / `DD/MM/YYYY` |
| `workspaces` | Personal, couple, and business scopes | `owner_user_id` FK, `type`, `softDeletes` |
| `workspace_members` | Membership and RBAC roles | Unique `(workspace_id, user_id)`, roles: `workspace_owner`, `workspace_member`, `business_manager`, `viewer` |

### Migration 2: `2026_12_27_000002_create_wallets_and_transactions_tables.php` (11 tables)

| Table | Purpose | Key Constraints & Notes |
| :--- | :--- | :--- |
| `wallet_folders` | Organizational folders for wallets | Indexed `(workspace_id, sort_order)` |
| `wallets` | Bank, cash, e-wallet, credit, investment wallets | `opening_balance` & `current_balance_cache` `DECIMAL(20,4)`, `softDeletes` |
| `wallet_balance_history` | Historical snapshots and ledger updates | Indexed `(wallet_id, recorded_at)` |
| `credit_cards` | Credit limit, billing day, due day, minimum payment | One-to-one with `wallets` |
| `transaction_categories` | Hierarchical income/expense categories | Self-referencing `parent_id`, `is_default`, `is_favorite` |
| `transactions` | Primary immutable-style financial ledger | Unique `(workspace_id, transaction_number)` and `(workspace_id, idempotency_key)`, composite type/date index, `DECIMAL(20,4)`, `softDeletes` |
| `wallet_transfers` | Transfer pair metadata & FX rates | Unique `transaction_group_id`, stores `source_amount`, `destination_amount`, `exchange_rate`, `transfer_fee` |
| `transaction_attachments` | Receipt & proof metadata | Private storage `file_path` only (never public URL) |
| `transaction_tags` | Workspace-scoped labels | Unique `(workspace_id, name)` |
| `transaction_tag_relations` | Many-to-many pivot | Composite PK `(transaction_id, tag_id)` |
| `transaction_audits` | Immutable audit trail | JSON `old_values` and `new_values`, `changed_by` FK |

### Migration 3: `2026_12_27_000003_create_financial_management_tables.php` (27 tables)

| Domain Group | Tables | Key Integrity Notes |
| :--- | :--- | :--- |
| Budgets | `budgets`, `budget_categories`, `budget_alerts` | Unique `(budget_id, category_id)`, configurable percentage alert thresholds |
| Goals | `savings_goals`, `savings_contributions` | `current_amount_cache` reconcilable from contributions |
| Debts & Receivables | `debts`, `receivables`, `debt_payments`, `receivable_payments` | Linked to `wallet_id` and `transaction_id`, `interest_rate` `DECIMAL(7,4)` |
| Recurring & Installments | `recurring_transactions`, `recurring_occurrences`, `installments`, `installment_payments` | Unique `(recurring_transaction_id, scheduled_date)` prevents duplicate scheduling; `next_execution_at` indexed |
| Assets & Investments | `assets`, `investment_holdings`, `investment_transactions`, `investment_prices` | Optional `assets.wallet_id` prevents net-worth double counting; quantities use `DECIMAL(20,8)` |
| Split Bills | `split_bills`, `split_bill_participants` | Tracks `share_amount`, `paid_amount`, and `settlement_status` |
| Calendar & Notifications | `calendar_events`, `notifications` | Polymorphic `related_record_type` + `related_record_id` index |
| Import & Export | `import_jobs`, `export_jobs`, `export_history` | Private paths only; supports `csv` and `xlsx`, `monthly` / `yearly` / `custom` |
| AI Assistant | `ai_conversations`, `ai_messages`, `ai_action_requests` | Draft actions require explicit approval status transition before execution |

Total schema coverage: **43 tables** across 3 migrations.

## Integrity Rules

1. **Single source of truth**: Export files (CSV/XLSX) are always regenerated from `transactions`; `wallet.current_balance_cache` can always be reconciled from `opening_balance + posted ledger rows`.
2. **Transfer exclusion**: Consolidated Income, Expense, and Net Flow queries exclude `transaction_type IN ('transfer', 'balance_adjustment')`. Transfer fees post as separate `expense` entries.
3. **Prevent double counting**: Assets linked to an existing wallet (`wallet_id IS NOT NULL`) are counted once in Net Worth calculations.
4. **Safe retries**: `idempotency_key` unique constraints on `transactions` and `wallet_transfers` prevent duplicate financial postings.
