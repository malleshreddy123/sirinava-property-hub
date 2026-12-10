import { PropertyRecord, PropertyUnitItem } from '../types/property';

export interface PropertyRateSummary {
  minRate: number;
  maxRate: number;
  avgRate: number;
  display: string;
}

export interface LocalityPriceStats {
  key: string;
  locality: string;
  city: string;
  currency: string;
  avgPricePerSqFt: number;
  minPricePerSqFt: number;
  maxPricePerSqFt: number;
  propertyCount: number;
  centroidLat: number;
  centroidLng: number;
  normalizedWeight: number;
}

export interface HeatmapPointDatum {
  propertyId: string;
  locality: string;
  city: string;
  position: [number, number];
  localityAvgRate: number;
  propertyAvgRate: number;
  weight: number;
}

export interface LocalityHeatmapData {
  localities: LocalityPriceStats[];
  points: HeatmapPointDatum[];
  minAvgRate: number;
  maxAvgRate: number;
  primaryCurrency: string;
}

export function getCurrencySymbol(currency: string): string {
  switch (currency) {
    case 'INR':
      return '₹';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    default:
      return `${currency} `;
  }
}

export function formatCurrencyPerSqFt(amount: number, currency = 'INR'): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  const rounded = Math.round(amount);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${getCurrencySymbol(currency)}${rounded.toLocaleString(locale)}/sq.ft.`;
}

export function formatMarkerSqFtRate(amount: number, currency = 'INR'): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  const rounded = Math.round(amount);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${getCurrencySymbol(currency).trim()} ${rounded.toLocaleString(locale)}`;
}

function parseNumericRate(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '');
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function isPlausibleUnitPrice(price: number, currency = 'INR'): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;
  if (currency === 'INR') {
    return price >= 500_000 && price <= 5_000_000_000;
  }
  return price >= 25_000 && price <= 500_000_000;
}

export function isPlausibleRatePerSqFt(rate: number, currency = 'INR'): boolean {
  if (!Number.isFinite(rate) || rate <= 0) return false;
  if (currency === 'INR') {
    return rate >= 400 && rate <= 150_000;
  }
  return rate >= 50 && rate <= 15_000;
}

export function formatCompactPriceToken(amount: number, currency = 'INR'): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'On Request';
  const sym = getCurrencySymbol(currency).trim();
  if (currency === 'INR') {
    if (amount >= 10_000_000) {
      return `${sym}${(amount / 10_000_000).toFixed(2)} Cr`;
    }
    if (amount >= 100_000) {
      return `${sym}${(amount / 100_000).toFixed(1)} L`;
    }
    return `${sym}${Math.round(amount).toLocaleString('en-IN')}`;
  }
  if (amount >= 1_000_000) {
    return `${sym}${(amount / 1_000_000).toFixed(2)}M`;
  }
  if (amount >= 1_000) {
    return `${sym}${Math.round(amount / 1_000)}K`;
  }
  return `${sym}${Math.round(amount).toLocaleString('en-US')}`;
}

export function isCorruptedPriceDisplay(display?: string, currency = 'INR'): boolean {
  const raw = (display || '').trim();
  if (!raw || /on request/i.test(raw)) return true;
  if (currency !== 'INR') return false;
  // Detect bare small rupee numbers like "₹225" (without L/Cr/Lac) or absurd values like "₹91999.70 Cr"
  const crMatches = Array.from(raw.matchAll(/([\d,.]+)\s*(?:cr|crore|crores)\b/gi));
  for (const m of crMatches) {
    const val = Number((m[1] || '').replace(/,/g, ''));
    if (!Number.isFinite(val) || val > 500) return true;
  }
  const bareRupeeMatches = Array.from(
    raw.matchAll(/₹\s*([\d,]+(?:\.\d+)?)(?!\s*(?:cr|crore|l\b|lac|lakh|k\b|m\b))/gi)
  );
  for (const m of bareRupeeMatches) {
    const val = Number((m[1] || '').replace(/,/g, ''));
    if (!Number.isFinite(val) || val < 500_000) return true;
  }
  return false;
}

