export type NavPage =
  | 'dashboard'
  | 'inventory'
  | 'pos'
  | 'sales'
  | 'expenses'
  | 'reports'
  | 'settings';

export type SyncStatus = 'synced' | 'pending' | 'failed';

export type PaymentMethod =
  | 'cash'
  | 'mobile_money'
  | 'card'
  | 'bank_transfer'
  | 'credit';

export type PaymentStatus = 'paid' | 'partial' | 'pending';

export type DiscountType = 'fixed' | 'percent';

export type InventoryMovementType =
  | 'initial'
  | 'restock'
  | 'sale'
  | 'adjustment'
  | 'damage'
  | 'return';

export type CurrencyCode = 'UGX' | 'KES' | 'TZS' | 'RWF' | 'USD' | 'EUR' | 'GBP';

export interface BusinessProfile {
  id: string;
  name: string;
  tagline: string;
  category: string;
  address: string;
  phone: string;
  email: string;
  taxId: string;
  currency: CurrencyCode;
  defaultLowStockThreshold: number;
  createdAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
}

export interface Category {
  id: string;
  businessId: string;
  name: string;
  type: 'product' | 'expense';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  syncStatus: SyncStatus;
}

export interface Product {
  id: string;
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
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  syncStatus: SyncStatus;
}

export interface InventoryMovement {
  id: string;
  businessId: string;
  productId: string;
  productName: string;
  type: InventoryMovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  unitCost: number;
  reason: string;
  referenceId: string | null;
  createdBy: string;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface Sale {
  id: string;
  businessId: string;
  receiptNumber: string;
  idempotencyKey: string;
  customerName: string;
  customerPhone: string;
  subtotal: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  changeGiven: number;
  notes: string;
  cashierName: string;
  createdAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
}

export interface SaleItem {
  id: string;
  saleId: string;
  businessId: string;
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
  createdAt: string;
}

export interface Expense {
  id: string;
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
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  syncStatus: SyncStatus;
}

export type SyncEntityType =
  | 'business'
  | 'category'
  | 'product'
  | 'inventory_movement'
  | 'sale'
  | 'expense';

export type SyncActionType =
  | 'upsert'
  | 'delete'
  | 'record_sale'
  | 'adjust_stock';

export interface SyncQueueItem {
  id?: number;
  operationId: string;
  businessId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payload: Record<string, unknown>;
  status: 'pending' | 'syncing' | 'failed' | 'synced';
  attempts: number;
  lastError: string | null;
  nextRetryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncLog {
  id: string;
  operationId: string;
  entityType: SyncEntityType;
  entityId: string;
  status: 'success' | 'error' | 'conflict' | 'skipped';
  message: string;
  timestamp: string;
}

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  role: 'Owner' | 'Manager' | 'Cashier';
}

export type ThemePreference = 'light' | 'dark' | 'system';

export type NotificationType =
  | 'low_stock'
  | 'out_of_stock'
  | 'sale_completed'
  | 'inventory_adjustment'
  | 'sync_conflict';

export type NotificationSeverity = 'info' | 'warning' | 'critical' | 'success';

export type StockAlertStatus = 'normal' | 'low' | 'out';

export interface NotificationPreferences {
  lowStockAlerts: boolean;
  outOfStockAlerts: boolean;
  saleNotifications: boolean;
  syncWarnings: boolean;
  soundEnabled: boolean;
}

export interface NotificationAction {
  label: string;
  page: NavPage;
  productId?: string;
  mode?: 'view' | 'restock';
  stockFilter?: 'all' | 'in_stock' | 'low' | 'out';
  settingsSection?: 'appearance-section' | 'notifications-section' | 'business-profile-section' | 'account-profile-section';
}

export interface AppNotification {
  id: string;
  businessId: string;
  businessName: string;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  /** Stable deduplication key scoped per business to prevent duplicate alerts */
  eventKey: string;
  productId?: string;
  productName?: string;
  currentStock?: number;
  minStock?: number;
  unit?: string;
  read: boolean;
  createdAt: string;
  readAt: string | null;
  action?: NotificationAction;
}

export interface StockAlertState {
  /** Composite key: `${businessId}:${productId}` */
  key: string;
  businessId: string;
  productId: string;
  status: StockAlertStatus;
  lastStock: number;
  lastThreshold: number;
  updatedAt: string;
}

export interface NavigationTarget {
  page: NavPage;
  productId?: string;
  mode?: 'view' | 'restock';
  stockFilter?: 'all' | 'in_stock' | 'low' | 'out';
  settingsSection?: 'appearance-section' | 'notifications-section' | 'business-profile-section' | 'account-profile-section';
  nonce: number;
}

export interface AppPreferences {
  autoSync: boolean;
  receiptFooter: string;
  showOutOfStockInPos: boolean;
  compactTables: boolean;
  theme?: ThemePreference;
  notifications?: NotificationPreferences;
}

export interface ScopedUserProfile extends UserProfile {
  userId: string;
  businessId: string | null;
  updatedAt: string;
}

export interface AppSettings {
  id: 'app_settings';
  activeBusinessId: string;
  userProfile: UserProfile;
  userProfilesById?: Record<string, ScopedUserProfile>;
  preferences: AppPreferences;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  cloudUserId: string | null;
  cloudEmail: string | null;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface DateRangeFilter {
  preset: 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
  startDate: string;
  endDate: string;
}
