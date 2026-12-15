import {
  FlatConfig,
  PaymentPlanOption,
  PropertyRecord,
  SearchFilterState,
  sanitizePaymentPlansList,
} from '../types/property';
import {
  getSanitizedPropertyMetrics,
  isPlausibleUnitPrice,
} from './propertyMetrics';
import { scoreFuzzyQueryAgainstText } from './fuzzySearch';

export const ALL_PROPERTIES_FILTERS: SearchFilterState = {
  query: '',
  city: 'all',
  propertyType: 'all',
  possessionStatus: 'all',
  paymentPlans: [],
  bhk: [],
  minPrice: null,
  maxPrice: null,
  minArea: null,
  maxArea: null,
  sortBy: 'newest',
};

export const INITIAL_FILTERS: SearchFilterState = {
  ...ALL_PROPERTIES_FILTERS,
  query: '',
  city: 'Hyderabad',
};

function configMatchesStandardFilters(
  cfg: FlatConfig,
  prop: PropertyRecord,
  filters: SearchFilterState
): boolean {
  if (filters.bhk.length > 0) {
    const hay = `${cfg.bhk || ''} ${cfg.label || ''}`.toLowerCase();
    const hit = filters.bhk.some((wanted) =>
      wanted === '5+ BHK'
        ? /[5-9]\s*bhk/i.test(hay)
        : hay.includes(wanted.toLowerCase())
    );
    if (!hit) return false;
  }

  const sm = getSanitizedPropertyMetrics(prop);
  const rawPrice = cfg.allInclusivePrice || cfg.basePrice || 0;
  const price = isPlausibleUnitPrice(rawPrice, prop.currency || 'INR') ? rawPrice : 0;
  if (filters.minPrice !== null) {
    const eff = price > 0 ? price : sm.maxPrice;
    if (eff <= 0 || eff < filters.minPrice) return false;
  }
  if (filters.maxPrice !== null) {
    const eff = price > 0 ? price : sm.minPrice;
    if (eff <= 0 || eff > filters.maxPrice) return false;
  }

  const area =
    cfg.superBuiltUpSqFt > 0
      ? cfg.superBuiltUpSqFt
      : (cfg.plotSizeSqYards || 0) * 9;
  if (filters.minArea !== null && area > 0 && area < filters.minArea) {
    return false;
  }
  if (filters.maxArea !== null && area > 0 && area > filters.maxArea) {
    return false;
  }
  return true;
}

export function filterAndSortProperties(
  properties: PropertyRecord[],
  filters: SearchFilterState
): PropertyRecord[] {
  const rawQuery = filters.query.trim();
  const queryScoreMap = new Map<string, number>();
  const selectedPaymentPlans: PaymentPlanOption[] = sanitizePaymentPlansList(
    Array.isArray(filters.paymentPlans) && filters.paymentPlans.length > 0
      ? filters.paymentPlans
      : filters.paymentPlan && filters.paymentPlan !== 'all'
        ? [filters.paymentPlan]
        : []
  );

  const matched = properties.filter((prop) => {
    if (rawQuery) {
      const haystack = [
        prop.title,
        prop.developer,
        prop.locality,
        prop.city,
        prop.address,
        prop.propertyType,
        prop.possessionStatus,
        prop.reraId || '',
        ...(prop.bhkOptions || []),
        ...(prop.amenities || []),
        ...(prop.locationHighlights || []).map((h) => `${h.category} ${h.name}`),
      ].join(' ');

      const score = scoreFuzzyQueryAgainstText(rawQuery, haystack);
      if (score <= 0) {
        return false;
      }
      queryScoreMap.set(prop.id, score);
    }

    if (
      filters.city !== 'all' &&
      (prop.city || '').trim().toLowerCase() !== filters.city.trim().toLowerCase()
    ) {
      return false;
    }
    if (
      filters.propertyType !== 'all' &&
      prop.propertyType !== filters.propertyType
    ) {
      return false;
    }
    if (
      filters.possessionStatus !== 'all' &&
      prop.possessionStatus !== filters.possessionStatus
    ) {
      return false;
    }
    if (selectedPaymentPlans.length > 0) {
      const propPlans = sanitizePaymentPlansList(prop.paymentPlans, ['Flexible']);
      if (!selectedPaymentPlans.some((selected) => propPlans.includes(selected))) {
        return false;
      }
    }

    const hasSpecRanges =
      filters.bhk.length > 0 ||
      filters.minPrice !== null ||
      filters.maxPrice !== null ||
      filters.minArea !== null ||
      filters.maxArea !== null;

    if (hasSpecRanges) {
      if (prop.flatConfigs && prop.flatConfigs.length > 0) {
        if (!prop.flatConfigs.some((cfg) => configMatchesStandardFilters(cfg, prop, filters))) {
          return false;
        }
      } else {
        if (filters.bhk.length > 0) {
          const hasMatch = filters.bhk.some((wanted) => {
            if (wanted === '5+ BHK') {
              return prop.bhkOptions.some((b) => /[5-9]\s*bhk/i.test(b));
            }
            return prop.bhkOptions.some(
              (b) => b.toLowerCase() === wanted.toLowerCase()
            );
          });
          if (!hasMatch) return false;
        }
        const sm = getSanitizedPropertyMetrics(prop);
        if (filters.minPrice !== null && sm.maxPrice < filters.minPrice) {
          return false;
        }
        if (filters.maxPrice !== null && (sm.minPrice <= 0 || sm.minPrice > filters.maxPrice)) {
          return false;
        }
        if (filters.minArea !== null && sm.maxAreaSqFt < filters.minArea) {
          return false;
        }
        if (filters.maxArea !== null && (sm.minAreaSqFt <= 0 || sm.minAreaSqFt > filters.maxArea)) {
          return false;
        }
      }
    }

    return true;
  });

  return [...matched].sort((a, b) => {
    if (filters.sortBy === 'recommended') {
      const score = (p: PropertyRecord) => {
        let s = (queryScoreMap.get(p.id) || 0) * 25;
        if (p.possessionStatus === 'New Launch') s += 30;
        else if (p.possessionStatus === 'Ready to Move') s += 20;
        if (p.coverImage) s += 10;
        if (p.flatConfigs?.length) s += Math.min(10, p.flatConfigs.length * 2);
        if (p.reraId) s += 5;
        return s;
      };
      return score(b) - score(a);
    }
    if (filters.sortBy === 'price_asc') {
      return getSanitizedPropertyMetrics(a).minPrice - getSanitizedPropertyMetrics(b).minPrice;
    }
    if (filters.sortBy === 'price_desc') {
      return getSanitizedPropertyMetrics(b).maxPrice - getSanitizedPropertyMetrics(a).maxPrice;
    }
    if (filters.sortBy === 'area_desc') {
      return getSanitizedPropertyMetrics(b).maxAreaSqFt - getSanitizedPropertyMetrics(a).maxAreaSqFt;
    }
    if (rawQuery) {
      const scoreDiff = (queryScoreMap.get(b.id) || 0) - (queryScoreMap.get(a.id) || 0);
      if (Math.abs(scoreDiff) > 0.08) {
        return scoreDiff;
      }
    }
    return 0;
  });
}
