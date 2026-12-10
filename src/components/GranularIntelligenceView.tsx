import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSearch,
  MapPin,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PossessionStatus, PropertyRecord, PropertyType } from '../types/property';
import {
  computeGranularIntelligence,
  CorridorSupplyRow,
  DeveloperFootprintRow,
  FacingSupplyDatum,
  PriceIqProjectRow,
} from '../utils/granularIntelligence';
import { formatCurrencyPerSqFt, getCurrencySymbol } from '../utils/propertyMetrics';

interface GranularIntelligenceViewProps {
  properties: PropertyRecord[];
  loading: boolean;
  onSelectProperty: (property: PropertyRecord) => void;
  onExploreMarketSlice: (params: {
    city?: string;
    locality?: string;
    propertyType?: string;
  }) => void;
  onNavigateToAdmin: () => void;
}

type SortKey = 'effective_desc' | 'effective_asc' | 'delta_asc' | 'units_desc' | 'audit_desc';
type LedgerTab = 'projects' | 'corridors' | 'developers';

function formatCompactRate(value: number, currency: string): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  const sym = getCurrencySymbol(currency);
  if (value >= 1000) {
    const k = value / 1000;
    return `${sym}${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `${sym}${Math.round(value)}`;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface PriceIqTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: {
      name: string;
      locality: string;
      baseRate: number;
      effectiveRate: number;
      overheadPct: number;
      deltaPct: number;
    };
  }>;
  currency: string;
}

const PriceIqChartTooltip: React.FC<PriceIqTooltipProps> = ({
  active,
  payload,
  currency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs text-slate-800 space-y-1.5 min-w-[215px]">
      <div className="border-b border-slate-100 pb-1.5">
        <p className="font-semibold text-slate-950 truncate max-w-[200px]">
          {item.name}
        </p>
        <p className="text-[11px] text-slate-500">{item.locality}</p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Headline Base Rate</span>
        <span className="font-mono-nums font-medium text-slate-900">
          {formatCurrencyPerSqFt(item.baseRate, currency)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Effective All-In Rate</span>
        <span className="font-mono-nums font-semibold text-teal-800">
          {formatCurrencyPerSqFt(item.effectiveRate, currency)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Add-on Cost Load</span>
        <span className="font-mono-nums font-medium text-amber-700">
          +{item.overheadPct}%
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
        <span className="text-slate-600">vs. Micro-Market</span>
        <span
          className={`font-mono-nums font-semibold ${
            item.deltaPct <= -5
              ? 'text-teal-700'
              : item.deltaPct >= 5
                ? 'text-amber-700'
                : 'text-slate-800'
          }`}
        >
          {item.deltaPct > 0 ? '+' : ''}
          {item.deltaPct}%
        </span>
      </div>
    </div>
  );
};

interface FacingTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FacingSupplyDatum }>;
  currency: string;
}

const FacingChartTooltip: React.FC<FacingTooltipProps> = ({
  active,
  payload,
  currency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs text-slate-800 space-y-1 min-w-[180px]">
      <p className="font-semibold text-slate-950 border-b border-slate-100 pb-1">
        {item.facing} Facing
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Unit Plans</span>
        <span className="font-mono-nums font-semibold text-slate-950">
          {item.configCount} ({item.sharePct}%)
        </span>
      </div>
      {item.avgRatePerSqFt > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Avg Effective Rate</span>
          <span className="font-mono-nums font-semibold text-teal-800">
            {formatCurrencyPerSqFt(item.avgRatePerSqFt, currency)}
          </span>
        </div>
      )}
      {item.cornerCount > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Corner Units</span>
          <span className="font-mono-nums font-medium text-slate-900">
            {item.cornerCount}
          </span>
        </div>
      )}
    </div>
  );
};

export const GranularIntelligenceView: React.FC<GranularIntelligenceViewProps> = ({
  properties,
  loading,
  onSelectProperty,
  onExploreMarketSlice,
  onNavigateToAdmin,
}) => {
  const [selectedCity, setSelectedCity] = useState('Hyderabad');
  const [selectedLocality, setSelectedLocality] = useState('Kokapet');
  const [selectedType, setSelectedType] = useState('all');
  const [selectedPossession, setSelectedPossession] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('effective_desc');
  const [activeLedgerTab, setActiveLedgerTab] = useState<LedgerTab>('projects');
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);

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

  const availableLocalities = useMemo(() => {
    const locMap = new Map<string, string>();
    if (
      selectedCity === 'all' ||
      selectedCity.trim().toLowerCase() === 'hyderabad'
    ) {
      locMap.set('kokapet', 'Kokapet');
    }
    properties.forEach((p) => {
      if (
        selectedCity !== 'all' &&
        (p.city?.trim().toLowerCase() || '') !== selectedCity.trim().toLowerCase()
      ) {
        return;
      }
      const trimmed = p.locality?.trim();
      if (trimmed && !locMap.has(trimmed.toLowerCase())) {
        locMap.set(trimmed.toLowerCase(), trimmed);
      }
    });
    return Array.from(locMap.values()).sort((a, b) => {
      if (a.toLowerCase() === 'kokapet') return -1;
      if (b.toLowerCase() === 'kokapet') return 1;
      return a.localeCompare(b);
    });
  }, [properties, selectedCity]);

  const availableTypes = useMemo(() => {
    const set = new Set<PropertyType>();
    properties.forEach((p) => {
      if (p.propertyType) set.add(p.propertyType);
    });
    return Array.from(set);
  }, [properties]);

  const availablePossessions = useMemo(() => {
    const set = new Set<PossessionStatus>();
    properties.forEach((p) => {
      if (p.possessionStatus) set.add(p.possessionStatus);
    });
    return Array.from(set);
  }, [properties]);

  const intelligence = useMemo(
    () =>
      computeGranularIntelligence(properties, {
        city: selectedCity,
        locality: selectedLocality,
        propertyType: selectedType,
        possessionStatus: selectedPossession,
        query: searchQuery,
      }),
    [
      properties,
      selectedCity,
      selectedLocality,
      selectedType,
      selectedPossession,
      searchQuery,
    ]
  );

  const sortedProjects = useMemo(() => {
    const list = [...intelligence.projectRows];
    switch (sortBy) {
      case 'effective_asc':
        return list.sort((a, b) => a.effectiveRatePerSqFt - b.effectiveRatePerSqFt);
      case 'delta_asc':
        return list.sort((a, b) => a.deltaVsMicroMarketPct - b.deltaVsMicroMarketPct);
      case 'units_desc':
        return list.sort(
          (a, b) => (b.property.totalUnits || 0) - (a.property.totalUnits || 0)
        );
      case 'audit_desc':
        return list.sort((a, b) => b.verifiedChecks - a.verifiedChecks);
      case 'effective_desc':
      default:
        return list.sort((a, b) => b.effectiveRatePerSqFt - a.effectiveRatePerSqFt);
    }
  }, [intelligence.projectRows, sortBy]);

  const priceIqChartData = useMemo(
    () =>
      sortedProjects.slice(0, 8).map((row) => ({
        id: row.property.id,
        name:
          row.property.title.length > 18
            ? `${row.property.title.slice(0, 17)}…`
            : row.property.title,
        locality: `${row.property.locality}, ${row.property.city}`,
        baseRate: row.baseRatePerSqFt,
        effectiveRate: row.effectiveRatePerSqFt,
        overheadPct: row.overheadPct,
        deltaPct: row.deltaVsMicroMarketPct,
        property: row.property,
      })),
    [sortedProjects]
  );

  const isScoped =
    selectedCity !== 'all' ||
    selectedLocality !== 'all' ||
    selectedType !== 'all' ||
    selectedPossession !== 'all' ||
    searchQuery.trim().length > 0;

  const handleResetScope = () => {
    setSelectedCity('all');
    setSelectedLocality('all');
    setSelectedType('all');
    setSelectedPossession('all');
    setSearchQuery('');
  };

  const handleExportCsv = () => {
    const headers = [
      'Project Title',
      'Developer',
      'Type',
      'Possession',
      'Locality',
      'City',
      'RERA ID',
      'Total Units',
      'Land Extent',
      'Approach Roads',
      'Density / Spec',
      'Base Rate / SqFt',
      'Effective Rate / SqFt',
      'Overhead Spread %',
      'Delta vs Micro-Market %',
      'Valuation Band',
      'Sanction Checks Verified',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...sortedProjects.map((row) =>
        [
          row.property.title,
          row.property.developer,
          row.property.propertyType,
          row.property.possessionStatus,
          row.property.locality,
          row.property.city,
          row.reraIdDisplay,
          row.property.totalUnits,
          row.property.landExtent || '—',
          row.roadSummary,
          row.densityLabel,
          row.baseRatePerSqFt,
          row.effectiveRatePerSqFt,
          `${row.overheadPct}%`,
          `${row.deltaVsMicroMarketPct > 0 ? '+' : ''}${row.deltaVsMicroMarketPct}%`,
          row.valuationBand,
          `${row.verifiedChecks}/${row.totalChecks}`,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sirinava_granular_intelligence.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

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
        <div className="h-[380px] rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (properties.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto my-8">
        <FileSearch className="w-9 h-9 text-slate-300 mx-auto mb-3" />
        <h2 className="font-display text-lg font-semibold text-slate-950 mb-1.5">
          No Portfolio Data for Granular Intelligence
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed mb-6">
          Publish property brochures, cost sheets, or Google Sheets imports in Admin Studio to unlock PriceIQ benchmarking, RERA filing audits, corridor supply analytics, and unit trace matrices.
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

  return (
    <div className="space-y-6">
      {/* Granular Intelligence Scope Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search project, RERA ID, builder..."
                className="w-full sm:w-64 h-9 pl-8 pr-3 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <select
              aria-label="Filter intelligence by city"
              value={selectedCity}
              onChange={(e) => {
                setSelectedCity(e.target.value);
                setSelectedLocality('all');
              }}
              className="h-9 px-3 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            >
              <option value="all">All Cities ({availableCities.length})</option>
              {availableCities.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter intelligence by micro-market locality"
              value={selectedLocality}
              onChange={(e) => setSelectedLocality(e.target.value)}
              className="h-9 px-3 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            >
              <option value="all">
                All Micro-Markets ({availableLocalities.length})
              </option>
              {availableLocalities.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter intelligence by possession stage"
              value={selectedPossession}
              onChange={(e) => setSelectedPossession(e.target.value)}
              className="h-9 px-3 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            >
              <option value="all">All Stages</option>
              {availablePossessions.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isScoped && (
              <button
                type="button"
                onClick={handleResetScope}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filters
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={sortedProjects.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
            role="group"
            aria-label="Filter granular intelligence by asset class"
          >
            <button
              type="button"
              onClick={() => setSelectedType('all')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedType === 'all'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              All Asset Classes
            </button>
            {availableTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setSelectedType(type)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedType === type
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {type}
              </button>
            ))}
          </div>

          <span className="font-mono-nums text-xs text-slate-500">
            {intelligence.totalProjects} projects · {intelligence.totalCorridors}{' '}
            corridors · {intelligence.totalUnits.toLocaleString()} sanctioned units
          </span>
        </div>
      </div>

      {intelligence.totalProjects === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <h2 className="font-display text-base font-semibold text-slate-950">
            No Developments Match Current Granular Scope
          </h2>
          <p className="text-xs text-slate-600 mt-1 mb-4">
            Adjust city, corridor, asset class, or RERA search criteria to inspect unit-level records.
          </p>
          <button
            type="button"
            onClick={handleResetScope}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
          >
            Reset Scope
          </button>
        </div>
      ) : (
        <>
          {/* 4-Column Granular KPI Summary Strip */}
          <section
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            aria-label="Granular intelligence KPI summary"
          >
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">PriceIQ Effective Avg</p>
              <p className="font-mono-nums text-2xl font-bold text-teal-800 mt-1.5">
                {formatCurrencyPerSqFt(
                  intelligence.avgEffectiveRatePerSqFt,
                  intelligence.primaryCurrency
                )}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                Headline Base:{' '}
                {formatCurrencyPerSqFt(
                  intelligence.avgBaseRatePerSqFt,
                  intelligence.primaryCurrency
                )}{' '}
                (+{intelligence.avgOverheadPct}% load)
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">RERA Filing Coverage</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-950 mt-1.5">
                {intelligence.reraRegisteredCount}/{intelligence.totalProjects}
                <span className="text-sm font-medium text-teal-700 ml-2">
                  ({intelligence.reraCoveragePct}%)
                </span>
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Registered RERA project dossiers
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Sanctioned Supply</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-950 mt-1.5">
                {intelligence.totalUnits > 0
                  ? intelligence.totalUnits.toLocaleString()
                  : intelligence.totalProjects}
                <span className="text-sm font-medium text-slate-500 ml-1.5">
                  {intelligence.totalUnits > 0 ? 'units' : 'projects'}
                </span>
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                Across {intelligence.totalCorridors} tracked micro-markets
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Orientation & Density</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-950 mt-1.5">
                {intelligence.eastNorthSharePct}%
                <span className="text-sm font-medium text-slate-500 ml-1.5">
                  East / North
                </span>
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono-nums">
                {intelligence.avgUnitsPerLift !== null
                  ? `Tower avg: ${intelligence.avgUnitsPerLift} units / lift`
                  : 'Plot, villa & tower inventory mix'}
              </p>
            </div>
          </section>

          {/* PriceIQ & Facing Analytics Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-950">
                    PriceIQ: Base Quote vs. All-Inclusive Effective Rate
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Revealing cost-sheet overhead spread (floor rise, PLC, clubhouse, parking & statutory charges)
                  </p>
                </div>
              </div>

              {priceIqChartData.length === 0 ? (
                <div className="h-[290px] flex items-center justify-center text-xs text-slate-500">
                  Insufficient cost sheet rate data to render PriceIQ comparison.
                </div>
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      data={priceIqChartData}
                      margin={{ top: 10, right: 12, left: 4, bottom: 26 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#E2E8F0"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: '#334155' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                        interval={0}
                        angle={priceIqChartData.length > 4 ? -15 : 0}
                        textAnchor={priceIqChartData.length > 4 ? 'end' : 'middle'}
                        height={priceIqChartData.length > 4 ? 52 : 32}
                      />
                      <YAxis
                        width={60}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) =>
                          formatCompactRate(Number(v), intelligence.primaryCurrency)
                        }
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        content={
                          <PriceIqChartTooltip
                            currency={intelligence.primaryCurrency}
                          />
                        }
                      />
                      <Legend
                        wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }}
                      />
                      <Bar
                        dataKey="baseRate"
                        name="Headline Base Rate"
                        fill="#94A3B8"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={26}
                        className="cursor-pointer"
                        onClick={(_bar, idx) => {
                          const pt = priceIqChartData[idx];
                          if (pt) onSelectProperty(pt.property);
                        }}
                      />
                      <Bar
                        dataKey="effectiveRate"
                        name="All-Inclusive Effective Rate"
                        fill="#0F766E"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={26}
                        className="cursor-pointer"
                        onClick={(_bar, idx) => {
                          const pt = priceIqChartData[idx];
                          if (pt) onSelectProperty(pt.property);
                        }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="mb-4">
                <h2 className="font-display text-base font-semibold text-slate-950">
                  Directional Facing & Plot Supply
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configuration count across East, North, West & South orientations
                </p>
              </div>

              {intelligence.facingDistribution.length === 0 ? (
                <div className="h-[290px] flex items-center justify-center text-xs text-slate-500">
                  No directional unit orientation records available.
                </div>
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      layout="vertical"
                      data={intelligence.facingDistribution}
                      margin={{ top: 6, right: 18, left: 6, bottom: 6 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#E2E8F0"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="facing"
                        width={86}
                        tick={{ fontSize: 11, fill: '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        content={
                          <FacingChartTooltip
                            currency={intelligence.primaryCurrency}
                          />
                        }
                      />
                      <Bar
                        dataKey="configCount"
                        name="Unit Plans"
                        fill="#0F766E"
                        radius={[0, 4, 4, 0]}
                        barSize={20}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Interactive Granular Ledger Tabs */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div
                className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start"
                role="tablist"
                aria-label="Granular intelligence ledgers"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeLedgerTab === 'projects'}
                  onClick={() => setActiveLedgerTab('projects')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeLedgerTab === 'projects'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  Unit Trace & PriceIQ ({sortedProjects.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeLedgerTab === 'corridors'}
                  onClick={() => setActiveLedgerTab('corridors')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeLedgerTab === 'corridors'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  Corridor Supply ({intelligence.corridors.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeLedgerTab === 'developers'}
                  onClick={() => setActiveLedgerTab('developers')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeLedgerTab === 'developers'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  Developer Track Record ({intelligence.developers.length})
                </button>
              </div>

              {activeLedgerTab === 'projects' && (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="granular-sort-select"
                    className="text-xs text-slate-500 whitespace-nowrap"
                  >
                    Sort Ledger
                  </label>
                  <select
                    id="granular-sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="h-8 px-2.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  >
                    <option value="effective_desc">Highest Effective Rate</option>
                    <option value="effective_asc">Lowest Effective Rate</option>
                    <option value="delta_asc">Best Value vs. Micro-Market</option>
                    <option value="units_desc">Largest Sanctioned Supply</option>
                    <option value="audit_desc">Most Verified Fields</option>
                  </select>
                </div>
              )}
            </div>

            {activeLedgerTab === 'projects' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-6 font-medium">Project & Builder</th>
                      <th className="py-2.5 px-4 font-medium">RERA & Verification</th>
                      <th className="py-2.5 px-4 font-medium">Density & Roads</th>
                      <th className="py-2.5 px-4 font-medium text-right">Base Rate</th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Effective Rate
                      </th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        vs. Micro-Market
                      </th>
                      <th className="py-2.5 px-6 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedProjects.map((row: PriceIqProjectRow) => {
                      const isExpanded = expandedProjectId === row.property.id;
                      const curr = row.property.currency || 'INR';
                      return (
                        <React.Fragment key={row.property.id}>
                          <tr className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-6">
                              <div className="font-semibold text-slate-950">
                                {row.property.title}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {row.property.developer} · {row.property.propertyType} ·{' '}
                                {row.property.locality}, {row.property.city}
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              <div className="flex items-center gap-1.5 font-mono-nums text-slate-900">
                                {row.reraRegistered ? (
                                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                ) : (
                                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                )}
                                <span className="truncate max-w-[175px]">
                                  {row.reraIdDisplay}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 font-mono-nums">
                                {row.verifiedChecks}/{row.totalChecks} dossier fields verified
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              <div className="font-mono-nums text-slate-800">
                                {row.densityLabel}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 font-mono-nums">
                                Roads: {row.roadSummary}
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                              {formatCurrencyPerSqFt(row.baseRatePerSqFt, curr)}
                            </td>

                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="font-mono-nums font-semibold text-teal-800">
                                {formatCurrencyPerSqFt(row.effectiveRatePerSqFt, curr)}
                              </div>
                              {row.overheadPct > 0 && (
                                <div className="text-[11px] font-mono-nums text-slate-500">
                                  +{row.overheadPct}% load
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div
                                className={`font-mono-nums font-semibold ${
                                  row.deltaVsMicroMarketPct <= -5
                                    ? 'text-teal-700'
                                    : row.deltaVsMicroMarketPct >= 5
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {row.deltaVsMicroMarketPct > 0 ? '+' : ''}
                                {row.deltaVsMicroMarketPct}%
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.valuationBand}
                              </div>
                            </td>

                            <td className="py-3 px-6 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedProjectId(
                                      isExpanded ? null : row.property.id
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-950"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                  Unit Trace
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSelectProperty(row.property)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
                                >
                                  Dossier
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/90">
                              <td colSpan={7} className="px-6 py-4">
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                                  {/* Left: Unit-by-Unit PriceIQ Breakdown */}
                                  <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
                                    <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                                      <span className="text-xs font-semibold text-slate-950">
                                        Unit Configuration Trace ({row.configRows.length})
                                      </span>
                                      <span className="text-[11px] font-mono-nums text-slate-500">
                                        Micro-Market Avg:{' '}
                                        {formatCurrencyPerSqFt(
                                          row.microMarketAvgRate,
                                          curr
                                        )}
                                      </span>
                                    </div>
                                    {row.configRows.length === 0 ? (
                                      <p className="p-4 text-xs text-slate-500">
                                        No configuration rows extracted yet.
                                      </p>
                                    ) : (
                                      <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                          <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                                            <tr>
                                              <th className="py-2 px-3 font-medium">
                                                Unit / Spec
                                              </th>
                                              <th className="py-2 px-3 font-medium">
                                                Facing
                                              </th>
                                              <th className="py-2 px-3 font-medium text-right">
                                                Size
                                              </th>
                                              <th className="py-2 px-3 font-medium text-right">
                                                Base / Sq.Ft.
                                              </th>
                                              <th className="py-2 px-3 font-medium text-right">
                                                Effective / Sq.Ft.
                                              </th>
                                              <th className="py-2 px-3 font-medium text-right">
                                                Load %
                                              </th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100">
                                            {row.configRows.map((cfg) => (
                                              <tr key={cfg.configId}>
                                                <td className="py-2 px-3 font-medium text-slate-900">
                                                  {cfg.label}
                                                  {cfg.villaType
                                                    ? ` · ${cfg.villaType}`
                                                    : ''}
                                                  {cfg.isCornerUnit ? ' · Corner' : ''}
                                                </td>
                                                <td className="py-2 px-3 text-slate-600">
                                                  {cfg.facing}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono-nums text-slate-700">
                                                  {cfg.plotSizeSqYards
                                                    ? `${cfg.plotSizeSqYards} Sq.Yds`
                                                    : `${cfg.areaSqFt.toLocaleString()} sq.ft.`}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono-nums text-slate-600">
                                                  {formatCurrencyPerSqFt(
                                                    cfg.baseRatePerSqFt,
                                                    curr
                                                  )}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono-nums font-semibold text-teal-800">
                                                  {formatCurrencyPerSqFt(
                                                    cfg.effectiveRatePerSqFt,
                                                    curr
                                                  )}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono-nums text-amber-700">
                                                  {cfg.overheadPct > 0
                                                    ? `+${cfg.overheadPct}%`
                                                    : '—'}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>

                                  {/* Right: 6-Point Regulatory & Sanction Audit */}
                                  <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                                    <p className="text-xs font-semibold text-slate-950">
                                      Regulatory & Technical Filing Audit
                                    </p>
                                    <div className="divide-y divide-slate-100">
                                      {row.complianceChecks.map((chk) => (
                                        <div
                                          key={chk.key}
                                          className="py-1.5 flex items-start justify-between gap-3 text-xs"
                                        >
                                          <div className="flex items-start gap-1.5 min-w-0">
                                            {chk.verified ? (
                                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                                            ) : (
                                              <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                            )}
                                            <span className="font-medium text-slate-800">
                                              {chk.label}
                                            </span>
                                          </div>
                                          <span className="font-mono-nums text-[11px] text-slate-600 text-right truncate max-w-[160px]">
                                            {chk.detail}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {activeLedgerTab === 'corridors' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-6 font-medium">Micro-Market Corridor</th>
                      <th className="py-2.5 px-4 font-medium">Asset Mix</th>
                      <th className="py-2.5 px-4 font-medium text-right">Projects</th>
                      <th className="py-2.5 px-4 font-medium text-right">Supply Units</th>
                      <th className="py-2.5 px-4 font-medium">Possession Pipeline</th>
                      <th className="py-2.5 px-4 font-medium text-right">RERA %</th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Avg Effective Rate
                      </th>
                      <th className="py-2.5 px-4 font-medium">Dominant Facing</th>
                      <th className="py-2.5 px-6 font-medium text-right">Explore</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {intelligence.corridors.map((c: CorridorSupplyRow) => (
                      <tr
                        key={c.key}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-6">
                          <div className="font-semibold text-slate-950 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            {c.locality}
                          </div>
                          <div className="text-[11px] text-slate-500 pl-5">
                            {c.city}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {c.assetMix.join(' / ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums text-slate-800">
                          {c.projectCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums font-medium text-slate-900">
                          {c.totalUnits > 0 ? c.totalUnits.toLocaleString() : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono-nums text-slate-600 whitespace-nowrap">
                          {c.readyCount} Ready · {c.underConstructionCount} UC ·{' '}
                          {c.newLaunchCount} Launch
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums text-slate-800">
                          {c.reraPct}% ({c.reraCount}/{c.projectCount})
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="font-mono-nums font-semibold text-teal-800">
                            {formatCurrencyPerSqFt(c.avgEffectiveRate, c.currency)}
                          </div>
                          {c.avgOverheadPct > 0 && (
                            <div className="text-[11px] font-mono-nums text-slate-500">
                              +{c.avgOverheadPct}% add-on
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {c.dominantFacing}
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onExploreMarketSlice({
                                city: c.city,
                                locality: c.locality,
                                propertyType:
                                  selectedType !== 'all' ? selectedType : undefined,
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
                          >
                            Filter Grid
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeLedgerTab === 'developers' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-6 font-medium">Developer / Promoter</th>
                      <th className="py-2.5 px-4 font-medium">Active Cities</th>
                      <th className="py-2.5 px-4 font-medium">Asset Classes</th>
                      <th className="py-2.5 px-4 font-medium text-right">Projects</th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Total Sanctioned Units
                      </th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        RERA Filings
                      </th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Avg Effective Rate
                      </th>
                      <th className="py-2.5 px-6 font-medium text-right">
                        Flagship Dossier
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {intelligence.developers.map((dev: DeveloperFootprintRow) => (
                      <tr
                        key={dev.developer}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-6 font-semibold text-slate-950">
                          {dev.developer}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          {dev.cities.join(', ')}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {dev.assetTypes.join(' / ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums text-slate-800">
                          {dev.projectCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums font-medium text-slate-900">
                          {dev.totalUnits > 0 ? dev.totalUnits.toLocaleString() : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums text-slate-800">
                          {dev.reraCount}/{dev.projectCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-nums font-semibold text-teal-800 whitespace-nowrap">
                          {formatCurrencyPerSqFt(dev.avgEffectiveRate, dev.currency)}
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectProperty(dev.leadProperty)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
                          >
                            {dev.leadProperty.title}
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