export function getSanitizedPropertyMetrics(
  prop: PropertyRecord,
  liveUnits?: Array<Partial<PropertyUnitItem>>
): {
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
  minAreaSqFt: number;
  maxAreaSqFt: number;
} {
  const currency = prop.currency || 'INR';
  const maxUnitArea = prop.propertyType === 'Plot' ? 250_000 : 60_000;
  const minUnitArea = 200;

  const isValidArea = (n: number) =>
    Number.isFinite(n) && n >= minUnitArea && n <= maxUnitArea;

  const liveAreas = (liveUnits || [])
    .map((u) => Number(u.areaSqFt) || (u.plotSizeSqYards ? u.plotSizeSqYards * 9 : 0))
    .filter(isValidArea);

  const cfgAreas = (prop.flatConfigs || [])
    .map((c) =>
      Number(c.superBuiltUpSqFt) > 0
        ? Number(c.superBuiltUpSqFt)
        : c.plotSizeSqYards && Number(c.plotSizeSqYards) > 0
          ? Number(c.plotSizeSqYards) * 9
          : 0
    )
    .filter(isValidArea);

  let minAreaSqFt = isValidArea(prop.minAreaSqFt) ? Math.round(prop.minAreaSqFt) : 0;
  let maxAreaSqFt = isValidArea(prop.maxAreaSqFt) ? Math.round(prop.maxAreaSqFt) : 0;

  const referenceAreas = liveAreas.length > 0 ? liveAreas : cfgAreas;
  if (referenceAreas.length > 0) {
    const refMin = Math.round(Math.min(...referenceAreas));
    const refMax = Math.round(Math.max(...referenceAreas));
    if (
      minAreaSqFt <= 0 ||
      maxAreaSqFt <= 0 ||
      minAreaSqFt > maxAreaSqFt ||
      minAreaSqFt < refMin * 0.65 ||
      maxAreaSqFt > refMax * 1.55
    ) {
      minAreaSqFt = refMin;
      maxAreaSqFt = refMax;
    } else {
      minAreaSqFt = Math.min(minAreaSqFt, refMin);
      maxAreaSqFt = Math.max(maxAreaSqFt, refMax);
    }
  } else if (minAreaSqFt > maxAreaSqFt && maxAreaSqFt > 0) {
    const tmp = minAreaSqFt;
    minAreaSqFt = maxAreaSqFt;
    maxAreaSqFt = tmp;
  } else if (minAreaSqFt > 0 && maxAreaSqFt <= 0) {
    maxAreaSqFt = minAreaSqFt;
  } else if (maxAreaSqFt > 0 && minAreaSqFt <= 0) {
    minAreaSqFt = maxAreaSqFt;
  }

  const rawMinValid = isPlausibleUnitPrice(prop.minPrice, currency);
  const rawMaxValid = isPlausibleUnitPrice(prop.maxPrice, currency);
  const displayCorrupted = isCorruptedPriceDisplay(prop.priceDisplay, currency);

  if (
    rawMinValid &&
    rawMaxValid &&
    prop.minPrice <= prop.maxPrice &&
    !displayCorrupted
  ) {
    return {
      minPrice: prop.minPrice,
      maxPrice: prop.maxPrice,
      priceDisplay: prop.priceDisplay,
      minAreaSqFt,
      maxAreaSqFt,
    };
  }

  const livePrices = (liveUnits || [])
    .map((u) => Number(u.price))
    .filter((p) => isPlausibleUnitPrice(p, currency));

  const cfgPrices = (prop.flatConfigs || [])
    .flatMap((c) => [Number(c.allInclusivePrice), Number(c.basePrice)])
    .filter((p) => isPlausibleUnitPrice(p, currency));

  const parsedRate = parseNumericRate(prop.costSheet?.baseRatePerSqFt);
  const validRate =
    parsedRate !== null && isPlausibleRatePerSqFt(parsedRate, currency) ? parsedRate : null;

  const towerRates = (prop.towers || [])
    .flatMap((t) => [
      Number(t.baseRatePerSqFt),
      ...Object.values(t.planBaseRates || {}).map(Number),
    ])
    .filter((r) => isPlausibleRatePerSqFt(r, currency));

  let cleanMin = 0;
  let cleanMax = 0;

  if (livePrices.length > 0) {
    cleanMin = Math.min(...livePrices);
    cleanMax = Math.max(...livePrices);
  } else if (cfgPrices.length > 0) {
    cleanMin = Math.min(...cfgPrices);
    cleanMax = Math.max(...cfgPrices);
  } else if (towerRates.length > 0 && minAreaSqFt > 0) {
    cleanMin = Math.round(Math.min(...towerRates) * minAreaSqFt);
    cleanMax = Math.round(Math.max(...towerRates) * (maxAreaSqFt || minAreaSqFt));
  } else if (validRate !== null && minAreaSqFt > 0) {
    cleanMin = Math.round(validRate * minAreaSqFt);
    cleanMax = Math.round(validRate * (maxAreaSqFt || minAreaSqFt));
  } else {
    const validBounds = [
      rawMinValid ? prop.minPrice : 0,
      rawMaxValid ? prop.maxPrice : 0,
    ].filter((p) => p > 0);
    if (validBounds.length > 0) {
      cleanMin = Math.min(...validBounds);
      cleanMax = Math.max(...validBounds);
    }
  }

  if (!isPlausibleUnitPrice(cleanMin, currency)) cleanMin = 0;
  if (!isPlausibleUnitPrice(cleanMax, currency)) cleanMax = cleanMin;

  let priceDisplay = prop.priceDisplay || 'Price on Request';
  if (cleanMin > 0) {
    const loText = formatCompactPriceToken(cleanMin, currency);
    const hiText = formatCompactPriceToken(cleanMax, currency);
    priceDisplay =
      cleanMin === cleanMax || loText === hiText ? loText : `${loText} – ${hiText}`;
  } else if (displayCorrupted) {
    priceDisplay = 'Price on Request';
  }

  return {
    minPrice: cleanMin,
    maxPrice: cleanMax,
    priceDisplay,
    minAreaSqFt,
    maxAreaSqFt,
  };
}

