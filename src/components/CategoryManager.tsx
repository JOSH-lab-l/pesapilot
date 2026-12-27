import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, Check, Edit2, Lock, Plus, Tag, Trash2, X } from 'lucide-react';
import { useToast } from './ToastProvider';
import { db } from '../db/database';
import {
  deleteCategoryOffline,
  evaluateCategoryDeletionEligibility,
  renameCategoryOffline,
  saveCategoryOffline,
  type CategoryDeletionEligibility,
} from '../db/operations';
import { isSupabaseConfigured } from '../lib/supabase';
import { runSyncCycle } from '../services/syncEngine';
import type { Category, Product } from '../types/models';

interface CategoryManagerProps {
  businessId: string;
  categories: Category[];
  products: Product[];
  onViewCategoryProducts: (categoryId: string) => void;
}

export const CategoryManager: React.FC<CategoryManagerProps> = ({
  businessId,
  categories,
  products,
  onViewCategoryProducts,
}) => {
  const { notify } = useToast();
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Include archived/soft-deleted products, expenses, and pending queue items
  // so eligibility reflects all historical and pending references for this business.
  const allBusinessProducts = useLiveQuery(
    () => db.products.where('businessId').equals(businessId).toArray(),
    [businessId],
    products
  );

  const allBusinessExpenses = useLiveQuery(
    () => db.expenses.where('businessId').equals(businessId).toArray(),
    [businessId],
    []
  );

  const pendingQueueItems = useLiveQuery(
    () =>
      db.syncQueue
        .where('businessId')
        .equals(businessId)
        .filter((q) => q.status !== 'synced')
        .toArray(),
    [businessId],
    []
  );

  const eligibilityByCategoryId = useMemo(() => {
    const map = new Map<string, CategoryDeletionEligibility>();
    for (const cat of categories) {
      map.set(
        cat.id,
        evaluateCategoryDeletionEligibility({
          category: cat,
          activeCategoriesOfSameType: categories,
          allProducts: allBusinessProducts,
          allExpenses: allBusinessExpenses,
          pendingQueueItems,
        })
      );
    }
    return map;
  }, [categories, allBusinessProducts, allBusinessExpenses, pendingQueueItems]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError('');
    const trimmed = newName.trim();
    if (!trimmed) {
      setAddError('Please enter a category name.');
      return;
    }

    setAdding(true);
    try {
      const created = await saveCategoryOffline(businessId, trimmed, 'product');
      setNewName('');
      notify('success', 'Category Added', `"${created.name}" is now available.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to add category.';
      setAddError(message);
    } finally {
      setAdding(false);
    }
  };

  const startEditing = (cat: Category) => {
    setEditingId(cat.id);
    setEditingName(cat.name);
    setEditError('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditingName('');
    setEditError('');
  };

  const handleSaveEdit = async (cat: Category) => {
    setEditError('');
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditError('Category name cannot be empty.');
      return;
    }

    if (trimmed === cat.name) {
      cancelEditing();
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await renameCategoryOffline(businessId, cat.id, trimmed);
      cancelEditing();
      notify('success', 'Category Updated', `Renamed "${cat.name}" to "${updated.name}".`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update category.';
      setEditError(message);
    } finally {
      setSavingEdit(false);
    }
  };

  const openDeleteModal = (cat: Category) => {
    setDeleteError('');
    setDeleteTarget(cat);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError('');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteError('');
    setDeleting(true);

    try {
      const { operationId } = await deleteCategoryOffline(businessId, target.id);
      if (editingId === target.id) {
        cancelEditing();
      }

      const canAttemptImmediateCloudSync =
        isSupabaseConfigured && (typeof navigator === 'undefined' || navigator.onLine);

      if (!canAttemptImmediateCloudSync) {
        setDeleteTarget(null);
        notify(
          'info',
          'Category Deleted Locally',
          `"${target.name}" was removed locally and queued for cloud sync.`
        );
        return;
      }

      await runSyncCycle({ manual: false });
      const [queueItem, logEntry] = await Promise.all([
        db.syncQueue.where('operationId').equals(operationId).first(),
        db.syncLogs.where('operationId').equals(operationId).first(),
      ]);

      if (logEntry?.status === 'conflict') {
        const cleanMsg =
          queueItem?.lastError?.replace(/^Category dependency conflict:\s*/i, '') ||
          `Cannot delete "${target.name}" because cloud records still reference it.`;
        setDeleteError(cleanMsg);
        notify('error', 'Deletion Blocked', cleanMsg);
        return;
      }

      setDeleteTarget(null);
      if (queueItem?.status === 'synced' && logEntry?.status === 'success') {
        notify('success', 'Category Deleted', `"${target.name}" has been deleted.`);
      } else {
        notify(
          'info',
          'Category Deleted Locally',
          `"${target.name}" was removed locally and queued for cloud sync.`
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete category.';
      setDeleteError(message);
      notify('error', 'Deletion Blocked', message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Add Category Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#111B2E]">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
            <Tag className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-sm font-bold text-[#0F2544] dark:text-slate-100">
              Add Product Category
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Create categories to organize products across Inventory, POS, and reports.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddCategory} className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-start">
          <div className="flex-1">
            <input
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (addError) setAddError('');
              }}
              placeholder="e.g. Beverages, Electronics, Groceries"
              aria-label="New category name"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-400"
            />
            {addError && (
              <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                {addError}
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={adding}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#16335c] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            {adding ? 'Adding...' : 'Add Category'}
          </button>
        </form>
      </div>

      {/* Category List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111B2E]">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="font-display text-sm font-bold text-[#0F2544] dark:text-slate-100">
            Product Categories
          </h3>
          <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {categories.length} {categories.length === 1 ? 'category' : 'categories'}
          </span>
        </div>

        {categories.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No product categories yet.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Add your first category above to organize your catalog.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {categories.map((cat) => {
              const eligibility = eligibilityByCategoryId.get(cat.id);
              const count = eligibility?.activeProductCount ?? 0;
              const canDelete = Boolean(eligibility?.eligible);
              const isEditing = editingId === cat.id;

              return (
                <li
                  key={cat.id}
                  className="px-4 py-3.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-[#162238]/50"
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          value={editingName}
                          autoFocus
                          onChange={(e) => {
                            setEditingName(e.target.value);
                            if (editError) setEditError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveEdit(cat);
                            } else if (e.key === 'Escape') {
                              cancelEditing();
                            }
                          }}
                          aria-label={`Edit name for ${cat.name}`}
                          className="flex-1 rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-sm text-slate-900 focus:outline-none dark:border-teal-400 dark:bg-[#0B1220] dark:text-slate-100"
                        />
                        <div className="flex items-center gap-1.5 self-end sm:self-auto">
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleSaveEdit(cat)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {savingEdit ? 'Saving...' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={cancelEditing}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            <X className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        </div>
                      </div>
                      {editError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400">
                          {editError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {cat.name}
                          </p>
                          {eligibility?.isProtectedDefault && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              <Lock className="h-2.5 w-2.5" />
                              Default
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {count} {count === 1 ? 'product' : 'products'}
                          {!canDelete && eligibility?.shortLabel && !eligibility.isProtectedDefault && (
                            <span className="text-slate-400 dark:text-slate-500">
                              {' · '}
                              {eligibility.shortLabel}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {count > 0 && (
                          <button
                            type="button"
                            onClick={() => onViewCategoryProducts(cat.id)}
                            className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-teal-500 hover:text-teal-700 sm:inline-flex dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-teal-500 dark:hover:text-teal-300"
                          >
                            View items
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditing(cat)}
                          aria-label={`Edit ${cat.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => openDeleteModal(cat)}
                            aria-label={`Delete ${cat.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-2.5 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-300 dark:hover:bg-red-950/60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Delete</span>
                          </button>
                        ) : (
                          <span
                            title={eligibility?.reason ?? 'Category cannot be deleted'}
                            aria-label={eligibility?.reason ?? 'Category protected'}
                            className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-400 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500"
                          >
                            <Lock className="h-3 w-3" />
                            <span className="hidden md:inline">
                              {eligibility?.shortLabel ?? 'Protected'}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Delete Unused Category Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-category-title"
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-[#111B2E]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                  <Trash2 className="h-4 w-4" />
                </span>
                <h3
                  id="delete-category-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  Delete Category?
                </h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={closeDeleteModal}
                aria-label="Close dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-[#162238] dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
              Delete unused category{' '}
              <strong className="text-slate-900 dark:text-slate-100">{deleteTarget.name}</strong>?
              Products, sales, expenses, and historical records will not be affected.
            </p>

            {deleteError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {deleteError}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={closeDeleteModal}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-[#162238]"
              >
                Cancel
              </button>
              {!deleteError && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {deleting ? 'Deleting...' : 'Delete Category'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
