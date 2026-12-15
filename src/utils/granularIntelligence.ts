import { PropertyRecord } from '../types/property';
import { getPropertyRatePerSqFt } from './propertyMetrics';
import { fuzzyMatchesQuery } from './fuzzySearch';

export interface ComplianceCheckItem {
  key: string;
  label: string;
  verified: boolean;
  detail: string;
}

export interface PriceIqConfigRow {
  configId: string;
  label: string;
  bhk: string;
  facing: string;
  areaSqFt: number;
  plotSizeSqYards?: number;
  baseRatePerSqFt: number;
  effectiveRatePerSqFt: number;
  overheadPct: number;
  allInclusivePrice: number;
  basePrice: number;
  deltaVsLocalityPct: number;
  isCornerUnit?: boolean;
  roadWidthFt?: number;
  villaType?: string;
}

export interface PriceIqProjectRow {
  property: PropertyRecord;
  reraRegistered: boolean;
  reraIdDisplay: string;
  baseRatePerSqFt: number;
  effectiveRatePerSqFt: number;
  overheadPct: number;
  microMarketAvgRate: number;
  deltaVsMicroMarketPct: number;
  valuationBand: 'Below Market' | 'At Market' | 'Premium';
  complianceChecks: ComplianceCheckItem[];
  verifiedChecks: number;
  totalChecks: number;
  densityLabel: string;
  unitsPerLift: number | null;
  roadSummary: string;
  facingMix: string[];
  configRows: PriceIqConfigRow[];
}

export interface CorridorSupplyRow {
  key: string;
  locality: string;
  city: string;
  currency: string;
  projectCount: number;
  totalUnits: number;
  reraCount: number;
  reraPct: number;
  readyCount: number;
  underConstructionCount: number;
  newLaunchCount: number;
  avgBaseRate: number;
  avgEffectiveRate: number;
  avgOverheadPct: number;
  assetMix: string[];
  dominantFacing: string;
  avgUnitsPerLift: number | null;
}

export interface FacingSupplyDatum {
  facing: string;
  configCount: number;
  sharePct: number;
  avgRatePerSqFt: number;
  cornerCount: number;
}

export interface DeveloperFootprintRow {
  developer: string;
  projectCount: number;
  totalUnits: number;
  reraCount: number;
  cities: string[];
  assetTypes: string[];
  avgEffectiveRate: number;
  currency: string;
  leadProperty: PropertyRecord;
}

export interface GranularIntelligenceAnalytics {
  primaryCurrency: string;
  totalProjects: number;
  totalUnits: number;
  totalCorridors: number;
  reraRegisteredCount: number;
  reraCoveragePct: number;
  avgBaseRatePerSqFt: number;
  avgEffectiveRatePerSqFt: number;
  avgOverheadPct: number;
  eastNorthSharePct: number;
  avgUnitsPerLift: number | null;
  projectRows: PriceIqProjectRow[];
  corridors: CorridorSupplyRow[];
  facingDistribution: FacingSupplyDatum[];
  developers: DeveloperFootprintRow[];
}

export interface AssetGranularDossier {
  projectRow: PriceIqProjectRow;
  microMarketPeers: PriceIqProjectRow[];
  microMarketSampleCount: number;
  microMarketSourceLabel: string;
}

function parseNumericRate(raw?: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '');
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function normalizeFacingToken(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return 'Unspecified';
  const lower = val.toLowerCase();
  if (lower.includes('north-east') || lower.includes('northeast') || lower === 'ne') {
    return 'North-East';
  }
  if (lower.includes('north-west') || lower.includes('northwest') || lower === 'nw') {
    return 'North-West';
  }
  if (lower.includes('south-east') || lower.includes('southeast') || lower === 'se') {
    return 'South-East';
  }
  if (lower.includes('south-west') || lower.includes('southwest') || lower === 'sw') {
    return 'South-West';
  }
  if (lower.includes('east')) return 'East';
  if (lower.includes('north')) return 'North';
  if (lower.includes('west')) return 'West';
  if (lower.includes('south')) return 'South';
  return val;
}

