# DTL ONE API Specification (`/api/v1`)

Reference specification matching PRD Sections 4, 5.5, and 5.7, implemented in `backend/routes/api.php`.

## Base URL

- Local Laravel backend: `http://127.0.0.1:8000/api/v1`
- Production target: `https://api.example.com/api/v1`

## Standard Response Envelopes

### Success (`200 OK` / `201 Created`)

```json
{
  "success": true,
  "message": "Transaction created successfully",
  "data": {}
}
```

### Error (`400` / `401` / `403` / `404` / `409` / `422` / `429` / `500`)

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": {
    "amount": ["The amount field must be greater than 0."]
  }
}
```

Error responses never leak stack traces, SQL queries, filesystem paths, or credentials.

## Authentication, Authorization & Isolation Rules

1. **Authentication**: Protected endpoints require Laravel Sanctum (`auth:sanctum`) via HttpOnly session cookie (CSRF-protected for browser apps) or scoped bearer token.
2. **Allowlist Registration**: `POST /auth/register` verifies the email against `allowed_emails` before permitting account activation.
3. **Workspace Scoping**: Pass `X-Workspace-Id: <id>` header (or `workspace_id` query param). The server verifies an `active` record in `workspace_members` for `$request->user()->id`.
4. **Zero Trust on Client IDs**: Never send or rely on `user_id` from request bodies for authorization.
5. **Rate Limiting**:
   - Auth routes (`/auth/*`): `10` requests per minute.
   - Authenticated routes: `120` requests per minute.
6. **Idempotency**: Mutating ledger endpoints (`POST /transactions`, `POST /wallets/transfer`, `POST /wallets/{id}/adjust-balance`) accept an optional `idempotency_key` string to prevent duplicate entries on network retries.
7. **Super Admin Boundary**: Administrators manage `allowed_emails` and system configuration, but do not automatically gain read access to private user transactions.

## Endpoint Index

### Health

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Safe status check returning API state and configured timezone. |

### Authentication (`/auth`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public | Register an allowlisted email (`name`, `email`, `password`, `password_confirmation`). |
| `POST` | `/auth/login` | Public | Authenticate with `email` and `password`. |
| `POST` | `/auth/logout` | Sanctum | Revoke current session/token. |
| `POST` | `/auth/logout-all` | Sanctum | Revoke all active sessions/tokens for the current user. |
| `POST` | `/auth/forgot-password` | Public | Send time-limited password reset token. |
| `POST` | `/auth/reset-password` | Public | Reset password with valid token. |
| `GET` | `/auth/me` | Sanctum | Return authenticated user profile, settings, and active workspaces. |

### Settings, Notifications & Workspaces

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/settings` | Sanctum | Fetch `user_settings`. |
| `PUT` | `/settings` | Sanctum | Update `default_currency`, `timezone`, `date_format`, `theme`, `hide_balance`, `payday_day`. |
| `GET` | `/notifications` | Sanctum | List user notifications (paginated). |
| `POST` | `/notifications/{id}/read` | Sanctum | Mark a notification as read. |
| `POST` | `/notifications/read-all` | Sanctum | Mark all notifications as read. |
| `GET` | `/workspaces` | Sanctum | List workspaces where current user is an active member. |
| `POST` | `/workspaces` | Sanctum | Create a workspace (`personal`, `couple`, `business`). |
| `GET` | `/workspaces/{id}` | Sanctum | Retrieve workspace details and members. |
| `PUT` | `/workspaces/{id}` | Sanctum | Update workspace name or currency (owner only). |
| `POST` | `/workspaces/{id}/invitations` | Sanctum | Invite a member by email into shared workspace. |

### Wallets & Transfers (`/wallets`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/wallets` | Sanctum | List active wallets with folder and credit card metadata. |
| `POST` | `/wallets` | Sanctum | Create wallet (`name`, `wallet_type`, `currency_code`, `opening_balance`, `include_in_total`, `folder_id`). |
| `GET` | `/wallets/{id}` | Sanctum | Retrieve single wallet in active workspace. |
| `PUT` | `/wallets/{id}` | Sanctum | Update wallet metadata or archive (`is_active: false`). |
| `DELETE` | `/wallets/{id}` | Sanctum | Soft-delete wallet. Returns `409 Conflict` if transaction history exists. |
| `POST` | `/wallets/transfer` | Sanctum | Atomic paired transfer between two wallets (see payload below). |
| `POST` | `/wallets/{id}/adjust-balance` | Sanctum | Separate balance adjustment (`increase` or `decrease`) with mandatory reason. |
| `GET` | `/wallets/{id}/history` | Sanctum | Return balance history entries (up to 200 most recent). |
| `POST` | `/wallets/{id}/reconcile` | Sanctum | Recompute `current_balance_cache` from `opening_balance` + posted ledger rows. |

Example `POST /wallets/transfer` request:

```json
{
  "source_wallet_id": 1,
  "destination_wallet_id": 2,
  "source_amount": "500000.0000",
  "transfer_fee": "2500.0000",
  "transfer_date": "2026-12-27 10:00:00",
  "description": "Rebalance Mandiri checking",
  "idempotency_key": "trf-20261227-001"
}
```

Example `POST /wallets/{id}/adjust-balance` request:

```json
{
  "adjustment_direction": "decrease",
  "amount": "15000.0000",
  "reason": "Reconciled against physical cash count",
  "transaction_date": "2026-12-27 18:00:00"
}
```

### Transactions (`/transactions`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/transactions` | Sanctum | Paginated list supporting `search`, `start_date`, `end_date`, `wallet_id`, `category_id`, `transaction_type`, `sort`. |
| `POST` | `/transactions` | Sanctum | Create non-transfer, non-adjustment transaction (`income`, `expense`, `debt_payment`, `debt_receipt`, `investment_*`, `asset_*`). |
| `POST` | `/transactions/bulk-categorize` | Sanctum | Assign `category_id` (and optional `subcategory_id`) to an array of `transaction_ids`. |
| `GET` | `/transactions/summary` | Sanctum | Income, expense, net flow, and transfer volume for filtered range (excludes transfers from income/expense). |
| `GET` | `/transactions/{id}` | Sanctum | Retrieve single transaction with tags and attachment metadata. |
| `PUT` | `/transactions/{id}` | Sanctum | Update transaction and write `transaction_audits` diff. |
| `DELETE` | `/transactions/{id}` | Sanctum | Soft-delete transaction, reverse wallet balance (both legs if transfer), and audit. |
| `POST` | `/transactions/{id}/attachments` | Sanctum | Upload receipt/proof to private storage (validated MIME and size). |
| `GET` | `/transactions/{id}/attachments/{attachmentId}/download` | Sanctum | Authorized download stream from private storage. |

### Categories (`/categories`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/categories` | Sanctum | List workspace categories and subcategories ordered by `sort_order`. |
| `POST` | `/categories` | Sanctum | Create category (`name`, `type`, `icon`, `color`, `parent_id`, `is_favorite`). |
| `PUT` | `/categories/{id}` | Sanctum | Update category details or order. |
| `DELETE` | `/categories/{id}` | Sanctum | Delete category (linked transactions keep `category_id = null`). |

### Budgets (`/budgets`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/budgets` | Sanctum | List workspace budgets. |
| `POST` | `/budgets` | Sanctum | Create budget with category limits and alert thresholds. |
| `PUT` | `/budgets/{id}` | Sanctum | Update budget parameters or limits. |
| `DELETE` | `/budgets/{id}` | Sanctum | Soft-delete budget. |
| `GET` | `/budgets/{id}/performance` | Sanctum | Compute spent, remaining, safe-per-day, and status (`on_track`, `needs_attention`, `over_budget`, `no_limit`). |

### Reports & Analytics (`/reports`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/reports/summary` | Sanctum | Total balance, income, expense, net flow, net worth, and savings rate. |
| `GET` | `/reports/cash-flow` | Sanctum | Period cash-flow time series. |
| `GET` | `/reports/categories` | Sanctum | Category breakdown for income or expense. |
| `GET` | `/reports/monthly` | Sanctum | Monthly report breakdown (`year`, `month`). |
| `GET` | `/reports/yearly` | Sanctum | Yearly comparison breakdown (`year`). |
| `GET` | `/reports/net-worth` | Sanctum | Assets minus liabilities without double-counting wallet balances. |

### Calendar (`/calendar`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/calendar` | Sanctum | Monthly calendar grid with daily totals, no-spend indicators, and due events. |
| `GET` | `/calendar/day/{date}` | Sanctum | Transactions and scheduled events for `YYYY-MM-DD`. |

### Goals, Debts & Receivables

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/goals` | Sanctum | List savings goals and emergency funds. |
| `POST` | `/goals` | Sanctum | Create goal (`name`, `target_amount`, `currency_code`, `target_date`). |
| `PUT` | `/goals/{id}` | Sanctum | Update or archive goal. |
| `DELETE` | `/goals/{id}` | Sanctum | Soft-delete goal. |
| `POST` | `/goals/{id}/contributions` | Sanctum | Record contribution/withdrawal linked to a wallet. |
| `GET` | `/debts` | Sanctum | List debts and outstanding caches. |
| `POST` | `/debts` | Sanctum | Create debt record. |
| `PUT` | `/debts/{id}` | Sanctum | Update debt record. |
| `DELETE` | `/debts/{id}` | Sanctum | Soft-delete debt record. |
| `POST` | `/debts/{id}/payments` | Sanctum | Record partial or full debt payment. |
| `GET` | `/receivables` | Sanctum | List receivables. |
| `POST` | `/receivables` | Sanctum | Create receivable record. |
| `POST` | `/receivables/{id}/payments` | Sanctum | Record receivable payment receipt. |

### Split Bills, Recurring & Installments

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/split-bills` | Sanctum | List split bills and settlement status. |
| `POST` | `/split-bills` | Sanctum | Create split bill with participants (`equal`, `custom`, `percentage`, `item`). |
| `GET` | `/split-bills/{id}` | Sanctum | Retrieve split bill detail and participant shares. |
| `PUT` | `/split-bills/{id}` | Sanctum | Update split bill. |
| `DELETE` | `/split-bills/{id}` | Sanctum | Delete split bill. |
| `POST` | `/split-bills/{id}/participants/{participantId}/settle` | Sanctum | Mark participant payment or partial settlement. |
| `GET` | `/recurring` | Sanctum | List recurring transaction rules. |
| `POST` | `/recurring` | Sanctum | Create recurring rule (`daily`, `weekly`, `monthly`, `yearly`, `custom`). |
| `PUT` | `/recurring/{id}` | Sanctum | Pause, resume, or update recurring rule. |
| `DELETE` | `/recurring/{id}` | Sanctum | Delete recurring rule. |
| `POST` | `/recurring/{id}/occurrences/{occurrenceId}/confirm` | Sanctum | Confirm and post a scheduled occurrence. |
| `GET` | `/installments` | Sanctum | List installment schedules. |
| `POST` | `/installments` | Sanctum | Create installment schedule. |
| `POST` | `/installments/{id}/payments` | Sanctum | Record installment payment. |

### Assets & Investments

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/assets` | Sanctum | List tracked fixed and alternative assets. |
| `POST` | `/assets` | Sanctum | Create asset (optional `wallet_id` link prevents net-worth double counting). |
| `PUT` | `/assets/{id}` | Sanctum | Update asset valuation or metadata. |
| `DELETE` | `/assets/{id}` | Sanctum | Soft-delete asset. |
| `GET` | `/investments/holdings` | Sanctum | List holdings with latest price and unrealized P/L. |
| `POST` | `/investments/holdings` | Sanctum | Add holding symbol. |
| `POST` | `/investments/transactions` | Sanctum | Record buy, sell, dividend, or split. |
| `POST` | `/investments/prices` | Sanctum | Record manual or external-provider price snapshot. |

### Imports & Exports

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/imports` | Sanctum | Upload CSV/XLSX to private storage, validate MIME/size, generate preview. |
| `GET` | `/imports` | Sanctum | List workspace import jobs. |
| `GET` | `/imports/{id}` | Sanctum | Retrieve import job summary and duplicate counts. |
| `POST` | `/imports/{id}/confirm` | Sanctum | Confirm mapping and queue/process row import. |
| `GET` | `/imports/{id}/errors` | Sanctum | Download row-level error report for failed rows. |
| `POST` | `/exports` | Sanctum | Queue or synchronously generate CSV/XLSX (`monthly`, `yearly`, `custom`). |
| `GET` | `/exports` | Sanctum | List export jobs and history. |
| `GET` | `/exports/{id}` | Sanctum | Retrieve export job status (`pending`, `processing`, `completed`, `failed`). |
| `GET` | `/exports/{id}/download` | Sanctum | Authorized download of completed file; increments `export_history.download_count`. |

Required export column order (CSV and XLSX sheet `Transactions`):
1. `Nomor`
2. `Tanggal` (`DD/MM/YYYY`; Excel date value in XLSX)
3. `Jenis` (`Pemasukan`, `Pengeluaran`, `Transfer`, `Balancing`, or specific classification)
4. `Kategori Transaksi`
5. `Nama Transaksi`
6. `Bukti Transaksi atau Nomor Transaksi`
7. `Rekening`
8. `Jumlah`
9. `Mata Uang`
10. `Keterangan`

XLSX workbook sheets: `Transactions`, `Summary`, `Daily Summary`, `Category Summary`, `Wallet Summary`.

### AI Financial Assistant (`/ai`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/ai/conversations` | Sanctum | List user conversations in active workspace. |
| `POST` | `/ai/conversations` | Sanctum | Create new conversation thread. |
| `GET` | `/ai/conversations/{id}/messages` | Sanctum | Retrieve message history. |
| `POST` | `/ai/conversations/{id}/messages` | Sanctum | Send prompt; backend sends minimal scoped context only. |
| `GET` | `/ai/action-requests` | Sanctum | List pending/processed AI action drafts. |
| `POST` | `/ai/action-requests/{id}/approve` | Sanctum | Explicitly approve and execute a drafted financial action. |
| `POST` | `/ai/action-requests/{id}/reject` | Sanctum | Reject a drafted financial action without mutating data. |