export function getPropertyRatePerSqFt(prop: PropertyRecord): PropertyRateSummary {
  const rates: number[] = [];

  if (prop.flatConfigs.length > 0) {
    prop.flatConfigs.forEach((cfg) => {
      const effectiveAreaSqFt =
        cfg.superBuiltUpSqFt > 0
          ? cfg.superBuiltUpSqFt
          : cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
            ? cfg.plotSizeSqYards * 9
            : 0;
      const candidatePrice =
        isPlausibleUnitPrice(cfg.allInclusivePrice, prop.currency)
          ? cfg.allInclusivePrice
          : isPlausibleUnitPrice(cfg.basePrice, prop.currency)
            ? cfg.basePrice
            : 0;
      if (effectiveAreaSqFt > 0 && candidatePrice > 0) {
        const computed = candidatePrice / effectiveAreaSqFt;
        if (isPlausibleRatePerSqFt(computed, prop.currency)) {
          rates.push(computed);
        }
      }
    });
  }

  const towerBaseRates = (prop.towers || [])
    .map((t) => Number(t.baseRatePerSqFt))
    .filter((r) => isPlausibleRatePerSqFt(r, prop.currency));

  if (
    rates.length === 0 &&
    towerBaseRates.length === 0 &&
    prop.minAreaSqFt > 0 &&
    isPlausibleUnitPrice(prop.minPrice, prop.currency)
  ) {
    const rMin = prop.minPrice / prop.minAreaSqFt;
    if (isPlausibleRatePerSqFt(rMin, prop.currency)) {
      rates.push(rMin);
    }
    if (prop.maxAreaSqFt > 0 && isPlausibleUnitPrice(prop.maxPrice, prop.currency)) {
      const rMax = prop.maxPrice / prop.maxAreaSqFt;
      if (isPlausibleRatePerSqFt(rMax, prop.currency)) {
        rates.push(rMax);
      }
    }
  }

  if (rates.length === 0) {
    towerBaseRates.forEach((r) => rates.push(r));
    const parsedBase = parseNumericRate(prop.costSheet?.baseRatePerSqFt);
    if (parsedBase !== null && isPlausibleRatePerSqFt(parsedBase, prop.currency)) {
      rates.push(parsedBase);
    }
  }

  if (rates.length === 0) {
    return {
      minRate: Infinity,
      maxRate: 0,
      avgRate: 0,
      display: 'On Request',
    };
  }

  const minRate = Math.min(...rates);
  const maxRate = Math.max(...rates);
  const avgRate = rates.reduce((sum, r) => sum + r, 0) / rates.length;

  if (Math.round(minRate) === Math.round(maxRate)) {
    return {
      minRate,
      maxRate,
      avgRate,
      display: formatCurrencyPerSqFt(minRate, prop.currency),
    };
  }

  return {
    minRate,
    maxRate,
    avgRate,
    display: `${formatCurrencyPerSqFt(minRate, prop.currency).replace('/sq.ft.', '')} – ${formatCurrencyPerSqFt(maxRate, prop.currency)}`,
  };
}

