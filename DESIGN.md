# Design System: DTL ONE Platform
**Project ID:** 18370991315797048345
**Dial:** ENERGY 2 / RHYTHM 2 / MOTION 1

> **Design Read:** Multi-workspace personal, couple, and business finance web application for Indonesian and multi-currency users, in a sharp charcoal-olive, warm off-white, pure white, and electric-lime editorial finance style derived from Stitch project `18370991315797048345`, dial **ENERGY 2 / RHYTHM 2 / MOTION 1**.

---

## 1. Visual Theme & Atmosphere

DTL ONE combines high-density financial clarity with an intentional dark-shell and warm-canvas contrast. A Deep Charcoal navigation rail (`#11130F`) frames a Warm Off-White workspace (`#F5F5F3`) populated with crisp Pure White cards (`#FFFFFF`) and restrained structural borders (`#E8E8E5`). Electric Lime (`#D7FF45`) acts as the singular focal accent for primary actions, active chart series, and key markers, paired with Deep Charcoal ink (`#11130F`) for high contrast.

- **Brand Identity:** Text-only `DTL ONE.` wordmark (`DTL ONE` + `#D7FF45` period) inside the sidebar header. The unmodified official logo (`public/brand/logo-dithsya.png`) is used on authentication screens and the PWA icon.
- **Density:** Balanced financial cockpit (density 7/10) optimized for rapid numeric scanning.
- **Elevation:** Low-contrast `1px` borders carry hierarchy instead of pervasive drop shadows; modals, slide-over drawers, and popovers use restrained ambient shadow over a darkened scrim. No glassmorphism or neon glows.
- **Dual Theme Support:** Both Light (`:root`) and Dark (`html.dark`) modes ship with verified WCAG AA contrast ratios (`>= 4.5:1` for normal text, `>= 3:1` for large text).

---

## 2. Color Palette & Roles

### Core Brand & Structural Palette (Light Mode Default)
- **Deep Charcoal Sidebar** (`#11130F`): Persistent left navigation rail and dark hero KPI/chart surfaces. *Reason: anchors visual weight away from data tables so numeric content reads effortlessly.*
- **Deep Obsidian Bar** (`#0B0C09`): Top reference FX/asset ticker strip and recessed dark containers. *Reason: creates subtle framing depth without pure black (`#000000`).*
- **Charcoal Hover Surface** (`#1F221B`): Interactive hover state and secondary button fills inside dark containers.
- **Olive Charcoal Secondary** (`#1B1E17`): Highlighted primary bank card surface and dark pill toggles.
- **Electric Lime Accent** (`#D7FF45`): Single primary accent for `+ Record`, `Save Transaction`, active chart lines, and focused indicators. Paired strictly with `#11130F` text (`>15:1` contrast). *Reason: draws instant attention to primary recording and analytical actions.*
- **Warm Canvas** (`#F5F5F3`): Main light-mode workspace background. *Reason: softens glare compared to stark pure white while preserving clean separation from elevated cards.*
- **Pure Surface** (`#FFFFFF`): Elevated card backgrounds, header bar, form containers, and drawers.
- **Elevated Neutral** (`#ECECE9`): Icon wells, pill backgrounds, and subtle table header bands.
- **Charcoal Ink** (`#171717`): Primary body text and monetary figures on light surfaces.
- **Muted Stone** (`#595954`): Secondary labels, metadata, and helper descriptions on light surfaces (calibrated for WCAG AA `>= 6.2:1` on `#FFFFFF` and `#F5F5F3`).
- **Muted Sidebar Text** (`#B0B0A9`): Inactive navigation links and subtitles on `#11130F` (`>= 7.8:1` contrast).
- **Whisper Border** (`#E8E8E5`) & **Strong Border** (`#D4D4CF`): 1px structural dividers and form control outlines.

### Semantic Financial Colors (Cash-Flow & Status Only)
- **Income Forest Green** (`#246A37` on light / `#59C173` on dark) with soft tint (`#E8F5EC` / `#172B1E`): Strictly for positive inflows and healthy budget headroom.
- **Expense Crimson** (`#B93232` on light / `#F28B82` on dark) with soft tint (`#FBECEC` / `#311A1A`): Strictly for outflows, negative net flow, and over-budget warnings.
- **Warning Ochre** (`#855C18` on light / `#E5B75B` on dark) with soft tint (`#FEF6E6` / `#2E2412`): Strictly for upcoming due dates, needs-attention budgets, and balance adjustment notices.

### Dark Mode Overrides (`html.dark`)
- **Workspace Canvas**: `#0E100C`
- **Card Surface**: `#171A14`
- **Elevated Surface**: `#22261E`
- **Primary Ink**: `#F4F4F0`
- **Secondary Ink**: `#B3B3AA`
- **Structural Border**: `#2C3126` / Strong `#3C4235`
- **Primary Lime Accent**: `#D7FF45` with `#11130F` ink (unchanged, `>15:1` contrast)

