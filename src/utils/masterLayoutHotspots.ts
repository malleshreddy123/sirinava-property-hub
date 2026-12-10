import {
  FlatConfig,
  MasterLayoutHotspot,
  NormalizedLayoutBox,
  PropertyType,
  PropertyUnitItem,
  TowerSpec,
} from '../types/property';
import { parseApiJsonResponse } from './apiResponse';
import { findMatchingFlatConfigForUnit } from './floorPlanGrouping';

export interface DetectedMasterLayoutUnit {
  unitSeriesNumber: string;
  areaSqFt: number;
  bhk: string;
  facing: string;
  configLabel: string;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export interface DetectedMasterLayoutTower {
  towerName: string;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  units: DetectedMasterLayoutUnit[];
}

export interface DetectMasterLayoutResponse {
  summary: string;
  towers: DetectedMasterLayoutTower[];
}

function normalizeTowerNameTokens(name?: string | null): {
  full: string;
  stripped: string;
  letterCode: string;
} {
  const raw = (name || '').toLowerCase().trim();
  const full = raw.replace(/[^a-z0-9]+/g, ' ').trim();
  const stripped = raw
    .replace(/\b(tower|block|wing|cluster|phase|building)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  // Catch patterns like "Astrid (A)", "Block A", "Tower A · Solstice"
  const parenLetter = raw.match(/\(([a-z0-9]{1,3})\)/i)?.[1];
  const blockLetter = raw.match(/\b(?:block|tower|wing)\s*[-:.]?\s*([a-z0-9]{1,3})\b/i)?.[1];
  const singleTail = raw.match(/\b([a-z])\b$/i)?.[1];
  const letterCode = (parenLetter || blockLetter || singleTail || '').toLowerCase();
  return { full, stripped, letterCode };
}

function normalizeFacing(facing?: string): string {
  const f = (facing || '').toLowerCase().trim();
  if (!f) return '';
  if (f.includes('north-east') || f.includes('northeast') || f === 'ne') return 'north-east';
  if (f.includes('north-west') || f.includes('northwest') || f === 'nw') return 'north-west';
  if (f.includes('south-east') || f.includes('southeast') || f === 'se') return 'south-east';
  if (f.includes('south-west') || f.includes('southwest') || f === 'sw') return 'south-west';
  if (f.includes('east')) return 'east';
  if (f.includes('west')) return 'west';
  if (f.includes('north')) return 'north';
  if (f.includes('south')) return 'south';
  return f;
}

function sanitizeIdPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function towersMatchName(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ta = normalizeTowerNameTokens(a);
  const tb = normalizeTowerNameTokens(b);
  if (!ta.full || !tb.full) return false;
  if (ta.full === tb.full) return true;
  if (ta.stripped && tb.stripped && ta.stripped === tb.stripped) return true;
  if (ta.stripped && tb.stripped && (ta.stripped.includes(tb.stripped) || tb.stripped.includes(ta.stripped))) {
    return true;
  }
  if (ta.letterCode && tb.letterCode && ta.letterCode === tb.letterCode) return true;
  return false;
}

export function matchHotspotToFlatConfig(
  unit: {
    unitSeriesNumber?: string;
    areaSqFt?: number;
    bhk?: string;
    facing?: string;
    configLabel?: string;
    configId?: string;
  },
  flatConfigs: FlatConfig[]
): FlatConfig | undefined {
  if (flatConfigs.length === 0) return undefined;

  if (unit.configId) {
    const byId = flatConfigs.find((c) => c.id === unit.configId);
    if (byId) return byId;
  }

  const labelLower = (unit.configLabel || '').toLowerCase().trim();
  const seriesNum = (unit.unitSeriesNumber || '').toLowerCase().trim();
  const facingNorm = normalizeFacing(unit.facing);
  const bhkNum = (unit.bhk || '').match(/(\d+(?:\.\d+)?)/)?.[1] || '';

  let best: FlatConfig | undefined;
  let bestScore = -10;

  for (const cfg of flatConfigs) {
    let score = 0;
    const cfgLabel = cfg.label.toLowerCase().trim();
    const cfgBhkNum = (cfg.bhk || '').match(/(\d+(?:\.\d+)?)/)?.[1] || '';
    const cfgSeries = (cfg.unitSeries || '').toLowerCase();

    if (labelLower && (cfgLabel === labelLower || cfgLabel.includes(labelLower) || labelLower.includes(cfgLabel))) {
      score += 45;
    }

    if (unit.areaSqFt && unit.areaSqFt > 0 && cfg.superBuiltUpSqFt > 0) {
      const diff = Math.abs(unit.areaSqFt - cfg.superBuiltUpSqFt);
      if (diff <= 10) score += 50;
      else if (diff <= 35) score += 32;
      else if (diff <= 90) score += 10;
      else score -= 35;
    }

    if (bhkNum && cfgBhkNum === bhkNum) {
      score += 18;
    }

    if (facingNorm && normalizeFacing(cfg.facing) === facingNorm) {
      score += 12;
    }

    if (seriesNum && cfgSeries) {
      const seriesRegex = new RegExp(`(^|[^0-9])${seriesNum.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^0-9]|$)`);
      if (seriesRegex.test(cfgSeries)) {
        score += 16;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = cfg;
    }
  }

  return bestScore > 0 ? best : flatConfigs[0];
}

export async function detectMasterLayoutHotspotsWithApi(params: {
  imageUrl: string;
  propertyType?: PropertyType;
  towers?: TowerSpec[];
  existingConfigs?: FlatConfig[];
}): Promise<DetectMasterLayoutResponse> {
  const resp = await fetch('/api/detect-master-layout-units', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageUrl: params.imageUrl,
      propertyType: params.propertyType,
      towers: (params.towers || []).map((t) => ({
        name: t.name,
        floors: t.floors,
        unitsPerFloor: t.unitsPerFloor,
      })),
      existingConfigs: (params.existingConfigs || []).map((c) => ({
        id: c.id,
        label: c.label,
        bhk: c.bhk,
        superBuiltUpSqFt: c.superBuiltUpSqFt,
        facing: c.facing,
        unitSeries: c.unitSeries,
      })),
    }),
  });

