import React, { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Layout } from './components/Layout';
import { SyncStatusModal } from './components/SyncStatusModal';
import { ToastProvider, useToast } from './components/ToastProvider';
import { DEFAULT_BUSINESS_ID, db, ensureDatabaseInitialized } from './db/database';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { DashboardPage } from './pages/DashboardPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { InventoryPage } from './pages/InventoryPage';
import { PosPage } from './pages/PosPage';
import { ReportsPage } from './pages/ReportsPage';
import { SalesPage } from './pages/SalesPage';
import { SettingsPage } from './pages/SettingsPage';
import { getSupabaseClient } from './lib/supabase';
import { runSyncCycle } from './services/syncEngine';
import type { NavPage } from './types/models';

function PesaPilotShell() {
  const { notify } = useToast();
  const isOnline = useNetworkStatus();
  const [ready, setReady] = useState(false);
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  useEffect(() => {
    ensureDatabaseInitialized().then(() => setReady(true));
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !ready) return;

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      await db.settings.update('app_settings', {
        cloudUserId: session?.user?.id ?? null,
        cloudEmail: session?.user?.email ?? null,
      });
      if (session?.user && isOnline) {
        runSyncCycle({ manual: false });
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [ready, isOnline]);

  const settings = useLiveQuery(() => db.settings.get('app_settings'), []);
  const business = useLiveQuery(
    () => db.businesses.get(settings?.activeBusinessId ?? DEFAULT_BUSINESS_ID),
    [settings?.activeBusinessId]
  );

  const queueCounts = useLiveQuery(
    async () => {
      const all = await db.syncQueue.toArray();
      return {
        pending: all.filter((i) => i.status === 'pending' || i.status === 'syncing').length,
        failed: all.filter((i) => i.status === 'failed').length,
      };
    },
    [],
    { pending: 0, failed: 0 }
  );

  const triggerSync = useCallback(
    async (opts?: { forceRetryFailed?: boolean; manual?: boolean }) => {
      setIsSyncing(true);
      try {
        const result = await runSyncCycle(opts);
        if (opts?.manual) {
          if (result.mode === 'local_only') {
            notify('info', 'Local-Only Mode', result.message);
          } else if (result.failedCount > 0) {
            notify('error', 'Sync Completed With Errors', result.message);
          } else {
            notify('success', 'Synchronization', result.message);
          }
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [notify]
  );

  // Automatic synchronization when internet connectivity returns
  useEffect(() => {
    if (!ready || !isOnline) return;
    if (settings?.preferences.autoSync === false) return;
    if (queueCounts.pending === 0 && queueCounts.failed === 0) return;

    const timer = setTimeout(() => {
      triggerSync({ manual: false });
    }, 1200);
    return () => clearTimeout(timer);
  }, [ready, isOnline, settings?.preferences.autoSync, queueCounts.pending, queueCounts.failed, triggerSync]);

  // Periodic background retry check every 45s while online
  useEffect(() => {
    if (!ready || !isOnline || settings?.preferences.autoSync === false) return;
    const interval = setInterval(() => {
      if (queueCounts.pending > 0 || queueCounts.failed > 0) {
        triggerSync({ manual: false });
      }
    }, 45_000);
    return () => clearInterval(interval);
  }, [ready, isOnline, settings?.preferences.autoSync, queueCounts.pending, queueCounts.failed, triggerSync]);

  if (!ready || !business || !settings) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F2544] font-display text-lg font-bold text-white">
            P
          </div>
          <p className="font-display text-sm font-semibold text-[#0F2544]">Loading PesaPilot...</p>
          <p className="text-xs text-slate-500">Opening offline IndexedDB workspace</p>
        </div>
      </div>
    );
  }

  return (
    <Layout
      activePage={activePage}
      onNavigate={setActivePage}
      businessName={business.name}
      userName={settings.userProfile.name}
      isOnline={isOnline}
      isSyncing={isSyncing}
      pendingCount={queueCounts.pending}
      failedCount={queueCounts.failed}
      onSyncNow={() => triggerSync({ manual: true, forceRetryFailed: true })}
      onOpenSyncModal={() => setSyncModalOpen(true)}
    >
      {activePage === 'dashboard' && (
        <DashboardPage
          business={business}
          receiptFooter={settings.preferences.receiptFooter}
          onNavigate={setActivePage}
        />
      )}
      {activePage === 'inventory' && (
        <InventoryPage business={business} actorName={settings.userProfile.name} />
      )}
      {activePage === 'pos' && (
        <PosPage
          business={business}
          cashierName={settings.userProfile.name}
          receiptFooter={settings.preferences.receiptFooter}
          showOutOfStock={settings.preferences.showOutOfStockInPos}
        />
      )}
      {activePage === 'sales' && (
        <SalesPage
          business={business}
          receiptFooter={settings.preferences.receiptFooter}
        />
      )}
      {activePage === 'expenses' && (
        <ExpensesPage business={business} actorName={settings.userProfile.name} />
      )}
      {activePage === 'reports' && <ReportsPage business={business} />}
      {activePage === 'settings' && (
        <SettingsPage
          business={business}
          settings={settings}
          onSyncNow={() => triggerSync({ manual: true, forceRetryFailed: true })}
        />
      )}

      {syncModalOpen && (
        <SyncStatusModal
          isOnline={isOnline}
          isSyncing={isSyncing}
          lastSyncedAt={settings.lastSyncedAt}
          onSyncNow={(forceRetry) => triggerSync({ manual: true, forceRetryFailed: forceRetry })}
          onClose={() => setSyncModalOpen(false)}
        />
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <PesaPilotShell />
    </ToastProvider>
  );
}
