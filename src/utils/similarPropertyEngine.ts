import {
  PaymentPlanOption,
  PropertyRecord,
  RecentSearchRecord,
  SearchFilterState,
  sanitizePaymentPlansList,
} from '../types/property';
import { getSanitizedPropertyMetrics, isPlausibleUnitPrice } from './propertyMetrics';
import { hasMeaningfulFilters } from './recentSearches';

const NAV_HISTORY_STORAGE_KEY = 'sirinava_nav_history_v1';
const MAX_NAV_HISTORY = 12;

export interface SimilarPropertyMatch {
  property: PropertyRecord;
  score: number;
  reasons: string[];
  distanceKm: number | null;
}

export interface SimilarPropertyFeed {
  items: SimilarPropertyMatch[];
  basisSummary: string;
  activeSignals: string[];
}

export function loadNavigationHistory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(NAV_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, MAX_NAV_HISTORY);
  } catch {
    return [];
  }
}

export function recordNavigationHistory(propertyId: string): string[] {
  const cleanId = (propertyId || '').trim();
  if (!cleanId) return loadNavigationHistory();
  const existing = loadNavigationHistory().filter((id) => id !== cleanId);
  const next = [cleanId, ...existing].slice(0, MAX_NAV_HISTORY);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(NAV_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }
  return next;
}