export function computeLocalityHeatmapData(
  properties: PropertyRecord[]
): LocalityHeatmapData {
  interface Bucket {
    key: string;
    locality: string;
    city: string;
    currency: string;
    rates: number[];
    lats: number[];
    lngs: number[];
    props: Array<{ prop: PropertyRecord; avgRate: number }>;
  }

  const buckets: Record<string, Bucket> = {};

  properties.forEach((prop) => {
    if (!Number.isFinite(prop.lat) || !Number.isFinite(prop.lng)) return;
    const rateSummary = getPropertyRatePerSqFt(prop);
    if (!Number.isFinite(rateSummary.avgRate) || rateSummary.avgRate <= 0) return;

    const localityName = prop.locality?.trim() || prop.city?.trim() || 'Other';
    const cityName = prop.city?.trim() || '';
    const key = `${localityName.toLowerCase()}__${cityName.toLowerCase()}`;

    if (!buckets[key]) {
      buckets[key] = {
        key,
        locality: localityName,
        city: cityName,
        currency: prop.currency || 'INR',
        rates: [],
        lats: [],
        lngs: [],
        props: [],
      };
    }

    buckets[key].rates.push(rateSummary.avgRate);
    buckets[key].lats.push(prop.lat);
    buckets[key].lngs.push(prop.lng);
    buckets[key].props.push({ prop, avgRate: rateSummary.avgRate });
  });

  const rawLocalities = Object.values(buckets).map((b) => {
    const avgPricePerSqFt =
      b.rates.reduce((sum, r) => sum + r, 0) / b.rates.length;
    const centroidLat = b.lats.reduce((sum, v) => sum + v, 0) / b.lats.length;
    const centroidLng = b.lngs.reduce((sum, v) => sum + v, 0) / b.lngs.length;

    return {
      key: b.key,
      locality: b.locality,
      city: b.city,
      currency: b.currency,
      avgPricePerSqFt,
      minPricePerSqFt: Math.min(...b.rates),
      maxPricePerSqFt: Math.max(...b.rates),
      propertyCount: b.props.length,
      centroidLat,
      centroidLng,
      props: b.props,
    };
  });

  if (rawLocalities.length === 0) {
    return {
      localities: [],
      points: [],
      minAvgRate: 0,
      maxAvgRate: 0,
      primaryCurrency: properties[0]?.currency || 'INR',
    };
  }

  const allAvgs = rawLocalities.map((l) => l.avgPricePerSqFt);
  const minAvgRate = Math.min(...allAvgs);
  const maxAvgRate = Math.max(...allAvgs);
  const span = maxAvgRate - minAvgRate;

  const localities: LocalityPriceStats[] = rawLocalities
    .map(({ props: _props, ...rest }) => ({
      ...rest,
      normalizedWeight:
        span > 0 ? 0.25 + ((rest.avgPricePerSqFt - minAvgRate) / span) * 0.75 : 0.65,
    }))
    .sort((a, b) => b.avgPricePerSqFt - a.avgPricePerSqFt);

  const normalizedByKey: Record<string, number> = {};
  localities.forEach((loc) => {
    normalizedByKey[loc.key] = loc.normalizedWeight;
  });

  const points: HeatmapPointDatum[] = [];
  rawLocalities.forEach((loc) => {
    const weight = normalizedByKey[loc.key] ?? 0.65;
    loc.props.forEach(({ prop, avgRate }) => {
      points.push({
        propertyId: prop.id,
        locality: loc.locality,
        city: loc.city,
        position: [prop.lng, prop.lat],
        localityAvgRate: loc.avgPricePerSqFt,
        propertyAvgRate: avgRate,
        weight,
      });
    });
  });

  return {
    localities,
    points,
    minAvgRate,
    maxAvgRate,
    primaryCurrency: localities[0]?.currency || 'INR',
  };
}

