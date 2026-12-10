import {
  PAYMENT_PLAN_OPTIONS,
  RecentSearchRecord,
  SearchFilterState,
  sanitizePaymentPlansList,
} from '../types/property';

export const MAX_RECENT_SEARCHES = 8;
const GUEST_STORAGE_KEY = 'meridian_recent_searches_v1';

const SORT_LABELS: Record<SearchFilterState['sortBy'], string> = {
  recommended: 'Recommended',
  newest: 'Newest Added',
  price_asc: 'Price: Low to High',
  price_desc: 'Price: High to Low',
  area_desc: 'Largest Floor Area',
};

const VALID_SORT_VALUES: SearchFilterState['sortBy'][] = [
  'recommended',
  'newest',
  'price_asc',
  'price_desc',
  'area_desc',
];

export function normalizeSearchFilters(
  raw: SearchFilterState
): SearchFilterState {
  const cleanNum = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.round(n);
  };

  const bhk = Array.from(
    new Set(
      (Array.isArray(raw.bhk) ? raw.bhk : [])
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 30))
    )
  )
    .sort()
    .slice(0, 10);

  const sortBy = VALID_SORT_VALUES.includes(raw.sortBy) ? raw.sortBy : 'newest';

  const paymentPlans = sanitizePaymentPlansList(
    Array.isArray(raw.paymentPlans) && raw.paymentPlans.length > 0
      ? raw.paymentPlans
      : raw.paymentPlan && raw.paymentPlan !== 'all'
        ? [raw.paymentPlan]
        : []
  ).sort(
    (a, b) => PAYMENT_PLAN_OPTIONS.indexOf(a) - PAYMENT_PLAN_OPTIONS.indexOf(b)
  );

  return {
    query: (raw.query || '').trim().slice(0, 140),
    city: (raw.city || 'all').trim().slice(0, 80) || 'all',
    propertyType: (raw.propertyType || 'all').trim().slice(0, 40) || 'all',
    possessionStatus:
      (raw.possessionStatus || 'all').trim().slice(0, 40) || 'all',
    paymentPlans,
    bhk,
    minPrice: cleanNum(raw.minPrice),
    maxPrice: cleanNum(raw.maxPrice),
    minArea: cleanNum(raw.minArea),
    maxArea: cleanNum(raw.maxArea),
    sortBy,
  };
}

export function hasMeaningfulFilters(filters: SearchFilterState): boolean {
  const n = normalizeSearchFilters(filters);
  return (
    n.query !== '' ||
    n.city !== 'all' ||
    n.propertyType !== 'all' ||
    n.possessionStatus !== 'all' ||
    n.paymentPlans.length > 0 ||
    n.bhk.length > 0 ||
    n.minPrice !== null ||
    n.maxPrice !== null ||
    n.minArea !== null ||
    n.maxArea !== null ||
    n.sortBy !== 'newest'
  );
}