  const json = await parseApiJsonResponse<{
    data?: DetectMasterLayoutResponse;
    error?: string;
  }>(resp, 'Unable to detect towers and unit footprints from Master Layout.');

  if (!json.data) {
    throw new Error(json.error || 'Master layout detection returned empty output.');
  }

  return json.data;
}

export function mergeDetectedHotspotsIntoTowers(params: {
  towers: TowerSpec[];
  detection: DetectMasterLayoutResponse;
  flatConfigs: FlatConfig[];
}): TowerSpec[] {
  const { towers, detection, flatConfigs } = params;
  const nextTowers: TowerSpec[] = towers.map((t) => ({ ...t }));

  for (const dTower of detection.towers || []) {
    const matchedIdx = nextTowers.findIndex((t) => towersMatchName(t.name, dTower.towerName));
    const resolvedTowerName =
      matchedIdx >= 0 ? nextTowers[matchedIdx].name : dTower.towerName;

    const layoutBounds: NormalizedLayoutBox = {
      xMin: dTower.xMin,
      yMin: dTower.yMin,
      xMax: dTower.xMax,
      yMax: dTower.yMax,
    };

    const layoutHotspots: MasterLayoutHotspot[] = (dTower.units || []).map((u, idx) => {
      const matchedCfg = matchHotspotToFlatConfig(u, flatConfigs);
      const id = `hs-${sanitizeIdPart(resolvedTowerName) || 'tower'}-${sanitizeIdPart(u.unitSeriesNumber) || idx + 1}-${idx + 1}`;
      return {
        id,
        unitSeriesNumber: u.unitSeriesNumber || `${idx + 1}`,
        towerName: resolvedTowerName,
        ...(u.areaSqFt > 0 ? { areaSqFt: u.areaSqFt } : matchedCfg?.superBuiltUpSqFt ? { areaSqFt: matchedCfg.superBuiltUpSqFt } : {}),
        ...(u.bhk || matchedCfg?.bhk ? { bhk: u.bhk || matchedCfg?.bhk } : {}),
        ...(u.facing || matchedCfg?.facing ? { facing: u.facing || matchedCfg?.facing } : {}),
        ...(matchedCfg ? { configId: matchedCfg.id, configLabel: matchedCfg.label } : u.configLabel ? { configLabel: u.configLabel } : {}),
        xMin: u.xMin,
        yMin: u.yMin,
        xMax: u.xMax,
        yMax: u.yMax,
      };
    });

    if (matchedIdx >= 0) {
      nextTowers[matchedIdx] = {
        ...nextTowers[matchedIdx],
        layoutBounds,
        layoutHotspots,
      };
    } else {
      nextTowers.push({
        name: dTower.towerName,
        floors: 12,
        unitsPerFloor: Math.max(2, layoutHotspots.length || 4),
        status: 'Active',
        completionDate: 'TBD',
        highlights: '',
        layoutBounds,
        layoutHotspots,
      });
    }
  }

  return nextTowers;
}

export function hasAnyTowerHotspots(towers?: TowerSpec[] | null): boolean {
  if (!Array.isArray(towers)) return false;
  return towers.some(
    (t) => Array.isArray(t.layoutHotspots) && t.layoutHotspots.length > 0
  );
}

