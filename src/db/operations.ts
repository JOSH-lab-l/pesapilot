import { db } from './database';
import type {
  AppPreferences,
  BusinessProfile,
  CartItem,
  Category,
  DiscountType,
  Expense,
  InventoryMovement,
  InventoryMovementType,
  PaymentMethod,
  PaymentStatus,
  Product,
  Sale,
  SaleItem,
  SyncQueueItem,
  UserProfile,
} from '../types/models';
import { generateId, generateReceiptNumber } from '../utils/formatters';

export interface SaveProductInput {
  id?: string;
  businessId: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
  stockQuantity: number;
  lowStockAlert: number;
  actorName: string;
}

export async function saveProductOffline(input: SaveProductInput): Promise<Product> {
  if (!input.name.trim()) {
    throw new Error('Product name is required.');
  }
  if (input.purchasePrice < 0 || input.sellingPrice < 0) {
    throw new Error('Prices cannot be negative.');
  }
  if (input.stockQuantity < 0) {
    throw new Error('Stock quantity cannot be negative.');
  }
  if (input.lowStockAlert < 0) {
    throw new Error('Low-stock alert threshold cannot be negative.');
  }

  const now = new Date().toISOString();
  const isNew = !input.id;
  const productId = input.id ?? generateId();

  return db.transaction('rw', [db.categories, db.products, db.inventoryMovements, db.syncQueue], async () => {
    if (input.categoryId) {
      const cat = await db.categories.get(input.categoryId);
      if (cat && (cat.deletedAt || cat.businessId !== input.businessId)) {
        throw new Error('Selected category is no longer available. Please choose another category.');
      }
    }

    const existing = isNew ? undefined : await db.products.get(productId);
    const previousStock = existing ? existing.stockQuantity : 0;

    const product: Product = {
      id: productId,
      businessId: input.businessId,
      sku: input.sku.trim(),
      name: input.name.trim(),
      categoryId: input.categoryId,
      categoryName: input.categoryName || 'General Merchandise',
      unit: input.unit.trim() || 'pcs',
      purchasePrice: Number(input.purchasePrice),
      sellingPrice: Number(input.sellingPrice),
      stockQuantity: Number(input.stockQuantity),
      lowStockAlert: Number(input.lowStockAlert),
      isActive: true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'pending',
    };

    await db.products.put(product);

    let movement: InventoryMovement | undefined;
    const stockDiff = product.stockQuantity - previousStock;
    if (isNew && product.stockQuantity > 0) {
      movement = {
        id: generateId(),
        businessId: input.businessId,
        productId,
        productName: product.name,
        type: 'initial',
        quantityDelta: product.stockQuantity,
        previousStock: 0,
        newStock: product.stockQuantity,
        unitCost: product.purchasePrice,
        reason: 'Opening stock',
        referenceId: null,
        createdBy: input.actorName,
        createdAt: now,
        syncStatus: 'pending',
      };
      await db.inventoryMovements.put(movement);
    } else if (!isNew && stockDiff !== 0) {
      movement = {
        id: generateId(),
        businessId: input.businessId,
        productId,
        productName: product.name,
        type: stockDiff > 0 ? 'restock' : 'adjustment',
        quantityDelta: stockDiff,
        previousStock,
        newStock: product.stockQuantity,
        unitCost: product.purchasePrice,
        reason: 'Direct product stock edit',
        referenceId: null,
        createdBy: input.actorName,
        createdAt: now,
        syncStatus: 'pending',
      };
      await db.inventoryMovements.put(movement);
    }

    await db.syncQueue.add({
      operationId: generateId(),
      businessId: input.businessId,
      entityType: 'product',
      entityId: productId,
      action: 'upsert',
      payload: { product, movement },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });

    return product;
  });
}

