import {
  CarpetAreaRoom,
  CarpetAreaSource,
  FlatConfig,
  PropertyMediaItem,
  PropertyType,
} from '../types/property';
import { parseApiJsonResponse } from './apiResponse';
import { resolveExactFloorPlanForConfig } from './floorPlanGrouping';

export interface FloorPlanMediaLike {
  id?: string;
  category: string;
  title: string;
  flatConfigLabel?: string;
  floorLevel?: string;
  imageUrl: string;
}

export interface CarpetAreaCalculationResult {
  carpetAreaSqFt: number;
  source: CarpetAreaSource;
  notes: string;
  rooms: CarpetAreaRoom[];
}

export function collectFloorPlanImagesForConfig(
  cfg: FlatConfig,
  floorPlanMedia: Array<PropertyMediaItem | FloorPlanMediaLike>,
  propertyType: PropertyType
): string[] {
  const urls: string[] = [];
  const pushUnique = (u?: string | null) => {
    if (u && typeof u === 'string' && !urls.includes(u)) {
      urls.push(u);
    }
  };

  if (propertyType === 'Villa') {
    for (const lvl of ['Ground Floor', 'First Floor', 'Second Floor']) {
      pushUnique(
        resolveExactFloorPlanForConfig({
          config: cfg,
          floorPlanMedia,
          propertyType,
          selectedFloorLevel: lvl,
        })
      );
    }
    pushUnique(cfg.groundFloorPlanUrl);
    pushUnique(cfg.firstFloorPlanUrl);
    pushUnique(cfg.secondFloorPlanUrl);
    pushUnique(cfg.floorPlanUrl);
  } else {
    pushUnique(
      resolveExactFloorPlanForConfig({
        config: cfg,
        floorPlanMedia,
        propertyType,
      })
    );
    pushUnique(cfg.floorPlanUrl);
  }

  const labelLower = (cfg.label || '').toLowerCase().trim();
  const cfgIdLower = (cfg.id || '').toLowerCase().trim();
  for (const m of floorPlanMedia) {
    if (m.category !== 'floor_plan') continue;
    const mLabel = (m.flatConfigLabel || '').toLowerCase().trim();
    const mTitle = (m.title || '').toLowerCase().trim();
    const mId = (m.id || '').toLowerCase().trim();
    if (
      (cfgIdLower && mId === `floorplan-${cfgIdLower}`) ||
      (labelLower && mLabel === labelLower) ||
      (labelLower && mTitle.includes(labelLower))
    ) {
      pushUnique(m.imageUrl);
    }
  }

  return urls.slice(0, 4);
}

export interface CarpetRoomBreakdown {
  allRoomsSqFt: number;
  balconySqFt: number;
  utilitySqFt: number;
  interiorExclBalconySqFt: number;
  interiorExclBalconyAndUtilitySqFt: number;
}

export function isBalconyOrUtilityRoomName(name: string): {
  isBalcony: boolean;
  isUtility: boolean;
} {
  const n = (name || '').toLowerCase();
  const isBalcony =
    n.includes('balcon') ||
    n.includes('sit-out') ||
    n.includes('sitout') ||
    n.includes('deck') ||
    n.includes('terrace') ||
    n.includes('patio') ||
    n.includes('verandah');
  const isUtility =
    n.includes('utility') ||
    n.includes('wash') ||
    n.includes('laundry') ||
    n.includes('store');
  return { isBalcony, isUtility };
}

export function computeRoomAreaBreakdown(
  rooms?: CarpetAreaRoom[]
): CarpetRoomBreakdown {
  let allRoomsSqFt = 0;
  let balconySqFt = 0;
  let utilitySqFt = 0;

  if (Array.isArray(rooms)) {
    for (const r of rooms) {
      const area = Math.max(0, Number(r?.areaSqFt) || 0);
      if (area <= 0) continue;
      allRoomsSqFt += area;
      const { isBalcony, isUtility } = isBalconyOrUtilityRoomName(r.room || '');
      if (isBalcony) balconySqFt += area;
      else if (isUtility) utilitySqFt += area;
    }
  }

  return {
    allRoomsSqFt: Math.round(allRoomsSqFt),
    balconySqFt: Math.round(balconySqFt),
    utilitySqFt: Math.round(utilitySqFt),
    interiorExclBalconySqFt: Math.round(Math.max(0, allRoomsSqFt - balconySqFt)),
    interiorExclBalconyAndUtilitySqFt: Math.round(
      Math.max(0, allRoomsSqFt - balconySqFt - utilitySqFt)
    ),
  };
}

