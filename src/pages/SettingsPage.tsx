import React, { useEffect, useState } from 'react';
import { Check, Monitor, Moon, Save, Sun } from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import {
  saveBusinessProfileOffline,
  saveUserAndPreferencesOffline,
} from '../db/operations';
import type {
  AppPreferences,
  AppSettings,
  BusinessProfile,
  CurrencyCode,
  ThemePreference,
  UserProfile,
} from '../types/models';
import { CURRENCY_CONFIG } from '../utils/formatters';

interface SettingsPageProps {
  business: BusinessProfile;
  settings: AppSettings;
  themePreference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  onThemeChange: (next: ThemePreference) => Promise<void>;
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
}) => {
  const { notify } = useToast();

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
  const [userName, setUserName] = useState(settings.userProfile.name);
  const [userEmail, setUserEmail] = useState(settings.userProfile.email);
  const [userPhone, setUserPhone] = useState(settings.userProfile.phone);
  const [userRole, setUserRole] = useState<UserProfile['role']>(settings.userProfile.role);
  const [showOutOfStockInPos, setShowOutOfStockInPos] = useState(
    settings.preferences.showOutOfStockInPos
  );
  const [receiptFooter, setReceiptFooter] = useState(settings.preferences.receiptFooter);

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
      };
      await saveUserAndPreferencesOffline(profile, prefs);
      notify('success', 'Preferences Saved', 'User profile and app preferences updated.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Appearance & Theme */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 dark:border-slate-800 dark:bg-[#111B2E]">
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

      {/* Business Profile & Currency */}
      <form
        onSubmit={handleSaveBusiness}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 dark:border-slate-800 dark:bg-[#111B2E]"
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
            User Profile & Preferences
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure operator identity and POS behavior.
          </p>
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
