import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  Download,
  LogOut,
  Package,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import {
  clearAllLocalData,
  db,
  exportLocalBackup,
  importLocalBackup,
  loadStarterProducts,
} from '../db/database';
import {
  saveBusinessProfileOffline,
  saveUserAndPreferencesOffline,
} from '../db/operations';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  supabaseHost,
  verifySupabaseReachable,
  type SupabaseConnectivityStatus,
} from '../lib/supabase';
import { pullFromSupabase } from '../services/syncEngine';
import migrationSql from '../../supabase/migrations/001_pesapilot_schema.sql?raw';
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
  onSyncNow,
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

  // Supabase Auth & Connectivity state
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [cloudSessionEmail, setCloudSessionEmail] = useState<string | null>(settings.cloudEmail);
  const [authLoading, setAuthLoading] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [cloudStatus, setCloudStatus] = useState<SupabaseConnectivityStatus | null>(null);
  const [checkingCloud, setCheckingCloud] = useState(false);
  const [pullingCloud, setPullingCloud] = useState(false);

  const [confirmClear, setConfirmClear] = useState(false);

  const refreshCloudStatus = async (showToast = false) => {
    if (!isSupabaseConfigured) return;
    setCheckingCloud(true);
    try {
      const status = await verifySupabaseReachable();
      setCloudStatus(status);
      setCloudSessionEmail(status.email);
      if (showToast) {
        if (!status.reachable) {
          notify('error', 'Supabase Unreachable', status.error ?? 'Check internet connection.');
        } else if (!status.schemaReady) {
          notify(
            'info',
            'Connected — Schema Pending',
            'Supabase project is reachable, but migration SQL has not been applied yet.'
          );
        } else {
          notify('success', 'Supabase Connected', `Verified live connection to ${status.host}.`);
        }
      }
    } finally {
      setCheckingCloud(false);
    }
  };

  useEffect(() => {
    refreshCloudStatus(false);
  }, []);

  useEffect(() => {
    setCloudSessionEmail(settings.cloudEmail);
  }, [settings.cloudEmail]);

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
      notify('success', 'Business Settings Saved', 'Updated locally and queued for sync.');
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

  const handleSupabaseSignIn = async (mode: 'signin' | 'signup') => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    if (!authEmail.trim() || !authPassword) {
      notify('error', 'Credentials Required', 'Enter email and password.');
      return;
    }
    setAuthLoading(true);
    setPendingConfirmationEmail(null);
    try {
      const res =
        mode === 'signin'
          ? await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword })
          : await supabase.auth.signUp({ email: authEmail.trim(), password: authPassword });
      if (res.error) throw res.error;

      if (!res.data.session) {
        const pendingEmail = res.data.user?.email ?? authEmail.trim();
        setPendingConfirmationEmail(pendingEmail);
        notify(
          'info',
          'Confirmation Email Sent',
          `Check ${pendingEmail} to confirm your account, then click Sign In to Sync.`
        );
        return;
      }

      const email = res.data.user?.email ?? authEmail.trim();
      setCloudSessionEmail(email);
      await db.settings.update('app_settings', {
        cloudUserId: res.data.user?.id ?? null,
        cloudEmail: email,
      });
      notify(
        'success',
        mode === 'signin' ? 'Signed In to Cloud' : 'Account Created',
        `Authenticated as ${email}`
      );
      await refreshCloudStatus(false);
      await onSyncNow();
    } catch (err) {
      notify('error', 'Authentication Error', err instanceof Error ? err.message : 'Failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSupabaseSignOut = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setCloudSessionEmail(null);
    await db.settings.update('app_settings', { cloudUserId: null, cloudEmail: null });
    notify('info', 'Signed Out', 'Local data remains available offline.');
  };

  const handleExportJson = async () => {
    const json = await exportLocalBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pesapilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Backup Downloaded', 'Full IndexedDB backup exported.');
  };

  const handleDownloadSqlMigration = () => {
    const blob = new Blob([migrationSql], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pesapilot_database.sql';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('success', 'SQL Migration Downloaded', 'Saved pesapilot_database.sql.');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importLocalBackup(text);
      notify('success', 'Backup Restored', 'All business records have been imported.');
    } catch (err) {
      notify('error', 'Import Failed', err instanceof Error ? err.message : 'Invalid file.');
    }
    e.target.value = '';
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

      {/* Supabase Cloud Sync Configuration */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F2544]">
              Cloud Synchronization (Supabase)
            </h2>
            <p className="text-xs text-slate-500">
              {isSupabaseConfigured
                ? `Connected project: ${supabaseHost ?? 'Configured'}`
                : 'Connect your Supabase project to sync IndexedDB transactions across devices.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isSupabaseConfigured && (
              <button
                type="button"
                disabled={checkingCloud}
                onClick={() => refreshCloudStatus(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingCloud ? 'animate-spin' : ''}`} />
                Test Connection
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              {isSupabaseConfigured ? (
                <>
                  <Cloud className="h-4 w-4 text-teal-600" />
                  <span className="text-teal-700">
                    {cloudStatus?.reachable ? 'Reachable' : 'Configured'}
                  </span>
                </>
              ) : (
                <>
                  <CloudOff className="h-4 w-4 text-slate-400" />
                  <span className="text-slate-600">Local-Only Mode</span>
                </>
              )}
            </span>
          </div>
        </div>

        {isSupabaseConfigured && cloudStatus && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-500">Connection</span>
              <p className="mt-1 flex items-center gap-1.5 font-semibold text-slate-900">
                {cloudStatus.reachable ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                    Live & Reachable
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                    Offline / Unreachable
                  </>
                )}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-500">Database Schema</span>
              <p className="mt-1 flex items-center gap-1.5 font-semibold text-slate-900">
                {cloudStatus.schemaReady ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                    Tables Ready
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                    Migration Pending
                  </>
                )}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-500">Session</span>
              <p className="mt-1 truncate font-semibold text-slate-900">
                {cloudSessionEmail ? cloudSessionEmail : 'Not signed in'}
              </p>
            </div>
          </div>
        )}

        {isSupabaseConfigured && cloudStatus?.reachable && !cloudStatus.schemaReady && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 leading-relaxed space-y-2.5">
            <div>
              <p className="font-semibold">Action Needed: Run SQL Schema Migration</p>
              <p className="mt-1">
                PesaPilot connected to <code className="font-mono">{cloudStatus.host}</code>, but the
                application tables (<code className="font-mono">businesses</code>,{' '}
                <code className="font-mono">products</code>, <code className="font-mono">sales</code>, etc.)
                have not been created in Postgres yet. Download the migration file below and run it in your
                Supabase SQL Editor.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={handleDownloadSqlMigration}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2544] hover:bg-amber-100/60"
              >
                <Download className="h-3.5 w-3.5 text-teal-600" />
                Download pesapilot_database.sql
              </button>
            </div>
          </div>
        )}

        {!isSupabaseConfigured ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 leading-relaxed space-y-2">
            <p>
              <strong>Local-Only Development Mode:</strong>{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> are not set. PesaPilot stores
              all products, POS sales, expenses, and sync queue entries reliably in IndexedDB.
            </p>
            <p>
              To enable cloud synchronization, run{' '}
              <code className="font-mono">supabase/migrations/001_pesapilot_schema.sql</code> in your
              Supabase SQL Editor and add your project URL and anon key to <code className="font-mono">.env</code>.
            </p>
          </div>
        ) : cloudSessionEmail ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/60 p-4">
            <div className="text-xs">
              <p className="font-semibold text-teal-900">Signed in as {cloudSessionEmail}</p>
              <p className="text-teal-700">Pending queue items will sync automatically when online.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSyncNow}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Now
              </button>
              <button
                type="button"
                disabled={pullingCloud}
                onClick={async () => {
                  setPullingCloud(true);
                  try {
                    const res = await pullFromSupabase(business.id);
                    notify('success', 'Cloud Pull Complete', res.message);
                  } catch (err) {
                    notify('error', 'Cloud Pull Failed', err instanceof Error ? err.message : 'Error');
                  } finally {
                    setPullingCloud(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                {pullingCloud ? 'Pulling...' : 'Pull Cloud Data'}
              </button>
              <button
                type="button"
                onClick={handleSupabaseSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingConfirmationEmail && (
              <div className="rounded-lg border border-teal-200 bg-teal-50 p-3.5 text-xs text-teal-900">
                <strong>Confirm your email:</strong> A verification link was sent to{' '}
                <span className="font-mono">{pendingConfirmationEmail}</span>. Confirm your email
                address and then click <strong>Sign In to Sync</strong>.
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Supabase user email"
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
              <input
                type="password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Password"
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
              <div className="sm:col-span-2 flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => handleSupabaseSignIn('signin')}
                  className="rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16335c] disabled:opacity-60"
                >
                  Sign In to Sync
                </button>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => handleSupabaseSignIn('signup')}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Create Account
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Data Backup & Maintenance */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-bold text-[#0F2544]">
            Local Data & Backup Management
          </h2>
          <p className="text-xs text-slate-500">
            Export an offline JSON backup of your business database or restore from a saved file.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON Backup
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5" />
            Import Backup
            <input type="file" accept="application/json" onChange={handleImportJson} className="hidden" />
          </label>

          <button
            type="button"
            onClick={async () => {
              const count = await loadStarterProducts(business.id);
              notify(
                'info',
                count > 0 ? 'Starter Products Added' : 'Already Loaded',
                count > 0
                  ? `Added ${count} sample products.`
                  : 'Starter products are already in your catalog.'
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Package className="h-3.5 w-3.5 text-teal-600" />
            Load Starter Products
          </button>

          <button
            type="button"
            onClick={handleDownloadSqlMigration}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#0F2544] hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-teal-600" />
            Download pesapilot_database.sql
          </button>

          <a
            href="/pesapilot-source.zip"
            download="pesapilot-source.zip"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#0F2544] hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-teal-600" />
            Download Source (.zip)
          </a>

          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Transactions & Products
          </button>
        </div>
      </div>

      {confirmClear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Clear Local Business Data?</h3>
            <p className="mt-2 text-sm text-slate-600">
              This removes all local products, sales, expenses, and queued sync items from IndexedDB.
              Export a JSON backup first if needed.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearAllLocalData();
                  setConfirmClear(false);
                  notify('success', 'Local Data Cleared', 'Products and transactions reset.');
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