export type MapZoneKey = 'all' | 'North' | 'East' | 'South' | 'West' | 'Central';

export const MAP_ZONE_ORDER: Array<Exclude<MapZoneKey, 'all'>> = [
  'North',
  'East',
  'South',
  'West',
  'Central',
];

export interface ZoneSummaryItem {
  zone: Exclude<MapZoneKey, 'all'>;
  count: number;
  minPrice: number;
  avgPrice: number;
  avgRatePerSqFt: number;
  centroidLat: number;
  centroidLng: number;
  currency: string;
}

export interface LocalityClusterItem {
  key: string;
  locality: string;
  city: string;
  count: number;
  minPrice: number;
  avgPrice: number;
  avgRatePerSqFt: number;
  centroidLat: number;
  centroidLng: number;
  currency: string;
  newLaunchCount: number;
  properties: PropertyRecord[];
}

export function formatCompactCurrencyShort(
  amount: number,
  currency = 'INR'
): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  const sym = getCurrencySymbol(currency).trim();
  if (currency === 'INR') {
    if (amount >= 1e7) {
      const cr = amount / 1e7;
      return `${sym}${cr >= 10 ? cr.toFixed(1) : cr.toFixed(2).replace(/\.?0+$/, '')} Cr`;
    }
    if (amount >= 1e5) {
      const lac = Math.round(amount / 1e5);
      return `${sym}${lac} L`;
    }
    return `${sym}${Math.round(amount / 1000)}K`;
  }
  if (amount >= 1e6) {
    return `${sym}${(amount / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (amount >= 1e3) {
    return `${sym}${Math.round(amount / 1e3)}K`;
  }
  return `${sym}${Math.round(amount)}`;
}

export function classifyPropertiesByZone(properties: PropertyRecord[]): {
  zoneByPropertyId: Record<string, Exclude<MapZoneKey, 'all'>>;
  zoneSummaries: ZoneSummaryItem[];
} {
  const validProps = properties.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)
  );
  const zoneByPropertyId: Record<string, Exclude<MapZoneKey, 'all'>> = {};
  if (validProps.length === 0) {
    return { zoneByPropertyId, zoneSummaries: [] };
  }

  const centerLat =
    validProps.reduce((sum, p) => sum + p.lat, 0) / validProps.length;
  const centerLng =
    validProps.reduce((sum, p) => sum + p.lng, 0) / validProps.length;
  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));

  const vectors = validProps.map((prop) => {
    const dLat = prop.lat - centerLat;
    const dLng = (prop.lng - centerLng) * cosLat;
    const dist = Math.hypot(dLat, dLng);
    return { prop, dLat, dLng, dist };
  });

  const avgDist =
    vectors.reduce((sum, v) => sum + v.dist, 0) / vectors.length;
  const centralRadius =
    validProps.length >= 4 && avgDist > 0.03
      ? Math.min(0.042, Math.max(0.018, avgDist * 0.45))
      : 0.012;

  interface ZoneBucket {
    zone: Exclude<MapZoneKey, 'all'>;
    props: PropertyRecord[];
    lats: number[];
    lngs: number[];
    prices: number[];
    rates: number[];
  }

  const buckets: Record<Exclude<MapZoneKey, 'all'>, ZoneBucket> = {
    North: { zone: 'North', props: [], lats: [], lngs: [], prices: [], rates: [] },
    East: { zone: 'East', props: [], lats: [], lngs: [], prices: [], rates: [] },
    South: { zone: 'South', props: [], lats: [], lngs: [], prices: [], rates: [] },
    West: { zone: 'West', props: [], lats: [], lngs: [], prices: [], rates: [] },
    Central: { zone: 'Central', props: [], lats: [], lngs: [], prices: [], rates: [] },
  };

  vectors.forEach(({ prop, dLat, dLng, dist }) => {
    let zone: Exclude<MapZoneKey, 'all'> = 'Central';
    if (dist > centralRadius) {
      if (Math.abs(dLat) >= Math.abs(dLng)) {
        zone = dLat >= 0 ? 'North' : 'South';
      } else {
        zone = dLng >= 0 ? 'East' : 'West';
      }
    }
    zoneByPropertyId[prop.id] = zone;
    const b = buckets[zone];
    b.props.push(prop);
    b.lats.push(prop.lat);
    b.lngs.push(prop.lng);
    const sanitizedMetrics = getSanitizedPropertyMetrics(prop);
    if (sanitizedMetrics.minPrice > 0) b.prices.push(sanitizedMetrics.minPrice);
    const rate = getPropertyRatePerSqFt(prop);
    if (Number.isFinite(rate.avgRate) && rate.avgRate > 0) {
      b.rates.push(rate.avgRate);
    }
  });

  const zoneSummaries: ZoneSummaryItem[] = MAP_ZONE_ORDER.map((zoneKey) => {
    const b = buckets[zoneKey];
    if (b.props.length === 0) return null;
    const centroidLat = b.lats.reduce((s, n) => s + n, 0) / b.lats.length;
    const centroidLng = b.lngs.reduce((s, n) => s + n, 0) / b.lngs.length;
    const minPrice = b.prices.length > 0 ? Math.min(...b.prices) : 0;
    const avgPrice =
      b.prices.length > 0
        ? b.prices.reduce((s, n) => s + n, 0) / b.prices.length
        : 0;
    const avgRatePerSqFt =
      b.rates.length > 0
        ? b.rates.reduce((s, n) => s + n, 0) / b.rates.length
        : 0;
    return {
      zone: zoneKey,
      count: b.props.length,
      minPrice,
      avgPrice,
      avgRatePerSqFt,
      centroidLat,
      centroidLng,
      currency: b.props[0]?.currency || 'INR',
    };
  }).filter((item): item is ZoneSummaryItem => item !== null);

  return { zoneByPropertyId, zoneSummaries };
}

export function computeLocalityClusters(
  properties: PropertyRecord[]
): LocalityClusterItem[] {
  interface ClusterBucket {
    key: string;
    locality: string;
    city: string;
    properties: PropertyRecord[];
    lats: number[];
    lngs: number[];
    prices: number[];
    rates: number[];
    newLaunchCount: number;
  }

  const buckets: Record<string, ClusterBucket> = {};
  properties.forEach((prop) => {
    if (!Number.isFinite(prop.lat) || !Number.isFinite(prop.lng)) return;
    const localityName = prop.locality?.trim() || prop.city?.trim() || 'Area';
    const cityName = prop.city?.trim() || '';
    const key = `${localityName.toLowerCase()}__${cityName.toLowerCase()}`;
    if (!buckets[key]) {
      buckets[key] = {
        key,
        locality: localityName,
        city: cityName,
        properties: [],
        lats: [],
        lngs: [],
        prices: [],
        rates: [],
        newLaunchCount: 0,
      };
    }
    const b = buckets[key];
    b.properties.push(prop);
    b.lats.push(prop.lat);
    b.lngs.push(prop.lng);
    const sanitizedMetrics = getSanitizedPropertyMetrics(prop);
    if (sanitizedMetrics.minPrice > 0) b.prices.push(sanitizedMetrics.minPrice);
    const rate = getPropertyRatePerSqFt(prop);
    if (Number.isFinite(rate.avgRate) && rate.avgRate > 0) {
      b.rates.push(rate.avgRate);
    }
    if (prop.possessionStatus === 'New Launch') {
      b.newLaunchCount += 1;
    }
  });

  return Object.values(buckets).map((b) => ({
    key: b.key,
    locality: b.locality,
    city: b.city,
    count: b.properties.length,
    minPrice: b.prices.length > 0 ? Math.min(...b.prices) : 0,
    avgPrice:
      b.prices.length > 0
        ? b.prices.reduce((s, n) => s + n, 0) / b.prices.length
        : 0,
    avgRatePerSqFt:
      b.rates.length > 0
        ? b.rates.reduce((s, n) => s + n, 0) / b.rates.length
        : 0,
    centroidLat: b.lats.reduce((s, n) => s + n, 0) / b.lats.length,
    centroidLng: b.lngs.reduce((s, n) => s + n, 0) / b.lngs.length,
    currency: b.properties[0]?.currency || 'INR',
    newLaunchCount: b.newLaunchCount,
    properties: b.properties,
  }));
}

export function formatPropertyScaleParts(prop: PropertyRecord): string[] {
  const parts: string[] = [];

  if (
    prop.propertyType !== 'Villa' &&
    prop.propertyType !== 'Plot' &&
    Number(prop.totalTowers) > 0
  ) {
    const t = Math.round(Number(prop.totalTowers));
    parts.push(`${t} ${t === 1 ? 'Tower' : 'Towers'}`);
  }

  if (Number(prop.totalUnits) > 0) {
    const u = Math.round(Number(prop.totalUnits));
    const unitWord =
      prop.propertyType === 'Villa'
        ? u === 1
          ? 'Villa'
          : 'Villas'
        : prop.propertyType === 'Plot'
          ? u === 1
            ? 'Plot'
            : 'Plots'
          : u === 1
            ? 'Unit'
            : 'Units';
    parts.push(`${u.toLocaleString()} ${unitWord}`);
  }

  const rawExtent = (prop.landExtent || '').trim();
  if (rawExtent) {
    parts.push(/^\d+(?:\.\d+)?$/.test(rawExtent) ? `${rawExtent} Acres` : rawExtent);
  }

  return parts;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTH_NAME_TO_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

interface ParsedMonthYear {
  year: number;
  monthIndex: number;
  sortKey: number;
  label: string;
}

function parseMonthYearString(raw?: string): ParsedMonthYear | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'tbd' || lower.includes('oc received')) {
    return null;
  }

  const monthYearMatch = trimmed.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[\s,/-]*(20\d{2})\b/i
  );
  if (monthYearMatch) {
    const mIdx = MONTH_NAME_TO_INDEX[monthYearMatch[1].toLowerCase()];
    const year = Number(monthYearMatch[2]);
    if (mIdx !== undefined && Number.isFinite(year)) {
      return {
        year,
        monthIndex: mIdx,
        sortKey: year * 12 + mIdx,
        label: `${SHORT_MONTHS[mIdx]} ${year}`,
      };
    }
  }

  const numericSlashMatch = trimmed.match(/\b(0?[1-9]|1[0-2])[/-](20\d{2})\b/);
  if (numericSlashMatch) {
    const mIdx = Number(numericSlashMatch[1]) - 1;
    const year = Number(numericSlashMatch[2]);
    return {
      year,
      monthIndex: mIdx,
      sortKey: year * 12 + mIdx,
      label: `${SHORT_MONTHS[mIdx]} ${year}`,
    };
  }

  const isoMatch = trimmed.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const mIdx = Number(isoMatch[2]) - 1;
    return {
      year,
      monthIndex: mIdx,
      sortKey: year * 12 + mIdx,
      label: `${SHORT_MONTHS[mIdx]} ${year}`,
    };
  }

  const quarterMatch = trimmed.match(/\bq([1-4])[\s-]*(20\d{2})\b/i);
  if (quarterMatch) {
    const mIdx = Number(quarterMatch[1]) * 3 - 1;
    const year = Number(quarterMatch[2]);
    return {
      year,
      monthIndex: mIdx,
      sortKey: year * 12 + mIdx,
      label: `${SHORT_MONTHS[mIdx]} ${year}`,
    };
  }

  const yearOnlyMatch = trimmed.match(/\b(20\d{2})\b/);
  if (yearOnlyMatch) {
    const year = Number(yearOnlyMatch[1]);
    return {
      year,
      monthIndex: 11,
      sortKey: year * 12 + 11,
      label: `Dec ${year}`,
    };
  }

  return null;
}

export function formatPropertyPossessionMonthYear(prop: PropertyRecord): string {
  const towerParsed = (prop.towers || [])
    .map((t) => parseMonthYearString(t.completionDate))
    .filter((item): item is ParsedMonthYear => item !== null)
    .sort((a, b) => a.sortKey - b.sortKey);

  if (towerParsed.length > 0) {
    const earliest = towerParsed[0];
    const latest = towerParsed[towerParsed.length - 1];
    return earliest.sortKey === latest.sortKey
      ? earliest.label
      : `${earliest.label} – ${latest.label}`;
  }

  const textSources = [prop.description || '', prop.costSheet?.otherCharges || ''];
  for (const text of textSources) {
    if (!text) continue;
    const contextMatch = text.match(
      /(?:possession|handover|completion|expected|delivery)[^.\n]{0,45}/i
    );
    if (contextMatch) {
      const parsedFromDesc = parseMonthYearString(contextMatch[0]);
      if (parsedFromDesc) return parsedFromDesc.label;
    }
  }

  const hasOcReceived = (prop.towers || []).some((t) =>
    (t.completionDate || '').toLowerCase().includes('oc received')
  );
  if (prop.possessionStatus === 'Ready to Move' || hasOcReceived) {
    return 'Ready (OC Received)';
  }

  const offsetYears = prop.possessionStatus === 'New Launch' ? 3 : 2;
  const estYear = new Date().getFullYear() + offsetYears;
  return `Dec ${estYear}`;
}

export function buildProjectWhatsAppUrl(
  prop: PropertyRecord,
  targetPhone?: string
): string {
  const possessionMonthYear = formatPropertyPossessionMonthYear(prop);
  const scale = formatPropertyScaleParts(prop).join(' · ');
  const projectUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/projects/${encodeURIComponent(prop.id)}`
      : '';

  const sanitizedPriceDisplay = getSanitizedPropertyMetrics(prop).priceDisplay;
  const lines = [
    `Hi, I'm interested in *${prop.title}* by ${prop.developer}.`,
    `Location: ${prop.locality}, ${prop.city}`,
    `Type: ${prop.propertyType} · Price: ${sanitizedPriceDisplay}`,
    `Possession: ${prop.possessionStatus}${
      possessionMonthYear ? ` (${possessionMonthYear})` : ''
    }`,
    scale ? `Scale: ${scale}` : '',
    prop.reraId ? `RERA ID: ${prop.reraId}` : '',
    projectUrl ? `Project Link: ${projectUrl}` : '',
    '',
    'Please share available units, floor plans, and the cost sheet.',
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));

  const digits = (targetPhone || '').replace(/[^\d]/g, '');
  const base = digits.length >= 10 ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildMultiProjectWhatsAppUrl(params: {
  selectedProperties: PropertyRecord[];
  intent?: 'buy' | 'invest' | null;
  city?: string;
  propertyType?: string;
  locality?: string;
  budgetLabel?: string;
  paymentPlanLabel?: string;
  timelineLabel?: string;
  buyerName?: string;
  buyerPhone?: string;
  targetPhone?: string;
}): string {
  const {
    selectedProperties,
    intent,
    city,
    propertyType,
    locality,
    budgetLabel,
    paymentPlanLabel,
    timelineLabel,
    buyerName,
    buyerPhone,
    targetPhone,
  } = params;

  const lines: string[] = [
    `Hi Sirinava Estates team,`,
    `I'm looking to ${intent === 'invest' ? 'invest in' : 'buy'} a property with these preferences:`,
    city ? `City: ${city}` : '',
    propertyType && propertyType !== 'all' ? `Type: ${propertyType}` : '',
    locality && locality !== 'Any' ? `Locality: ${locality}` : '',
    budgetLabel ? `Budget: ${budgetLabel}` : '',
    paymentPlanLabel ? `Payment Plan: ${paymentPlanLabel}` : '',
    timelineLabel ? `Timeline: ${timelineLabel}` : '',
    buyerName?.trim() ? `Name: ${buyerName.trim()}` : '',
    buyerPhone?.trim() ? `Phone: ${buyerPhone.trim()}` : '',
  ].filter(Boolean);

  if (selectedProperties.length > 0) {
    lines.push('', `Selected Projects (${selectedProperties.length}):`);
    selectedProperties.forEach((prop, idx) => {
      const possession = formatPropertyPossessionMonthYear(prop);
      const projectUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/projects/${encodeURIComponent(prop.id)}`
          : '';
      const sanitizedPriceDisplay = getSanitizedPropertyMetrics(prop).priceDisplay;
      lines.push(
        `${idx + 1}. *${prop.title}* (${prop.locality}, ${prop.city}) — ${sanitizedPriceDisplay}${
          possession ? ` · Possession: ${possession}` : ''
        }${prop.reraId ? ` · RERA: ${prop.reraId}` : ''}${projectUrl ? ` · ${projectUrl}` : ''}`
      );
    });
  }

  lines.push('', 'Please share available units, floor plans, payment schedules, and cost sheets.');

  const digits = (targetPhone || '').replace(/[^\d]/g, '');
  const base = digits.length >= 10 ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(lines.join('\n'))}`;
}