export function hasAdvancedFilters(filters: SearchFilterState): boolean {
  return (
    filters.propertyType !== 'all' ||
    filters.possessionStatus !== 'all' ||
    filters.bhk.length > 0 ||
    filters.minPrice !== null ||
    filters.maxPrice !== null ||
    filters.minArea !== null ||
    filters.maxArea !== null
  );
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function buildSearchSignature(filters: SearchFilterState): string {
  const n = normalizeSearchFilters(filters);
  const raw = [
    `q=${n.query.toLowerCase()}`,
    `c=${n.city.toLowerCase()}`,
    `t=${n.propertyType}`,
    `p=${n.possessionStatus}`,
    `pp=${n.paymentPlans.length > 0 ? n.paymentPlans.join(',') : 'all'}`,
    `b=${n.bhk.join(',')}`,
    `pmin=${n.minPrice ?? ''}`,
    `pmax=${n.maxPrice ?? ''}`,
    `amin=${n.minArea ?? ''}`,
    `amax=${n.maxArea ?? ''}`,
    `s=${n.sortBy}`,
  ].join('|');

  if (raw.length <= 240) return raw;
  return `${raw.slice(0, 220)}|${fnv1aHex(raw, 0x811c9dc5)}`;
}

export function buildSearchId(signature: string): string {
  const h1 = fnv1aHex(signature, 0x811c9dc5);
  const h2 = fnv1aHex(signature.split('').reverse().join(''), 0x9e3779b9);
  return `rs-${h1}${h2}`;
}

function formatCompactValue(val: number): string {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(val);
}

export function formatRecentSearchSummary(filters: SearchFilterState): {
  title: string;
  details: string[];
  label: string;
} {
  const n = normalizeSearchFilters(filters);
  const tokens: string[] = [];

  if (n.city !== 'all') tokens.push(n.city);
  if (n.propertyType !== 'all') tokens.push(n.propertyType);
  if (n.bhk.length > 0) tokens.push(n.bhk.join(', '));
  if (n.possessionStatus !== 'all') tokens.push(n.possessionStatus);
  if (n.paymentPlans.length > 0) tokens.push(n.paymentPlans.join(', '));

  if (n.minPrice !== null && n.maxPrice !== null) {
    tokens.push(
      `${formatCompactValue(n.minPrice)}–${formatCompactValue(n.maxPrice)} budget`
    );
  } else if (n.minPrice !== null) {
    tokens.push(`From ${formatCompactValue(n.minPrice)} budget`);
  } else if (n.maxPrice !== null) {
    tokens.push(`Up to ${formatCompactValue(n.maxPrice)} budget`);
  }

  if (n.minArea !== null && n.maxArea !== null) {
    tokens.push(
      `${n.minArea.toLocaleString('en-US')}–${n.maxArea.toLocaleString('en-US')} sq.ft.`
    );
  } else if (n.minArea !== null) {
    tokens.push(`${n.minArea.toLocaleString('en-US')}+ sq.ft.`);
  } else if (n.maxArea !== null) {
    tokens.push(`Up to ${n.maxArea.toLocaleString('en-US')} sq.ft.`);
  }

  if (n.sortBy !== 'newest') {
    tokens.push(`Sorted: ${SORT_LABELS[n.sortBy]}`);
  }

  const title = n.query
    ? n.query
    : tokens.slice(0, 2).join(' · ') || 'Filtered Portfolio';

  const details = n.query ? tokens : tokens.slice(2);
  const label = (n.query ? [n.query, ...tokens] : tokens)
    .join(' · ')
    .slice(0, 180) || 'Filtered Portfolio';

  return { title, details, label };
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestampMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function loadGuestRecentSearches(): RecentSearchRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentSearchRecord =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.label === 'string' &&
          item.filters &&
          typeof item.filters === 'object'
      )
      .map((item) => ({
        ...item,
        filters: normalizeSearchFilters(item.filters),
        resultCount: Math.max(0, Number(item.resultCount) || 0),
        searchedAtMs: Number(item.searchedAtMs) || Date.now(),
      }))
      .sort((a, b) => b.searchedAtMs - a.searchedAtMs)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function saveGuestRecentSearch(
  filters: SearchFilterState,
  resultCount: number
): RecentSearchRecord[] {
  const normalized = normalizeSearchFilters(filters);
  if (!hasMeaningfulFilters(normalized)) {
    return loadGuestRecentSearches();
  }

  const signature = buildSearchSignature(normalized);
  const id = buildSearchId(signature);
  const { label } = formatRecentSearchSummary(normalized);
  const nextEntry: RecentSearchRecord = {
    id,
    signature,
    label,
    resultCount: Math.max(0, Math.round(resultCount)),
    filters: normalized,
    searchedAtMs: Date.now(),
  };

  const existing = loadGuestRecentSearches().filter((item) => item.id !== id);
  const updated = [nextEntry, ...existing].slice(0, MAX_RECENT_SEARCHES);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  }
  return updated;
}

export function deleteGuestRecentSearch(searchId: string): RecentSearchRecord[] {
  const updated = loadGuestRecentSearches().filter((item) => item.id !== searchId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
  }
  return updated;
}

export function clearGuestRecentSearches(): RecentSearchRecord[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(GUEST_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}
