import { PropertyRecord } from '../types/property';
import { getCurrencySymbol, getPropertyRatePerSqFt } from './propertyMetrics';

export type DistributionUnit = 'property' | 'config';

export interface PriceDistributionBucket {
  id: string;
  label: string;
  minPrice: number;
  maxPrice: number;
  count: number;
  sharePct: number;
  avgRatePerSqFt: number;
  avgAreaSqFt: number;
  propertyIds: string[];
}

export interface LocalityTrendDatum {
  key: string;
  locality: string;
  city: string;
  label: string;
  avgPricePerSqFt: number;
  minPricePerSqFt: number;
  maxPricePerSqFt: number;
  avgMidPrice: number;
  propertyCount: number;
  totalUnits: number;
  deltaFromAvgPct: number;
}

export interface CityTrendDatum {
  city: string;
  avgPricePerSqFt: number;
  minPricePerSqFt: number;
  maxPricePerSqFt: number;
  medianPrice: number;
  propertyCount: number;
  totalUnits: number;
}

export interface BhkTrendDatum {
  bhk: string;
  avgPricePerSqFt: number;
  avgPrice: number;
  avgAreaSqFt: number;
  configCount: number;
  propertyCount: number;
}

export interface PossessionTrendDatum {
  status: string;
  avgPricePerSqFt: number;
  medianPrice: number;
  propertyCount: number;
  totalUnits: number;
}

export interface MarketScatterDatum {
  id: string;
  title: string;
  locality: string;
  city: string;
  propertyType: string;
  possessionStatus: string;
  avgAreaSqFt: number;
  avgRatePerSqFt: number;
  midPrice: number;
  priceDisplay: string;
  property: PropertyRecord;
}

export interface MarketTrendsAnalytics {
  primaryCurrency: string;
  hasMixedCurrencies: boolean;
  availableCurrencies: string[];
  totalDevelopments: number;
  totalUnits: number;
  totalLocalities: number;
  totalCities: number;
  medianPrice: number;
  p25Price: number;
  p75Price: number;
  minPrice: number;
  maxPrice: number;
  avgRatePerSqFt: number;
  medianRatePerSqFt: number;
  minRatePerSqFt: number;
  maxRatePerSqFt: number;
  medianAreaSqFt: number;
  priceDistribution: PriceDistributionBucket[];
  localityTrends: LocalityTrendDatum[];
  cityTrends: CityTrendDatum[];
  bhkTrends: BhkTrendDatum[];
  possessionTrends: PossessionTrendDatum[];
  scatterPoints: MarketScatterDatum[];
}

export function formatCompactCurrency(
  amount: number,
  currency = 'INR'
): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  const sym = getCurrencySymbol(currency);

  if (currency === 'INR') {
    if (amount >= 10_000_000) {
      const cr = amount / 10_000_000;
      const formatted = cr >= 10 ? cr.toFixed(1) : cr.toFixed(2);
      return `${sym}${formatted.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} Cr`;
    }
    if (amount >= 100_000) {
      const l = amount / 100_000;
      return `${sym}${l.toFixed(1).replace(/\.0$/, '')} L`;
    }
    return `${sym}${Math.round(amount).toLocaleString('en-US')}`;
  }

  if (amount >= 1_000_000) {
    const m = amount / 1_000_000;
    return `${sym}${m.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}M`;
  }
  if (amount >= 1_000) {
    const k = amount / 1_000;
    return `${sym}${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${sym}${Math.round(amount).toLocaleString('en-US')}`;
}

function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

function getPropertyMidPrice(prop: PropertyRecord): number {
  if (prop.minPrice > 0 && prop.maxPrice > 0) {
    return (prop.minPrice + prop.maxPrice) / 2;
  }
  return Math.max(prop.minPrice || 0, prop.maxPrice || 0);
}

function getPropertyMidArea(prop: PropertyRecord): number {
  if (prop.minAreaSqFt > 0 && prop.maxAreaSqFt > 0) {
    return (prop.minAreaSqFt + prop.maxAreaSqFt) / 2;
  }
  return Math.max(prop.minAreaSqFt || 0, prop.maxAreaSqFt || 0);
}