export async function adjustStockOffline(params: {
  businessId: string;
  productId: string;
  type: InventoryMovementType;
  quantityChange: number;
  unitCost?: number;
  reason: string;
  actorName: string;
}): Promise<Product> {
  if (!Number.isFinite(params.quantityChange) || params.quantityChange === 0) {
    throw new Error('Stock change quantity must be greater than zero.');
  }

  const now = new Date().toISOString();

  return db.transaction('rw', [db.products, db.inventoryMovements, db.syncQueue], async () => {
    const product = await db.products.get(params.productId);
    if (!product || product.deletedAt) {
      throw new Error('Product not found.');
    }

    const signedDelta =
      params.type === 'restock' || params.type === 'return'
        ? Math.abs(params.quantityChange)
        : -Math.abs(params.quantityChange);

    const newStock = product.stockQuantity + signedDelta;
    if (newStock < 0) {
      throw new Error(
        `Cannot reduce ${product.name} below 0. Available stock is ${product.stockQuantity} ${product.unit}.`
      );
    }

    const updatedProduct: Product = {
      ...product,
      stockQuantity: newStock,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await db.products.put(updatedProduct);

    const movement: InventoryMovement = {
      id: generateId(),
      businessId: params.businessId,
      productId: product.id,
      productName: product.name,
      type: params.type,
      quantityDelta: signedDelta,
      previousStock: product.stockQuantity,
      newStock,
      unitCost: params.unitCost ?? product.purchasePrice,
      reason: params.reason.trim() || (signedDelta > 0 ? 'Stock addition' : 'Stock reduction'),
      referenceId: null,
      createdBy: params.actorName,
      createdAt: now,
      syncStatus: 'pending',
    };
    await db.inventoryMovements.put(movement);

    await db.syncQueue.add({
      operationId: generateId(),
      businessId: params.businessId,
      entityType: 'inventory_movement',
      entityId: movement.id,
      action: 'adjust_stock',
      payload: {
        productId: product.id,
        quantityDelta: signedDelta,
        movement,
      },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });

    return updatedProduct;
  });
}

export async function deleteProductOffline(businessId: string, productId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction('rw', [db.products, db.syncQueue], async () => {
    const existing = await db.products.get(productId);
    if (!existing) return;

    await db.products.put({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      isActive: false,
      syncStatus: 'pending',
    });

    await db.syncQueue.add({
      operationId: generateId(),
      businessId,
      entityType: 'product',
      entityId: productId,
      action: 'delete',
      payload: { id: productId, deletedAt: now },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });
  });
}

function normalizeCategoryKey(name: string): string {
  return name.trim().toLowerCase();
}

export async function saveCategoryOffline(
  businessId: string,
  name: string,
  type: 'product' | 'expense'
): Promise<Category> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Category name cannot be empty.');
  const key = normalizeCategoryKey(cleanName);
  const now = new Date().toISOString();

  return db.transaction('rw', [db.categories, db.syncQueue], async () => {
    const existingDuplicate = await db.categories
      .where('businessId')
      .equals(businessId)
      .filter(
        (c) =>
          c.type === type &&
          !c.deletedAt &&
          normalizeCategoryKey(c.name) === key
      )
      .first();

    if (existingDuplicate) {
      throw new Error(`A category named "${existingDuplicate.name}" already exists.`);
    }

    const category: Category = {
      id: generateId(),
      businessId,
      name: cleanName,
      type,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'pending',
    };

    await db.categories.put(category);
    await db.syncQueue.add({
      operationId: generateId(),
      businessId,
      entityType: 'category',
      entityId: category.id,
      action: 'upsert',
      payload: { category },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return category;
  });
}

export async function renameCategoryOffline(
  businessId: string,
  categoryId: string,
  nextName: string
): Promise<Category> {
  const cleanName = nextName.trim();
  if (!cleanName) throw new Error('Category name cannot be empty.');
  const key = normalizeCategoryKey(cleanName);
  const now = new Date().toISOString();

  return db.transaction(
    'rw',
    [db.categories, db.products, db.expenses, db.syncQueue],
    async () => {
      const existing = await db.categories.get(categoryId);
      if (!existing || existing.deletedAt || existing.businessId !== businessId) {
        throw new Error('Category not found.');
      }

      const duplicate = await db.categories
        .where('businessId')
        .equals(businessId)
        .filter(
          (c) =>
            c.id !== categoryId &&
            c.type === existing.type &&
            !c.deletedAt &&
            normalizeCategoryKey(c.name) === key
        )
        .first();

      if (duplicate) {
        throw new Error(`A category named "${duplicate.name}" already exists.`);
      }

      if (existing.name === cleanName) {
        return existing;
      }

      const updated: Category = {
        ...existing,
        name: cleanName,
        updatedAt: now,
        syncStatus: 'pending',
      };

      await db.categories.put(updated);

      // Update denormalized categoryName on linked records in this business without
      // mutating stock quantities, prices, timestamps, or product syncStatus.
      if (existing.type === 'product') {
        await db.products
          .where('businessId')
          .equals(businessId)
          .filter((p) => p.categoryId === categoryId)
          .modify({ categoryName: cleanName });
      } else {
        await db.expenses
          .where('businessId')
          .equals(businessId)
          .filter((e) => e.categoryId === categoryId)
          .modify({ categoryName: cleanName });
      }

      await db.syncQueue.add({
        operationId: generateId(),
        businessId,
        entityType: 'category',
        entityId: updated.id,
        action: 'upsert',
        payload: { category: updated },
        status: 'pending',
        attempts: 0,
        lastError: null,
        nextRetryAt: null,
        createdAt: now,
        updatedAt: now,
      });

      return updated;
    }
  );
}

const PROTECTED_PRODUCT_CATEGORY_KEYS = new Set(['general merchandise']);
const PROTECTED_EXPENSE_CATEGORY_KEYS = new Set(['other expenses']);

export function isProtectedSystemCategory(
  category: Pick<Category, 'name' | 'type'>
): boolean {
  const key = normalizeCategoryKey(category.name);
  if (category.type === 'product') {
    return PROTECTED_PRODUCT_CATEGORY_KEYS.has(key);
  }
  return PROTECTED_EXPENSE_CATEGORY_KEYS.has(key);
}

export interface CategoryDeletionEligibility {
  eligible: boolean;
  reason: string | null;
  shortLabel: string | null;
  activeProductCount: number;
  archivedProductCount: number;
  expenseCount: number;
  isProtectedDefault: boolean;
  isLastActiveCategory: boolean;
}

function referencesCategoryInQueueItem(item: SyncQueueItem, categoryId: string): boolean {
  if (item.status === 'synced') return false;
  if (item.entityType === 'product') {
    const payload = item.payload as { product?: Partial<Product> };
    return payload?.product?.categoryId === categoryId;
  }
  if (item.entityType === 'expense') {
    const payload = item.payload as { expense?: Partial<Expense> };
    return payload?.expense?.categoryId === categoryId;
  }
  return false;
}

export function evaluateCategoryDeletionEligibility(params: {
  category: Category;
  activeCategoriesOfSameType: Category[];
  allProducts: Product[];
  allExpenses: Expense[];
  pendingQueueItems?: SyncQueueItem[];
}): CategoryDeletionEligibility {
  const { category, activeCategoriesOfSameType, allProducts, allExpenses, pendingQueueItems = [] } =
    params;
  const catKey = normalizeCategoryKey(category.name);

  let activeProductCount = 0;
  let archivedProductCount = 0;
  if (category.type === 'product') {
    for (const p of allProducts) {
      if (p.businessId !== category.businessId) continue;
      const matchesById = p.categoryId === category.id;
      const matchesLegacyUnlinked = !p.categoryId && normalizeCategoryKey(p.categoryName) === catKey;
      if (!matchesById && !matchesLegacyUnlinked) continue;

      if (p.deletedAt) {
        archivedProductCount++;
      } else {
        activeProductCount++;
      }
    }
  }

  let expenseCount = 0;
  if (category.type === 'expense') {
    for (const e of allExpenses) {
      if (e.businessId !== category.businessId) continue;
      const matchesById = e.categoryId === category.id;
      const matchesLegacyUnlinked = !e.categoryId && normalizeCategoryKey(e.categoryName) === catKey;
      if (matchesById || matchesLegacyUnlinked) {
        expenseCount++;
      }
    }
  } else {
    // Also guard against any expense record referencing a categoryId directly
    for (const e of allExpenses) {
      if (e.businessId === category.businessId && e.categoryId === category.id) {
        expenseCount++;
      }
    }
  }

  const queuedReference = pendingQueueItems.some(
    (item) => item.businessId === category.businessId && referencesCategoryInQueueItem(item, category.id)
  );

  const isProtectedDefault = isProtectedSystemCategory(category);
  const activeSameTypeCount = activeCategoriesOfSameType.filter(
    (c) => c.businessId === category.businessId && c.type === category.type && !c.deletedAt
  ).length;
  const isLastActiveCategory = activeSameTypeCount <= 1;

  if (isProtectedDefault) {
    return {
      eligible: false,
      reason: `"${category.name}" is a protected default category and cannot be deleted.`,
      shortLabel: 'Default category',
      activeProductCount,
      archivedProductCount,
      expenseCount,
      isProtectedDefault,
      isLastActiveCategory,
    };
  }

  if (activeProductCount > 0) {
    return {
      eligible: false,
      reason: `Cannot delete "${category.name}" because ${activeProductCount} product${
        activeProductCount === 1 ? ' is' : 's are'
      } currently assigned to it.`,
      shortLabel: 'In use',
      activeProductCount,
      archivedProductCount,
      expenseCount,
      isProtectedDefault,
      isLastActiveCategory,
    };
  }

  if (archivedProductCount > 0) {
    return {
      eligible: false,
      reason: `Cannot delete "${category.name}" because ${archivedProductCount} historical product record${
        archivedProductCount === 1 ? '' : 's'
      } still reference it.`,
      shortLabel: 'Historical records',
      activeProductCount,
      archivedProductCount,
      expenseCount,
      isProtectedDefault,
      isLastActiveCategory,
    };
  }

  if (expenseCount > 0) {
    return {
      eligible: false,
      reason: `Cannot delete "${category.name}" because ${expenseCount} expense record${
        expenseCount === 1 ? '' : 's'
      } reference it.`,
      shortLabel: 'Expense records',
      activeProductCount,
      archivedProductCount,
      expenseCount,
      isProtectedDefault,
      isLastActiveCategory,
    };
  }

  if (queuedReference) {
    return {
      eligible: false,
      reason: `Cannot delete "${category.name}" while pending changes reference it.`,
      shortLabel: 'Pending sync',
      activeProductCount,
      archivedProductCount,
      expenseCount,
      isProtectedDefault,
      isLastActiveCategory,
    };
  }

  if (isLastActiveCategory) {
    return {
      eligible: false,
      reason: 'At least one active category must remain for your business.',
      shortLabel: 'Last category',
      activeProductCount,
      archivedProductCount,
      expenseCount,
      isProtectedDefault,
      isLastActiveCategory,
    };
  }

  return {
    eligible: true,
    reason: null,
    shortLabel: null,
    activeProductCount,
    archivedProductCount,
    expenseCount,
    isProtectedDefault,
    isLastActiveCategory,
  };
}

export interface DeleteCategoryResult {
  category: Category;
  operationId: string;
}

export async function deleteCategoryOffline(
  businessId: string,
  categoryId: string
): Promise<DeleteCategoryResult> {
  const now = new Date().toISOString();
  const operationId = generateId();

  return db.transaction(
    'rw',
    [db.categories, db.products, db.expenses, db.syncQueue],
    async () => {
      const existing = await db.categories.get(categoryId);
      if (!existing || existing.deletedAt || existing.businessId !== businessId) {
        throw new Error('Category not found.');
      }

      const [activeSameType, allProducts, allExpenses, pendingQueueItems] = await Promise.all([
        db.categories
          .where('businessId')
          .equals(businessId)
          .filter((c) => c.type === existing.type && !c.deletedAt)
          .toArray(),
        db.products.where('businessId').equals(businessId).toArray(),
        db.expenses.where('businessId').equals(businessId).toArray(),
        db.syncQueue
          .where('businessId')
          .equals(businessId)
          .filter((q) => q.status !== 'synced')
          .toArray(),
      ]);

      const check = evaluateCategoryDeletionEligibility({
        category: existing,
        activeCategoriesOfSameType: activeSameType,
        allProducts,
        allExpenses,
        pendingQueueItems,
      });

      if (!check.eligible) {
        throw new Error(check.reason ?? 'This category cannot be deleted.');
      }

      const deletedCategory: Category = {
        ...existing,
        deletedAt: now,
        updatedAt: now,
        syncStatus: 'pending',
      };

      await db.categories.put(deletedCategory);

      await db.syncQueue.add({
        operationId,
        businessId,
        entityType: 'category',
        entityId: categoryId,
        action: 'delete',
        payload: {
          id: categoryId,
          businessId,
          name: existing.name,
          type: existing.type,
          deletedAt: now,
        },
        status: 'pending',
        attempts: 0,
        lastError: null,
        nextRetryAt: null,
        createdAt: now,
        updatedAt: now,
      });

      return { category: deletedCategory, operationId };
    }
  );
}

export interface RecordSaleInput {
  businessId: string;
  items: CartItem[];
  discountType: DiscountType;
  discountValue: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  customerName: string;
  customerPhone: string;
  notes: string;
  cashierName: string;
}

export interface RecordedSaleResult {
  sale: Sale;
  items: SaleItem[];
}

export async function recordSaleOffline(input: RecordSaleInput): Promise<RecordedSaleResult> {
  if (input.items.length === 0) {
    throw new Error('Add at least one item to the cart before confirming a sale.');
  }

  const now = new Date().toISOString();
  const saleId = generateId();
  const idempotencyKey = generateId();
  const receiptNumber = generateReceiptNumber();

  return db.transaction(
    'rw',
    [db.products, db.sales, db.saleItems, db.inventoryMovements, db.syncQueue],
    async () => {
      let subtotal = 0;
      const saleItems: SaleItem[] = [];
      const movements: InventoryMovement[] = [];

      for (const cartItem of input.items) {
        if (!Number.isFinite(cartItem.quantity) || cartItem.quantity <= 0) {
          throw new Error(`Invalid quantity for ${cartItem.product.name}.`);
        }

        const freshProduct = await db.products.get(cartItem.product.id);
        if (!freshProduct || freshProduct.deletedAt) {
          throw new Error(`Product "${cartItem.product.name}" is no longer available.`);
        }
        if (freshProduct.stockQuantity < cartItem.quantity) {
          throw new Error(
            `Insufficient stock for ${freshProduct.name}. Requested ${cartItem.quantity}, available ${freshProduct.stockQuantity} ${freshProduct.unit}.`
          );
        }

        const lineTotal = freshProduct.sellingPrice * cartItem.quantity;
        subtotal += lineTotal;

        const newStock = freshProduct.stockQuantity - cartItem.quantity;
        await db.products.put({
          ...freshProduct,
          stockQuantity: newStock,
          updatedAt: now,
          syncStatus: 'pending',
        });

        saleItems.push({
          id: generateId(),
          saleId,
          businessId: input.businessId,
          productId: freshProduct.id,
          productName: freshProduct.name,
          sku: freshProduct.sku,
          unit: freshProduct.unit,
          quantity: cartItem.quantity,
          unitPrice: freshProduct.sellingPrice,
          unitCost: freshProduct.purchasePrice,
          lineTotal,
          createdAt: now,
        });

        movements.push({
          id: generateId(),
          businessId: input.businessId,
          productId: freshProduct.id,
          productName: freshProduct.name,
          type: 'sale',
          quantityDelta: -cartItem.quantity,
          previousStock: freshProduct.stockQuantity,
          newStock,
          unitCost: freshProduct.purchasePrice,
          reason: `POS Sale ${receiptNumber}`,
          referenceId: saleId,
          createdBy: input.cashierName,
          createdAt: now,
          syncStatus: 'pending',
        });
      }

      const rawDiscount = Number.isFinite(input.discountValue) ? Math.max(0, input.discountValue) : 0;
      const discountAmount =
        input.discountType === 'percent'
          ? Math.min(subtotal, Math.round((subtotal * Math.min(100, rawDiscount)) / 100))
          : Math.min(subtotal, rawDiscount);

      const totalAmount = Math.max(0, subtotal - discountAmount);
      const amountPaid =
        input.paymentStatus === 'pending'
          ? 0
          : Math.max(0, Number.isFinite(input.amountPaid) ? input.amountPaid : totalAmount);

      if (input.paymentStatus === 'paid' && amountPaid < totalAmount) {
        throw new Error('Amount paid cannot be less than the total amount for a Paid sale.');
      }

      const changeGiven = input.paymentMethod === 'cash' && amountPaid > totalAmount ? amountPaid - totalAmount : 0;

      const sale: Sale = {
        id: saleId,
        businessId: input.businessId,
        receiptNumber,
        idempotencyKey,
        customerName: input.customerName.trim() || 'Walk-in Customer',
        customerPhone: input.customerPhone.trim(),
        subtotal,
        discountType: input.discountType,
        discountValue: rawDiscount,
        discountAmount,
        totalAmount,
        paymentMethod: input.paymentMethod,
        paymentStatus: input.paymentStatus,
        amountPaid,
        changeGiven,
        notes: input.notes.trim(),
        cashierName: input.cashierName,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
      };

      await db.sales.put(sale);
      await db.saleItems.bulkPut(saleItems);
      await db.inventoryMovements.bulkPut(movements);

      await db.syncQueue.add({
        operationId: idempotencyKey,
        businessId: input.businessId,
        entityType: 'sale',
        entityId: saleId,
        action: 'record_sale',
        payload: {
          sale,
          items: saleItems,
          movements,
        },
        status: 'pending',
        attempts: 0,
        lastError: null,
        nextRetryAt: null,
        createdAt: now,
        updatedAt: now,
      });

      return { sale, items: saleItems };
    }
  );
}

export async function markSalePaidOffline(saleId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction('rw', [db.sales, db.syncQueue], async () => {
    const sale = await db.sales.get(saleId);
    if (!sale) throw new Error('Sale record not found.');

    const updated: Sale = {
      ...sale,
      paymentStatus: 'paid',
      amountPaid: sale.totalAmount,
      changeGiven: 0,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await db.sales.put(updated);

    await db.syncQueue.add({
      operationId: generateId(),
      businessId: sale.businessId,
      entityType: 'sale',
      entityId: saleId,
      action: 'upsert',
      payload: { sale: updated },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });
  });
}

export interface SaveExpenseInput {
  id?: string;
  businessId: string;
  title: string;
  categoryId: string;
  categoryName: string;
  amount: number;
  expenseDate: string;
  paymentMethod: PaymentMethod;
  vendor: string;
  description: string;
  receiptRef: string;
  actorName: string;
}

export async function saveExpenseOffline(input: SaveExpenseInput): Promise<Expense> {
  if (!input.title.trim()) throw new Error('Expense title is required.');
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Expense amount must be greater than zero.');
  }
  if (!input.expenseDate) throw new Error('Expense date is required.');

  const now = new Date().toISOString();
  const expenseId = input.id ?? generateId();

  return db.transaction('rw', [db.categories, db.expenses, db.syncQueue], async () => {
    if (input.categoryId) {
      const cat = await db.categories.get(input.categoryId);
      if (cat && (cat.deletedAt || cat.businessId !== input.businessId)) {
        throw new Error('Selected expense category is no longer available.');
      }
    }
    const existing = input.id ? await db.expenses.get(expenseId) : undefined;
    const expense: Expense = {
      id: expenseId,
      businessId: input.businessId,
      title: input.title.trim(),
      categoryId: input.categoryId,
      categoryName: input.categoryName || 'Other Expenses',
      amount: Number(input.amount),
      expenseDate: input.expenseDate,
      paymentMethod: input.paymentMethod,
      vendor: input.vendor.trim(),
      description: input.description.trim(),
      receiptRef: input.receiptRef.trim(),
      createdBy: existing?.createdBy ?? input.actorName,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'pending',
    };

    await db.expenses.put(expense);

    await db.syncQueue.add({
      operationId: generateId(),
      businessId: input.businessId,
      entityType: 'expense',
      entityId: expenseId,
      action: 'upsert',
      payload: { expense },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });

    return expense;
  });
}

export async function deleteExpenseOffline(businessId: string, expenseId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction('rw', [db.expenses, db.syncQueue], async () => {
    const existing = await db.expenses.get(expenseId);
    if (!existing) return;

    await db.expenses.put({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });

    await db.syncQueue.add({
      operationId: generateId(),
      businessId,
      entityType: 'expense',
      entityId: expenseId,
      action: 'delete',
      payload: { id: expenseId, deletedAt: now },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });
  });
}

export async function saveBusinessProfileOffline(
  profile: Omit<BusinessProfile, 'createdAt' | 'updatedAt' | 'syncStatus'>
): Promise<BusinessProfile> {
  if (!profile.name.trim()) throw new Error('Business name is required.');
  const now = new Date().toISOString();

  return db.transaction('rw', [db.businesses, db.syncQueue], async () => {
    const existing = await db.businesses.get(profile.id);
    const updated: BusinessProfile = {
      ...profile,
      name: profile.name.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await db.businesses.put(updated);

    await db.syncQueue.add({
      operationId: generateId(),
      businessId: updated.id,
      entityType: 'business',
      entityId: updated.id,
      action: 'upsert',
      payload: { business: updated },
      status: 'pending',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now,
    });

    return updated;
  });
}

export async function saveUserAndPreferencesOffline(
  userProfile: UserProfile,
  preferences: AppPreferences,
  options?: { authUserId?: string | null; activeBusinessId?: string | null }
): Promise<void> {
  const existing = await db.settings.get('app_settings');
  if (!existing) return;

  const targetUserId = options?.authUserId ?? existing.cloudUserId ?? null;
  const nextUserProfilesById = { ...(existing.userProfilesById ?? {}) };

  if (targetUserId && targetUserId === existing.cloudUserId) {
    nextUserProfilesById[targetUserId] = {
      ...userProfile,
      userId: targetUserId,
      businessId: options?.activeBusinessId ?? existing.activeBusinessId ?? null,
      updatedAt: new Date().toISOString(),
    };
  }

  await db.settings.put({
    ...existing,
    userProfile:
      options?.authUserId === null ? existing.userProfile : userProfile,
    userProfilesById: nextUserProfilesById,
    preferences,
  });
}
