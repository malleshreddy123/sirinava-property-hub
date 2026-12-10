import {
  FlatConfig,
  MediaCategory,
  PropertyMediaItem,
  PropertyType,
  PropertyUnitItem,
  TowerSpec,
} from '../types/property';
import { parseApiJsonResponse } from './apiResponse';
import {
  cropFloorPlanRegion,
  isMeaningfulSubRegionCrop,
  NormalizedCropBox,
} from './documentProcessor';

export interface SplitDetectedFloorPlanPanel {
  label: string;
  bhk: string;
  superBuiltUpSqFt: number;
  carpetAreaSqFt: number;
  facing: string;
  bathrooms: number;
  balconies: number;
  floorPlanGroup: string;
  unitSeries: string;
  yMin: number;
  xMin: number;
  yMax: number;
  xMax: number;
}

export interface SplitFloorPlanSheetResponse {
  isMultiUnitSheet: boolean;
  summary: string;
  panels: SplitDetectedFloorPlanPanel[];
}

export interface CroppedFloorPlanPanelResult extends SplitDetectedFloorPlanPanel {
  croppedImageUrl: string;
}

export interface FloorPlanMediaCandidate {
  id?: string;
  category: MediaCategory | string;
  title: string;
  flatConfigLabel?: string;
  floorLevel?: string;
  imageUrl: string;
}

export interface SimilarFloorPlanGroup {
  groupKey: string;
  groupTitle: string;
  subtitle: string;
  bhkLabel: string;
  areaRangeLabel: string;
  priceRangeLabel: string;
  configs: FlatConfig[];
  units: PropertyUnitItem[];
  unitsByConfigId: Record<string, PropertyUnitItem[]>;
  towersCovered: string[];
  facings: string[];
  seriesTokens: string[];
  availableCount: number;
  reservedCount: number;
  soldCount: number;
  previewImageUrl: string | null;
}