---

## 3. Typography Rules

- **Display & Headlines (`Plus Jakarta Sans`, 600/700):** Page titles, KPI balances, and section headlines with tight tracking (`-0.5px` to `-0.2px`). *Reason: crisp geometric warmth mandated by Stitch project and suited to Indonesian currency figures.*
- **Body, Tables & Controls (`Inter`, 400/500/600/700):** Navigation, forms, transaction tables, and descriptions. *Reason: explicitly specified by PRD 2.2 and Stitch DESIGN.md for maximum tabular clarity at 12px to 15px.*
- **Monospace (`Spline Sans Mono`, 500):** Reference exchange rates ticker, transaction reference numbers (`TXN-...`), and calculator keys. *Reason: fixed-width scannability for reference codes.*
- **Tabular Numerals:** Every currency value, percentage, streak count, and table figure enforces `font-variant-numeric: tabular-nums`.
- **No Generic Serif / No Em Dashes:** Zero serif fonts in dashboard UI; zero em dash (`—`) characters in UI copy (use `|` or `:`).

---

## 4. Component Stylings

- **Buttons:** Rounded rectangular (`10px` default radius for action buttons; `9999px` only for filter tab bars and compact icon buttons). Primary uses `#D7FF45` fill with `#11130F` text; Secondary uses bordered surface fill; tactile active press without glow. Minimum `44px` tap target on mobile (`< 768px`).
- **Cards:** Gently rounded corners (`16px` for major containers, `12px` for nested wallet/stat cards) with `1px solid var(--border)` and flat ground plane. Dark charcoal hero cards (`#11130F`) highlight the single focal metric per screen (Monthly Spending on Home, Cumulative Cycle Graph on Reports, Selected Wallet Detail on Wallets).
- **Inputs & Forms:** Visible `<label>` above every input, optional helper text, inline error message below. Clear `1px solid var(--border-strong)` stroke with high-contrast `:focus-visible` ring (`2px solid var(--focus-ring)`).
- **Drawers & Modals:** Right-side slide-over drawer on desktop (`max-w-md`), full-screen sheet on mobile, dark scrim (`rgba(11, 12, 9, 0.52)`), keyboard `Escape` dismissal, and `aria-modal="true"`.
- **Loading, Empty & Error States:** Dimension-matched skeleton shimmer for loading, cause-plus-action empty states (e.g., "No transactions match this filter. Clear filters or record a new entry."), and actionable inline error panels with Retry button.

---

## 5. Layout Principles

- **Persistent App Shell:** `256px` left sidebar (`#11130F`) on `lg:` and above, collapsible into a slide-over navigation drawer on tablet/mobile.
- **Top Framing:** `36px` reference FX/commodity ticker bar (`#0B0C09`, clearly labeled `Ref. rates`) above a sticky single-row header containing Page Title, Period Selector, Global Search, Theme Toggle, and Notifications.
- **Grid Rhythm (`RHYTHM 2`):** Pages intentionally vary structure around the primary decision:
  - *Home*: Annual recap strip -> 4-column asymmetric KPI row (1 dark hero + 3 crisp light cards) -> 8/4 split (filterable ledger vs wallet stack & due soon).
  - *Reports*: Tab/granularity toolbar -> 8/4 split (dark cumulative SVG chart + proportional category treemap vs health score, forecast, insights, evaluation notes).
  - *Wallets*: Balance action bar -> 7/5 split (foldered wallet grid vs dark selected wallet panel with 30-day SVG sparkline, statement import, and credit card utilization).
- **Mobile First (`< 768px`):** Every grid collapses cleanly to single column with zero horizontal overflow (`scrollWidth <= innerWidth`).

---

## 6. Motion & Interaction (`MOTION 1`)

- **Purpose:** Confirm state transitions and preserve spatial continuity. Zero decorative pulses, floating loops, parallax, or staggered page-load spam.
- **Timing:** State changes `120ms ease-out`, card/hover `150ms ease-out`, modal fade `180ms`, drawer enter `220ms cubic-bezier(0.2, 0, 0, 1)`, toast `160ms`.
- **Reduced Motion:** All transitions respect `@media (prefers-reduced-motion: reduce)`.

---

## 7. Anti-Patterns (Banned)

- No em dashes (`—`) in UI copy, headings, or `<title>`.
- No decorative emoji as UI icons.
- No AI sparkle/magic wand icons or purple/cyan neon gradients.
- No glassmorphism blur across cards, nav, and modals.
- No fake statistics, placeholder `John Doe` identities, or dead `#` controls.
- No pill-shaping cards or inputs uniformly.
