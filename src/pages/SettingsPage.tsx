import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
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
  UserProfile,
} from '../types/models';
import { CURRENCY_CONFIG } from '../utils/formatters';

interface SettingsPageProps {
  business: BusinessProfile;
  settings: AppSettings;
  onSyncNow: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  business,
  settings,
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
  const [autoSync, setAutoSync] = useState(settings.preferences.autoSync);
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
        autoSync,
        receiptFooter: receiptFooter.trim(),
        showOutOfStockInPos,
        compactTables: settings.preferences.compactTables,
      };
      await saveUserAndPreferencesOffline(profile, prefs);
      notify('success', 'Preferences Saved', 'User profile and app preferences updated.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Error');
    }
  };


  return (
    <div className="space-y-6 max-w-4xl">
      {/* Business Profile & Currency */}
      <form
        onSubmit={handleSaveBusiness}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-base font-bold text-[#0F2544]">
            Business Profile & Currency
          </h2>
          <p className="text-xs text-slate-500">
            Appears on receipts, financial reports, and business summaries.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">Business Name *</label>
            <input
              type="text"
              required
              value={bizName}
              onChange={(e) => setBizName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Business Tagline</label>
            <input
              type="text"
              value={bizTagline}
              onChange={(e) => setBizTagline(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Business Category</label>
            <input
              type="text"
              value={bizCategory}
              onChange={(e) => setBizCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Currency</label>
            <select
              value={bizCurrency}
              onChange={(e) => setBizCurrency(e.target.value as CurrencyCode)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              {Object.values(CURRENCY_CONFIG).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Phone Number</label>
            <input
              type="text"
              value={bizPhone}
              onChange={(e) => setBizPhone(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Business Email</label>
            <input
              type="email"
              value={bizEmail}
              onChange={(e) => setBizEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Address / Location</label>
            <input
              type="text"
              value={bizAddress}
              onChange={(e) => setBizAddress(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Tax ID / TIN (Optional)
            </label>
            <input
              type="text"
              value={bizTaxId}
              onChange={(e) => setBizTaxId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Default Low-Stock Alert Threshold
            </label>
            <input
              type="number"
              min="0"
              value={bizThreshold}
              onChange={(e) => setBizThreshold(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c]"
          >
            <Save className="h-3.5 w-3.5" />
            Save Business Details
          </button>
        </div>
      </form>

      {/* User Profile & App Preferences */}
      <form
        onSubmit={handleSaveProfileAndPrefs}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-base font-bold text-[#0F2544]">
            User Profile & Preferences
          </h2>
          <p className="text-xs text-slate-500">
            Configure operator identity, POS behavior, and automatic synchronization.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">Operator Name</label>
            <input
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Role</label>
            <select
              value={userRole}
              onChange={(e) => setUserRole(e.target.value as UserProfile['role'])}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            >
              <option value="Owner">Owner</option>
              <option value="Manager">Manager</option>
              <option value="Cashier">Cashier</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Contact Email</label>
            <input
              type="email"
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Contact Phone</label>
            <input
              type="text"
              value={userPhone}
              onChange={(e) => setUserPhone(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Receipt Footer Message</label>
          <input
            type="text"
            value={receiptFooter}
            onChange={(e) => setReceiptFooter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div className="space-y-2.5">
          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            Automatically synchronize pending records when connectivity returns
          </label>
          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showOutOfStockInPos}
              onChange={(e) => setShowOutOfStockInPos(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            Show out-of-stock products (disabled) in Point of Sale grid
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c]"
          >
            <Save className="h-3.5 w-3.5" />
            Save Preferences
          </button>
        </div>
      </form>
    </div>
  );
};
