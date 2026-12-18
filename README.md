# PesaPilot — Your Business. Under Control.

PesaPilot is an offline-first business management and Point of Sale (POS) Progressive Web App built for small and medium-sized businesses operating in environments with unreliable internet connectivity.

---

## Key Capabilities

- **Offline-First Architecture (Dexie.js + IndexedDB)**: All products, inventory movements, POS sales, receipts, expenses, and settings are persisted locally in IndexedDB first.
- **Persistent Sync Queue & Idempotency**: Every local mutation writes an idempotent operation (`operationId`) into `syncQueue`. Queued items are never cleared until the cloud backend confirms receipt.
- **Workbox PWA Caching**: `vite-plugin-pwa` caches the application shell and static assets so the app loads and functions even after a full browser refresh while offline.
- **Core Business Modules**:
  - **Dashboard**: Real-time revenue, expenses, estimated profit (after COGS), low-stock alerts, activity feed, and sales vs. expenses performance chart computed directly from stored transactions.
  - **Point of Sale (POS)**: Searchable product grid, cart management, stock-limit enforcement, fixed/percentage discounts, Cash / Mobile Money / Card / Bank Transfer / Credit payment methods, change calculation, atomic inventory deduction, and printable receipts.
  - **Inventory Management**: Product catalog CRUD, categories, purchase/selling prices, stock additions/reductions, low-stock thresholds, and stock movement audit history.
  - **Sales Management**: Filterable sales history, receipt viewer, sync state tracking, and credit payment completion.
  - **Expense Management**: Categorized expense tracking, date/category filters, vendor & receipt references.
  - **Financial Reports**: Daily / Weekly / Monthly sales breakdowns, expense reports, Profit & Loss statement, inventory valuation, best-selling products, and CSV exports.
  - **Settings**: Business profile, `UGX` default currency (plus `KES`, `TZS`, `RWF`, `USD`, `EUR`, `GBP`), user profile, receipt footer, JSON backup/restore, and Supabase cloud sync configuration.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React
- **Local Database**: Dexie.js (IndexedDB) + `dexie-react-hooks`
- **PWA / Offline Shell**: `vite-plugin-pwa` + Workbox
- **Cloud Backend (Optional / Production)**: Supabase (PostgreSQL, Auth, Row-Level Security, Idempotent RPCs)

---

## Project Structure

```text
├── public/
│   ├── icon.svg
│   ├── apple-touch-icon.png
│   ├── pwa-192x192.png
│   ├── pwa-512x512.png
│   └── pwa-maskable-512x512.png
├── src/
│   ├── components/       # Layout, ReceiptModal, SyncStatusModal, SalesChart, DateRangeControl, ToastProvider
│   ├── db/               # Dexie IndexedDB schema (database.ts) and transactional operations (operations.ts)
│   ├── hooks/            # useNetworkStatus.ts, usePWAInstall.ts
│   ├── lib/              # Supabase client & reachability verification (supabase.ts)
│   ├── pages/            # DashboardPage, InventoryPage, PosPage, SalesPage, ExpensesPage, ReportsPage, SettingsPage
│   ├── services/         # Idempotent synchronization engine (syncEngine.ts)
│   ├── types/            # TypeScript domain models (models.ts)
│   └── utils/            # Currency, date range, ID generation, CSV export helpers (formatters.ts)
├── supabase/
│   └── migrations/
│       └── 001_pesapilot_schema.sql
├── .env.example
├── index.html
├── vite.config.ts
└── package.json
```

---

## Local Installation & Running

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Environment configuration (optional for Local-Only Mode)**:
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   - Leave `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` empty to run in **Local-Only Offline Mode** (all data persists in IndexedDB; the sync indicator honestly reports Local-Only Mode without faking cloud sync).
   - Never expose a Supabase `service_role` key in any frontend `VITE_*` variable.

3. **Start the development server**:
   ```bash
   npm run dev
   ```
   The application runs on `http://localhost:3000`.

4. **Typecheck & Production Build**:
   ```bash
   npm run lint
   npm run build
   ```

---

## Supabase Cloud Integration Setup

1. Create a free or production project on [Supabase](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard and execute:
   `supabase/migrations/001_pesapilot_schema.sql`
   This creates:
   - Tables: `users`, `businesses`, `business_memberships`, `categories`, `products`, `sales`, `sale_items`, `expenses`, `inventory_movements`, `sync_records`
   - Row-Level Security (RLS) policies scoped by `business_memberships`
   - Atomic idempotent RPCs: `sync_pos_sale` and `sync_inventory_adjustment`
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env` and restart the dev server.
4. Open **Settings → Cloud Synchronization (Supabase)** inside PesaPilot to sign in and trigger cloud sync.

---

## Offline-First Verification Scenarios

1. Open PesaPilot online (`http://localhost:3000`).
2. Load starter products (via Dashboard or Inventory → **Load Starter Products**) or create your own products.
3. Disconnect the device from the internet (or enable **Offline** in browser DevTools → Network).
4. Record a sale in **Point of Sale**, verify stock decreases immediately and a receipt is generated.
5. Add/edit a product or adjust stock in **Inventory**.
6. Record an expense in **Expenses**.
7. Refresh the page while still offline — confirm the Workbox service worker loads the app shell and all saved products, sales, and expenses remain intact in IndexedDB.
8. Reconnect to the internet and inspect the **Sync Queue** modal (`Online` status chip in the top bar). When Supabase is configured and signed in, queued operations synchronize idempotently without duplication using `operationId` / `idempotencyKey`.
