import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowRight,
  Package,
  Plus,
  Receipt,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { DateRangeControl } from '../components/DateRangeControl';
import { ReceiptModal } from '../components/ReceiptModal';
import { SalesChart, type ChartBucket } from '../components/SalesChart';
import { useToast } from '../components/ToastProvider';
import { db, loadStarterProducts } from '../db/database';
import type { BusinessProfile, DateRangeFilter, NavPage, Sale } from '../types/models';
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
  receiptFooter: string;
  onNavigate: (page: NavPage) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  business,
  receiptFooter,
  onNavigate,
}) => {
  const { notify } = useToast();
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({
    preset: '30d',
    startDate: toLocalDateInputValue(),
    endDate: toLocalDateInputValue(),
  });
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [seeding, setSeeding] = useState(false);

  const products = useLiveQuery(
    () =>
      db.products
        .where('businessId')
        .equals(business.id)
        .filter((p) => !p.deletedAt)
        .toArray(),
    [business.id],
    []
  );

  const allSales = useLiveQuery(
    () => db.sales.where('businessId').equals(business.id).toArray(),
    [business.id],
    []
  );

  const allSaleItems = useLiveQuery(
    () => db.saleItems.where('businessId').equals(business.id).toArray(),
    [business.id],
    []
  );

  const allExpenses = useLiveQuery(
    () =>
      db.expenses
        .where('businessId')
        .equals(business.id)
        .filter((e) => !e.deletedAt)
        .toArray(),
    [business.id],
    []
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

    return {
      totalSales,
      totalExpenses,
      cogs,
      grossProfit,
      estimatedProfit,
      productCount: products.length,
      lowStockProducts,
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

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Action & Filter Bar */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Overview for{' '}
            <span className="font-semibold text-[#0F2544] dark:text-slate-100">
              {business.name}
            </span>
          </p>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex sm:hidden items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 whitespace-nowrap shrink-0 transition-colors dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            New Sale
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <DateRangeControl value={dateFilter} onChange={setDateFilter} />
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="hidden sm:inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 whitespace-nowrap shrink-0 transition-colors dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <ShoppingCart className="h-4 w-4" />
            New POS Sale
          </button>
        </div>
      </div>

      {/* Empty Catalog Onboarding Banner */}
      {products.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">
                Set up your product catalog to begin selling
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Add your own products in Inventory or load 6 starter retail items to test POS immediately.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={seeding}
                onClick={handleLoadStarter}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Package className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                {seeding ? 'Loading...' : 'Load Starter Products'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Plus className="h-4 w-4" />
                Add First Product
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Primary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 sm:gap-4">
        {/* Total Sales */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Sales
            </span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
              <Receipt className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2.5 truncate font-mono text-lg font-bold text-[#0F2544] tabular-nums sm:text-xl dark:text-slate-100">
            {formatCurrency(metrics.totalSales, business.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {filteredSales.length} transaction{filteredSales.length === 1 ? '' : 's'}
          </p>
        </div>

        {/* Total Expenses */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Expenses
            </span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
              <Wallet className="h-3.5 w-3.5" />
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
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Est. Profit
            </span>
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                metrics.estimatedProfit < 0
                  ? 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400'
                  : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
          </div>
          <p
            className={`mt-2.5 truncate font-mono text-lg font-bold tabular-nums sm:text-xl ${
              metrics.estimatedProfit < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-teal-700 dark:text-teal-400'
            }`}
          >
            {formatCurrency(metrics.estimatedProfit, business.currency)}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            COGS {formatCurrency(metrics.cogs, business.currency)}
          </p>
        </div>

        {/* Products */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Products
            </span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#0F2544] dark:bg-slate-800 dark:text-sky-300">
              <Package className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2.5 font-mono text-lg font-bold text-[#0F2544] tabular-nums sm:text-xl dark:text-slate-100">
            {metrics.productCount}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="mt-1 inline-flex w-fit items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            Inventory <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {/* Low-Stock Alerts */}
        <div className="col-span-2 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 md:col-span-1 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Low-Stock Alerts
            </span>
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                metrics.lowStockProducts.length > 0
                  ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
                  : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
            </span>
          </div>
          <p
            className={`mt-2.5 font-mono text-lg font-bold tabular-nums sm:text-xl ${
              metrics.lowStockProducts.length > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {metrics.lowStockProducts.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {metrics.lowStockProducts.length > 0 ? 'Items need restocking' : 'All stock healthy'}
          </p>
        </div>
      </div>

      {/* Chart + Low-Stock Watchlist */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                Sales vs. Expenses Performance
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Calculated directly from recorded transactions
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              Full Reports
            </button>
          </div>
          <SalesChart data={chartData} currency={business.currency} />
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                Low-Stock Products
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">At or below alert level</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              Restock
            </button>
          </div>

          {metrics.lowStockProducts.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No low-stock products right now.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {metrics.lowStockProducts.slice(0, 6).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {item.categoryName} · Alert ≤ {item.lowStockAlert}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                    <span
                      className={`font-semibold ${
                        item.stockQuantity === 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.stockQuantity} {item.unit}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions + Business Activity Overview */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
                Recent Transactions
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tap any receipt to inspect or print
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              View All Sales
            </button>
          </div>

          {recentSales.length === 0 ? (
            <div className="p-7 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No sales recorded in the selected date range.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335c] dark:bg-teal-600 dark:hover:bg-teal-500"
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
          <h2 className="font-display text-sm font-bold text-[#0F2544] sm:text-base dark:text-slate-100">
            Business Activity Overview
          </h2>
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
