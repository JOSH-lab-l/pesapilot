import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowRight,
  Package,
  Plus,
  Receipt,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { DateRangeControl } from '../components/DateRangeControl';
import { ReceiptModal } from '../components/ReceiptModal';
import { SalesChart, type ChartBucket } from '../components/SalesChart';
import { useToast } from '../components/ToastProvider';
import { db, loadStarterProducts } from '../db/database';
import { evaluateInventoryAlertsForBusiness } from '../services/notificationService';
import type {
  BusinessProfile,
  DateRangeFilter,
  NavPage,
  NavigationTarget,
  Sale,
} from '../types/models';
import {
  formatCurrency,
  formatDateOnly,
  formatDateTime,
  formatPaymentMethod,
  getDateRangeBounds,
  toLocalDateInputValue,
} from '../utils/formatters';

interface DashboardPageProps {
  business: BusinessProfile;
  userName: string;
  receiptFooter: string;
  onNavigate: (page: NavPage) => void;
  onNavigateTarget: (target: Omit<NavigationTarget, 'nonce'>) => void;
}

export interface TimeGreeting {
  text: string;
  emoji: string;
}

export function getTimeGreeting(now: Date = new Date()): TimeGreeting {
  const hour = now.getHours();
  if (hour < 12) return { text: 'Good morning', emoji: '☀️' };
  if (hour < 16) return { text: 'Good afternoon', emoji: '🌤️' };
  if (hour < 21) return { text: 'Good evening', emoji: '🌆' };
  return { text: 'Good night', emoji: '🌙' };
}

export function getMsUntilNextGreetingChange(now: Date = new Date()): number {
  const hour = now.getHours();
  const next = new Date(now);

  if (hour < 12) {
    next.setHours(12, 0, 0, 0);
  } else if (hour < 16) {
    next.setHours(16, 0, 0, 0);
  } else if (hour < 21) {
    next.setHours(21, 0, 0, 0);
  } else {
    next.setDate(next.getDate() + 1);
    next.setHours(0, 0, 0, 0);
  }

  return Math.max(250, next.getTime() - now.getTime() + 50);
}

function getFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'there';
  return trimmed.split(/\s+/)[0];
}