export function buildComplianceAudit(prop: PropertyRecord): ComplianceCheckItem[] {
  const hasRera = Boolean(prop.reraId && prop.reraId.trim().length >= 3);
  const hasLandExtent = Boolean(prop.landExtent && prop.landExtent.trim().length > 0);
  const configRoads = (prop.flatConfigs || [])
    .map((c) => Number(c.roadWidthFt))
    .filter((n) => Number.isFinite(n) && n > 0);
  const roadWidths = Array.from(
    new Set([...(prop.roadWidthsFt || []), ...configRoads].filter((n) => Number.isFinite(n) && n > 0))
  ).sort((a, b) => a - b);
  const hasGeo =
    Number.isFinite(prop.lat) &&
    Number.isFinite(prop.lng) &&
    (Math.abs(prop.lat) > 0.01 || Math.abs(prop.lng) > 0.01);
  const scheduleLen = prop.costSheet?.paymentSchedule?.length || 0;
  const hasCostPlan =
    scheduleLen > 0 && Boolean(prop.costSheet?.baseRatePerSqFt?.trim());
  const hasConfigs = (prop.flatConfigs || []).length > 0;

  return [
    {
      key: 'rera',
      label: 'RERA Filing',
      verified: hasRera,
      detail: hasRera ? prop.reraId!.trim() : 'Registration ID missing',
    },
    {
      key: 'land',
      label: 'Site Extent',
      verified: hasLandExtent,
      detail: hasLandExtent ? prop.landExtent!.trim() : 'Extent not declared',
    },
    {
      key: 'roads',
      label: 'Approach Roads',
      verified: roadWidths.length > 0,
      detail:
        roadWidths.length > 0
          ? `${roadWidths.map((w) => `${w} ft`).join(', ')}`
          : 'Road widths unspecified',
    },
    {
      key: 'geo',
      label: 'Spatial Pin',
      verified: hasGeo,
      detail: hasGeo
        ? `${prop.lat.toFixed(4)}, ${prop.lng.toFixed(4)}`
        : 'Coordinates pending',
    },
    {
      key: 'cost',
      label: 'Payment & Cost Plan',
      verified: hasCostPlan,
      detail: hasCostPlan
        ? `${scheduleLen} milestone${scheduleLen === 1 ? '' : 's'} · ${prop.costSheet.baseRatePerSqFt}`
        : scheduleLen > 0
          ? `${scheduleLen} milestone${scheduleLen === 1 ? '' : 's'} (Base rate missing)`
          : 'Cost schedule incomplete',
    },
    {
      key: 'units',
      label: 'Unit Spec Matrix',
      verified: hasConfigs,
      detail: hasConfigs
        ? `${prop.flatConfigs.length} configuration${prop.flatConfigs.length === 1 ? '' : 's'}`
        : 'No unit configs',
    },
  ];
}

