import {
  PriceAlertNotification,
  PriceAlertRecord,
  PropertyRecord,
  SearchFilterState,
} from '../types/property';
import { filterAndSortProperties } from './propertyFilters';
import { getPropertyRatePerSqFt } from './propertyMetrics';
import {
  formatRecentSearchSummary,
  hasMeaningfulFilters,
  normalizeSearchFilters,
} from './recentSearches';

export const MAX_PRICE_ALERTS = 15;
const GUEST_ALERTS_KEY = 'meridian_price_alerts_v1';

export function doesPropertyMatchAlert(
  property: PropertyRecord,
  alert: Pick<
    PriceAlertRecord,
    'filters' | 'targetMaxPrice' | 'targetMaxRatePerSqFt'
  >
): boolean {
  const normalizedFilters = normalizeSearchFilters(alert.filters);
  if (filterAndSortProperties([property], normalizedFilters).length === 0) {
    return false;
  }

  if (alert.targetMaxPrice !== null && Number.isFinite(alert.targetMaxPrice)) {
    if (property.minPrice > alert.targetMaxPrice) {
      return false;
    }
  }

  if (
    alert.targetMaxRatePerSqFt !== null &&
    Number.isFinite(alert.targetMaxRatePerSqFt)
  ) {
    const rateSummary = getPropertyRatePerSqFt(property);
    if (
      !Number.isFinite(rateSummary.avgRate) ||
      rateSummary.avgRate <= 0 ||
      rateSummary.avgRate > alert.targetMaxRatePerSqFt
    ) {
      return false;
    }
  }

  return true;
}

export function evaluatePriceAlerts(
  properties: PropertyRecord[],
  alerts: PriceAlertRecord[]
): {
  unreadNotifications: PriceAlertNotification[];
  matchedPropertiesByAlertId: Record<string, PropertyRecord[]>;
  unreadCountsByAlertId: Record<string, number>;
} {
  const unreadNotifications: PriceAlertNotification[] = [];
  const matchedPropertiesByAlertId: Record<string, PropertyRecord[]> = {};
  const unreadCountsByAlertId: Record<string, number> = {};

  alerts.forEach((alert) => {
    const matches = properties.filter((prop) =>
      doesPropertyMatchAlert(prop, alert)
    );
    matchedPropertiesByAlertId[alert.id] = matches;

    if (!alert.active) {
      unreadCountsByAlertId[alert.id] = 0;
      return;
    }

    const knownSet = new Set(alert.knownMatchingIds || []);
    const newMatches = matches.filter((prop) => !knownSet.has(prop.id));
    unreadCountsByAlertId[alert.id] = newMatches.length;

    newMatches.forEach((prop) => {
      unreadNotifications.push({
        id: `${alert.id}::${prop.id}`,
        alertId: alert.id,
        alertName: alert.name,
        property: prop,
        matchedAtMs: alert.updatedAtMs || Date.now(),
      });
    });
  });

  return {
    unreadNotifications,
    matchedPropertiesByAlertId,
    unreadCountsByAlertId,
  };
}

export function suggestPriceAlertName(
  filters: SearchFilterState,
  targetMaxPrice: number | null,
  targetMaxRatePerSqFt: number | null
): string {
  const normalized = normalizeSearchFilters(filters);
  const effectiveFilters: SearchFilterState = {
    ...normalized,
    maxPrice:
      targetMaxPrice !== null
        ? targetMaxPrice
        : normalized.maxPrice,
  };

  const parts: string[] = [];
  if (hasMeaningfulFilters(effectiveFilters)) {
    parts.push(formatRecentSearchSummary(effectiveFilters).label);
  }
  if (targetMaxRatePerSqFt !== null && targetMaxRatePerSqFt > 0) {
    parts.push(`<= ${targetMaxRatePerSqFt.toLocaleString('en-US')}/sq.ft.`);
  }

  const combined = parts.join(' · ').trim();
  return (combined || 'All New Developments').slice(0, 140);
}

