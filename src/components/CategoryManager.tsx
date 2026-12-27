import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Edit2, Plus, Tag, X } from 'lucide-react';
import { useToast } from './ToastProvider';
import { renameCategoryOffline, saveCategoryOffline } from '../db/operations';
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

  const productCountByCategoryId = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      if (!p.categoryId) continue;
      map.set(p.categoryId, (map.get(p.categoryId) ?? 0) + 1);
    }
    return map;
  }, [products]);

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
              const count = productCountByCategoryId.get(cat.id) ?? 0;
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
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {cat.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {count} {count === 1 ? 'product' : 'products'}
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
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
