import Dexie, { type Table } from 'dexie';
import type {
  AppNotification,
  AppSettings,
  BusinessProfile,
  Category,
  Expense,
  InventoryMovement,
  Product,
  Sale,
  SaleItem,
  StockAlertState,
  SyncLog,
  SyncQueueItem,
} from '../types/models';
import { generateId } from '../utils/formatters';

export class PesaPilotDatabase extends Dexie {
  businesses!: Table<BusinessProfile, string>;
  categories!: Table<Category, string>;
  products!: Table<Product, string>;
  inventoryMovements!: Table<InventoryMovement, string>;
  sales!: Table<Sale, string>;
  saleItems!: Table<SaleItem, string>;
  expenses!: Table<Expense, string>;
  syncQueue!: Table<SyncQueueItem, number>;
  syncLogs!: Table<SyncLog, string>;
  settings!: Table<AppSettings, string>;
  notifications!: Table<AppNotification, string>;
  stockAlertStates!: Table<StockAlertState, string>;

  constructor() {
    super('pesapilot_db');
    this.version(1).stores({
      businesses: 'id, name, updatedAt, syncStatus',
      categories: 'id, businessId, type, name, deletedAt, syncStatus',
      products: 'id, businessId, sku, name, categoryId, stockQuantity, deletedAt, syncStatus',
      inventoryMovements: 'id, businessId, productId, type, referenceId, createdAt, syncStatus',
      sales: 'id, businessId, receiptNumber, idempotencyKey, paymentMethod, paymentStatus, createdAt, syncStatus',
      saleItems: 'id, saleId, businessId, productId, createdAt',
      expenses: 'id, businessId, categoryId, expenseDate, deletedAt, createdAt, syncStatus',
      syncQueue: '++id, operationId, businessId, entityType, entityId, status, createdAt',
      syncLogs: 'id, operationId, entityType, status, timestamp',
      settings: 'id',
    });
    this.version(2).stores({
      businesses: 'id, name, updatedAt, syncStatus',
      categories: 'id, businessId, type, name, deletedAt, syncStatus',
      products: 'id, businessId, sku, name, categoryId, stockQuantity, deletedAt, syncStatus',
      inventoryMovements: 'id, businessId, productId, type, referenceId, createdAt, syncStatus',
      sales: 'id, businessId, receiptNumber, idempotencyKey, paymentMethod, paymentStatus, createdAt, syncStatus',
      saleItems: 'id, saleId, businessId, productId, createdAt',
      expenses: 'id, businessId, categoryId, expenseDate, deletedAt, createdAt, syncStatus',
      syncQueue: '++id, operationId, businessId, entityType, entityId, status, createdAt',
      syncLogs: 'id, operationId, entityType, status, timestamp',
      settings: 'id',
      notifications: 'id, businessId, type, severity, read, eventKey, productId, createdAt',
      stockAlertStates: 'key, businessId, productId, status',
    });
  }
}

export const db = new PesaPilotDatabase();

export const DEFAULT_BUSINESS_ID = 'biz_default_primary';

const DEFAULT_PRODUCT_CATEGORIES = [
  'Beverages',
  'Groceries & Staples',
  'Personal Care',
  'Household Supplies',
  'Electronics & Accessories',
  'General Merchandise',
];

const DEFAULT_EXPENSE_CATEGORIES = [
  'Inventory Restock',
  'Rent & Premises',
  'Utilities & Internet',
  'Transport & Delivery',
  'Staff & Wages',
  'Marketing & Airtime',
  'Equipment & Repairs',
  'Other Expenses',
];

let initPromise: Promise<void> | null = null;