function buildDensityAndRoads(prop: PropertyRecord): {
  densityLabel: string;
  unitsPerLift: number | null;
  roadSummary: string;
} {
  const configRoads = (prop.flatConfigs || [])
    .map((c) => Number(c.roadWidthFt))
    .filter((n) => Number.isFinite(n) && n > 0);
  const allRoads = Array.from(
    new Set([...(prop.roadWidthsFt || []), ...configRoads].filter((n) => Number.isFinite(n) && n > 0))
  ).sort((a, b) => a - b);
  const roadSummary =
    allRoads.length > 0 ? allRoads.map((w) => `${w} ft`).join(' / ') : '—';

  if (prop.propertyType === 'Plot') {
    const plotYds = (prop.flatConfigs || [])
      .map((c) => Number(c.plotSizeSqYards))
      .filter((n) => Number.isFinite(n) && n > 0);
    const cornerCount = (prop.flatConfigs || []).filter((c) => Boolean(c.isCornerUnit)).length;
    const rangeStr =
      plotYds.length > 0
        ? Math.min(...plotYds) === Math.max(...plotYds)
          ? `${Math.min(...plotYds)} Sq.Yds`
          : `${Math.min(...plotYds)}–${Math.max(...plotYds)} Sq.Yds`
        : prop.landExtent || 'Open Plots';
    return {
      densityLabel:
        cornerCount > 0 ? `${rangeStr} · ${cornerCount} corner` : rangeStr,
      unitsPerLift: null,
      roadSummary,
    };
  }

  if (prop.propertyType === 'Villa') {
    const villaTypes = Array.from(
      new Set(
        (prop.flatConfigs || [])
          .map((c) => c.villaType)
          .filter((v): v is string => Boolean(v && v.trim()))
      )
    );
    const extras: string[] = [];
    if (prop.landExtent) extras.push(prop.landExtent);
    if (villaTypes.length > 0) extras.push(villaTypes.join('/'));
    if (prop.hasClubhouse) extras.push('Clubhouse');
    return {
      densityLabel: extras.length > 0 ? extras.join(' · ') : 'Gated Villas',
      unitsPerLift: null,
      roadSummary,
    };
  }

  const towers = prop.towers || [];
  if (towers.length > 0) {
    const maxFloors = Math.max(...towers.map((t) => Number(t.floors) || 0));
    const liftRatios = towers
      .map((t) => {
        const u = Number(t.unitsPerFloor) || 0;
        const l = Number(t.liftsPerFloor) || 0;
        return u > 0 && l > 0 ? u / l : null;
      })
      .filter((v): v is number => v !== null);
    const avgUnitsPerLift =
      liftRatios.length > 0
        ? Math.round((liftRatios.reduce((s, v) => s + v, 0) / liftRatios.length) * 10) / 10
        : null;
    const avgUnitsFloor =
      Math.round(
        (towers.reduce((s, t) => s + (Number(t.unitsPerFloor) || 0), 0) / towers.length) *
          10
      ) / 10;
    const parts = [
      `${prop.totalTowers || towers.length}T`,
      maxFloors > 0 ? `${maxFloors}F` : '',
      avgUnitsFloor > 0 ? `${avgUnitsFloor} u/flr` : '',
      avgUnitsPerLift !== null ? `${avgUnitsPerLift} u/lift` : '',
    ].filter(Boolean);
    return {
      densityLabel: parts.join(' · '),
      unitsPerLift: avgUnitsPerLift,
      roadSummary,
    };
  }

  return {
    densityLabel:
      prop.totalTowers > 0
        ? `${prop.totalTowers} ${prop.totalTowers === 1 ? 'Tower' : 'Towers'}`
        : prop.landExtent || '—',
    unitsPerLift: null,
    roadSummary,
  };
}

