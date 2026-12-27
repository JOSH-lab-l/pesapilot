import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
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
import { getSupabaseClient, readPersistedSupabaseUser } from './lib/supabase';
import {
  DEFAULT_GUEST_PROFILE,
  classifyAuthError,
  clearLocalSessionIdentity,
  deriveProfileFromAuthUser,
  isNetworkError,
  isTrustedPlatformAdmin,
  resolveAndSyncUserWorkspace,
  signOutUser,
  type AuthMode,
} from './services/authService';
import { evaluateInventoryAlertsForBusiness } from './services/notificationService';
import { runSyncCycle } from './services/syncEngine';
import type { AppSettings, NavPage, NavigationTarget, UserProfile } from './types/models';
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
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authProfile, setAuthProfile] = useState<UserProfile | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [workspaceResolvedForUserId, setWorkspaceResolvedForUserId] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const isOnlineRef = useRef(isOnline);
  const wasOnlineRef = useRef(isOnline);
  const authSeqRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(null);
  const lastResolvedUserIdRef = useRef<string | null>(null);
  const workspaceResolvedForUserIdRef = useRef<string | null>(null);
  const lastEvaluatedBizRef = useRef<string | null>(null);
  const settingsRef = useRef<AppSettings | undefined>(undefined);
  const authUserRef = useRef<User | null>(null);
  const needsOnlineRefreshRef = useRef(false);
  const workspaceNeedsOnlineSyncRef = useRef(false);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  useEffect(() => {
    const cleanup = installAudioUnlockListeners();
    ensureDatabaseInitialized().then(() => setReady(true));
    return cleanup;
  }, []);

  const settings = useLiveQuery(() => db.settings.get('app_settings'), []);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const { themePreference, resolvedTheme, setTheme } = useTheme(settings?.preferences.theme);
  const business = useLiveQuery(
    () => db.businesses.get(settings?.activeBusinessId ?? DEFAULT_BUSINESS_ID),
    [settings?.activeBusinessId]
  );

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

  const resetInMemoryAuthState = useCallback(() => {
    authSeqRef.current += 1;
    activeUserIdRef.current = null;
    lastResolvedUserIdRef.current = null;
    workspaceResolvedForUserIdRef.current = null;
    lastEvaluatedBizRef.current = null;
    needsOnlineRefreshRef.current = false;
    workspaceNeedsOnlineSyncRef.current = false;
    setAuthUser(null);
    setAuthProfile(null);
    setIsAuthenticated(false);
    setAuthEmail(null);
    setIsPlatformAdmin(false);
    setWorkspaceResolvedForUserId(null);
    setWorkspaceError(null);
    setNavTarget(null);
  }, []);

  const applyAuthenticatedUser = useCallback((user: User, existingSettings?: AppSettings) => {
    const scoped = existingSettings?.userProfilesById?.[user.id];
    setAuthUser(user);
    setIsAuthenticated(true);
    setAuthEmail(user.email ?? null);
    setIsPlatformAdmin(isTrustedPlatformAdmin(user));
    setAuthProfile(deriveProfileFromAuthUser(user, scoped));
  }, []);

  const restoreOfflineSession = useCallback(
    async (user: User, isCancelled?: () => boolean) => {
      const currentSettings = settingsRef.current ?? (await db.settings.get('app_settings'));
      if (isCancelled?.()) return;
      if (currentSettings) settingsRef.current = currentSettings;

      const userChanged = activeUserIdRef.current !== user.id;
      activeUserIdRef.current = user.id;
      workspaceNeedsOnlineSyncRef.current = true;
      applyAuthenticatedUser(user, currentSettings);

      if (currentSettings?.cloudUserId === user.id) {
        workspaceResolvedForUserIdRef.current = user.id;
        setWorkspaceResolvedForUserId(user.id);
        setWorkspaceError(null);
      } else if (userChanged || !workspaceResolvedForUserIdRef.current) {
        workspaceResolvedForUserIdRef.current = null;
        setWorkspaceResolvedForUserId(null);
        setWorkspaceError(
          'You are offline. Connect to the internet to finish loading your business workspace.'
        );
      }
    },
    [applyAuthenticatedUser]
  );

  const resolveWorkspaceForUser = useCallback(
    async (user: User, forceResolve = false) => {
      const userChanged = activeUserIdRef.current !== user.id;
      const currentSettings = settingsRef.current ?? (await db.settings.get('app_settings'));
      if (currentSettings) settingsRef.current = currentSettings;

      if (userChanged) {
        workspaceResolvedForUserIdRef.current = null;
        setWorkspaceResolvedForUserId(null);
        setWorkspaceError(null);
        lastEvaluatedBizRef.current = null;
        setNavTarget(null);
        applyAuthenticatedUser(user, currentSettings);
      }

      // When offline, keep the authenticated user seamlessly in their own local
      // workspace without firing failing cloud queries or clearing their identity.
      if (!isOnlineRef.current) {
        activeUserIdRef.current = user.id;
        workspaceNeedsOnlineSyncRef.current = true;
        applyAuthenticatedUser(user, currentSettings);
        if (currentSettings?.cloudUserId === user.id) {
          workspaceResolvedForUserIdRef.current = user.id;
          setWorkspaceResolvedForUserId(user.id);
          setWorkspaceError(null);
        } else {
          setWorkspaceError(
            'You are offline. Connect to the internet to finish loading your business workspace.'
          );
        }
        return;
      }

      if (
        !forceResolve &&
        !userChanged &&
        (lastResolvedUserIdRef.current === user.id ||
          workspaceResolvedForUserIdRef.current === user.id)
      ) {
        if (workspaceResolvedForUserIdRef.current === user.id && isOnlineRef.current) {
          runSyncCycle({ manual: false, forceRetryFailed: true, retryRecoverableOnly: true }).then(
            (res) => {
              if (res?.reconciledWarnings?.length) {
                for (const warning of res.reconciledWarnings) {
                  notify('error', 'Category Deletion Blocked', warning);
                }
              }
            }
          );
        }
        return;
      }

      const seq = ++authSeqRef.current;
      activeUserIdRef.current = user.id;
      lastResolvedUserIdRef.current = user.id;
      const shouldCommit = () =>
        authSeqRef.current === seq && activeUserIdRef.current === user.id;

      if (!userChanged) {
        applyAuthenticatedUser(user, currentSettings);
      }
      setWorkspaceError(null);

      try {
        const result = await resolveAndSyncUserWorkspace(user, { shouldCommit });
        if (result.stale || !shouldCommit()) return;

        setAuthProfile({
          name: result.userProfile.name,
          email: result.userProfile.email,
          phone: result.userProfile.phone,
          role: result.userProfile.role,
        });
        workspaceResolvedForUserIdRef.current = user.id;
        setWorkspaceResolvedForUserId(user.id);
        setWorkspaceError(null);
        workspaceNeedsOnlineSyncRef.current = false;

        if (result.createdNewBusiness) {
          notify(
            'success',
            'Business Workspace Ready',
            `Created ${result.businessName} with Owner access.`
          );
        }
        if (isOnlineRef.current && shouldCommit()) {
          runSyncCycle({ manual: false, forceRetryFailed: true, retryRecoverableOnly: true }).then(
            (res) => {
              if (res?.reconciledWarnings?.length) {
                for (const warning of res.reconciledWarnings) {
                  notify('error', 'Category Deletion Blocked', warning);
                }
              }
            }
          );
        }
      } catch (err) {
        if (!shouldCommit()) return;
        lastResolvedUserIdRef.current = null;
        const message =
          err instanceof Error ? err.message : 'Unable to sync business workspace.';

        // Treat transient network failures as offline preservation—never sign out
        // and never disrupt an already loaded same-user workspace.
        if (isNetworkError(err)) {
          workspaceNeedsOnlineSyncRef.current = true;
          if (settingsRef.current?.cloudUserId === user.id) {
            workspaceResolvedForUserIdRef.current = user.id;
            setWorkspaceResolvedForUserId(user.id);
            setWorkspaceError(null);
          } else {
            setWorkspaceError(
              'Unable to reach the server right now. Connect to the internet and retry.'
            );
          }
          return;
        }

        setWorkspaceError(message);
        notify('error', 'Workspace Setup Warning', message);
      }
    },
    [applyAuthenticatedUser, notify]
  );

  const syncWorkspaceForSession = useCallback(
    async (forceResolve = false) => {
      const supabase = getSupabaseClient();
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) return;
      await resolveWorkspaceForUser(user, forceResolve);
    },
    [resolveWorkspaceForUser]
  );

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      resetInMemoryAuthState();
      setAuthResolved(true);
      return;
    }

    let cancelled = false;

    const handleSessionFailure = async (error: unknown) => {
      if (cancelled) return;
      const kind = error ? classifyAuthError(error) : null;
      const persistedUser = readPersistedSupabaseUser();

      // Concurrent sign-out/switch superseded this check; leave state untouched.
      if (kind === 'discarded') {
        setAuthResolved(true);
        return;
      }

      // Network loss while refreshing an expired access token must NOT sign the
      // user out when Supabase still holds their persisted session locally.
      if (persistedUser && (kind === 'network' || !isOnlineRef.current)) {
        needsOnlineRefreshRef.current = true;
        workspaceNeedsOnlineSyncRef.current = true;
        setAuthResolved(true);
        await restoreOfflineSession(persistedUser, () => cancelled);
        return;
      }

      // Genuinely expired/revoked session (Supabase removed the dead session).
      if (kind === 'expired_or_invalid' && !persistedUser && activeUserIdRef.current) {
        needsOnlineRefreshRef.current = false;
        setAuthResolved(true);
        resetInMemoryAuthState();
        if (ready) {
          await clearLocalSessionIdentity();
        }
        notify(
          'info',
          'Session Expired',
          'Please sign in again to resume cloud sync. Your local records remain safe.'
        );
        return;
      }

      // Genuinely signed out (no persisted session).
      needsOnlineRefreshRef.current = false;
      setAuthResolved(true);
      resetInMemoryAuthState();
      if (ready) {
        await clearLocalSessionIdentity();
      }
    };

    supabase.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (cancelled) return;
        const user = data.session?.user ?? null;

        if (user) {
          needsOnlineRefreshRef.current = false;
          setAuthResolved(true);
          if (ready) {
            await resolveWorkspaceForUser(user, false);
          } else if (activeUserIdRef.current !== user.id) {
            activeUserIdRef.current = user.id;
            workspaceResolvedForUserIdRef.current = null;
            setWorkspaceResolvedForUserId(null);
            applyAuthenticatedUser(user, settingsRef.current);
          }
          return;
        }

        await handleSessionFailure(error);
      })
      .catch(async (err) => {
        await handleSessionFailure(err);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (cancelled) return;
      const user = session?.user ?? null;

      if (event === 'PASSWORD_RECOVERY') {
        setAuthResolved(true);
        if (user && activeUserIdRef.current !== user.id) {
          activeUserIdRef.current = user.id;
          applyAuthenticatedUser(user, settingsRef.current);
        }
        setAuthMode('reset');
        setAuthViewOpen(true);
        return;
      }

      // Only an explicit SIGNED_OUT event clears local session identity.
      // INITIAL_SESSION with null session can occur during offline token-refresh
      // failure, which getSession() above distinguishes via error classification.
      if (event === 'SIGNED_OUT') {
        needsOnlineRefreshRef.current = false;
        workspaceNeedsOnlineSyncRef.current = false;
        setAuthResolved(true);
        resetInMemoryAuthState();
        if (ready) {
          await clearLocalSessionIdentity();
        }
        return;
      }

      if (!user) {
        return;
      }

      needsOnlineRefreshRef.current = false;
      setAuthResolved(true);

      if (!ready) {
        if (activeUserIdRef.current !== user.id) {
          activeUserIdRef.current = user.id;
          workspaceResolvedForUserIdRef.current = null;
          setWorkspaceResolvedForUserId(null);
          applyAuthenticatedUser(user, settingsRef.current);
        }
        return;
      }

      // On token refresh for the already-active and resolved user, just refresh
      // the in-memory user object without racing the reconnect recovery sequence.
      if (
        event === 'TOKEN_REFRESHED' &&
        activeUserIdRef.current === user.id &&
        workspaceResolvedForUserIdRef.current === user.id
      ) {
        setAuthUser(user);
        setAuthEmail(user.email ?? null);
        setIsPlatformAdmin(isTrustedPlatformAdmin(user));
        return;
      }

      await resolveWorkspaceForUser(user, false);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [
    ready,
    applyAuthenticatedUser,
    notify,
    resetInMemoryAuthState,
    resolveWorkspaceForUser,
    restoreOfflineSession,
  ]);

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
      const res = await runSyncCycle({
        manual: false,
        forceRetryFailed: opts?.forceRetryFailed,
        retryRecoverableOnly: opts?.retryRecoverableOnly,
      });
      if (res?.reconciledWarnings?.length) {
        for (const warning of res.reconciledWarnings) {
          notify('error', 'Category Deletion Blocked', warning);
        }
      }
    },
    [isAuthenticated, notify]
  );

  const handleAuthComplete = useCallback(async () => {
    await syncWorkspaceForSession(true);
    setAuthViewOpen(false);
    setAuthMode('signin');
    setActivePage('dashboard');
    clearAuthQueryParam();
    if (isOnlineRef.current) {
      const res = await runSyncCycle({
        manual: false,
        forceRetryFailed: true,
        retryRecoverableOnly: true,
      });
      if (res?.reconciledWarnings?.length) {
        for (const warning of res.reconciledWarnings) {
          notify('error', 'Category Deletion Blocked', warning);
        }
      }
    }
  }, [syncWorkspaceForSession, clearAuthQueryParam, notify]);

  const handleSignOut = useCallback(async () => {
    resetInMemoryAuthState();
    await signOutUser();
    notify('info', 'Signed Out', 'Local workspace data remains available offline.');
  }, [resetInMemoryAuthState, notify]);

  // Automatically refresh session (if needed) and synchronize when connectivity returns (offline -> online)
  useEffect(() => {
    if (!ready) return;
    const reconnected = !wasOnlineRef.current && isOnline;
    wasOnlineRef.current = isOnline;
    if (!isOnline || !isAuthenticated || !reconnected) return;

    let cancelled = false;
    const recoverOnline = async () => {
      const supabase = getSupabaseClient();
      if (supabase && needsOnlineRefreshRef.current) {
        try {
          const { data, error } = await supabase.auth.refreshSession();
          if (cancelled) return;
          if (error) {
            const kind = classifyAuthError(error);
            if (kind === 'network' || kind === 'discarded') {
              return;
            }
            if (!readPersistedSupabaseUser()) {
              resetInMemoryAuthState();
              await clearLocalSessionIdentity();
              notify(
                'info',
                'Session Expired',
                'Please sign in again to resume cloud sync. Your local records remain safe.'
              );
              return;
            }
            return;
          }
          if (data.session?.user) {
            needsOnlineRefreshRef.current = false;
            applyAuthenticatedUser(data.session.user, settingsRef.current);
            // Push queued offline changes before pulling fresh cloud records.
            await runBackgroundSync({ forceRetryFailed: true, retryRecoverableOnly: true });
            if (!cancelled && workspaceNeedsOnlineSyncRef.current) {
              workspaceNeedsOnlineSyncRef.current = false;
              await resolveWorkspaceForUser(data.session.user, true);
            }
            return;
          }
        } catch (err) {
          if (isNetworkError(err)) return;
        }
      }

      const currentUser = authUserRef.current;
      await runBackgroundSync({ forceRetryFailed: true, retryRecoverableOnly: true });
      if (!cancelled && workspaceNeedsOnlineSyncRef.current && currentUser) {
        workspaceNeedsOnlineSyncRef.current = false;
        await resolveWorkspaceForUser(currentUser, true);
      }
    };

    recoverOnline();
    return () => {
      cancelled = true;
    };
  }, [
    ready,
    isOnline,
    isAuthenticated,
    applyAuthenticatedUser,
    notify,
    resetInMemoryAuthState,
    resolveWorkspaceForUser,
    runBackgroundSync,
  ]);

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

  const isSwitchingWorkspace = Boolean(
    authUser &&
      workspaceResolvedForUserId !== authUser.id &&
      settings &&
      settings.cloudUserId !== authUser.id
  );

  if (!ready || !business || !settings || isSwitchingWorkspace) {
    const showSwitchError = Boolean(isSwitchingWorkspace && workspaceError && authUser);
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 dark:bg-[#0B1220]">
        <div className="w-full max-w-sm text-center space-y-4">
          <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F2544] font-display text-2xl font-bold text-white shadow-lg dark:bg-teal-600">
            P
            {!showSwitchError && (
              <span className="absolute -inset-1 rounded-2xl border border-teal-500/30 animate-pulse" />
            )}
          </div>
          <div className="space-y-1">
            <p className="font-display text-lg font-bold tracking-tight text-[#0F2544] dark:text-slate-100">
              PesaPilot
            </p>
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
              Your Business. Under Control.
            </p>
          </div>
          {showSwitchError ? (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm dark:border-slate-800 dark:bg-[#111B2E]">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Unable to load your workspace
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">{workspaceError}</p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (authUser) {
                      resolveWorkspaceForUser(authUser, true);
                    }
                  }}
                  className="flex-1 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="mx-auto h-1 w-32 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-teal-600 dark:bg-teal-400" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isSwitchingWorkspace
                  ? 'Switching to your business workspace...'
                  : 'Loading offline workspace...'}
              </p>
            </>
          )}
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

  const hasSupabase = Boolean(getSupabaseClient());
  const effectiveProfile: UserProfile = authUser
    ? (authProfile ??
      deriveProfileFromAuthUser(authUser, settings.userProfilesById?.[authUser.id]))
    : hasSupabase
      ? DEFAULT_GUEST_PROFILE
      : settings.userProfile;

  const effectiveEmail = authUser ? (authEmail ?? effectiveProfile.email) : null;
  const authRoleLabel = authUser
    ? isPlatformAdmin
      ? `Platform Administrator · ${effectiveProfile.role}`
      : effectiveProfile.role
    : null;

  return (
    <Layout
      activePage={activePage}
      onNavigate={setActivePage}
      onNavigateTarget={handleNavigateTarget}
      authUserId={authUser?.id ?? null}
      businessId={business.id}
      businessName={business.name}
      userName={effectiveProfile.name}
      isAuthenticated={!authResolved || isAuthenticated}
      onOpenAuthModal={() => {
        setAuthMode('signin');
        setAuthViewOpen(true);
      }}
      authEmail={effectiveEmail}
      authRoleLabel={isAuthenticated ? authRoleLabel : null}
      onSignOut={handleSignOut}
    >
      <div key={`${authUser?.id ?? 'guest'}:${activePage}`} className="animate-pp-fade">
        {activePage === 'dashboard' && (
          <DashboardPage
            business={business}
            userName={effectiveProfile.name}
            receiptFooter={settings.preferences.receiptFooter}
            onNavigate={setActivePage}
            onNavigateTarget={handleNavigateTarget}
          />
        )}
        {activePage === 'inventory' && (
          <InventoryPage
            business={business}
            actorName={effectiveProfile.name}
            focusedTarget={navTarget?.page === 'inventory' ? navTarget : null}
          />
        )}
        {activePage === 'pos' && (
          <PosPage
            business={business}
            cashierName={effectiveProfile.name}
            receiptFooter={settings.preferences.receiptFooter}
          />
        )}
        {activePage === 'sales' && (
          <SalesPage
            business={business}
            receiptFooter={settings.preferences.receiptFooter}
          />
        )}
        {activePage === 'expenses' && (
          <ExpensesPage business={business} actorName={effectiveProfile.name} />
        )}
        {activePage === 'reports' && <ReportsPage business={business} />}
        {activePage === 'settings' && (
          <SettingsPage
            key={authUser?.id ?? 'guest'}
            business={business}
            settings={settings}
            themePreference={themePreference}
            resolvedTheme={resolvedTheme}
            onThemeChange={setTheme}
            authUserId={authUser?.id ?? null}
            activeUserProfile={effectiveProfile}
            onProfileUpdated={(updated) => setAuthProfile(updated)}
            authEmail={effectiveEmail}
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