export async function ensureDatabaseInitialized(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const existingSettings = await db.settings.get('app_settings');
    const targetBusinessId = existingSettings?.activeBusinessId ?? generateId();
    const existingBusiness =
      (await db.businesses.get(targetBusinessId)) ??
      (await db.businesses.toCollection().first());
    const activeBusinessId = existingBusiness?.id ?? targetBusinessId;
    const now = new Date().toISOString();

    if (!existingBusiness) {
      await db.businesses.put({
        id: activeBusinessId,
        name: 'Kampala Central Store',
        tagline: 'Quality Everyday Goods',
        category: 'Retail & General Trade',
        address: 'Plot 14, Market Street',
        phone: '+256 700 000 000',
        email: 'sales@examplebusiness.com',
        taxId: '',
        currency: 'UGX',
        defaultLowStockThreshold: 5,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
      });
    }

    if (!existingSettings) {
      await db.settings.put({
        id: 'app_settings',
        activeBusinessId,
        userProfile: {
          name: 'Business Owner',
          email: '',
          phone: '',
          role: 'Owner',
        },
        preferences: {
          autoSync: true,
          receiptFooter: 'Thank you for your business! Goods once sold are accepted back only with a valid receipt.',
          showOutOfStockInPos: true,
          compactTables: false,
          theme: 'system',
          notifications: {
            lowStockAlerts: true,
            outOfStockAlerts: true,
            saleNotifications: true,
            syncWarnings: true,
            soundEnabled: true,
          },
        },
        lastSyncedAt: null,
        lastSyncError: null,
        cloudUserId: null,
        cloudEmail: null,
      });
    } else if (existingSettings.preferences.autoSync !== true) {
      await db.settings.put({
        ...existingSettings,
        preferences: {
          ...existingSettings.preferences,
          autoSync: true,
        },
      });
    }

    const categoryCount = await db.categories.count();
    if (categoryCount === 0) {
      const productCats: Category[] = DEFAULT_PRODUCT_CATEGORIES.map((name) => ({
        id: generateId(),
        businessId: activeBusinessId,
        name,
        type: 'product',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      }));
      const expenseCats: Category[] = DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
        id: generateId(),
        businessId: activeBusinessId,
        name,
        type: 'expense',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      }));
      await db.categories.bulkPut([...productCats, ...expenseCats]);
    }
  })();

  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

export async function loadStarterProducts(businessId: string): Promise<number> {
  const categories = await db.categories
    .where('businessId')
    .equals(businessId)
    .filter((c) => c.type === 'product' && !c.deletedAt)
    .toArray();

  const findCat = (keyword: string) =>
    categories.find((c) => c.name.toLowerCase().includes(keyword.toLowerCase())) ?? categories[0];

  const now = new Date().toISOString();
  const starterItems = [
    {
      sku: 'BEV-500',
      name: 'Rwenzori Mineral Water 500ml',
      cat: findCat('Beverages'),
      unit: 'bottle',
      purchasePrice: 700,
      sellingPrice: 1200,
      stockQuantity: 48,
      lowStockAlert: 12,
    },
    {
      sku: 'GRO-101',
      name: 'Kakira Brown Sugar 1kg',
      cat: findCat('Groceries'),
      unit: 'pack',
      purchasePrice: 3800,
      sellingPrice: 4600,
      stockQuantity: 24,
      lowStockAlert: 6,
    },
    {
      sku: 'GRO-204',
      name: 'Fortune Cooking Oil 1L',
      cat: findCat('Groceries'),
      unit: 'bottle',
      purchasePrice: 7200,
      sellingPrice: 8800,
      stockQuantity: 15,
      lowStockAlert: 5,
    },
    {
      sku: 'GRO-309',
      name: 'Super Basmati Rice 2kg',
      cat: findCat('Groceries'),
      unit: 'bag',
      purchasePrice: 9500,
      sellingPrice: 12000,
      stockQuantity: 4,
      lowStockAlert: 6,
    },
    {
      sku: 'HOM-412',
      name: 'White Star Laundry Bar Soap',
      cat: findCat('Household'),
      unit: 'bar',
      purchasePrice: 3200,
      sellingPrice: 4000,
      stockQuantity: 30,
      lowStockAlert: 8,
    },
    {
      sku: 'ELC-801',
      name: 'Type-C Fast Charging Cable',
      cat: findCat('Electronics'),
      unit: 'pcs',
      purchasePrice: 8000,
      sellingPrice: 15000,
      stockQuantity: 10,
      lowStockAlert: 3,
    },
  ];

  const existingSkus = new Set(
    (await db.products.where('businessId').equals(businessId).toArray()).map((p) => p.sku)
  );

  let added = 0;
  await db.transaction(
    'rw',
    [db.products, db.inventoryMovements, db.syncQueue],
    async () => {
      for (const item of starterItems) {
        if (existingSkus.has(item.sku)) continue;
        const productId = generateId();
        const product: Product = {
          id: productId,
          businessId,
          sku: item.sku,
          name: item.name,
          categoryId: item.cat?.id ?? '',
          categoryName: item.cat?.name ?? 'General Merchandise',
          unit: item.unit,
          purchasePrice: item.purchasePrice,
          sellingPrice: item.sellingPrice,
          stockQuantity: item.stockQuantity,
          lowStockAlert: item.lowStockAlert,
          isActive: true,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          syncStatus: 'pending',
        };
        await db.products.put(product);

        const movement: InventoryMovement = {
          id: generateId(),
          businessId,
          productId,
          productName: item.name,
          type: 'initial',
          quantityDelta: item.stockQuantity,
          previousStock: 0,
          newStock: item.stockQuantity,
          unitCost: item.purchasePrice,
          reason: 'Starter catalog opening stock',
          referenceId: null,
          createdBy: 'System Setup',
          createdAt: now,
          syncStatus: 'pending',
        };
        await db.inventoryMovements.put(movement);

        await db.syncQueue.add({
          operationId: generateId(),
          businessId,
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
        added++;
      }
    }
  );
  return added;
}

export async function clearAllLocalData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.products,
      db.inventoryMovements,
      db.sales,
      db.saleItems,
      db.expenses,
      db.syncQueue,
      db.syncLogs,
      db.notifications,
      db.stockAlertStates,
    ],
    async () => {
      await Promise.all([
        db.products.clear(),
        db.inventoryMovements.clear(),
        db.sales.clear(),
        db.saleItems.clear(),
        db.expenses.clear(),
        db.syncQueue.clear(),
        db.syncLogs.clear(),
        db.notifications.clear(),
        db.stockAlertStates.clear(),
      ]);
    }
  );
}