function pickNiceBucketStep(span: number, currency: string): number {
  const rawStep = Math.max(span / 5, 1);
  const candidates =
    currency === 'INR'
      ? [
          1_000_000, // 10L
          2_500_000, // 25L
          5_000_000, // 50L
          7_500_000, // 75L
          10_000_000, // 1Cr
          15_000_000, // 1.5Cr
          20_000_000, // 2Cr
          25_000_000, // 2.5Cr
          50_000_000, // 5Cr
          100_000_000, // 10Cr
        ]
      : [
          50_000,
          100_000,
          200_000,
          250_000,
          500_000,
          1_000_000,
          2_500_000,
          5_000_000,
          10_000_000,
        ];

  for (const step of candidates) {
    if (step >= rawStep) return step;
  }
  return candidates[candidates.length - 1];
}

function normalizeBhkBucket(rawBhk: string): string {
  const match = rawBhk.match(/(\d+)\s*bhk/i);
  if (match) {
    const n = Number(match[1]);
    if (n >= 5) return '5+ BHK';
    return `${n} BHK`;
  }
  const trimmed = rawBhk.trim();
  return trimmed || 'Other';
}

export function computeMarketTrendsAnalytics(
  properties: PropertyRecord[],
  options: {
    city?: string;
    propertyType?: string;
    distributionUnit?: DistributionUnit;
  } = {}
): MarketTrendsAnalytics {
  const {
    city = 'all',
    propertyType = 'all',
    distributionUnit = 'property',
  } = options;

  const filtered = properties.filter((p) => {
    if (
      city !== 'all' &&
      (p.city || '').trim().toLowerCase() !== city.trim().toLowerCase()
    ) {
      return false;
    }
    if (propertyType !== 'all' && p.propertyType !== propertyType) return false;
    return true;
  });

  const currencyCounts: Record<string, number> = {};
  filtered.forEach((p) => {
    const curr = p.currency || 'INR';
    currencyCounts[curr] = (currencyCounts[curr] || 0) + 1;
  });
  const availableCurrencies = Object.keys(currencyCounts).sort(
    (a, b) => currencyCounts[b] - currencyCounts[a]
  );
  const primaryCurrency = availableCurrencies[0] || 'INR';
  const hasMixedCurrencies = availableCurrencies.length > 1;

  // Keep monetary/rate aggregations aligned to primary currency if mixed currencies exist
  const normalizedSet = hasMixedCurrencies
    ? filtered.filter((p) => (p.currency || 'INR') === primaryCurrency)
    : filtered;

  const validPrices = normalizedSet
    .map(getPropertyMidPrice)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  const validRates = normalizedSet
    .map((p) => getPropertyRatePerSqFt(p).avgRate)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  const validAreas = normalizedSet
    .map(getPropertyMidArea)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  const totalUnits = filtered.reduce(
    (sum, p) => sum + (p.totalUnits > 0 ? p.totalUnits : p.flatConfigs.length || 0),
    0
  );

  const medianPrice = computePercentile(validPrices, 0.5);
  const p25Price = computePercentile(validPrices, 0.25);
  const p75Price = computePercentile(validPrices, 0.75);
  const minPrice = validPrices[0] || 0;
  const maxPrice = validPrices[validPrices.length - 1] || 0;

  const avgRatePerSqFt =
    validRates.length > 0
      ? validRates.reduce((sum, r) => sum + r, 0) / validRates.length
      : 0;
  const medianRatePerSqFt = computePercentile(validRates, 0.5);
  const minRatePerSqFt = validRates[0] || 0;
  const maxRatePerSqFt = validRates[validRates.length - 1] || 0;
  const medianAreaSqFt = computePercentile(validAreas, 0.5);

  // 1. Price Distribution Buckets
  interface PriceSample {
    propertyId: string;
    price: number;
    ratePerSqFt: number;
    areaSqFt: number;
  }

  const samples: PriceSample[] = [];
  normalizedSet.forEach((prop) => {
    const propRate = getPropertyRatePerSqFt(prop).avgRate;
    if (distributionUnit === 'config' && prop.flatConfigs.length > 0) {
      prop.flatConfigs.forEach((cfg) => {
        const cfgPrice =
          cfg.allInclusivePrice > 0 ? cfg.allInclusivePrice : cfg.basePrice;
        if (!Number.isFinite(cfgPrice) || cfgPrice <= 0) return;
        const cfgArea =
          cfg.superBuiltUpSqFt > 0 ? cfg.superBuiltUpSqFt : cfg.carpetAreaSqFt;
        const cfgRate =
          cfgArea > 0 ? cfgPrice / cfgArea : propRate;
        samples.push({
          propertyId: prop.id,
          price: cfgPrice,
          ratePerSqFt: Number.isFinite(cfgRate) ? cfgRate : 0,
          areaSqFt: cfgArea || getPropertyMidArea(prop),
        });
      });
    } else {
      const midPrice = getPropertyMidPrice(prop);
      if (midPrice > 0) {
        samples.push({
          propertyId: prop.id,
          price: midPrice,
          ratePerSqFt: Number.isFinite(propRate) ? propRate : 0,
          areaSqFt: getPropertyMidArea(prop),
        });
      }
    }
  });

  const priceDistribution: PriceDistributionBucket[] = [];
  if (samples.length > 0) {
    const samplePrices = samples.map((s) => s.price);
    const sMin = Math.min(...samplePrices);
    const sMax = Math.max(...samplePrices);
    const span = sMax - sMin;

    if (span === 0) {
      const rateVals = samples.map((s) => s.ratePerSqFt).filter((r) => r > 0);
      const areaVals = samples.map((s) => s.areaSqFt).filter((a) => a > 0);
      priceDistribution.push({
        id: 'bucket-0',
        label: formatCompactCurrency(sMin, primaryCurrency),
        minPrice: sMin,
        maxPrice: sMax,
        count: samples.length,
        sharePct: 100,
        avgRatePerSqFt:
          rateVals.length > 0
            ? Math.round(rateVals.reduce((a, b) => a + b, 0) / rateVals.length)
            : 0,
        avgAreaSqFt:
          areaVals.length > 0
            ? Math.round(areaVals.reduce((a, b) => a + b, 0) / areaVals.length)
            : 0,
        propertyIds: Array.from(new Set(samples.map((s) => s.propertyId))),
      });
    } else {
      const step = pickNiceBucketStep(span, primaryCurrency);
      const start = Math.floor(sMin / step) * step;
      const bucketCount = Math.min(7, Math.max(4, Math.ceil((sMax - start) / step)));

      for (let i = 0; i < bucketCount; i += 1) {
        const lo = start + i * step;
        const hi = lo + step;
        const isLast = i === bucketCount - 1;
        const matched = samples.filter((s) =>
          isLast ? s.price >= lo : s.price >= lo && s.price < hi
        );

        const rateVals = matched.map((s) => s.ratePerSqFt).filter((r) => r > 0);
        const areaVals = matched.map((s) => s.areaSqFt).filter((a) => a > 0);
        const label =
          lo === 0
            ? `< ${formatCompactCurrency(hi, primaryCurrency)}`
            : isLast && sMax > hi
              ? `${formatCompactCurrency(lo, primaryCurrency)}+`
              : `${formatCompactCurrency(lo, primaryCurrency)}–${formatCompactCurrency(hi, primaryCurrency)}`;

        priceDistribution.push({
          id: `bucket-${i}`,
          label,
          minPrice: lo,
          maxPrice: isLast ? Math.max(hi, sMax) : hi,
          count: matched.length,
          sharePct: Math.round((matched.length / samples.length) * 100),
          avgRatePerSqFt:
            rateVals.length > 0
              ? Math.round(rateVals.reduce((a, b) => a + b, 0) / rateVals.length)
              : 0,
          avgAreaSqFt:
            areaVals.length > 0
              ? Math.round(areaVals.reduce((a, b) => a + b, 0) / areaVals.length)
              : 0,
          propertyIds: Array.from(new Set(matched.map((s) => s.propertyId))),
        });
      }
    }
  }

  // 2. Locality Cost-per-SqFt Trends
  const localityBuckets: Record<
    string,
    {
      locality: string;
      city: string;
      rates: number[];
      prices: number[];
      units: number;
      count: number;
    }
  > = {};

  const cityBuckets: Record<
    string,
    {
      city: string;
      rates: number[];
      prices: number[];
      units: number;
      count: number;
    }
  > = {};

  const bhkBuckets: Record<
    string,
    {
      bhk: string;
      rates: number[];
      prices: number[];
      areas: number[];
      propertyIds: Set<string>;
      count: number;
    }
  > = {};

  const possessionBuckets: Record<
    string,
    {
      status: string;
      rates: number[];
      prices: number[];
      units: number;
      count: number;
    }
  > = {};

  const scatterPoints: MarketScatterDatum[] = [];

  normalizedSet.forEach((prop) => {
    const localityName = prop.locality?.trim() || prop.city?.trim() || 'Other';
    const cityName = prop.city?.trim() || 'Unknown';
    const locKey = `${localityName.toLowerCase()}__${cityName.toLowerCase()}`;
    const rateSummary = getPropertyRatePerSqFt(prop);
    const hasRate = Number.isFinite(rateSummary.avgRate) && rateSummary.avgRate > 0;
    const midPrice = getPropertyMidPrice(prop);
    const midArea = getPropertyMidArea(prop);
    const units = prop.totalUnits > 0 ? prop.totalUnits : prop.flatConfigs.length || 0;

    if (!localityBuckets[locKey]) {
      localityBuckets[locKey] = {
        locality: localityName,
        city: cityName,
        rates: [],
        prices: [],
        units: 0,
        count: 0,
      };
    }
    localityBuckets[locKey].count += 1;
    localityBuckets[locKey].units += units;
    if (hasRate) localityBuckets[locKey].rates.push(rateSummary.avgRate);
    if (midPrice > 0) localityBuckets[locKey].prices.push(midPrice);

    if (!cityBuckets[cityName]) {
      cityBuckets[cityName] = {
        city: cityName,
        rates: [],
        prices: [],
        units: 0,
        count: 0,
      };
    }
    cityBuckets[cityName].count += 1;
    cityBuckets[cityName].units += units;
    if (hasRate) cityBuckets[cityName].rates.push(rateSummary.avgRate);
    if (midPrice > 0) cityBuckets[cityName].prices.push(midPrice);

    const statusKey = prop.possessionStatus || 'Other';
    if (!possessionBuckets[statusKey]) {
      possessionBuckets[statusKey] = {
        status: statusKey,
        rates: [],
        prices: [],
        units: 0,
        count: 0,
      };
    }
    possessionBuckets[statusKey].count += 1;
    possessionBuckets[statusKey].units += units;
    if (hasRate) possessionBuckets[statusKey].rates.push(rateSummary.avgRate);
    if (midPrice > 0) possessionBuckets[statusKey].prices.push(midPrice);

    prop.flatConfigs.forEach((cfg) => {
      const bhkKey = normalizeBhkBucket(cfg.bhk || cfg.label);
      if (!bhkBuckets[bhkKey]) {
        bhkBuckets[bhkKey] = {
          bhk: bhkKey,
          rates: [],
          prices: [],
          areas: [],
          propertyIds: new Set(),
          count: 0,
        };
      }
      const cfgPrice =
        cfg.allInclusivePrice > 0 ? cfg.allInclusivePrice : cfg.basePrice;
      const cfgArea =
        cfg.superBuiltUpSqFt > 0 ? cfg.superBuiltUpSqFt : cfg.carpetAreaSqFt;
      bhkBuckets[bhkKey].count += 1;
      bhkBuckets[bhkKey].propertyIds.add(prop.id);
      if (cfgPrice > 0) bhkBuckets[bhkKey].prices.push(cfgPrice);
      if (cfgArea > 0) bhkBuckets[bhkKey].areas.push(cfgArea);
      if (cfgPrice > 0 && cfgArea > 0) {
        bhkBuckets[bhkKey].rates.push(cfgPrice / cfgArea);
      }
    });

    if (hasRate && midArea > 0 && midPrice > 0) {
      scatterPoints.push({
        id: prop.id,
        title: prop.title,
        locality: localityName,
        city: cityName,
        propertyType: prop.propertyType,
        possessionStatus: prop.possessionStatus,
        avgAreaSqFt: Math.round(midArea),
        avgRatePerSqFt: Math.round(rateSummary.avgRate),
        midPrice,
        priceDisplay: prop.priceDisplay,
        property: prop,
      });
    }
  });

  const uniqueCitiesCount = Object.keys(cityBuckets).length;

  const localityTrends: LocalityTrendDatum[] = Object.entries(localityBuckets)
    .filter(([, b]) => b.rates.length > 0)
    .map(([key, b]) => {
      const avg = b.rates.reduce((sum, r) => sum + r, 0) / b.rates.length;
      const avgMidPrice =
        b.prices.length > 0
          ? b.prices.reduce((sum, p) => sum + p, 0) / b.prices.length
          : 0;
      const deltaFromAvgPct =
        avgRatePerSqFt > 0
          ? Math.round(((avg - avgRatePerSqFt) / avgRatePerSqFt) * 1000) / 10
          : 0;
      return {
        key,
        locality: b.locality,
        city: b.city,
        label:
          uniqueCitiesCount > 1 && b.city
            ? `${b.locality} (${b.city})`
            : b.locality,
        avgPricePerSqFt: Math.round(avg),
        minPricePerSqFt: Math.round(Math.min(...b.rates)),
        maxPricePerSqFt: Math.round(Math.max(...b.rates)),
        avgMidPrice,
        propertyCount: b.count,
        totalUnits: b.units,
        deltaFromAvgPct,
      };
    })
    .sort((a, b) => b.avgPricePerSqFt - a.avgPricePerSqFt);

  const cityTrends: CityTrendDatum[] = Object.values(cityBuckets)
    .filter((b) => b.rates.length > 0)
    .map((b) => {
      const sortedPrices = [...b.prices].sort((x, y) => x - y);
      return {
        city: b.city,
        avgPricePerSqFt: Math.round(
          b.rates.reduce((sum, r) => sum + r, 0) / b.rates.length
        ),
        minPricePerSqFt: Math.round(Math.min(...b.rates)),
        maxPricePerSqFt: Math.round(Math.max(...b.rates)),
        medianPrice: computePercentile(sortedPrices, 0.5),
        propertyCount: b.count,
        totalUnits: b.units,
      };
    })
    .sort((a, b) => b.avgPricePerSqFt - a.avgPricePerSqFt);

  const bhkTrends: BhkTrendDatum[] = Object.values(bhkBuckets)
    .filter((b) => b.rates.length > 0)
    .map((b) => ({
      bhk: b.bhk,
      avgPricePerSqFt: Math.round(
        b.rates.reduce((sum, r) => sum + r, 0) / b.rates.length
      ),
      avgPrice:
        b.prices.length > 0
          ? b.prices.reduce((sum, p) => sum + p, 0) / b.prices.length
          : 0,
      avgAreaSqFt:
        b.areas.length > 0
          ? Math.round(b.areas.reduce((sum, a) => sum + a, 0) / b.areas.length)
          : 0,
      configCount: b.count,
      propertyCount: b.propertyIds.size,
    }))
    .sort((a, b) => a.bhk.localeCompare(b.bhk));

  const possessionOrder = ['Ready to Move', 'Under Construction', 'New Launch'];
  const possessionTrends: PossessionTrendDatum[] = Object.values(possessionBuckets)
    .filter((b) => b.rates.length > 0 || b.prices.length > 0)
    .map((b) => {
      const sortedPrices = [...b.prices].sort((x, y) => x - y);
      return {
        status: b.status,
        avgPricePerSqFt:
          b.rates.length > 0
            ? Math.round(b.rates.reduce((sum, r) => sum + r, 0) / b.rates.length)
            : 0,
        medianPrice: computePercentile(sortedPrices, 0.5),
        propertyCount: b.count,
        totalUnits: b.units,
      };
    })
    .sort((a, b) => {
      const ia = possessionOrder.indexOf(a.status);
      const ib = possessionOrder.indexOf(b.status);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  return {
    primaryCurrency,
    hasMixedCurrencies,
    availableCurrencies,
    totalDevelopments: filtered.length,
    totalUnits,
    totalLocalities: Object.keys(localityBuckets).length,
    totalCities: uniqueCitiesCount,
    medianPrice,
    p25Price,
    p75Price,
    minPrice,
    maxPrice,
    avgRatePerSqFt: Math.round(avgRatePerSqFt),
    medianRatePerSqFt: Math.round(medianRatePerSqFt),
    minRatePerSqFt: Math.round(minRatePerSqFt),
    maxRatePerSqFt: Math.round(maxRatePerSqFt),
    medianAreaSqFt: Math.round(medianAreaSqFt),
    priceDistribution,
    localityTrends,
    cityTrends,
    bhkTrends,
    possessionTrends,
    scatterPoints,
  };
}