/**
 * Resolves unit Carpet Area including Utility and Balcony / Sit-out / Deck areas.
 * Automatically reconciles previously persisted RERA-only totals when room breakdowns
 * already contain Utility / Balcony measurements, without double-counting.
 */
export function resolveEffectiveCarpetAreaSqFt(params: {
  carpetAreaSqFt?: number;
  carpetAreaRooms?: CarpetAreaRoom[];
  superBuiltUpSqFt?: number;
  plotSizeSqYards?: number;
  propertyType?: PropertyType;
}): number {
  const {
    carpetAreaSqFt = 0,
    carpetAreaRooms,
    superBuiltUpSqFt = 0,
    plotSizeSqYards = 0,
    propertyType,
  } = params;

  if (propertyType === 'Plot' || (plotSizeSqYards > 0 && propertyType !== 'Apartment' && propertyType !== 'Villa')) {
    if (plotSizeSqYards > 0) return Math.round(plotSizeSqYards * 9);
    if (superBuiltUpSqFt > 0) return Math.round(superBuiltUpSqFt);
    return Math.max(0, Math.round(carpetAreaSqFt));
  }

  const sbu = Math.max(0, Math.round(Number(superBuiltUpSqFt) || 0));
  const raw = Math.max(0, Math.round(Number(carpetAreaSqFt) || 0));
  const breakdown = computeRoomAreaBreakdown(carpetAreaRooms);

  const clampSbu = (val: number) =>
    sbu > 0 && raw <= sbu ? Math.min(sbu, Math.round(val)) : Math.round(val);

  if (breakdown.allRoomsSqFt > 0) {
    if (raw <= 0) {
      return sbu > 0
        ? Math.min(sbu, breakdown.allRoomsSqFt)
        : breakdown.allRoomsSqFt;
    }

    // If raw excluded Balcony (and/or Utility) that exist in carpetAreaRooms, add them cleanly
    if (breakdown.balconySqFt > 0 || breakdown.utilitySqFt > 0) {
      const distNew = Math.min(
        Math.abs(raw - breakdown.allRoomsSqFt),
        Math.abs(raw - breakdown.allRoomsSqFt * 1.04)
      );
      const distExclBalcony = Math.min(
        Math.abs(raw - breakdown.interiorExclBalconySqFt),
        Math.abs(raw - breakdown.interiorExclBalconySqFt * 1.04)
      );
      const distExclBoth = Math.min(
        Math.abs(raw - breakdown.interiorExclBalconyAndUtilitySqFt),
        Math.abs(raw - breakdown.interiorExclBalconyAndUtilitySqFt * 1.04)
      );

      if (breakdown.utilitySqFt > 0 && distExclBoth + 5 < distNew && distExclBoth <= distExclBalcony) {
        return clampSbu(raw + breakdown.balconySqFt + breakdown.utilitySqFt);
      }
      if (breakdown.balconySqFt > 0 && distExclBalcony + 5 < distNew) {
        return clampSbu(raw + breakdown.balconySqFt);
      }
    }

    if (raw < breakdown.allRoomsSqFt && (sbu <= 0 || breakdown.allRoomsSqFt <= sbu)) {
      return breakdown.allRoomsSqFt;
    }
    return raw;
  }

  if (raw > 0) return raw;
  if (sbu > 0) return Math.round(sbu * 0.78);
  return 0;
}

export function formatCarpetEfficiency(
  carpetAreaSqFt?: number,
  superBuiltUpSqFt?: number
): string | null {
  if (
    !carpetAreaSqFt ||
    !superBuiltUpSqFt ||
    carpetAreaSqFt <= 0 ||
    superBuiltUpSqFt <= 0
  ) {
    return null;
  }
  const pct = Math.round((carpetAreaSqFt / superBuiltUpSqFt) * 100);
  if (pct <= 0 || pct > 100) return null;
  return `${pct}%`;
}

const DRAWING_SCAN_CACHE_PREFIX = 'sirinava_drawing_rooms_v3:';
const DRAWING_SCAN_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const inflightDrawingScans = new Map<string, Promise<CarpetAreaCalculationResult>>();

