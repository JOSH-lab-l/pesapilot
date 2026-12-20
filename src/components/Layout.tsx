import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingCart,
  User,
  Wallet,
  X,
} from 'lucide-react';
import type { NavPage, NavigationTarget } from '../types/models';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { NotificationCenter } from './NotificationCenter';

interface LayoutProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  onNavigateTarget: (target: Omit<NavigationTarget, 'nonce'>) => void;
  authUserId?: string | null;
  businessId: string;
  businessName: string;
  userName: string;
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

const MORE_PAGES: NavPage[] = ['expenses', 'reports', 'settings'];

function getInitials(nameOrEmail: string): string {
  const cleaned = nameOrEmail.trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export const Layout: React.FC<LayoutProps> = ({
  activePage,
  onNavigate,
  onNavigateTarget,
  authUserId,
  businessId,
  businessName,
  userName,
  isAuthenticated,
  onOpenAuthModal,
  authEmail,
  authRoleLabel,
  onSignOut,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];
  const isMoreActive = moreSheetOpen || MORE_PAGES.includes(activePage);
  const displayIdentity = authEmail || userName || 'Account';
  const avatarInitials = getInitials(displayIdentity);

  useEffect(() => {
    setAccountMenuOpen(false);
    setMoreSheetOpen(false);
    setMobileMenuOpen(false);
  }, [authUserId, businessId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        setMoreSheetOpen(false);
        setMobileMenuOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleNavClick = (page: NavPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
    setMoreSheetOpen(false);
    setAccountMenuOpen(false);
  };

  const handleSettingsSectionClick = (
    section: NavigationTarget['settingsSection']
  ) => {
    setMoreSheetOpen(false);
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    onNavigateTarget({ page: 'settings', settingsSection: section });
  };

  const handleAccountProfileClick = () => {
    setMoreSheetOpen(false);
    setAccountMenuOpen(false);
    if (!isAuthenticated) {
      onOpenAuthModal();
      return;
    }
    onNavigateTarget({ page: 'settings', settingsSection: 'account-profile-section' });
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#0F2544] text-white dark:bg-[#09111E] dark:border-r dark:border-slate-800/80">
      <div className="border-b border-white/10 px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white font-display font-bold text-lg shadow-xs">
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
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-teal-600 text-white shadow-xs'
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

        <div className="px-1 text-xs text-slate-400 truncate">
          {businessName} · {userName}
        </div>

        {isAuthenticated && authEmail ? (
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
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenAuthModal();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-white/10 transition-colors"
          >
            <LogIn className="h-3.5 w-3.5 text-teal-400" />
            <span>Sign In / Create Account</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B1220] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer (triggered by header menu button) */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw]">{renderSidebarContent()}</div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="relative z-10 ml-2 mt-3 flex h-10 w-10 items-center justify-center rounded-lg bg-white text-slate-800 shadow-lg dark:bg-slate-800 dark:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-3.5 backdrop-blur-md sm:h-16 sm:px-6 dark:border-slate-800 dark:bg-[#0E1729]/95">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 font-display text-sm font-bold text-white lg:hidden">
              P
            </div>

            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-bold text-[#0F2544] sm:text-xl dark:text-slate-100">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationCenter
              key={`${authUserId ?? 'guest'}:${businessId}`}
              businessId={businessId}
              onNavigateTarget={onNavigateTarget}
            />

            {!isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenAuthModal}
                aria-label="Sign In"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F2544] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16335c] active:scale-95 transition-all whitespace-nowrap shrink-0 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            ) : (
              <div ref={accountMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Open account menu"
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 pl-1.5 pr-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 active:scale-[0.98] transition-all dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0F2544] text-[11px] font-bold text-white dark:bg-teal-600">
                    {avatarInitials}
                  </span>
                  <span className="hidden max-w-[150px] truncate sm:inline">
                    {userName || authEmail}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    className="animate-pp-dropdown absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#111B2E]"
                  >
                    <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3.5 dark:border-slate-800 dark:bg-[#0E1729]">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F2544] text-sm font-bold text-white dark:bg-teal-600">
                          {avatarInitials}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {userName}
                          </p>
                          {authEmail && (
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {authEmail}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700/80 dark:bg-[#111B2E]">
                        <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                          {businessName}
                        </span>
                        <span className="shrink-0 font-semibold text-teal-700 dark:text-teal-400">
                          {authRoleLabel || 'Account'}
                        </span>
                      </div>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleSettingsSectionClick('business-profile-section')}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Building2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                        <span>Business Profile</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleSettingsSectionClick('notifications-section')}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Bell className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                        <span>Alerts & Sounds</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleAccountProfileClick}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ShieldCheck className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                        <span>Account & Security</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleSettingsSectionClick('appearance-section')}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Settings className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                        <span>Settings & Appearance</span>
                      </button>
                      {onSignOut && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            onSignOut();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <LogOut className="h-4 w-4" />
                          <span>Sign Out</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 pt-4 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:pt-6 lg:p-8 lg:pb-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>

      {/* Mobile & Small Tablet Fixed Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden dark:border-slate-800 dark:bg-[#0E1729]/95"
      >
        <div className="grid grid-cols-5 items-end px-1 pt-1.5 pb-1.5">
          {/* 1. Dashboard */}
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            aria-current={activePage === 'dashboard' ? 'page' : undefined}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
              activePage === 'dashboard'
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <LayoutDashboard className="h-5 w-5" strokeWidth={activePage === 'dashboard' ? 2.4 : 1.9} />
            <span className="truncate max-w-full leading-none">Dashboard</span>
          </button>

          {/* 2. Inventory */}
          <button
            type="button"
            onClick={() => handleNavClick('inventory')}
            aria-current={activePage === 'inventory' ? 'page' : undefined}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
              activePage === 'inventory'
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Package className="h-5 w-5" strokeWidth={activePage === 'inventory' ? 2.4 : 1.9} />
            <span className="truncate max-w-full leading-none">Inventory</span>
          </button>

          {/* 3. Emphasized Center Primary Action: POS / New Sale */}
          <button
            type="button"
            onClick={() => handleNavClick('pos')}
            aria-current={activePage === 'pos' ? 'page' : undefined}
            className="flex min-h-[48px] flex-col items-center justify-end gap-1 px-1 pb-1"
          >
            <span
              className={`-mt-4 flex h-11 w-11 items-center justify-center rounded-2xl shadow-md transition-transform active:scale-95 ${
                activePage === 'pos'
                  ? 'bg-[#0F2544] text-white ring-2 ring-teal-500 dark:bg-teal-500 dark:text-slate-950 dark:ring-teal-300/60'
                  : 'bg-teal-600 text-white hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500'
              }`}
            >
              <ShoppingCart className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <span
              className={`truncate max-w-full text-[11px] font-semibold leading-none ${
                activePage === 'pos'
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-800 dark:text-slate-200'
              }`}
            >
              New Sale
            </span>
          </button>

          {/* 4. Sales */}
          <button
            type="button"
            onClick={() => handleNavClick('sales')}
            aria-current={activePage === 'sales' ? 'page' : undefined}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
              activePage === 'sales'
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Receipt className="h-5 w-5" strokeWidth={activePage === 'sales' ? 2.4 : 1.9} />
            <span className="truncate max-w-full leading-none">Sales</span>
          </button>

          {/* 5. More */}
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            aria-expanded={moreSheetOpen}
            aria-haspopup="dialog"
            className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors ${
              isMoreActive
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <MoreHorizontal className="h-5 w-5" strokeWidth={isMoreActive ? 2.4 : 1.9} />
            <span className="truncate max-w-full leading-none">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Bottom Sheet */}
      {moreSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="More navigation options"
          className="no-print fixed inset-0 z-50 flex flex-col justify-end lg:hidden"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMoreSheetOpen(false)}
          />
          <div className="animate-pp-sheet relative z-10 max-h-[84vh] overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white pb-safe shadow-2xl dark:border-slate-800 dark:bg-[#111B2E]">
            <div className="mx-auto mt-2.5 mb-1 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />

            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F2544] font-display text-sm font-bold text-white dark:bg-teal-600">
                  {isAuthenticated ? avatarInitials : 'P'}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {isAuthenticated ? userName : businessName}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {isAuthenticated
                      ? `${authEmail || businessName} · ${authRoleLabel || 'Member'}`
                      : `Guest workspace · ${userName}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="Close more menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3 space-y-1">
              <p className="px-3.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Operations
              </p>
              {[
                { id: 'expenses' as NavPage, label: 'Expenses', desc: 'Track spending & bills', icon: Wallet },
                { id: 'reports' as NavPage, label: 'Reports', desc: 'Sales, P&L & valuation', icon: BarChart3 },
              ].map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-all active:scale-[0.99] ${
                      active
                        ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                        : 'text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          active
                            ? 'bg-teal-600 text-white'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{item.label}</p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {item.desc}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                  </button>
                );
              })}

              <p className="px-3.5 pt-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Workspace & Account
              </p>

              <button
                type="button"
                onClick={() => handleSettingsSectionClick('business-profile-section')}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-slate-800 hover:bg-slate-100 active:scale-[0.99] transition-all dark:text-slate-100 dark:hover:bg-slate-800/80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <Building2 className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Business Profile</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {businessName} · Currency & receipt info
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              </button>

              <button
                type="button"
                onClick={() => handleSettingsSectionClick('notifications-section')}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-slate-800 hover:bg-slate-100 active:scale-[0.99] transition-all dark:text-slate-100 dark:hover:bg-slate-800/80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <Settings className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Settings</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      Theme, alert chimes & preferences
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              </button>

              <button
                type="button"
                onClick={handleAccountProfileClick}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-slate-800 hover:bg-slate-100 active:scale-[0.99] transition-all dark:text-slate-100 dark:hover:bg-slate-800/80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <User className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Account & Security</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {isAuthenticated
                        ? `${authEmail || userName} · ${authRoleLabel || 'Account'}`
                        : 'Sign in to access your account'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              </button>

              {!isInstalled && (isInstallable || isIOS) && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    if (isInstallable) install();
                    else setShowIOSGuide(true);
                  }}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-teal-700 hover:bg-teal-50 transition-colors dark:text-teal-300 dark:hover:bg-teal-950/40"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    <Download className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-semibold">Install PesaPilot App</span>
                </button>
              )}
            </div>

            <div className="border-t border-slate-100 p-3 dark:border-slate-800">
              {isAuthenticated && onSignOut ? (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onSignOut();
                  }}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onOpenAuthModal();
                  }}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F2544] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#16335c] transition-colors dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Sign In / Create Account</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showIOSGuide && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-[#111B2E]">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Install PesaPilot on iOS
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
              <br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-lg bg-[#0F2544] py-2.5 text-xs font-semibold text-white hover:bg-[#16335c] dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
