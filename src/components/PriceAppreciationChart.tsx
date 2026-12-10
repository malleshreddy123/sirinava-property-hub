import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, TrendingUp } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PropertyRecord } from '../types/property';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  formatCurrencyPerSqFt,
  getCurrencySymbol,
  getPropertyRatePerSqFt,
} from '../utils/propertyMetrics';

interface MarketAppreciationPoint {
  period: string;
  localityMarketRate: number;
  propertyProjectedRate: number;
  yoyChangePct: number;
}

interface MarketAppreciationSource {
  title: string;
  uri: string;
}

interface MarketAppreciationData {
  locality: string;
  city: string;
  currency: string;
  cagr5YrPct: number;
  totalAppreciationPct: number;
  marketSummary: string;
  history: MarketAppreciationPoint[];
  sources: MarketAppreciationSource[];
}

const LOCAL_STORAGE_PREFIX = 'sirinava_market_appreciation_v1:';
const QUOTA_COOLDOWN_STORAGE_KEY = 'sirinava_market_quota_cooldown_v1';
const CLIENT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const clientCache = new Map<string, MarketAppreciationData>();
const inFlightRequests = new Map<string, Promise<MarketAppreciationData>>();
const recentErrorCache = new Map<string, { expiresAt: number; message: string }>();
let globalQuotaCooldown: { expiresAt: number; message: string } | null = null;

function readGlobalQuotaCooldown(): { expiresAt: number; message: string } | null {
  if (globalQuotaCooldown && globalQuotaCooldown.expiresAt > Date.now()) {
    return globalQuotaCooldown;
  }
  globalQuotaCooldown = null;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt?: number; message?: string };
    if (parsed?.expiresAt && parsed.expiresAt > Date.now() && parsed.message) {
      globalQuotaCooldown = { expiresAt: parsed.expiresAt, message: parsed.message };
      return globalQuotaCooldown;
    }
    window.sessionStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeGlobalQuotaCooldown(message: string, ttlMs = 2 * 60 * 1000) {
  const entry = { expiresAt: Date.now() + ttlMs, message };
  globalQuotaCooldown = entry;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(QUOTA_COOLDOWN_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage errors
  }
}

