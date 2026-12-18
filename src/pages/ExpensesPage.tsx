import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { DateRangeControl } from '../components/DateRangeControl';
import { useToast } from '../components/ToastProvider';
import { db } from '../db/database';
import {
  deleteExpenseOffline,
  saveCategoryOffline,
  saveExpenseOffline,
} from '../db/operations';
import type {
  BusinessProfile,
  DateRangeFilter,
  Expense,
  PaymentMethod,
} from '../types/models';
import {
  formatCurrency,
  formatDateOnly,
  formatPaymentMethod,
  getDateRangeBounds,
  toLocalDateInputValue,
} from '../utils/formatters';

interface ExpensesPageProps {
  business: BusinessProfile;
  actorName: string;
}

export const ExpensesPage: React.FC<ExpensesPageProps> = ({ business, actorName }) => {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({
    preset: '30d',
    startDate: toLocalDateInputValue(),
    endDate: toLocalDateInputValue(),
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(toLocalDateInputValue());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [vendor, setVendor] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const expenses = useLiveQuery(
    () =>
      db.expenses
        .where('businessId')
        .equals(business.id)
        .filter((e) => !e.deletedAt)
        .reverse()
        .sortBy('expenseDate'),
    [business.id],
    []
  );

  const categories = useLiveQuery(
    () =>
      db.categories
        .where('businessId')
        .equals(business.id)
        .filter((c) => c.type === 'expense' && !c.deletedAt)
        .sortBy('name'),
    [business.id],
    []
  );

  const { startMs, endMs } = useMemo(() => getDateRangeBounds(dateFilter), [dateFilter]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      const ts = new Date(`${e.expenseDate}T12:00:00`).getTime();
      if (ts < startMs || ts > endMs) return false;
      if (categoryFilter !== 'all' && e.categoryId !== categoryFilter) return false;
      if (
        q &&
        !e.title.toLowerCase().includes(q) &&
        !e.vendor.toLowerCase().includes(q) &&
        !e.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, startMs, endMs, categoryFilter, search]);

  const totalFiltered = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses]
  );

  const openAddModal = () => {
    setEditingExpense(null);
    setTitle('');
    setCategoryId(categories[0]?.id ?? '');
    setNewCategory('');
    setAmount('');
    setExpenseDate(toLocalDateInputValue());
    setPaymentMethod('cash');
    setVendor('');
    setReceiptRef('');
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (exp: Expense) => {
    setEditingExpense(exp);
    setTitle(exp.title);
    setCategoryId(exp.categoryId || categories[0]?.id || '');
    setNewCategory('');
    setAmount(String(exp.amount));
    setExpenseDate(exp.expenseDate);
    setPaymentMethod(exp.paymentMethod);
    setVendor(exp.vendor);
    setReceiptRef(exp.receiptRef);
    setDescription(exp.description);
    setModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!title.trim()) {
      notify('error', 'Missing Title', 'Enter an expense title.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      notify('error', 'Invalid Amount', 'Expense amount must be greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      let resolvedCatId = categoryId;
      let resolvedCatName =
        categories.find((c) => c.id === resolvedCatId)?.name ?? 'Other Expenses';

      if (newCategory.trim()) {
        const created = await saveCategoryOffline(business.id, newCategory.trim(), 'expense');
        resolvedCatId = created.id;
        resolvedCatName = created.name;
      }

      await saveExpenseOffline({
        id: editingExpense?.id,
        businessId: business.id,
        title,
        categoryId: resolvedCatId,
        categoryName: resolvedCatName,
        amount: numericAmount,
        expenseDate,
        paymentMethod,
        vendor,
        description,
        receiptRef,
        actorName,
      });

      notify(
        'success',
        editingExpense ? 'Expense Updated' : 'Expense Recorded',
        `${title.trim()} saved offline and queued for sync.`
      );
      setModalOpen(false);
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteTarget) return;
    try {
      await deleteExpenseOffline(business.id, deleteTarget.id);
      notify('success', 'Expense Deleted', `${deleteTarget.title} was removed.`);
      setDeleteTarget(null);
    } catch (err) {
      notify('error', 'Delete Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <DateRangeControl value={dateFilter} onChange={setDateFilter} />
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] self-start lg:self-auto"
        >
          <Plus className="h-4 w-4" />
          Record Expense
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Filtered Expenses</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F2544] tabular-nums">
            {formatCurrency(totalFiltered, business.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Expense Entries</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {filteredExpenses.length}
          </p>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expenses by title, vendor, or notes..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by expense category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">All Expense Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No expenses recorded for this period.</p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c]"
            >
              <Plus className="h-4 w-4" />
              Record First Expense
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Expense</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Sync</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      {formatDateOnly(exp.expenseDate)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{exp.title}</div>
                      {(exp.vendor || exp.description) && (
                        <div className="text-[11px] text-slate-500 truncate max-w-xs">
                          {[exp.vendor, exp.description].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{exp.categoryName}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatPaymentMethod(exp.paymentMethod)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          exp.syncStatus === 'synced'
                            ? 'text-teal-700'
                            : exp.syncStatus === 'failed'
                            ? 'text-red-600'
                            : 'text-amber-700'
                        }
                      >
                        {exp.syncStatus === 'synced'
                          ? 'Synced'
                          : exp.syncStatus === 'failed'
                          ? 'Failed'
                          : 'Pending'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(exp.amount, business.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          title="Edit expense"
                          className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
                          title="Delete expense"
                          className="rounded p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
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

      {/* Add/Edit Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-[#0F2544]">
                {editingExpense ? 'Edit Expense' : 'Record Business Expense'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Expense Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Monthly Shop Rent, Electricity Bill"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Or New Category
                  </label>
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Optional new category"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Amount ({business.currency}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Date *</label>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Paid Via</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    <option value="cash">Cash</option>
                    <option value="mobile_money">Mobile Money</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="card">Card</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Vendor / Payee</label>
                  <input
                    type="text"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="Optional supplier or payee"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Receipt / Ref #</label>
                  <input
                    type="text"
                    value={receiptRef}
                    onChange={(e) => setReceiptRef(e.target.value)}
                    placeholder="Optional reference"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Description / Notes</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional details about this expense"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] px-5 py-2 text-xs font-semibold text-white hover:bg-[#16335c] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : editingExpense ? 'Save Changes' : 'Record Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Delete Expense?</h3>
            <p className="mt-2 text-sm text-slate-600">
              Delete <strong>{deleteTarget.title}</strong> ({formatCurrency(deleteTarget.amount, business.currency)})?
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteExpense}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
