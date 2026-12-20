import { db } from '../db/database';
import type {
  AppNotification,
  CurrencyCode,
  InventoryMovement,
  NotificationAction,
  NotificationPreferences,
  NotificationSeverity,
  NotificationType,
  Product,
  Sale,
  StockAlertState,
  StockAlertStatus,
} from '../types/models';
import { formatCurrency, generateId } from '../utils/formatters';
import { playAlertSound, type AlertSoundKind } from '../utils/sound';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  lowStockAlerts: true,
  outOfStockAlerts: true,
  saleNotifications: true,
  syncWarnings: true,
  soundEnabled: true,
};

export function resolveNotificationPreferences(
  prefs?: Partial<NotificationPreferences> | null
): NotificationPreferences {
  return {
    lowStockAlerts: prefs?.lowStockAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.lowStockAlerts,
    outOfStockAlerts: prefs?.outOfStockAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.outOfStockAlerts,
    saleNotifications: prefs?.saleNotifications ?? DEFAULT_NOTIFICATION_PREFERENCES.saleNotifications,
    syncWarnings: prefs?.syncWarnings ?? DEFAULT_NOTIFICATION_PREFERENCES.syncWarnings,
    soundEnabled: prefs?.soundEnabled ?? DEFAULT_NOTIFICATION_PREFERENCES.soundEnabled,
  };
}

async function getActiveNotificationPrefs(): Promise<NotificationPreferences> {
  const settings = await db.settings.get('app_settings');
  return resolveNotificationPreferences(settings?.preferences.notifications);
}

function getStockStatus(stockQuantity: number, lowStockAlert: number): StockAlertStatus {
  if (stockQuantity <= 0) return 'out';
  if (stockQuantity <= lowStockAlert) return 'low';
  return 'normal';
}

function makeStockStateKey(businessId: string, productId: string): string {
  return `${businessId}:${productId}`;
}

function isPreferenceEnabledForType(
  prefs: NotificationPreferences,
  type: NotificationType
): boolean {
  switch (type) {
    case 'low_stock':
      return prefs.lowStockAlerts;
    case 'out_of_stock':
      return prefs.outOfStockAlerts;
    case 'sale_completed':
      return prefs.saleNotifications;
    case 'sync_conflict':
      return prefs.syncWarnings;
    case 'inventory_adjustment':
      return prefs.lowStockAlerts || prefs.outOfStockAlerts;
    default:
      return true;
  }
}

interface CreateNotificationInput {
  businessId: string;
  businessName: string;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  eventKey: string;
  productId?: string;
  productName?: string;
  currentStock?: number;
  minStock?: number;
  unit?: string;
  action?: NotificationAction;
  soundKind?: AlertSoundKind;
  suppressSound?: boolean;
}

/**
 * Inserts a business-scoped notification only if its eventKey does not already exist
 * for that business. Plays an optional sound only for newly created unread alerts.
 */
export async function createNotification(
  input: CreateNotificationInput
): Promise<AppNotification | null> {
  const prefs = await getActiveNotificationPrefs();
  if (!isPreferenceEnabledForType(prefs, input.type)) {
    return null;
  }

  const existing = await db.notifications
    .where('eventKey')
    .equals(input.eventKey)
    .filter((n) => n.businessId === input.businessId)
    .first();

  if (existing) {
    return null;
  }

  const notification: AppNotification = {
    id: generateId(),
    businessId: input.businessId,
    businessName: input.businessName,
    type: input.type,
    severity: input.severity,
    title: input.title,
    message: input.message,
    eventKey: input.eventKey,
    productId: input.productId,
    productName: input.productName,
    currentStock: input.currentStock,
    minStock: input.minStock,
    unit: input.unit,
    read: false,
    createdAt: new Date().toISOString(),
    readAt: null,
    action: input.action,
  };

  await db.notifications.put(notification);

  if (prefs.soundEnabled && !input.suppressSound && input.soundKind) {
    playAlertSound(input.soundKind);
  }

  return notification;
}