const DashboardSkeleton: React.FC = () => (
  <div className="space-y-4 sm:space-y-5" aria-busy="true" aria-label="Loading dashboard">
    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
      <div className="h-5 w-48 animate-pulse rounded-md bg-slate-200 dark:bg-slate-800" />
      <div className="mt-2 h-3.5 w-64 animate-pulse rounded-md bg-slate-100 dark:bg-slate-800/70" />
    </div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 sm:gap-4">
      {[1, 2, 3, 4, 5].map((n) => (
        <div
          key={n}
          className={`rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E] ${
            n === 5 ? 'col-span-2 md:col-span-1' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="h-3 w-20 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/70" />
          </div>
          <div className="mt-3 h-6 w-28 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          <div className="mt-2 h-3 w-16 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
      <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-[#111B2E]" />
      <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111B2E]" />
    </div>
  </div>
);

export const DashboardPage: React.FC<DashboardPageProps> = ({
  business,
  userName,
  receiptFooter,
  onNavigate,
  onNavigateTarget,
}) => {
  const { notify } = useToast();
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({
    preset: '30d',
    startDate: toLocalDateInputValue(),
    endDate: toLocalDateInputValue(),
  });
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [greeting, setGreeting] = useState<TimeGreeting>(() => getTimeGreeting());

  useEffect(() => {
    let timeoutId: number | undefined;
    let cancelled = false;

    const syncAndSchedule = () => {
      if (cancelled) return;
      const now = new Date();
      const nextGreeting = getTimeGreeting(now);
      setGreeting((prev) =>
        prev.text === nextGreeting.text && prev.emoji === nextGreeting.emoji
          ? prev
          : nextGreeting
      );

      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
      // Schedule right after the next period boundary, capped at 1 hour to stay
      // accurate after device sleep, DST transitions, or system clock changes.
      const delay = Math.min(getMsUntilNextGreetingChange(now), 60 * 60 * 1000);
      timeoutId = window.setTimeout(syncAndSchedule, delay);
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncAndSchedule();
      }
    };

    syncAndSchedule();
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  const productsQuery = useLiveQuery(
    () =>
      db.products
        .where('businessId')
        .equals(business.id)
        .filter((p) => !p.deletedAt)
        .toArray(),
    [business.id]
  );

  const allSalesQuery = useLiveQuery(
    () => db.sales.where('businessId').equals(business.id).toArray(),
    [business.id]
  );

  const allSaleItemsQuery = useLiveQuery(
    () => db.saleItems.where('businessId').equals(business.id).toArray(),
    [business.id]
  );

  const allExpensesQuery = useLiveQuery(
    () =>
      db.expenses
        .where('businessId')
        .equals(business.id)
        .filter((e) => !e.deletedAt)
        .toArray(),
    [business.id]
  );

  const recentMovements = useLiveQuery(
    () =>
      db.inventoryMovements
        .where('businessId')
        .equals(business.id)
        .reverse()
        .sortBy('createdAt')
        .then((rows) => rows.slice(0, 6)),
    [business.id],
    []
  );

  const selectedSaleItems = useLiveQuery(
    () => (selectedSale ? db.saleItems.where('saleId').equals(selectedSale.id).toArray() : []),
    [selectedSale?.id],
    []
  );

  const isLoading =
    productsQuery === undefined ||
    allSalesQuery === undefined ||
    allSaleItemsQuery === undefined ||
    allExpensesQuery === undefined;

  const products = productsQuery ?? [];
  const allSales = allSalesQuery ?? [];
  const allSaleItems = allSaleItemsQuery ?? [];
  const allExpenses = allExpensesQuery ?? [];

  const { startMs, endMs } = useMemo(() => getDateRangeBounds(dateFilter), [dateFilter]);

  const filteredSales = useMemo(
    () =>
      allSales.filter((s) => {
        const ts = new Date(s.createdAt).getTime();
        return ts >= startMs && ts <= endMs;
      }),
    [allSales, startMs, endMs]
  );

  const filteredExpenses = useMemo(
    () =>
      allExpenses.filter((e) => {
        const ts = new Date(`${e.expenseDate}T12:00:00`).getTime();
        return ts >= startMs && ts <= endMs;
      }),
    [allExpenses, startMs, endMs]
  );

  const metrics = useMemo(() => {
    const totalSales = filteredSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const totalExpenses = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
    const saleIdSet = new Set(filteredSales.map((s) => s.id));
    const cogs = allSaleItems
      .filter((it) => saleIdSet.has(it.saleId))
      .reduce((acc, it) => acc + it.unitCost * it.quantity, 0);
    const grossProfit = totalSales - cogs;
    const estimatedProfit = grossProfit - totalExpenses;
    const lowStockProducts = products.filter((p) => p.stockQuantity <= p.lowStockAlert);
    const outOfStockCount = lowStockProducts.filter((p) => p.stockQuantity <= 0).length;

    return {
      totalSales,
      totalExpenses,
      cogs,
      grossProfit,
      estimatedProfit,
      productCount: products.length,
      lowStockProducts,
      outOfStockCount,
    };
  }, [filteredSales, filteredExpenses, allSaleItems, products]);

  const chartData: ChartBucket[] = useMemo(() => {
    const map = new Map<string, { sortKey: string; sales: number; expenses: number }>();

    for (const sale of filteredSales) {
      const key = sale.createdAt.slice(0, 10);
      const curr = map.get(key) ?? { sortKey: key, sales: 0, expenses: 0 };
      curr.sales += sale.totalAmount;
      map.set(key, curr);
    }

    for (const exp of filteredExpenses) {
      const key = exp.expenseDate;
      const curr = map.get(key) ?? { sortKey: key, sales: 0, expenses: 0 };
      curr.expenses += exp.amount;
      map.set(key, curr);
    }

    return Array.from(map.values())
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .slice(-14)
      .map((row) => ({
        label: formatDateOnly(row.sortKey),
        sales: row.sales,
        expenses: row.expenses,
      }));
  }, [filteredSales, filteredExpenses]);

  const recentSales = useMemo(
    () =>
      [...filteredSales]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6),
    [filteredSales]
  );

  const handleLoadStarter = async () => {
    setSeeding(true);
    try {
      const count = await loadStarterProducts(business.id);
      if (count > 0) {
        await evaluateInventoryAlertsForBusiness(business.id);
        notify('success', 'Starter Catalog Loaded', `Added ${count} products to your inventory.`);
      } else {
        notify('info', 'Catalog Ready', 'Starter products are already in your inventory.');
      }
    } catch (err) {
      notify('error', 'Failed to Load Products', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setSeeding(false);
    }
  };

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  const firstName = getFirstName(userName);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Personalized Greeting & Quick Action Hero Strip */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-teal-50/60 p-4 sm:p-5 dark:border-slate-800 dark:from-[#111B2E] dark:via-[#111B2E] dark:to-teal-950/30">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
              {business.name}
            </p>
            <h2 className="font-display text-lg font-bold tracking-tight text-[#0F2544] sm:text-xl dark:text-slate-100">
              {greeting.text}, {firstName}{' '}
              <span aria-hidden="true">{greeting.emoji}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {metrics.lowStockProducts.length > 0
                ? `${metrics.lowStockProducts.length} product${
                    metrics.lowStockProducts.length === 1 ? '' : 's'
                  } need attention in your inventory.`
                : 'Your store snapshot is up to date and ready for sales.'}
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center lg:justify-end">
            <DateRangeControl value={dateFilter} onChange={setDateFilter} />
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:bg-teal-700 active:scale-[0.98] whitespace-nowrap shrink-0 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <ShoppingCart className="h-4 w-4" />
              New Sale
            </button>
          </div>
        </div>
      </section>

      {/* Empty Catalog Onboarding Banner */}
      {products.length === 0 && (
        <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-r from-white to-teal-50/50 p-4 sm:p-5 dark:border-teal-900/60 dark:from-[#111B2E] dark:to-teal-950/25">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <h3 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                  Set up your product catalog to begin selling
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
                  Add your own products in Inventory or load 6 starter retail items to test POS immediately.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={seeding}
                onClick={handleLoadStarter}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 active:scale-[0.98] transition-all dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Package className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                {seeding ? 'Loading...' : 'Load Starter Products'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2544] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16335c] active:scale-[0.98] transition-all dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Plus className="h-4 w-4" />
                Add First Product
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 sm:gap-4">
        {/* Total Sales */}
        <div className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-gradient-to-b from-teal-50/45 to-white p-3.5 sm:p-4 transition-all hover:border-teal-300 dark:border-slate-800 dark:from-teal-950/25 dark:to-[#111B2E] dark:hover:border-teal-800/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Sales
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400">
              <Receipt className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 truncate font-mono text-lg font-bold text-[#0F2544] tabular-nums sm:text-xl dark:text-slate-100">
            {formatCurrency(metrics.totalSales, business.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {filteredSales.length} transaction{filteredSales.length === 1 ? '' : 's'}
          </p>
        </div>

        {/* Expenses */}
        <div className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-gradient-to-b from-rose-50/40 to-white p-3.5 sm:p-4 transition-all hover:border-rose-300 dark:border-slate-800 dark:from-rose-950/20 dark:to-[#111B2E] dark:hover:border-rose-900/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Expenses
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-600/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 truncate font-mono text-lg font-bold text-slate-900 tabular-nums sm:text-xl dark:text-slate-100">
            {formatCurrency(metrics.totalExpenses, business.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {filteredExpenses.length} expense entr{filteredExpenses.length === 1 ? 'y' : 'ies'}
          </p>
        </div>

        {/* Estimated Profit */}
        <div
          className={`group flex flex-col justify-between rounded-xl border border-slate-200 bg-gradient-to-b p-3.5 sm:p-4 transition-all dark:border-slate-800 dark:to-[#111B2E] ${
            metrics.estimatedProfit < 0
              ? 'from-red-50/45 to-white hover:border-red-300 dark:from-red-950/25 dark:hover:border-red-900/80'
              : 'from-emerald-50/45 to-white hover:border-emerald-300 dark:from-emerald-950/20 dark:hover:border-emerald-900/80'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Est. Profit
            </span>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                metrics.estimatedProfit < 0
                  ? 'bg-red-600/10 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                  : 'bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
              }`}
            >
              {metrics.estimatedProfit < 0 ? (
                <TrendingDown className="h-4 w-4" />
              ) : (
                <TrendingUp className="h-4 w-4" />
              )}
            </span>
          </div>
          <p
            className={`mt-2.5 truncate font-mono text-lg font-bold tabular-nums sm:text-xl ${
              metrics.estimatedProfit < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(metrics.estimatedProfit, business.currency)}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            COGS {formatCurrency(metrics.cogs, business.currency)}
          </p>
        </div>

        {/* Products */}
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-gradient-to-b from-slate-50/70 to-white p-3.5 text-left sm:p-4 transition-all hover:border-slate-300 active:scale-[0.99] dark:border-slate-800 dark:from-[#162238]/60 dark:to-[#111B2E] dark:hover:border-slate-700"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Products
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F2544]/10 text-[#0F2544] dark:bg-sky-500/15 dark:text-sky-300">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 font-mono text-lg font-bold text-[#0F2544] tabular-nums sm:text-xl dark:text-slate-100">
            {metrics.productCount}
          </p>
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 group-hover:underline dark:text-teal-400">
            Manage catalog <ArrowRight className="h-3 w-3" />
          </span>
        </button>

        {/* Low-Stock Alerts */}
        <button
          type="button"
          onClick={() =>
            onNavigateTarget({
              page: 'inventory',
              stockFilter: metrics.outOfStockCount > 0 ? 'out' : 'low',
            })
          }
          className={`group col-span-2 flex flex-col justify-between rounded-xl border p-3.5 text-left sm:p-4 md:col-span-1 transition-all active:scale-[0.99] ${
            metrics.outOfStockCount > 0
              ? 'border-red-200 bg-gradient-to-b from-red-50/55 to-white hover:border-red-300 dark:border-red-900/60 dark:from-red-950/25 dark:to-[#111B2E]'
              : metrics.lowStockProducts.length > 0
              ? 'border-amber-200 bg-gradient-to-b from-amber-50/55 to-white hover:border-amber-300 dark:border-amber-900/60 dark:from-amber-950/20 dark:to-[#111B2E]'
              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111B2E] dark:hover:border-slate-700'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Stock Alerts
            </span>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                metrics.outOfStockCount > 0
                  ? 'bg-red-600/10 text-red-600 dark:bg-red-500/20 dark:text-red-400'
                  : metrics.lowStockProducts.length > 0
                  ? 'bg-amber-600/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400'
                  : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-2.5 font-mono text-lg font-bold tabular-nums sm:text-xl ${
              metrics.outOfStockCount > 0
                ? 'text-red-600 dark:text-red-400'
                : metrics.lowStockProducts.length > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {metrics.lowStockProducts.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {metrics.outOfStockCount > 0
              ? `${metrics.outOfStockCount} out of stock`
              : metrics.lowStockProducts.length > 0
              ? 'Items need restocking'
              : 'All stock healthy'}
          </p>
        </button>
      </div>

      {/* Chart + Low-Stock Watchlist */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                Sales vs. Expenses Performance
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Calculated directly from recorded transactions
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              Full Reports
            </button>
          </div>
          <SalesChart data={chartData} currency={business.currency} />
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                Low-Stock Watchlist
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">At or below alert level</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTarget({ page: 'inventory', stockFilter: 'low' })}
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              View All
            </button>
          </div>

          {metrics.lowStockProducts.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/50 dark:text-teal-400">
                <Package className="h-5 w-5" />
              </span>
              <p className="mt-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                Inventory levels look good
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                No products are below their alert threshold.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {metrics.lowStockProducts.slice(0, 6).map((item) => {
                const isOut = item.stockQuantity <= 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            isOut
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {item.stockQuantity} {item.unit}
                        </span>{' '}
                        · Min {item.lowStockAlert}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigateTarget({
                          page: 'inventory',
                          productId: item.id,
                          mode: 'restock',
                        })
                      }
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        isOut
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : 'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950'
                      }`}
                    >
                      Restock
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions + Business Activity Overview */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                Recent Transactions
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tap any receipt to inspect or print
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              View All Sales
            </button>
          </div>

          {recentSales.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-7 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                <Receipt className="h-5 w-5" />
              </span>
              <p className="mt-2.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                No sales recorded in the selected date range
              </p>
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] active:scale-[0.98] transition-all dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Record First Sale
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#0E1729] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Receipt</th>
                    <th className="px-4 py-2.5 font-medium">Customer</th>
                    <th className="px-4 py-2.5 font-medium">Payment</th>
                    <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentSales.map((sale) => (
                    <tr
                      key={sale.id}
                      onClick={() => setSelectedSale(sale)}
                      className="cursor-pointer hover:bg-slate-50 transition-colors dark:hover:bg-slate-800/50"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-medium text-[#0F2544] dark:text-teal-300">
                          {sale.receiptNumber}
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                          {formatDateTime(sale.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">
                        {sale.customerName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                        {formatPaymentMethod(sale.paymentMethod)} ·{' '}
                        <span className="capitalize">{sale.paymentStatus}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(sale.totalAmount, business.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <h3 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
            Business Activity
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Latest stock & operations feed
          </p>

          {recentMovements.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Activity will appear here as you add products, restock, or process POS sales.
            </div>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {recentMovements.map((mov) => (
                <div key={mov.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                      {mov.productName}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                        mov.quantityDelta >= 0
                          ? 'text-teal-700 dark:text-teal-400'
                          : 'text-[#0F2544] dark:text-slate-300'
                      }`}
                    >
                      {mov.quantityDelta > 0 ? `+${mov.quantityDelta}` : mov.quantityDelta}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">{mov.reason}</span>
                    <span className="shrink-0 tabular-nums">{formatDateTime(mov.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedSale && (
        <ReceiptModal
          sale={selectedSale}
          items={selectedSaleItems}
          business={business}
          receiptFooter={receiptFooter}
          onClose={() => setSelectedSale(null)}
        />
      )}
    </div>
  );
};
