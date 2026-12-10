import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BellPlus,
  Building2,
  Columns2,
  Compass,
  History,
  LayoutList,
  Loader2,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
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
  hasAdvancedFilters,
} from '../utils/recentSearches';
import { looksLikeNaturalLanguageQuery } from '../utils/hybridSearch';
import { HYBRID_SEARCH_EXAMPLES } from './HybridMatchPanel';
import { IdealHomeAiSearchCard } from './IdealHomeAiSearchCard';

export type ExplorerViewMode = 'areas' | 'split' | 'grid' | 'map';

interface SearchFilterBarProps {
  filters: SearchFilterState;
  onChange: (next: SearchFilterState) => void;
  onReset: () => void;
  viewMode: ExplorerViewMode;
  onViewModeChange: (mode: ExplorerViewMode) => void;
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
  hybridSearchLoading?: boolean;
  isHybridMatchActive?: boolean;
  onClearHybridSearch?: () => void;
  compact?: boolean;
}

const BHK_CHOICES = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5+ BHK'];

export const SearchFilterBar: React.FC<SearchFilterBarProps> = ({
  filters,
  onChange,
  onReset,
  viewMode,
  onViewModeChange,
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
  hybridSearchLoading = false,
  isHybridMatchActive = false,
  onClearHybridSearch,
  compact = false,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showAiComposer, setShowAiComposer] = useState(false);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);
  const [showRecentPopover, setShowRecentPopover] = useState(false);
  const recentMenuRef = useRef<HTMLDivElement | null>(null);

  const dbSuggestions = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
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
      .filter((p) => {
        const hay = `${p.title} ${p.locality} ${p.developer} ${p.reraId || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 4);

    const locMap = new Map<
      string,
      { locality: string; city: string; count: number; latSum: number; lngSum: number; coordCount: number }
    >();
    const devMap = new Map<string, { developer: string; count: number }>();

    for (const p of properties) {
      const loc = (p.locality || '').trim();
      if (loc && loc.toLowerCase().includes(q)) {
        const key = `${loc.toLowerCase()}::${(p.city || '').toLowerCase()}`;
        const existing = locMap.get(key) || {
          locality: loc,
          city: p.city || '',
          count: 0,
          latSum: 0,
          lngSum: 0,
          coordCount: 0,
        };
        existing.count += 1;
        if (Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0)) {
          existing.latSum += p.lat;
          existing.lngSum += p.lng;
          existing.coordCount += 1;
        }
        locMap.set(key, existing);
      }

      const dev = (p.developer || '').trim();
      if (dev && dev.toLowerCase().includes(q)) {
        const dKey = dev.toLowerCase();
        const existingDev = devMap.get(dKey) || { developer: dev, count: 0 };
        existingDev.count += 1;
        devMap.set(dKey, existingDev);
      }
    }

    const localities = Array.from(locMap.values())
      .slice(0, 3)
      .map((entry) => ({
        locality: entry.locality,
        city: entry.city,
        count: entry.count,
        lat: entry.coordCount > 0 ? entry.latSum / entry.coordCount : undefined,
        lng: entry.coordCount > 0 ? entry.lngSum / entry.coordCount : undefined,
      }));

    const developers = Array.from(devMap.values()).slice(0, 2);

    return { projects, localities, developers };
  }, [filters.query, properties]);

  const hasDbSuggestions =
    dbSuggestions.projects.length > 0 ||
    dbSuggestions.localities.length > 0 ||
    dbSuggestions.developers.length > 0;

  const currentSignature = useMemo(() => buildSearchSignature(filters), [filters]);

  useEffect(() => {
    if (!showRecentPopover) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        recentMenuRef.current &&
        !recentMenuRef.current.contains(event.target as Node)
      ) {
        setShowRecentPopover(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowRecentPopover(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showRecentPopover]);

  const toggleBhk = (bhk: string) => {
    const exists = filters.bhk.includes(bhk);
    const nextBhk = exists
      ? filters.bhk.filter((item) => item !== bhk)
      : [...filters.bhk, bhk];
    onChange({ ...filters, bhk: nextBhk });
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
    if (hasAdvancedFilters(entry.filters)) {
      setShowAdvanced(true);
    }
    onApplyRecentSearch(entry);
    setShowRecentPopover(false);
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

  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (filters.propertyType !== 'all') count += 1;
    if (filters.possessionStatus !== 'all') count += 1;
    if (filters.bhk.length > 0) count += 1;
    if (filters.minPrice !== null || filters.maxPrice !== null) count += 1;
    if (filters.minArea !== null || filters.maxArea !== null) count += 1;
    return count;
  }, [filters]);

  const hasActiveFilters =
    filters.query.trim() !== '' ||
    filters.city !== 'all' ||
    selectedPaymentPlans.length > 0 ||
    activeAdvancedCount > 0 ||
    filters.sortBy !== 'newest' ||
    isHybridMatchActive;

  const showInputRecentList =
    showPlaceDropdown &&
    filters.query.trim() === '' &&
    (recentSearches.length > 0 || Boolean(onRunHybridSearch));

  const showInDbAutocomplete =
    showPlaceDropdown &&
    filters.query.trim() !== '' &&
    (hasDbSuggestions || Boolean(onRunHybridSearch));

  const inlineCities = availableCities.slice(0, 3);

  return (
    <section className="bg-white border-b border-slate-200 z-20 shrink-0">
      <div
        className={`${
          compact ? 'w-full px-4 sm:px-5 py-2.5' : 'max-w-[1440px] mx-auto px-6 py-3.5'
        } space-y-2.5`}
      >
        {/* Primary Toolbar Row matching clean Split/Map discovery layout */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input with Strictly In-Database Autocomplete & Project AI Search */}
          <div className="relative flex-1 min-w-[260px] flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filters.query}
                onFocus={() => {
                  setShowPlaceDropdown(true);
                  setShowRecentPopover(false);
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
                placeholder="Search locality (e.g. Kokapet), project, RERA, or describe unit..."
                className="w-full h-10 pl-10 pr-8 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-700 transition-colors"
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
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {showInDbAutocomplete && (
                <div className="absolute left-0 right-0 top-11 z-30 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-80 overflow-y-auto divide-y divide-slate-100">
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

                  {onRunHybridSearch && filters.query.trim().length >= 2 && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setShowPlaceDropdown(false);
                        onRunHybridSearch(filters.query);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-teal-800 bg-teal-50/60 hover:bg-teal-100/70 flex items-center gap-2 font-medium"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">
                        AI Search in project database for &ldquo;{filters.query.trim()}&rdquo;
                      </span>
                    </button>
                  )}
                </div>
              )}

              {showInputRecentList && (
                <div className="absolute left-0 right-0 top-11 z-30 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                  {onRunHybridSearch && (
                    <div className="border-b border-slate-100">
                      <div className="px-3.5 py-2 bg-slate-50/70 border-b border-slate-100 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="text-xs font-medium text-slate-700">
                          AI Search (Project Database Only)
                        </span>
                      </div>
                      <ul className="divide-y divide-slate-100">
                        {HYBRID_SEARCH_EXAMPLES.map((example) => (
                          <li key={example}>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setShowPlaceDropdown(false);
                                onRunHybridSearch(example);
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

            {onRunHybridSearch && (
              <button
                type="button"
                disabled={hybridSearchLoading}
                onClick={() => {
                  const trimmed = filters.query.trim();
                  if (trimmed && looksLikeNaturalLanguageQuery(trimmed) && !showAiComposer) {
                    onRunHybridSearch(trimmed);
                  } else {
                    setShowAiComposer((v) => !v);
                  }
                }}
                aria-expanded={showAiComposer}
                title="Open natural-language AI property search grounded in the database"
                className={`h-10 px-3 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed ${
                  showAiComposer || isHybridMatchActive
                    ? 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                    : 'border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100'
                }`}
              >
                {hybridSearchLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>AI Search</span>
              </button>
            )}
          </div>

          {/* City Quick Segmented Selector (desktop) + Compact Select (mobile) */}
          {availableCities.length > 0 &&
            (availableCities.length <= 3 ? (
              <>
                <select
                  aria-label="City"
                  value={filters.city}
                  onChange={(e) => onChange({ ...filters, city: e.target.value })}
                  className="md:hidden h-10 px-3 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:border-teal-700 shrink-0"
                >
                  <option value="all">All Cities</option>
                  {availableCities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
                <div
                  className="hidden md:flex items-center gap-1 p-1 bg-slate-100 border border-slate-200/80 rounded-xl shrink-0"
                  role="group"
                  aria-label="Filter by city"
                >
                  <button
                    type="button"
                    onClick={() => onChange({ ...filters, city: 'all' })}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      filters.city === 'all'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    All Cities
                  </button>
                  {inlineCities.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => onChange({ ...filters, city })}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        filters.city.toLowerCase() === city.toLowerCase()
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {city}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <select
                aria-label="City"
                value={filters.city}
                onChange={(e) => onChange({ ...filters, city: e.target.value })}
                className="h-10 px-3 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:border-teal-700 shrink-0"
              >
                <option value="all">All Cities</option>
                {availableCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            ))}

          {/* Filters Drawer Toggle */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`h-10 px-3.5 text-xs font-semibold rounded-xl border inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              showAdvanced || activeAdvancedCount > 0
                ? 'border-teal-700 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>Filters</span>
            {activeAdvancedCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 text-white text-[10px] font-bold tabular-nums">
                {activeAdvancedCount}
              </span>
            )}
          </button>

          {/* Areas | List | Split | Map View Mode Switcher */}
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200/80 rounded-xl shrink-0"
            role="group"
            aria-label="Property View Mode"
          >
            <button
              type="button"
              onClick={() => onViewModeChange('areas')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'areas'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              Areas
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'grid'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('split')}
              className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'split'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              Split
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('map')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'map'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Map
            </button>
          </div>

          {/* Primary Sort Dropdown matching reference top-right sort menu */}
          <div className="relative shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Sort Listings"
              value={filters.sortBy}
              onChange={(e) =>
                onChange({
                  ...filters,
                  sortBy: e.target.value as SearchFilterState['sortBy'],
                })
              }
              className="h-10 pl-8 pr-7 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:border-teal-700 cursor-pointer"
            >
              <option value="recommended">Recommended</option>
              <option value="newest">Newest Added</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="area_desc">Largest Floor Area</option>
            </select>
          </div>

          {/* Recent Searches & Price Alert quick actions */}
          <div className="hidden xl:flex items-center gap-2 shrink-0">
            <div className="relative" ref={recentMenuRef}>
              <button
                type="button"
                aria-expanded={showRecentPopover}
                aria-haspopup="dialog"
                onClick={() => setShowRecentPopover((v) => !v)}
                className={`h-10 px-3 text-xs font-medium rounded-xl border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  showRecentPopover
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

              {showRecentPopover && (
                <div
                  role="dialog"
                  aria-label="Recent Searches"
                  className="absolute right-0 top-12 z-40 w-[340px] sm:w-[390px] bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden"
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
                className="h-10 px-3 text-xs font-semibold rounded-xl border border-teal-700 bg-teal-50/70 text-teal-800 hover:bg-teal-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <BellPlus className="w-3.5 h-3.5 shrink-0" />
                Set Alert
              </button>
            )}
          </div>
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

        {/* Always-Visible Default Payment Plan Checkbox Filter Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">
              Payment Plan
            </span>
            {selectedPaymentPlans.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onChange({ ...filters, paymentPlans: [], paymentPlan: 'all' })
                }
                className="sm:hidden text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                Clear ({selectedPaymentPlans.length})
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Payment Plan Options"
            className="flex-1 flex flex-wrap items-center gap-x-5 gap-y-2 px-3.5 py-2 bg-white border border-slate-200 rounded-xl"
          >
            {PAYMENT_PLAN_OPTIONS.map((plan) => {
              const checked = selectedPaymentPlans.includes(plan);
              return (
                <label
                  key={plan}
                  className="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-slate-800 hover:text-slate-950 whitespace-nowrap shrink-0"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePaymentPlan(plan)}
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer accent-teal-700"
                  />
                  <span>{plan}</span>
                </label>
              );
            })}

            {selectedPaymentPlans.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onChange({ ...filters, paymentPlans: [], paymentPlan: 'all' })
                }
                className="hidden sm:inline-flex ml-auto text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Filters Drawer */}
        {showAdvanced && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  City
                </label>
                <select
                  value={filters.city}
                  onChange={(e) => onChange({ ...filters, city: e.target.value })}
                  className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                >
                  <option value="all">All Cities</option>
                  {availableCities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Property Type
                </label>
                <select
                  aria-label="Property Type"
                  value={filters.propertyType}
                  onChange={(e) =>
                    onChange({ ...filters, propertyType: e.target.value })
                  }
                  className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                >
                  <option value="all">All Types</option>
                  <option value="Apartment">Apartment</option>
                  <option value="Villa">Villa</option>
                  <option value="Penthouse">Penthouse</option>
                  <option value="Plot">Plot</option>
                  <option value="Mixed-Use">Mixed-Use</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Possession Status
                </label>
                <select
                  aria-label="Possession Status"
                  value={filters.possessionStatus}
                  onChange={(e) =>
                    onChange({ ...filters, possessionStatus: e.target.value })
                  }
                  className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                >
                  <option value="all">Any Possession</option>
                  <option value="Ready to Move">Ready to Move</option>
                  <option value="Under Construction">Under Construction</option>
                  <option value="New Launch">New Launch</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Min Budget (Base Units)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500000}
                  value={filters.minPrice ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      minPrice: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  onBlur={() => onCommitSearch?.(filters)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onCommitSearch?.(filters);
                  }}
                  placeholder="e.g. 10000000"
                  className="w-full h-9 px-3 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Max Budget (Base Units)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500000}
                  value={filters.maxPrice ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      maxPrice: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  onBlur={() => onCommitSearch?.(filters)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onCommitSearch?.(filters);
                  }}
                  placeholder="e.g. 50000000"
                  className="w-full h-9 px-3 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {/* BHK Selection */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-slate-500 mr-1">
                  BHK:
                </span>
                {BHK_CHOICES.map((bhk) => {
                  const active = filters.bhk.includes(bhk);
                  return (
                    <button
                      key={bhk}
                      type="button"
                      onClick={() => toggleBhk(bhk)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                        active
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {bhk}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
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
                    className="w-28 h-8 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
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
                    className="w-28 h-8 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                  />
                </div>

                {onOpenCreateAlert && (
                  <button
                    type="button"
                    onClick={onOpenCreateAlert}
                    className="xl:hidden h-8 px-3 text-xs font-medium rounded-lg border border-teal-700 bg-teal-50 text-teal-800 inline-flex items-center gap-1.5"
                  >
                    <BellPlus className="w-3.5 h-3.5" />
                    Set Alert
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Compact Status / Reset Line (hidden in ultra-compact split mode unless filters active) */}
        {(!compact || hasActiveFilters) && (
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
  );
};