/**
 * Evaluates current inventory stock levels for a single business using persistent
 * per-product state tracking (`stockAlertStates`).
 *
 * Deduplication guarantees:
 * - Refreshing the dashboard or reloading inventory never duplicates alerts.
 * - A new alert is generated ONLY when a product transitions into `low` or `out`
 *   (or on its first-ever evaluation if already in that condition).
 * - Restocking above the minimum resets state to `normal`, so a future depletion
 *   triggers a fresh alert.
 */
export async function evaluateInventoryAlertsForBusiness(
  businessId: string,
  options?: { suppressSound?: boolean; productsOverride?: Product[] }
): Promise<AppNotification[]> {
  const [business, prefs] = await Promise.all([
    db.businesses.get(businessId),
    getActiveNotificationPrefs(),
  ]);
  const businessName = business?.name ?? 'Your Business';

  const products =
    options?.productsOverride ??
    (await db.products
      .where('businessId')
      .equals(businessId)
      .filter((p) => !p.deletedAt && p.isActive)
      .toArray());

  const existingStates = await db.stockAlertStates
    .where('businessId')
    .equals(businessId)
    .toArray();
  const stateMap = new Map<string, StockAlertState>();
  for (const s of existingStates) {
    stateMap.set(s.key, s);
  }

  const created: AppNotification[] = [];
  let highestSoundToPlay: AlertSoundKind | null = null;
  const now = new Date().toISOString();
  const statesToSave: StockAlertState[] = [];

  for (const product of products) {
    const key = makeStockStateKey(businessId, product.id);
    const prev = stateMap.get(key);
    const nextStatus = getStockStatus(product.stockQuantity, product.lowStockAlert);

    const nextState: StockAlertState = {
      key,
      businessId,
      productId: product.id,
      status: nextStatus,
      lastStock: product.stockQuantity,
      lastThreshold: product.lowStockAlert,
      updatedAt: now,
    };

    const changedState =
      !prev ||
      prev.status !== nextStatus ||
      prev.lastStock !== product.stockQuantity ||
      prev.lastThreshold !== product.lowStockAlert;

    if (changedState) {
      statesToSave.push(nextState);
    }

    // No transition into an alert condition
    if (prev && prev.status === nextStatus) {
      continue;
    }

    // Recovery to healthy stock resets state silently so future drops re-alert
    if (nextStatus === 'normal') {
      continue;
    }

    // Transitioning out -> low during a partial restock updates state quietly without alert noise
    if (prev?.status === 'out' && nextStatus === 'low') {
      continue;
    }

    const cycleStamp = `${prev?.status ?? 'init'}_to_${nextStatus}_${nextStatus === 'out' ? '0' : product.stockQuantity}_${product.updatedAt}`;
    const eventKey = `${nextStatus === 'out' ? 'out_of_stock' : 'low_stock'}:${businessId}:${product.id}:${cycleStamp}`;

    if (nextStatus === 'out') {
      if (!prefs.outOfStockAlerts) continue;
      const note = await createNotification({
        businessId,
        businessName,
        type: 'out_of_stock',
        severity: 'critical',
        title: `Out of Stock: ${product.name}`,
        message: `${product.name} is completely out of stock (0 ${product.unit}) at ${businessName}. Restock now to resume sales.`,
        eventKey,
        productId: product.id,
        productName: product.name,
        currentStock: product.stockQuantity,
        minStock: product.lowStockAlert,
        unit: product.unit,
        action: {
          label: 'Restock',
          page: 'inventory',
          productId: product.id,
          mode: 'restock',
        },
        suppressSound: true, // Sound played once at end with highest priority
      });
      if (note) {
        created.push(note);
        highestSoundToPlay = 'out_of_stock';
      }
    } else if (nextStatus === 'low') {
      if (!prefs.lowStockAlerts) continue;
      const note = await createNotification({
        businessId,
        businessName,
        type: 'low_stock',
        severity: 'warning',
        title: `Low Stock: ${product.name}`,
        message: `${product.stockQuantity} ${product.unit} remaining (minimum alert level: ${product.lowStockAlert}).`,
        eventKey,
        productId: product.id,
        productName: product.name,
        currentStock: product.stockQuantity,
        minStock: product.lowStockAlert,
        unit: product.unit,
        action: {
          label: 'Open in Inventory',
          page: 'inventory',
          productId: product.id,
          mode: 'view',
        },
        suppressSound: true,
      });
      if (note) {
        created.push(note);
        if (!highestSoundToPlay) highestSoundToPlay = 'low_stock';
      }
    }
  }

  if (statesToSave.length > 0) {
    await db.stockAlertStates.bulkPut(statesToSave);
  }

  if (highestSoundToPlay && prefs.soundEnabled && !options?.suppressSound) {
    playAlertSound(highestSoundToPlay);
  }

  return created;
}

