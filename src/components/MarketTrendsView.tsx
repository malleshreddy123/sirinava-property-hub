import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Building2,
  Compass,
  Layers,
  RotateCcw,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { PropertyRecord, PropertyType } from '../types/property';
import {
  computeMarketTrendsAnalytics,
  DistributionUnit,
  formatCompactCurrency,
  LocalityTrendDatum,
  MarketScatterDatum,
  PriceDistributionBucket,
} from '../utils/marketTrends';
import { formatCurrencyPerSqFt, getCurrencySymbol } from '../utils/propertyMetrics';
import { GranularIntelligenceView } from './GranularIntelligenceView';
import { TopAreasSection } from './TopAreasSection';

type RateBreakdownMode = 'locality' | 'city' | 'bhk';
export type TrendsSubView = 'overview' | 'intelligence';

interface MarketTrendsViewProps {
  properties: PropertyRecord[];
  loading: boolean;
  activeSubView?: TrendsSubView;
  onSubViewChange?: (subView: TrendsSubView) => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onExploreMarketSlice: (params: {
    city?: string;
    locality?: string;
    propertyType?: string;
    minPrice?: number | null;
    maxPrice?: number | null;
  }) => void;
  onOpenLocalityGuide?: (slug: string) => void;
  onNavigateToAdmin: () => void;
}

const PROPERTY_TYPE_COLORS: Record<string, string> = {
  Apartment: '#0F766E',
  Villa: '#D97706',
  Penthouse: '#0F172A',
  Plot: '#0369A1',
  'Mixed-Use': '#475569',
};

