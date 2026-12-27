import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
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

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  businessId,
  onNavigateTarget,
}) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const containerRef = useRef<HTMLDivElement>(null);

  // Strictly scoped to businessId and low_stock alerts only so legacy stored records
  // from removed notification categories never appear or affect the unread badge.
  const notificationsQuery = useLiveQuery(
    async () => {
      const rows = await db.notifications
        .where('businessId')
        .equals(businessId)
        .filter((n) => n.type === 'low_stock')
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
    const action = note.action ?? {
      label: 'Restock',
      page: 'inventory' as const,
      productId: note.productId,
      mode: 'restock' as const,
    };
    setOpen(false);
    onNavigateTarget({
      page: action.page,
      productId: action.productId,
      mode: action.mode,
      stockFilter: action.stockFilter ?? 'low',
      settingsSection: action.settingsSection,
    });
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
            ? `Low-stock alerts (${unreadCount} unread)`
            : 'Low-stock alerts'
        }
        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-all hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unreadCount > 0 && (
          <span
            key={unreadCount}
            className="animate-pp-badge absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white dark:bg-amber-500 dark:ring-[#0E1729]"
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
            aria-label="Low-stock alerts panel"
            className="animate-pp-dropdown fixed inset-x-3 top-[4.1rem] z-50 flex max-h-[78vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[400px] sm:max-h-[520px] dark:border-slate-700 dark:bg-[#111B2E]"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="font-display text-sm font-bold text-[#0F2544] dark:text-slate-100">
                  Low-Stock Alerts
                </h2>
                {unreadCount > 0 && (
                  <span className="rounded-md bg-amber-100/90 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums dark:bg-amber-950/70 dark:text-amber-300">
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
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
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
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear read
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {visibleNotifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-950/40 dark:text-amber-400">
                    <AlertTriangle className="h-5 w-5" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {filter === 'unread' ? 'No unread low-stock alerts' : 'Inventory looks healthy'}
                  </p>
                  <p className="mt-1 max-w-[260px] text-xs text-slate-500 dark:text-slate-400">
                    {filter === 'unread'
                      ? 'You are caught up on low-stock alerts. Switch to All to review earlier notices.'
                      : 'You will be alerted here whenever a product reaches or drops below its low-stock threshold.'}
                  </p>
                </div>
              ) : (
                visibleNotifications.map((note) => {
                  const hasStockMetrics =
                    note.currentStock !== undefined && note.minStock !== undefined;
                  const displayTitle = note.productName
                    ? note.productName
                    : note.title.replace(/^Low Stock:\s*/i, '');
                  const actionLabel = note.action?.label ?? 'Restock';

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
                          ? 'bg-amber-50/55 hover:bg-amber-50/90 dark:bg-amber-950/20 dark:hover:bg-amber-950/35'
                          : 'bg-white hover:bg-slate-50 dark:bg-[#111B2E] dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100/80 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                        <AlertTriangle className="h-4 w-4" />
                      </span>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {!note.read && (
                              <span
                                aria-label="Unread"
                                className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                              />
                            )}
                            <p
                              className={`truncate text-xs font-semibold ${
                                !note.read
                                  ? 'text-[#0F2544] dark:text-slate-100'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {displayTitle}
                            </p>
                          </div>
                          <span
                            title={formatDateTime(note.createdAt)}
                            className="shrink-0 text-[10px] font-medium text-slate-400 tabular-nums dark:text-slate-500"
                          >
                            {formatRelativeNotificationTime(note.createdAt)}
                          </span>
                        </div>

                        {hasStockMetrics ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] tabular-nums">
                            <span className="rounded bg-amber-100/75 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              {note.currentStock} {note.unit ?? 'units'} left
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              Threshold: <strong className="font-semibold text-slate-700 dark:text-slate-300">{note.minStock}</strong>
                            </span>
                          </div>
                        ) : (
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            {note.message}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            {note.businessName} · {formatDateTime(note.createdAt)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            {!note.read && (
                              <button
                                type="button"
                                onClick={(e) => handleMarkOneRead(e, note.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                <Check className="h-3 w-3" />
                                Read
                              </button>
                            )}
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2 py-1 text-[10px] font-semibold text-white transition-colors group-hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:group-hover:bg-amber-400">
                              {actionLabel}
                              <ArrowRight className="h-2.5 w-2.5" />
                            </span>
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
