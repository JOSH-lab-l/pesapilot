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
import { evaluateInventoryAlertsForBusiness } from './services/notificationService';
import { runSyncCycle } from './services/syncEngine';
import type { NavPage, NavigationTarget } from './types/models';
import { installAudioUnlockListeners } from './utils/sound';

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
  const [navTarget, setNavTarget] = useState<NavigationTarget | null>(null);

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
  const lastEvaluatedBizRef = useRef<string | null>(null);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  useEffect(() => {
    const cleanup = installAudioUnlockListeners();
    ensureDatabaseInitialized().then(() => setReady(true));
    return cleanup;
  }, []);

  const handleNavigateTarget = useCallback((target: Omit<NavigationTarget, 'nonce'>) => {
    setActivePage(target.page);
    setNavTarget({ ...target, nonce: Date.now() });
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

  // One-time silent startup evaluation for active business so pre-existing low/out
  // products appear in the notification bell without spamming sound or duplicates.
  useEffect(() => {
    if (!ready || !business?.id) return;
    if (lastEvaluatedBizRef.current === business.id) return;
    lastEvaluatedBizRef.current = business.id;
    evaluateInventoryAlertsForBusiness(business.id, { suppressSound: true }).catch(() => {
      // Non-blocking startup alert check
    });
  }, [ready, business?.id]);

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
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 dark:bg-[#0B1220]">
        <div className="text-center space-y-4">
          <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F2544] font-display text-2xl font-bold text-white shadow-lg dark:bg-teal-600">
            P
            <span className="absolute -inset-1 rounded-2xl border border-teal-500/30 animate-pulse" />
          </div>
          <div className="space-y-1">
            <p className="font-display text-lg font-bold tracking-tight text-[#0F2544] dark:text-slate-100">
              PesaPilot
            </p>
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
              Your Business. Under Control.
            </p>
          </div>
          <div className="mx-auto h-1 w-32 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-teal-600 dark:bg-teal-400" />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Loading offline workspace...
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
      onNavigateTarget={handleNavigateTarget}
      businessId={business.id}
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
      <div key={activePage} className="animate-pp-fade">
        {activePage === 'dashboard' && (
          <DashboardPage
            business={business}
            userName={settings.userProfile.name}
            receiptFooter={settings.preferences.receiptFooter}
            onNavigate={setActivePage}
            onNavigateTarget={handleNavigateTarget}
          />
        )}
        {activePage === 'inventory' && (
          <InventoryPage
            business={business}
            actorName={settings.userProfile.name}
            focusedTarget={navTarget?.page === 'inventory' ? navTarget : null}
          />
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
            authEmail={authEmail}
            authRoleLabel={isAuthenticated ? authRoleLabel : null}
            isAuthenticated={isAuthenticated}
            focusSection={
              navTarget?.page === 'settings' ? navTarget.settingsSection ?? null : null
            }
            focusNonce={navTarget?.page === 'settings' ? navTarget.nonce : 0}
          />
        )}
      </div>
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