function buildProjectRow(
  prop: PropertyRecord,
  localityAvgMap: Record<string, { avg: number; count: number }>,
  cityAvgMap: Record<string, number>
): PriceIqProjectRow {
  const rateSummary = getPropertyRatePerSqFt(prop);
  const parsedBaseFromCostSheet = parseNumericRate(prop.costSheet?.baseRatePerSqFt);

  const configBaseRates: number[] = [];
  const configEffectiveRates: number[] = [];

  (prop.flatConfigs || []).forEach((cfg) => {
    const areaSqFt =
      cfg.superBuiltUpSqFt > 0
        ? cfg.superBuiltUpSqFt
        : cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
          ? cfg.plotSizeSqYards * 9
          : 0;
    if (areaSqFt > 0) {
      if (cfg.basePrice > 0) {
        configBaseRates.push(cfg.basePrice / areaSqFt);
      }
      if (cfg.allInclusivePrice > 0) {
        configEffectiveRates.push(cfg.allInclusivePrice / areaSqFt);
      } else if (cfg.basePrice > 0) {
        configEffectiveRates.push(cfg.basePrice / areaSqFt);
      }
    }
  });

  const effectiveRatePerSqFt =
    configEffectiveRates.length > 0
      ? Math.round(
          configEffectiveRates.reduce((s, r) => s + r, 0) / configEffectiveRates.length
        )
      : Number.isFinite(rateSummary.avgRate) && rateSummary.avgRate > 0
        ? Math.round(rateSummary.avgRate)
        : 0;

  const baseRatePerSqFt =
    parsedBaseFromCostSheet > 0
      ? Math.round(parsedBaseFromCostSheet)
      : configBaseRates.length > 0
        ? Math.round(configBaseRates.reduce((s, r) => s + r, 0) / configBaseRates.length)
        : effectiveRatePerSqFt;

  const overheadPct =
    baseRatePerSqFt > 0 && effectiveRatePerSqFt > 0
      ? Math.round(((effectiveRatePerSqFt - baseRatePerSqFt) / baseRatePerSqFt) * 1000) / 10
      : 0;

  const locKey = `${(prop.locality || '').trim().toLowerCase()}__${(prop.city || '')
    .trim()
    .toLowerCase()}`;
  const cityKey = (prop.city || '').trim().toLowerCase();
  const locEntry = localityAvgMap[locKey];
  const microMarketAvgRate =
    locEntry && locEntry.count >= 2
      ? Math.round(locEntry.avg)
      : Math.round(cityAvgMap[cityKey] || locEntry?.avg || effectiveRatePerSqFt);

  const deltaVsMicroMarketPct =
    microMarketAvgRate > 0 && effectiveRatePerSqFt > 0
      ? Math.round(
          ((effectiveRatePerSqFt - microMarketAvgRate) / microMarketAvgRate) * 1000
        ) / 10
      : 0;

  const valuationBand: PriceIqProjectRow['valuationBand'] =
    deltaVsMicroMarketPct <= -5
      ? 'Below Market'
      : deltaVsMicroMarketPct >= 5
        ? 'Premium'
        : 'At Market';

  const complianceChecks = buildComplianceAudit(prop);
  const verifiedChecks = complianceChecks.filter((c) => c.verified).length;
  const { densityLabel, unitsPerLift, roadSummary } = buildDensityAndRoads(prop);

  const facingSet = new Set<string>();
  const configRows: PriceIqConfigRow[] = (prop.flatConfigs || []).map((cfg) => {
    const facing = normalizeFacingToken(cfg.facing);
    if (facing !== 'Unspecified') facingSet.add(facing);
    const areaSqFt =
      cfg.superBuiltUpSqFt > 0
        ? cfg.superBuiltUpSqFt
        : cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
          ? cfg.plotSizeSqYards * 9
          : 0;
    const cfgEffective =
      areaSqFt > 0 && cfg.allInclusivePrice > 0
        ? Math.round(cfg.allInclusivePrice / areaSqFt)
        : areaSqFt > 0 && cfg.basePrice > 0
          ? Math.round(cfg.basePrice / areaSqFt)
          : effectiveRatePerSqFt;
    const cfgBase =
      areaSqFt > 0 && cfg.basePrice > 0
        ? Math.round(cfg.basePrice / areaSqFt)
        : baseRatePerSqFt || cfgEffective;
    const cfgOverhead =
      cfgBase > 0 && cfgEffective > 0
        ? Math.round(((cfgEffective - cfgBase) / cfgBase) * 1000) / 10
        : 0;
    const cfgDelta =
      microMarketAvgRate > 0 && cfgEffective > 0
        ? Math.round(((cfgEffective - microMarketAvgRate) / microMarketAvgRate) * 1000) / 10
        : 0;

    return {
      configId: cfg.id,
      label: cfg.label || cfg.bhk,
      bhk: cfg.bhk,
      facing,
      areaSqFt,
      plotSizeSqYards: cfg.plotSizeSqYards,
      baseRatePerSqFt: cfgBase,
      effectiveRatePerSqFt: cfgEffective,
      overheadPct: cfgOverhead,
      allInclusivePrice: cfg.allInclusivePrice || cfg.basePrice || 0,
      basePrice: cfg.basePrice || 0,
      deltaVsLocalityPct: cfgDelta,
      isCornerUnit: cfg.isCornerUnit,
      roadWidthFt: cfg.roadWidthFt,
      villaType: cfg.villaType,
    };
  });

  return {
    property: prop,
    reraRegistered: Boolean(prop.reraId && prop.reraId.trim().length >= 3),
    reraIdDisplay: prop.reraId?.trim() || 'Pending / Unlisted',
    baseRatePerSqFt,
    effectiveRatePerSqFt,
    overheadPct,
    microMarketAvgRate,
    deltaVsMicroMarketPct,
    valuationBand,
    complianceChecks,
    verifiedChecks,
    totalChecks: complianceChecks.length,
    densityLabel,
    unitsPerLift,
    roadSummary,
    facingMix: Array.from(facingSet),
    configRows,
  };
}