function normalizeToken(val?: string | null): string {
  return (val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeCompact(val?: string | null): string {
  return (val || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function extractNumbersFromText(text: string): number[] {
  const matches = text.replace(/,/g, '').match(/\b\d{3,5}\b/g);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function normalizeFacingToken(facing?: string): string {
  const lower = (facing || '').toLowerCase().trim();
  if (!lower) return '';
  if (lower.includes('north-east') || lower.includes('northeast') || lower === 'ne') {
    return 'north-east';
  }
  if (lower.includes('north-west') || lower.includes('northwest') || lower === 'nw') {
    return 'north-west';
  }
  if (lower.includes('south-east') || lower.includes('southeast') || lower === 'se') {
    return 'south-east';
  }
  if (lower.includes('south-west') || lower.includes('southwest') || lower === 'sw') {
    return 'south-west';
  }
  if (lower.includes('east')) return 'east';
  if (lower.includes('west')) return 'west';
  if (lower.includes('north')) return 'north';
  if (lower.includes('south')) return 'south';
  return lower;
}

function normalizeBhkSignature(bhk?: string, plotSqYds?: number): string {
  if (plotSqYds && plotSqYds > 0) {
    return `plot-${Math.round(plotSqYds)}`;
  }
  const raw = (bhk || '').toLowerCase().trim();
  const bhkMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:bhk|bed)/i);
  if (bhkMatch) return `${bhkMatch[1]} bhk`;
  const sydMatch = raw.match(/(\d+)\s*(?:sq\.?\s*yd|sqyd)/i);
  if (sydMatch) return `plot-${sydMatch[1]}`;
  return normalizeToken(raw) || 'unit';
}

/**
 * Resolves the exact floor plan image URL for a given FlatConfig (and optional Villa floorLevel).
 * Prioritizes config-specific / cropped floorPlanUrl and exact flatConfigLabel matches
 * BEFORE doing strict area+facing matching, and avoids grabbing another size's plan blindly.
 */
export function resolveExactFloorPlanForConfig(params: {
  config?: FlatConfig | null;
  floorPlanMedia: Array<PropertyMediaItem | FloorPlanMediaCandidate>;
  propertyType: PropertyType;
  selectedFloorLevel?: string;
  totalConfigsCount?: number;
}): string | null {
  const {
    config,
    floorPlanMedia,
    propertyType,
    selectedFloorLevel = 'Ground Floor',
    totalConfigsCount = 1,
  } = params;

  const onlyFloorPlans = floorPlanMedia.filter((m) => m.category === 'floor_plan');
  if (!config) {
    return onlyFloorPlans[0]?.imageUrl || null;
  }

  const isVilla = propertyType === 'Villa';
  const cfgLabelLower = (config.label || '').toLowerCase().trim();
  const cfgIdCompact = normalizeCompact(config.id);
  const cfgFacingNorm = normalizeFacingToken(config.facing);
  const targetArea =
    config.plotSizeSqYards && config.plotSizeSqYards > 0
      ? config.plotSizeSqYards
      : config.superBuiltUpSqFt > 0
        ? config.superBuiltUpSqFt
        : config.carpetAreaSqFt;

  if (isVilla) {
    const levelLower = selectedFloorLevel.toLowerCase();
    const levelMatched = onlyFloorPlans.find((m) => {
      const mLevel = (m.floorLevel || '').toLowerCase();
      const mTitle = (m.title || '').toLowerCase();
      const levelOk = mLevel === levelLower || mTitle.includes(levelLower);
      if (!levelOk) return false;
      const mLabelLower = (m.flatConfigLabel || '').toLowerCase().trim();
      if (mLabelLower) return mLabelLower === cfgLabelLower;
      if (cfgLabelLower && mTitle.includes(cfgLabelLower)) return true;
      return totalConfigsCount <= 1;
    });
    if (levelMatched) return levelMatched.imageUrl;

    if (selectedFloorLevel === 'Ground Floor' && config.groundFloorPlanUrl) {
      return config.groundFloorPlanUrl;
    }
    if (selectedFloorLevel === 'First Floor' && config.firstFloorPlanUrl) {
      return config.firstFloorPlanUrl;
    }
    if (selectedFloorLevel === 'Second Floor' && config.secondFloorPlanUrl) {
      return config.secondFloorPlanUrl;
    }
  }

  // 1. Exact ID or exact flatConfigLabel match in floorPlanMedia
  const exactMediaMatch = onlyFloorPlans.find((m) => {
    const mIdCompact = normalizeCompact(m.id);
    if (cfgIdCompact && mIdCompact === `floorplan${cfgIdCompact}`) {
      return true;
    }
    const mLabelLower = (m.flatConfigLabel || '').toLowerCase().trim();
    return Boolean(cfgLabelLower && mLabelLower && mLabelLower === cfgLabelLower);
  });
  if (exactMediaMatch) return exactMediaMatch.imageUrl;

  // 2. Direct per-config cropped/assigned floorPlanUrl
  if (config.floorPlanUrl) {
    return config.floorPlanUrl;
  }

  // 3. Villa fallback level URLs if general floorPlanUrl wasn't set
  if (isVilla) {
    const villaAny =
      config.groundFloorPlanUrl || config.firstFloorPlanUrl || config.secondFloorPlanUrl;
    if (villaAny) return villaAny;
  }

  // 4. Strict semantic match against floorPlanMedia (never mismatch different sq.ft. areas)
  const bhkSig = normalizeBhkSignature(config.bhk, config.plotSizeSqYards);
  let bestMedia: FloorPlanMediaCandidate | null = null;
  let bestScore = 0;

  for (const m of onlyFloorPlans) {
    const hay = `${m.flatConfigLabel || ''} ${m.title || ''}`.toLowerCase();
    const hayCompact = normalizeCompact(hay);
    let score = 0;

    if (cfgLabelLower && hay.includes(cfgLabelLower)) {
      score += 50;
    }

    const mediaNumbers = extractNumbersFromText(hay);
    if (targetArea > 0 && mediaNumbers.length > 0) {
      const hasCloseArea = mediaNumbers.some((n) => Math.abs(n - targetArea) <= 15);
      const hasDifferentLargeArea = mediaNumbers.some(
        (n) => n >= 250 && Math.abs(n - targetArea) > 40
      );
      if (hasCloseArea) {
        score += 40;
      } else if (hasDifferentLargeArea) {
        // Explicit conflicting area number in title -> do not steal another unit's plan
        continue;
      }
    }

    const mBhkSig = normalizeBhkSignature(hay);
    if (bhkSig && (hay.includes(bhkSig) || mBhkSig === bhkSig || hayCompact.includes(normalizeCompact(config.bhk)))) {
      score += 15;
    }

    if (cfgFacingNorm && normalizeFacingToken(hay) === cfgFacingNorm) {
      score += 12;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMedia = m;
    }
  }

  if (bestMedia && bestScore >= 25) {
    return bestMedia.imageUrl;
  }

  // Only fall back to an unlabeled/single plan if the property effectively has 1 config or 1 matching BHK plan
  if (totalConfigsCount <= 1 && onlyFloorPlans.length > 0) {
    return onlyFloorPlans[0].imageUrl;
  }

  return null;
}

/**
 * Matches a concrete unit (`PropertyUnitItem`) back to its exact `FlatConfig`.
 */
export function findMatchingFlatConfigForUnit(
  unit: PropertyUnitItem | null | undefined,
  flatConfigs: FlatConfig[]
): FlatConfig | undefined {
  if (!unit || flatConfigs.length === 0) return flatConfigs[0];

  if (unit.configId) {
    const byId = flatConfigs.find((c) => c.id === unit.configId);
    if (byId) return byId;
  }

  const unitLabelLower = (unit.configLabel || '').toLowerCase().trim();
  if (unitLabelLower) {
    const byExactLabel = flatConfigs.find(
      (c) => c.label.toLowerCase().trim() === unitLabelLower
    );
    if (byExactLabel) return byExactLabel;
  }

  const unitBhkSig = normalizeBhkSignature(unit.bhk, unit.plotSizeSqYards);
  const unitFacing = normalizeFacingToken(unit.facing);
  const unitArea =
    unit.plotSizeSqYards && unit.plotSizeSqYards > 0
      ? unit.plotSizeSqYards
      : unit.areaSqFt;

  let best: FlatConfig | undefined;
  let bestScore = -1;

  for (const cfg of flatConfigs) {
    let score = 0;
    const cfgBhkSig = normalizeBhkSignature(cfg.bhk, cfg.plotSizeSqYards);
    if (cfgBhkSig === unitBhkSig) score += 20;

    const cfgArea =
      cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
        ? cfg.plotSizeSqYards
        : cfg.superBuiltUpSqFt;
    if (unitArea > 0 && cfgArea > 0) {
      const diff = Math.abs(unitArea - cfgArea);
      if (diff <= 5) score += 35;
      else if (diff <= 30) score += 20;
      else if (diff <= 100) score += 5;
      else score -= 15;
    }

    if (unitFacing && normalizeFacingToken(cfg.facing) === unitFacing) {
      score += 10;
    }
    if (unitLabelLower && cfg.label.toLowerCase().includes(unitLabelLower)) {
      score += 12;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cfg;
    }
  }

  return best || flatConfigs[0];
}

/**
 * Computes a stable grouping key so similar/identical/mirrored floor plans across
 * towers, phases, and unit series cluster cleanly together.
 */
export function computeFloorPlanGroupKey(
  cfg: FlatConfig,
  propertyType: PropertyType
): { groupKey: string; groupTitle: string } {
  const explicitGroup = (cfg.floorPlanGroup || '').trim();
  if (explicitGroup) {
    return {
      groupKey: `explicit:${normalizeCompact(explicitGroup)}`,
      groupTitle: explicitGroup,
    };
  }

  if (propertyType === 'Plot' || (cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0)) {
    const sqYds =
      cfg.plotSizeSqYards || Math.round((cfg.superBuiltUpSqFt || 0) / 9);
    const bucketYd = sqYds > 0 ? Math.round(sqYds / 10) * 10 : 0;
    const label = bucketYd > 0 ? `${bucketYd} Sq.Yds Plot Plan` : `${cfg.bhk || 'Plot'} Layout`;
    return {
      groupKey: `plot:${bucketYd}:${cfg.isCornerUnit ? 'corner' : 'regular'}`,
      groupTitle: label,
    };
  }

  const bhkSig = normalizeBhkSignature(cfg.bhk, cfg.plotSizeSqYards);
  const sbu = Math.round(Number(cfg.superBuiltUpSqFt) || 0);
  // Bucket within ±25 sq.ft. so mirrored variants (e.g. 1890 vs 1895 sq.ft. East/West) share the same typical plan group
  const areaBucket = sbu > 0 ? Math.round(sbu / 25) * 25 : 0;
  const bathCount = Math.max(0, Math.round(Number(cfg.bathrooms) || 0));
  const villaTag =
    propertyType === 'Villa' && cfg.villaType ? ` ${cfg.villaType}` : '';

  const niceBhk = (cfg.bhk || bhkSig).trim();
  const titleParts = [
    niceBhk + villaTag,
    sbu > 0 ? `${areaBucket.toLocaleString()} sq.ft. Plan` : '',
  ].filter(Boolean);

  return {
    groupKey: `${normalizeCompact(bhkSig)}${normalizeCompact(villaTag)}:${areaBucket}:b${bathCount}`,
    groupTitle: titleParts.join(' · ') || cfg.label,
  };
}

function extractSeriesTokenFromUnitNumber(unitNumber: string): string | null {
  const trimmed = (unitNumber || '').trim();
  if (!trimmed) return null;
  // Match trailing flat digits like A-1204 -> *-04, or A-401 -> *-01
  const flatMatch = trimmed.match(/[-/\s](\d{3,4})$/);
  if (flatMatch) {
    const numStr = flatMatch[1];
    return `Series ${numStr.slice(-2)}`;
  }
  const pureDigits = trimmed.match(/^(\d{3,4})$/);
  if (pureDigits) {
    return `Series ${pureDigits[1].slice(-2)}`;
  }
  return null;
}

/**
 * Groups similar floor plans & units across towers/phases/floors in the project.
 */
export function buildSimilarFloorPlanGroups(params: {
  flatConfigs: FlatConfig[];
  units: PropertyUnitItem[];
  floorPlanMedia?: Array<PropertyMediaItem | FloorPlanMediaCandidate>;
  propertyType: PropertyType;
  towers?: TowerSpec[];
  currency?: string;
}): SimilarFloorPlanGroup[] {
  const {
    flatConfigs,
    units,
    floorPlanMedia = [],
    propertyType,
  } = params;

  if (flatConfigs.length === 0) return [];

  // Map every unit to its matched FlatConfig id
  const unitsByCfgId = new Map<string, PropertyUnitItem[]>();
  for (const cfg of flatConfigs) {
    unitsByCfgId.set(cfg.id, []);
  }
  for (const unit of units) {
    const matchedCfg = findMatchingFlatConfigForUnit(unit, flatConfigs);
    if (!matchedCfg) continue;
    const list = unitsByCfgId.get(matchedCfg.id) || [];
    list.push(unit);
    unitsByCfgId.set(matchedCfg.id, list);
  }

  interface Bucket {
    groupKey: string;
    groupTitle: string;
    configs: FlatConfig[];
    units: PropertyUnitItem[];
    unitsByConfigId: Record<string, PropertyUnitItem[]>;
  }

  const buckets = new Map<string, Bucket>();

  for (const cfg of flatConfigs) {
    const { groupKey, groupTitle } = computeFloorPlanGroupKey(cfg, propertyType);
    const existing = buckets.get(groupKey);
    const cfgUnits = unitsByCfgId.get(cfg.id) || [];

    if (!existing) {
      buckets.set(groupKey, {
        groupKey,
        groupTitle,
        configs: [cfg],
        units: [...cfgUnits],
        unitsByConfigId: { [cfg.id]: [...cfgUnits] },
      });
    } else {
      existing.configs.push(cfg);
      existing.units.push(...cfgUnits);
      existing.unitsByConfigId[cfg.id] = [
        ...(existing.unitsByConfigId[cfg.id] || []),
        ...cfgUnits,
      ];
    }
  }

  const results: SimilarFloorPlanGroup[] = [];
  for (const b of buckets.values()) {
    const towersSet = new Set<string>();
    const seriesSet = new Set<string>();
    const facingsSet = new Set<string>();
    let availableCount = 0;
    let reservedCount = 0;
    let soldCount = 0;

    for (const c of b.configs) {
      if (c.facing?.trim()) facingsSet.add(c.facing.trim());
      if (c.unitSeries?.trim()) {
        c.unitSeries
          .split(/[,;|]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((s) => seriesSet.add(s));
      }
    }

    for (const u of b.units) {
      if (u.blockName?.trim()) towersSet.add(u.blockName.trim());
      if (u.facing?.trim()) facingsSet.add(u.facing.trim());
      if (u.status === 'available') availableCount += 1;
      else if (u.status === 'reserved') reservedCount += 1;
      else if (u.status === 'sold') soldCount += 1;

      const seriesToken = extractSeriesTokenFromUnitNumber(u.unitNumber);
      if (seriesToken && seriesSet.size < 6) {
        seriesSet.add(seriesToken);
      }
    }

    const areas = b.configs
      .map((c) => c.plotSizeSqYards || c.superBuiltUpSqFt)
      .filter((n) => n > 0);
    const isPlotGroup =
      propertyType === 'Plot' || b.configs.some((c) => Boolean(c.plotSizeSqYards));
    const unitSuffix = isPlotGroup ? 'Sq.Yds' : 'sq.ft.';
    let areaRangeLabel = '';
    if (areas.length > 0) {
      const minA = Math.min(...areas);
      const maxA = Math.max(...areas);
      areaRangeLabel =
        minA === maxA
          ? `${minA.toLocaleString()} ${unitSuffix}`
          : `${minA.toLocaleString()}–${maxA.toLocaleString()} ${unitSuffix}`;
    }

    const pricedConfigs = b.configs.filter((c) => (c.allInclusivePrice || c.basePrice) > 0);
    let priceRangeLabel = b.configs[0]?.priceFormatted || 'On Request';
    if (pricedConfigs.length > 1) {
      const sorted = [...pricedConfigs].sort(
        (x, y) => (x.allInclusivePrice || x.basePrice) - (y.allInclusivePrice || y.basePrice)
      );
      const lo = sorted[0].priceFormatted;
      const hi = sorted[sorted.length - 1].priceFormatted;
      priceRangeLabel = lo === hi ? lo : `${lo} – ${hi}`;
    }

    // Prefer exact cropped/matched plan from the first config that has one
    let previewImageUrl: string | null = null;
    for (const c of b.configs) {
      const resolved = resolveExactFloorPlanForConfig({
        config: c,
        floorPlanMedia,
        propertyType,
        totalConfigsCount: flatConfigs.length,
      });
      if (resolved) {
        previewImageUrl = resolved;
        break;
      }
    }

    const towersCovered = Array.from(towersSet).sort((x, y) =>
      x.localeCompare(y, undefined, { numeric: true })
    );
    const facings = Array.from(facingsSet);
    const seriesTokens = Array.from(seriesSet);

    const subtitleParts: string[] = [];
    if (b.configs.length > 1) {
      subtitleParts.push(`${b.configs.length} variants`);
    }
    if (facings.length > 0) {
      subtitleParts.push(facings.slice(0, 3).join(', '));
    }
    if (b.units.length > 0) {
      subtitleParts.push(
        `${b.units.length} ${b.units.length === 1 ? 'unit' : 'units'}${
          towersCovered.length > 0 ? ` across ${towersCovered.slice(0, 3).join(', ')}` : ''
        }`
      );
    }

    results.push({
      groupKey: b.groupKey,
      groupTitle: b.groupTitle,
      subtitle: subtitleParts.join(' · '),
      bhkLabel: b.configs[0]?.bhk || 'Unit',
      areaRangeLabel,
      priceRangeLabel,
      configs: b.configs,
      units: b.units,
      unitsByConfigId: b.unitsByConfigId,
      towersCovered,
      facings,
      seriesTokens,
      availableCount,
      reservedCount,
      soldCount,
      previewImageUrl,
    });
  }

  return results;
}

export async function splitFloorPlanImageWithApi(params: {
  imageUrl: string;
  propertyType?: PropertyType;
  existingConfigs?: FlatConfig[];
}): Promise<SplitFloorPlanSheetResponse> {
  const resp = await fetch('/api/split-floor-plan-sheet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageUrl: params.imageUrl,
      propertyType: params.propertyType,
      existingConfigs: (params.existingConfigs || []).map((c) => ({
        id: c.id,
        label: c.label,
        bhk: c.bhk,
        superBuiltUpSqFt: c.superBuiltUpSqFt,
        facing: c.facing,
      })),
    }),
  });

  const json = await parseApiJsonResponse<{
    data?: SplitFloorPlanSheetResponse;
    error?: string;
  }>(resp, 'Unable to detect individual unit plans from this floor plan image.');

  if (!json.data) {
    throw new Error(json.error || 'Floor plan splitter returned empty output.');
  }

  return json.data;
}

export async function cropDetectedFloorPlanPanels(
  sourceImageUrl: string,
  panels: SplitDetectedFloorPlanPanel[],
  options?: { maxWidth?: number; maxCharLength?: number }
): Promise<CroppedFloorPlanPanelResult[]> {
  const cropped = await Promise.all(
    panels.map(async (panel) => {
      const box: NormalizedCropBox = {
        yMin: panel.yMin,
        xMin: panel.xMin,
        yMax: panel.yMax,
        xMax: panel.xMax,
      };
      const imageUrl = isMeaningfulSubRegionCrop(box)
        ? await cropFloorPlanRegion(sourceImageUrl, box, {
            maxWidth: options?.maxWidth ?? 1440,
            maxCharLength: options?.maxCharLength ?? 140000,
          })
        : sourceImageUrl;

      return {
        ...panel,
        croppedImageUrl: imageUrl,
      };
    })
  );
  return cropped;
}

/**
 * Matches a detected cropped panel back to the closest existing FlatConfig, if any.
 */
export function matchDetectedPanelToFlatConfig(
  panel: SplitDetectedFloorPlanPanel,
  flatConfigs: FlatConfig[],
  usedConfigIds?: Set<string>
): FlatConfig | undefined {
  if (flatConfigs.length === 0) return undefined;
  const panelLabel = panel.label.toLowerCase().trim();
  const panelBhk = normalizeBhkSignature(panel.bhk);
  const panelFacing = normalizeFacingToken(panel.facing);

  let best: FlatConfig | undefined;
  let bestScore = 0;

  for (const cfg of flatConfigs) {
    if (usedConfigIds?.has(cfg.id)) continue;
    let score = 0;
    const cfgLabel = cfg.label.toLowerCase().trim();
    const cfgBhk = normalizeBhkSignature(cfg.bhk, cfg.plotSizeSqYards);
    const cfgFacing = normalizeFacingToken(cfg.facing);

    if (panelLabel && cfgLabel && (panelLabel === cfgLabel || panelLabel.includes(cfgLabel) || cfgLabel.includes(panelLabel))) {
      score += 40;
    }
    if (panel.superBuiltUpSqFt > 0 && cfg.superBuiltUpSqFt > 0) {
      const diff = Math.abs(panel.superBuiltUpSqFt - cfg.superBuiltUpSqFt);
      if (diff <= 10) score += 40;
      else if (diff <= 35) score += 20;
      else if (diff > 80) score -= 25;
    }
    if (panelBhk && cfgBhk === panelBhk) {
      score += 18;
    }
    if (panelFacing && cfgFacing === panelFacing) {
      score += 14;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cfg;
    }
  }

  return bestScore >= 25 ? best : undefined;
}
