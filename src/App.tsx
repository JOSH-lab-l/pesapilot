import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Layout } from './components/Layout';
import { ToastProvider, useToast } from './components/ToastProvider';
import { DEFAULT_BUSINESS_ID, db, ensureDatabaseInitialized } from './db/database';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { useTheme } from './hooks/useTheme';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { InventoryPage } from './pages/InventoryPage';
import { PosPage } from './pages/PosPage';
import { ReportsPage } from './pages/ReportsPage';
import { SalesPage } from './pages/SalesPage';
import { SettingsPage } from './pages/SettingsPage';
import { getSupabaseClient } from './lib/supabase';
import {
  isTrustedPlatformAdmin,
  resolveAndSyncUserWorkspace,
  signOutUser,
  type AuthMode,
} from './services/authService';
import { runSyncCycle } from './services/syncEngine';
import type { NavPage } from './types/models';

function detectInitialAuthRoute(): { open: boolean; mode: AuthMode } {
  if (typeof window === 'undefined') return { open: false, mode: 'signin' };
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash;
  if (params.get('auth') === 'reset-password' || hash.includes('type=recovery')) {
    return { open: true, mode: 'reset' };
  }
  if (params.get('auth') === 'signup') {
    return { open: true, mode: 'signup' };
  }
  if (params.get('auth') === 'signin') {
    return { open: true, mode: 'signin' };
  }
  return { open: false, mode: 'signin' };
}

