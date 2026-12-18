import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import {
  isSupabaseConfigured,
  verifySupabaseReachable,
  type SupabaseConnectivityStatus,
} from '../lib/supabase';
import { clearSyncedQueueHistory } from '../services/syncEngine';
import { formatDateTime } from '../utils/formatters';

interface SyncStatusModalProps {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  onSyncNow: (forceRetry?: boolean) => Promise<void>;
  onClose: () => void;
}

export const SyncStatusModal: React.FC<SyncStatusModalProps> = ({
  isOnline,
  isSyncing,
  lastSyncedAt,
  onSyncNow,
  onClose,
}) => {
  const [cloudStatus, setCloudStatus] = useState<SupabaseConnectivityStatus | null>(null);

  useEffect(() => {
    if (isSupabaseConfigured) {
      verifySupabaseReachable().then(setCloudStatus);
    }
  }, [isOnline, isSyncing]);

  const queueItems = useLiveQuery(
    () => db.syncQueue.orderBy('createdAt').reverse().limit(50).toArray(),
    [],
    []
  );
  const logs = useLiveQuery(
    () => db.syncLogs.orderBy('timestamp').reverse().limit(25).toArray(),
    [],
    []
  );

  const pendingCount = queueItems.filter((i) => i.status === 'pending' || i.status === 'syncing').length;
  const failedCount = queueItems.filter((i) => i.status === 'failed').length;
  const syncedCount = queueItems.filter((i) => i.status === 'synced').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Synchronization & Offline Queue</h3>
            <p className="text-xs text-slate-500">
              Changes are stored safely in IndexedDB first and synced idempotently when connected.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sync details"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                {isOnline ? (
                  <Wifi className="h-4 w-4 text-teal-600" />
                ) : (
                  <WifiOff className="h-4 w-4 text-amber-600" />
                )}
                Device Network
              </div>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {isOnline ? 'Online' : 'Offline Mode'}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                {isSupabaseConfigured ? (
                  <Cloud className="h-4 w-4 text-teal-600" />
                ) : (
                  <CloudOff className="h-4 w-4 text-slate-500" />
                )}
                Cloud Backend
              </div>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {!isSupabaseConfigured
                  ? 'Local-Only Mode'
                  : cloudStatus?.reachable
                  ? cloudStatus.schemaReady
                    ? cloudStatus.authenticated
                      ? 'Connected & Signed In'
                      : 'Connected (Sign-in Needed)'
                    : 'Connected (Schema Pending)'
                  : 'Checking / Offline'}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Clock className="h-4 w-4 text-[#0F2544]" />
                Last Cloud Sync
              </div>
              <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                {lastSyncedAt ? formatDateTime(lastSyncedAt) : 'Not synced yet'}
              </p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
              <p className="font-semibold">Local-Only Storage Mode Active</p>
              <p className="mt-1">
                No Supabase credentials (<code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>) were detected. All sales,
                inventory updates, and expenses continue working offline in IndexedDB. Pending operations stay
                queued safely without fake cloud confirmation.
              </p>
            </div>
          )}

          {isSupabaseConfigured && cloudStatus && !cloudStatus.schemaReady && cloudStatus.reachable && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
              <p className="font-semibold">Supabase Connected — Database Migration Required</p>
              <p className="mt-1">
                PesaPilot reached <code className="font-mono">{cloudStatus.host}</code>, but the database
                tables have not been created yet. Run{' '}
                <code className="font-mono">supabase/migrations/001_pesapilot_schema.sql</code> in your
                Supabase SQL Editor, then sign in under Settings → Cloud Synchronization.
              </p>
            </div>
          )}

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                Sync Queue ({pendingCount} pending · {failedCount} failed · {syncedCount} completed)
              </div>
              <div className="flex items-center gap-2">
                {syncedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => clearSyncedQueueHistory()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Completed
                  </button>
                )}
                {failedCount > 0 && (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => onSyncNow(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    Retry Failed
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => onSyncNow(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#16335c] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? 'Syncing...' : 'Sync Now'}
                </button>
              </div>
            </div>

            {queueItems.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
                No queued operations. Every local record is accounted for.
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Operation</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                      <th className="px-3.5 py-2.5 font-medium">Attempts</th>
                      <th className="px-3.5 py-2.5 font-medium">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {queueItems.map((item) => (
                      <tr key={item.id ?? item.operationId} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium capitalize text-slate-900">
                            {item.entityType.replace('_', ' ')} · {item.action.replace('_', ' ')}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400 truncate max-w-[220px]">
                            {item.operationId}
                          </div>
                          {item.lastError && (
                            <p className="mt-1 text-[11px] text-red-600">{item.lastError}</p>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {item.status === 'synced' && (
                            <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Synced
                            </span>
                          )}
                          {item.status === 'pending' && (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <Clock className="h-3.5 w-3.5" /> Pending
                            </span>
                          )}
                          {item.status === 'syncing' && (
                            <span className="inline-flex items-center gap-1 font-medium text-[#0F2544]">
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Syncing
                            </span>
                          )}
                          {item.status === 'failed' && (
                            <span className="inline-flex items-center gap-1 font-medium text-red-600">
                              <AlertTriangle className="h-3.5 w-3.5" /> Failed
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-600">
                          {item.attempts}
                        </td>
                        <td className="px-3.5 py-2.5 tabular-nums text-slate-500">
                          {formatDateTime(item.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {logs.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Recent Sync Activity Log
              </h4>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
                {logs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-3 px-3.5 py-2">
                    <span className={log.status === 'error' ? 'text-red-600' : 'text-slate-700'}>
                      {log.message}
                    </span>
                    <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                      {formatDateTime(log.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