function formatCompactRateTick(value: number, currency: string): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const sym = getCurrencySymbol(currency);
  if (value >= 1000) {
    const k = value / 1000;
    return `${sym}${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `${sym}${Math.round(value)}`;
}

interface DistributionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: PriceDistributionBucket }>;
  currency: string;
  unit: DistributionUnit;
}

const DistributionTooltip: React.FC<DistributionTooltipProps> = ({
  active,
  payload,
  currency,
  unit,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const bucket = payload[0]?.payload;
  if (!bucket) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs text-slate-800 space-y-1.5 min-w-[190px]">
      <div className="border-b border-slate-100 pb-1.5">
        <p className="font-semibold text-slate-950 font-mono-nums">{bucket.label}</p>
        <p className="text-[11px] text-slate-500">
          {unit === 'config' ? 'Unit Configuration Band' : 'Development Price Band'}
        </p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">
          {unit === 'config' ? 'Configurations' : 'Developments'}
        </span>
        <span className="font-mono-nums font-semibold text-slate-950">
          {bucket.count} ({bucket.sharePct}%)
        </span>
      </div>
      {bucket.avgRatePerSqFt > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Avg Cost / Sq.Ft.</span>
          <span className="font-mono-nums font-semibold text-teal-800">
            {formatCurrencyPerSqFt(bucket.avgRatePerSqFt, currency)}
          </span>
        </div>
      )}
      {bucket.avgAreaSqFt > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Avg Area</span>
          <span className="font-mono-nums font-medium text-slate-800">
            {bucket.avgAreaSqFt.toLocaleString()} sq.ft.
          </span>
        </div>
      )}
    </div>
  );
};

interface RateTrendTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: {
      label?: string;
      city?: string;
      bhk?: string;
      avgPricePerSqFt: number;
      minPricePerSqFt?: number;
      maxPricePerSqFt?: number;
      propertyCount: number;
      totalUnits?: number;
      configCount?: number;
      deltaFromAvgPct?: number;
    };
  }>;
  currency: string;
}

const RateTrendTooltip: React.FC<RateTrendTooltipProps> = ({
  active,
  payload,
  currency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const title = row.label || row.city || row.bhk || '';

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs text-slate-800 space-y-1.5 min-w-[200px]">
      <div className="border-b border-slate-100 pb-1.5 flex items-center justify-between gap-3">
        <span className="font-semibold text-slate-950 truncate max-w-[160px]">
          {title}
        </span>
        {typeof row.deltaFromAvgPct === 'number' && row.deltaFromAvgPct !== 0 && (
          <span
            className={`font-mono-nums font-medium ${
              row.deltaFromAvgPct > 0 ? 'text-amber-700' : 'text-teal-700'
            }`}
          >
            {row.deltaFromAvgPct > 0 ? '+' : ''}
            {row.deltaFromAvgPct}%
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Avg Cost / Sq.Ft.</span>
        <span className="font-mono-nums font-semibold text-teal-800">
          {formatCurrencyPerSqFt(row.avgPricePerSqFt, currency)}
        </span>
      </div>
      {row.minPricePerSqFt && row.maxPricePerSqFt ? (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Range</span>
          <span className="font-mono-nums text-slate-800">
            {formatCompactRateTick(row.minPricePerSqFt, currency)} –{' '}
            {formatCompactRateTick(row.maxPricePerSqFt, currency)}
          </span>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Sample</span>
        <span className="font-mono-nums text-slate-800">
          {row.propertyCount} {row.propertyCount === 1 ? 'project' : 'projects'}
          {typeof row.configCount === 'number' ? ` · ${row.configCount} configs` : ''}
        </span>
      </div>
    </div>
  );
};

interface ScatterTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: MarketScatterDatum }>;
  currency: string;
}

const ScatterPositionTooltip: React.FC<ScatterTooltipProps> = ({
  active,
  payload,
  currency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs text-slate-800 space-y-1 max-w-[240px]">
      <p className="font-semibold text-slate-950 truncate">{pt.title}</p>
      <p className="text-[11px] text-slate-500 truncate">
        {pt.locality}, {pt.city} · {pt.propertyType}
      </p>
      <div className="pt-1 border-t border-slate-100 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Avg Area</span>
          <span className="font-mono-nums font-medium text-slate-900">
            {pt.avgAreaSqFt.toLocaleString()} sq.ft.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Avg Rate</span>
          <span className="font-mono-nums font-semibold text-teal-800">
            {formatCurrencyPerSqFt(pt.avgRatePerSqFt, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Ticket Range</span>
          <span className="font-mono-nums font-medium text-slate-900 truncate">
            {pt.priceDisplay}
          </span>
        </div>
      </div>
    </div>
  );
};

export const MarketTrendsView: React.FC<MarketTrendsViewProps> = ({
  properties,
  loading,
  activeSubView,
  onSubViewChange,
  onSelectProperty,
  onExploreMarketSlice,
  onOpenLocalityGuide,
  onNavigateToAdmin,
}) => {
  const [internalSubView, setInternalSubView] =
    useState<TrendsSubView>('overview');
  const currentSubView = activeSubView ?? internalSubView;
  const setSubView = onSubViewChange ?? setInternalSubView;

  const [selectedCity, setSelectedCity] = useState<string>('Hyderabad');
  const [selectedPropertyType, setSelectedPropertyType] = useState<string>('all');
  const [distributionUnit, setDistributionUnit] =
    useState<DistributionUnit>('property');
  const [rateBreakdownMode, setRateBreakdownMode] =
    useState<RateBreakdownMode>('locality');

  const availableCities = useMemo(() => {
    const cityMap = new Map<string, string>([['hyderabad', 'Hyderabad']]);
    properties.forEach((p) => {
      const trimmed = p.city?.trim();
      if (trimmed && !cityMap.has(trimmed.toLowerCase())) {
        cityMap.set(trimmed.toLowerCase(), trimmed);
      }
    });
    return Array.from(cityMap.values()).sort((a, b) => {
      if (a.toLowerCase() === 'hyderabad') return -1;
      if (b.toLowerCase() === 'hyderabad') return 1;
      return a.localeCompare(b);
    });
  }, [properties]);

  const availableTypes = useMemo(() => {
    const set = new Set<PropertyType>();
    properties.forEach((p) => {
      if (p.propertyType) set.add(p.propertyType);
    });
    return Array.from(set);
  }, [properties]);

  const analytics = useMemo(
    () =>
      computeMarketTrendsAnalytics(properties, {
        city: selectedCity,
        propertyType: selectedPropertyType,
        distributionUnit,
      }),
    [properties, selectedCity, selectedPropertyType, distributionUnit]
  );

  const isScoped = selectedCity !== 'all' || selectedPropertyType !== 'all';

  const topLocalitiesChartData = useMemo(
    () => analytics.localityTrends.slice(0, 10),
    [analytics.localityTrends]
  );

  const presentScatterTypes = useMemo(() => {
    const set = new Set<string>();
    analytics.scatterPoints.forEach((pt) => set.add(pt.propertyType));
    return Array.from(set);
  }, [analytics.scatterPoints]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 h-[380px] rounded-xl bg-white border border-slate-200 animate-pulse" />
          <div className="lg:col-span-6 h-[380px] rounded-xl bg-white border border-slate-200 animate-pulse" />
        </div>
      </div>
    );
  }

  if (properties.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto my-8">
        <BarChart3 className="w-9 h-9 text-slate-300 mx-auto mb-3" />
        <h2 className="font-display text-lg font-semibold text-slate-950 mb-1.5">
          No City Dataset Available Yet
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed mb-6">
          Publish residential developments through Admin Studio to generate real-time price distribution histograms, locality rate benchmarks, and cost-per-square-foot analytics.
        </p>
        <button
          type="button"
          onClick={onNavigateToAdmin}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Go to Admin Studio
        </button>
      </div>
    );
  }

  const localityChartHeight = Math.max(260, topLocalitiesChartData.length * 40 + 44);

  return (
    <div className="space-y-6">
      {/* Sub-view Switcher: Market Overview vs. Granular Intelligence */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start"
          role="tablist"
          aria-label="Analytics workspace mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={currentSubView === 'overview'}
            onClick={() => setSubView('overview')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              currentSubView === 'overview'
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            Market Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentSubView === 'intelligence'}
            onClick={() => setSubView('intelligence')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              currentSubView === 'intelligence'
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            Granular Intelligence
          </button>
        </div>

        <span className="text-xs text-slate-500">
          {currentSubView === 'intelligence'
            ? 'PriceIQ rate decomposition, RERA filing audit, corridor supply & unit trace'
            : 'City ticket distribution, average cost per sq.ft. & market positioning'}
        </span>
      </div>

      {currentSubView === 'intelligence' ? (
        <GranularIntelligenceView
          properties={properties}
          loading={loading}
          onSelectProperty={onSelectProperty}
          onExploreMarketSlice={onExploreMarketSlice}
          onNavigateToAdmin={onNavigateToAdmin}
        />
      ) : (
        <>
      {/* Scope Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="market-trends-city"
              className="text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              City Scope
            </label>
            <select
              id="market-trends-city"
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="h-9 px-3 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            >
              <option value="all">All Cities ({availableCities.length})</option>
              {availableCities.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
            role="group"
            aria-label="Filter analytics by property type"
          >
            <button
              type="button"
              onClick={() => setSelectedPropertyType('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedPropertyType === 'all'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              All Types
            </button>
            {availableTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setSelectedPropertyType(type)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedPropertyType === type
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-4 text-xs text-slate-500">
          <span className="font-mono-nums">
            {analytics.totalDevelopments}{' '}
            {analytics.totalDevelopments === 1 ? 'development' : 'developments'} ·{' '}
            {analytics.totalLocalities}{' '}
            {analytics.totalLocalities === 1 ? 'locality' : 'localities'}
            {analytics.hasMixedCurrencies
              ? ` · Normalized to ${analytics.primaryCurrency}`
              : ''}
          </span>
          {isScoped && (
            <button
              type="button"
              onClick={() => {
                setSelectedCity('all');
                setSelectedPropertyType('all');
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Scope
            </button>
          )}
        </div>
      </div>

      {analytics.totalDevelopments === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <h2 className="font-display text-base font-semibold text-slate-950">
            No Properties Match This Market Scope
          </h2>
          <p className="text-xs text-slate-600 mt-1 mb-4">
            There are no published listings for {selectedPropertyType} in{' '}
            {selectedCity === 'all' ? 'any city' : selectedCity}.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedCity('all');
              setSelectedPropertyType('all');
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
          >
            Show Entire City Dataset
          </button>
        </div>
      ) : (
        <>
          {/* 4-Column KPI Summary Strip */}
          <section
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            aria-label="City market summary metrics"
          >
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Median Property Price</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-950 mt-1.5">
                {formatCompactCurrency(
                  analytics.medianPrice,
                  analytics.primaryCurrency
                )}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                Span:{' '}
                {formatCompactCurrency(
                  analytics.minPrice,
                  analytics.primaryCurrency
                )}{' '}
                –{' '}
                {formatCompactCurrency(
                  analytics.maxPrice,
                  analytics.primaryCurrency
                )}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Avg Cost per Sq.Ft.</p>
              <p className="font-mono-nums text-2xl font-bold text-teal-800 mt-1.5">
                {formatCurrencyPerSqFt(
                  analytics.avgRatePerSqFt,
                  analytics.primaryCurrency
                )}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                Median:{' '}
                {formatCurrencyPerSqFt(
                  analytics.medianRatePerSqFt,
                  analytics.primaryCurrency
                )}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Interquartile Range (P25–P75)</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-950 mt-1.5">
                {formatCompactCurrency(
                  analytics.p25Price,
                  analytics.primaryCurrency
                )}{' '}
                –{' '}
                {formatCompactCurrency(
                  analytics.p75Price,
                  analytics.primaryCurrency
                )}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                Median Area: {analytics.medianAreaSqFt.toLocaleString()} sq.ft.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Tracked Inventory</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-950 mt-1.5">
                {analytics.totalUnits > 0
                  ? analytics.totalUnits.toLocaleString()
                  : analytics.totalDevelopments}
                <span className="text-sm font-medium text-slate-500 ml-1.5">
                  {analytics.totalUnits > 0 ? 'units' : 'projects'}
                </span>
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                {analytics.totalDevelopments} projects · {analytics.totalLocalities}{' '}
                localities
              </p>
            </div>
          </section>

          {/* Visual Corridor Showcase: Top Areas of Selected City */}
          <TopAreasSection
            properties={properties}
            activeCityFilter={selectedCity}
            variant="embedded"
            onExploreArea={({ city, locality }) =>
              onExploreMarketSlice({ city, locality })
            }
            onOpenLocalityGuide={onOpenLocalityGuide}
            onSelectProperty={onSelectProperty}
            onViewAllCityProperties={(city) =>
              onExploreMarketSlice({ city })
            }
          />

          {/* Primary Charts Grid: Price Distribution & Cost-per-SqFt Trends */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart 1: Property Price Distribution */}
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-950">
                    Property Price Distribution
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ticket-size brackets across{' '}
                    {selectedCity === 'all' ? 'all cities' : selectedCity} · Click a bar to filter listings
                  </p>
                </div>

                <div
                  className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
                  role="group"
                  aria-label="Distribution granularity"
                >
                  <button
                    type="button"
                    onClick={() => setDistributionUnit('property')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      distributionUnit === 'property'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    By Project
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistributionUnit('config')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      distributionUnit === 'config'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    By Flat Config
                  </button>
                </div>
              </div>

              {analytics.priceDistribution.length === 0 ? (
                <div className="h-[300px] flex items-center justify-center text-xs text-slate-500">
                  Insufficient pricing data for distribution histogram.
                </div>
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      data={analytics.priceDistribution}
                      margin={{ top: 10, right: 12, left: 0, bottom: 16 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#E2E8F0"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                        interval={0}
                        angle={analytics.priceDistribution.length > 5 ? -14 : 0}
                        textAnchor={
                          analytics.priceDistribution.length > 5 ? 'end' : 'middle'
                        }
                        height={analytics.priceDistribution.length > 5 ? 46 : 30}
                      />
                      <YAxis
                        allowDecimals={false}
                        width={36}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        content={
                          <DistributionTooltip
                            currency={analytics.primaryCurrency}
                            unit={distributionUnit}
                          />
                        }
                      />
                      <Bar
                        dataKey="count"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={54}
                        className="cursor-pointer"
                        onClick={(_barData, idx) => {
                          const bucket = analytics.priceDistribution[idx];
                          if (!bucket || bucket.count === 0) return;
                          onExploreMarketSlice({
                            city: selectedCity !== 'all' ? selectedCity : undefined,
                            propertyType:
                              selectedPropertyType !== 'all'
                                ? selectedPropertyType
                                : undefined,
                            minPrice: bucket.minPrice,
                            maxPrice: bucket.maxPrice,
                          });
                        }}
                      >
                        {analytics.priceDistribution.map((entry) => (
                          <Cell
                            key={entry.id}
                            fill={entry.count > 0 ? '#0F766E' : '#CBD5E1'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Chart 2: Average Cost-per-Sq.Ft. Trends */}
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-950">
                    Average Cost per Sq.Ft. Trends
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono-nums">
                    Dashed amber line marks dataset mean (
                    {formatCurrencyPerSqFt(
                      analytics.avgRatePerSqFt,
                      analytics.primaryCurrency
                    )}
                    )
                  </p>
                </div>

                <div
                  className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
                  role="group"
                  aria-label="Cost per square foot grouping"
                >
                  <button
                    type="button"
                    onClick={() => setRateBreakdownMode('locality')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      rateBreakdownMode === 'locality'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    By Locality
                  </button>
                  <button
                    type="button"
                    onClick={() => setRateBreakdownMode('city')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      rateBreakdownMode === 'city'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    By City
                  </button>
                  <button
                    type="button"
                    onClick={() => setRateBreakdownMode('bhk')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      rateBreakdownMode === 'bhk'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    By BHK
                  </button>
                </div>
              </div>

              {rateBreakdownMode === 'locality' ? (
                topLocalitiesChartData.length === 0 ? (
                  <div className="h-[300px] flex items-center justify-center text-xs text-slate-500">
                    No locality cost-per-sq.ft. records available.
                  </div>
                ) : (
                  <div style={{ height: `${localityChartHeight}px` }} className="w-full max-h-[380px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart
                        layout="vertical"
                        data={topLocalitiesChartData}
                        margin={{ top: 6, right: 20, left: 8, bottom: 6 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#E2E8F0"
                          horizontal={false}
                        />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 11, fill: '#64748B' }}
                          axisLine={{ stroke: '#CBD5E1' }}
                          tickLine={false}
                          tickFormatter={(v) =>
                            formatCompactRateTick(
                              Number(v),
                              analytics.primaryCurrency
                            )
                          }
                        />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={132}
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: '#F1F5F9' }}
                          content={
                            <RateTrendTooltip currency={analytics.primaryCurrency} />
                          }
                        />
                        {analytics.avgRatePerSqFt > 0 && (
                          <ReferenceLine
                            x={analytics.avgRatePerSqFt}
                            stroke="#D97706"
                            strokeWidth={2}
                            strokeDasharray="4 4"
                          />
                        )}
                        <Bar
                          dataKey="avgPricePerSqFt"
                          radius={[0, 4, 4, 0]}
                          barSize={20}
                          className="cursor-pointer"
                          onClick={(_barData, idx) => {
                            const loc = topLocalitiesChartData[idx];
                            if (!loc) return;
                            onExploreMarketSlice({
                              city: loc.city,
                              locality: loc.locality,
                              propertyType:
                                selectedPropertyType !== 'all'
                                  ? selectedPropertyType
                                  : undefined,
                            });
                          }}
                        >
                          {topLocalitiesChartData.map((entry) => (
                            <Cell
                              key={entry.key}
                              fill={
                                entry.avgPricePerSqFt >= analytics.avgRatePerSqFt
                                  ? '#0F766E'
                                  : '#334155'
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )
              ) : rateBreakdownMode === 'city' ? (
                analytics.cityTrends.length === 0 ? (
                  <div className="h-[300px] flex items-center justify-center text-xs text-slate-500">
                    No city cost-per-sq.ft. records available.
                  </div>
                ) : (
                  <div className="h-[300px] w-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart
                        data={analytics.cityTrends}
                        margin={{ top: 10, right: 16, left: 4, bottom: 10 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#E2E8F0"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="city"
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={{ stroke: '#CBD5E1' }}
                          tickLine={false}
                        />
                        <YAxis
                          width={64}
                          tick={{ fontSize: 11, fill: '#64748B' }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v) =>
                            formatCompactRateTick(
                              Number(v),
                              analytics.primaryCurrency
                            )
                          }
                        />
                        <Tooltip
                          cursor={{ fill: '#F1F5F9' }}
                          content={
                            <RateTrendTooltip currency={analytics.primaryCurrency} />
                          }
                        />
                        {analytics.avgRatePerSqFt > 0 && (
                          <ReferenceLine
                            y={analytics.avgRatePerSqFt}
                            stroke="#D97706"
                            strokeWidth={2}
                            strokeDasharray="4 4"
                          />
                        )}
                        <Bar
                          dataKey="avgPricePerSqFt"
                          fill="#0F766E"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={56}
                          className="cursor-pointer"
                          onClick={(_barData, idx) => {
                            const c = analytics.cityTrends[idx];
                            if (!c) return;
                            setSelectedCity(c.city);
                          }}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )
              ) : analytics.bhkTrends.length === 0 ? (
                <div className="h-[300px] flex items-center justify-center text-xs text-slate-500">
                  No configuration-level cost sheet rates available in current scope.
                </div>
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      data={analytics.bhkTrends}
                      margin={{ top: 10, right: 16, left: 4, bottom: 10 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#E2E8F0"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="bhk"
                        tick={{ fontSize: 11, fill: '#334155' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        width={64}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) =>
                          formatCompactRateTick(
                            Number(v),
                            analytics.primaryCurrency
                          )
                        }
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        content={
                          <RateTrendTooltip currency={analytics.primaryCurrency} />
                        }
                      />
                      {analytics.avgRatePerSqFt > 0 && (
                        <ReferenceLine
                          y={analytics.avgRatePerSqFt}
                          stroke="#D97706"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                        />
                      )}
                      <Bar
                        dataKey="avgPricePerSqFt"
                        fill="#0F766E"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={52}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Secondary Charts Grid: Possession Pricing & Size-vs-Rate Scatter */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart 3: Possession Stage Rate Benchmark */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="mb-5">
                <h2 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-teal-700 shrink-0" />
                  Rate by Possession Timeline
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Comparing Ready to Move premium vs Under Construction & New Launch
                </p>
              </div>

              {analytics.possessionTrends.length === 0 ? (
                <div className="h-[260px] flex items-center justify-center text-xs text-slate-500">
                  No possession stage pricing data available.
                </div>
              ) : (
                <>
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart
                        data={analytics.possessionTrends}
                        margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#E2E8F0"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="status"
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={{ stroke: '#CBD5E1' }}
                          tickLine={false}
                        />
                        <YAxis
                          width={60}
                          tick={{ fontSize: 11, fill: '#64748B' }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v) =>
                            formatCompactRateTick(
                              Number(v),
                              analytics.primaryCurrency
                            )
                          }
                        />
                        <Tooltip
                          cursor={{ fill: '#F1F5F9' }}
                          content={
                            <RateTrendTooltip currency={analytics.primaryCurrency} />
                          }
                        />
                        <Bar
                          dataKey="avgPricePerSqFt"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={56}
                        >
                          {analytics.possessionTrends.map((entry, idx) => (
                            <Cell
                              key={entry.status}
                              fill={
                                idx === 0
                                  ? '#0F766E'
                                  : idx === 1
                                    ? '#0F172A'
                                    : '#D97706'
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 divide-y divide-slate-100 text-xs">
                    {analytics.possessionTrends.map((row) => (
                      <div
                        key={row.status}
                        className="py-2 flex items-center justify-between gap-4"
                      >
                        <span className="font-medium text-slate-700">
                          {row.status}
                        </span>
                        <span className="font-mono-nums text-slate-600">
                          {row.propertyCount} projects · Median{' '}
                          <span className="font-semibold text-slate-950">
                            {formatCompactCurrency(
                              row.medianPrice,
                              analytics.primaryCurrency
                            )}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* Chart 4: Floor Area vs Cost-per-SqFt Positioning Scatter */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                    <Compass className="w-4 h-4 text-teal-700 shrink-0" />
                    Area vs. Cost-per-Sq.Ft. Positioning
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Each marker represents a development · Click any marker to inspect full dossier
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                  {presentScatterTypes.map((type) => (
                    <span key={type} className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                        style={{
                          backgroundColor: PROPERTY_TYPE_COLORS[type] || '#0F766E',
                        }}
                      />
                      {type}
                    </span>
                  ))}
                </div>
              </div>

              {analytics.scatterPoints.length === 0 ? (
                <div className="h-[280px] flex items-center justify-center text-xs text-slate-500">
                  Insufficient area and rate records to plot market positioning.
                </div>
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <ScatterChart
                      margin={{ top: 12, right: 16, left: 4, bottom: 12 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis
                        type="number"
                        dataKey="avgAreaSqFt"
                        name="Avg Area"
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                        tickFormatter={(v) => `${Number(v).toLocaleString()} sf`}
                      />
                      <YAxis
                        type="number"
                        dataKey="avgRatePerSqFt"
                        name="Cost / Sq.Ft."
                        width={62}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) =>
                          formatCompactRateTick(
                            Number(v),
                            analytics.primaryCurrency
                          )
                        }
                      />
                      <ZAxis
                        type="number"
                        dataKey="midPrice"
                        range={[70, 260]}
                        name="Ticket Price"
                      />
                      <Tooltip
                        cursor={{ strokeDasharray: '3 3', stroke: '#94A3B8' }}
                        content={
                          <ScatterPositionTooltip
                            currency={analytics.primaryCurrency}
                          />
                        }
                      />
                      <Scatter
                        name="Developments"
                        data={analytics.scatterPoints}
                        className="cursor-pointer"
                        onClick={(_point, idx) => {
                          const selected = analytics.scatterPoints[idx];
                          if (selected) onSelectProperty(selected.property);
                        }}
                      >
                        {analytics.scatterPoints.map((pt) => (
                          <Cell
                            key={pt.id}
                            fill={
                              PROPERTY_TYPE_COLORS[pt.propertyType] || '#0F766E'
                            }
                            fillOpacity={0.85}
                          />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Locality Benchmark Matrix Table */}
          <section
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            aria-label="Locality pricing benchmark table"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-950">
                  Locality Pricing Benchmarks
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sorted by average cost per sq.ft. across {analytics.localityTrends.length}{' '}
                  tracked micro-markets
                </p>
              </div>
              <span className="font-mono-nums text-xs text-slate-500">
                Dataset Mean:{' '}
                <strong className="text-slate-900">
                  {formatCurrencyPerSqFt(
                    analytics.avgRatePerSqFt,
                    analytics.primaryCurrency
                  )}
                </strong>
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Locality</th>
                    <th className="py-2.5 px-4 font-medium">City</th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      Projects
                    </th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      Units
                    </th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      Avg Ticket Price
                    </th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      Avg Cost / Sq.Ft.
                    </th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      Rate Spread
                    </th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      vs. Mean
                    </th>
                    <th className="py-2.5 px-6 font-medium text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.localityTrends.map((loc: LocalityTrendDatum) => (
                    <tr
                      key={loc.key}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 px-6 font-medium text-slate-950 whitespace-nowrap">
                        {loc.locality}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {loc.city}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-700">
                        {loc.propertyCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-700">
                        {loc.totalUnits > 0
                          ? loc.totalUnits.toLocaleString()
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-900">
                        {formatCompactCurrency(
                          loc.avgMidPrice,
                          analytics.primaryCurrency
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-teal-800 whitespace-nowrap">
                        {formatCurrencyPerSqFt(
                          loc.avgPricePerSqFt,
                          analytics.primaryCurrency
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-600 whitespace-nowrap">
                        {formatCompactRateTick(
                          loc.minPricePerSqFt,
                          analytics.primaryCurrency
                        )}{' '}
                        –{' '}
                        {formatCompactRateTick(
                          loc.maxPricePerSqFt,
                          analytics.primaryCurrency
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-nums font-medium whitespace-nowrap ${
                          loc.deltaFromAvgPct > 0
                            ? 'text-amber-700'
                            : loc.deltaFromAvgPct < 0
                              ? 'text-teal-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {loc.deltaFromAvgPct > 0 ? '+' : ''}
                        {loc.deltaFromAvgPct}%
                      </td>
                      <td className="py-2.5 px-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onExploreMarketSlice({
                              city: loc.city,
                              locality: loc.locality,
                              propertyType:
                                selectedPropertyType !== 'all'
                                  ? selectedPropertyType
                                  : undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          Explore
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
        </>
      )}
    </div>
  );
};
