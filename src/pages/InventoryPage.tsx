import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Edit2,
  History,
  Package,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { CategoryManager } from '../components/CategoryManager';
import { useToast } from '../components/ToastProvider';
import { db, loadStarterProducts } from '../db/database';
import {
  adjustStockOffline,
  deleteProductOffline,
  saveCategoryOffline,
  saveProductOffline,
} from '../db/operations';
import { evaluateInventoryAlertsForBusiness } from '../services/notificationService';
import type {
  BusinessProfile,
  InventoryMovementType,
  NavigationTarget,
  Product,
} from '../types/models';
import { formatCurrency, formatDateTime } from '../utils/formatters';

interface InventoryPageProps {
  business: BusinessProfile;
  actorName: string;
  focusedTarget?: NavigationTarget | null;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({
  business,
  actorName,
  focusedTarget,
}) => {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<'catalog' | 'categories' | 'movements'>('catalog');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'low' | 'out'>('all');

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [stockModalProduct, setStockModalProduct] = useState<Product | null>(null);
  const [stockMode, setStockMode] = useState<'restock' | 'reduce'>('restock');
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);
  const handledNonceRef = useRef<number | null>(null);

  // Product form state
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formNewCategory, setFormNewCategory] = useState('');
  const [formUnit, setFormUnit] = useState('pcs');
  const [formPurchasePrice, setFormPurchasePrice] = useState('');
  const [formSellingPrice, setFormSellingPrice] = useState('');
  const [formStockQty, setFormStockQty] = useState('');
  const [formLowStockAlert, setFormLowStockAlert] = useState('5');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Stock adjustment form state
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustType, setAdjustType] = useState<InventoryMovementType>('restock');

  const products = useLiveQuery(
    () =>
      db.products
        .where('businessId')
        .equals(business.id)
        .filter((p) => !p.deletedAt)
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
    for (const cat of categories) {
      map.set(cat.id, cat.name);
    }
    return map;
  }, [categories]);

  const resolveCategoryName = (product: Product): string =>
    (product.categoryId && categoryNameById.get(product.categoryId)) ||
    product.categoryName ||
    'General Merchandise';

  useEffect(() => {
    setCategoryFilter('all');
    setSearch('');
  }, [business.id]);

  useEffect(() => {
    if (
      categoryFilter !== 'all' &&
      categories.length > 0 &&
      !categories.some((c) => c.id === categoryFilter)
    ) {
      setCategoryFilter('all');
    }
  }, [categories, categoryFilter]);

  const movements = useLiveQuery(
    () =>
      db.inventoryMovements
        .where('businessId')
        .equals(business.id)
        .reverse()
        .sortBy('createdAt'),
    [business.id],
    []
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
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
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) {
        return false;
      }
      if (stockFilter === 'out' && p.stockQuantity > 0) return false;
      if (stockFilter === 'low' && (p.stockQuantity === 0 || p.stockQuantity > p.lowStockAlert)) {
        return false;
      }
      if (stockFilter === 'in_stock' && p.stockQuantity <= p.lowStockAlert) return false;
      return true;
    });
  }, [products, categoryNameById, search, categoryFilter, stockFilter]);

  const summary = useMemo(() => {
    let totalUnits = 0;
    let costValue = 0;
    let retailValue = 0;
    let lowCount = 0;
    for (const p of products) {
      totalUnits += p.stockQuantity;
      costValue += p.stockQuantity * p.purchasePrice;
      retailValue += p.stockQuantity * p.sellingPrice;
      if (p.stockQuantity <= p.lowStockAlert) lowCount++;
    }
    return { totalUnits, costValue, retailValue, lowCount };
  }, [products]);

  const openAddModal = () => {
    setEditingProduct(null);
    setFormName('');
    setFormSku('');
    setFormCategoryId(categories[0]?.id ?? '');
    setFormNewCategory('');
    setFormUnit('pcs');
    setFormPurchasePrice('');
    setFormSellingPrice('');
    setFormStockQty('0');
    setFormLowStockAlert(String(business.defaultLowStockThreshold || 5));
    setFormError('');
    setProductModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setFormName(product.name);
    setFormSku(product.sku);
    setFormCategoryId(product.categoryId || categories[0]?.id || '');
    setFormNewCategory('');
    setFormUnit(product.unit);
    setFormPurchasePrice(String(product.purchasePrice));
    setFormSellingPrice(String(product.sellingPrice));
    setFormStockQty(String(product.stockQuantity));
    setFormLowStockAlert(String(product.lowStockAlert));
    setFormError('');
    setProductModalOpen(true);
  };

  const openStockModal = (product: Product, mode: 'restock' | 'reduce') => {
    setStockModalProduct(product);
    setStockMode(mode);
    setAdjustType(mode === 'restock' ? 'restock' : 'adjustment');
    setAdjustQty('1');
    setAdjustReason(mode === 'restock' ? 'Supplier restock' : 'Stock count reduction');
  };

  useEffect(() => {
    if (!focusedTarget || focusedTarget.page !== 'inventory') return;
    if (handledNonceRef.current === focusedTarget.nonce) return;

    if (focusedTarget.stockFilter && !focusedTarget.productId) {
      handledNonceRef.current = focusedTarget.nonce;
      setActiveTab('catalog');
      setStockFilter(focusedTarget.stockFilter);
      return;
    }

    if (!focusedTarget.productId || products.length === 0) return;

    const match = products.find((p) => p.id === focusedTarget.productId);
    if (!match) return;

    handledNonceRef.current = focusedTarget.nonce;
    setActiveTab('catalog');
    setCategoryFilter('all');
    setStockFilter('all');
    setSearch('');
    setHighlightedProductId(match.id);

    if (focusedTarget.mode === 'restock') {
      openStockModal(match, 'restock');
    }

    const timer = setTimeout(() => {
      setHighlightedProductId((curr) => (curr === match.id ? null : curr));
    }, 3500);
    return () => clearTimeout(timer);
  }, [focusedTarget, products]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const purchasePrice = Number(formPurchasePrice);
    const sellingPrice = Number(formSellingPrice);
    const stockQuantity = Number(formStockQty);
    const lowStockAlert = Number(formLowStockAlert);

    if (!formName.trim()) {
      setFormError('Please enter a product name.');
      return;
    }
    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
      setFormError('Please enter a valid purchase price (0 or greater).');
      return;
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      setFormError('Please enter a valid selling price (0 or greater).');
      return;
    }
    if (!Number.isFinite(stockQuantity) || stockQuantity < 0) {
      setFormError('Stock quantity cannot be negative.');
      return;
    }

    setSubmitting(true);
    try {
      let categoryId = formCategoryId;
      let categoryName = categories.find((c) => c.id === categoryId)?.name ?? 'General Merchandise';

      if (formNewCategory.trim()) {
        const created = await saveCategoryOffline(business.id, formNewCategory.trim(), 'product');
        categoryId = created.id;
        categoryName = created.name;
      }

      await saveProductOffline({
        id: editingProduct?.id,
        businessId: business.id,
        sku: formSku,
        name: formName,
        categoryId,
        categoryName,
        unit: formUnit,
        purchasePrice,
        sellingPrice,
        stockQuantity,
        lowStockAlert: Number.isFinite(lowStockAlert) ? Math.max(0, lowStockAlert) : 5,
        actorName,
      });

      await evaluateInventoryAlertsForBusiness(business.id);

      notify(
        'success',
        editingProduct ? 'Product Updated' : 'Product Added',
        `${formName.trim()} has been saved.`
      );
      setProductModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModalProduct) return;
    const qty = Number(adjustQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      notify('error', 'Invalid Quantity', 'Enter a quantity greater than zero.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await adjustStockOffline({
        businessId: business.id,
        productId: stockModalProduct.id,
        type: adjustType,
        quantityChange: qty,
        reason: adjustReason,
        actorName,
      });
      await evaluateInventoryAlertsForBusiness(business.id);
      notify(
        'success',
        stockMode === 'restock' ? 'Stock Added' : 'Stock Reduced',
        `${updated.name} is now at ${updated.stockQuantity} ${updated.unit}.`
      );
      setStockModalProduct(null);
    } catch (err) {
      notify('error', 'Stock Adjustment Failed', err instanceof Error ? err.message : 'Error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProductOffline(business.id, deleteTarget.id);
      notify('success', 'Product Removed', `${deleteTarget.name} was deleted.`);
      setDeleteTarget(null);
    } catch (err) {
      notify('error', 'Delete Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Products</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F2544] dark:text-slate-100 tabular-nums">
            {products.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Stock Units</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {summary.totalUnits}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Stock Cost Value</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(summary.costValue, business.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Low / Out of Stock</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              summary.lowCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-teal-700 dark:text-teal-400'
            }`}
          >
            {summary.lowCount}
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0E1729] p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'catalog'
                ? 'bg-white dark:bg-[#162238] text-[#0F2544] dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            Product Catalog
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'categories'
                ? 'bg-white dark:bg-[#162238] text-[#0F2544] dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            Categories ({categories.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('movements')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'movements'
                ? 'bg-white dark:bg-[#162238] text-[#0F2544] dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Stock Movements ({movements.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {products.length === 0 && (
            <button
              type="button"
              onClick={async () => {
                const count = await loadStarterProducts(business.id);
                if (count > 0) {
                  await evaluateInventoryAlertsForBusiness(business.id);
                  notify('success', 'Starter Products Added', `Loaded ${count} products.`);
                }
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111B2E] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#162238]"
            >
              Load Starter Products
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </button>
        </div>
      </div>

      {activeTab === 'catalog' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] overflow-hidden">
          {/* Search and Filter Controls */}
          <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-4 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, SKU, or category..."
                aria-label="Search inventory by product name, SKU, or category"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1220] py-2 pl-9 pr-8 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:bg-white dark:focus:bg-[#0B1220] focus:outline-none"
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

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by stock status"
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value as typeof stockFilter)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
              >
                <option value="all">All Stock Levels</option>
                <option value="in_stock">Healthy Stock</option>
                <option value="low">Low Stock</option>
                <option value="out">Out of Stock</option>
              </select>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {products.length === 0
                  ? 'No products in your inventory yet.'
                  : 'No products match your search or filters.'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {products.length === 0
                  ? 'Add your first product or load starter items to begin tracking stock.'
                  : 'Try clearing your search term or selecting All Categories.'}
              </p>
              {products.length === 0 ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] dark:hover:bg-teal-500"
                >
                  <Plus className="h-4 w-4" />
                  Add First Product
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setCategoryFilter('all');
                    setStockFilter('all');
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium text-right">Purchase</th>
                    <th className="px-4 py-3 font-medium text-right">Selling</th>
                    <th className="px-4 py-3 font-medium text-right">Stock</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.map((p) => {
                    const isOut = p.stockQuantity <= 0;
                    const isLow = !isOut && p.stockQuantity <= p.lowStockAlert;
                    const isHighlighted = highlightedProductId === p.id;
                    return (
                      <tr
                        key={p.id}
                        className={`transition-colors ${
                          isHighlighted
                            ? 'bg-teal-50/90 dark:bg-teal-950/45'
                            : 'hover:bg-slate-50/70 dark:hover:bg-[#162238]/60'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{p.name}</div>
                          <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            {p.sku || 'No SKU'} · {p.unit}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                          {resolveCategoryName(p)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatCurrency(p.purchasePrice, business.currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {formatCurrency(p.sellingPrice, business.currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {p.stockQuantity} {p.unit}
                        </td>
                        <td className="px-4 py-3">
                          {isOut ? (
                            <span className="font-medium text-red-600 dark:text-red-400">Out of stock</span>
                          ) : isLow ? (
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              Low stock (≤{p.lowStockAlert})
                            </span>
                          ) : (
                            <span className="font-medium text-teal-700 dark:text-teal-400">In stock</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              title="Add stock"
                              onClick={() => openStockModal(p, 'restock')}
                              className="rounded p-1.5 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                            >
                              <ArrowUpCircle className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Reduce stock"
                              onClick={() => openStockModal(p, 'reduce')}
                              className="rounded p-1.5 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <ArrowDownCircle className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Edit product"
                              onClick={() => openEditModal(p)}
                              className="rounded p-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#162238] hover:text-slate-900 dark:hover:text-slate-100"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Delete product"
                              onClick={() => setDeleteTarget(p)}
                              className="rounded p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === 'categories' ? (
        <CategoryManager
          businessId={business.id}
          categories={categories}
          products={products}
          onViewCategoryProducts={(categoryId) => {
            setCategoryFilter(categoryId);
            setStockFilter('all');
            setSearch('');
            setActiveTab('catalog');
          }}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] overflow-hidden">
          {movements.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No stock movements recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium text-right">Change</th>
                    <th className="px-4 py-3 font-medium text-right">Balance</th>
                    <th className="px-4 py-3 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {movements.slice(0, 100).map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-[#162238]/60">
                      <td className="px-4 py-3 tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDateTime(m.createdAt)}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{m.productName}</td>
                      <td className="px-4 py-3 capitalize text-slate-600 dark:text-slate-400">{m.type}</td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          m.quantityDelta >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {m.newStock}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{m.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111B2E] shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4">
              <h3 className="text-base font-semibold text-[#0F2544] dark:text-slate-100">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#162238] hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="overflow-y-auto p-6 space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Mineral Water 500ml"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">SKU / Code</label>
                  <input
                    type="text"
                    value={formSku}
                    onChange={(e) => setFormSku(e.target.value)}
                    placeholder="e.g. BEV-500"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Category</label>
                  <select
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Or Create New Category
                  </label>
                  <input
                    type="text"
                    value={formNewCategory}
                    onChange={(e) => setFormNewCategory(e.target.value)}
                    placeholder="Optional new category"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Purchase Price ({business.currency}) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={formPurchasePrice}
                    onChange={(e) => setFormPurchasePrice(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Selling Price ({business.currency}) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={formSellingPrice}
                    onChange={(e) => setFormSellingPrice(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Unit</label>
                  <input
                    type="text"
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    placeholder="pcs, kg, bottle"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {editingProduct ? 'Current Stock Quantity' : 'Opening Stock Quantity'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={formStockQty}
                    onChange={(e) => setFormStockQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Low-Stock Alert Threshold
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={formLowStockAlert}
                    onChange={(e) => setFormLowStockAlert(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#162238]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2544] dark:bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-[#16335c] dark:hover:bg-teal-500 disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : editingProduct ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {stockModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111B2E] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-[#0F2544] dark:text-slate-100">
                  {stockMode === 'restock' ? 'Record Stock Addition' : 'Record Stock Reduction'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {stockModalProduct.name} · Current stock: {stockModalProduct.stockQuantity}{' '}
                  {stockModalProduct.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockModalProduct(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#162238] hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAdjustStock} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Movement Type</label>
                <select
                  value={adjustType}
                  onChange={(e) => setAdjustType(e.target.value as InventoryMovementType)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                >
                  {stockMode === 'restock' ? (
                    <>
                      <option value="restock">Stock Addition (Restock)</option>
                      <option value="return">Customer Return</option>
                    </>
                  ) : (
                    <>
                      <option value="adjustment">Stock Count Reduction</option>
                      <option value="damage">Damaged / Expired Goods</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Quantity ({stockModalProduct.unit}) *
                </label>
                <input
                  type="number"
                  min="1"
                  max={stockMode === 'reduce' ? stockModalProduct.stockQuantity : undefined}
                  step="any"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Reason / Note</label>
                <input
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Enter reason for stock change"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setStockModalProduct(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#162238]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`rounded-lg px-5 py-2 text-xs font-semibold text-white disabled:opacity-60 ${
                    stockMode === 'restock'
                      ? 'bg-[#0D9488] dark:bg-teal-600 hover:bg-teal-700 dark:hover:bg-teal-500'
                      : 'bg-[#0F2544] dark:bg-slate-700 hover:bg-[#16335c] dark:hover:bg-slate-600'
                  }`}
                >
                  {submitting
                    ? 'Updating...'
                    : stockMode === 'restock'
                    ? 'Add Stock'
                    : 'Reduce Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111B2E] p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Delete Product?</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Remove <strong className="text-slate-900 dark:text-slate-100">{deleteTarget.name}</strong> from your active catalog? Existing sales receipts
              will remain intact.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#162238]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteProduct}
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