function buildReferenceRateMaps(properties: PropertyRecord[]): {
  localityAvgMap: Record<string, { avg: number; count: number }>;
  cityAvgMap: Record<string, number>;
} {
  const locAcc: Record<string, { sum: number; count: number }> = {};
  const cityAcc: Record<string, { sum: number; count: number }> = {};

  properties.forEach((p) => {
    const r = getPropertyRatePerSqFt(p).avgRate;
    if (!Number.isFinite(r) || r <= 0) return;

    const locKey = `${(p.locality || '').trim().toLowerCase()}__${(p.city || '')
      .trim()
      .toLowerCase()}`;
    const cityKey = (p.city || '').trim().toLowerCase();

    if (!locAcc[locKey]) locAcc[locKey] = { sum: 0, count: 0 };
    locAcc[locKey].sum += r;
    locAcc[locKey].count += 1;

    if (!cityAcc[cityKey]) cityAcc[cityKey] = { sum: 0, count: 0 };
    cityAcc[cityKey].sum += r;
    cityAcc[cityKey].count += 1;
  });

  const localityAvgMap: Record<string, { avg: number; count: number }> = {};
  Object.entries(locAcc).forEach(([k, v]) => {
    localityAvgMap[k] = { avg: v.sum / v.count, count: v.count };
  });

  const cityAvgMap: Record<string, number> = {};
  Object.entries(cityAcc).forEach(([k, v]) => {
    cityAvgMap[k] = v.sum / v.count;
  });

  return { localityAvgMap, cityAvgMap };
}

