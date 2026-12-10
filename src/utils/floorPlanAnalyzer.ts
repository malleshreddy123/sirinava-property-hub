import {
  FlatConfig,
  FloorPlanLayoutAnalysis,
  PropertyMediaItem,
  PropertyType,
  PropertyUnitItem,
} from '../types/property';
import { parseApiJsonResponse } from './apiResponse';
import { collectFloorPlanImagesForConfig } from './carpetAreaCalculator';

export interface AnalyzeFloorPlanParams {
  propertyId?: string;
  projectTitle?: string;
  propertyType: PropertyType;
  locality?: string;
  config: FlatConfig;
  floorPlanMedia?: PropertyMediaItem[];
  selectedUnit?: PropertyUnitItem | null;
  floorLevel?: string;
  matchingFloorPlanImage?: string | null;
}

function buildCacheKey(params: AnalyzeFloorPlanParams): string {
  return [
    'meridian_fp_analysis_v1',
    params.propertyId || 'proj',
    params.config.id,
    params.selectedUnit?.id || 'cfg',
    params.floorLevel || 'all',
  ].join('::');
}

export function getCachedFloorPlanAnalysis(
  params: AnalyzeFloorPlanParams
): FloorPlanLayoutAnalysis | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(buildCacheKey(params));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FloorPlanLayoutAnalysis;
    if (
      parsed &&
      typeof parsed.summary === 'string' &&
      Array.isArray(parsed.strengths) &&
      Array.isArray(parsed.limitations)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function setCachedFloorPlanAnalysis(
  params: AnalyzeFloorPlanParams,
  analysis: FloorPlanLayoutAnalysis
): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(buildCacheKey(params), JSON.stringify(analysis));
  } catch {
    // Ignore storage quota errors
  }
}

export async function analyzeFloorPlanLayoutApi(
  params: AnalyzeFloorPlanParams
): Promise<FloorPlanLayoutAnalysis> {
  const { config, floorPlanMedia = [], propertyType, matchingFloorPlanImage, selectedUnit } =
    params;

  const collected = collectFloorPlanImagesForConfig(config, floorPlanMedia, propertyType);
  const imageUrls: string[] = [];
  if (matchingFloorPlanImage && !imageUrls.includes(matchingFloorPlanImage)) {
    imageUrls.push(matchingFloorPlanImage);
  }
  for (const url of collected) {
    if (url && !imageUrls.includes(url)) {
      imageUrls.push(url);
    }
  }

  const response = await fetch('/api/analyze-floor-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageUrls: imageUrls.slice(0, 4),
      projectTitle: params.projectTitle,
      propertyType,
      locality: params.locality,
      unitLabel: config.label,
      bhk: config.bhk,
      facing: selectedUnit?.facing || config.facing,
      superBuiltUpSqFt: selectedUnit?.areaSqFt || config.superBuiltUpSqFt,
      carpetAreaSqFt: selectedUnit?.carpetAreaSqFt || config.carpetAreaSqFt,
      plotSizeSqYards: selectedUnit?.plotSizeSqYards || config.plotSizeSqYards,
      roadWidthFt: config.roadWidthFt,
      isCornerUnit: selectedUnit?.isCornerUnit ?? config.isCornerUnit,
      bathrooms: config.bathrooms,
      balconies: config.balconies,
      villaType: config.villaType,
      hasMaidRoom: config.hasMaidRoom,
      hasHomeTheater: config.hasHomeTheater,
      unitSeries: config.unitSeries,
      floorLevel: params.floorLevel,
      selectedUnitNumber: selectedUnit?.unitNumber,
      selectedFloorNumber: selectedUnit?.floorNumber,
      selectedBlockName: selectedUnit?.blockName,
      carpetAreaRooms: selectedUnit?.carpetAreaRooms || config.carpetAreaRooms,
    }),
  });

  const json = await parseApiJsonResponse<{
    data?: FloorPlanLayoutAnalysis;
    error?: string;
  }>(response, 'Unable to analyze this floor plan layout right now.');

  if (!json.data || !json.data.summary) {
    throw new Error(json.error || 'Floor plan analysis returned an incomplete response.');
  }

  setCachedFloorPlanAnalysis(params, json.data);
  return json.data;
}
