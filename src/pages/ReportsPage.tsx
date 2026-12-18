import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download } from 'lucide-react';
import { DateRangeControl } from '../components/DateRangeControl';
import { db } from '../db/database';
import type { BusinessProfile, DateRangeFilter } from '../types/models';
import {
  exportToCsv,
  formatCurrency,
  formatPaymentMethod,
  getDateRangeBounds,
  toLocalDateInputValue,
} from '../utils/formatters';

interface ReportsPageProps {
  business: BusinessProfile;
}

type ReportTab = 'sales' | 'expenses' | 'pnl' | 'valuation' | 'bestsellers';
type SalesGranularity = 'daily' | 'weekly' | 'monthly';

function getWeekKey(isoDate: string): string {
  const d = new Date(isoDate);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(
    monday.getDate()
  ).padStart(2, '0')}`;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({ business }) => {
  const [activeTab, setActiveTab] = useState<ReportTab>('sales');
  const [granularity, setGranularity] = useState<SalesGranularity>('daily');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({
    preset: '30d',
    startDate: toLocalDateInputValue(),
    endDate: toLocalDateInputValue(),
  });

  const sales = useLiveQuery(
    () => db.sales.where('businessId').equals(business.id).toArray(),
    [business.id],
    []
  );
  const saleItems = useLiveQuery(
    () => db.saleItems.where('businessId').equals(business.id).toArray(),
    [business.id],
    []
  );
  const expenses = useLiveQuery(
    () =>
      db.expenses
        .where('businessId')
        .equals(business.id)
        .filter((e) => !e.deletedAt)
        .toArray(),
    [business.id],
    []
  );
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

  const { startMs, endMs } = useMemo(() => getDateRangeBounds(dateFilter), [dateFilter]);

  const filteredSales = useMemo(
    () =>
      sales.filter((s) => {
        const ts = new Date(s.createdAt).getTime();
        return ts >= startMs && ts <= endMs;
      }),
    [sales, startMs, endMs]
  );

  const filteredSaleItems = useMemo(() => {
    const ids = new Set(filteredSales.map((s) => s.id));
    return saleItems.filter((it) => ids.has(it.saleId));
  }, [filteredSales, saleItems]);

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        const ts = new Date(`${e.expenseDate}T12:00:00`).getTime();
        return ts >= startMs && ts <= endMs;
      }),
    [expenses, startMs, endMs]
  );

  // 1. Sales Period Buckets (Daily / Weekly / Monthly)
  const salesPeriodRows = useMemo(() => {
    const map = new Map<
      string,
      { period: string; count: number; gross: number; discounts: number; net: number }
    >();

    for (const s of filteredSales) {
      const key =
        granularity === 'daily'
          ? s.createdAt.slice(0, 10)
          : granularity === 'weekly'
          ? `Week of ${getWeekKey(s.createdAt)}`
          : s.createdAt.slice(0, 7);

      const curr = map.get(key) ?? { period: key, count: 0, gross: 0, discounts: 0, net: 0 };
      curr.count += 1;
      curr.gross += s.subtotal;
      curr.discounts += s.discountAmount;
      curr.net += s.totalAmount;
      map.set(key, curr);
    }

    return Array.from(map.values()).sort((a, b) => b.period.localeCompare(a.period));
  }, [filteredSales, granularity]);

  // Payment method summary
  const paymentMethodRows = useMemo(() => {
    const map = new Map<string, { method: string; count: number; total: number }>();
    for (const s of filteredSales) {
      const label = formatPaymentMethod(s.paymentMethod);
      const curr = map.get(label) ?? { method: label, count: 0, total: 0 };
      curr.count += 1;
      curr.total += s.totalAmount;
      map.set(label, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filteredSales]);

  // 2. Expense Category Breakdown
  const expenseCategoryRows = useMemo(() => {
    const totalExp = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
    const map = new Map<string, { category: string; count: number; amount: number }>();
    for (const e of filteredExpenses) {
      const curr = map.get(e.categoryName) ?? {
        category: e.categoryName,
        count: 0,
        amount: 0,
      };
      curr.count += 1;
      curr.amount += e.amount;
      map.set(e.categoryName, curr);
    }
    return {
      totalExp,
      rows: Array.from(map.values())
        .map((r) => ({
          ...r,
          share: totalExp > 0 ? (r.amount / totalExp) * 100 : 0,
        }))
        .sort((a, b) => b.amount - a.amount),
    };
  }, [filteredExpenses]);

  // 3. Profit & Loss Summary
  const pnl = useMemo(() => {
    const grossSales = filteredSales.reduce((s, r) => s + r.subtotal, 0);
    const discounts = filteredSales.reduce((s, r) => s + r.discountAmount, 0);
    const netSales = filteredSales.reduce((s, r) => s + r.totalAmount, 0);
    const cogs = filteredSaleItems.reduce((s, it) => s + it.unitCost * it.quantity, 0);
    const grossProfit = netSales - cogs;
    const operatingExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - operatingExpenses;
    const netMarginPct = netSales > 0 ? (netProfit / netSales) * 100 : 0;

    return {
      grossSales,
      discounts,
      netSales,
      cogs,
      grossProfit,
      operatingExpenses,
      netProfit,
      netMarginPct,
    };
  }, [filteredSales, filteredSaleItems, filteredExpenses]);

  // 4. Inventory Valuation
  const valuation = useMemo(() => {
    let totalCost = 0;
    let totalRetail = 0;
    let totalUnits = 0;
    const rows = products
      .map((p) => {
        const costVal = p.stockQuantity * p.purchasePrice;
        const retailVal = p.stockQuantity * p.sellingPrice;
        totalCost += costVal;
        totalRetail += retailVal;
        totalUnits += p.stockQuantity;
        return {
          ...p,
          costVal,
          retailVal,
          potentialProfit: retailVal - costVal,
        };
      })
      .sort((a, b) => b.costVal - a.costVal);

    return { totalCost, totalRetail, totalUnits, expectedMargin: totalRetail - totalCost, rows };
  }, [products]);

  // 5. Best-Selling Products
  const bestSellers = useMemo(() => {
    const map = new Map<
      string,
      { productId: string; name: string; sku: string; units: number; revenue: number; profit: number }
    >();
    for (const item of filteredSaleItems) {
      const curr = map.get(item.productId) ?? {
        productId: item.productId,
        name: item.productName,
        sku: item.sku,
        units: 0,
        revenue: 0,
        profit: 0,
      };
      curr.units += item.quantity;
      curr.revenue += item.lineTotal;
      curr.profit += item.lineTotal - item.unitCost * item.quantity;
      map.set(item.productId, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [filteredSaleItems]);

  const handleExportCurrentCsv = () => {
    if (activeTab === 'sales') {
      exportToCsv(
        `pesapilot-sales-${granularity}.csv`,
        ['Period', 'Transactions', 'Gross Sales', 'Discounts', 'Net Sales'],
        salesPeriodRows.map((r) => [r.period, r.count, r.gross, r.discounts, r.net])
      );
    } else if (activeTab === 'expenses') {
      exportToCsv(
        'pesapilot-expenses-by-category.csv',
        ['Category', 'Entries', 'Amount', 'Share %'],
        expenseCategoryRows.rows.map((r) => [r.category, r.count, r.amount, r.share.toFixed(1)])
      );
    } else if (activeTab === 'pnl') {
      exportToCsv(
        'pesapilot-profit-and-loss.csv',
        ['Line Item', 'Amount'],
        [
          ['Gross Sales', pnl.grossSales],
          ['Discounts', -pnl.discounts],
          ['Net Sales', pnl.netSales],
          ['Cost of Goods Sold (COGS)', -pnl.cogs],
          ['Gross Profit', pnl.grossProfit],
          ['Operating Expenses', -pnl.operatingExpenses],
          ['Net Profit', pnl.netProfit],
        ]
      );
    } else if (activeTab === 'valuation') {
      exportToCsv(
        'pesapilot-inventory-valuation.csv',
        ['Product', 'SKU', 'Category', 'Stock', 'Cost Value', 'Retail Value', 'Potential Profit'],
        valuation.rows.map((r) => [
          r.name,
          r.sku,
          r.categoryName,
          r.stockQuantity,
          r.costVal,
          r.retailVal,
          r.potentialProfit,
        ])
      );
    } else if (activeTab === 'bestsellers') {
      exportToCsv(
        'pesapilot-best-selling-products.csv',
        ['Product', 'SKU', 'Units Sold', 'Revenue', 'Gross Profit'],
        bestSellers.map((r) => [r.name, r.sku, r.units, r.revenue, r.profit])
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <DateRangeControl value={dateFilter} onChange={setDateFilter} />
        <button
          type="button"
          onClick={handleExportCurrentCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 self-start lg:self-auto"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
        {[
          { id: 'sales', label: 'Sales Reports' },
          { id: 'expenses', label: 'Expense Reports' },
          { id: 'pnl', label: 'Profit & Loss' },
          { id: 'valuation', label: 'Inventory Valuation' },
          { id: 'bestsellers', label: 'Best-Selling Products' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as ReportTab)}
            className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. Sales Reports */}
      {activeTab === 'sales' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {(['daily', 'weekly', 'monthly'] as SalesGranularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
                    granularity === g
                      ? 'bg-[#0F2544] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Showing {filteredSales.length} sale(s) · Net Total{' '}
              <span className="font-mono font-semibold text-[#0F2544]">
                {formatCurrency(pnl.netSales, business.currency)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden lg:col-span-2">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="font-display text-sm font-bold text-[#0F2544] capitalize">
                  {granularity} Sales Breakdown
                </h3>
              </div>
              {salesPeriodRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No sales transactions in this date range.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Period</th>
                        <th className="px-4 py-2.5 font-medium text-right">Sales</th>
                        <th className="px-4 py-2.5 font-medium text-right">Gross</th>
                        <th className="px-4 py-2.5 font-medium text-right">Discounts</th>
                        <th className="px-4 py-2.5 font-medium text-right">Net Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {salesPeriodRows.map((row) => (
                        <tr key={row.period} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-medium text-slate-900">{row.period}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                            {row.count}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                            {formatCurrency(row.gross, business.currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700">
                            {formatCurrency(row.discounts, business.currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0F2544]">
                            {formatCurrency(row.net, business.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="font-display text-sm font-bold text-[#0F2544]">
                  By Payment Method
                </h3>
              </div>
              {paymentMethodRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No payments recorded.</div>
              ) : (
                <div className="divide-y divide-slate-100 p-4">
                  {paymentMethodRows.map((pm) => (
                    <div key={pm.method} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <p className="font-medium text-slate-900">{pm.method}</p>
                        <p className="text-[11px] text-slate-500">{pm.count} sale(s)</p>
                      </div>
                      <span className="font-mono font-semibold text-[#0F2544] tabular-nums">
                        {formatCurrency(pm.total, business.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Expense Reports */}
      {activeTab === 'expenses' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="font-display text-sm font-bold text-[#0F2544]">
              Expenses by Category
            </h3>
            <span className="font-mono text-sm font-bold text-[#0F2544] tabular-nums">
              Total: {formatCurrency(expenseCategoryRows.totalExp, business.currency)}
            </span>
          </div>
          {expenseCategoryRows.rows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No expenses recorded in this date range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium text-right">Entries</th>
                    <th className="px-4 py-3 font-medium">Share</th>
                    <th className="px-4 py-3 font-medium text-right">Total Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenseCategoryRows.rows.map((row) => (
                    <tr key={row.category} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">{row.category}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                        {row.count}
                      </td>
                      <td className="px-4 py-3 w-48">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full bg-[#0F2544]"
                              style={{ width: `${Math.min(100, row.share)}%` }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono text-[11px] tabular-nums text-slate-600">
                            {row.share.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatCurrency(row.amount, business.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. Profit & Loss Summary */}
      {activeTab === 'pnl' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden max-w-3xl">
          <div className="border-b border-slate-200 px-6 py-4">
            <h3 className="font-display text-base font-bold text-[#0F2544]">
              Profit & Loss Statement
            </h3>
            <p className="text-xs text-slate-500">
              Computed from actual POS sales, product purchase costs, and recorded expenses
            </p>
          </div>
          <div className="divide-y divide-slate-100 px-6 py-2 text-sm">
            <div className="flex justify-between py-3">
              <span className="text-slate-600">Gross Sales Revenue</span>
              <span className="font-mono font-medium tabular-nums text-slate-900">
                {formatCurrency(pnl.grossSales, business.currency)}
              </span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-slate-600">Less: Sales Discounts</span>
              <span className="font-mono tabular-nums text-amber-700">
                -{formatCurrency(pnl.discounts, business.currency)}
              </span>
            </div>
            <div className="flex justify-between py-3 font-semibold text-[#0F2544]">
              <span>Net Sales Revenue</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(pnl.netSales, business.currency)}
              </span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-slate-600">Less: Cost of Goods Sold (COGS)</span>
              <span className="font-mono tabular-nums text-slate-700">
                -{formatCurrency(pnl.cogs, business.currency)}
              </span>
            </div>
            <div className="flex justify-between py-3 font-semibold text-slate-900">
              <span>Gross Profit</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(pnl.grossProfit, business.currency)}
              </span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-slate-600">Less: Operating Expenses</span>
              <span className="font-mono tabular-nums text-red-600">
                -{formatCurrency(pnl.operatingExpenses, business.currency)}
              </span>
            </div>
            <div className="flex items-center justify-between py-4 text-base font-bold">
              <span className="text-[#0F2544]">
                Net Profit ({pnl.netMarginPct.toFixed(1)}% margin)
              </span>
              <span
                className={`font-mono tabular-nums ${
                  pnl.netProfit >= 0 ? 'text-teal-700' : 'text-red-600'
                }`}
              >
                {formatCurrency(pnl.netProfit, business.currency)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 4. Inventory Valuation */}
      {activeTab === 'valuation' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Cost Valuation</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#0F2544] tabular-nums">
                {formatCurrency(valuation.totalCost, business.currency)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Retail Valuation</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatCurrency(valuation.totalRetail, business.currency)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Expected Gross Margin</p>
              <p className="mt-1 font-mono text-xl font-bold text-teal-700 tabular-nums">
                {formatCurrency(valuation.expectedMargin, business.currency)}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {valuation.rows.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No active inventory items to value.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Product</th>
                      <th className="px-4 py-3 font-medium text-right">Stock</th>
                      <th className="px-4 py-3 font-medium text-right">Cost Value</th>
                      <th className="px-4 py-3 font-medium text-right">Retail Value</th>
                      <th className="px-4 py-3 font-medium text-right">Potential Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {valuation.rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{r.name}</div>
                          <div className="text-[11px] text-slate-400">{r.categoryName}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {r.stockQuantity} {r.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(r.costVal, business.currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                          {formatCurrency(r.retailVal, business.currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-teal-700">
                          {formatCurrency(r.potentialProfit, business.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Best-Selling Products */}
      {activeTab === 'bestsellers' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="font-display text-sm font-bold text-[#0F2544]">
              Best-Selling Products
            </h3>
          </div>
          {bestSellers.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No product sales recorded in this date range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Rank</th>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium text-right">Units Sold</th>
                    <th className="px-4 py-3 font-medium text-right">Revenue</th>
                    <th className="px-4 py-3 font-medium text-right">Gross Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bestSellers.map((row, idx) => (
                    <tr key={row.productId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-500">
                        #{idx + 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{row.name}</div>
                        {row.sku && <div className="font-mono text-[11px] text-slate-400">{row.sku}</div>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {row.units}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0F2544]">
                        {formatCurrency(row.revenue, business.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-teal-700">
                        {formatCurrency(row.profit, business.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
