import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  CloudAlert,
  PackageMinus,
  PackagePlus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import {
  clearReadNotifications,
  formatRelativeNotificationTime,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService';
import type { AppNotification, NavigationTarget } from '../types/models';
import { formatDateTime } from '../utils/formatters';

interface NotificationCenterProps {
  businessId: string;
  onNavigateTarget: (target: Omit<NavigationTarget, 'nonce'>) => void;
}

function getNotificationMeta(note: AppNotification): {
  icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  label: string;
} {
  switch (note.type) {
    case 'out_of_stock':
      return {
        icon: PackageMinus,
        iconBg: 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400',
        label: 'Out of Stock',
      };
    case 'low_stock':
      return {
        icon: AlertTriangle,
        iconBg: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
        label: 'Low Stock',
      };
    case 'sale_completed':
      return {
        icon: ShoppingBag,
        iconBg: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400',
        label: 'Sale',
      };
    case 'sync_conflict':
      return {
        icon: CloudAlert,
        iconBg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
        label: 'Sync Warning',
      };
    case 'inventory_adjustment':
    default:
      return {
        icon: PackagePlus,
        iconBg: 'bg-slate-100 text-[#0F2544] dark:bg-slate-800 dark:text-sky-300',
        label: 'Inventory',
      };
  }
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  businessId,
  onNavigateTarget,
}) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const containerRef = useRef<HTMLDivElement>(null);

  // Strictly scoped by businessId for multi-business isolation; use undefined
  // while switching so previous business rows never linger in the badge or panel.
  const notificationsQuery = useLiveQuery(
    async () => {
      const rows = await db.notifications
        .where('businessId')
        .equals(businessId)
        .toArray();
      return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    [businessId]
  );

  const notifications = useMemo(() => notificationsQuery ?? [], [notificationsQuery]);

  useEffect(() => {
    setOpen(false);
    setFilter('all');
  }, [businessId]);

  const unreadCount = useMemo(
    () => notifications.reduce((acc, n) => acc + (n.read ? 0 : 1), 0),
    [notifications]
  );
  const readCount = notifications.length - unreadCount;

  const visibleNotifications = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.read) : notifications),
    [notifications, filter]
  );

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  const handleOpenNotification = async (note: AppNotification) => {
    if (!note.read) {
      await markNotificationRead(note.id);
    }
    if (note.action) {
      setOpen(false);
      onNavigateTarget({
        page: note.action.page,
        productId: note.action.productId,
        mode: note.action.mode,
        stockFilter: note.action.stockFilter,
        settingsSection: note.action.settingsSection,
      });
    }
  };

  const handleMarkOneRead = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await markNotificationRead(id);
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead(businessId);
  };

  const handleClearRead = async () => {
    await clearReadNotifications(businessId);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : 'Notifications'
        }
        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-all hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unreadCount > 0 && (
          <span
            key={unreadCount}
            className="animate-pp-badge absolute -right-1 -top-1 flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white dark:ring-[#0E1729]"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Mobile subtle backdrop */}
          <div
            className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px] sm:hidden"
            onClick={() => setOpen(false)}
          />

          <div
            role="dialog"
            aria-label="Notifications panel"
            className="animate-pp-dropdown fixed inset-x-3 top-[4.1rem] z-50 flex max-h-[78vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[400px] sm:max-h-[520px] dark:border-slate-700 dark:bg-[#111B2E]"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-display text-sm font-bold text-[#0F2544] dark:text-slate-100">
                  Notifications
                </h2>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 tabular-nums dark:bg-teal-950/60 dark:text-teal-300">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    title="Mark all as read"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50 transition-colors dark:text-teal-400 dark:hover:bg-teal-950/40"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>Mark all read</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close notifications"
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Filter bar */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 dark:border-slate-800 dark:bg-[#0E1729]">
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    filter === 'all'
                      ? 'bg-white text-[#0F2544] shadow-xs dark:bg-[#162238] dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  All ({notifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('unread')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    filter === 'unread'
                      ? 'bg-white text-[#0F2544] shadow-xs dark:bg-[#162238] dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Unread ({unreadCount})
                </button>
              </div>

              {readCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearRead}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition-colors dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear read
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {visibleNotifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    <Bell className="h-5 w-5" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}
                  </p>
                  <p className="mt-1 max-w-[260px] text-xs text-slate-500 dark:text-slate-400">
                    {filter === 'unread'
                      ? 'No unread alerts right now. Switch to All to review past updates.'
                      : 'Low-stock warnings, out-of-stock alerts, sales, and sync notices will appear here.'}
                  </p>
                </div>
              ) : (
                visibleNotifications.map((note) => {
                  const meta = getNotificationMeta(note);
                  const Icon = meta.icon;
                  const isCritical = note.severity === 'critical';

                  return (
                    <div
                      key={note.id}
                      onClick={() => handleOpenNotification(note)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenNotification(note);
                        }
                      }}
                      className={`group flex cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                        !note.read
                          ? isCritical
                            ? 'bg-red-50/45 hover:bg-red-50/75 dark:bg-red-950/20 dark:hover:bg-red-950/35'
                            : 'bg-teal-50/35 hover:bg-teal-50/65 dark:bg-teal-950/15 dark:hover:bg-teal-950/30'
                          : 'bg-white hover:bg-slate-50 dark:bg-[#111B2E] dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.iconBg}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!note.read && (
                              <span
                                aria-label="Unread"
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  isCritical ? 'bg-red-600' : 'bg-teal-600 dark:bg-teal-400'
                                }`}
                              />
                            )}
                            <p
                              className={`truncate text-xs font-semibold ${
                                !note.read
                                  ? 'text-[#0F2544] dark:text-slate-100'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {note.title}
                            </p>
                          </div>
                          <span
                            title={formatDateTime(note.createdAt)}
                            className="shrink-0 text-[10px] font-medium text-slate-400 tabular-nums dark:text-slate-500"
                          >
                            {formatRelativeNotificationTime(note.createdAt)}
                          </span>
                        </div>

                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {note.message}
                        </p>

                        {(note.currentStock !== undefined && note.minStock !== undefined) && (
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            Stock: <span className={note.currentStock <= 0 ? 'font-semibold text-red-600 dark:text-red-400' : 'font-semibold text-amber-700 dark:text-amber-400'}>{note.currentStock} {note.unit ?? ''}</span> · Min: {note.minStock}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            {note.businessName} · {formatDateTime(note.createdAt)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            {!note.read && (
                              <button
                                type="button"
                                onClick={(e) => handleMarkOneRead(e, note.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                <Check className="h-3 w-3" />
                                Read
                              </button>
                            )}
                            {note.action && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold ${
                                  note.action.mode === 'restock'
                                    ? 'bg-red-600 text-white group-hover:bg-red-700'
                                    : 'bg-[#0F2544]/5 text-[#0F2544] group-hover:bg-teal-600 group-hover:text-white dark:bg-slate-800 dark:text-teal-300 dark:group-hover:bg-teal-600 dark:group-hover:text-white'
                                } transition-colors`}
                              >
                                {note.action.label}
                                <ArrowRight className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
