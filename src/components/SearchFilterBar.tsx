import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellPlus,
  Building2,
  ChevronDown,
  ChevronUp,
  History,
  Home,
  IndianRupee,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PropertyRecord,
  RecentSearchRecord,
  SearchFilterState,
  sanitizePaymentPlansList,
} from '../types/property';
import {
  buildSearchSignature,
  formatRecentSearchSummary,
  formatRelativeTime,
} from '../utils/recentSearches';
import { looksLikeNaturalLanguageQuery } from '../utils/hybridSearch';
import { scoreFuzzyQueryAgainstText } from '../utils/fuzzySearch';
import { HYBRID_SEARCH_EXAMPLES } from './HybridMatchPanel';
import { IdealHomeAiSearchCard } from './IdealHomeAiSearchCard';

export type ExplorerViewMode = 'areas' | 'split' | 'grid' | 'map';

interface SearchFilterBarProps {
  filters: SearchFilterState;
  onChange: (next: SearchFilterState) => void;
  onReset: () => void;
  availableCities: string[];
  properties?: PropertyRecord[];
  resultCount: number;
  onPlaceJump?: (coords: { lat: number; lng: number; label: string }) => void;
  onSelectProject?: (property: PropertyRecord) => void;
  recentSearches: RecentSearchRecord[];
  onApplyRecentSearch: (entry: RecentSearchRecord) => void;
  onDeleteRecentSearch: (searchId: string) => void;
  onClearRecentSearches: () => void;
  onCommitSearch?: (filters: SearchFilterState) => void;
  onOpenCreateAlert?: () => void;
  onRunHybridSearch?: (query: string) => void;
  onOpenAskAi?: (initialQuery?: string) => void;
  hybridSearchLoading?: boolean;
  isHybridMatchActive?: boolean;
  onClearHybridSearch?: () => void;
  compact?: boolean;
}

const BHK_CHOICES = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5+ BHK'];
const RESIDENTIAL_TYPES: Array<{ value: string; label: string }> = [
  { value: 'Apartment', label: 'Flat / Apartment' },
  { value: 'Villa', label: 'House / Villa' },
  { value: 'Penthouse', label: 'Penthouse' },
  { value: 'Plot', label: 'Plot' },
];
const COMMERCIAL_TYPES: Array<{ value: string; label: string }> = [
  { value: 'Mixed-Use', label: 'Commercial / Mixed-Use' },
];
const BUDGET_STEPS: Array<{ value: number; label: string }> = [
  { value: 4000000, label: '₹40 L' },
  { value: 6000000, label: '₹60 L' },
  { value: 7500000, label: '₹75 L' },
  { value: 10000000, label: '₹1 Cr' },
  { value: 12500000, label: '₹1.25 Cr' },
  { value: 15000000, label: '₹1.5 Cr' },
  { value: 20000000, label: '₹2 Cr' },
  { value: 25000000, label: '₹2.5 Cr' },
  { value: 30000000, label: '₹3 Cr' },
  { value: 50000000, label: '₹5 Cr' },
  { value: 100000000, label: '₹10 Cr' },
];
const BUDGET_PRESETS: Array<{
  label: string;
  min: number | null;
  max: number | null;
}> = [
  { label: 'Under ₹75 L', min: null, max: 7500000 },
  { label: '₹75 L – ₹1.5 Cr', min: 7500000, max: 15000000 },
  { label: '₹1.5 – ₹3 Cr', min: 15000000, max: 30000000 },
  { label: '₹3 – ₹5 Cr', min: 30000000, max: 50000000 },
  { label: '₹5 Cr+', min: 50000000, max: null },
];
const SHOW_RECENT_AND_ALERT_TOOLBAR_ACTIONS = false;

type ToolbarPopover = 'property' | 'budget' | 'payment' | 'more' | 'recent' | null;

