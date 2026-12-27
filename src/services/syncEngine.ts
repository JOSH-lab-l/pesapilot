import { db } from '../db/database';
import { getSupabaseClient, isSupabaseConfigured, verifySupabaseReachable } from '../lib/supabase';
import type {
  BusinessProfile,
  Category,
  CurrencyCode,
  Expense,
  InventoryMovement,
  InventoryMovementType,
  PaymentMethod,
  PaymentStatus,
  DiscountType,
  Product,
  Sale,
  SaleItem,
  SyncQueueItem,
} from '../types/models';
import { generateId } from '../utils/formatters';
import { evaluateInventoryAlertsForBusiness } from './notificationService';

export interface SyncRunResult {
  mode: 'local_only' | 'supabase';
  syncedCount: number;
  failedCount: number;
  skippedCount: number;
  message: string;
  reconciledWarnings?: string[];
}

let activeSyncPromise: Promise<SyncRunResult> | null = null;
let pendingRerun = false;
let pendingRerunOptions: { forceRetryFailed?: boolean; retryRecoverableOnly?: boolean } | null = null;

function isStockConflictError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('stock conflict') ||
    normalized.includes('resulting stock') ||
    normalized.includes('insufficient stock') ||
    normalized.includes('cannot be negative')
  );
}

function isCategoryDependencyConflict(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('category dependency conflict') ||
    normalized.includes('protected default category')
  );
}