function PesaPilotShell() {
  const { notify } = useToast();
  const isOnline = useNetworkStatus();
  const [ready, setReady] = useState(false);
  const [activePage, setActivePage] = useState<NavPage>('dashboard');

  const initialRoute = detectInitialAuthRoute();
  const [authViewOpen, setAuthViewOpen] = useState(initialRoute.open);
  const [authMode, setAuthMode] = useState<AuthMode>(initialRoute.mode);
  const [authResolved, setAuthResolved] = useState(() => !getSupabaseClient());
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const isOnlineRef = useRef(isOnline);
  const wasOnlineRef = useRef(isOnline);
  const lastResolvedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  useEffect(() => {
    ensureDatabaseInitialized().then(() => setReady(true));
  }, []);

  const clearAuthQueryParam = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('auth')) {
      url.searchParams.delete('auth');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  }, []);

  const syncWorkspaceForSession = useCallback(
    async (forceResolve = false) => {
      const supabase = getSupabaseClient();
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) return;

      setIsAuthenticated(true);
      setAuthEmail(user.email ?? null);
      setIsPlatformAdmin(isTrustedPlatformAdmin(user));

      if (forceResolve || lastResolvedUserIdRef.current !== user.id) {
        lastResolvedUserIdRef.current = user.id;
        try {
          const result = await resolveAndSyncUserWorkspace(user);
          if (result.createdNewBusiness) {
            notify(
              'success',
              'Business Workspace Ready',
              `Created ${result.businessName} with Owner access.`
            );
          }
          if (isOnlineRef.current) {
            runSyncCycle({ manual: false, forceRetryFailed: true, retryRecoverableOnly: true });
          }
        } catch (err) {
          notify(
            'error',
            'Workspace Setup Warning',
            err instanceof Error ? err.message : 'Unable to sync business workspace.'
          );
        }
      }
    },
    [notify]
  );

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setIsAuthenticated(false);
      setAuthEmail(null);
      setIsPlatformAdmin(false);
      setAuthResolved(true);
      return;
    }

    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      const user = data.session?.user ?? null;
      setIsAuthenticated(Boolean(user));
      setAuthEmail(user?.email ?? null);
      setIsPlatformAdmin(isTrustedPlatformAdmin(user));
      setAuthResolved(true);

      if (ready && user) {
        syncWorkspaceForSession(false);
      } else if (ready && !user) {
        lastResolvedUserIdRef.current = null;
        db.settings.update('app_settings', { cloudUserId: null, cloudEmail: null });
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, session) => {
      const user = session?.user ?? null;
      const signedIn = Boolean(user);

      if (!cancelled) {
        setIsAuthenticated(signedIn);
        setAuthEmail(user?.email ?? null);
        setIsPlatformAdmin(isTrustedPlatformAdmin(user));
        setAuthResolved(true);
      }

      if (event === 'PASSWORD_RECOVERY') {
        if (!cancelled) {
          setAuthMode('reset');
          setAuthViewOpen(true);
        }
        return;
      }

      if (!ready) return;

      if (user) {
        if (lastResolvedUserIdRef.current !== user.id) {
          lastResolvedUserIdRef.current = user.id;
          try {
            await resolveAndSyncUserWorkspace(user);
          } catch {
            // Keep session active; local workspace remains available
          }
        }
        if (isOnlineRef.current) {
          runSyncCycle({ manual: false, forceRetryFailed: true, retryRecoverableOnly: true });
        }
      } else {
        lastResolvedUserIdRef.current = null;
        await db.settings.update('app_settings', {
          cloudUserId: null,
          cloudEmail: null,
        });
      }
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [ready, syncWorkspaceForSession]);

  const settings = useLiveQuery(() => db.settings.get('app_settings'), []);
  const { themePreference, resolvedTheme, setTheme } = useTheme(settings?.preferences.theme);
  const business = useLiveQuery(
    () => db.businesses.get(settings?.activeBusinessId ?? DEFAULT_BUSINESS_ID),
    [settings?.activeBusinessId]
  );

  const queueState = useLiveQuery(
    async () => {
      const all = await db.syncQueue.toArray();
      let pending = 0;
      let failed = 0;
      let maxPendingId = 0;
      for (const item of all) {
        if (item.status === 'pending' || item.status === 'syncing') {
          pending++;
          if ((item.id ?? 0) > maxPendingId) maxPendingId = item.id ?? 0;
        } else if (item.status === 'failed') {
          failed++;
        }
      }
      return { pending, failed, maxPendingId };
    },
    [],
    { pending: 0, failed: 0, maxPendingId: 0 }
  );

  const runBackgroundSync = useCallback(
    async (opts?: { forceRetryFailed?: boolean; retryRecoverableOnly?: boolean }) => {
      if (!isOnlineRef.current || !isAuthenticated) return;
      await runSyncCycle({
        manual: false,
        forceRetryFailed: opts?.forceRetryFailed,
        retryRecoverableOnly: opts?.retryRecoverableOnly,
      });
    },
    [isAuthenticated]
  );

  const handleAuthComplete = useCallback(async () => {
    await syncWorkspaceForSession(true);
    setAuthViewOpen(false);
    setAuthMode('signin');
    setActivePage('dashboard');
    clearAuthQueryParam();
    if (isOnlineRef.current) {
      await runSyncCycle({ manual: false, forceRetryFailed: true, retryRecoverableOnly: true });
    }
  }, [syncWorkspaceForSession, clearAuthQueryParam]);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    lastResolvedUserIdRef.current = null;
    setIsAuthenticated(false);
    setAuthEmail(null);
    setIsPlatformAdmin(false);
    notify('info', 'Signed Out', 'Local workspace data remains available offline.');
  }, [notify]);

  // Automatically synchronize when connectivity returns (offline -> online)
  useEffect(() => {
    const reconnected = !wasOnlineRef.current && isOnline;
    wasOnlineRef.current = isOnline;
    if (!ready || !isOnline || !isAuthenticated) return;
    if (reconnected) {
      runBackgroundSync({ forceRetryFailed: true, retryRecoverableOnly: true });
    }
  }, [ready, isOnline, isAuthenticated, runBackgroundSync]);

  // Automatically synchronize shortly after local transactions and data changes commit
  useEffect(() => {
    if (!ready || !isOnline || !isAuthenticated) return;
    if (queueState.pending === 0 && queueState.failed === 0) return;

    const timer = setTimeout(() => {
      runBackgroundSync();
    }, queueState.pending > 0 ? 600 : 1500);
    return () => clearTimeout(timer);
  }, [
    ready,
    isOnline,
    isAuthenticated,
    queueState.pending,
    queueState.failed,
    queueState.maxPendingId,
    runBackgroundSync,
  ]);

  // Periodic background synchronization & retry check while active and online (every 30s)
  useEffect(() => {
    if (!ready || !isOnline || !isAuthenticated) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        runBackgroundSync();
      }
    }, 30_000);
    return () => clearInterval(interval);
  }, [ready, isOnline, isAuthenticated, runBackgroundSync]);

  // Synchronize automatically when the user returns to the app tab/window
  useEffect(() => {
    if (!ready || !isOnline || !isAuthenticated) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && isOnlineRef.current) {
        runBackgroundSync();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [ready, isOnline, isAuthenticated, runBackgroundSync]);

  if (!ready || !business || !settings) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-[#0B1220]">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F2544] font-display text-lg font-bold text-white dark:bg-teal-600">
            P
          </div>
          <p className="font-display text-sm font-semibold text-[#0F2544] dark:text-slate-100">
            Loading PesaPilot...
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Opening offline IndexedDB workspace
          </p>
        </div>
      </div>
    );
  }

  if (authViewOpen) {
    return (
      <AuthPage
        initialMode={authMode}
        onModeChange={setAuthMode}
        onAuthenticated={handleAuthComplete}
        onCancel={() => {
          setAuthViewOpen(false);
          clearAuthQueryParam();
        }}
      />
    );
  }

  const authRoleLabel = isPlatformAdmin
    ? `Platform Administrator · ${settings.userProfile.role}`
    : settings.userProfile.role;

  return (
    <Layout
      activePage={activePage}
      onNavigate={setActivePage}
      businessName={business.name}
      userName={settings.userProfile.name}
      isAuthenticated={!authResolved || isAuthenticated}
      onOpenAuthModal={() => {
        setAuthMode('signin');
        setAuthViewOpen(true);
      }}
      authEmail={authEmail}
      authRoleLabel={isAuthenticated ? authRoleLabel : null}
      onSignOut={handleSignOut}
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
          themePreference={themePreference}
          resolvedTheme={resolvedTheme}
          onThemeChange={setTheme}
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
