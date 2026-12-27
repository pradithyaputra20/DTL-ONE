# DTL ONE Architecture Guide

DTL ONE is structured as a single repository containing two independent applications:

- `frontend/`: Next.js 15 + React 19 + TypeScript + Tailwind CSS v4 (PWA-enabled UI, plus an immediate local SQLite runtime for development and automated verification).
- `backend/`: Laravel 11 Modular Monolith REST API + MySQL 8.0+ (production target for Hostinger VPS deployment).
- `docs/`: Architecture, API specification, and database ERD documentation.

## Repository Layout

```text
dtl-one/
├── DESIGN.md                        # Stitch design system tokens and visual rules
├── README.md                        # Quick start, demo accounts, tests, deployment checklist
├── docs/
│   ├── ARCHITECTURE.md              # This file: module map and troubleshooting guide
│   ├── API-SPECIFICATION.md         # /api/v1 contract, envelopes, auth, and isolation rules
│   └── DATABASE-ERD.md              # Mermaid erDiagram and table notes (43 MySQL tables)
├── frontend/
│   ├── public/
│   │   ├── brand/logo-dithsya.png   # Unmodified official logo for auth and PWA icon
│   │   ├── manifest.json            # Web App Manifest (standalone PWA)
│   │   ├── sw.js                    # Service Worker (static shell only, never API data)
│   │   └── offline.html             # Offline fallback page
│   ├── src/
│   │   ├── app/                     # Next.js App Router pages and API route handlers
│   │   ├── components/
│   │   │   ├── layout/              # App shell, navigation, AppContext
│   │   │   └── ui/                  # Shared LoadingSkeleton, EmptyState, ErrorState, controls
│   │   ├── lib/
│   │   │   ├── api/                 # Typed API client and HTTP envelope helpers
│   │   │   ├── auth/                # Password hashing and session/workspace checks
│   │   │   ├── db/                  # SQLite schema, connection client, and seed data
│   │   │   ├── finance/             # Money helpers, ledger math, reports, CSV/XLSX engine
│   │   │   └── formatters/          # Client-side display formatters
│   │   ├── styles/tokens.css        # Centralized CSS custom properties (Light & Dark)
│   │   └── types/                   # Shared TypeScript interfaces
│   └── tests/
│       └── finance.test.ts          # Automated unit & ledger tests (node:test via tsx)
└── backend/
    ├── composer.json                # Laravel 11, Sanctum, maatwebsite/excel
    ├── .env.example                 # MySQL dtl_one, Asia/Jakarta, database queue, local disk
    ├── routes/api.php               # Complete /api/v1 route surface (PRD Section 5.5)
    ├── database/
    │   ├── migrations/
    │   │   ├── 2026_12_27_000001_create_users_and_workspaces_tables.php
    │   │   ├── 2026_12_27_000002_create_wallets_and_transactions_tables.php
    │   │   └── 2026_12_27_000003_create_financial_management_tables.php
    │   └── seeders/DatabaseSeeder.php
    └── app/Domain/
        ├── Transactions/TransactionService.php
        ├── Wallets/WalletController.php
        └── Exports/TransactionExport.php
```

## Two-Mode Runtime Strategy

| Layer | Immediate Local Run (No PHP Required) | Production Target (Hostinger VPS) |
| :--- | :--- | :--- |
| Frontend UI | Next.js 15 (`http://localhost:3000`) | Next.js 15 behind Nginx (`app.example.com`) |
| Backend API | Next.js Route Handlers | Laravel 11 REST API (`api.example.com/api/v1`) |
| Database | Built-in `node:sqlite` (`INTEGER` minor units: `amount * 100`) | MySQL 8.0+ InnoDB `utf8mb4` (`DECIMAL(20,4)` via `bcmath`) |
| Queue & Scheduler | Synchronous local execution | Laravel Queue (`database` driver, Supervisor) + Cron Scheduler |
| File Storage | Local private directory | Laravel private `local` disk (`storage/app/private`) |