function isMissingRpcError(err: { code?: string; message?: string }): boolean {
  const msg = (err.message ?? '').toLowerCase();
  return (
    err.code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

async function recoverStaleSyncingItems(): Promise<void> {
  const stuckItems = await db.syncQueue.where('status').equals('syncing').toArray();
  if (stuckItems.length === 0) return;

  const now = new Date().toISOString();
  await db.transaction('rw', db.syncQueue, async () => {
    for (const item of stuckItems) {
      if (item.id !== undefined) {
        await db.syncQueue.update(item.id, {
          status: 'pending',
          updatedAt: now,
        });
      }
    }
  });
}

async function logSyncEvent(
  operationId: string,
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  status: 'success' | 'error' | 'conflict' | 'skipped',
  message: string
): Promise<void> {
  await db.syncLogs.put({
    id: generateId(),
    operationId,
    entityType,
    entityId,
    status,
    message,
    timestamp: new Date().toISOString(),
  });
}

async function upsertBusinessToCloud(biz: BusinessProfile, userId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const { data: existingCloudBiz, error: fetchBizErr } = await supabase
    .from('businesses')
    .select('id, owner_id')
    .eq('id', biz.id)
    .maybeSingle();

  if (fetchBizErr) throw new Error(`Business lookup error: ${fetchBizErr.message}`);

  if (!existingCloudBiz) {
    const { error: insertBizErr } = await supabase.from('businesses').insert({
      id: biz.id,
      owner_id: userId,
      name: biz.name,
      tagline: biz.tagline,
      category: biz.category,
      address: biz.address,
      phone: biz.phone,
      email: biz.email,
      tax_id: biz.taxId,
      currency: biz.currency,
      default_low_stock_threshold: biz.defaultLowStockThreshold,
      updated_at: biz.updatedAt,
    });
    if (insertBizErr) throw new Error(`Business creation error: ${insertBizErr.message}`);
  } else {
    const { error: updateBizErr } = await supabase
      .from('businesses')
      .update({
        name: biz.name,
        tagline: biz.tagline,
        category: biz.category,
        address: biz.address,
        phone: biz.phone,
        email: biz.email,
        tax_id: biz.taxId,
        currency: biz.currency,
        default_low_stock_threshold: biz.defaultLowStockThreshold,
        updated_at: biz.updatedAt,
      })
      .eq('id', biz.id);
    if (updateBizErr) throw new Error(`Business update error: ${updateBizErr.message}`);
  }
}

async function ensureCloudBootstrap(userId: string, email: string | null): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const settings = await db.settings.get('app_settings');
  const scopedProfile =
    settings?.userProfilesById?.[userId]?.userId === userId
      ? settings.userProfilesById[userId]
      : null;
  const activeBizId =
    settings?.cloudUserId === userId
      ? settings.activeBusinessId
      : scopedProfile?.businessId ?? null;

  // 1. Ensure user profile row exists in public.users strictly using this user's own data
  const { data: existingUser } = await supabase
    .from('users')
    .select('id, full_name, phone')
    .eq('id', userId)
    .maybeSingle();

  if (!existingUser) {
    const fallbackName =
      scopedProfile?.name?.trim() ||
      (email ? email.split('@')[0] : '') ||
      'Business Owner';
    const { error: userErr } = await supabase.from('users').upsert(
      {
        id: userId,
        email: email ?? scopedProfile?.email ?? '',
        full_name: fallbackName,
        phone: scopedProfile?.phone ?? '',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (userErr) throw new Error(`User profile sync error: ${userErr.message}`);
  }

  // 2. Ensure active business exists in public.businesses (only if owned/scoped to this user)
  if (activeBizId) {
    const biz = await db.businesses.get(activeBizId);
    if (biz) {
      const { data: existingCloudBiz, error: lookupErr } = await supabase
        .from('businesses')
        .select('id, owner_id')
        .eq('id', biz.id)
        .maybeSingle();

      if (lookupErr) throw new Error(`Business lookup error: ${lookupErr.message}`);

      if (!existingCloudBiz) {
        await upsertBusinessToCloud(biz, userId);
        await db.businesses.update(biz.id, { syncStatus: 'synced' });
      } else if (biz.syncStatus !== 'synced') {
        const { data: memRow } = await supabase
          .from('business_memberships')
          .select('role')
          .eq('business_id', biz.id)
          .eq('user_id', userId)
          .maybeSingle();

        const canUpdateBiz =
          existingCloudBiz.owner_id === userId ||
          memRow?.role === 'owner' ||
          memRow?.role === 'manager';

        if (canUpdateBiz) {
          await upsertBusinessToCloud(biz, userId);
          await db.businesses.update(biz.id, { syncStatus: 'synced' });
        }
      }

      // 3. Ensure active pending categories exist in cloud before products/expenses reference them
      // (Never push deleted categories here — deletions must go through dependency validation)
      const pendingCats = await db.categories
        .where('businessId')
        .equals(biz.id)
        .filter((c) => c.syncStatus !== 'synced' && !c.deletedAt)
        .toArray();

      if (pendingCats.length > 0) {
        const { error: catErr } = await supabase.from('categories').upsert(
          pendingCats.map((c) => ({
            id: c.id,
            business_id: c.businessId,
            name: c.name,
            type: c.type,
            deleted_at: c.deletedAt,
            updated_at: c.updatedAt,
          })),
          { onConflict: 'id' }
        );
        if (catErr) throw new Error(`Category sync error: ${catErr.message}`);
        for (const c of pendingCats) {
          if (!c.deletedAt) {
            const targetTable = c.type === 'product' ? 'products' : 'expenses';
            const { error: propErr } = await supabase
              .from(targetTable)
              .update({ category_name: c.name })
              .eq('business_id', c.businessId)
              .eq('category_id', c.id);
            if (propErr) throw new Error(`Category rename sync error: ${propErr.message}`);
          }
          await db.categories.update(c.id, { syncStatus: 'synced' });
        }
      }
    }
  }
}

async function markEntitySynced(item: SyncQueueItem): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.syncQueue, db.businesses, db.categories, db.products, db.inventoryMovements, db.sales, db.expenses],
    async () => {
      if (item.id !== undefined) {
        await db.syncQueue.update(item.id, {
          status: 'synced',
          lastError: null,
          updatedAt: now,
        });
      }

      switch (item.entityType) {
        case 'business':
          await db.businesses.update(item.entityId, { syncStatus: 'synced' });
          break;
        case 'category':
          await db.categories.update(item.entityId, { syncStatus: 'synced' });
          break;
        case 'product':
          await db.products.update(item.entityId, { syncStatus: 'synced' });
          break;
        case 'inventory_movement':
          await db.inventoryMovements.update(item.entityId, { syncStatus: 'synced' });
          break;
        case 'sale': {
          await db.sales.update(item.entityId, { syncStatus: 'synced' });
          const payload = item.payload as { movements?: InventoryMovement[] };
          if (Array.isArray(payload.movements)) {
            for (const m of payload.movements) {
              await db.inventoryMovements.update(m.id, { syncStatus: 'synced' });
            }
          }
          break;
        }
        case 'expense':
          await db.expenses.update(item.entityId, { syncStatus: 'synced' });
          break;
      }
    }
  );
}

