import React, { useEffect, useState } from 'react';
import { Bell, Check, Monitor, Moon, Save, ShieldCheck, Sun, Volume2 } from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import {
  saveBusinessProfileOffline,
  saveUserAndPreferencesOffline,
} from '../db/operations';
import { resolveNotificationPreferences } from '../services/notificationService';
import { updateOwnCloudProfile } from '../services/authService';
import type {
  AppPreferences,
  AppSettings,
  BusinessProfile,
  CurrencyCode,
  NavigationTarget,
  NotificationPreferences,
  ThemePreference,
  UserProfile,
} from '../types/models';
import { CURRENCY_CONFIG } from '../utils/formatters';
import { playAlertSound, unlockAudio, type AlertSoundKind } from '../utils/sound';

interface SettingsPageProps {
  business: BusinessProfile;
  settings: AppSettings;
  themePreference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  onThemeChange: (next: ThemePreference) => Promise<void>;
  authUserId?: string | null;
  activeUserProfile?: UserProfile;
  onProfileUpdated?: (profile: UserProfile) => void;
  authEmail?: string | null;
  authRoleLabel?: string | null;
  isAuthenticated?: boolean;
  focusSection?: NavigationTarget['settingsSection'] | null;
  focusNonce?: number;
}

const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'light',
    label: 'Light',
    description: 'Always use the bright daylight interface.',
    icon: Sun,
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Deep navy surfaces for low-light comfort.',
    icon: Moon,
  },
  {
    id: 'system',
    label: 'System',
    description: 'Automatically match your device preference.',
    icon: Monitor,
  },
];

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500';

const SELECT_CLASS =
  'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100';