export async function exportLocalBackup(): Promise<string> {
  const [
    businesses,
    categories,
    products,
    inventoryMovements,
    sales,
    saleItems,
    expenses,
    settings,
    notifications,
    stockAlertStates,
  ] = await Promise.all([
    db.businesses.toArray(),
    db.categories.toArray(),
    db.products.toArray(),
    db.inventoryMovements.toArray(),
    db.sales.toArray(),
    db.saleItems.toArray(),
    db.expenses.toArray(),
    db.settings.toArray(),
    db.notifications.toArray(),
    db.stockAlertStates.toArray(),
  ]);

  return JSON.stringify(
    {
      app: 'PesaPilot',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: {
        businesses,
        categories,
        products,
        inventoryMovements,
        sales,
        saleItems,
        expenses,
        settings,
        notifications,
        stockAlertStates,
      },
    },
    null,
    2
  );
}

export async function importLocalBackup(jsonText: string): Promise<void> {
  const parsed = JSON.parse(jsonText);
  if (!parsed || parsed.app !== 'PesaPilot' || !parsed.data) {
    throw new Error('Invalid PesaPilot backup file.');
  }
  const d = parsed.data;
  await db.transaction(
    'rw',
    [
      db.businesses,
      db.categories,
      db.products,
      db.inventoryMovements,
      db.sales,
      db.saleItems,
      db.expenses,
      db.settings,
      db.notifications,
      db.stockAlertStates,
    ],
    async () => {
      if (Array.isArray(d.businesses)) await db.businesses.bulkPut(d.businesses);
      if (Array.isArray(d.categories)) await db.categories.bulkPut(d.categories);
      if (Array.isArray(d.products)) await db.products.bulkPut(d.products);
      if (Array.isArray(d.inventoryMovements)) await db.inventoryMovements.bulkPut(d.inventoryMovements);
      if (Array.isArray(d.sales)) await db.sales.bulkPut(d.sales);
      if (Array.isArray(d.saleItems)) await db.saleItems.bulkPut(d.saleItems);
      if (Array.isArray(d.expenses)) await db.expenses.bulkPut(d.expenses);
      if (Array.isArray(d.settings)) await db.settings.bulkPut(d.settings);
      if (Array.isArray(d.notifications)) await db.notifications.bulkPut(d.notifications);
      if (Array.isArray(d.stockAlertStates)) await db.stockAlertStates.bulkPut(d.stockAlertStates);
    }
  );
}