export async function notifySaleCompleted(
  businessId: string,
  sale: Sale,
  itemCount: number,
  currency: CurrencyCode
): Promise<AppNotification | null> {
  const business = await db.businesses.get(businessId);
  const businessName = business?.name ?? 'Your Business';
  return createNotification({
    businessId,
    businessName,
    type: 'sale_completed',
    severity: 'success',
    title: `Sale Completed: ${sale.receiptNumber}`,
    message: `${formatCurrency(sale.totalAmount, currency)} (${itemCount} item${itemCount === 1 ? '' : 's'}) · ${sale.customerName}. Recorded locally.`,
    eventKey: `sale_completed:${businessId}:${sale.id}`,
    action: {
      label: 'View Sales',
      page: 'sales',
    },
    soundKind: 'sale',
  });
}

export async function notifyInventoryAdjustment(
  businessId: string,
  movement: InventoryMovement
): Promise<AppNotification | null> {
  if (movement.type === 'initial' || movement.type === 'sale') {
    return null;
  }
  const business = await db.businesses.get(businessId);
  const businessName = business?.name ?? 'Your Business';
  const sign = movement.quantityDelta > 0 ? `+${movement.quantityDelta}` : `${movement.quantityDelta}`;
  const isDamage = movement.type === 'damage';
  const label =
    movement.type === 'restock'
      ? 'Stock Restocked'
      : movement.type === 'return'
      ? 'Customer Return Logged'
      : isDamage
      ? 'Damaged Stock Recorded'
      : 'Stock Adjusted';

  return createNotification({
    businessId,
    businessName,
    type: 'inventory_adjustment',
    severity: isDamage ? 'warning' : 'info',
    title: `${label}: ${movement.productName}`,
    message: `${sign} units (new balance: ${movement.newStock}).${movement.reason ? ` ${movement.reason}` : ''}`,
    eventKey: `inv_adj:${businessId}:${movement.id}`,
    productId: movement.productId,
    productName: movement.productName,
    currentStock: movement.newStock,
    action: {
      label: 'Open in Inventory',
      page: 'inventory',
      productId: movement.productId,
      mode: 'view',
    },
    suppressSound: true, // Stock alert transitions already emit sound if threshold crossed
  });
}

export async function notifySyncConflict(
  businessId: string,
  operationId: string,
  entityType: string,
  detail: string
): Promise<AppNotification | null> {
  const business = await db.businesses.get(businessId);
  const businessName = business?.name ?? 'Your Business';
  return createNotification({
    businessId,
    businessName,
    type: 'sync_conflict',
    severity: 'critical',
    title: `Sync Conflict Needs Review`,
    message: `A ${entityType.replace('_', ' ')} change could not be applied automatically and remains safely queued: ${detail}`,
    eventKey: `sync_conflict:${businessId}:${operationId}`,
    action: {
      label: 'Check Inventory',
      page: entityType === 'sale' ? 'sales' : 'inventory',
    },
    soundKind: 'low_stock',
  });
}

export async function markNotificationRead(id: string): Promise<void> {
  await db.notifications.update(id, {
    read: true,
    readAt: new Date().toISOString(),
  });
}

export async function markAllNotificationsRead(businessId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.notifications
    .where('businessId')
    .equals(businessId)
    .filter((n) => !n.read)
    .modify({ read: true, readAt: now });
}

export async function clearReadNotifications(businessId: string): Promise<void> {
  await db.notifications
    .where('businessId')
    .equals(businessId)
    .filter((n) => n.read)
    .delete();
}

export function formatRelativeNotificationTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
