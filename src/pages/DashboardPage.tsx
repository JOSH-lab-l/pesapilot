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
    <div className="space-y-6">
      {/* Top Action & Filter Bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm text-slate-600">
            Financial and stock overview for <span className="font-semibold text-[#0F2544]">{business.name}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateRangeControl value={dateFilter} onChange={setDateFilter} />
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 whitespace-nowrap shrink-0"
          >
            <ShoppingCart className="h-4 w-4" />
            New POS Sale
          </button>
        </div>
      </div>

      {/* Empty Catalog Onboarding Banner */}
      {products.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F2544]">
                Set up your product catalog to begin selling
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Add your own products in Inventory or load 6 starter retail items to test POS and offline sync immediately.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={seeding}
                onClick={handleLoadStarter}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Package className="h-4 w-4 text-teal-600" />
                {seeding ? 'Loading...' : 'Load Starter Products'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c]"
              >
                <Plus className="h-4 w-4" />
                Add First Product
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Sales</span>
            <Receipt className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#0F2544] tabular-nums">
            {formatCurrency(metrics.totalSales, business.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {filteredSales.length} transaction{filteredSales.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Expenses</span>
            <Wallet className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {formatCurrency(metrics.totalExpenses, business.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {filteredExpenses.length} expense entr{filteredExpenses.length === 1 ? 'y' : 'ies'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Estimated Profit</span>
            <TrendingUp className="h-4 w-4 text-teal-600" />
          </div>
          <p
            className={`mt-2 font-mono text-xl font-bold tabular-nums ${
              metrics.estimatedProfit < 0 ? 'text-red-600' : 'text-teal-700'
            }`}
          >
            {formatCurrency(metrics.estimatedProfit, business.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            After COGS ({formatCurrency(metrics.cogs, business.currency)})
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Products</span>
            <Package className="h-4 w-4 text-[#0F2544]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#0F2544] tabular-nums">
            {metrics.productCount}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
          >
            Manage inventory <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Low-Stock Alerts</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                metrics.lowStockProducts.length > 0 ? 'text-amber-600' : 'text-slate-400'
              }`}
            />
          </div>
          <p
            className={`mt-2 font-mono text-xl font-bold tabular-nums ${
              metrics.lowStockProducts.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {metrics.lowStockProducts.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.lowStockProducts.length > 0 ? 'Items need restocking' : 'All stock healthy'}
          </p>
        </div>
      </div>

      {/* Chart + Low-Stock Watchlist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F2544]">
                Sales vs. Expenses Performance
              </h2>
              <p className="text-xs text-slate-500">Calculated directly from recorded transactions</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Full Reports
            </button>
          </div>
          <SalesChart data={chartData} currency={business.currency} />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F2544]">Low-Stock Products</h2>
              <p className="text-xs text-slate-500">At or below alert level</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Restock
            </button>
          </div>

          {metrics.lowStockProducts.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-center text-xs text-slate-500">
              No low-stock products right now.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {metrics.lowStockProducts.slice(0, 6).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-500">
                      {item.categoryName} · Alert ≤ {item.lowStockAlert}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                    <span
                      className={`font-semibold ${
                        item.stockQuantity === 0 ? 'text-red-600' : 'text-amber-700'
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F2544]">Recent Transactions</h2>
              <p className="text-xs text-slate-500">Click any receipt to inspect or print</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              View All Sales
            </button>
          </div>

          {recentSales.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500">No sales recorded in the selected date range.</p>
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335c]"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Record First Sale
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Receipt</th>
                    <th className="px-4 py-2.5 font-medium">Customer</th>
                    <th className="px-4 py-2.5 font-medium">Payment</th>
                    <th className="px-4 py-2.5 font-medium">Sync</th>
                    <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentSales.map((sale) => (
                    <tr
                      key={sale.id}
                      onClick={() => setSelectedSale(sale)}
                      className="cursor-pointer hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono font-medium text-[#0F2544]">{sale.receiptNumber}</div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {formatDateTime(sale.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-800">{sale.customerName}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatPaymentMethod(sale.paymentMethod)} ·{' '}
                        <span className="capitalize">{sale.paymentStatus}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-medium ${
                            sale.syncStatus === 'synced'
                              ? 'text-teal-700'
                              : sale.syncStatus === 'failed'
                              ? 'text-red-600'
                              : 'text-amber-700'
                          }`}
                        >
                          {sale.syncStatus === 'synced'
                            ? 'Synced'
                            : sale.syncStatus === 'failed'
                            ? 'Retry needed'
                            : 'Queued locally'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(sale.totalAmount, business.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-bold text-[#0F2544]">
            Business Activity Overview
          </h2>
          <p className="text-xs text-slate-500">Latest stock & operations feed</p>

          {recentMovements.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Activity will appear here as you add products, restock, or process POS sales.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {recentMovements.map((mov) => (
                <div key={mov.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900 truncate">{mov.productName}</span>
                    <span
                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                        mov.quantityDelta >= 0 ? 'text-teal-700' : 'text-[#0F2544]'
                      }`}
                    >
                      {mov.quantityDelta > 0 ? `+${mov.quantityDelta}` : mov.quantityDelta}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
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