export function computeGranularIntelligence(
  allProperties: PropertyRecord[],
  scope: {
    city: string;
    locality: string;
    propertyType: string;
    possessionStatus: string;
    query: string;
  }
): GranularIntelligenceAnalytics {
  const { localityAvgMap, cityAvgMap } = buildReferenceRateMaps(allProperties);

  const q = scope.query.trim().toLowerCase();
  const scoped = allProperties.filter((p) => {
    if (scope.city !== 'all' && p.city.toLowerCase() !== scope.city.toLowerCase()) {
      return false;
    }
    if (
      scope.locality !== 'all' &&
      p.locality.toLowerCase() !== scope.locality.toLowerCase()
    ) {
      return false;
    }
    if (scope.propertyType !== 'all' && p.propertyType !== scope.propertyType) {
      return false;
    }
    if (
      scope.possessionStatus !== 'all' &&
      p.possessionStatus !== scope.possessionStatus
    ) {
      return false;
    }
    if (q) {
      const hay = [
        p.title,
        p.developer,
        p.locality,
        p.city,
        p.reraId || '',
        p.landExtent || '',
      ].join(' ');
      if (!fuzzyMatchesQuery(scope.query, hay)) return false;
    }
    return true;
  });

  const primaryCurrency = scoped[0]?.currency || allProperties[0]?.currency || 'INR';
  const projectRows = scoped.map((p) => buildProjectRow(p, localityAvgMap, cityAvgMap));

  const totalProjects = projectRows.length;
  const totalUnits = projectRows.reduce((s, r) => s + (r.property.totalUnits || 0), 0);
  const reraRegisteredCount = projectRows.filter((r) => r.reraRegistered).length;
  const reraCoveragePct =
    totalProjects > 0 ? Math.round((reraRegisteredCount / totalProjects) * 100) : 0;

  const baseRates = projectRows
    .map((r) => r.baseRatePerSqFt)
    .filter((v) => v > 0);
  const effRates = projectRows
    .map((r) => r.effectiveRatePerSqFt)
    .filter((v) => v > 0);

  const avgBaseRatePerSqFt =
    baseRates.length > 0
      ? Math.round(baseRates.reduce((s, v) => s + v, 0) / baseRates.length)
      : 0;
  const avgEffectiveRatePerSqFt =
    effRates.length > 0
      ? Math.round(effRates.reduce((s, v) => s + v, 0) / effRates.length)
      : 0;
  const avgOverheadPct =
    avgBaseRatePerSqFt > 0 && avgEffectiveRatePerSqFt > 0
      ? Math.round(
          ((avgEffectiveRatePerSqFt - avgBaseRatePerSqFt) / avgBaseRatePerSqFt) * 1000
        ) / 10
      : 0;

  const liftRatios = projectRows
    .map((r) => r.unitsPerLift)
    .filter((v): v is number => v !== null && v > 0);
  const avgUnitsPerLift =
    liftRatios.length > 0
      ? Math.round((liftRatios.reduce((s, v) => s + v, 0) / liftRatios.length) * 10) / 10
      : null;

  // Facing distribution across unit configurations
  const facingAcc: Record<
    string,
    { count: number; rates: number[]; cornerCount: number }
  > = {};
  let totalTaggedConfigs = 0;
  let eastNorthConfigs = 0;

  projectRows.forEach((row) => {
    row.configRows.forEach((cfg) => {
      const f = cfg.facing;
      if (!facingAcc[f]) {
        facingAcc[f] = { count: 0, rates: [], cornerCount: 0 };
      }
      facingAcc[f].count += 1;
      if (cfg.effectiveRatePerSqFt > 0) {
        facingAcc[f].rates.push(cfg.effectiveRatePerSqFt);
      }
      if (cfg.isCornerUnit) {
        facingAcc[f].cornerCount += 1;
      }
      if (f !== 'Unspecified') {
        totalTaggedConfigs += 1;
        if (f === 'East' || f === 'North' || f === 'North-East') {
          eastNorthConfigs += 1;
        }
      }
    });
  });

  const eastNorthSharePct =
    totalTaggedConfigs > 0
      ? Math.round((eastNorthConfigs / totalTaggedConfigs) * 100)
      : 0;

  const totalConfigCount = Object.values(facingAcc).reduce((s, v) => s + v.count, 0);
  const facingDistribution: FacingSupplyDatum[] = Object.entries(facingAcc)
    .map(([facing, data]) => ({
      facing,
      configCount: data.count,
      sharePct:
        totalConfigCount > 0 ? Math.round((data.count / totalConfigCount) * 100) : 0,
      avgRatePerSqFt:
        data.rates.length > 0
          ? Math.round(data.rates.reduce((s, v) => s + v, 0) / data.rates.length)
          : 0,
      cornerCount: data.cornerCount,
    }))
    .sort((a, b) => b.configCount - a.configCount);

  // Micro-market corridor supply
  const corridorAcc: Record<
    string,
    {
      locality: string;
      city: string;
      currency: string;
      rows: PriceIqProjectRow[];
      facingCounts: Record<string, number>;
    }
  > = {};

  projectRows.forEach((row) => {
    const loc = row.property.locality?.trim() || 'Other';
    const city = row.property.city?.trim() || 'Other';
    const key = `${loc.toLowerCase()}__${city.toLowerCase()}`;
    if (!corridorAcc[key]) {
      corridorAcc[key] = {
        locality: loc,
        city,
        currency: row.property.currency || primaryCurrency,
        rows: [],
        facingCounts: {},
      };
    }
    corridorAcc[key].rows.push(row);
    row.configRows.forEach((cfg) => {
      if (cfg.facing !== 'Unspecified') {
        corridorAcc[key].facingCounts[cfg.facing] =
          (corridorAcc[key].facingCounts[cfg.facing] || 0) + 1;
      }
    });
  });

  const corridors: CorridorSupplyRow[] = Object.entries(corridorAcc)
    .map(([key, c]) => {
      const count = c.rows.length;
      const units = c.rows.reduce((s, r) => s + (r.property.totalUnits || 0), 0);
      const reraCount = c.rows.filter((r) => r.reraRegistered).length;
      const baseList = c.rows.map((r) => r.baseRatePerSqFt).filter((v) => v > 0);
      const effList = c.rows.map((r) => r.effectiveRatePerSqFt).filter((v) => v > 0);
      const avgBaseRate =
        baseList.length > 0
          ? Math.round(baseList.reduce((s, v) => s + v, 0) / baseList.length)
          : 0;
      const avgEffectiveRate =
        effList.length > 0
          ? Math.round(effList.reduce((s, v) => s + v, 0) / effList.length)
          : 0;
      const avgOverheadPct =
        avgBaseRate > 0 && avgEffectiveRate > 0
          ? Math.round(((avgEffectiveRate - avgBaseRate) / avgBaseRate) * 1000) / 10
          : 0;
      const lifts = c.rows
        .map((r) => r.unitsPerLift)
        .filter((v): v is number => v !== null && v > 0);
      const sortedFacings = Object.entries(c.facingCounts).sort((a, b) => b[1] - a[1]);

      return {
        key,
        locality: c.locality,
        city: c.city,
        currency: c.currency,
        projectCount: count,
        totalUnits: units,
        reraCount,
        reraPct: count > 0 ? Math.round((reraCount / count) * 100) : 0,
        readyCount: c.rows.filter(
          (r) => r.property.possessionStatus === 'Ready to Move'
        ).length,
        underConstructionCount: c.rows.filter(
          (r) => r.property.possessionStatus === 'Under Construction'
        ).length,
        newLaunchCount: c.rows.filter(
          (r) => r.property.possessionStatus === 'New Launch'
        ).length,
        avgBaseRate,
        avgEffectiveRate,
        avgOverheadPct,
        assetMix: Array.from(new Set(c.rows.map((r) => r.property.propertyType))),
        dominantFacing: sortedFacings[0]?.[0] || '—',
        avgUnitsPerLift:
          lifts.length > 0
            ? Math.round((lifts.reduce((s, v) => s + v, 0) / lifts.length) * 10) / 10
            : null,
      };
    })
    .sort((a, b) => b.totalUnits - a.totalUnits || b.projectCount - a.projectCount);

  // Developer footprint registry
  const devAcc: Record<string, PriceIqProjectRow[]> = {};
  projectRows.forEach((row) => {
    const dev = row.property.developer?.trim() || 'Independent Developer';
    if (!devAcc[dev]) devAcc[dev] = [];
    devAcc[dev].push(row);
  });

  const developers: DeveloperFootprintRow[] = Object.entries(devAcc)
    .map(([developer, rows]) => {
      const rates = rows.map((r) => r.effectiveRatePerSqFt).filter((v) => v > 0);
      return {
        developer,
        projectCount: rows.length,
        totalUnits: rows.reduce((s, r) => s + (r.property.totalUnits || 0), 0),
        reraCount: rows.filter((r) => r.reraRegistered).length,
        cities: Array.from(new Set(rows.map((r) => r.property.city).filter(Boolean))),
        assetTypes: Array.from(new Set(rows.map((r) => r.property.propertyType))),
        avgEffectiveRate:
          rates.length > 0
            ? Math.round(rates.reduce((s, v) => s + v, 0) / rates.length)
            : 0,
        currency: rows[0]?.property.currency || primaryCurrency,
        leadProperty: rows[0].property,
      };
    })
    .sort((a, b) => b.totalUnits - a.totalUnits || b.projectCount - a.projectCount);

  return {
    primaryCurrency,
    totalProjects,
    totalUnits,
    totalCorridors: corridors.length,
    reraRegisteredCount,
    reraCoveragePct,
    avgBaseRatePerSqFt,
    avgEffectiveRatePerSqFt,
    avgOverheadPct,
    eastNorthSharePct,
    avgUnitsPerLift,
    projectRows,
    corridors,
    facingDistribution,
    developers,
  };
}

