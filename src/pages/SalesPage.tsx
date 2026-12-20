import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Eye, Search } from 'lucide-react';
import { DateRangeControl } from '../components/DateRangeControl';
import { ReceiptModal } from '../components/ReceiptModal';
import { useToast } from '../components/ToastProvider';
import { db } from '../db/database';
import { markSalePaidOffline } from '../db/operations';
import type {
  BusinessProfile,
  DateRangeFilter,
  PaymentMethod,
  PaymentStatus,
  Sale,
} from '../types/models';
import {
  formatCurrency,
  formatDateTime,
  formatPaymentMethod,
  getDateRangeBounds,
  toLocalDateInputValue,
} from '../utils/formatters';

interface SalesPageProps {
  business: BusinessProfile;
  receiptFooter: string;
}

export const SalesPage: React.FC<SalesPageProps> = ({ business, receiptFooter }) => {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({
    preset: '30d',
    startDate: toLocalDateInputValue(),
    endDate: toLocalDateInputValue(),
  });
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  const sales = useLiveQuery(
    () => db.sales.where('businessId').equals(business.id).reverse().sortBy('createdAt'),
    [business.id],
    []
  );

  const selectedItems = useLiveQuery(
    () => (selectedSale ? db.saleItems.where('saleId').equals(selectedSale.id).toArray() : []),
    [selectedSale?.id],
    []
  );

  const { startMs, endMs } = useMemo(() => getDateRangeBounds(dateFilter), [dateFilter]);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      const ts = new Date(s.createdAt).getTime();
      if (ts < startMs || ts > endMs) return false;
      if (methodFilter !== 'all' && s.paymentMethod !== methodFilter) return false;
      if (statusFilter !== 'all' && s.paymentStatus !== statusFilter) return false;
      if (
        q &&
        !s.receiptNumber.toLowerCase().includes(q) &&
        !s.customerName.toLowerCase().includes(q) &&
        !s.customerPhone.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sales, startMs, endMs, methodFilter, statusFilter, search]);

  const summary = useMemo(() => {
    const totalRevenue = filteredSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalCollected = filteredSales.reduce(
      (sum, s) => sum + Math.min(s.totalAmount, s.amountPaid),
      0
    );
    const outstanding = Math.max(0, totalRevenue - totalCollected);
    const avgOrder = filteredSales.length > 0 ? totalRevenue / filteredSales.length : 0;
    return { totalRevenue, totalCollected, outstanding, avgOrder };
  }, [filteredSales]);

  const handleMarkPaid = async (sale: Sale) => {
    try {
      await markSalePaidOffline(sale.id);
      notify('success', 'Payment Updated', `${sale.receiptNumber} marked as Paid.`);
    } catch (err) {
      notify('error', 'Update Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <DateRangeControl value={dateFilter} onChange={setDateFilter} />
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Sales Volume</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F2544] dark:text-slate-100 tabular-nums">
            {formatCurrency(summary.totalRevenue, business.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cash / Digital Collected</p>
          <p className="mt-1 font-mono text-xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
            {formatCurrency(summary.totalCollected, business.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding Credit</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              summary.outstanding > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {formatCurrency(summary.outstanding, business.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Average Basket</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(summary.avgOrder, business.currency)}
          </p>
        </div>
      </div>

      {/* Table Container */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by receipt #, customer name, or phone..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1220] py-2 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:bg-white dark:focus:bg-[#0B1220] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as typeof methodFilter)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
            >
              <option value="all">All Payment Methods</option>
              <option value="cash">Cash</option>
              <option value="mobile_money">Mobile Money</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="credit">Credit</option>
            </select>

            <select
              aria-label="Filter by payment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="pending">Pending</option>
            </select>
          </div>
        </div>

        {filteredSales.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No sales match your selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Receipt #</th>
                  <th className="px-4 py-3 font-medium">Date & Time</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Payment</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSales.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50/70 dark:hover:bg-[#162238]/60">
                    <td className="px-4 py-3 font-mono font-semibold text-[#0F2544] dark:text-teal-300">
                      {sale.receiptNumber}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-400">
                      {formatDateTime(sale.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{sale.customerName}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {formatPaymentMethod(sale.paymentMethod)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-medium capitalize ${
                          sale.paymentStatus === 'paid'
                            ? 'text-teal-700 dark:text-teal-400'
                            : sale.paymentStatus === 'partial'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {sale.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatCurrency(sale.totalAmount, business.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {sale.paymentStatus !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(sale)}
                            className="inline-flex items-center gap-1 rounded border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 px-2 py-1 text-[11px] font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Mark Paid
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedSale(sale)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#162238]"
                        >
                          <Eye className="h-3 w-3" />
                          Receipt
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSale && (
        <ReceiptModal
          sale={selectedSale}
          items={selectedItems}
          business={business}
          receiptFooter={receiptFooter}
          onClose={() => setSelectedSale(null)}
        />
      )}
    </div>
  );
};