function clearGlobalQuotaCooldown() {
  globalQuotaCooldown = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function buildLocalityCacheKey(property: PropertyRecord): string {
  return [
    (property.locality || '').trim().toLowerCase(),
    (property.city || '').trim().toLowerCase(),
    (property.propertyType || 'Apartment').trim().toLowerCase(),
    (property.currency || 'INR').trim().toUpperCase(),
  ].join('__');
}

function readCachedLocalityData(localityKey: string): MarketAppreciationData | null {
  const mem = clientCache.get(localityKey);
  if (mem) return mem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${localityKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      expiresAt?: number;
      data?: MarketAppreciationData;
    };
    if (!parsed?.data || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
      window.localStorage.removeItem(`${LOCAL_STORAGE_PREFIX}${localityKey}`);
      return null;
    }
    clientCache.set(localityKey, parsed.data);
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCachedLocalityData(localityKey: string, payload: MarketAppreciationData) {
  clientCache.set(localityKey, payload);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${localityKey}`,
      JSON.stringify({
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
        data: payload,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function applyPropertyAnchorRate(
  base: MarketAppreciationData,
  anchorRate: number
): MarketAppreciationData {
  if (!base.history || base.history.length === 0) return base;
  const latestMarketRate =
    base.history[base.history.length - 1]?.localityMarketRate || 0;
  const scaleFactor =
    anchorRate > 0 && latestMarketRate > 0 ? anchorRate / latestMarketRate : 1;

  const history = base.history.map((pt, idx) => {
    const isLast = idx === base.history.length - 1;
    const projected =
      anchorRate > 0
        ? isLast
          ? anchorRate
          : Math.max(1, Math.round(pt.localityMarketRate * scaleFactor))
        : pt.localityMarketRate;
    return {
      ...pt,
      propertyProjectedRate: projected,
    };
  });

  const firstVal =
    anchorRate > 0 ? history[0].propertyProjectedRate : history[0].localityMarketRate;
  const lastVal =
    anchorRate > 0
      ? history[history.length - 1].propertyProjectedRate
      : history[history.length - 1].localityMarketRate;

  const totalAppreciationPct =
    firstVal > 0
      ? Number((((lastVal - firstVal) / firstVal) * 100).toFixed(1))
      : base.totalAppreciationPct;
  const yearsSpan = Math.max(1, history.length - 1);
  const cagr5YrPct =
    firstVal > 0 && lastVal > 0
      ? Number(((Math.pow(lastVal / firstVal, 1 / yearsSpan) - 1) * 100).toFixed(1))
      : base.cagr5YrPct;

  return {
    ...base,
    cagr5YrPct,
    totalAppreciationPct,
    history,
  };
}

function formatCompactAxisRate(value: number, currency: string): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const symbol = getCurrencySymbol(currency);
  if (value >= 1000) {
    const k = value / 1000;
    return `${symbol}${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `${symbol}${Math.round(value)}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    dataKey?: string;
    payload?: MarketAppreciationPoint;
  }>;
  label?: string;
  currency: string;
}

const AppreciationTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  label,
  currency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs text-slate-800 space-y-1">
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-1">
        <span className="font-semibold text-slate-950 font-mono-nums">{label}</span>
        {point && Number.isFinite(point.yoyChangePct) && point.yoyChangePct !== 0 && (
          <span
            className={`font-mono-nums font-medium ${
              point.yoyChangePct >= 0 ? 'text-teal-700' : 'text-red-700'
            }`}
          >
            {point.yoyChangePct >= 0 ? '+' : ''}
            {point.yoyChangePct}% YoY
          </span>
        )}
      </div>
      {payload.map((entry) => (
        <div
          key={entry.dataKey || entry.name}
          className="flex items-center justify-between gap-4"
        >
          <span className="text-slate-600 truncate max-w-[160px]">{entry.name}</span>
          <span className="font-mono-nums font-semibold text-slate-950">
            {formatCurrencyPerSqFt(Number(entry.value || 0), currency)}
          </span>
        </div>
      ))}
    </div>
  );
};

async function fetchLocalityMarketData(
  property: PropertyRecord,
  localityKey: string,
  anchorRate: number,
  force = false
): Promise<MarketAppreciationData> {
  if (!force) {
    const existing = inFlightRequests.get(localityKey);
    if (existing) {
      return existing;
    }
  }

  const reqPromise = (async () => {
    const res = await fetch('/api/market-appreciation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        propertyId: property.id,
        title: property.title,
        locality: property.locality,
        city: property.city,
        propertyType: property.propertyType,
        currency: property.currency,
        currentRatePerSqFt: anchorRate,
        force,
      }),
    });

    const payload = await parseApiJsonResponse<{
      data?: MarketAppreciationData | null;
      unavailable?: boolean;
      code?: number;
      error?: string;
    }>(res, 'Unable to load historical market appreciation.');

    if (payload.unavailable || !payload.data) {
      const msg =
        payload.error || 'Unable to load historical market appreciation.';
      if (payload.code === 429 || msg.includes('429') || msg.toLowerCase().includes('quota')) {
        writeGlobalQuotaCooldown(msg);
      }
      throw new Error(msg);
    }

    clearGlobalQuotaCooldown();
    writeCachedLocalityData(localityKey, payload.data);
    recentErrorCache.delete(localityKey);
    return payload.data;
  })();

  inFlightRequests.set(localityKey, reqPromise);
  try {
    return await reqPromise;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to load historical market appreciation.';
    recentErrorCache.set(localityKey, {
      expiresAt: Date.now() + 2 * 60 * 1000,
      message,
    });
    if (message.includes('429') || message.toLowerCase().includes('quota')) {
      writeGlobalQuotaCooldown(message);
    }
    throw err;
  } finally {
    if (inFlightRequests.get(localityKey) === reqPromise) {
      inFlightRequests.delete(localityKey);
    }
  }
}

export const PriceAppreciationChart: React.FC<{ property: PropertyRecord }> = ({
  property,
}) => {
  const rateSummary = useMemo(() => getPropertyRatePerSqFt(property), [property]);
  const anchorRate = Math.round(rateSummary.avgRate || 0);
  const localityKey = useMemo(() => buildLocalityCacheKey(property), [property]);

  const [baseData, setBaseData] = useState<MarketAppreciationData | null>(() =>
    readCachedLocalityData(localityKey)
  );
  const [loading, setLoading] = useState<boolean>(() => {
    if (readCachedLocalityData(localityKey)) return false;
    const recent = recentErrorCache.get(localityKey);
    if (recent && recent.expiresAt > Date.now()) return false;
    if (readGlobalQuotaCooldown()) return false;
    return true;
  });
  const [error, setError] = useState<string | null>(() => {
    if (readCachedLocalityData(localityKey)) return null;
    const recent = recentErrorCache.get(localityKey);
    if (recent && recent.expiresAt > Date.now()) return recent.message;
    const globalErr = readGlobalQuotaCooldown();
    return globalErr ? globalErr.message : null;
  });

  const data = useMemo(
    () => (baseData ? applyPropertyAnchorRate(baseData, anchorRate) : null),
    [baseData, anchorRate]
  );

  const loadMarketData = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = readCachedLocalityData(localityKey);
        if (cached) {
          setBaseData(cached);
          setLoading(false);
          setError(null);
          return;
        }
        const recentErr = recentErrorCache.get(localityKey);
        if (recentErr && recentErr.expiresAt > Date.now()) {
          setError(recentErr.message);
          setLoading(false);
          return;
        }
        const globalErr = readGlobalQuotaCooldown();
        if (globalErr) {
          setError(globalErr.message);
          setLoading(false);
          return;
        }
      } else {
        recentErrorCache.delete(localityKey);
        clearGlobalQuotaCooldown();
      }

      setLoading(true);
      setError(null);

      try {
        const result = await fetchLocalityMarketData(
          property,
          localityKey,
          anchorRate,
          forceRefresh
        );
        setBaseData(result);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load historical market appreciation.'
        );
      } finally {
        setLoading(false);
      }
    },
    [localityKey, property, anchorRate]
  );

  useEffect(() => {
    let active = true;
    const cached = readCachedLocalityData(localityKey);
    if (cached) {
      setBaseData(cached);
      setLoading(false);
      setError(null);
      return () => {
        active = false;
      };
    }

    const recentErr = recentErrorCache.get(localityKey);
    if (recentErr && recentErr.expiresAt > Date.now()) {
      setError(recentErr.message);
      setLoading(false);
      return () => {
        active = false;
      };
    }

    const globalErr = readGlobalQuotaCooldown();
    if (globalErr) {
      setError(globalErr.message);
      setLoading(false);
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setError(null);
    fetchLocalityMarketData(property, localityKey, anchorRate, false)
      .then((result) => {
        if (active) setBaseData(result);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load historical market appreciation.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [localityKey, property, anchorRate]);

  return (
    <section className="pt-4 border-t border-slate-100 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-teal-700 shrink-0" />
            Historical Price Appreciation
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {property.locality}, {property.city} · {property.propertyType} market trajectory (rate per sq.ft.)
          </p>
        </div>

        {data && !loading && (
          <div className="flex items-center gap-4 text-xs border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
            <div>
              <span className="text-slate-500">5Y Growth </span>
              <span
                className={`font-mono-nums font-semibold ${
                  data.totalAppreciationPct >= 0 ? 'text-teal-800' : 'text-red-700'
                }`}
              >
                {data.totalAppreciationPct >= 0 ? '+' : ''}
                {data.totalAppreciationPct}%
              </span>
            </div>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <div>
              <span className="text-slate-500">CAGR </span>
              <span className="font-mono-nums font-semibold text-slate-900">
                {data.cagr5YrPct}% / yr
              </span>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
          <div className="h-[220px] rounded-lg bg-slate-100 animate-pulse flex items-center justify-center">
            <span className="text-xs text-slate-500">
              Retrieving market appreciation data for {property.locality}...
            </span>
          </div>
        </div>
      ) : error ? (
        <div className="border border-slate-200 rounded-xl p-5 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-slate-600">{error}</p>
          <button
            type="button"
            onClick={() => void loadMarketData(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-slate-200 hover:border-teal-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Market Lookup
          </button>
        </div>
      ) : data && data.history.length > 0 ? (
        <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={data.history}
                margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#E2E8F0"
                  vertical={false}
                />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  width={68}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) =>
                    formatCompactAxisRate(Number(v), property.currency)
                  }
                  domain={[
                    (dataMin: number) => Math.max(0, Math.floor(dataMin * 0.9)),
                    (dataMax: number) => Math.ceil(dataMax * 1.06),
                  ]}
                />
                <Tooltip
                  content={<AppreciationTooltip currency={property.currency} />}
                />
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }}
                />
                {anchorRate > 0 && (
                  <Line
                    type="monotone"
                    dataKey="propertyProjectedRate"
                    name={`${property.title} (Est. Trend)`}
                    stroke="#0F766E"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#0F766E', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="localityMarketRate"
                  name={`${data.locality} Market Avg`}
                  stroke="#D97706"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={{ r: 3, fill: '#D97706', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {(data.marketSummary || data.sources.length > 0) && (
            <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
              {data.marketSummary && (
                <p className="text-xs text-slate-600 leading-relaxed">
                  {data.marketSummary}
                </p>
              )}
              {data.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                  <span>Market sources:</span>
                  {data.sources.map((src, idx) => (
                    <React.Fragment key={src.uri}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-teal-700 hover:underline max-w-[200px] truncate"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
};