Monetary invariant: **never use floating-point arithmetic for ledger math**. The SQLite runtime stores integer minor units (`toMinor` / `fromMinor` in `frontend/src/lib/finance/money.ts`). The Laravel backend stores `DECIMAL(20,4)` and performs arithmetic exclusively via `bcmath` (`TransactionService.php`).

## Where to Troubleshoot Every Feature

| Feature | Frontend Location | Backend Location |
| :--- | :--- | :--- |
| Design tokens & Dark Mode | `frontend/src/styles/tokens.css`, `DESIGN.md` | N/A |
| Auth, Allowlist & Sessions | `frontend/src/lib/auth/password.ts`, `frontend/src/lib/auth/session.ts` | `backend/routes/api.php` (`auth/*`), `backend/database/migrations/2026_12_27_000001_*` |
| Workspaces & Member Isolation | `frontend/src/lib/auth/session.ts`, `frontend/src/components/layout/AppContext.tsx` | `WalletController::resolveAuthorizedWorkspaceId()`, `workspace_members` |
| Wallets, Credit Cards & Reconciliation | `frontend/src/lib/finance/ledger.ts`, `frontend/src/lib/finance/reports.ts` | `backend/app/Domain/Wallets/WalletController.php`, `TransactionService::reconcileWalletBalance()` |
| Transfers (paired legs + fee) | `frontend/src/lib/finance/ledger.ts` (`createTransfer`) | `TransactionService::createTransfer()`, `wallet_transfers` table |
| Balance Adjustment (`Balancing`) | `frontend/src/lib/finance/ledger.ts` (`createBalanceAdjustment`) | `TransactionService::createBalanceAdjustment()`, `transaction_audits` table |
| Reports, Net Flow & Net Worth | `frontend/src/lib/finance/reports.ts` | `ReportController` routes, `TransactionExport` summary sheets |
| CSV & 5-Sheet XLSX Export | `frontend/src/lib/finance/exportImport.ts` | `backend/app/Domain/Exports/TransactionExport.php` |
| CSV/XLSX Import & Duplicate Check | `frontend/src/lib/finance/exportImport.ts` | `backend/routes/api.php` (`imports/*`), `import_jobs` table |
| Budgets, Goals, Debts, Split Bills | `frontend/src/lib/db/schema.ts`, `frontend/src/lib/db/seed.ts` | `backend/database/migrations/2026_12_27_000003_*` |
| Recurring & Installments | `frontend/src/lib/db/schema.ts` | `recurring_transactions`, `recurring_occurrences`, `installments` |
| Assets & Investments | `frontend/src/lib/finance/reports.ts` | `assets`, `investment_holdings`, `investment_transactions`, `investment_prices` |
| AI Financial Assistant | `frontend/src/lib/api/client.ts` | `backend/routes/api.php` (`ai/*`), `ai_action_requests` (explicit approval required) |
| Loading, Empty & Error States | `frontend/src/components/ui/StateViews.tsx` | Standard JSON error envelope `{ success: false, message, errors }` |
| PWA Install & Offline Fallback | `frontend/public/manifest.json`, `sw.js`, `offline.html` | HTTPS required in production; never cache `/api/v1/*` responses |

## Core Architectural Rules

1. **Backend is the source of truth**: balances, reports, and authorization are always computed server-side.
2. **Transfer vs Balance Adjustment**:
   - Transfer creates two linked `transfer` legs (`out` and `in`) with the same `transaction_group_id`. Excluded from income and expense. Transfer fees are recorded as a separate `expense`.
   - Balance Adjustment creates a `balance_adjustment` entry (`increase` or `decrease`) with a required reason and audit log entry. Displayed as `Balancing` in exports and excluded from regular income and expense.
3. **Private file storage**: receipts, import uploads, and generated CSV/XLSX files are never placed in `public/`. Downloads require authentication and workspace authorization.
4. **AI safety boundary**: AI endpoints never directly modify transactions, wallets, or budgets. Proposed mutations are persisted in `ai_action_requests` until explicitly approved by the user.
