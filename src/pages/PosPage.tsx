import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { ReceiptModal } from '../components/ReceiptModal';
import { useToast } from '../components/ToastProvider';
import { db } from '../db/database';
import { recordSaleOffline, type RecordedSaleResult } from '../db/operations';
import { evaluateInventoryAlertsForBusiness } from '../services/notificationService';
import type {
  BusinessProfile,
  CartItem,
  DiscountType,
  PaymentMethod,
  PaymentStatus,
  Product,
} from '../types/models';
import { formatCurrency } from '../utils/formatters';

interface PosPageProps {
  business: BusinessProfile;
  cashierName: string;
  receiptFooter: string;
}

const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'mobile_money', label: 'Mobile Money' },
  { id: 'card', label: 'Card' },
  { id: 'bank_transfer', label: 'Bank Transfer' },
  { id: 'credit', label: 'Credit' },
];

export const PosPage: React.FC<PosPageProps> = ({
  business,
  cashierName,
  receiptFooter,
}) => {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountType, setDiscountType] = useState<DiscountType>('fixed');
  const [discountInput, setDiscountInput] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [processing, setProcessing] = useState(false);
  const [completedSale, setCompletedSale] = useState<RecordedSaleResult | null>(null);

  const products = useLiveQuery(
    () =>
      db.products
        .where('businessId')
        .equals(business.id)
        .filter((p) => !p.deletedAt && p.isActive)
        .sortBy('name'),
    [business.id],
    []
  );

  const categories = useLiveQuery(
    async () => {
      const rows = await db.categories
        .where('businessId')
        .equals(business.id)
        .filter((c) => c.type === 'product' && !c.deletedAt)
        .toArray();
      return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    },
    [business.id],
    []
  );

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [categories]);

  const resolveCategoryName = (product: Product): string =>
    (product.categoryId && categoryNameById.get(product.categoryId)) ||
    product.categoryName ||
    'General Merchandise';

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) return false;
      const liveCategoryName =
        (p.categoryId && categoryNameById.get(p.categoryId)) ||
        p.categoryName ||
        'General Merchandise';
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.sku.toLowerCase().includes(q) &&
        !liveCategoryName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [products, categoryNameById, search, selectedCategory]);

  const totals = useMemo(() => {
    const subtotal = cart.reduce((sum, item) => sum + item.product.sellingPrice * item.quantity, 0);
    const rawDisc = Math.max(0, Number(discountInput) || 0);
    const discountAmount =
      discountType === 'percent'
        ? Math.min(subtotal, Math.round((subtotal * Math.min(100, rawDisc)) / 100))
        : Math.min(subtotal, rawDisc);
    const totalAmount = Math.max(0, subtotal - discountAmount);
    const tendered =
      paymentStatus === 'pending'
        ? 0
        : amountPaidInput.trim() === ''
        ? totalAmount
        : Math.max(0, Number(amountPaidInput) || 0);
    const changeGiven = paymentMethod === 'cash' && tendered > totalAmount ? tendered - totalAmount : 0;

    return { subtotal, discountAmount, totalAmount, tendered, changeGiven };
  }, [cart, discountType, discountInput, paymentMethod, paymentStatus, amountPaidInput]);

  const addToCart = (product: Product) => {
    if (product.stockQuantity <= 0) {
      notify('error', 'Out of Stock', `${product.name} has 0 stock available.`);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        if (existing.quantity + 1 > product.stockQuantity) {
          notify(
            'error',
            'Stock Limit Reached',
            `Only ${product.stockQuantity} ${product.unit} of ${product.name} available.`
          );
          return prev;
        }
        return prev.map((c) =>
          c.product.id === product.id ? { ...c, product, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateCartQty = (productId: string, nextQty: number) => {
    setCart((prev) => {
      const item = prev.find((c) => c.product.id === productId);
      if (!item) return prev;
      const freshProduct = products.find((p) => p.id === productId) ?? item.product;
      if (nextQty <= 0) {
        return prev.filter((c) => c.product.id !== productId);
      }
      if (nextQty > freshProduct.stockQuantity) {
        if (freshProduct.stockQuantity <= 0) {
          notify(
            'error',
            'Out of Stock',
            `${freshProduct.name} is no longer available and was removed from the cart.`
          );
          return prev.filter((c) => c.product.id !== productId);
        }
        notify(
          'error',
          'Insufficient Stock',
          `Maximum available for ${freshProduct.name} is ${freshProduct.stockQuantity} ${freshProduct.unit}.`
        );
        return prev.map((c) =>
          c.product.id === productId
            ? { ...c, product: freshProduct, quantity: freshProduct.stockQuantity }
            : c
        );
      }
      return prev.map((c) =>
        c.product.id === productId ? { ...c, product: freshProduct, quantity: nextQty } : c
      );
    });
  };

  const handleConfirmSale = async () => {
    if (cart.length === 0) {
      notify('error', 'Empty Cart', 'Select at least one product to complete a sale.');
      return;
    }

    const unavailableItem = cart.find((item) => {
      const freshProduct = products.find((p) => p.id === item.product.id);
      return !freshProduct || freshProduct.stockQuantity <= 0 || item.quantity > freshProduct.stockQuantity;
    });
    if (unavailableItem) {
      const freshProduct = products.find((p) => p.id === unavailableItem.product.id);
      notify(
        'error',
        'Unavailable Stock',
        freshProduct && freshProduct.stockQuantity <= 0
          ? `${freshProduct.name} is out of stock. Remove it from the cart before completing this sale.`
          : `${unavailableItem.product.name} does not have enough available stock.`
      );
      return;
    }

    if (paymentStatus === 'paid' && totals.tendered < totals.totalAmount) {
      notify(
        'error',
        'Insufficient Payment',
        `Amount paid (${formatCurrency(totals.tendered, business.currency)}) is less than total (${formatCurrency(
          totals.totalAmount,
          business.currency
        )}). Switch status to Partial or Pending if paying later.`
      );
      return;
    }

    setProcessing(true);
    try {
      const result = await recordSaleOffline({
        businessId: business.id,
        items: cart,
        discountType,
        discountValue: Number(discountInput) || 0,
        paymentMethod,
        paymentStatus,
        amountPaid: totals.tendered,
        customerName,
        customerPhone,
        notes,
        cashierName,
      });

      setCart([]);
      setDiscountInput('0');
      setAmountPaidInput('');
      setCustomerName('');
      setCustomerPhone('');
      setNotes('');
      setPaymentMethod('cash');
      setPaymentStatus('paid');
      setCompletedSale(result);
      await evaluateInventoryAlertsForBusiness(business.id);
      notify(
        'success',
        'Sale Recorded',
        `Receipt ${result.sale.receiptNumber} recorded and stock updated.`
      );
    } catch (err) {
      notify('error', 'Checkout Failed', err instanceof Error ? err.message : 'Unable to process sale.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Left: Product Selection */}
      <div className="space-y-4 lg:col-span-7 xl:col-span-8">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, SKU, or category..."
              aria-label="Search products by name, SKU, or category"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1220] py-2.5 pl-9 pr-8 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:bg-white dark:focus:bg-[#0B1220] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-[#0F2544] dark:bg-teal-600 text-white'
                  : 'bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              All Items
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategory(c.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedCategory === c.id
                    ? 'bg-[#0F2544] dark:bg-teal-600 text-white'
                    : 'bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No products available matching your search. Add products in Inventory first.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((product) => {
              const outOfStock = product.stockQuantity <= 0;
              const lowStock = !outOfStock && product.stockQuantity <= product.lowStockAlert;
              const inCartQty = cart.find((c) => c.product.id === product.id)?.quantity ?? 0;

              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={outOfStock}
                  aria-disabled={outOfStock}
                  onClick={() => addToCart(product)}
                  className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                    outOfStock
                      ? 'cursor-not-allowed border-dashed border-slate-300 bg-slate-50/90 opacity-75 dark:border-slate-700/80 dark:bg-[#0D1526]/80'
                      : inCartQty > 0
                      ? 'border-teal-600 bg-teal-50/40 hover:bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/30 dark:hover:bg-teal-950/45'
                      : 'border-slate-200 bg-white hover:border-teal-500 hover:bg-slate-50/50 dark:border-slate-800 dark:bg-[#111B2E] dark:hover:border-teal-500 dark:hover:bg-[#162238]/70'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {resolveCategoryName(product)}
                      </span>
                      {inCartQty > 0 && !outOfStock && (
                        <span className="font-mono text-xs font-semibold text-teal-700 tabular-nums dark:text-teal-400">
                          {inCartQty} in cart
                        </span>
                      )}
                    </div>
                    <h3
                      className={`mt-1 font-display text-sm font-semibold line-clamp-2 ${
                        outOfStock
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {product.name}
                    </h3>
                    {product.sku && (
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        {product.sku}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <span
                      className={`font-mono text-sm font-bold tabular-nums ${
                        outOfStock
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-[#0F2544] dark:text-slate-100'
                      }`}
                    >
                      {formatCurrency(product.sellingPrice, business.currency)}
                    </span>
                    {outOfStock ? (
                      <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900/60">
                        Out of stock
                      </span>
                    ) : lowStock ? (
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800 tabular-nums ring-1 ring-inset ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900/60">
                        Low · {product.stockQuantity} {product.unit}
                      </span>
                    ) : (
                      <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {product.stockQuantity} {product.unit}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Cart & Checkout Panel */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-[#0F2544] dark:text-teal-400" />
            <h2 className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">Current Sale</h2>
          </div>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
            >
              Clear Cart
            </button>
          )}
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 px-5">
          {cart.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 dark:text-slate-500">
              Tap products on the left to add items to this sale.
            </div>
          ) : (
            cart.map((item) => (
              <div key={item.product.id} className="py-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{item.product.name}</p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatCurrency(item.product.sellingPrice, business.currency)} / {item.product.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.product.id, 0)}
                    aria-label={`Remove ${item.product.name}`}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1220]">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.product.id, item.quantity - 1)}
                      aria-label="Decrease quantity"
                      className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-l-lg"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="number"
                      min="1"
                      max={item.product.stockQuantity}
                      value={item.quantity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) updateCartQty(item.product.id, val);
                      }}
                      className="w-12 bg-transparent text-center font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.product.id, item.quantity + 1)}
                      aria-label="Increase quantity"
                      className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-r-lg"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(item.product.sellingPrice * item.quantity, business.currency)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E1729] p-5 space-y-4">
          {/* Discount */}
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Discount Type</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              >
                <option value="fixed">{business.currency}</option>
                <option value="percent">%</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Discount Value</label>
              <input
                type="number"
                min="0"
                step="any"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Payment Method & Status */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  const m = e.target.value as PaymentMethod;
                  setPaymentMethod(m);
                  if (m === 'credit') setPaymentStatus('pending');
                  else if (paymentStatus === 'pending') setPaymentStatus('paid');
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Payment Status</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              >
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="pending">Pending</option>
              </select>
            </div>
          </div>

          {paymentStatus !== 'pending' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Amount Received ({business.currency})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder={String(totals.totalAmount)}
                value={amountPaidInput}
                onChange={(e) => setAmountPaidInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name (optional)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
            />
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
            />
          </div>

          {/* Totals Summary */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(totals.subtotal, business.currency)}
              </span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-teal-700 dark:text-teal-400">
                <span>Discount</span>
                <span className="font-mono tabular-nums">
                  -{formatCurrency(totals.discountAmount, business.currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-[#0F2544] dark:text-slate-100">
              <span>Total</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(totals.totalAmount, business.currency)}
              </span>
            </div>
            {totals.changeGiven > 0 && (
              <div className="flex justify-between text-xs font-medium text-teal-700 dark:text-teal-400">
                <span>Change to Customer</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(totals.changeGiven, business.currency)}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={processing || cart.length === 0}
            onClick={handleConfirmSale}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D9488] dark:bg-teal-600 py-3 text-sm font-semibold text-white hover:bg-teal-700 dark:hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
          >
            <CheckCircle2 className="h-4 w-4" />
            {processing ? 'Processing Sale...' : 'Confirm Sale & Print Receipt'}
          </button>
        </div>
      </div>

      {completedSale && (
        <ReceiptModal
          sale={completedSale.sale}
          items={completedSale.items}
          business={business}
          receiptFooter={receiptFooter}
          onClose={() => setCompletedSale(null)}
        />
      )}
    </div>
  );
};
