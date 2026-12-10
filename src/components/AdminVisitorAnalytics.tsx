import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Clock,
  Download,
  Eye,
  Filter,
  Globe,
  Laptop,
  MousePointerClick,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fetchVisitorSessionsAdmin,
  subscribeVisitorSessionsAdmin,
} from '../services/visitorTracking';
import {
  PropertyRecord,
  VisitorProjectEngagement,
  VisitorSessionRecord,
} from '../types/property';

interface AdminVisitorAnalyticsProps {
  properties: PropertyRecord[];
}

type DateRangeFilter = 'today' | '7d' | '30d' | 'all';
type RoleFilter = 'all' | 'guest' | 'signed_in';
type ProjectSortField = 'totalDwell' | 'totalViews' | 'avgDwell' | 'uniqueVisitors';

interface AggregatedProjectStats {
  propertyId: string;
  propertyTitle: string;
  locality: string;
  city: string;
  totalViews: number;
  portalViews: number;
  micrositeViews: number;
  uniqueVisitorCount: number;
  totalDwellSeconds: number;
  avgDwellPerViewSeconds: number;
  tabsCountMap: Record<string, number>;
  lastViewedAtMs: number;
}

interface DailyTrafficPoint {
  dateKey: string;
  label: string;
  sessions: number;
  pageViews: number;
  projectViews: number;
  inquiries: number;
}

function formatDurationCompact(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  if (sec < 60) return `${sec}s`;
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  return `${mins}m ${String(remSec).padStart(2, '0')}s`;
}

function formatDateTimeShort(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  return d.toLocaleString('en-IN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOfDay(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDateKeyLabel(dateKey: string): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '—';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function getLocalTodayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTabLabel(raw: string): string {
  const map: Record<string, string> = {
    overview: 'Overview',
    elevations: 'Elevations & Video',
    units: 'Units & Inventory',
    floor_plans: 'Floor Plans',
    cost_sheet: 'Cost Sheet',
    location: 'Location & Map',
    group_buy: 'Group Buy',
    faqs: 'FAQs & Pros/Cons',
    specifications: 'Specifications',
  };
  return map[raw] || raw.replace(/_/g, ' ');
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface TrafficChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: DailyTrafficPoint }>;
}

const TrafficChartTooltip: React.FC<TrafficChartTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs text-slate-800 space-y-1.5 min-w-[175px]">
      <p className="font-semibold text-slate-950 border-b border-slate-100 pb-1">
        {row.label}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Sessions</span>
        <span className="font-mono-nums font-semibold text-slate-950">{row.sessions}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Page Views</span>
        <span className="font-mono-nums font-semibold text-slate-800">{row.pageViews}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Project Views</span>
        <span className="font-mono-nums font-semibold text-teal-800">{row.projectViews}</span>
      </div>
      {row.inquiries > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Inquiries</span>
          <span className="font-mono-nums font-semibold text-amber-700">{row.inquiries}</span>
        </div>
      )}
    </div>
  );
};

