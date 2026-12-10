import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  BellPlus,
  BellRing,
  Building2,
  CheckCheck,
  ChevronRight,
  Pause,
  Play,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  PriceAlertNotification,
  PriceAlertRecord,
  PropertyRecord,
} from '../types/property';
import { formatAlertCriteriaTokens } from '../utils/priceAlerts';
import {
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { formatRelativeTime } from '../utils/recentSearches';

interface PriceAlertsViewProps {
  alerts: PriceAlertRecord[];
  unreadNotifications: PriceAlertNotification[];
  matchedPropertiesByAlertId: Record<string, PropertyRecord[]>;
  unreadCountsByAlertId: Record<string, number>;
  onOpenCreateAlert: () => void;
  onApplyAlertFilters: (alert: PriceAlertRecord) => void;
  onToggleAlertActive: (alert: PriceAlertRecord) => void;
  onDeleteAlert: (alertId: string) => void;
  onInspectMatch: (notification: PriceAlertNotification) => void;
  onDismissNotification: (notification: PriceAlertNotification) => void;
  onMarkAllRead: () => void;
}

export const PriceAlertsView: React.FC<PriceAlertsViewProps> = ({
  alerts,
  unreadNotifications,
  matchedPropertiesByAlertId,
  unreadCountsByAlertId,
  onOpenCreateAlert,
  onApplyAlertFilters,
  onToggleAlertActive,
  onDeleteAlert,
  onInspectMatch,
  onDismissNotification,
  onMarkAllRead,
}) => {
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(
    () =>
      typeof window !== 'undefined' && 'Notification' in window
        ? window.Notification.permission
        : 'unsupported'
  );

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const next = await window.Notification.requestPermission();
      setBrowserPerm(next);
    } catch {
      // Ignore permission prompt errors
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-950">
            Price Alerts & Live Matches
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl">
            Track specific locations, BHK configurations, and price ceilings. You will be notified immediately whenever a newly published development or price update matches your alert rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {browserPerm === 'default' && (
            <button
              type="button"
              onClick={() => void handleEnableBrowserAlerts()}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              Enable Browser Notifications
            </button>
          )}
          {browserPerm === 'granted' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-teal-800 px-2.5 py-1.5">
              <BellRing className="w-3.5 h-3.5" />
              Browser Alerts On
            </span>
          )}
          {browserPerm === 'denied' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 px-2.5 py-1.5">
              <BellOff className="w-3.5 h-3.5" />
              Browser Alerts Blocked
            </span>
          )}

          <button
            type="button"
            onClick={onOpenCreateAlert}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <BellPlus className="w-3.5 h-3.5" />
            New Price Alert
          </button>
        </div>
      </div>

      {/* Unread Match Notifications Section */}
      <section className="space-y-3" aria-label="New Matching Properties">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 text-teal-700" />
            <h3 className="font-display text-sm font-semibold text-slate-950">
              New Matching Developments
            </h3>
            <span className="font-mono-nums text-xs text-slate-500 tabular-nums">
              ({unreadNotifications.length})
            </span>
          </div>

          {unreadNotifications.length > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark All Read
            </button>
          )}
        </div>

        {unreadNotifications.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-8 text-center">
            <p className="text-xs font-medium text-slate-700">
              All caught up — no unread property matches right now.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              When a newly published property or price adjustment satisfies one of your active alerts, it will appear here and trigger an instant alert.
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {unreadNotifications.map((notif) => {
              const rate = getPropertyRatePerSqFt(notif.property);
              return (
                <div
                  key={notif.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-20 h-14 rounded-lg overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center border border-slate-200">
                      {notif.property.coverImage ? (
                        <img
                          src={notif.property.coverImage}
                          alt={notif.property.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Building2 className="w-5 h-5 text-slate-400" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <p className="text-xs text-teal-800 font-medium truncate">
                        Matched Alert: {notif.alertName}
                      </p>
                      <h4 className="font-display text-sm font-semibold text-slate-950 truncate mt-0.5">
                        {notif.property.title}
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5 truncate tabular-nums">
                        {notif.property.locality}, {notif.property.city} ·{' '}
                        <span className="font-mono-nums font-medium text-slate-900">
                          {getSanitizedPropertyMetrics(notif.property).priceDisplay}
                        </span>
                        {rate.avgRate > 0 ? ` · ${rate.display}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => onInspectMatch(notif)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                    >
                      Inspect
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissNotification(notif)}
                      aria-label={`Dismiss match notification for ${notif.property.title}`}
                      className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-transparent hover:border-slate-200 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Saved Price Alerts List */}
      <section className="space-y-3" aria-label="Configured Price Alerts">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-slate-600" />
          <h3 className="font-display text-sm font-semibold text-slate-950">
            Your Configured Price Alerts
          </h3>
          <span className="font-mono-nums text-xs text-slate-500 tabular-nums">
            ({alerts.length})
          </span>
        </div>

        {alerts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <BellPlus className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <h4 className="font-display text-base font-semibold text-slate-950 mb-1">
              No Price Alerts Configured
            </h4>
            <p className="text-xs text-slate-600 max-w-md mx-auto mb-5">
              Set filters for your preferred locality, BHK count, or target budget and click Set Price Alert to monitor the market automatically.
            </p>
            <button
              type="button"
              onClick={onOpenCreateAlert}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <BellPlus className="w-3.5 h-3.5" />
              Create First Price Alert
            </button>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {alerts.map((alert) => {
              const criteria = formatAlertCriteriaTokens(alert);
              const totalMatches = matchedPropertiesByAlertId[alert.id]?.length ?? 0;
              const unreadCount = unreadCountsByAlertId[alert.id] ?? 0;

              return (
                <div
                  key={alert.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          alert.active ? 'text-teal-800' : 'text-slate-500'
                        }`}
                      >
                        {alert.active ? (
                          <BellRing className="w-3.5 h-3.5" />
                        ) : (
                          <BellOff className="w-3.5 h-3.5" />
                        )}
                        {alert.active ? 'Active' : 'Paused'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono-nums text-slate-600 tabular-nums">
                        {totalMatches} {totalMatches === 1 ? 'matching listing' : 'matching listings'}
                      </span>
                      {unreadCount > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono-nums font-semibold text-teal-700 tabular-nums">
                            {unreadCount} new
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-400">
                        Created {formatRelativeTime(alert.createdAtMs)}
                      </span>
                    </div>

                    <h4 className="font-display text-base font-semibold text-slate-950 truncate">
                      {alert.name}
                    </h4>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      {criteria.join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onApplyAlertFilters(alert)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      View Matches in Explorer
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleAlertActive(alert)}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      {alert.active ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          Resume
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteAlert(alert.id)}
                      aria-label={`Delete alert ${alert.name}`}
                      className="p-2 text-slate-500 hover:text-red-700 hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-lg transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
