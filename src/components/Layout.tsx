import React, { useState } from 'react';
import {
  BarChart3,
  Cloud,
  CloudOff,
  Download,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { NavPage } from '../types/models';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isSupabaseConfigured } from '../lib/supabase';

interface LayoutProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  businessName: string;
  userName: string;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  onSyncNow: () => void;
  onOpenSyncModal: () => void;
  isAuthenticated: boolean;
  onOpenAuthModal: () => void;
  authEmail?: string | null;
  authRoleLabel?: string | null;
  onSignOut?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: NavPage; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'pos', label: 'Point of Sale', icon: ShoppingCart },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'sales', label: 'Sales', icon: Receipt },
  { id: 'expenses', label: 'Expenses', icon: Wallet },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Layout: React.FC<LayoutProps> = ({
  activePage,
  onNavigate,
  businessName,
  userName,
  isOnline,
  isSyncing,
  pendingCount,
  failedCount,
  onSyncNow,
  onOpenSyncModal,
  isAuthenticated,
  onOpenAuthModal,
  authEmail,
  authRoleLabel,
  onSignOut,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];

  const handleNavClick = (page: NavPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#0F2544] text-white">
      <div className="border-b border-white/10 px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white font-display font-bold text-lg">
            P
          </div>
          <div className="min-w-0">
            <div className="font-display text-lg font-bold tracking-tight text-white">
              PesaPilot
            </div>
            <p className="truncate text-[11px] text-slate-300">Your Business. Under Control.</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4 space-y-3">
        {!isInstalled && (isInstallable || isIOS) && (
          <button
            type="button"
            onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-teal-400/40 bg-teal-600/20 px-3 py-2 text-xs font-medium text-teal-100 hover:bg-teal-600/30 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Install PesaPilot App
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSyncModal}
          className="w-full rounded-lg border border-white/10 bg-white/5 p-3 text-left hover:bg-white/10 transition-colors"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {isOnline ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-teal-400" />
                  <span className="text-teal-300">Online</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                  <span className="text-amber-300">Offline</span>
                </>
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
              {isSupabaseConfigured ? (
                <Cloud className="h-3 w-3 text-teal-400" />
              ) : (
                <CloudOff className="h-3 w-3 text-slate-400" />
              )}
              {isSupabaseConfigured ? 'Cloud' : 'Local'}
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-300">
            <span className="tabular-nums">
              {failedCount > 0
                ? `${failedCount} failed · ${pendingCount} queued`
                : pendingCount > 0
                ? `${pendingCount} pending sync`
                : 'All data saved locally'}
            </span>
            <span className="underline decoration-white/30">Details</span>
          </div>
        </button>

        <div className="px-1 text-xs text-slate-400 truncate">
          {businessName} · {userName}
        </div>

        {isAuthenticated && authEmail && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs">
            <div className="min-w-0">
              <p className="truncate font-medium text-white">{authEmail}</p>
              {authRoleLabel && (
                <p className="truncate text-[11px] text-teal-300">{authRoleLabel}</p>
              )}
            </div>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="shrink-0 rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw]">{renderSidebarContent()}</div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="relative z-10 ml-2 mt-3 h-9 w-9 rounded-lg bg-white/90 text-slate-800 flex items-center justify-center shadow"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-bold text-[#0F2544] sm:text-xl">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isAuthenticated && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                aria-label="Sign In / Create Account"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5 text-[#0F2544]" />
                <span>Sign In / Create Account</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#16335c] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing' : 'Sync'}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>

      {showIOSGuide && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Install PesaPilot on iOS</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
              <br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-lg bg-[#0F2544] py-2 text-xs font-medium text-white hover:bg-[#16335c]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