async function markEntityFailed(
  item: SyncQueueItem,
  errorMessage: string,
  isConflict = false
): Promise<void> {
  const now = new Date();
  const attempts = item.attempts + 1;
  // Recoverable failures back off smoothly (15s -> 30s -> 1m -> ... -> 30m cap).
  // Server stock conflicts back off longer (15m -> 30m -> 60m cap) to avoid hammering
  // the backend while keeping the sale/inventory operation safely queued for resolution.
  const backoffMs = isConflict
    ? Math.min(60 * 60 * 1000, 15 * 60 * 1000 * Math.pow(2, Math.min(attempts - 1, 2)))
    : Math.min(30 * 60 * 1000, 15_000 * Math.pow(2, Math.min(attempts - 1, 7)));
  const nextRetryAt = new Date(now.getTime() + backoffMs).toISOString();

  await db.transaction(
    'rw',
    [db.syncQueue, db.businesses, db.categories, db.products, db.inventoryMovements, db.sales, db.expenses],
    async () => {
      if (item.id !== undefined) {
        await db.syncQueue.update(item.id, {
          status: 'failed',
          attempts,
          lastError: errorMessage,
          nextRetryAt,
          updatedAt: now.toISOString(),
        });
      }

      switch (item.entityType) {
        case 'business':
          await db.businesses.update(item.entityId, { syncStatus: 'failed' });
          break;
        case 'category':
          await db.categories.update(item.entityId, { syncStatus: 'failed' });
          break;
        case 'product':
          await db.products.update(item.entityId, { syncStatus: 'failed' });
          break;
        case 'inventory_movement':
          await db.inventoryMovements.update(item.entityId, { syncStatus: 'failed' });
          break;
        case 'sale':
          await db.sales.update(item.entityId, { syncStatus: 'failed' });
          break;
        case 'expense':
          await db.expenses.update(item.entityId, { syncStatus: 'failed' });
          break;
      }
    }
  );
}

