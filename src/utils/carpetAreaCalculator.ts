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

  return json.data;
}