export const AdminVisitorAnalytics: React.FC<AdminVisitorAnalyticsProps> = ({
  properties,
}) => {
  const [sessions, setSessions] = useState<VisitorSessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveSync, setLiveSync] = useState(false);

  const [dateRange, setDateRange] = useState<DateRangeFilter>('7d');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [hideAdmins, setHideAdmins] = useState(true);
  const [selectedProjectFilterId, setSelectedProjectFilterId] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [projectSort, setProjectSort] = useState<ProjectSortField>('totalDwell');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [visibleSessionLimit, setVisibleSessionLimit] = useState(40);

  const propertyLookup = useMemo(() => {
    const map = new Map<string, PropertyRecord>();
    for (const p of properties) {
      map.set(p.id, p);
    }
    return map;
  }, [properties]);

  const loadOnce = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    setErrorMsg(null);
    try {
      const rows = await fetchVisitorSessionsAdmin(250);
      setSessions(rows);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to load visitor traffic logs from Firestore.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (liveSync) {
      setErrorMsg(null);
      const unsub = subscribeVisitorSessionsAdmin(
        (rows) => {
          setSessions(rows);
          setLoading(false);
          setRefreshing(false);
        },
        (err) => {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Live visitor sync interrupted. Switch to manual refresh.'
          );
          setLoading(false);
          setRefreshing(false);
        },
        150
      );
      return () => {
        unsub();
      };
    }

    void loadOnce(false);
    return undefined;
  }, [liveSync, loadOnce]);

  const filteredSessions = useMemo(() => {
    const now = Date.now();
    const todayKey = getLocalTodayDateKey();
    const cutoffMs =
      dateRange === '7d'
        ? now - 7 * 24 * 60 * 60 * 1000
        : dateRange === '30d'
          ? now - 30 * 24 * 60 * 60 * 1000
          : 0;
    const q = searchTerm.trim().toLowerCase();

    return sessions.filter((sess) => {
      if (hideAdmins && sess.viewerRole === 'admin') return false;
      if (roleFilter === 'guest' && sess.viewerRole !== 'guest') return false;
      if (roleFilter === 'signed_in' && sess.viewerRole === 'guest') return false;

      if (dateRange === 'today') {
        if (sess.dateKey !== todayKey) return false;
      } else if (cutoffMs > 0) {
        const ts = sess.lastActiveAtMs || sess.startedAtMs;
        if (ts < cutoffMs) return false;
      }

      if (selectedProjectFilterId !== 'all') {
        const viewed = sess.projectViews.some(
          (pv) => pv.propertyId === selectedProjectFilterId
        );
        if (!viewed) return false;
      }

      if (q) {
        const haystack = [
          sess.visitorId,
          sess.sessionId,
          sess.userName || '',
          sess.userEmail || '',
          sess.landingPath,
          sess.currentPath,
          sess.referrer,
          sess.utmSource,
          ...sess.projectViews.map((p) => `${p.propertyTitle} ${p.locality} ${p.city}`),
          ...sess.searchQueries,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [sessions, hideAdmins, roleFilter, dateRange, selectedProjectFilterId, searchTerm]);

  useEffect(() => {
    setVisibleSessionLimit(40);
  }, [dateRange, roleFilter, hideAdmins, selectedProjectFilterId, searchTerm]);

  const selectedSession = useMemo(() => {
    if (filteredSessions.length === 0) return null;
    if (selectedSessionId) {
      const found = filteredSessions.find((s) => s.sessionId === selectedSessionId);
      if (found) return found;
    }
    return filteredSessions[0];
  }, [filteredSessions, selectedSessionId]);

  const kpis = useMemo(() => {
    const uniqueVisitors = new Set<string>();
    const returningVisitors = new Set<string>();
    let totalActiveSec = 0;
    let totalPageViews = 0;
    let totalProjectViews = 0;
    let totalInquiries = 0;
    let activeNowCount = 0;
    const now = Date.now();

    for (const s of filteredSessions) {
      uniqueVisitors.add(s.visitorId);
      if (s.isReturningVisitor) returningVisitors.add(s.visitorId);
      totalActiveSec += s.totalActiveSeconds || 0;
      totalPageViews += s.pageViewCount || 0;
      totalProjectViews += s.projectViewCount || 0;
      totalInquiries += s.inquirySubmittedCount || 0;
      if (s.lastActiveAtMs && now - s.lastActiveAtMs <= 3 * 60 * 1000) {
        activeNowCount += 1;
      }
    }

    const totalSessions = filteredSessions.length;
    const avgDurationSec = totalSessions > 0 ? totalActiveSec / totalSessions : 0;
    const avgPages =
      totalSessions > 0 ? (totalPageViews / totalSessions).toFixed(1) : '0.0';
    const conversionPct =
      totalSessions > 0 ? ((totalInquiries / totalSessions) * 100).toFixed(1) : '0.0';

    return {
      totalSessions,
      uniqueVisitorCount: uniqueVisitors.size,
      returningVisitorCount: returningVisitors.size,
      totalActiveSec,
      avgDurationSec,
      totalPageViews,
      avgPages,
      totalProjectViews,
      totalInquiries,
      conversionPct,
      activeNowCount,
    };
  }, [filteredSessions]);

  const dailyTraffic = useMemo<DailyTrafficPoint[]>(() => {
    const byDate = new Map<string, DailyTrafficPoint>();
    for (const s of filteredSessions) {
      const key = s.dateKey || getLocalTodayDateKey();
      let point = byDate.get(key);
      if (!point) {
        point = {
          dateKey: key,
          label: formatDateKeyLabel(key),
          sessions: 0,
          pageViews: 0,
          projectViews: 0,
          inquiries: 0,
        };
        byDate.set(key, point);
      }
      point.sessions += 1;
      point.pageViews += s.pageViewCount || 0;
      point.projectViews += s.projectViewCount || 0;
      point.inquiries += s.inquirySubmittedCount || 0;
    }

    return Array.from(byDate.values()).sort((a, b) =>
      a.dateKey.localeCompare(b.dateKey)
    );
  }, [filteredSessions]);

  const deviceBreakdown = useMemo(() => {
    const counts = { desktop: 0, mobile: 0, tablet: 0 };
    for (const s of filteredSessions) {
      if (s.deviceType === 'mobile') counts.mobile += 1;
      else if (s.deviceType === 'tablet') counts.tablet += 1;
      else counts.desktop += 1;
    }
    const total = Math.max(1, filteredSessions.length);
    return [
      {
        key: 'desktop',
        label: 'Desktop',
        count: counts.desktop,
        pct: Math.round((counts.desktop / total) * 100),
      },
      {
        key: 'mobile',
        label: 'Mobile',
        count: counts.mobile,
        pct: Math.round((counts.mobile / total) * 100),
      },
      {
        key: 'tablet',
        label: 'Tablet',
        count: counts.tablet,
        pct: Math.round((counts.tablet / total) * 100),
      },
    ];
  }, [filteredSessions]);

  const topSources = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of filteredSessions) {
      const src = s.utmSource
        ? `${s.referrer || 'direct'} (${s.utmSource})`
        : s.referrer || 'direct';
      map.set(src, (map.get(src) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filteredSessions]);

  const topSections = useMemo(() => {
    const map = new Map<string, { label: string; visits: number; dwellSeconds: number }>();
    const sectionNames: Record<string, string> = {
      explore: 'Portal Explorer',
      map: 'Map Discovery',
      trends: 'Market Trends',
      news: 'Real Estate News',
      alerts: 'Price Alerts',
      saved: 'Saved Shortlist',
      marketing: 'Marketing Studio',
      admin: 'Admin Studio',
      project_detail: 'Project Detail Modal',
      project_microsite: 'Standalone Project Website',
    };
    for (const s of filteredSessions) {
      for (const step of s.navigationTrail) {
        const key = step.section || 'explore';
        const existing = map.get(key) || {
          label: sectionNames[key] || key,
          visits: 0,
          dwellSeconds: 0,
        };
        existing.visits += 1;
        existing.dwellSeconds += step.dwellSeconds || 0;
        map.set(key, existing);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.dwellSeconds - a.dwellSeconds)
      .slice(0, 6);
  }, [filteredSessions]);

  const projectAnalytics = useMemo<AggregatedProjectStats[]>(() => {
    const map = new Map<
      string,
      AggregatedProjectStats & { visitorsSet: Set<string> }
    >();

    for (const sess of filteredSessions) {
      for (const pv of sess.projectViews) {
        if (!pv.propertyId) continue;
        const liveProp = propertyLookup.get(pv.propertyId);
        let entry = map.get(pv.propertyId);
        if (!entry) {
          entry = {
            propertyId: pv.propertyId,
            propertyTitle: liveProp?.title || pv.propertyTitle || pv.propertyId,
            locality: liveProp?.locality || pv.locality || '',
            city: liveProp?.city || pv.city || '',
            totalViews: 0,
            portalViews: 0,
            micrositeViews: 0,
            uniqueVisitorCount: 0,
            totalDwellSeconds: 0,
            avgDwellPerViewSeconds: 0,
            tabsCountMap: {},
            lastViewedAtMs: 0,
            visitorsSet: new Set<string>(),
          };
          map.set(pv.propertyId, entry);
        }

        const views = Math.max(1, pv.views || 1);
        entry.totalViews += views;
        if (pv.viewMode === 'microsite') {
          entry.micrositeViews += views;
        } else if (pv.viewMode === 'both') {
          entry.portalViews += Math.ceil(views / 2);
          entry.micrositeViews += Math.floor(views / 2);
        } else {
          entry.portalViews += views;
        }
        entry.totalDwellSeconds += pv.dwellSeconds || 0;
        entry.visitorsSet.add(sess.visitorId);
        if (pv.lastViewedAtMs > entry.lastViewedAtMs) {
          entry.lastViewedAtMs = pv.lastViewedAtMs;
        }
        for (const tab of pv.tabsVisited || []) {
          entry.tabsCountMap[tab] = (entry.tabsCountMap[tab] || 0) + 1;
        }
      }
    }

    const list: AggregatedProjectStats[] = Array.from(map.values()).map((entry) => ({
      propertyId: entry.propertyId,
      propertyTitle: entry.propertyTitle,
      locality: entry.locality,
      city: entry.city,
      totalViews: entry.totalViews,
      portalViews: entry.portalViews,
      micrositeViews: entry.micrositeViews,
      uniqueVisitorCount: entry.visitorsSet.size,
      totalDwellSeconds: entry.totalDwellSeconds,
      avgDwellPerViewSeconds:
        entry.totalViews > 0 ? Math.round(entry.totalDwellSeconds / entry.totalViews) : 0,
      tabsCountMap: entry.tabsCountMap,
      lastViewedAtMs: entry.lastViewedAtMs,
    }));

    list.sort((a, b) => {
      if (projectSort === 'totalViews') return b.totalViews - a.totalViews;
      if (projectSort === 'avgDwell')
        return b.avgDwellPerViewSeconds - a.avgDwellPerViewSeconds;
      if (projectSort === 'uniqueVisitors')
        return b.uniqueVisitorCount - a.uniqueVisitorCount;
      return b.totalDwellSeconds - a.totalDwellSeconds;
    });

    return list;
  }, [filteredSessions, propertyLookup, projectSort]);

  const topSearchTerms = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of filteredSessions) {
      for (const raw of s.searchQueries) {
        const clean = raw.trim();
        if (!clean) continue;
        map.set(clean, (map.get(clean) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([queryText, count]) => ({ queryText, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [filteredSessions]);

  const handleExportCsv = () => {
    const headers = [
      'Session ID',
      'Visitor ID',
      'Visitor Type',
      'Signed-In Name',
      'Signed-In Email',
      'Returning',
      'Started At',
      'Last Active',
      'Active Duration (s)',
      'Page Views',
      'Project Views',
      'Inquiries',
      'Device',
      'Browser',
      'Landing Path',
      'Current Path',
      'Referrer',
      'UTM',
      'Projects Inspected',
      'Navigation Trail',
    ];

    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredSessions.map((s) => {
        const projectsSummary = s.projectViews
          .map(
            (p) =>
              `${p.propertyTitle} (${formatDurationCompact(p.dwellSeconds)}, ${p.views}x, ${p.viewMode})`
          )
          .join(' | ');
        const trailSummary = s.navigationTrail
          .map(
            (st) =>
              `${st.stepIndex}. ${st.label} [${st.path}] (${formatDurationCompact(st.dwellSeconds)})`
          )
          .join(' -> ');

        return [
          s.sessionId,
          s.visitorId,
          s.viewerRole,
          s.userName || '',
          s.userEmail || '',
          s.isReturningVisitor ? 'Returning' : 'New',
          s.startedAtMs ? new Date(s.startedAtMs).toISOString() : '',
          s.lastActiveAtMs ? new Date(s.lastActiveAtMs).toISOString() : '',
          s.totalActiveSeconds,
          s.pageViewCount,
          s.projectViewCount,
          s.inquirySubmittedCount,
          s.deviceType,
          s.browser,
          s.landingPath,
          s.currentPath,
          s.referrer,
          s.utmSource,
          projectsSummary,
          trailSummary,
        ]
          .map(escapeCsvCell)
          .join(',');
      }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sirinava-visitor-traffic-${getLocalTodayDateKey()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const visibleSessions = filteredSessions.slice(0, visibleSessionLimit);

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950">
            Site Traffic &amp; Visitor Journey Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track site visits, active time spent per project, buyer navigation trails, and
            traffic acquisition sources.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Range Segmented Filter */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  dateRange === opt.id
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Visitor Type Filter */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'guest', label: 'Guests' },
                { id: 'signed_in', label: 'Signed-In' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRoleFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  roleFilter === opt.id
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50 whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={hideAdmins}
              onChange={(e) => setHideAdmins(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Hide Admin Visits
          </label>

          <button
            type="button"
            onClick={() => setLiveSync((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
              liveSync
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {liveSync ? 'Live Sync On' : 'Live Sync'}
          </button>

          <button
            type="button"
            onClick={() => void loadOnce(true)}
            disabled={refreshing || liveSync}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredSessions.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadOnce(true)}
            className="px-2.5 py-1 rounded bg-white border border-rose-200 font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search + Active Project Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by visitor ID, email, project title, landing path, referrer, or search query..."
            className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Filter className="w-3.5 h-3.5 text-slate-500" />
          <select
            value={selectedProjectFilterId}
            onChange={(e) => setSelectedProjectFilterId(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700 max-w-[260px]"
          >
            <option value="all">All Projects Viewed</option>
            {projectAnalytics.map((proj) => (
              <option key={proj.propertyId} value={proj.propertyId}>
                {proj.propertyTitle} ({proj.totalViews} views)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Total Sessions</span>
            <Users className="w-4 h-4 text-teal-700" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-950">
            {kpis.totalSessions.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-nums">
            {kpis.uniqueVisitorCount} unique · {kpis.returningVisitorCount} returning
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Page &amp; Step Views</span>
            <MousePointerClick className="w-4 h-4 text-slate-700" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-950">
            {kpis.totalPageViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-nums">
            {kpis.avgPages} avg steps / visit
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Avg Active Duration</span>
            <Clock className="w-4 h-4 text-teal-700" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-950">
            {formatDurationCompact(kpis.avgDurationSec)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-nums">
            {formatDurationCompact(kpis.totalActiveSec)} total engagement
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Project Views</span>
            <Eye className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-950">
            {kpis.totalProjectViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-nums">
            {kpis.totalInquiries} inquiries ({kpis.conversionPct}% conv.)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Active Recently (3m)</span>
            <Activity className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-950">
            {kpis.activeNowCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {liveSync ? 'Streaming live updates' : 'Snapshot at last load'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-xs text-slate-500">
          Loading visitor sessions and engagement metrics...
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <p className="font-display text-sm font-semibold text-slate-900">
            No visitor sessions match your current filters
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Sessions appear automatically as buyers browse projects, switch tabs, or open
            microsites. Try expanding the date range or unchecking Hide Admin Visits to
            preview your own test session.
          </p>
        </div>
      ) : (
        <>
          {/* Traffic Chart + Acquisition & Device Mix */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-950">
                    Daily Site Traffic &amp; Project Inspections
                  </h3>
                  <p className="text-xs text-slate-500">
                    Sessions vs total project views by calendar day
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-slate-900 inline-block" />
                    Sessions
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-teal-600 inline-block" />
                    Project Views
                  </span>
                </div>
              </div>

              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dailyTraffic}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<TrafficChartTooltip />} />
                    <Bar
                      dataKey="sessions"
                      name="Sessions"
                      fill="#0F172A"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="projectViews"
                      name="Project Views"
                      fill="#0D9488"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-950 mb-3">
                  Device Breakdown
                </h3>
                <div className="space-y-2.5">
                  {deviceBreakdown.map((d) => (
                    <div key={d.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                          {d.key === 'mobile' ? (
                            <Smartphone className="w-3.5 h-3.5 text-slate-500" />
                          ) : d.key === 'tablet' ? (
                            <Tablet className="w-3.5 h-3.5 text-slate-500" />
                          ) : (
                            <Laptop className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          {d.label}
                        </span>
                        <span className="font-mono-nums text-slate-900 font-semibold">
                          {d.count} ({d.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-700 rounded-full"
                          style={{ width: `${d.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="font-display text-sm font-bold text-slate-950 mb-2.5">
                  Top Traffic Sources
                </h3>
                <div className="space-y-1.5">
                  {topSources.map((src) => (
                    <div
                      key={src.source}
                      className="flex items-center justify-between text-xs gap-2"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-700 truncate">
                        <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{src.source}</span>
                      </span>
                      <span className="font-mono-nums font-semibold text-slate-900 shrink-0">
                        {src.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Project Time Spent & Engagement Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-950">
                  Time Spent &amp; Engagement by Project
                </h3>
                <p className="text-xs text-slate-500">
                  Active buyer dwell time across portal detail pages and standalone project
                  websites
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-slate-500">Sort by:</span>
                <select
                  value={projectSort}
                  onChange={(e) => setProjectSort(e.target.value as ProjectSortField)}
                  className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-slate-800 font-medium focus:outline-none"
                >
                  <option value="totalDwell">Total Time Spent</option>
                  <option value="totalViews">Total Views</option>
                  <option value="avgDwell">Avg Time / View</option>
                  <option value="uniqueVisitors">Unique Visitors</option>
                </select>
              </div>
            </div>

            {projectAnalytics.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Visitors in this filter window browsed general portal sections without
                opening individual project pages yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-medium">Project</th>
                      <th className="py-3 px-4 font-medium text-right">Unique Visitors</th>
                      <th className="py-3 px-4 font-medium text-right">
                        Views (Portal / Web)
                      </th>
                      <th className="py-3 px-4 font-medium text-right">Total Time Spent</th>
                      <th className="py-3 px-4 font-medium text-right">Avg Time / View</th>
                      <th className="py-3 px-4 font-medium">Tabs Inspected</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projectAnalytics.map((proj) => {
                      const topTabs = Object.entries(proj.tabsCountMap)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 4);
                      const isActiveFilter =
                        selectedProjectFilterId === proj.propertyId;

                      return (
                        <tr
                          key={proj.propertyId}
                          className={`hover:bg-slate-50/80 ${
                            isActiveFilter ? 'bg-teal-50/40' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-950">
                              {proj.propertyTitle}
                            </p>
                            {(proj.locality || proj.city) && (
                              <p className="text-[11px] text-slate-500">
                                {[proj.locality, proj.city].filter(Boolean).join(', ')}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-nums font-semibold text-slate-900">
                            {proj.uniqueVisitorCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-nums text-slate-800">
                            <span className="font-semibold text-slate-950">
                              {proj.totalViews}
                            </span>{' '}
                            <span className="text-[11px] text-slate-500">
                              ({proj.portalViews} / {proj.micrositeViews})
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-nums font-semibold text-teal-800">
                            {formatDurationCompact(proj.totalDwellSeconds)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-nums text-slate-700">
                            {formatDurationCompact(proj.avgDwellPerViewSeconds)}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {topTabs.length === 0 ? (
                              <span className="text-slate-400">Overview only</span>
                            ) : (
                              <span className="text-[11px]">
                                {topTabs
                                  .map(
                                    ([tab, cnt]) => `${formatTabLabel(tab)} (${cnt})`
                                  )
                                  .join(' · ')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedProjectFilterId(
                                  isActiveFilter ? 'all' : proj.propertyId
                                )
                              }
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                isActiveFilter
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              {isActiveFilter ? 'Clear Filter' : 'View Visitors'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section Popularity & Search Intent */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="font-display text-sm font-bold text-slate-950 mb-1">
                Top Site Sections by Time Spent
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Aggregate navigation stops and dwell time across portal views
              </p>
              <div className="space-y-2.5">
                {topSections.map((sec) => (
                  <div
                    key={sec.label}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0"
                  >
                    <span className="font-medium text-slate-800">{sec.label}</span>
                    <div className="flex items-center gap-4 font-mono-nums">
                      <span className="text-slate-500">{sec.visits} visits</span>
                      <span className="font-semibold text-teal-800 w-16 text-right">
                        {formatDurationCompact(sec.dwellSeconds)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="font-display text-sm font-bold text-slate-950 mb-1">
                Visitor Search Queries &amp; Buyer Intent
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Most frequent hybrid and filter searches executed by site visitors
              </p>
              {topSearchTerms.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No search queries logged in this filter window yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {topSearchTerms.map((item) => (
                    <div
                      key={item.queryText}
                      className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0 gap-3"
                    >
                      <span className="text-slate-800 truncate">{item.queryText}</span>
                      <span className="font-mono-nums font-semibold text-slate-900 shrink-0">
                        {item.count}x
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Visitor Session & Navigation Journey Inspector */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-950">
                  Visitor Sessions &amp; Step-by-Step Navigation Journeys
                </h3>
                <p className="text-xs text-slate-500">
                  Select any visitor session on the left to inspect exact time spent on each
                  project and their ordered page-by-page trail.
                </p>
              </div>
              <span className="text-xs font-mono-nums text-slate-500 shrink-0">
                Showing {visibleSessions.length} of {filteredSessions.length}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[460px]">
              {/* Left Master List */}
              <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 max-h-[600px] overflow-y-auto divide-y divide-slate-100">
                {visibleSessions.map((sess) => {
                  const isSelected = selectedSession?.sessionId === sess.sessionId;
                  const identityLabel =
                    sess.userName ||
                    sess.userEmail ||
                    `Guest · ${sess.visitorId.slice(0, 12)}`;
                  return (
                    <button
                      key={sess.sessionId}
                      type="button"
                      onClick={() => setSelectedSessionId(sess.sessionId)}
                      className={`w-full text-left px-4 py-3.5 transition-colors ${
                        isSelected
                          ? 'bg-teal-50/70 border-l-2 border-l-teal-700'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-950 truncate">
                            {identityLabel}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {sess.viewerRole === 'admin'
                              ? 'Admin'
                              : sess.viewerRole === 'user'
                                ? 'Signed-in'
                                : 'Guest'}{' '}
                            · {sess.isReturningVisitor ? 'Returning' : 'New'} ·{' '}
                            {sess.deviceType}/{sess.browser}
                          </p>
                        </div>
                        <span className="font-mono-nums text-xs font-semibold text-teal-800 shrink-0">
                          {formatDurationCompact(sess.totalActiveSeconds)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 font-mono-nums">
                        <span>
                          {sess.pageViewCount} steps · {sess.projectViews.length} projects
                          {sess.inquirySubmittedCount > 0
                            ? ` · ${sess.inquirySubmittedCount} inquiry`
                            : ''}
                        </span>
                        <span className="text-slate-400">
                          {formatDateTimeShort(sess.lastActiveAtMs || sess.startedAtMs)}
                        </span>
                      </div>
                    </button>
                  );
                })}

                {filteredSessions.length > visibleSessionLimit && (
                  <div className="p-3 text-center bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setVisibleSessionLimit((v) => v + 40)}
                      className="px-3 py-1.5 text-xs font-semibold text-teal-800 hover:underline"
                    >
                      Load more sessions ({filteredSessions.length - visibleSessionLimit}{' '}
                      remaining)
                    </button>
                  </div>
                )}
              </div>

              {/* Right Detail Inspector */}
              <div className="lg:col-span-7 p-5 space-y-6 max-h-[600px] overflow-y-auto">
                {selectedSession && (
                  <>
                    {/* Session Metadata */}
                    <div className="border-b border-slate-200 pb-4 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h4 className="font-display text-base font-bold text-slate-950">
                            {selectedSession.userName ||
                              selectedSession.userEmail ||
                              `Guest Visitor (${selectedSession.visitorId})`}
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {selectedSession.userEmail
                              ? `${selectedSession.userEmail} · `
                              : ''}
                            Session{' '}
                            <span className="font-mono-nums">
                              {selectedSession.sessionId}
                            </span>
                          </p>
                        </div>
                        <div className="text-right font-mono-nums">
                          <p className="text-sm font-bold text-teal-800">
                            {formatDurationCompact(selectedSession.totalActiveSeconds)}{' '}
                            active
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Started {formatDateTimeShort(selectedSession.startedAtMs)}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                        <div>
                          <p className="text-[11px] text-slate-500">Entry Page</p>
                          <p className="font-mono-nums font-medium text-slate-900 truncate">
                            {selectedSession.landingPath}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Source / Referrer</p>
                          <p className="font-medium text-slate-900 truncate">
                            {selectedSession.utmSource
                              ? `${selectedSession.referrer} (${selectedSession.utmSource})`
                              : selectedSession.referrer}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Device &amp; Screen</p>
                          <p className="font-medium text-slate-900">
                            {selectedSession.deviceType} · {selectedSession.browser}
                            {selectedSession.screenSummary
                              ? ` (${selectedSession.screenSummary})`
                              : ''}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Conversions</p>
                          <p className="font-mono-nums font-semibold text-slate-900">
                            {selectedSession.inquirySubmittedCount} inquiries ·{' '}
                            {selectedSession.searchCount} searches
                          </p>
                        </div>
                      </div>

                      {selectedSession.searchQueries.length > 0 && (
                        <div className="pt-2 text-xs">
                          <span className="text-slate-500 mr-2">Searches run:</span>
                          <span className="text-slate-800 font-medium">
                            {selectedSession.searchQueries.join(' · ')}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Projects Viewed in Session */}
                    <div>
                      <h5 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                        Projects Inspected &amp; Time Spent
                      </h5>
                      {selectedSession.projectViews.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No individual project pages were opened in this session.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {[...selectedSession.projectViews]
                            .sort((a, b) => b.dwellSeconds - a.dwellSeconds)
                            .map((pv: VisitorProjectEngagement) => {
                              const pctOfSession =
                                selectedSession.totalActiveSeconds > 0
                                  ? Math.min(
                                      100,
                                      Math.round(
                                        (pv.dwellSeconds /
                                          selectedSession.totalActiveSeconds) *
                                          100
                                      )
                                    )
                                  : 0;
                              return (
                                <div
                                  key={pv.propertyId}
                                  className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <div className="min-w-0">
                                      <p className="font-semibold text-slate-950 truncate">
                                        {pv.propertyTitle}
                                      </p>
                                      <p className="text-[11px] text-slate-500">
                                        {[pv.locality, pv.city]
                                          .filter(Boolean)
                                          .join(', ') || 'Portal Listing'}{' '}
                                        ·{' '}
                                        {pv.viewMode === 'both'
                                          ? 'Portal + Website'
                                          : pv.viewMode === 'microsite'
                                            ? 'Standalone Website'
                                            : 'Portal Detail'}{' '}
                                        · {pv.views} view{pv.views > 1 ? 's' : ''}
                                      </p>
                                    </div>
                                    <div className="text-right font-mono-nums shrink-0">
                                      <p className="font-bold text-teal-800">
                                        {formatDurationCompact(pv.dwellSeconds)}
                                      </p>
                                      <p className="text-[11px] text-slate-500">
                                        {pctOfSession}% of session
                                      </p>
                                    </div>
                                  </div>

                                  <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                      className="h-full bg-teal-700 rounded-full"
                                      style={{ width: `${Math.max(4, pctOfSession)}%` }}
                                    />
                                  </div>

                                  {pv.tabsVisited.length > 0 && (
                                    <p className="text-[11px] text-slate-600">
                                      Tabs viewed:{' '}
                                      <span className="font-medium text-slate-800">
                                        {pv.tabsVisited.map(formatTabLabel).join(', ')}
                                      </span>
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>

                    {/* Ordered Navigation Journey */}
                    <div>
                      <h5 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                        Ordered Site Navigation Trail
                      </h5>
                      {selectedSession.navigationTrail.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No navigation steps recorded yet.
                        </p>
                      ) : (
                        <ol className="space-y-2">
                          {selectedSession.navigationTrail.map((step) => (
                            <li
                              key={`${step.stepIndex}-${step.enteredAtMs}`}
                              className="flex items-start justify-between gap-3 py-2 px-3 rounded-lg border border-slate-100 bg-white text-xs"
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <span className="font-mono-nums text-[11px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                                  #{step.stepIndex}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate">
                                    {step.label}
                                  </p>
                                  <p className="text-[11px] text-slate-500 font-mono-nums truncate">
                                    {step.path} · {formatTimeOfDay(step.enteredAtMs)}
                                  </p>
                                </div>
                              </div>
                              <span className="font-mono-nums text-xs font-semibold text-slate-800 shrink-0">
                                {formatDurationCompact(step.dwellSeconds)}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