export function computeAssetGranularDossier(
  property: PropertyRecord,
  allProperties: PropertyRecord[]
): AssetGranularDossier {
  const pool =
    allProperties.some((p) => p.id === property.id)
      ? allProperties
      : [property, ...allProperties];

  const { localityAvgMap, cityAvgMap } = buildReferenceRateMaps(pool);
  const projectRow = buildProjectRow(property, localityAvgMap, cityAvgMap);

  const sameLocality = pool.filter(
    (p) =>
      p.id !== property.id &&
      p.locality.trim().toLowerCase() === property.locality.trim().toLowerCase() &&
      p.city.trim().toLowerCase() === property.city.trim().toLowerCase()
  );

  const sameCity =
    sameLocality.length > 0
      ? sameLocality
      : pool.filter(
          (p) =>
            p.id !== property.id &&
            p.city.trim().toLowerCase() === property.city.trim().toLowerCase()
        );

  const microMarketPeers = sameCity
    .slice(0, 5)
    .map((p) => buildProjectRow(p, localityAvgMap, cityAvgMap));

  const microMarketSourceLabel =
    sameLocality.length > 0
      ? `${property.locality} micro-market`
      : sameCity.length > 0
        ? `${property.city} city benchmark`
        : 'Project self-benchmark';

  return {
    projectRow,
    microMarketPeers,
    microMarketSampleCount: sameCity.length + 1,
    microMarketSourceLabel,
  };
}