interface CloudCategoryRow {
  id: string;
  business_id: string;
  name: string;
  type: 'product' | 'expense';
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

async function reconcileBlockedCategoryDeletion(
  item: SyncQueueItem,
  conflictMessage: string
): Promise<void> {
  const supabase = getSupabaseClient();
  let cloudRow: CloudCategoryRow | null = null;

  if (supabase) {
    try {
      const { data } = await supabase
        .from('categories')
        .select('*')
        .eq('id', item.entityId)
        .eq('business_id', item.businessId)
        .maybeSingle();
      if (data) {
        cloudRow = data as CloudCategoryRow;
      }
    } catch {
      // Fall back to local category snapshot
    }
  }

  const now = new Date().toISOString();
  const payload = item.payload as {
    name?: string;
    type?: 'product' | 'expense';
  };

  await db.transaction('rw', [db.categories, db.syncQueue], async () => {
    const local = await db.categories.get(item.entityId);
    if (cloudRow) {
      await db.categories.put({
        id: cloudRow.id,
        businessId: cloudRow.business_id,
        name: cloudRow.name,
        type: cloudRow.type,
        createdAt: cloudRow.created_at,
        updatedAt: cloudRow.updated_at,
        deletedAt: cloudRow.deleted_at,
        syncStatus: 'synced',
      });
    } else if (local) {
      await db.categories.put({
        ...local,
        deletedAt: null,
        updatedAt: now,
        syncStatus: 'synced',
      });
    } else if (payload?.name && payload?.type) {
      await db.categories.put({
        id: item.entityId,
        businessId: item.businessId,
        name: payload.name,
        type: payload.type,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'synced',
      });
    }

    if (item.id !== undefined) {
      await db.syncQueue.update(item.id, {
        status: 'synced',
        lastError: conflictMessage,
        updatedAt: now,
      });
    }
  });

  await logSyncEvent(
    item.operationId,
    item.entityType,
    item.entityId,
    'conflict',
    `Cloud deletion blocked (local category restored): ${conflictMessage}`
  );
}

async function deleteUnusedCategoryOnCloud(
  item: SyncQueueItem,
  categoryId: string,
  deletedAt: string,
  fallbackType?: 'product' | 'expense',
  fallbackName?: string
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client is unavailable.');

  const { error: rpcError } = await supabase.rpc('delete_unused_category', {
    p_operation_id: item.operationId,
    p_business_id: item.businessId,
    p_category_id: categoryId,
    p_deleted_at: deletedAt,
  });

  if (!rpcError) {
    // RPC already wrote sync_records idempotently
    return true;
  }

  if (!isMissingRpcError(rpcError)) {
    throw new Error(rpcError.message);
  }

  // Fallback server validation when 002_safe_category_deletion.sql has not been applied yet
  const { data: cloudCat, error: catLookupErr } = await supabase
    .from('categories')
    .select('id, business_id, name, type, deleted_at')
    .eq('id', categoryId)
    .eq('business_id', item.businessId)
    .maybeSingle();
  if (catLookupErr) throw new Error(catLookupErr.message);

  const resolvedName = cloudCat?.name ?? fallbackName ?? 'this category';
  const resolvedType = (cloudCat?.type as 'product' | 'expense' | undefined) ?? fallbackType ?? 'product';
  const normalized = resolvedName.trim().toLowerCase();

  if (
    (resolvedType === 'product' && normalized === 'general merchandise') ||
    (resolvedType === 'expense' && normalized === 'other expenses')
  ) {
    throw new Error(
      `Category dependency conflict: "${resolvedName}" is a protected default category and cannot be deleted.`
    );
  }

  const [prodCountRes, expCountRes] = await Promise.all([
    supabase
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', item.businessId)
      .eq('category_id', categoryId),
    supabase
      .from('expenses')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', item.businessId)
      .eq('category_id', categoryId),
  ]);

  if (prodCountRes.error) throw new Error(prodCountRes.error.message);
  if (expCountRes.error) throw new Error(expCountRes.error.message);

  const cloudProdCount = prodCountRes.count ?? 0;
  if (cloudProdCount > 0) {
    throw new Error(
      `Category dependency conflict: "${resolvedName}" still has ${cloudProdCount} product record(s) in the cloud.`
    );
  }

  const cloudExpCount = expCountRes.count ?? 0;
  if (cloudExpCount > 0) {
    throw new Error(
      `Category dependency conflict: "${resolvedName}" still has ${cloudExpCount} expense record(s) in the cloud.`
    );
  }

  if (cloudCat) {
    const { count: remainingCount, error: remErr } = await supabase
      .from('categories')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', item.businessId)
      .eq('type', resolvedType)
      .is('deleted_at', null)
      .neq('id', categoryId);

    if (remErr) throw new Error(remErr.message);
    if ((remainingCount ?? 0) === 0) {
      throw new Error(
        `Category dependency conflict: at least one active ${resolvedType} category must remain.`
      );
    }

    const { error: delErr } = await supabase
      .from('categories')
      .update({
        deleted_at: cloudCat.deleted_at ?? deletedAt,
        updated_at: deletedAt,
      })
      .eq('id', categoryId)
      .eq('business_id', item.businessId);
    if (delErr) throw new Error(delErr.message);
  }

  return false;
}

async function dispatchSyncOperation(item: SyncQueueItem, userId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client is unavailable.');

  let skipSyncRecordInsert = false;

  if (item.entityType === 'business') {
    const { business } = item.payload as { business: BusinessProfile };
    await upsertBusinessToCloud(business, userId);
  } else if (item.entityType === 'category') {
    if (item.action === 'delete') {
      const payload = item.payload as {
        id: string;
        deletedAt: string;
        type?: 'product' | 'expense';
        name?: string;
      };
      skipSyncRecordInsert = await deleteUnusedCategoryOnCloud(
        item,
        payload.id,
        payload.deletedAt,
        payload.type,
        payload.name
      );
    } else {
      const { category } = item.payload as { category: Category };
      const { error } = await supabase.from('categories').upsert(
        {
          id: category.id,
          business_id: category.businessId,
          name: category.name,
          type: category.type,
          deleted_at: category.deletedAt,
          updated_at: category.updatedAt,
        },
        { onConflict: 'id' }
      );
      if (error) throw new Error(error.message);
      if (!category.deletedAt) {
        const targetTable = category.type === 'product' ? 'products' : 'expenses';
        const { error: propErr } = await supabase
          .from(targetTable)
          .update({ category_name: category.name })
          .eq('business_id', category.businessId)
          .eq('category_id', category.id);
        if (propErr) throw new Error(propErr.message);
      }
    }
  } else if (item.entityType === 'product') {
    if (item.action === 'delete') {
      const payload = item.payload as { id: string; deletedAt: string };
      const { error } = await supabase
        .from('products')
        .update({ deleted_at: payload.deletedAt, is_active: false, updated_at: payload.deletedAt })
        .eq('id', payload.id);
      if (error) throw new Error(error.message);
    } else {
      const { product, movement } = item.payload as {
        product: Product;
        movement?: InventoryMovement;
      };
      const { error } = await supabase.from('products').upsert(
        {
          id: product.id,
          business_id: product.businessId,
          sku: product.sku,
          name: product.name,
          category_id: product.categoryId || null,
          category_name: product.categoryName,
          unit: product.unit,
          purchase_price: product.purchasePrice,
          selling_price: product.sellingPrice,
          stock_quantity: product.stockQuantity,
          low_stock_alert: product.lowStockAlert,
          is_active: product.isActive,
          deleted_at: product.deletedAt,
          updated_at: product.updatedAt,
        },
        { onConflict: 'id' }
      );
      if (error) throw new Error(error.message);

      if (movement) {
        const { error: movErr } = await supabase.from('inventory_movements').upsert(
          {
            id: movement.id,
            business_id: movement.businessId,
            product_id: movement.productId,
            product_name: movement.productName,
            type: movement.type,
            quantity_delta: movement.quantityDelta,
            previous_stock: movement.previousStock,
            new_stock: movement.newStock,
            unit_cost: movement.unitCost,
            reason: movement.reason,
            reference_id: movement.referenceId,
            created_by: movement.createdBy,
            created_at: movement.createdAt,
          },
          { onConflict: 'id' }
        );
        if (movErr) throw new Error(movErr.message);
      }
    }
  } else if (item.entityType === 'inventory_movement') {
    const { productId, quantityDelta, movement } = item.payload as {
      productId: string;
      quantityDelta: number;
      movement: InventoryMovement;
    };
    const { error } = await supabase.rpc('sync_inventory_adjustment', {
      p_operation_id: item.operationId,
      p_business_id: item.businessId,
      p_product_id: productId,
      p_quantity_delta: quantityDelta,
      p_movement: movement,
    });
    if (error) throw new Error(error.message);
  } else if (item.entityType === 'sale') {
    if (item.action === 'record_sale') {
      const { sale, items, movements } = item.payload as {
        sale: Sale;
        items: SaleItem[];
        movements: InventoryMovement[];
      };
      const { error } = await supabase.rpc('sync_pos_sale', {
        p_operation_id: item.operationId,
        p_sale: sale,
        p_items: items,
        p_movements: movements,
      });
      if (error) throw new Error(error.message);
    } else {
      const { sale } = item.payload as { sale: Sale };
      const { error } = await supabase
        .from('sales')
        .update({
          payment_status: sale.paymentStatus,
          amount_paid: sale.amountPaid,
          change_given: sale.changeGiven,
          updated_at: sale.updatedAt,
        })
        .eq('id', sale.id);
      if (error) throw new Error(error.message);
    }
  } else if (item.entityType === 'expense') {
    if (item.action === 'delete') {
      const payload = item.payload as { id: string; deletedAt: string };
      const { error } = await supabase
        .from('expenses')
        .update({ deleted_at: payload.deletedAt, updated_at: payload.deletedAt })
        .eq('id', payload.id);
      if (error) throw new Error(error.message);
    } else {
      const { expense } = item.payload as { expense: Expense };
      const { error } = await supabase.from('expenses').upsert(
        {
          id: expense.id,
          business_id: expense.businessId,
          title: expense.title,
          category_id: expense.categoryId || null,
          category_name: expense.categoryName,
          amount: expense.amount,
          expense_date: expense.expenseDate,
          payment_method: expense.paymentMethod,
          vendor: expense.vendor,
          description: expense.description,
          receipt_ref: expense.receiptRef,
          created_by: expense.createdBy,
          deleted_at: expense.deletedAt,
          updated_at: expense.updatedAt,
        },
        { onConflict: 'id' }
      );
      if (error) throw new Error(error.message);
    }
  }

  // Record idempotency confirmation in sync_records for non-RPC operations
  if (!skipSyncRecordInsert && item.entityType !== 'sale' && item.entityType !== 'inventory_movement') {
    const { error: syncRecErr } = await supabase.from('sync_records').upsert(
      {
        operation_id: item.operationId,
        business_id: item.businessId,
        entity_type: item.entityType,
        entity_id: item.entityId,
        action: item.action,
        status: 'synced',
      },
      { onConflict: 'operation_id' }
    );
    if (syncRecErr) throw new Error(`Sync record error: ${syncRecErr.message}`);
  }
}

export async function runSyncCycle(options?: {
  forceRetryFailed?: boolean;
  retryRecoverableOnly?: boolean;
  manual?: boolean;
}): Promise<SyncRunResult> {
  if (activeSyncPromise) {
    pendingRerun = true;
    pendingRerunOptions = {
      forceRetryFailed:
        Boolean(pendingRerunOptions?.forceRetryFailed || options?.forceRetryFailed),
      retryRecoverableOnly:
        options?.retryRecoverableOnly ?? pendingRerunOptions?.retryRecoverableOnly,
    };
    return activeSyncPromise;
  }

  activeSyncPromise = (async (): Promise<SyncRunResult> => {
    await recoverStaleSyncingItems();

    if (!isSupabaseConfigured) {
      return {
        mode: 'local_only',
        syncedCount: 0,
        failedCount: 0,
        skippedCount: await db.syncQueue.where('status').anyOf(['pending', 'failed']).count(),
        message:
          'Local-Only Mode: data is safely stored in IndexedDB. Configure Supabase to enable cloud sync.',
      };
    }

    const connectivity = await verifySupabaseReachable();
    if (!connectivity.reachable) {
      return {
        mode: 'supabase',
        syncedCount: 0,
        failedCount: 0,
        skippedCount: await db.syncQueue.where('status').anyOf(['pending', 'failed']).count(),
        message: connectivity.error ?? 'Cloud server is unreachable. Changes remain queued locally.',
      };
    }

    if (!connectivity.schemaReady) {
      return {
        mode: 'supabase',
        syncedCount: 0,
        failedCount: 0,
        skippedCount: await db.syncQueue.where('status').anyOf(['pending', 'failed']).count(),
        message:
          connectivity.error ??
          'Database schema is not applied yet. Run supabase/migrations/001_pesapilot_schema.sql in your Supabase SQL Editor.',
      };
    }

    if (!connectivity.authenticated || !connectivity.userId) {
      return {
        mode: 'supabase',
        syncedCount: 0,
        failedCount: 0,
        skippedCount: await db.syncQueue.where('status').anyOf(['pending', 'failed']).count(),
        message: 'Use the Sign In / Create Account button in the header to sign in and sync pending records.',
      };
    }

    try {
      await ensureCloudBootstrap(connectivity.userId, connectivity.email);
    } catch (err) {
      return {
        mode: 'supabase',
        syncedCount: 0,
        failedCount: 0,
        skippedCount: await db.syncQueue.where('status').anyOf(['pending', 'failed']).count(),
        message: err instanceof Error ? err.message : 'Unable to initialize cloud business.',
      };
    }

    const nowIso = new Date().toISOString();
    const candidates = (
      await db.syncQueue
        .where('status')
        .anyOf(['pending', 'failed'])
        .toArray()
    ).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id ?? 0) - (b.id ?? 0));

    const dueItems = candidates.filter((item) => {
      if (item.status === 'pending') return true;
      if (options?.forceRetryFailed || options?.manual) {
        if (options?.retryRecoverableOnly && item.lastError && isStockConflictError(item.lastError)) {
          return !item.nextRetryAt || item.nextRetryAt <= nowIso;
        }
        return true;
      }
      return !item.nextRetryAt || item.nextRetryAt <= nowIso;
    });

    let syncedCount = 0;
    let failedCount = 0;
    const skippedCount = candidates.length - dueItems.length;
    const reconciledWarnings: string[] = [];
    const businessesToPull = new Set<string>();

    for (const item of dueItems) {
      if (item.id !== undefined) {
        await db.syncQueue.update(item.id, { status: 'syncing', updatedAt: new Date().toISOString() });
      }
      try {
        await dispatchSyncOperation(item, connectivity.userId);
        await markEntitySynced(item);
        await logSyncEvent(
          item.operationId,
          item.entityType,
          item.entityId,
          'success',
          `Synced ${item.entityType} (${item.action})`
        );
        syncedCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown sync error';
        if (item.entityType === 'category' && item.action === 'delete' && isCategoryDependencyConflict(msg)) {
          await reconcileBlockedCategoryDeletion(item, msg);
          reconciledWarnings.push(msg.replace(/^Category dependency conflict:\s*/i, ''));
          businessesToPull.add(item.businessId);
          failedCount++;
          continue;
        }
        const isConflict = isStockConflictError(msg);
        await markEntityFailed(item, msg, isConflict);
        await logSyncEvent(
          item.operationId,
          item.entityType,
          item.entityId,
          isConflict ? 'conflict' : 'error',
          isConflict
            ? `Stock conflict preserved in queue (not discarded): ${msg}`
            : msg
        );
        failedCount++;
      }
    }

    for (const bizId of businessesToPull) {
      await pullFromSupabase(bizId).catch(() => {
        // Best-effort refresh so referencing cloud records appear locally
      });
    }

    const remainingFailedCount = await db.syncQueue.where('status').equals('failed').count();
    const settings = await db.settings.get('app_settings');
    if (settings) {
      await db.settings.put({
        ...settings,
        lastSyncedAt:
          syncedCount > 0 || remainingFailedCount === 0
            ? new Date().toISOString()
            : settings.lastSyncedAt,
        lastSyncError:
          remainingFailedCount > 0
            ? `${remainingFailedCount} operation(s) queued for retry or conflict review.`
            : null,
      });
    }

    return {
      mode: 'supabase',
      syncedCount,
      failedCount,
      skippedCount,
      reconciledWarnings: reconciledWarnings.length > 0 ? reconciledWarnings : undefined,
      message:
        failedCount > 0
          ? `Synced ${syncedCount} item(s), ${failedCount} failed or reconciled.`
          : syncedCount > 0
          ? `Synchronized ${syncedCount} item(s) to Supabase.`
          : 'All business records are up to date.',
    };
  })();

  let result: SyncRunResult;
  try {
    result = await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }

  if (pendingRerun) {
    const nextOpts = pendingRerunOptions ?? undefined;
    pendingRerun = false;
    pendingRerunOptions = null;
    if (await db.syncQueue.where('status').equals('pending').count() > 0 || nextOpts?.forceRetryFailed) {
      return runSyncCycle(nextOpts);
    }
  }

  return result;
}

