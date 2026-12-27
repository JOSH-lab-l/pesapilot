import { db } from '../db/database';
import type {
  AppNotification,
  NotificationAction,
  NotificationPreferences,
  NotificationSeverity,
  NotificationType,
  Product,
  StockAlertState,
  StockAlertStatus,
} from '../types/models';
import { generateId } from '../utils/formatters';
import { playLowStockSound } from '../utils/sound';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  lowStockAlerts: true,
  soundEnabled: true,
};

export function resolveNotificationPreferences(
  prefs?: Partial<NotificationPreferences> | null
): NotificationPreferences {
  return {
    lowStockAlerts: prefs?.lowStockAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.lowStockAlerts,
    soundEnabled: prefs?.soundEnabled ?? DEFAULT_NOTIFICATION_PREFERENCES.soundEnabled,
  };
}

function getStockStatus(stockQuantity: number, lowStockAlert: number): StockAlertStatus {
  return stockQuantity <= lowStockAlert ? 'low' : 'normal';
}

function normalizeStoredStatus(status: StockAlertStatus | string | undefined): StockAlertStatus | null {
  if (!status) return null;
  // Treat legacy 'out' alert states as already-notified 'low' to prevent duplicate migration alerts
  if (status === 'low' || status === 'out') return 'low';
  if (status === 'normal') return 'normal';
  return null;
}

function makeStockStateKey(businessId: string, productId: string): string {
  return `${businessId}:${productId}`;
}

function buildLowStockMessage(product: Product): string {
  if (product.stockQuantity <= 0) {
    return `Current stock: 0 ${product.unit} (threshold: ${product.lowStockAlert}). Restock soon.`;
  }
  return `Current stock: ${product.stockQuantity} ${product.unit} (threshold: ${product.lowStockAlert}).`;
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
  suppressSound?: boolean;
}

/**
 * Inserts a business-scoped low-stock notification only if its eventKey does not already exist
 * for that business. Plays the shared two-tone chime only for newly created unread alerts.
 */
export async function createNotification(
  input: CreateNotificationInput
): Promise<AppNotification | null> {
  if (input.type !== 'low_stock') {
    return null;
  }

  let created: AppNotification | null = null;
  let shouldPlaySound = false;

  await db.transaction('rw', [db.notifications, db.settings], async () => {
    const settings = await db.settings.get('app_settings');
    const prefs = resolveNotificationPreferences(settings?.preferences.notifications);
    if (!prefs.lowStockAlerts) {
      return;
    }

    const existing = await db.notifications
      .where('eventKey')
      .equals(input.eventKey)
      .filter((n) => n.businessId === input.businessId)
      .first();

    if (existing) {
      return;
    }

    const notification: AppNotification = {
      id: generateId(),
      businessId: input.businessId,
      businessName: input.businessName,
      type: 'low_stock',
      severity: 'warning',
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
    created = notification;
    shouldPlaySound = prefs.soundEnabled && !input.suppressSound;
  });

  if (shouldPlaySound) {
    playLowStockSound();
  }

  return created;
}

/**
 * Evaluates current inventory stock levels for a single business atomically inside a Dexie
 * read-write transaction using persistent per-product state tracking (`stockAlertStates`).
 *
 * Scope & deduplication guarantees:
 * - Only `low_stock` notifications are ever created (including when stock hits 0 and is <= threshold).
 * - Runs atomically in a Dexie transaction so overlapping offline/online/sync calls cannot duplicate alerts.
 * - A new alert is generated ONLY on transition from `normal` -> `low` (or first-ever evaluation if already low).
 * - Legacy stored `out` states normalize silently to `low` without re-alerting.
 * - Restocking above the threshold (or lowering threshold below stock) resets state to `normal` silently,
 *   allowing future drops into low stock to alert again.
 * - Threshold edits that keep a product in `low` do not duplicate alerts; raising a threshold so a
 *   `normal` product becomes `low` triggers one alert.
 */
export async function evaluateInventoryAlertsForBusiness(
  businessId: string,
  options?: { suppressSound?: boolean; productsOverride?: Product[] }
): Promise<AppNotification[]> {
  const created: AppNotification[] = [];
  let shouldPlaySound = false;

  await db.transaction(
    'rw',
    [db.businesses, db.products, db.stockAlertStates, db.notifications, db.settings],
    async () => {
      const [business, settings] = await Promise.all([
        db.businesses.get(businessId),
        db.settings.get('app_settings'),
      ]);
      const prefs = resolveNotificationPreferences(settings?.preferences.notifications);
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

      const now = new Date().toISOString();
      const statesToSave: StockAlertState[] = [];
      const notificationsToSave: AppNotification[] = [];

      for (const product of products) {
        const key = makeStockStateKey(businessId, product.id);
        const prev = stateMap.get(key);
        const prevStatus = normalizeStoredStatus(prev?.status);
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

        // Recovery to healthy stock resets state silently so future drops re-alert
        if (nextStatus === 'normal') {
          continue;
        }

        // Already alerted in this low-stock cycle (including legacy 'out' rows)
        if (prevStatus === 'low') {
          continue;
        }

        if (!prefs.lowStockAlerts) {
          continue;
        }

        const eventKey = `low_stock:${businessId}:${product.id}:${prev?.updatedAt ?? 'init'}:${product.updatedAt}`;
        const existingNote = await db.notifications
          .where('eventKey')
          .equals(eventKey)
          .filter((n) => n.businessId === businessId)
          .first();

        if (existingNote) {
          continue;
        }

        const notification: AppNotification = {
          id: generateId(),
          businessId,
          businessName,
          type: 'low_stock',
          severity: 'warning',
          title: `Low Stock: ${product.name}`,
          message: buildLowStockMessage(product),
          eventKey,
          productId: product.id,
          productName: product.name,
          currentStock: product.stockQuantity,
          minStock: product.lowStockAlert,
          unit: product.unit,
          read: false,
          createdAt: now,
          readAt: null,
          action: {
            label: 'Restock',
            page: 'inventory',
            productId: product.id,
            mode: 'restock',
          },
        };

        notificationsToSave.push(notification);
        created.push(notification);
      }

      if (statesToSave.length > 0) {
        await db.stockAlertStates.bulkPut(statesToSave);
      }

      if (notificationsToSave.length > 0) {
        await db.notifications.bulkPut(notificationsToSave);
      }

      shouldPlaySound =
        created.length > 0 && prefs.soundEnabled && !options?.suppressSound;
    }
  );

  if (shouldPlaySound) {
    playLowStockSound();
  }

  return created;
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
    .filter((n) => n.type === 'low_stock' && !n.read)
    .modify({ read: true, readAt: now });
}

export async function clearReadNotifications(businessId: string): Promise<void> {
  await db.notifications
    .where('businessId')
    .equals(businessId)
    .filter((n) => n.type === 'low_stock' && n.read)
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