export function formatAlertCriteriaTokens(alert: PriceAlertRecord): string[] {
  const n = normalizeSearchFilters(alert.filters);
  const tokens: string[] = [];
  if (n.query) tokens.push(`"${n.query}"`);
  if (n.city !== 'all') tokens.push(n.city);
  if (n.propertyType !== 'all') tokens.push(n.propertyType);
  if (n.bhk.length > 0) tokens.push(n.bhk.join(', '));
  if (n.possessionStatus !== 'all') tokens.push(n.possessionStatus);
  if (n.paymentPlans.length > 0) tokens.push(n.paymentPlans.join(', '));

  const effectiveMaxPrice = alert.targetMaxPrice ?? n.maxPrice;
  if (n.minPrice !== null && effectiveMaxPrice !== null) {
    tokens.push(
      `Budget ${n.minPrice.toLocaleString('en-US')}–${effectiveMaxPrice.toLocaleString('en-US')}`
    );
  } else if (effectiveMaxPrice !== null) {
    tokens.push(`Max Price ${effectiveMaxPrice.toLocaleString('en-US')}`);
  } else if (n.minPrice !== null) {
    tokens.push(`Min Price ${n.minPrice.toLocaleString('en-US')}`);
  }

  if (alert.targetMaxRatePerSqFt !== null) {
    tokens.push(
      `<= ${alert.targetMaxRatePerSqFt.toLocaleString('en-US')}/sq.ft.`
    );
  }

  if (n.minArea !== null || n.maxArea !== null) {
    if (n.minArea !== null && n.maxArea !== null) {
      tokens.push(
        `${n.minArea.toLocaleString('en-US')}–${n.maxArea.toLocaleString('en-US')} sq.ft.`
      );
    } else if (n.minArea !== null) {
      tokens.push(`${n.minArea.toLocaleString('en-US')}+ sq.ft.`);
    } else if (n.maxArea !== null) {
      tokens.push(`Up to ${n.maxArea.toLocaleString('en-US')} sq.ft.`);
    }
  }

  return tokens.length > 0 ? tokens : ['All Published Developments'];
}

function saveGuestPriceAlertsToStorage(items: PriceAlertRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_ALERTS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadGuestPriceAlerts(): PriceAlertRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PriceAlertRecord =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          item.filters &&
          typeof item.filters === 'object'
      )
      .map((item) => ({
        ...item,
        active: Boolean(item.active),
        targetMaxPrice:
          item.targetMaxPrice !== null && Number.isFinite(Number(item.targetMaxPrice))
            ? Number(item.targetMaxPrice)
            : null,
        targetMaxRatePerSqFt:
          item.targetMaxRatePerSqFt !== null &&
          Number.isFinite(Number(item.targetMaxRatePerSqFt))
            ? Number(item.targetMaxRatePerSqFt)
            : null,
        filters: normalizeSearchFilters(item.filters),
        knownMatchingIds: Array.isArray(item.knownMatchingIds)
          ? item.knownMatchingIds.filter((id): id is string => typeof id === 'string').slice(-100)
          : [],
        createdAtMs: Number(item.createdAtMs) || Date.now(),
        updatedAtMs: Number(item.updatedAtMs) || Date.now(),
      }))
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, MAX_PRICE_ALERTS);
  } catch {
    return [];
  }
}

export function createGuestPriceAlert(params: {
  name: string;
  targetMaxPrice: number | null;
  targetMaxRatePerSqFt: number | null;
  filters: SearchFilterState;
  knownMatchingIds: string[];
}): PriceAlertRecord[] {
  const now = Date.now();
  const id = `pa-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const normalizedFilters = normalizeSearchFilters({
    ...params.filters,
    maxPrice: params.targetMaxPrice ?? params.filters.maxPrice,
  });

  const next: PriceAlertRecord = {
    id,
    name: params.name.trim().slice(0, 140) || 'Custom Price Alert',
    active: true,
    targetMaxPrice:
      params.targetMaxPrice !== null && Number.isFinite(params.targetMaxPrice)
        ? Math.max(0, Math.round(params.targetMaxPrice))
        : null,
    targetMaxRatePerSqFt:
      params.targetMaxRatePerSqFt !== null &&
      Number.isFinite(params.targetMaxRatePerSqFt)
        ? Math.max(0, Math.round(params.targetMaxRatePerSqFt))
        : null,
    filters: normalizedFilters,
    knownMatchingIds: params.knownMatchingIds.slice(-100),
    createdAtMs: now,
    updatedAtMs: now,
  };

  const updated = [next, ...loadGuestPriceAlerts()].slice(0, MAX_PRICE_ALERTS);
  saveGuestPriceAlertsToStorage(updated);
  return updated;
}

export function updateGuestPriceAlert(
  alertId: string,
  patch: Partial<
    Pick<
      PriceAlertRecord,
      'name' | 'active' | 'targetMaxPrice' | 'targetMaxRatePerSqFt' | 'filters' | 'knownMatchingIds'
    >
  >
): PriceAlertRecord[] {
  const updated = loadGuestPriceAlerts().map((item) => {
    if (item.id !== alertId) return item;
    return {
      ...item,
      ...patch,
      knownMatchingIds: patch.knownMatchingIds
        ? patch.knownMatchingIds.slice(-100)
        : item.knownMatchingIds,
      updatedAtMs: Date.now(),
    };
  });
  saveGuestPriceAlertsToStorage(updated);
  return updated;
}

export function deleteGuestPriceAlert(alertId: string): PriceAlertRecord[] {
  const updated = loadGuestPriceAlerts().filter((item) => item.id !== alertId);
  saveGuestPriceAlertsToStorage(updated);
  return updated;
}