function buildDrawingScanCacheKey(primaryImageUrl: string, unitLabel?: string): string {
  const cleanUrl = (primaryImageUrl || '').trim();
  const shortUrl =
    cleanUrl.length > 180
      ? `${cleanUrl.slice(0, 80)}_${cleanUrl.slice(-80)}_${cleanUrl.length}`
      : cleanUrl;
  const normLabel = (unitLabel || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let hash = 5381;
  const raw = `${shortUrl}::${normLabel}`;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(i)) | 0;
  }
  return `${DRAWING_SCAN_CACHE_PREFIX}${Math.abs(hash).toString(36)}_${normLabel.slice(0, 24)}`;
}

function hasValidRoomBounds(rooms?: CarpetAreaRoom[]): boolean {
  if (!Array.isArray(rooms) || rooms.length === 0) return false;
  return rooms.some(
    (r) =>
      Boolean(r.bounds) &&
      Number.isFinite(r.bounds!.xMax) &&
      Number.isFinite(r.bounds!.xMin) &&
      r.bounds!.xMax > r.bounds!.xMin &&
      r.bounds!.yMax > r.bounds!.yMin
  );
}

export function getCachedCarpetAreaResult(
  primaryImageUrl?: string | null,
  unitLabel?: string
): CarpetAreaCalculationResult | null {
  if (!primaryImageUrl || typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const key = buildDrawingScanCacheKey(primaryImageUrl, unitLabel);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      savedAt?: number;
      result?: CarpetAreaCalculationResult;
    };
    if (!parsed?.result || !Array.isArray(parsed.result.rooms)) return null;
    if (
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt > DRAWING_SCAN_CACHE_TTL_MS
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (!hasValidRoomBounds(parsed.result.rooms)) return null;
    return parsed.result;
  } catch {
    return null;
  }
}

export function setCachedCarpetAreaResult(
  primaryImageUrl: string,
  unitLabel: string | undefined,
  result: CarpetAreaCalculationResult
): void {
  if (!primaryImageUrl || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  if (!hasValidRoomBounds(result.rooms)) return;
  try {
    const key = buildDrawingScanCacheKey(primaryImageUrl, unitLabel);
    window.localStorage.setItem(
      key,
      JSON.stringify({
        savedAt: Date.now(),
        result,
      })
    );
  } catch {
    // Ignore quota errors
  }
}

export async function calculateCarpetAreaFromFloorPlanApi(params: {
  imageUrls: string[];
  unitLabel?: string;
  bhk?: string;
  superBuiltUpSqFt?: number;
  propertyType?: PropertyType;
}): Promise<CarpetAreaCalculationResult> {
  const response = await fetch('/api/calculate-carpet-area', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageUrls: params.imageUrls.slice(0, 4),
      unitLabel: params.unitLabel,
      bhk: params.bhk,
      superBuiltUpSqFt: params.superBuiltUpSqFt,
      propertyType: params.propertyType,
    }),
  });

  const json = await parseApiJsonResponse<{
    data?: CarpetAreaCalculationResult;
    error?: string;
  }>(response, 'Unable to calculate carpet area from the floor plan.');

  if (!json.data || !Number.isFinite(json.data.carpetAreaSqFt) || json.data.carpetAreaSqFt <= 0) {
    throw new Error(json.error || 'Could not compute carpet area from this floor plan.');
  }

  if (params.imageUrls[0]) {
    setCachedCarpetAreaResult(params.imageUrls[0], params.unitLabel, json.data);
  }

  return json.data;
}

export async function detectDrawingRoomsWithCache(params: {
  imageUrls: string[];
  unitLabel?: string;
  bhk?: string;
  superBuiltUpSqFt?: number;
  propertyType?: PropertyType;
  forceRefresh?: boolean;
}): Promise<CarpetAreaCalculationResult> {
  const primaryUrl = params.imageUrls[0];
  if (!primaryUrl) {
    throw new Error('No floor plan drawing URL provided to scan.');
  }

  if (!params.forceRefresh) {
    const cached = getCachedCarpetAreaResult(primaryUrl, params.unitLabel);
    if (cached) return cached;
  }

  const inflightKey = buildDrawingScanCacheKey(primaryUrl, params.unitLabel);
  const existing = inflightDrawingScans.get(inflightKey);
  if (existing && !params.forceRefresh) {
    return existing;
  }

  const promise = calculateCarpetAreaFromFloorPlanApi(params).finally(() => {
    inflightDrawingScans.delete(inflightKey);
  });

  inflightDrawingScans.set(inflightKey, promise);
  return promise;
}

