import { PropertyRecord } from '../types/property';
import {
  formatCurrencyPerSqFt,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from './propertyMetrics';

export interface TopAreaSummary {
  id: string;
  city: string;
  locality: string;
  corridorKicker: string;
  projectCount: number;
  projects: PropertyRecord[];
  featuredProjects: PropertyRecord[];
  remainingCount: number;
  coverImage: string;
  startingPriceDisplay: string | null;
  avgRateDisplay: string | null;
  centerCoords: { lat: number; lng: number } | null;
}

const CORRIDOR_KICKER_MAP: Record<string, string> = {
  kokapet: 'NEHRU ORR · NEOPOLIS SEZ',
  'financial district': 'ORR TECH CORRIDOR · WIPRO CIRCLE',
  narsingi: 'ORR EXIT 18 · PUPPALAGUDA LINK',
  tellapur: 'OUTER RING ROAD · KOLLUR CORRIDOR',
  gachibowli: 'RAIDURG METRO · IT & FINANCIAL HUB',
  nanakramguda: 'ORR · FINANCIAL & IT DISTRICT',
  kondapur: 'HITEC CITY · BOTANICAL CORRIDOR',
  madhapur: 'BLUE LINE METRO · CYBER TOWERS',
  puppalaguda: 'ORR CORRIDOR · KHAJAGUDA LINK',
  khajaguda: 'ORR TECH HUB · GACHIBOWLI LINK',
  kollur: 'ORR EXIT 2 · WEST GROWTH CORRIDOR',
  whitefield: 'PURPLE LINE METRO · ITPL',
  'varthur road': 'ORR · WHITEFIELD-SARJAPUR LINK',
  varthur: 'ORR · WHITEFIELD-SARJAPUR LINK',
  'sarjapur road': 'ORR TECH CORRIDOR · WIPRO SEZ',
  sarjapur: 'ORR TECH CORRIDOR · WIPRO SEZ',
  indiranagar: 'PURPLE LINE METRO · 100 FEET ROAD',
  sadashivanagar: 'CENTRAL NORTH · SANKEY TANK',
  hebbal: 'AIRPORT EXPRESSWAY · OUTER RING ROAD',
  yelahanka: 'NORTH TECH CORRIDOR · AIRPORT LINK',
  electronic: 'HOSUR EXPRESSWAY · PHASE 1 SEZ',
  'electronic city': 'YELLOW LINE METRO · IT HUB',
  thanisandra: 'MANYATA TECH CORRIDOR · NORTH ORR',
  devanahalli: 'KEMPEGOWDA AIRPORT · AEROSPACE SEZ',
  bellandur: 'ORR TECH CORRIDOR · ECO SPACE',
  hsr: 'HSR LAYOUT · ORR CONNECTOR',
  'hsr layout': 'ORR SOUTH · STARTUP CORRIDOR',
};

const FALLBACK_LOCAL_COVER_IMAGES = [
  '/src/assets/images/elevation_skyline_residences_1795283065022.jpg',
  '/src/assets/images/elevation_courtyard_villas_1795283064609.jpg',
  '/src/assets/images/news_lead_skyline_1795689822904.jpg',
  '/src/assets/images/news_metro_infra_1795689823372.jpg',
];

export function normalizeCityKey(city?: string): string {
  const c = (city || '').trim().toLowerCase();
  if (!c) return '';
  if (c === 'bangalore' || c === 'bengaluru') return 'bengaluru';
  return c;
}

export function formatCityDisplayLabel(city?: string): string {
  const trimmed = (city || '').trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase() === 'bangalore') return 'Bangalore';
  if (trimmed.toLowerCase() === 'bengaluru') return 'Bengaluru';
  return trimmed;
}

function formatCompactRupeePrice(amount: number, currency = 'INR'): string {
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const sym = currency === 'USD' ? '$' : currency === 'AED' ? 'AED ' : '₹';
  if (currency !== 'INR') {
    if (amount >= 1_000_000) return `${sym}${(amount / 1_000_000).toFixed(2)}M`;
    if (amount >= 1_000) return `${sym}${Math.round(amount / 1_000)}K`;
    return `${sym}${Math.round(amount).toLocaleString()}`;
  }
  if (amount >= 10_000_000) {
    return `${sym}${(amount / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`;
  }
  if (amount >= 100_000) {
    return `${sym}${(amount / 100_000).toFixed(1).replace(/\.0$/, '')} L`;
  }
  return `${sym}${Math.round(amount).toLocaleString('en-IN')}`;
}

function resolveCorridorKicker(
  locality: string,
  city: string,
  projects: PropertyRecord[]
): string {
  const key = locality.trim().toLowerCase();
  if (CORRIDOR_KICKER_MAP[key]) {
    return CORRIDOR_KICKER_MAP[key];
  }

  for (const [pattern, kicker] of Object.entries(CORRIDOR_KICKER_MAP)) {
    if (key.includes(pattern) || pattern.includes(key)) {
      return kicker;
    }
  }

  // Derive dynamically from real location highlights on live properties in this locality
  const highlights: string[] = [];
  for (const p of projects) {
    for (const h of p.locationHighlights || []) {
      const cat = (h.category || '').toLowerCase();
      if (
        cat.includes('transit') ||
        cat.includes('metro') ||
        cat.includes('tech') ||
        cat.includes('it') ||
        cat.includes('highway') ||
        cat.includes('business') ||
        cat.includes('airport')
      ) {
        const cleanName = (h.name || '').trim();
        if (cleanName && !highlights.includes(cleanName)) {
          highlights.push(cleanName);
        }
      }
      if (highlights.length >= 2) break;
    }
    if (highlights.length >= 2) break;
  }

  if (highlights.length > 0) {
    return highlights
      .slice(0, 2)
      .map((item) => item.toUpperCase())
      .join(' · ');
  }

  return `${(city || 'PRIME').toUpperCase()} GROWTH CORRIDOR`;
}

function isUsableCoverUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    trimmed.includes('unsplash.com') ||
    trimmed.includes('picsum.photos') ||
    trimmed.includes('via.placeholder')
  ) {
    return false;
  }
  return true;
}

export function extractTopAreasCities(properties: PropertyRecord[]): string[] {
  const cityMap = new Map<string, { label: string; count: number }>();
  for (const prop of properties) {
    const raw = (prop.city || '').trim();
    if (!raw) continue;
    const key = normalizeCityKey(raw);
    const existing = cityMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      cityMap.set(key, { label: formatCityDisplayLabel(raw), count: 1 });
    }
  }

  return Array.from(cityMap.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((entry) => entry.label);
}

export function buildTopAreasForCity(
  properties: PropertyRecord[],
  selectedCity: string
): TopAreaSummary[] {
  const normalizedTargetCity =
    selectedCity && selectedCity !== 'all' ? normalizeCityKey(selectedCity) : 'all';

  const scoped = properties.filter((prop) => {
    if (normalizedTargetCity === 'all') return true;
    return normalizeCityKey(prop.city) === normalizedTargetCity;
  });

  const groups = new Map<
    string,
    {
      city: string;
      locality: string;
      projects: PropertyRecord[];
    }
  >();

  for (const prop of scoped) {
    const rawLocality = (prop.locality || '').trim() || 'Prime Corridor';
    const rawCity = formatCityDisplayLabel(prop.city) || 'Hyderabad';
    const groupKey = `${normalizeCityKey(rawCity)}::${rawLocality.toLowerCase()}`;

    const existing = groups.get(groupKey);
    if (existing) {
      existing.projects.push(prop);
    } else {
      groups.set(groupKey, {
        city: rawCity,
        locality: rawLocality,
        projects: [prop],
      });
    }
  }

  const summaries: TopAreaSummary[] = Array.from(groups.entries()).map(
    ([groupKey, group], idx) => {
      const sortedProjects = [...group.projects].sort((a, b) => {
        const score = (p: PropertyRecord) =>
          (p.isGroupBuyEnabled ? 4 : 0) +
          (p.microsite?.enabled ? 3 : 0) +
          (isUsableCoverUrl(p.coverImage) ? 2 : 0) +
          (p.totalUnits > 0 ? 1 : 0);
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return (b.totalUnits || 0) - (a.totalUnits || 0);
      });

      const featuredProjects = sortedProjects.slice(0, 3);
      const remainingCount = Math.max(0, sortedProjects.length - featuredProjects.length);

      const coverCandidate = sortedProjects.find((p) => isUsableCoverUrl(p.coverImage))?.coverImage;
      const coverImage =
        coverCandidate ||
        FALLBACK_LOCAL_COVER_IMAGES[idx % FALLBACK_LOCAL_COVER_IMAGES.length];

      let minValidPrice = Infinity;
      let rateSum = 0;
      let rateCount = 0;
      let latSum = 0;
      let lngSum = 0;
      let coordCount = 0;
      const currency = sortedProjects[0]?.currency || 'INR';

      for (const p of sortedProjects) {
        const metrics = getSanitizedPropertyMetrics(p);
        if (metrics.minPrice > 0 && metrics.minPrice < minValidPrice) {
          minValidPrice = metrics.minPrice;
        }
        const rateSummary = getPropertyRatePerSqFt(p);
        if (rateSummary.avgRate > 0) {
          rateSum += rateSummary.avgRate;
          rateCount += 1;
        }
        if (Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0)) {
          latSum += p.lat;
          lngSum += p.lng;
          coordCount += 1;
        }
      }

      const startingPriceDisplay =
        Number.isFinite(minValidPrice) && minValidPrice > 0
          ? `From ${formatCompactRupeePrice(minValidPrice, currency)}`
          : null;

      const avgRateDisplay =
        rateCount > 0
          ? `Avg ${formatCurrencyPerSqFt(Math.round(rateSum / rateCount), currency)}`
          : null;

      const centerCoords =
        coordCount > 0
          ? {
              lat: Number((latSum / coordCount).toFixed(5)),
              lng: Number((lngSum / coordCount).toFixed(5)),
            }
          : null;

      return {
        id: groupKey,
        city: group.city,
        locality: group.locality,
        corridorKicker: resolveCorridorKicker(group.locality, group.city, sortedProjects),
        projectCount: sortedProjects.length,
        projects: sortedProjects,
        featuredProjects,
        remainingCount,
        coverImage,
        startingPriceDisplay,
        avgRateDisplay,
        centerCoords,
      };
    }
  );

  // Rank corridors with highest inventory & flagship developments first
  return summaries.sort((a, b) => {
    if (b.projectCount !== a.projectCount) return b.projectCount - a.projectCount;
    return a.locality.localeCompare(b.locality);
  });
}