/**
 * Resolves the concrete inventory units (across floors in the same stack/series) and exact FlatConfig
 * for a clicked unit hotspot on the Master Site Layout.
 */
export function resolveHotspotTargetUnitsAndConfig(params: {
  hotspot: MasterLayoutHotspot;
  flatConfigs: FlatConfig[];
  units: PropertyUnitItem[];
}): {
  matchedConfig: FlatConfig | undefined;
  matchingUnits: PropertyUnitItem[];
  defaultUnit: PropertyUnitItem | null;
} {
  const { hotspot, flatConfigs, units } = params;

  let matchedConfig = matchHotspotToFlatConfig(hotspot, flatConfigs);

  // Filter concrete inventory units belonging to the clicked tower
  const towerUnits = units.filter((u) =>
    towersMatchName(u.blockName, hotspot.towerName)
  );
  const candidatePool = towerUnits.length > 0 ? towerUnits : units;

  const seriesDigits = (hotspot.unitSeriesNumber || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const numericSeries = Number.parseInt(seriesDigits, 10);

  // 1. Try matching by explicit stack/series index or unitNumber suffix (e.g. series "2" -> E-102, E-202, Unit 2)
  let matchingUnits = candidatePool.filter((u) => {
    if (
      Number.isFinite(numericSeries) &&
      numericSeries > 0 &&
      u.unitIndexOnFloor === numericSeries
    ) {
      return true;
    }
    const cleanNum = u.unitNumber.toLowerCase().trim();
    if (cleanNum === hotspot.unitSeriesNumber.toLowerCase().trim()) {
      return true;
    }
    if (seriesDigits) {
      const padded2 = seriesDigits.padStart(2, '0');
      const tailMatch = cleanNum.match(/[-/\s](\d{3,4})$/);
      if (tailMatch && tailMatch[1].endsWith(padded2)) {
        return true;
      }
      if (new RegExp(`(?:^|[-_\\s])${seriesDigits}$`).test(cleanNum)) {
        return true;
      }
    }
    return false;
  });

  // 2. Narrow or match by hotspot areaSqFt if series matching yielded too many or 0 units
  if (hotspot.areaSqFt && hotspot.areaSqFt > 0) {
    const areaFiltered = (matchingUnits.length > 0 ? matchingUnits : candidatePool).filter(
      (u) => u.areaSqFt > 0 && Math.abs(u.areaSqFt - hotspot.areaSqFt!) <= 35
    );
    if (areaFiltered.length > 0) {
      matchingUnits = areaFiltered;
    }
  }

  // 3. Fallback to matchedConfig units in this tower
  if (matchingUnits.length === 0 && matchedConfig) {
    matchingUnits = candidatePool.filter((u) => u.configId === matchedConfig!.id);
  }

  matchingUnits = [...matchingUnits].sort((a, b) => {
    const fDiff = (a.floorNumber || 0) - (b.floorNumber || 0);
    if (fDiff !== 0) return fDiff;
    return a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true });
  });

  // If the matched concrete unit maps to a more exact FlatConfig, synchronize it
  if (!matchedConfig && matchingUnits[0]) {
    matchedConfig = findMatchingFlatConfigForUnit(matchingUnits[0], flatConfigs);
  }

  const defaultUnit =
    matchingUnits.find((u) => u.status === 'available') ||
    matchingUnits[0] ||
    null;

  return {
    matchedConfig,
    matchingUnits,
    defaultUnit,
  };
}

function buildCacheKey(propertyId: string, imageUrl: string): string {
  let hash = 2166136261;
  const sample = imageUrl.slice(0, 320);
  for (let i = 0; i < sample.length; i++) {
    hash ^= sample.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sirinava:master-layout-towers:v1:${propertyId}:${(hash >>> 0).toString(16)}`;
}

export function loadCachedMasterLayoutTowers(
  propertyId: string,
  imageUrl: string
): TowerSpec[] | null {
  if (typeof window === 'undefined' || !propertyId || !imageUrl) return null;
  try {
    const raw = window.localStorage.getItem(buildCacheKey(propertyId, imageUrl));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TowerSpec[];
    return Array.isArray(parsed) && hasAnyTowerHotspots(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedMasterLayoutTowers(
  propertyId: string,
  imageUrl: string,
  towers: TowerSpec[]
): void {
  if (typeof window === 'undefined' || !propertyId || !imageUrl) return;
  try {
    window.localStorage.setItem(
      buildCacheKey(propertyId, imageUrl),
      JSON.stringify(towers)
    );
  } catch {
    // Ignore storage quota issues
  }
}