export async function pullFromSupabase(businessId: string): Promise<{
  pulledCount: number;
  message: string;
}> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const connectivity = await verifySupabaseReachable();
  if (!connectivity.reachable || !connectivity.schemaReady || !connectivity.authenticated) {
    throw new Error(connectivity.error ?? 'Connect and sign in to Supabase first.');
  }

  let targetBusinessId = businessId;

  // Check user memberships to support pulling an existing cloud business on a new device
  const { data: memberships, error: memErr } = await supabase
    .from('business_memberships')
    .select('business_id')
    .eq('is_active', true);
  if (memErr) throw new Error(memErr.message);

  if (memberships && memberships.length > 0) {
    const hasCurrentInCloud = memberships.some((m) => m.business_id === targetBusinessId);
    if (!hasCurrentInCloud) {
      const [prodCount, saleCount, expCount] = await Promise.all([
        db.products.where('businessId').equals(targetBusinessId).count(),
        db.sales.where('businessId').equals(targetBusinessId).count(),
        db.expenses.where('businessId').equals(targetBusinessId).count(),
      ]);
      if (prodCount === 0 && saleCount === 0 && expCount === 0) {
        targetBusinessId = memberships[0].business_id;
        const { data: cloudBiz } = await supabase
          .from('businesses')
          .select('*')
          .eq('id', targetBusinessId)
          .maybeSingle();
        if (cloudBiz) {
          await db.businesses.put({
            id: cloudBiz.id,
            name: cloudBiz.name,
            tagline: cloudBiz.tagline ?? '',
            category: cloudBiz.category ?? 'Retail',
            address: cloudBiz.address ?? '',
            phone: cloudBiz.phone ?? '',
            email: cloudBiz.email ?? '',
            taxId: cloudBiz.tax_id ?? '',
            currency: (cloudBiz.currency as CurrencyCode) ?? 'UGX',
            defaultLowStockThreshold: Number(cloudBiz.default_low_stock_threshold ?? 5),
            createdAt: cloudBiz.created_at,
            updatedAt: cloudBiz.updated_at,
            syncStatus: 'synced',
          });
          await db.settings.update('app_settings', { activeBusinessId: cloudBiz.id });
        }
      }
    }
  }

  const [catRes, prodRes, saleRes, saleItemRes, expRes, movRes] = await Promise.all([
    supabase.from('categories').select('*').eq('business_id', targetBusinessId),
    supabase.from('products').select('*').eq('business_id', targetBusinessId),
    supabase.from('sales').select('*').eq('business_id', targetBusinessId),
    supabase.from('sale_items').select('*').eq('business_id', targetBusinessId),
    supabase.from('expenses').select('*').eq('business_id', targetBusinessId),
    supabase.from('inventory_movements').select('*').eq('business_id', targetBusinessId),
  ]);

  for (const res of [catRes, prodRes, saleRes, saleItemRes, expRes, movRes]) {
    if (res.error) throw new Error(res.error.message);
  }

  let pulledCount = 0;

  await db.transaction(
    'rw',
    [db.categories, db.products, db.sales, db.saleItems, db.expenses, db.inventoryMovements],
    async () => {
      for (const row of catRes.data ?? []) {
        const local = await db.categories.get(row.id);
        if (local && local.syncStatus === 'pending') continue;
        await db.categories.put({
          id: row.id,
          businessId: row.business_id,
          name: row.name,
          type: row.type,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          deletedAt: row.deleted_at,
          syncStatus: 'synced',
        });
        pulledCount++;
      }

      const latestCategories = await db.categories
        .where('businessId')
        .equals(targetBusinessId)
        .toArray();
      const catNameById = new Map<string, string>();
      for (const c of latestCategories) {
        if (!c.deletedAt) {
          catNameById.set(c.id, c.name);
        }
      }

      for (const row of prodRes.data ?? []) {
        const local = await db.products.get(row.id);
        if (local && local.syncStatus === 'pending') {
          const resolvedName = local.categoryId ? catNameById.get(local.categoryId) : undefined;
          if (resolvedName && local.categoryName !== resolvedName) {
            await db.products.update(row.id, { categoryName: resolvedName });
          }
          continue;
        }
        const resolvedName = row.category_id ? catNameById.get(row.category_id) : undefined;
        await db.products.put({
          id: row.id,
          businessId: row.business_id,
          sku: row.sku ?? '',
          name: row.name,
          categoryId: row.category_id ?? '',
          categoryName: resolvedName ?? row.category_name ?? 'General Merchandise',
          unit: row.unit ?? 'pcs',
          purchasePrice: Number(row.purchase_price),
          sellingPrice: Number(row.selling_price),
          stockQuantity: Number(row.stock_quantity),
          lowStockAlert: Number(row.low_stock_alert),
          isActive: Boolean(row.is_active),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          deletedAt: row.deleted_at,
          syncStatus: 'synced',
        });
        pulledCount++;
      }

      for (const row of saleRes.data ?? []) {
        const local = await db.sales.get(row.id);
        if (local && local.syncStatus === 'pending') continue;
        await db.sales.put({
          id: row.id,
          businessId: row.business_id,
          receiptNumber: row.receipt_number,
          idempotencyKey: row.idempotency_key,
          customerName: row.customer_name ?? 'Walk-in Customer',
          customerPhone: row.customer_phone ?? '',
          subtotal: Number(row.subtotal),
          discountType: row.discount_type as DiscountType,
          discountValue: Number(row.discount_value),
          discountAmount: Number(row.discount_amount),
          totalAmount: Number(row.total_amount),
          paymentMethod: row.payment_method as PaymentMethod,
          paymentStatus: row.payment_status as PaymentStatus,
          amountPaid: Number(row.amount_paid),
          changeGiven: Number(row.change_given),
          notes: row.notes ?? '',
          cashierName: row.cashier_name ?? '',
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          syncStatus: 'synced',
        });
        pulledCount++;
      }

      for (const row of saleItemRes.data ?? []) {
        const parentSale = await db.sales.get(row.sale_id);
        if (parentSale && parentSale.syncStatus === 'pending') continue;
        await db.saleItems.put({
          id: row.id,
          saleId: row.sale_id,
          businessId: row.business_id,
          productId: row.product_id,
          productName: row.product_name,
          sku: row.sku ?? '',
          unit: row.unit ?? 'pcs',
          quantity: Number(row.quantity),
          unitPrice: Number(row.unit_price),
          unitCost: Number(row.unit_cost),
          lineTotal: Number(row.line_total),
          createdAt: row.created_at,
        });
      }

      for (const row of expRes.data ?? []) {
        const local = await db.expenses.get(row.id);
        if (local && local.syncStatus === 'pending') {
          const resolvedName = local.categoryId ? catNameById.get(local.categoryId) : undefined;
          if (resolvedName && local.categoryName !== resolvedName) {
            await db.expenses.update(row.id, { categoryName: resolvedName });
          }
          continue;
        }
        const resolvedName = row.category_id ? catNameById.get(row.category_id) : undefined;
        await db.expenses.put({
          id: row.id,
          businessId: row.business_id,
          title: row.title,
          categoryId: row.category_id ?? '',
          categoryName: resolvedName ?? row.category_name ?? 'Other Expenses',
          amount: Number(row.amount),
          expenseDate: row.expense_date,
          paymentMethod: row.payment_method as PaymentMethod,
          vendor: row.vendor ?? '',
          description: row.description ?? '',
          receiptRef: row.receipt_ref ?? '',
          createdBy: row.created_by ?? '',
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          deletedAt: row.deleted_at,
          syncStatus: 'synced',
        });
        pulledCount++;
      }

      for (const row of movRes.data ?? []) {
        const local = await db.inventoryMovements.get(row.id);
        if (local && local.syncStatus === 'pending') continue;
        await db.inventoryMovements.put({
          id: row.id,
          businessId: row.business_id,
          productId: row.product_id,
          productName: row.product_name,
          type: row.type as InventoryMovementType,
          quantityDelta: Number(row.quantity_delta),
          previousStock: Number(row.previous_stock),
          newStock: Number(row.new_stock),
          unitCost: Number(row.unit_cost),
          reason: row.reason ?? '',
          referenceId: row.reference_id,
          createdBy: row.created_by ?? '',
          createdAt: row.created_at,
          syncStatus: 'synced',
        });
      }
    }
  );

  await evaluateInventoryAlertsForBusiness(businessId, { suppressSound: true }).catch(() => {
    // Best-effort alert check after pulling cloud products
  });

  return {
    pulledCount,
    message: `Pulled ${pulledCount} cloud record(s) into local IndexedDB.`,
  };
}

export async function clearSyncedQueueHistory(): Promise<void> {
  await db.syncQueue.where('status').equals('synced').delete();
}
