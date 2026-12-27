# DTL ONE

Personal, couple, and business finance management platform built with a **Next.js 15 + React 19 + TypeScript** frontend (PWA-enabled) and a **Laravel 11 Modular Monolith + MySQL 8.0+** backend scaffold ready for Hostinger VPS deployment.

- **Default Currency:** `IDR` (with multi-currency support: `USD`, `SGD`, `EUR`, `KRW`, `JPY`)
- **Default Timezone:** `Asia/Jakarta` (WIB)
- **Export Date Format:** `DD/MM/YYYY`
- **Export Formats:** `CSV` (UTF-8 with BOM) and `XLSX` (5-sheet workbook)
- **Export Periods:** `Monthly`, `Yearly`, and `Custom Date Range`

## Key Features

- **Full-Page Editorial Finance Shell:** Pinned full-height (`100dvh`) left sidebar with workspace switcher, recorded balance privacy toggle, quick record/transfer actions, single vertical scroll container for main content, responsive mobile/tablet navigation drawer, Light/Dark mode toggle with WCAG AA contrast, and a seamless right-to-left scrolling market ticker (`USD/IDR`, `EUR/IDR`, `SGD/IDR`, `XAU/IDR`, `BTC`, `ETH`) with pause/resume control.
- **Dashboard & Multi-Wallet Management:** Net Worth, Monthly Spending vs Budget progress, Income, Net Flow, Recent Transactions with filters, wallet folders, 30-day SVG balance sparklines, credit card utilization, wallet reconciliation, and multi-currency tracking.
- **Atomic Transaction Ledger:** Right-side slide-over Transaction Drawer with built-in safe calculator keypad, `Out` / `In` / `Transfer` / `Balance Adjustment` modes, receipt attachments (private authorized downloads), tags, bulk categorization, search/filter/sort, and audit trail.
- **Reports & Analytics:** Cumulative spending SVG graph with budget threshold and scheduled-bill forecast, proportional category treemap with Need vs Want breakdown and drill-down, monthly comparison, wallet breakdown, Financial Health score, data-derived insights, and persistent evaluation notes.
- **Budget & Category Icon Picker:** Monthly, weekly, payday, and 50-30-20 budgets with Safe per Day pace and alerts. Interactive **Choose an icon** modal powered by `lucide-react` across **14 groups** (`All`, `Money & Banks`, `Food & Dining`, `Transport`, `Shopping`, `Home & Utilities`, `Health`, `Education`, `Entertainment`, `Business & Work`, `Travel`, `Lifestyle`, `Savings & Investments`, `Other`), instant local keyword search, subcategory (`parentId`) support, and optional native device emoticon input.
- **Financial Planning Modules:** Financial Calendar with daily rollups and no-spend day tracking, Savings Goals & Emergency Fund, Debts & Receivables with payment history, Split Bills (Equal / Custom / Percentage), Recurring Bills & Installments with explicit confirmation before posting, Fixed Assets & Investment Holdings (P/L & ROI), and a workspace-grounded AI Financial Assistant requiring explicit user confirmation before saving transaction drafts.
- **Import & Export Center:** Duplicate-safe CSV/XLSX import wizard with row-level preview and validation; CSV/XLSX export generator honoring the exact 10 required PRD columns (`Nomor`, `Tanggal`, `Jenis`, `Kategori Transaksi`, `Nama Transaksi`, `Bukti Transaksi atau Nomor Transaksi`, `Rekening`, `Jumlah`, `Mata Uang`, `Keterangan`) and 5 XLSX sheets (`Transactions`, `Summary`, `Daily Summary`, `Category Summary`, `Wallet Summary`).
- **Allowlist Authentication & PWA:** Private allowlist-gated registration, HttpOnly session management, clean login and forgot-password screens without exposed demo credentials, strict cross-user workspace isolation, and a security-conscious Service Worker (`sw.js`) that caches static shell assets only and never caches financial API responses.

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Frontend & Local Runtime API | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, `lucide-react`, `exceljs`, Node `node:sqlite` |
| Production Backend Scaffold | Laravel 11 Modular Monolith, Laravel Sanctum, `maatwebsite/excel`, MySQL 8.0+ (`InnoDB`, `utf8mb4`, `DECIMAL(20,4)`) |
| PWA | Web App Manifest, static-shell Service Worker, offline fallback page |
| Testing | Node.js built-in test runner via `tsx` |

## Repository Structure