function formatCompactBudgetInr(value: number): string {
  if (value >= 10000000) {
    const cr = value / 10000000;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/\.?0+$/, '')} Cr`;
  }
  const l = Math.round(value / 100000);
  return `₹${l} L`;
}

export const SearchFilterBar: React.FC<SearchFilterBarProps> = ({
  filters,
  onChange,
  onReset,
  availableCities,
  properties = [],
  resultCount,
  onPlaceJump,
  onSelectProject,
  recentSearches,
  onApplyRecentSearch,
  onDeleteRecentSearch,
  onClearRecentSearches,
  onCommitSearch,
  onOpenCreateAlert,
  onRunHybridSearch,
  onOpenAskAi,
  hybridSearchLoading = false,
  isHybridMatchActive = false,
  onClearHybridSearch,
  compact = false,
}) => {
  const [activePopover, setActivePopover] = useState<ToolbarPopover>(null);
  const [showResidentialSection, setShowResidentialSection] = useState(true);
  const [showCommercialSection, setShowCommercialSection] = useState(true);
  const [showAiComposer, setShowAiComposer] = useState(false);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);
  const filterGroupRef = useRef<HTMLDivElement | null>(null);
  const recentMenuRef = useRef<HTMLDivElement | null>(null);

  const dbSuggestions = useMemo(() => {
    const q = filters.query.trim();
    if (!q) {
      return {
        projects: [] as PropertyRecord[],
        localities: [] as Array<{
          locality: string;
          city: string;
          count: number;
          lat?: number;
          lng?: number;
        }>,
        developers: [] as Array<{ developer: string; count: number }>,
      };
    }

    const projects = properties
      .map((p) => {
        const hay = `${p.title} ${p.locality} ${p.developer} ${p.reraId || ''}`;
        return { prop: p, score: scoreFuzzyQueryAgainstText(q, hay) };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((item) => item.prop);

    const locMap = new Map<
      string,
      {
        locality: string;
        city: string;
        count: number;
        latSum: number;
        lngSum: number;
        coordCount: number;
        score: number;
      }
    >();
    const devMap = new Map<string, { developer: string; count: number; score: number }>();

    for (const p of properties) {
      const loc = (p.locality || '').trim();
      const locScore = loc ? scoreFuzzyQueryAgainstText(q, loc) : 0;
      if (loc && locScore > 0) {
        const key = `${loc.toLowerCase()}::${(p.city || '').toLowerCase()}`;
        const existing = locMap.get(key) || {
          locality: loc,
          city: p.city || '',
          count: 0,
          latSum: 0,
          lngSum: 0,
          coordCount: 0,
          score: locScore,
        };
        existing.count += 1;
        existing.score = Math.max(existing.score, locScore);
        if (
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lng) &&
          (p.lat !== 0 || p.lng !== 0)
        ) {
          existing.latSum += p.lat;
          existing.lngSum += p.lng;
          existing.coordCount += 1;
        }
        locMap.set(key, existing);
      }

      const dev = (p.developer || '').trim();
      const devScore = dev ? scoreFuzzyQueryAgainstText(q, dev) : 0;
      if (dev && devScore > 0) {
        const dKey = dev.toLowerCase();
        const existingDev = devMap.get(dKey) || {
          developer: dev,
          count: 0,
          score: devScore,
        };
        existingDev.count += 1;
        existingDev.score = Math.max(existingDev.score, devScore);
        devMap.set(dKey, existingDev);
      }
    }

    const localities = Array.from(locMap.values())
      .sort((a, b) => b.score - a.score || b.count - a.count)
      .slice(0, 3)
      .map((entry) => ({
        locality: entry.locality,
        city: entry.city,
        count: entry.count,
        lat: entry.coordCount > 0 ? entry.latSum / entry.coordCount : undefined,
        lng: entry.coordCount > 0 ? entry.lngSum / entry.coordCount : undefined,
      }));

    const developers = Array.from(devMap.values())
      .sort((a, b) => b.score - a.score || b.count - a.count)
      .slice(0, 2)
      .map(({ developer, count }) => ({ developer, count }));

    return { projects, localities, developers };
  }, [filters.query, properties]);

  const hasDbSuggestions =
    dbSuggestions.projects.length > 0 ||
    dbSuggestions.localities.length > 0 ||
    dbSuggestions.developers.length > 0;

  const currentSignature = useMemo(() => buildSearchSignature(filters), [filters]);

  useEffect(() => {
    if (!activePopover) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const insideFilterGroup = filterGroupRef.current?.contains(target) ?? false;
      const insideRecent = recentMenuRef.current?.contains(target) ?? false;
      if (!insideFilterGroup && !insideRecent) {
        setActivePopover(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActivePopover(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [activePopover]);

  const toggleBhk = (bhk: string) => {
    const exists = filters.bhk.includes(bhk);
    const nextBhk = exists
      ? filters.bhk.filter((item) => item !== bhk)
      : [...filters.bhk, bhk];
    onChange({ ...filters, bhk: nextBhk });
  };

  const togglePropertyType = (type: string) => {
    onChange({
      ...filters,
      propertyType: filters.propertyType === type ? 'all' : type,
    });
  };

  const handleSelectDbLocality = (item: {
    locality: string;
    city: string;
    lat?: number;
    lng?: number;
  }) => {
    if (isHybridMatchActive) onClearHybridSearch?.();
    if (item.lat !== undefined && item.lng !== undefined && onPlaceJump) {
      onPlaceJump({ lat: item.lat, lng: item.lng, label: item.locality });
    }
    const nextFilters = {
      ...filters,
      query: item.locality,
      city: item.city || filters.city,
    };
    onChange(nextFilters);
    onCommitSearch?.(nextFilters);
    setShowPlaceDropdown(false);
  };

  const handleSelectDbDeveloper = (developer: string) => {
    if (isHybridMatchActive) onClearHybridSearch?.();
    const nextFilters = { ...filters, query: developer };
    onChange(nextFilters);
    onCommitSearch?.(nextFilters);
    setShowPlaceDropdown(false);
  };

  const handleSelectDbProject = (prop: PropertyRecord) => {
    if (isHybridMatchActive) onClearHybridSearch?.();
    if (
      Number.isFinite(prop.lat) &&
      Number.isFinite(prop.lng) &&
      (prop.lat !== 0 || prop.lng !== 0) &&
      onPlaceJump
    ) {
      onPlaceJump({
        lat: prop.lat,
        lng: prop.lng,
        label: prop.title,
      });
    }
    const nextFilters = { ...filters, query: prop.title };
    onChange(nextFilters);
    onCommitSearch?.(nextFilters);
    setShowPlaceDropdown(false);
    onSelectProject?.(prop);
  };

  const handleApplyEntry = (entry: RecentSearchRecord) => {
    onApplyRecentSearch(entry);
    setActivePopover(null);
    setShowPlaceDropdown(false);
  };

  const selectedPaymentPlans = useMemo(
    () =>
      sanitizePaymentPlansList(
        Array.isArray(filters.paymentPlans) && filters.paymentPlans.length > 0
          ? filters.paymentPlans
          : filters.paymentPlan && filters.paymentPlan !== 'all'
            ? [filters.paymentPlan]
            : []
      ),
    [filters.paymentPlans, filters.paymentPlan]
  );

  const togglePaymentPlan = (plan: PaymentPlanOption) => {
    const exists = selectedPaymentPlans.includes(plan);
    const nextPlans = exists
      ? selectedPaymentPlans.filter((item) => item !== plan)
      : [...selectedPaymentPlans, plan];
    onChange({
      ...filters,
      paymentPlans: nextPlans,
      paymentPlan: 'all',
    });
  };

  const propertyTriggerLabel = useMemo(() => {
    const typeLabel =
      filters.propertyType === 'all'
        ? ''
        : filters.propertyType === 'Apartment'
          ? 'Flat'
          : filters.propertyType;
    const bhkCount = filters.bhk.length;
    if (typeLabel && bhkCount > 0) {
      return `${typeLabel} +${bhkCount}`;
    }
    if (typeLabel) {
      return typeLabel;
    }
    if (bhkCount === 1) {
      return filters.bhk[0];
    }
    if (bhkCount > 1) {
      return `${filters.bhk[0]} +${bhkCount - 1}`;
    }
    return 'Property';
  }, [filters.propertyType, filters.bhk]);

  const hasPropertySelection =
    filters.propertyType !== 'all' || filters.bhk.length > 0;

  const budgetTriggerLabel = useMemo(() => {
    if (filters.minPrice !== null && filters.maxPrice !== null) {
      return `${formatCompactBudgetInr(filters.minPrice)}–${formatCompactBudgetInr(filters.maxPrice)}`;
    }
    if (filters.maxPrice !== null) {
      return `≤ ${formatCompactBudgetInr(filters.maxPrice)}`;
    }
    if (filters.minPrice !== null) {
      return `${formatCompactBudgetInr(filters.minPrice)}+`;
    }
    return 'Budget';
  }, [filters.minPrice, filters.maxPrice]);

  const hasBudgetSelection =
    filters.minPrice !== null || filters.maxPrice !== null;

  const moreFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.possessionStatus !== 'all') count += 1;
    if (filters.minArea !== null || filters.maxArea !== null) count += 1;
    return count;
  }, [filters.possessionStatus, filters.minArea, filters.maxArea]);

  const hasActiveFilters =
    filters.query.trim() !== '' ||
    filters.city !== 'all' ||
    hasPropertySelection ||
    hasBudgetSelection ||
    selectedPaymentPlans.length > 0 ||
    moreFiltersCount > 0 ||
    filters.sortBy !== 'newest' ||
    isHybridMatchActive;

  const showInputRecentList =
    showPlaceDropdown &&
    filters.query.trim() === '' &&
    (recentSearches.length > 0 || Boolean(onRunHybridSearch) || Boolean(onOpenAskAi));

  const showInDbAutocomplete =
    showPlaceDropdown &&
    filters.query.trim() !== '' &&
    (hasDbSuggestions || Boolean(onRunHybridSearch) || Boolean(onOpenAskAi));

  return (
    <div className="z-20 shrink-0">
      <section className="bg-white/95 backdrop-blur-sm border-b border-slate-200/85">
        <div
          className={`${
            compact ? 'w-full px-4 sm:px-5 py-2.5' : 'max-w-[1440px] mx-auto px-5 py-3'
          } space-y-2`}
        >
          {/* Single-Line Primary Search & Filter Toolbar */}
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
          {/* Unified Search Capsule: City Selector + Search Input + Integrated AI Search */}
          <div className="relative flex-1 min-w-[275px] h-10 bg-slate-50/90 hover:bg-white focus-within:bg-white border border-slate-200/90 focus-within:border-teal-700 focus-within:ring-2 focus-within:ring-teal-700/10 rounded-xl flex items-center transition-all">
            {availableCities.length > 0 && (
              <div className="relative flex items-center h-full shrink-0">
                <MapPin className="w-3.5 h-3.5 text-teal-700 ml-3 shrink-0 pointer-events-none" />
                <select
                  aria-label="City"
                  value={filters.city}
                  onChange={(e) => onChange({ ...filters, city: e.target.value })}
                  className="appearance-none bg-transparent h-full pl-1.5 pr-6 text-[13px] font-semibold text-slate-800 focus:outline-none cursor-pointer max-w-[118px] truncate"
                >
                  <option value="all">All Cities</option>
                  {availableCities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <span className="h-5 w-px bg-slate-200/90 ml-0.5 shrink-0" aria-hidden="true" />
              </div>
            )}

            <div className="relative flex-1 min-w-0 h-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filters.query}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                autoComplete="off"
                onFocus={() => {
                  setShowPlaceDropdown(true);
                  setActivePopover(null);
                }}
                onBlur={() => setTimeout(() => setShowPlaceDropdown(false), 180)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setShowPlaceDropdown(false);
                    if (
                      onRunHybridSearch &&
                      looksLikeNaturalLanguageQuery(filters.query)
                    ) {
                      onRunHybridSearch(filters.query);
                    } else {
                      onCommitSearch?.(filters);
                    }
                  } else if (e.key === 'Escape') {
                    setShowPlaceDropdown(false);
                  }
                }}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  if (isHybridMatchActive && !nextVal.trim()) {
                    onClearHybridSearch?.();
                  }
                  onChange({ ...filters, query: nextVal });
                  setShowPlaceDropdown(true);
                }}
                placeholder="Search locality, project, RERA..."
                className="w-full h-full pl-9 pr-8 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              {filters.query && (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => {
                    onChange({ ...filters, query: '' });
                    if (isHybridMatchActive) {
                      onClearHybridSearch?.();
                    }
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {showInDbAutocomplete && (
                <div className="absolute left-0 right-0 top-11 z-30 bg-white border border-slate-200/90 rounded-xl shadow-lg overflow-hidden max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {dbSuggestions.localities.map((loc) => (
                    <button
                      key={`loc-${loc.locality}-${loc.city}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectDbLocality(loc);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2.5"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="font-medium text-slate-900 truncate">
                          {loc.locality}
                        </span>
                        {loc.city && (
                          <span className="text-slate-500 truncate">{loc.city}</span>
                        )}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        {loc.count} {loc.count === 1 ? 'project' : 'projects'}
                      </span>
                    </button>
                  ))}

                  {dbSuggestions.projects.map((prop) => (
                    <button
                      key={`proj-${prop.id}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectDbProject(prop);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2.5"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="font-medium text-slate-900 truncate">
                          {prop.title}
                        </span>
                        <span className="text-slate-500 truncate">
                          {prop.locality}, {prop.city}
                        </span>
                      </span>
                      <span className="text-[11px] font-semibold text-teal-800 tabular-nums shrink-0">
                        {prop.priceDisplay}
                      </span>
                    </button>
                  ))}

                  {dbSuggestions.developers.map((dev) => (
                    <button
                      key={`dev-${dev.developer}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectDbDeveloper(dev.developer);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2.5"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-medium text-slate-900 truncate">
                          {dev.developer}
                        </span>
                        <span className="text-slate-500 shrink-0">Developer</span>
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        {dev.count} {dev.count === 1 ? 'project' : 'projects'}
                      </span>
                    </button>
                  ))}

                  {onOpenAskAi && filters.query.trim().length >= 2 && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setShowPlaceDropdown(false);
                        onOpenAskAi(filters.query.trim());
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-teal-900 bg-teal-50/80 hover:bg-teal-100/80 flex items-center gap-2 font-semibold"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">
                        Ask AI about &ldquo;{filters.query.trim()}&rdquo;
                      </span>
                    </button>
                  )}

                  {onRunHybridSearch && filters.query.trim().length >= 2 && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setShowPlaceDropdown(false);
                        onRunHybridSearch(filters.query);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-slate-700 bg-slate-50/70 hover:bg-slate-100 flex items-center gap-2 font-medium"
                    >
                      <Search className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">
                        Filter Explorer with AI for &ldquo;{filters.query.trim()}&rdquo;
                      </span>
                    </button>
                  )}
                </div>
              )}

              {showInputRecentList && (
                <div className="absolute left-0 right-0 top-11 z-30 bg-white border border-slate-200/90 rounded-xl shadow-lg overflow-hidden">
                  {(onOpenAskAi || onRunHybridSearch) && (
                    <div className="border-b border-slate-100">
                      <div className="px-3.5 py-2 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                          <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                          Ask AI (Verified Property Database)
                        </span>
                        {onOpenAskAi && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setShowPlaceDropdown(false);
                              onOpenAskAi('');
                            }}
                            className="text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
                          >
                            Open Chat →
                          </button>
                        )}
                      </div>
                      <ul className="divide-y divide-slate-100">
                        {HYBRID_SEARCH_EXAMPLES.map((example) => (
                          <li key={example}>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setShowPlaceDropdown(false);
                                if (onOpenAskAi) {
                                  onOpenAskAi(example);
                                } else {
                                  onRunHybridSearch?.(example);
                                }
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-teal-50/50 hover:text-teal-900 flex items-center gap-2 transition-colors"
                            >
                              <Sparkles className="w-3 h-3 text-teal-600 shrink-0" />
                              <span className="truncate">{example}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {recentSearches.length > 0 && (
                    <>
                      <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                        <span className="text-xs font-medium text-slate-600">
                          Recent Searches
                        </span>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onClearRecentSearches();
                          }}
                          className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
                        >
                          Clear all
                        </button>
                      </div>
                      <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                        {recentSearches.map((entry) => {
                          const summary = formatRecentSearchSummary(entry.filters);
                          const metaItems = [
                            ...summary.details,
                            `${entry.resultCount} ${entry.resultCount === 1 ? 'result' : 'results'}`,
                            formatRelativeTime(entry.searchedAtMs),
                          ];
                          const isCurrent = entry.signature === currentSignature;
                          return (
                            <li key={entry.id} className="flex items-center hover:bg-slate-50">
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleApplyEntry(entry);
                                }}
                                className="flex-1 min-w-0 px-3.5 py-2.5 text-left flex items-start gap-2.5"
                              >
                                <History className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs font-medium text-slate-900 truncate">
                                    {summary.title}
                                    {isCurrent && (
                                      <span className="ml-2 text-teal-700 font-normal">
                                        · Active
                                      </span>
                                    )}
                                  </span>
                                  <span className="block text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                                    {metaItems.join(' · ')}
                                  </span>
                                </span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${summary.title} from recent searches`}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  onDeleteRecentSearch(entry.id);
                                }}
                                className="p-2 mr-1.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </div>

            {(onOpenAskAi || onRunHybridSearch) && (
              <button
                type="button"
                disabled={hybridSearchLoading}
                onClick={() => {
                  const trimmed = filters.query.trim();
                  if (onOpenAskAi) {
                    onOpenAskAi(trimmed);
                  } else if (trimmed && looksLikeNaturalLanguageQuery(trimmed) && !showAiComposer) {
                    onRunHybridSearch?.(trimmed);
                  } else {
                    setShowAiComposer((v) => !v);
                  }
                }}
                title="Ask AI — Conversational real estate search grounded in verified projects"
                className={`mr-1 h-8 px-2.5 xl:px-3 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  showAiComposer || isHybridMatchActive
                    ? 'bg-teal-700 text-white hover:bg-teal-800 shadow-2xs'
                    : 'bg-teal-50 text-teal-800 border border-teal-200/80 hover:bg-teal-100'
                }`}
              >
                {hybridSearchLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>Ask AI</span>
              </button>
            )}
          </div>

          {/* Unified Quick-Filter Bar: Property & BHK | Budget | Payment Plan | More */}
          <div
            ref={filterGroupRef}
            className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 lg:gap-0 lg:h-10 lg:bg-white lg:border lg:border-slate-200/90 lg:rounded-xl lg:shadow-2xs shrink-0"
          >
            {/* 1. Property Type & BHK Popover */}
            <div className="relative flex items-center">
              <button
                type="button"
                aria-expanded={activePopover === 'property'}
                aria-haspopup="dialog"
                onClick={() =>
                  setActivePopover((prev) => (prev === 'property' ? null : 'property'))
                }
                className={`h-10 lg:h-[38px] px-3 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap rounded-xl border lg:rounded-none lg:rounded-l-[11px] lg:border-0 cursor-pointer ${
                  activePopover === 'property' || hasPropertySelection
                    ? 'border-teal-700 bg-teal-50/90 text-teal-900 font-semibold'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50/90'
                }`}
              >
                <Home className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span className="max-w-[110px] truncate">{propertyTriggerLabel}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 shrink-0 ${
                    activePopover === 'property' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {activePopover === 'property' && (
                <div
                  role="dialog"
                  aria-label="Property Type and BHK Configuration"
                  className="absolute left-0 top-11 z-40 w-[320px] sm:w-[390px] bg-white border border-slate-200/90 rounded-2xl shadow-xl p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="font-display text-sm font-semibold text-slate-900">
                      Property Type &amp; Configuration
                    </span>
                    {hasPropertySelection && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ ...filters, propertyType: 'all', bhk: [] })
                        }
                        className="text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {/* Residential Section */}
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowResidentialSection((v) => !v)}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-800 hover:text-slate-950"
                    >
                      <span>Residential</span>
                      {showResidentialSection ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </button>

                    {showResidentialSection && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {RESIDENTIAL_TYPES.map((item) => {
                            const active = filters.propertyType === item.value;
                            return (
                              <button
                                key={item.value}
                                type="button"
                                onClick={() => togglePropertyType(item.value)}
                                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                                  active
                                    ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-700 font-medium hover:border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {BHK_CHOICES.map((bhk) => {
                            const active = filters.bhk.includes(bhk);
                            return (
                              <button
                                key={bhk}
                                type="button"
                                onClick={() => toggleBhk(bhk)}
                                className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                                  active
                                    ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-700 font-medium hover:border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                {bhk}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Commercial / Mixed-Use Section */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowCommercialSection((v) => !v)}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-800 hover:text-slate-950"
                    >
                      <span>Commercial &amp; Mixed-Use</span>
                      {showCommercialSection ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </button>

                    {showCommercialSection && (
                      <div className="flex flex-wrap gap-1.5">
                        {COMMERCIAL_TYPES.map((item) => {
                          const active = filters.propertyType === item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              onClick={() => togglePropertyType(item.value)}
                              className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                                active
                                  ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-700 font-medium hover:border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="hidden lg:block w-px h-5 bg-slate-200/80 shrink-0" aria-hidden="true" />

            {/* 2. Budget Popover */}
            <div className="relative flex items-center">
              <button
                type="button"
                aria-expanded={activePopover === 'budget'}
                aria-haspopup="dialog"
                onClick={() =>
                  setActivePopover((prev) => (prev === 'budget' ? null : 'budget'))
                }
                className={`h-10 lg:h-[38px] px-3 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap rounded-xl border lg:rounded-none lg:border-0 cursor-pointer ${
                  activePopover === 'budget' || hasBudgetSelection
                    ? 'border-teal-700 bg-teal-50/90 text-teal-900 font-semibold'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50/90'
                }`}
              >
                <IndianRupee className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span className="max-w-[115px] truncate tabular-nums">
                  {budgetTriggerLabel}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 shrink-0 ${
                    activePopover === 'budget' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {activePopover === 'budget' && (
                <div
                  role="dialog"
                  aria-label="Budget Range"
                  className="absolute left-0 sm:left-auto sm:right-0 lg:left-0 lg:right-auto top-11 z-40 w-[300px] sm:w-[340px] bg-white border border-slate-200/90 rounded-2xl shadow-xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="font-display text-sm font-semibold text-slate-900">
                      Budget Range
                    </span>
                    {hasBudgetSelection && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ ...filters, minPrice: null, maxPrice: null })
                        }
                        className="text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Min Budget
                      </label>
                      <select
                        aria-label="Minimum Budget"
                        value={filters.minPrice ?? ''}
                        onChange={(e) => {
                          const nextMin = e.target.value ? Number(e.target.value) : null;
                          const nextMax =
                            nextMin !== null &&
                            filters.maxPrice !== null &&
                            filters.maxPrice < nextMin
                              ? null
                              : filters.maxPrice;
                          onChange({
                            ...filters,
                            minPrice: nextMin,
                            maxPrice: nextMax,
                          });
                        }}
                        className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700 cursor-pointer"
                      >
                        <option value="">No Min</option>
                        {BUDGET_STEPS.map((step) => (
                          <option key={`min-${step.value}`} value={step.value}>
                            {step.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Max Budget
                      </label>
                      <select
                        aria-label="Maximum Budget"
                        value={filters.maxPrice ?? ''}
                        onChange={(e) => {
                          const nextMax = e.target.value ? Number(e.target.value) : null;
                          const nextMin =
                            nextMax !== null &&
                            filters.minPrice !== null &&
                            filters.minPrice > nextMax
                              ? null
                              : filters.minPrice;
                          onChange({
                            ...filters,
                            minPrice: nextMin,
                            maxPrice: nextMax,
                          });
                        }}
                        className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700 cursor-pointer"
                      >
                        <option value="">No Max</option>
                        {BUDGET_STEPS.map((step) => (
                          <option key={`max-${step.value}`} value={step.value}>
                            {step.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Quick Select
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {BUDGET_PRESETS.map((preset) => {
                        const active =
                          filters.minPrice === preset.min &&
                          filters.maxPrice === preset.max;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              onChange({
                                ...filters,
                                minPrice: active ? null : preset.min,
                                maxPrice: active ? null : preset.max,
                              })
                            }
                            className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                              active
                                ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 font-medium hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <span className="hidden lg:block w-px h-5 bg-slate-200/80 shrink-0" aria-hidden="true" />

            {/* 3. Expandable Payment Plan Popover */}
            <div className="relative flex items-center">
              <button
                type="button"
                aria-expanded={activePopover === 'payment'}
                aria-haspopup="dialog"
                onClick={() =>
                  setActivePopover((prev) => (prev === 'payment' ? null : 'payment'))
                }
                className={`h-10 lg:h-[38px] px-3 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap rounded-xl border lg:rounded-none lg:border-0 cursor-pointer ${
                  activePopover === 'payment' || selectedPaymentPlans.length > 0
                    ? 'border-teal-700 bg-teal-50/90 text-teal-900 font-semibold'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50/90'
                }`}
              >
                <Wallet className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>
                  Payment<span className="hidden xl:inline"> Plan</span>
                </span>
                {selectedPaymentPlans.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 text-white text-[10px] font-bold tabular-nums">
                    {selectedPaymentPlans.length}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 shrink-0 ${
                    activePopover === 'payment' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {activePopover === 'payment' && (
                <div
                  role="dialog"
                  aria-label="Payment Plan Options"
                  className="absolute left-0 sm:right-0 sm:left-auto top-11 z-40 w-[290px] sm:w-[320px] bg-white border border-slate-200/90 rounded-2xl shadow-xl p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="font-display text-sm font-semibold text-slate-900">
                      Select Payment Plans
                    </span>
                    {selectedPaymentPlans.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...filters,
                            paymentPlans: [],
                            paymentPlan: 'all',
                          })
                        }
                        className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                      >
                        Clear ({selectedPaymentPlans.length})
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_PLAN_OPTIONS.map((plan) => {
                      const checked = selectedPaymentPlans.includes(plan);
                      return (
                        <label
                          key={plan}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border cursor-pointer select-none text-xs font-medium transition-colors whitespace-nowrap ${
                            checked
                              ? 'border-teal-700 bg-teal-50/70 text-teal-900'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePaymentPlan(plan)}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer accent-teal-700 shrink-0"
                          />
                          <span className="truncate">{plan}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <span className="hidden lg:block w-px h-5 bg-slate-200/80 shrink-0" aria-hidden="true" />

            {/* 4. More Filters Popover (Possession Status & Floor Area) */}
            <div className="relative flex items-center">
              <button
                type="button"
                aria-expanded={activePopover === 'more'}
                aria-haspopup="dialog"
                onClick={() =>
                  setActivePopover((prev) => (prev === 'more' ? null : 'more'))
                }
                className={`h-10 lg:h-[38px] px-3 text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap rounded-xl border lg:rounded-none lg:rounded-r-[11px] lg:border-0 cursor-pointer ${
                  activePopover === 'more' || moreFiltersCount > 0
                    ? 'border-teal-700 bg-teal-50/90 text-teal-900 font-semibold'
                    : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50/90'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>More</span>
                {moreFiltersCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 text-white text-[10px] font-bold tabular-nums">
                    {moreFiltersCount}
                  </span>
                )}
              </button>

              {activePopover === 'more' && (
                <div
                  role="dialog"
                  aria-label="Additional Property Filters"
                  className="absolute right-0 top-11 z-40 w-[290px] sm:w-[320px] bg-white border border-slate-200/90 rounded-2xl shadow-xl p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="font-display text-sm font-semibold text-slate-900">
                      Possession &amp; Size
                    </span>
                    {moreFiltersCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...filters,
                            possessionStatus: 'all',
                            minArea: null,
                            maxArea: null,
                          })
                        }
                        className="text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500">
                      Possession Status
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { value: 'all', label: 'Any' },
                        { value: 'Ready to Move', label: 'Ready to Move' },
                        { value: 'Under Construction', label: 'Under Construction' },
                        { value: 'New Launch', label: 'New Launch' },
                      ].map((opt) => {
                        const active = filters.possessionStatus === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              onChange({ ...filters, possessionStatus: opt.value })
                            }
                            className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                              active
                                ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 font-medium hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500">
                      Floor Area (sq.ft.)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={filters.minArea ?? ''}
                        onChange={(e) =>
                          onChange({
                            ...filters,
                            minArea: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        placeholder="Min sq.ft."
                        className="w-full h-9 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                      />
                      <span className="text-xs text-slate-400">–</span>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={filters.maxArea ?? ''}
                        onChange={(e) =>
                          onChange({
                            ...filters,
                            maxArea: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        placeholder="Max sq.ft."
                        className="w-full h-9 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                      />
                    </div>
                  </div>

                  {SHOW_RECENT_AND_ALERT_TOOLBAR_ACTIONS && onOpenCreateAlert && (
                    <button
                      type="button"
                      onClick={onOpenCreateAlert}
                      className="w-full h-8 px-3 text-xs font-medium rounded-lg border border-teal-700 bg-teal-50 text-teal-800 inline-flex items-center justify-center gap-1.5"
                    >
                      <BellPlus className="w-3.5 h-3.5" />
                      Set Alert
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Recent Searches & Price Alert quick actions (temporarily hidden) */}
          {SHOW_RECENT_AND_ALERT_TOOLBAR_ACTIONS && (
            <div className="hidden xl:flex items-center gap-1.5 shrink-0">
              <div className="relative" ref={recentMenuRef}>
                <button
                  type="button"
                  aria-expanded={activePopover === 'recent'}
                  aria-haspopup="dialog"
                  onClick={() =>
                    setActivePopover((prev) => (prev === 'recent' ? null : 'recent'))
                  }
                  className={`h-10 px-2.5 text-[13px] font-medium rounded-xl border inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                    activePopover === 'recent'
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <History className="w-3.5 h-3.5 shrink-0" />
                  <span>Recent</span>
                  {recentSearches.length > 0 && (
                    <span className="font-mono-nums tabular-nums text-slate-500">
                      ({recentSearches.length})
                    </span>
                  )}
                </button>

                {activePopover === 'recent' && (
                  <div
                    role="dialog"
                    aria-label="Recent Searches"
                    className="absolute right-0 top-11 z-40 w-[340px] sm:w-[390px] bg-white border border-slate-200/90 rounded-xl shadow-lg overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <div>
                        <h2 className="text-xs font-semibold text-slate-900">
                          Recent Searches
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Re-apply a past filter configuration in one click
                        </p>
                      </div>
                      {recentSearches.length > 0 && (
                        <button
                          type="button"
                          onClick={onClearRecentSearches}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 px-2 py-1 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                          Clear all
                        </button>
                      )}
                    </div>

                    {recentSearches.length === 0 ? (
                      <div className="px-4 py-8 text-center">
                        <History className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                        <p className="text-xs font-medium text-slate-700">
                          No recent searches yet
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Search a location or choose BHK, budget, or possession filters to save configurations automatically.
                        </p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                        {recentSearches.map((entry) => {
                          const summary = formatRecentSearchSummary(entry.filters);
                          const metaItems = [
                            ...summary.details,
                            `${entry.resultCount} ${entry.resultCount === 1 ? 'result' : 'results'}`,
                            formatRelativeTime(entry.searchedAtMs),
                          ];
                          const isCurrent = entry.signature === currentSignature;
                          return (
                            <li
                              key={entry.id}
                              className={`flex items-center transition-colors ${
                                isCurrent ? 'bg-teal-50/40' : 'hover:bg-slate-50'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleApplyEntry(entry)}
                                className="flex-1 min-w-0 px-4 py-3 text-left flex items-start gap-2.5"
                              >
                                <History
                                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                    isCurrent ? 'text-teal-700' : 'text-slate-400'
                                  }`}
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs font-semibold text-slate-900 truncate">
                                    {summary.title}
                                    {isCurrent && (
                                      <span className="ml-2 text-teal-700 font-medium">
                                        · Active
                                      </span>
                                    )}
                                  </span>
                                  <span className="block text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                                    {metaItems.join(' · ')}
                                  </span>
                                </span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${summary.title} from recent searches`}
                                onClick={() => onDeleteRecentSearch(entry.id)}
                                className="p-2 mr-2 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {onOpenCreateAlert && (
                <button
                  type="button"
                  onClick={onOpenCreateAlert}
                  className="h-10 px-2.5 text-[13px] font-semibold rounded-xl border border-teal-700 bg-teal-50/70 text-teal-800 hover:bg-teal-100 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <BellPlus className="w-3.5 h-3.5 shrink-0" />
                  Alert
                </button>
              )}
            </div>
          )}

          {compact && hasActiveFilters && (
            <button
              type="button"
              onClick={onReset}
              title="Reset Filters"
              aria-label="Reset Filters"
              className="h-10 w-10 text-slate-500 hover:text-teal-800 bg-white border border-slate-200/90 hover:border-teal-300 hover:bg-teal-50/70 rounded-xl inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Collapsible Find Your Ideal Home AI Search Card */}
        {showAiComposer && onRunHybridSearch && (
          <IdealHomeAiSearchCard
            initialQuery={filters.query}
            loading={hybridSearchLoading}
            compact={compact}
            onSearch={(q) => {
              onRunHybridSearch(q);
              setShowAiComposer(false);
            }}
            onClose={() => setShowAiComposer(false)}
          />
        )}

        {/* Compact Status / Reset Line (shown in grid/areas mode, hidden in compact split/map mode to stay single-line) */}
        {!compact && (
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="tabular-nums">
              {resultCount} {resultCount === 1 ? 'development' : 'developments'} matching
              {filters.city !== 'all' ? ` · ${filters.city}` : ''}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1.5 text-teal-700 hover:text-teal-900 font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Filters
              </button>
            )}
          </div>
        )}
        </div>
      </section>
    </div>
  );
};