export const SettingsPage: React.FC<SettingsPageProps> = ({
  business,
  settings,
  themePreference,
  resolvedTheme,
  onThemeChange,
  authUserId,
  activeUserProfile,
  onProfileUpdated,
  authEmail,
  authRoleLabel,
  isAuthenticated,
  focusSection,
  focusNonce,
}) => {
  const { notify } = useToast();
  const effectiveUserProfile = activeUserProfile ?? settings.userProfile;

  // Business form state
  const [bizName, setBizName] = useState(business.name);
  const [bizTagline, setBizTagline] = useState(business.tagline);
  const [bizCategory, setBizCategory] = useState(business.category);
  const [bizAddress, setBizAddress] = useState(business.address);
  const [bizPhone, setBizPhone] = useState(business.phone);
  const [bizEmail, setBizEmail] = useState(business.email);
  const [bizTaxId, setBizTaxId] = useState(business.taxId);
  const [bizCurrency, setBizCurrency] = useState<CurrencyCode>(business.currency);
  const [bizThreshold, setBizThreshold] = useState(String(business.defaultLowStockThreshold));

  // User & preferences state
  const [userName, setUserName] = useState(effectiveUserProfile.name);
  const [userEmail, setUserEmail] = useState(effectiveUserProfile.email);
  const [userPhone, setUserPhone] = useState(effectiveUserProfile.phone);
  const [userRole, setUserRole] = useState<UserProfile['role']>(effectiveUserProfile.role);
  const [showOutOfStockInPos, setShowOutOfStockInPos] = useState(
    settings.preferences.showOutOfStockInPos
  );
  const [receiptFooter, setReceiptFooter] = useState(settings.preferences.receiptFooter);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(() =>
    resolveNotificationPreferences(settings.preferences.notifications)
  );

  useEffect(() => {
    setUserName(effectiveUserProfile.name);
    setUserEmail(effectiveUserProfile.email);
    setUserPhone(effectiveUserProfile.phone);
    setUserRole(effectiveUserProfile.role);
  }, [
    authUserId,
    effectiveUserProfile.name,
    effectiveUserProfile.email,
    effectiveUserProfile.phone,
    effectiveUserProfile.role,
  ]);

  useEffect(() => {
    setNotifPrefs(resolveNotificationPreferences(settings.preferences.notifications));
  }, [settings.preferences.notifications]);

  useEffect(() => {
    if (!focusSection || !focusNonce) return;
    const timer = setTimeout(() => {
      const target = document.getElementById(focusSection);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [focusSection, focusNonce]);

  const handleToggleNotificationPref = async (key: keyof NotificationPreferences) => {
    const next: NotificationPreferences = {
      ...notifPrefs,
      [key]: !notifPrefs[key],
    };
    setNotifPrefs(next);
    try {
      await saveUserAndPreferencesOffline(
        effectiveUserProfile,
        {
          ...settings.preferences,
          autoSync: true,
          theme: themePreference,
          notifications: next,
        },
        {
          authUserId: authUserId ?? null,
          activeBusinessId: business.id,
        }
      );
      if (key === 'soundEnabled' && next.soundEnabled) {
        unlockAudio();
      }
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save preference.');
    }
  };

  const handlePreviewSound = (kind: AlertSoundKind, label: string) => {
    unlockAudio();
    const played = playAlertSound(kind, { force: true });
    if (!played) {
      notify('info', 'Audio Unavailable', `Unable to play ${label} on this browser or device.`);
    }
  };

  useEffect(() => {
    setBizName(business.name);
    setBizTagline(business.tagline);
    setBizCategory(business.category);
    setBizAddress(business.address);
    setBizPhone(business.phone);
    setBizEmail(business.email);
    setBizTaxId(business.taxId);
    setBizCurrency(business.currency);
    setBizThreshold(String(business.defaultLowStockThreshold));
  }, [
    business.id,
    business.updatedAt,
    business.name,
    business.tagline,
    business.category,
    business.address,
    business.phone,
    business.email,
    business.taxId,
    business.currency,
    business.defaultLowStockThreshold,
  ]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveBusinessProfileOffline({
        id: business.id,
        name: bizName,
        tagline: bizTagline,
        category: bizCategory,
        address: bizAddress,
        phone: bizPhone,
        email: bizEmail,
        taxId: bizTaxId,
        currency: bizCurrency,
        defaultLowStockThreshold: Math.max(0, Number(bizThreshold) || 5),
      });
      notify('success', 'Business Settings Saved', 'Your business details have been updated.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleSaveProfileAndPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const profile: UserProfile = {
        name: userName.trim() || 'Business Owner',
        email: userEmail.trim(),
        phone: userPhone.trim(),
        role: userRole,
      };
      const prefs: AppPreferences = {
        autoSync: true,
        receiptFooter: receiptFooter.trim(),
        showOutOfStockInPos,
        compactTables: settings.preferences.compactTables,
        theme: themePreference,
        notifications: notifPrefs,
      };
      await saveUserAndPreferencesOffline(profile, prefs, {
        authUserId: authUserId ?? null,
        activeBusinessId: business.id,
      });
      onProfileUpdated?.(profile);
      if (isAuthenticated && authUserId) {
        updateOwnCloudProfile(authUserId, {
          fullName: profile.name,
          phone: profile.phone,
        }).catch(() => {
          // Best-effort cloud profile update; local cache remains scoped to authUserId
        });
      }
      notify('success', 'Preferences Saved', 'User profile and app preferences updated.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Appearance & Theme */}
      <section
        id="appearance-section"
        className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 dark:border-slate-800 dark:bg-[#111B2E]"
      >
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">
              Appearance
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Choose how PesaPilot looks on this device. System follows your OS or browser setting.
            </p>
          </div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active: <span className="capitalize text-teal-700 dark:text-teal-400">{resolvedTheme}</span>
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Theme preference">
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon;
            const selected = themePreference === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onThemeChange(option.id)}
                className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors ${
                  selected
                    ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0B1220] dark:hover:border-slate-600 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                      selected
                        ? 'bg-teal-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  {selected && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <div>
                  <p
                    className={`text-sm font-semibold ${
                      selected
                        ? 'text-[#0F2544] dark:text-teal-300'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {option.label}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {option.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Notifications & Sound Alerts */}
      <section
        id="notifications-section"
        className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 dark:border-slate-800 dark:bg-[#111B2E]"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
            <Bell className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">
              Notifications & Alert Sounds
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Control in-app business alerts and lightweight Web Audio chimes. Cloud sync continues automatically in the background.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
          {(
            [
              {
                key: 'lowStockAlerts' as const,
                title: 'Low-stock alerts',
                desc: 'Alert when a product reaches or falls below its minimum threshold.',
              },
              {
                key: 'outOfStockAlerts' as const,
                title: 'Out-of-stock alerts',
                desc: 'High-priority notice with a Restock shortcut when stock hits zero.',
              },
              {
                key: 'saleNotifications' as const,
                title: 'Sale notifications',
                desc: 'Record completed POS sales in the notification bell.',
              },
              {
                key: 'syncWarnings' as const,
                title: 'Synchronization warnings',
                desc: 'Surface server stock conflicts so nothing is silently lost.',
              },
              {
                key: 'soundEnabled' as const,
                title: 'Notification sounds',
                desc: 'Play short synthesized chimes on new alerts after user interaction.',
              },
            ]
          ).map((item) => {
            const enabled = notifPrefs[item.key];
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={item.title}
                  onClick={() => handleToggleNotificationPref(item.key)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    enabled ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <Volume2 className="h-3.5 w-3.5" />
            Preview alert chimes
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handlePreviewSound('low_stock', 'Low-Stock Chime')}
              className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 active:scale-[0.98] transition-all dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70"
            >
              Low-Stock Chime
            </button>
            <button
              type="button"
              onClick={() => handlePreviewSound('out_of_stock', 'Out-of-Stock Alert')}
              className="rounded-lg border border-red-200 bg-red-50/80 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 active:scale-[0.98] transition-all dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
            >
              Out-of-Stock Alert
            </button>
            <button
              type="button"
              onClick={() => handlePreviewSound('sale', 'Sale Chime')}
              className="rounded-lg border border-teal-200 bg-teal-50/80 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 active:scale-[0.98] transition-all dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-950/70"
            >
              Sale Chime
            </button>
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            Note: Alerts work inside the open app offline and online (background OS push notifications are not enabled).
          </p>
        </div>
      </section>

      {/* Business Profile & Currency */}
      <form
        id="business-profile-section"
        onSubmit={handleSaveBusiness}
        className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 dark:border-slate-800 dark:bg-[#111B2E]"
      >
        <div>
          <h2 className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">
            Business Profile & Currency
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Appears on receipts, financial reports, and business summaries.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Business Name *
            </label>
            <input
              type="text"
              required
              value={bizName}
              onChange={(e) => setBizName(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Business Tagline
            </label>
            <input
              type="text"
              value={bizTagline}
              onChange={(e) => setBizTagline(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Business Category
            </label>
            <input
              type="text"
              value={bizCategory}
              onChange={(e) => setBizCategory(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Currency
            </label>
            <select
              value={bizCurrency}
              onChange={(e) => setBizCurrency(e.target.value as CurrencyCode)}
              className={SELECT_CLASS}
            >
              {Object.values(CURRENCY_CONFIG).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Phone Number
            </label>
            <input
              type="text"
              value={bizPhone}
              onChange={(e) => setBizPhone(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Business Email
            </label>
            <input
              type="email"
              value={bizEmail}
              onChange={(e) => setBizEmail(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Address / Location
            </label>
            <input
              type="text"
              value={bizAddress}
              onChange={(e) => setBizAddress(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Tax ID / TIN (Optional)
            </label>
            <input
              type="text"
              value={bizTaxId}
              onChange={(e) => setBizTaxId(e.target.value)}
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Default Low-Stock Alert Threshold
            </label>
            <input
              type="number"
              min="0"
              value={bizThreshold}
              onChange={(e) => setBizThreshold(e.target.value)}
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Save className="h-3.5 w-3.5" />
            Save Business Details
          </button>
        </div>
      </form>

      {/* User Profile & App Preferences */}
      <form
        id="account-profile-section"
        onSubmit={handleSaveProfileAndPrefs}
        className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 dark:border-slate-800 dark:bg-[#111B2E]"
      >
        <div>
          <h2 className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">
            Account, Security & Preferences
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Operator identity, active workspace role, and POS behavior.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#0E1729]">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {isAuthenticated ? authEmail || 'Signed in' : 'Local Offline Mode'}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Workspace: {business.name} · Role:{' '}
                {isAuthenticated ? authRoleLabel || userRole : `${userRole} (local)`}
              </p>
            </div>
          </div>
          <span className="inline-flex w-fit items-center rounded-md bg-white px-2.5 py-1 text-[11px] font-medium text-teal-700 border border-slate-200 dark:border-slate-700 dark:bg-[#111B2E] dark:text-teal-400">
            Auto-sync active when signed in
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Operator Name
            </label>
            <input
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Role
            </label>
            <select
              value={userRole}
              onChange={(e) => setUserRole(e.target.value as UserProfile['role'])}
              className={SELECT_CLASS}
            >
              <option value="Owner">Owner</option>
              <option value="Manager">Manager</option>
              <option value="Cashier">Cashier</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Contact Email
            </label>
            <input
              type="email"
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Contact Phone
            </label>
            <input
              type="text"
              value={userPhone}
              onChange={(e) => setUserPhone(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Receipt Footer Message
          </label>
          <input
            type="text"
            value={receiptFooter}
            onChange={(e) => setReceiptFooter(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>

        <div className="space-y-2.5">
          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer dark:text-slate-300">
            <input
              type="checkbox"
              checked={showOutOfStockInPos}
              onChange={(e) => setShowOutOfStockInPos(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600 dark:border-slate-600 dark:bg-[#0B1220]"
            />
            Show out-of-stock products (disabled) in Point of Sale grid
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Save className="h-3.5 w-3.5" />
            Save Preferences
          </button>
        </div>
      </form>
    </div>
  );
};