```text
dtl-one/
├── DESIGN.md                  # Semantic design system and WCAG AA token spec
├── README.md                  # Project overview, setup, and deployment guide
├── docs/
│   ├── ARCHITECTURE.md        # Folder map and feature troubleshooting table
│   ├── API-SPECIFICATION.md   # Complete /api/v1 contract and security rules
│   └── DATABASE-ERD.md        # Mermaid ERD and 43-table MySQL schema reference
├── frontend/                  # Next.js 15 app, /api/v1 routes, SQLite ledger, tests
│   ├── public/                # Brand mark, PWA manifest, sw.js, offline.html
│   ├── src/
│   │   ├── app/               # App Router pages and /api/v1 route handlers
│   │   ├── components/        # Layout shell, category icon picker, transaction drawer, UI states
│   │   ├── features/          # Modular feature views (auth, dashboard, wallets, budget, etc.)
│   │   ├── lib/               # DB schema/seed, auth/session, money/ledger/reports/export engine
│   │   ├── styles/            # Light and dark design tokens
│   │   └── types/             # Shared domain TypeScript interfaces
│   └── tests/                 # Automated unit & catalog tests
└── backend/                   # Laravel 11 Modular Monolith + MySQL 8.0+ scaffold
    ├── app/Domain/            # Domain controllers, services, and export classes
    ├── database/migrations/   # 43 InnoDB utf8mb4 migrations with DECIMAL(20,4)
    ├── database/seeders/      # Default categories, currencies, and env-driven setup
    └── routes/api.php         # Complete /api/v1 route definitions
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Folder map and feature troubleshooting guide
- [docs/API-SPECIFICATION.md](docs/API-SPECIFICATION.md): Complete `/api/v1` endpoint contract and security rules
- [docs/DATABASE-ERD.md](docs/DATABASE-ERD.md): Mermaid `erDiagram` and 43-table MySQL schema notes
- [DESIGN.md](DESIGN.md): Visual tokens, typography, motion, and anti-pattern rules

## Quick Start: Next.js + SQLite (Local Development)

Run the full application immediately without installing PHP or MySQL.

Requirements: **Node.js v22+** (for built-in `node:sqlite`) and `npm`.

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

### Testing, Typecheck & Production Build

```bash
cd frontend
npm test
npm run typecheck
npm run build
```

### Local Development Seeding Note

In non-production local development, `frontend/src/lib/db/seed.ts` initializes sample workspaces, wallets, categories, and development users automatically on first run. Development seeding is automatically skipped when `NODE_ENV=production` unless explicitly opted in for isolated local testing.

Never publish or reuse development credentials in production environments. Configure initial production accounts through your private setup process and email allowlist.

## Backend Setup: Laravel 11 + MySQL 8.0+

Requirements: PHP `8.2+` (with `bcmath`, `mbstring`, `openssl`, `pdo_mysql`, `xml`, `zip`), Composer `2+`, and MySQL `8.0+`.

```sql
CREATE DATABASE dtl_one CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate --seed
```

On Windows Command Prompt, use `copy .env.example .env` instead of `cp`.

Set `DTL_SEED_ADMIN_EMAIL` and `DTL_SEED_ADMIN_PASSWORD` in `backend/.env` before seeding if you want to bootstrap an initial administrator account without hardcoded secrets.

Run the local services in separate terminals:

```bash
# REST API (http://127.0.0.1:8000/api/v1)
php artisan serve

# Queue worker (large exports, imports, alerts)
php artisan queue:work

# Scheduler (recurring rules, due reminders, budget alerts)
php artisan schedule:work
```

Optional frontend connection in `frontend/.env.local`:

```env
NEXT_PUBLIC_APP_NAME="DTL ONE"
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000/api/v1
```

## Financial Integrity & Security Rules

- **Server as Source of Truth:** Balances are computed server-side and reconcilable from `opening_balance + posted ledger rows`.
- **Exact Monetary Arithmetic:** SQLite stores integer minor units (`amount * 100`); MySQL uses `DECIMAL(20,4)` with PHP `bcmath`.
- **Transfer vs Balance Adjustment:**
  - Transfers create linked `out` and `in` legs sharing `transaction_group_id`, export as `Transfer`, and are excluded from consolidated Income and Expense. Transfer fees post as a separate `expense`.
  - Balance Adjustments are recorded separately as `balance_adjustment` (`increase` or `decrease`) with a required reason and audit trail, and export as `Balancing`.
- **Net Worth Double-Count Protection:** Wallet-linked fixed assets (`assets.wallet_id IS NOT NULL`) are excluded from fixed asset totals so balances are never counted twice.
- **CSV Safety:** UTF-8 with BOM for Excel compatibility, RFC-4180 quoting, and formula-injection neutralization for text fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r`.
- **Strict Workspace Isolation:** Every query and download is scoped by authenticated session membership; client-supplied `user_id` values are never trusted.

## Hostinger VPS Deployment Checklist

- [ ] Provision VPS with Node.js LTS, PHP 8.2+ (`bcmath`, `pdo_mysql`, `zip`), Composer, MySQL 8.0+, Nginx, and Supervisor.
- [ ] Route `app.example.com` to Next.js and `api.example.com` to Laravel `public/` via Nginx reverse proxy.
- [ ] Enable HTTPS (Let's Encrypt TLS) on both domains and enforce HSTS.
- [ ] Set `APP_ENV=production`, `APP_DEBUG=false`, strong unique `APP_KEY`, and `SESSION_SECURE_COOKIE=true` (never copy local `.env`).
- [ ] Restrict MySQL to localhost/private network with a least-privilege database user and strong password.
- [ ] Run `php artisan migrate --force` and avoid running development seeders in production.
- [ ] Store attachments and exports in private storage (`storage/app/private`) outside webroot behind authorized download endpoints.
- [ ] Configure `SANCTUM_STATEFUL_DOMAINS`, `FRONTEND_URL`, and strict CORS origins.
- [ ] Supervise `php artisan queue:work --sleep=3 --tries=3` via Supervisor and configure `* * * * * php /path/to/backend/artisan schedule:run >> /dev/null 2>&1` in cron.
- [ ] Configure firewall (UFW), SSH key-only login, and disabled root password login.
- [ ] Enable daily encrypted off-server backups (MySQL dump + private attachments) and verify restore procedure (target RPO 24h, RTO 4 to 8h).
- [ ] Run production smoke tests: auth, workspace isolation, transfer exclusion, CSV/XLSX monthly and yearly exports, PWA install, and offline fallback.