export function clearNavigationHistory(): string[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(NAV_HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage issues
    }
  }
  return [];
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number | null {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2) ||
    (lat1 === 0 && lng1 === 0) ||
    (lat2 === 0 && lng2 === 0)
  ) {
    return null;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const CORRIDOR_GROUPS: string[][] = [
  [
    'kokapet',
    'neopolis',
    'tellapur',
    'nallagandla',
    'financial district',
    'nanakramguda',
    'gachibowli',
    'puppalaguda',
    'narsingi',
    'kollur',
    'mokila',
    'osman nagar',
    'gandipet',
  ],
  ['kondapur', 'hitec city', 'madhapur', 'jubilee hills', 'banjara hills', 'raidurg'],
  ['tukkuguda', 'shamshabad', 'maheshwaram', 'adibatla', 'shadnagar'],
  ['kompally', 'bachupally', 'miyapur', 'kukatpally', 'nizampet'],
  ['whitefield', 'sarjapur', 'varthur', 'bellandur', 'panathur', 'marathahalli'],
  ['hebbal', 'yelahanka', 'devanahalli', 'jakkur', 'thanisandra'],
];

function getCorridorIndex(text: string): number {
  const lower = (text || '').toLowerCase();
  return CORRIDOR_GROUPS.findIndex((group) =>
    group.some((kw) => lower.includes(kw))
  );
}

function getPropertyBhkTokens(prop: PropertyRecord): string[] {
  const set = new Set<string>();
  (prop.bhkOptions || []).forEach((b) => {
    const clean = b.trim().toLowerCase();
    if (clean) set.add(clean);
  });
  (prop.flatConfigs || []).forEach((cfg) => {
    const clean = (cfg.bhk || '').trim().toLowerCase();
    if (clean) set.add(clean);
  });
  return Array.from(set);
}

function formatShortCompactPrice(value: number, currency = 'INR'): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  if (currency === 'INR') {
    if (value >= 10000000) return `₹${(value / 10000000).toFixed(2).replace(/\.00$/, '')} Cr`;
    if (value >= 100000) return `₹${(value / 100000).toFixed(0)} L`;
    return `₹${Math.round(value).toLocaleString('en-IN')}`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

export interface ComputeSimilarPropertiesInput {
  allProperties: PropertyRecord[];
  filters: SearchFilterState;
  recentSearches?: RecentSearchRecord[];
  recentlyViewedIds?: string[];
  savedIds?: string[];
  compareIds?: string[];
  anchorProperty?: PropertyRecord | null;
  excludeIds?: string[];
  limit?: number;
}

export function computeSimilarProperties({
  allProperties,
  filters,
  recentSearches = [],
  recentlyViewedIds = [],
  savedIds = [],
  compareIds = [],
  anchorProperty = null,
  excludeIds = [],
  limit = 6,
}: ComputeSimilarPropertiesInput): SimilarPropertyFeed {
  if (!allProperties || allProperties.length === 0) {
    return {
      items: [],
      basisSummary: 'Publish or browse properties to see matched recommendations',
      activeSignals: [],
    };
  }

  const excludedSet = new Set<string>(excludeIds);
  if (anchorProperty) excludedSet.add(anchorProperty.id);

  const propById = new Map(allProperties.map((p) => [p.id, p]));

  const viewedProps = recentlyViewedIds
    .map((id) => propById.get(id))
    .filter((p): p is PropertyRecord => Boolean(p));
  const savedProps = savedIds
    .map((id) => propById.get(id))
    .filter((p): p is PropertyRecord => Boolean(p));
  const comparedProps = compareIds
    .map((id) => propById.get(id))
    .filter((p): p is PropertyRecord => Boolean(p));

  const navSeedProps: Array<{ prop: PropertyRecord; weight: number; label: string }> = [];
  if (anchorProperty) {
    navSeedProps.push({ prop: anchorProperty, weight: 3.0, label: anchorProperty.title });
  }
  comparedProps.forEach((p) => {
    if (p.id !== anchorProperty?.id) {
      navSeedProps.push({ prop: p, weight: 2.0, label: p.title });
    }
  });
  savedProps.slice(0, 4).forEach((p) => {
    if (p.id !== anchorProperty?.id) {
      navSeedProps.push({ prop: p, weight: 1.8, label: p.title });
    }
  });
  viewedProps.slice(0, 4).forEach((p, idx) => {
    if (p.id !== anchorProperty?.id) {
      navSeedProps.push({
        prop: p,
        weight: Math.max(0.8, 1.7 - idx * 0.25),
        label: p.title,
      });
    }
  });

  // Collect weighted profile from filter selections + recent searches + navigation seeds
  const preferredTypes = new Map<string, number>();
  const preferredCities = new Map<string, number>();
  const preferredPossession = new Map<string, number>();
  const preferredBhks = new Map<string, number>();
  const preferredPlans = new Map<PaymentPlanOption, number>();
  const preferredLocalities: Array<{ text: string; weight: number }> = [];
  const geoAnchors: Array<{ lat: number; lng: number; weight: number; label: string }> = [];
  const budgetSamples: Array<{ min: number; max: number; weight: number }> = [];
  const areaSamples: Array<{ min: number; max: number; weight: number }> = [];

  const activeSignals: string[] = [];

  // 1. Explicit Active Search / Filter Criteria
  const activePlans = sanitizePaymentPlansList(
    Array.isArray(filters.paymentPlans) && filters.paymentPlans.length > 0
      ? filters.paymentPlans
      : filters.paymentPlan && filters.paymentPlan !== 'all'
        ? [filters.paymentPlan]
        : []
  );

  if (filters.propertyType !== 'all') {
    preferredTypes.set(filters.propertyType, (preferredTypes.get(filters.propertyType) || 0) + 4);
    activeSignals.push(filters.propertyType);
  }
  if (filters.city !== 'all') {
    const c = filters.city.trim().toLowerCase();
    preferredCities.set(c, (preferredCities.get(c) || 0) + 4);
    activeSignals.push(filters.city);
  }
  if (filters.query.trim()) {
    preferredLocalities.push({ text: filters.query.trim().toLowerCase(), weight: 4 });
    activeSignals.push(`"${filters.query.trim()}"`);
  }
  if (filters.possessionStatus !== 'all') {
    preferredPossession.set(
      filters.possessionStatus,
      (preferredPossession.get(filters.possessionStatus) || 0) + 3
    );
    activeSignals.push(filters.possessionStatus);
  }
  if (filters.bhk.length > 0) {
    filters.bhk.forEach((b) => {
      preferredBhks.set(b.toLowerCase(), (preferredBhks.get(b.toLowerCase()) || 0) + 3.5);
    });
    activeSignals.push(filters.bhk.join(', '));
  }
  if (activePlans.length > 0) {
    activePlans.forEach((plan) => {
      preferredPlans.set(plan, (preferredPlans.get(plan) || 0) + 3.5);
    });
    activeSignals.push(`${activePlans.join(', ')} plan`);
  }
  if (filters.minPrice !== null || filters.maxPrice !== null) {
    const lo = filters.minPrice ?? Math.round((filters.maxPrice || 0) * 0.55);
    const hi = filters.maxPrice ?? Math.round((filters.minPrice || 0) * 1.65);
    if (hi > 0) {
      budgetSamples.push({ min: lo, max: hi, weight: 3.5 });
      if (filters.minPrice !== null && filters.maxPrice !== null) {
        activeSignals.push(
          `${formatShortCompactPrice(filters.minPrice)}–${formatShortCompactPrice(filters.maxPrice)}`
        );
      } else if (filters.maxPrice !== null) {
        activeSignals.push(`Under ${formatShortCompactPrice(filters.maxPrice)}`);
      } else if (filters.minPrice !== null) {
        activeSignals.push(`${formatShortCompactPrice(filters.minPrice)}+`);
      }
    }
  }
  if (filters.minArea !== null || filters.maxArea !== null) {
    const lo = filters.minArea ?? Math.round((filters.maxArea || 0) * 0.65);
    const hi = filters.maxArea ?? Math.round((filters.minArea || 0) * 1.45);
    if (hi > 0) {
      areaSamples.push({ min: lo, max: hi, weight: 2.5 });
      activeSignals.push(
        filters.minArea && filters.maxArea
          ? `${filters.minArea.toLocaleString()}–${filters.maxArea.toLocaleString()} sq.ft.`
          : filters.maxArea
            ? `Up to ${filters.maxArea.toLocaleString()} sq.ft.`
            : `${filters.minArea?.toLocaleString()}+ sq.ft.`
      );
    }
  }

  // 2. Supporting Recent Searches (lighter weight)
  recentSearches.slice(0, 3).forEach((entry, idx) => {
    const w = 1.1 - idx * 0.25;
    const rf = entry.filters;
    if (rf.propertyType !== 'all') {
      preferredTypes.set(rf.propertyType, (preferredTypes.get(rf.propertyType) || 0) + w);
    }
    if (rf.city !== 'all') {
      const c = rf.city.trim().toLowerCase();
      preferredCities.set(c, (preferredCities.get(c) || 0) + w * 0.8);
    }
    if (rf.query.trim()) {
      preferredLocalities.push({ text: rf.query.trim().toLowerCase(), weight: w });
    }
    rf.bhk.forEach((b) => {
      preferredBhks.set(b.toLowerCase(), (preferredBhks.get(b.toLowerCase()) || 0) + w);
    });
    sanitizePaymentPlansList(rf.paymentPlans).forEach((p) => {
      preferredPlans.set(p, (preferredPlans.get(p) || 0) + w);
    });
  });

  // 3. Navigation History (Viewed, Saved, Compared, Anchor)
  navSeedProps.forEach(({ prop, weight, label }) => {
    preferredTypes.set(prop.propertyType, (preferredTypes.get(prop.propertyType) || 0) + weight);
    if (prop.city?.trim()) {
      const c = prop.city.trim().toLowerCase();
      preferredCities.set(c, (preferredCities.get(c) || 0) + weight * 0.9);
    }
    if (prop.locality?.trim()) {
      preferredLocalities.push({ text: prop.locality.trim().toLowerCase(), weight });
    }
    if (
      Number.isFinite(prop.lat) &&
      Number.isFinite(prop.lng) &&
      (prop.lat !== 0 || prop.lng !== 0)
    ) {
      geoAnchors.push({ lat: prop.lat, lng: prop.lng, weight, label });
    }
    preferredPossession.set(
      prop.possessionStatus,
      (preferredPossession.get(prop.possessionStatus) || 0) + weight * 0.65
    );
    getPropertyBhkTokens(prop).forEach((b) => {
      preferredBhks.set(b, (preferredBhks.get(b) || 0) + weight * 0.7);
    });
    sanitizePaymentPlansList(prop.paymentPlans).forEach((plan) => {
      preferredPlans.set(plan, (preferredPlans.get(plan) || 0) + weight * 0.75);
    });
    const sm = getSanitizedPropertyMetrics(prop);
    if (sm.maxPrice > 0 && isPlausibleUnitPrice(sm.maxPrice, prop.currency)) {
      budgetSamples.push({
        min: sm.minPrice > 0 ? sm.minPrice : sm.maxPrice,
        max: sm.maxPrice,
        weight,
      });
    }
    if (sm.maxAreaSqFt > 0) {
      areaSamples.push({
        min: sm.minAreaSqFt > 0 ? sm.minAreaSqFt : sm.maxAreaSqFt,
        max: sm.maxAreaSqFt,
        weight,
      });
    }
  });

  // Derive weighted target budget & area centers
  let targetMinBudget = 0;
  let targetMaxBudget = 0;
  if (budgetSamples.length > 0) {
    const totalW = budgetSamples.reduce((s, b) => s + b.weight, 0);
    targetMinBudget =
      budgetSamples.reduce((s, b) => s + b.min * b.weight, 0) / totalW;
    targetMaxBudget =
      budgetSamples.reduce((s, b) => s + b.max * b.weight, 0) / totalW;
  }

  let targetMinArea = 0;
  let targetMaxArea = 0;
  if (areaSamples.length > 0) {
    const totalW = areaSamples.reduce((s, a) => s + a.weight, 0);
    targetMinArea = areaSamples.reduce((s, a) => s + a.min * a.weight, 0) / totalW;
    targetMaxArea = areaSamples.reduce((s, a) => s + a.max * a.weight, 0) / totalW;
  }

  // If filters specify a query token that exists in properties, also pick geo centroids from matching locality
  if (filters.query.trim()) {
    const qLower = filters.query.trim().toLowerCase();
    const queryLocHits = allProperties.filter(
      (p) =>
        p.locality.toLowerCase().includes(qLower) ||
        p.title.toLowerCase().includes(qLower)
    );
    if (queryLocHits.length > 0) {
      const validCoords = queryLocHits.filter(
        (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0)
      );
      if (validCoords.length > 0) {
        const avgLat = validCoords.reduce((s, p) => s + p.lat, 0) / validCoords.length;
        const avgLng = validCoords.reduce((s, p) => s + p.lng, 0) / validCoords.length;
        geoAnchors.unshift({
          lat: avgLat,
          lng: avgLng,
          weight: 3.5,
          label: filters.query.trim(),
        });
      }
    }
  }

  const candidates = allProperties.filter((p) => !excludedSet.has(p.id));
  const scored: SimilarPropertyMatch[] = candidates.map((prop) => {
    let score = 0;
    const reasons: string[] = [];
    const sm = getSanitizedPropertyMetrics(prop);
    const propPlans = sanitizePaymentPlansList(prop.paymentPlans, ['Flexible']);
    const propBhks = getPropertyBhkTokens(prop);

    // 1. Property type affinity
    const directTypeWeight = preferredTypes.get(prop.propertyType) || 0;
    if (directTypeWeight > 0) {
      score += directTypeWeight * 9;
      reasons.push(`Similar ${prop.propertyType}`);
    } else if (
      (preferredTypes.has('Villa') && prop.propertyType === 'Penthouse') ||
      (preferredTypes.has('Penthouse') && prop.propertyType === 'Villa') ||
      (preferredTypes.has('Apartment') && prop.propertyType === 'Mixed-Use')
    ) {
      score += 10;
    }

    // 2. City & Corridor / Locality / Geo Proximity
    const propCityLower = (prop.city || '').trim().toLowerCase();
    const cityWeight = preferredCities.get(propCityLower) || 0;
    if (cityWeight > 0) {
      score += cityWeight * 4;
    }

    const propLocLower = (prop.locality || '').trim().toLowerCase();
    const propCorridor = getCorridorIndex(`${prop.locality} ${prop.address}`);
    let locMatched = false;
    for (const loc of preferredLocalities) {
      if (
        propLocLower.includes(loc.text) ||
        loc.text.includes(propLocLower) ||
        prop.title.toLowerCase().includes(loc.text) ||
        prop.developer.toLowerCase().includes(loc.text)
      ) {
        score += loc.weight * 8;
        if (!locMatched) {
          reasons.push(`Same area (${prop.locality})`);
          locMatched = true;
        }
        break;
      }
      if (propCorridor >= 0 && propCorridor === getCorridorIndex(loc.text)) {
        score += loc.weight * 4.5;
        if (!locMatched) {
          reasons.push(`Adjacent corridor (${prop.locality})`);
          locMatched = true;
        }
      }
    }

    let minDistanceKm: number | null = null;
    if (geoAnchors.length > 0) {
      let bestGeoScore = 0;
      for (const anchor of geoAnchors) {
        const d = haversineKm(anchor.lat, anchor.lng, prop.lat, prop.lng);
        if (d !== null) {
          if (minDistanceKm === null || d < minDistanceKm) minDistanceKm = d;
          if (d <= 4) bestGeoScore = Math.max(bestGeoScore, anchor.weight * 7);
          else if (d <= 9) bestGeoScore = Math.max(bestGeoScore, anchor.weight * 4.5);
          else if (d <= 16) bestGeoScore = Math.max(bestGeoScore, anchor.weight * 2);
        }
      }
      score += bestGeoScore;
      if (!locMatched && minDistanceKm !== null && minDistanceKm <= 10) {
        reasons.push(`${minDistanceKm.toFixed(1)} km from ${geoAnchors[0].label}`);
      }
    }

    // 3. BHK alignment
    if (preferredBhks.size > 0 && propBhks.length > 0) {
      let matchedBhkLabel = '';
      let bhkBonus = 0;
      propBhks.forEach((b) => {
        const w = preferredBhks.get(b) || 0;
        if (w > 0) {
          bhkBonus += w * 6;
          if (!matchedBhkLabel) matchedBhkLabel = b.toUpperCase();
        } else if (preferredBhks.has('5+ bhk') && /[5-9]\s*bhk/i.test(b)) {
          bhkBonus += 14;
          if (!matchedBhkLabel) matchedBhkLabel = b.toUpperCase();
        }
      });
      if (bhkBonus > 0) {
        score += Math.min(28, bhkBonus);
        reasons.push(`Matches ${matchedBhkLabel}`);
      }
    }

    // 4. Budget alignment (exact or ±30% comparable band)
    if (targetMaxBudget > 0 && sm.maxPrice > 0) {
      const pMin = sm.minPrice > 0 ? sm.minPrice : sm.maxPrice;
      const pMax = sm.maxPrice;
      const overlapsExact = pMin <= targetMaxBudget && pMax >= targetMinBudget;
      const expandedMin = targetMinBudget * 0.72;
      const expandedMax = targetMaxBudget * 1.28;
      const overlapsBand = pMin <= expandedMax && pMax >= expandedMin;

      if (overlapsExact) {
        score += 24;
        reasons.push('Within target budget');
      } else if (overlapsBand) {
        score += 14;
        reasons.push('Comparable budget band');
      }
    }

    // 5. Area alignment (±25%)
    if (targetMaxArea > 0 && sm.maxAreaSqFt > 0) {
      const aMin = sm.minAreaSqFt > 0 ? sm.minAreaSqFt : sm.maxAreaSqFt;
      const aMax = sm.maxAreaSqFt;
      if (aMin <= targetMaxArea * 1.25 && aMax >= targetMinArea * 0.75) {
        score += 11;
      }
    }

    // 6. Payment Plan match
    const matchingPlans = propPlans.filter((plan) => (preferredPlans.get(plan) || 0) > 0);
    if (matchingPlans.length > 0) {
      const planScore = matchingPlans.reduce(
        (s, p) => s + (preferredPlans.get(p) || 0) * 5,
        0
      );
      score += Math.min(24, planScore);
      const nonGeneric = matchingPlans.filter((p) => p !== 'Flexible');
      if (nonGeneric.length > 0) {
        reasons.push(`${nonGeneric.slice(0, 2).join(' · ')} Plan`);
      }
    }

    // 7. Possession stage match
    const possWeight = preferredPossession.get(prop.possessionStatus) || 0;
    if (possWeight > 0) {
      score += possWeight * 4;
    }

    // 8. Direct similarity to anchor / viewed / saved property
    if (anchorProperty) {
      if (prop.developer.toLowerCase() === anchorProperty.developer.toLowerCase()) {
        score += 8;
        reasons.push(`Same builder (${prop.developer})`);
      }
    } else if (navSeedProps.length > 0) {
      const topSeed = navSeedProps[0].prop;
      if (
        topSeed.propertyType === prop.propertyType &&
        topSeed.locality.toLowerCase() === prop.locality.toLowerCase()
      ) {
        reasons.push(`Similar to ${topSeed.title}`);
      }
    }

    // Small completeness tiebreaker so rich, verified listings surface cleanly
    if (prop.reraId) score += 2;
    if (prop.coverImage) score += 1.5;
    if ((prop.flatConfigs?.length || 0) > 0) score += 1.5;

    const uniqueReasons = Array.from(new Set(reasons)).slice(0, 3);
    if (uniqueReasons.length === 0) {
      uniqueReasons.push(
        `${prop.propertyType} · ${prop.locality || prop.city}`
      );
    }

    return {
      property: prop,
      score,
      reasons: uniqueReasons,
      distanceKm: minDistanceKm,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const navSummaryParts: string[] = [];
  if (anchorProperty) {
    navSummaryParts.push(`viewing ${anchorProperty.title}`);
  } else {
    if (savedProps.length > 0) {
      navSummaryParts.push(`${savedProps.length} saved`);
    }
    if (viewedProps.length > 0) {
      navSummaryParts.push(`${viewedProps.length} recently viewed`);
    }
  }

  const hasFilterActivity = hasMeaningfulFilters(filters);
  let basisSummary = 'Based on popular verified projects in your region';
  if (hasFilterActivity && navSummaryParts.length > 0) {
    basisSummary = `Matched to ${activeSignals.slice(0, 3).join(' · ')} & ${navSummaryParts.join(' · ')}`;
  } else if (hasFilterActivity && activeSignals.length > 0) {
    basisSummary = `Matched to selected criteria: ${activeSignals.slice(0, 4).join(' · ')}`;
  } else if (navSummaryParts.length > 0) {
    basisSummary = `Matched to your navigation (${navSummaryParts.join(' · ')})`;
  } else if (recentSearches.length > 0) {
    basisSummary = `Based on recent search: ${recentSearches[0].label}`;
  }

  return {
    items: scored.slice(0, limit),
    basisSummary,
    activeSignals,
  };
}
