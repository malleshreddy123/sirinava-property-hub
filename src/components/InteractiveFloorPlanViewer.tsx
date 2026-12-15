import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Compass,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  RotateCw,
  Ruler,
  Sparkles,
  View,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CarpetAreaRoom,
  CarpetAreaSource,
  FlatConfig,
  FloorPlanLayoutAnalysis,
  PropertyMediaItem,
  PropertyType,
  PropertyUnitItem,
  TowerSpec,
} from '../types/property';
import { FloorPlanAiAnalysisPanel } from './FloorPlanAiAnalysisPanel';
import {
  CarpetAreaCalculationResult,
  collectFloorPlanImagesForConfig,
  detectDrawingRoomsWithCache,
  formatCarpetEfficiency,
  getCachedCarpetAreaResult,
  resolveEffectiveCarpetAreaSqFt,
} from '../utils/carpetAreaCalculator';
import {
  buildSimilarFloorPlanGroups,
  findMatchingFlatConfigForUnit,
  SimilarFloorPlanGroup,
} from '../utils/floorPlanGrouping';
import {
  AreaDisplayUnit,
  formatAreaByUnit,
  formatDimensionsByUnit,
  generateUnitFloorPlanLayout,
} from '../utils/floorPlanLayout';
import {
  FloorPlan3DCanvas,
  FloorPlan3DCanvasHandle,
} from './FloorPlan3DCanvas';
import {
  ExactDrawingInteractiveOverlay,
  FloorPlanShowcaseModal,
  FloorPlanViewMode,
} from './FloorPlanShowcaseModal';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';

export type FloorLevelFilter = 'Ground Floor' | 'First Floor' | 'Second Floor';
type ViewerDisplayMode = FloorPlanViewMode;
type SidebarTab = 'rooms' | 'units';

interface InteractiveFloorPlanViewerProps {
  propertyId?: string;
  projectTitle?: string;
  locality?: string;
  propertyType: PropertyType;
  flatConfigs: FlatConfig[];
  selectedConfigId: string;
  onSelectConfig: (configId: string) => void;
  units?: PropertyUnitItem[];
  towers?: TowerSpec[];
  selectedUnitId?: string | null;
  onSelectUnitId?: (unitId: string | null) => void;
  selectedFloorLevel: FloorLevelFilter;
  onSelectFloorLevel: (level: FloorLevelFilter) => void;
  hasVillaFloorLevels: boolean;
  matchingFloorPlanImage: string | null;
  floorPlanMedia: PropertyMediaItem[];
  onCalculateCarpetArea: (configId: string) => Promise<void>;
  calculatingCarpetConfigId: string | null;
  carpetCalcError: string | null;
  onOpenLightbox: (url: string, title: string) => void;
  onOpenVirtualTour: () => void;
  onOpenMortgageForConfig: (configId: string) => void;
  onSaveConfigAnalysis?: (
    configId: string,
    analysis: FloorPlanLayoutAnalysis
  ) => void | Promise<void>;
  onSaveScannedCarpetRooms?: (
    configId: string,
    carpetAreaSqFt: number,
    rooms: CarpetAreaRoom[],
    source: CarpetAreaSource
  ) => void | Promise<void>;
}

export const InteractiveFloorPlanViewer: React.FC<
  InteractiveFloorPlanViewerProps
> = ({
  propertyId,
  projectTitle,
  locality,
  propertyType,
  flatConfigs,
  selectedConfigId,
  onSelectConfig,
  units = [],
  towers = [],
  selectedUnitId = null,
  onSelectUnitId,
  selectedFloorLevel,
  onSelectFloorLevel,
  hasVillaFloorLevels,
  matchingFloorPlanImage,
  floorPlanMedia,
  onCalculateCarpetArea,
  calculatingCarpetConfigId,
  carpetCalcError,
  onOpenLightbox,
  onOpenVirtualTour,
  onOpenMortgageForConfig,
  onSaveConfigAnalysis,
  onSaveScannedCarpetRooms,
}) => {
  const isPlot = propertyType === 'Plot';
  const isVilla = propertyType === 'Villa';

  const selectedIndex = useMemo(() => {
    const idx = flatConfigs.findIndex((c) => c.id === selectedConfigId);
    return idx >= 0 ? idx : 0;
  }, [flatConfigs, selectedConfigId]);

  const selectedConfig = flatConfigs[selectedIndex] || flatConfigs[0];

  const [displayMode, setDisplayMode] = useState<ViewerDisplayMode>('3d');
  const [displayUnit, setDisplayUnit] = useState<AreaDisplayUnit>('sqft');
  const [studioOpen, setStudioOpen] = useState<boolean>(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('rooms');
  const [similarTowerFilter, setSimilarTowerFilter] = useState<string>('all');
  const [zoom, setZoom] = useState<number>(1);
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [scannedByPlanKey, setScannedByPlanKey] = useState<
    Record<string, CarpetAreaCalculationResult>
  >({});
  const [isScanningDrawing, setIsScanningDrawing] = useState<boolean>(false);
  const [drawingScanError, setDrawingScanError] = useState<string | null>(null);
  const autoScanAttemptedRef = useRef<Set<string>>(new Set());

  const threeCanvasRef = useRef<FloorPlan3DCanvasHandle | null>(null);

  // Reset viewport framing cleanly when switching unit, configuration, or level
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSelectedRoomId(null);
    setHoveredRoomId(null);
  }, [selectedConfig?.id, selectedUnitId, selectedFloorLevel]);

  // If brochure mode was active and the newly selected variant has no uploaded plan image, fall back cleanly to 3D
  useEffect(() => {
    if (displayMode === 'brochure' && !matchingFloorPlanImage) {
      setDisplayMode('3d');
    }
  }, [displayMode, matchingFloorPlanImage]);

  const similarGroups = useMemo<SimilarFloorPlanGroup[]>(
    () =>
      buildSimilarFloorPlanGroups({
        flatConfigs,
        units,
        floorPlanMedia,
        propertyType,
        towers,
      }),
    [flatConfigs, units, floorPlanMedia, propertyType, towers]
  );

  const activeGroup = useMemo<SimilarFloorPlanGroup | undefined>(() => {
    if (similarGroups.length === 0) return undefined;
    return (
      similarGroups.find((g) =>
        g.configs.some((c) => c.id === selectedConfig?.id)
      ) || similarGroups[0]
    );
  }, [similarGroups, selectedConfig]);

  useEffect(() => {
    setSimilarTowerFilter('all');
  }, [activeGroup?.groupKey]);

  const selectedUnit = useMemo(
    () => (selectedUnitId ? units.find((u) => u.id === selectedUnitId) || null : null),
    [units, selectedUnitId]
  );

  const unitsForSelectedConfig = useMemo(() => {
    if (!selectedConfig || !activeGroup) return [];
    const list = activeGroup.unitsByConfigId[selectedConfig.id] || [];
    const rank = { available: 0, reserved: 1, sold: 2 } as const;
    return [...list].sort((a, b) => {
      const rDiff = rank[a.status] - rank[b.status];
      if (rDiff !== 0) return rDiff;
      return a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true });
    });
  }, [activeGroup, selectedConfig]);

  const activeGroupUnitsGroupedByTower = useMemo(() => {
    if (!activeGroup) return [];
    const map = new Map<string, PropertyUnitItem[]>();
    for (const u of activeGroup.units) {
      const tower = u.blockName || 'Main Block';
      const arr = map.get(tower) || [];
      arr.push(u);
      map.set(tower, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([towerName, towerUnits]) => ({
        towerName,
        units: [...towerUnits].sort((a, b) =>
          a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true })
        ),
      }));
  }, [activeGroup]);

  const filteredSidebarSimilarUnits = useMemo(() => {
    if (!activeGroup) return [];
    const list =
      similarTowerFilter === 'all'
        ? activeGroup.units
        : activeGroup.units.filter((u) => u.blockName === similarTowerFilter);
    const rank = { available: 0, reserved: 1, sold: 2 } as const;
    return [...list].sort((a, b) => {
      const rDiff = rank[a.status] - rank[b.status];
      if (rDiff !== 0) return rDiff;
      const tDiff = a.blockName.localeCompare(b.blockName, undefined, {
        numeric: true,
      });
      if (tDiff !== 0) return tDiff;
      return a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true });
    });
  }, [activeGroup, similarTowerFilter]);

  const planScanKey =
    selectedConfig && matchingFloorPlanImage
      ? `${selectedConfig.id}::${matchingFloorPlanImage}`
      : '';

  const effectiveSelectedConfig = useMemo(() => {
    if (!selectedConfig) return selectedConfig;
    const savedHasBounds = Boolean(
      selectedConfig.carpetAreaRooms?.some(
        (r) =>
          Boolean(r.bounds) &&
          r.bounds!.xMax > r.bounds!.xMin &&
          r.bounds!.yMax > r.bounds!.yMin
      )
    );
    if (savedHasBounds) return selectedConfig;

    const cachedScan =
      (planScanKey ? scannedByPlanKey[planScanKey] : undefined) ||
      (matchingFloorPlanImage
        ? getCachedCarpetAreaResult(matchingFloorPlanImage, selectedConfig.label)
        : null);

    if (cachedScan?.rooms?.length) {
      return {
        ...selectedConfig,
        carpetAreaSqFt: cachedScan.carpetAreaSqFt || selectedConfig.carpetAreaSqFt,
        carpetAreaRooms: cachedScan.rooms,
        carpetAreaSource: cachedScan.source || selectedConfig.carpetAreaSource,
      };
    }

    return selectedConfig;
  }, [selectedConfig, planScanKey, scannedByPlanKey, matchingFloorPlanImage]);

  const blueprint = useMemo(() => {
    if (!effectiveSelectedConfig) return null;
    return generateUnitFloorPlanLayout(
      effectiveSelectedConfig,
      propertyType,
      isVilla ? selectedFloorLevel : undefined
    );
  }, [effectiveSelectedConfig, propertyType, isVilla, selectedFloorLevel]);

  const hasBlueprintImageBounds = useMemo(
    () =>
      Boolean(
        blueprint?.rooms.some(
          (r) =>
            Boolean(r.imageBounds) &&
            r.imageBounds!.xMax > r.imageBounds!.xMin &&
            r.imageBounds!.yMax > r.imageBounds!.yMin
        )
      ),
    [blueprint]
  );

  const handleScanExactDrawing = async (forceRefresh = false) => {
    if (!selectedConfig || !matchingFloorPlanImage || isPlot) return;
    const cfgImages = collectFloorPlanImagesForConfig(
      selectedConfig,
      floorPlanMedia,
      propertyType
    );
    const urls = [
      matchingFloorPlanImage,
      ...cfgImages.filter((u) => u !== matchingFloorPlanImage),
    ].slice(0, 4);

    const key = `${selectedConfig.id}::${matchingFloorPlanImage}`;
    setIsScanningDrawing(true);
    setDrawingScanError(null);
    try {
      const result = await detectDrawingRoomsWithCache({
        imageUrls: urls,
        unitLabel: selectedConfig.label,
        bhk: selectedConfig.bhk,
        superBuiltUpSqFt: selectedConfig.superBuiltUpSqFt,
        propertyType,
        forceRefresh,
      });
      setScannedByPlanKey((prev) => ({ ...prev, [key]: result }));
      if (result.rooms?.length && onSaveScannedCarpetRooms) {
        await onSaveScannedCarpetRooms(
          selectedConfig.id,
          result.carpetAreaSqFt,
          result.rooms,
          result.source
        );
      }
    } catch (err) {
      setDrawingScanError(
        err instanceof Error
          ? err.message
          : 'Unable to detect room highlights on this drawing.'
      );
    } finally {
      setIsScanningDrawing(false);
    }
  };

  useEffect(() => {
    if (
      !matchingFloorPlanImage ||
      !selectedConfig ||
      isPlot ||
      hasBlueprintImageBounds
    ) {
      return;
    }
    const key = `${selectedConfig.id}::${matchingFloorPlanImage}`;
    if (autoScanAttemptedRef.current.has(key)) return;
    autoScanAttemptedRef.current.add(key);
    void handleScanExactDrawing(false);
  }, [
    matchingFloorPlanImage,
    selectedConfig?.id,
    isPlot,
    hasBlueprintImageBounds,
  ]);

  useEffect(() => {
    setDrawingScanError(null);
  }, [selectedConfig?.id, matchingFloorPlanImage]);

  const activeRoom = useMemo(() => {
    if (!blueprint) return null;
    const targetId = hoveredRoomId || selectedRoomId;
    if (!targetId) return null;
    return blueprint.rooms.find((r) => r.id === targetId) || null;
  }, [blueprint, hoveredRoomId, selectedRoomId]);

  if (!selectedConfig || !blueprint) {
    return (
      <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
        No apartment or unit configurations are available for this property yet.
      </div>
    );
  }

  const configImageUrls = collectFloorPlanImagesForConfig(
    selectedConfig,
    floorPlanMedia,
    propertyType
  );
  const resolvedDisplayedCarpetSqFt =
    blueprint.carpetAreaSqFt > 0
      ? blueprint.carpetAreaSqFt
      : resolveEffectiveCarpetAreaSqFt({
          carpetAreaSqFt:
            effectiveSelectedConfig?.carpetAreaSqFt ?? selectedConfig.carpetAreaSqFt,
          carpetAreaRooms:
            effectiveSelectedConfig?.carpetAreaRooms ?? selectedConfig.carpetAreaRooms,
          superBuiltUpSqFt: selectedConfig.superBuiltUpSqFt,
          plotSizeSqYards: selectedConfig.plotSizeSqYards,
          propertyType,
        });
  const efficiencyPct = formatCarpetEfficiency(
    resolvedDisplayedCarpetSqFt,
    selectedConfig.superBuiltUpSqFt
  );

  const handleResetView = () => {
    if (displayMode === '3d') {
      threeCanvasRef.current?.resetView();
      return;
    }
    setZoom(1);
    setRotationDeg(0);
    setPan({ x: 0, y: 0 });
  };

  const handleStepConfig = (delta: number) => {
    if (flatConfigs.length <= 1) return;
    const nextIdx = (selectedIndex + delta + flatConfigs.length) % flatConfigs.length;
    onSelectConfig(flatConfigs[nextIdx].id);
  };

  const compassDeg = (blueprint.facingAngleDeg + rotationDeg) % 360;

  return (
    <div className="space-y-4">
      {/* 1. Similar Floor Plan Groups & Unit Selector */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
              <Ruler className="w-4 h-4 text-teal-700" />
              {isPlot
                ? 'Interactive Plot Dimension Viewer'
                : isVilla
                  ? 'Interactive Villa Floor Plan Viewer'
                  : 'Unit Floor Plans & Sizes'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {similarGroups.length > 1
                ? 'Browse similar floor plan groups across towers, pick a layout variant, or select an exact unit to view its plan.'
                : 'Select a specific unit or configuration to inspect its exact floor plan, dimensions, and room schedule.'}
            </p>
          </div>

          {flatConfigs.length > 1 && (
            <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg bg-white p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => handleStepConfig(-1)}
                aria-label="Previous configuration"
                className="p-1.5 rounded-md text-slate-600 hover:text-slate-950 hover:bg-slate-100 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-[11px] font-mono-nums text-slate-600 whitespace-nowrap">
                {selectedIndex + 1} / {flatConfigs.length}
              </span>
              <button
                type="button"
                onClick={() => handleStepConfig(1)}
                aria-label="Next configuration"
                className="p-1.5 rounded-md text-slate-600 hover:text-slate-950 hover:bg-slate-100 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Similar Floor Plan Groups Across Project */}
        {similarGroups.length > 1 && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Similar Floor Plan Groups Across Project ({similarGroups.length})
              </span>
              {activeGroup && activeGroup.towersCovered.length > 0 && (
                <span className="text-[11px] text-slate-500">
                  Active group covers{' '}
                  <span className="font-medium text-slate-800">
                    {activeGroup.towersCovered.join(', ')}
                  </span>
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {similarGroups.map((group) => {
                const isActiveGroup = activeGroup?.groupKey === group.groupKey;
                return (
                  <button
                    key={group.groupKey}
                    type="button"
                    onClick={() => {
                      const preferredCfg =
                        group.configs.find((c) => Boolean(c.floorPlanUrl)) ||
                        group.configs[0];
                      if (preferredCfg) {
                        onSelectConfig(preferredCfg.id);
                      }
                      onSelectUnitId?.(null);
                    }}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      isActiveGroup
                        ? 'bg-teal-50/70 border-teal-700 ring-1 ring-teal-700'
                        : 'bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-xs font-semibold leading-snug ${
                          isActiveGroup ? 'text-teal-950' : 'text-slate-900'
                        }`}
                      >
                        {group.groupTitle}
                      </span>
                      {group.units.length > 0 && (
                        <span className="font-mono-nums text-[11px] font-medium text-teal-800 whitespace-nowrap shrink-0">
                          {group.availableCount > 0
                            ? `${group.availableCount}/${group.units.length} avail`
                            : `${group.units.length} units`}
                        </span>
                      )}
                    </div>
                    <p className="font-mono-nums text-[11px] text-slate-600 mt-1">
                      {[group.areaRangeLabel, group.priceRangeLabel]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {group.subtitle && (
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {group.subtitle}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Layout Variants within Active Group + Direct Unit Picker */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {similarGroups.length > 1 && activeGroup
                ? `Variants in "${activeGroup.groupTitle}"`
                : 'Unit Configurations & Layouts'}
            </span>
            {activeGroup && activeGroup.units.length > 0 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="floor-plan-unit-select"
                  className="text-[11px] font-medium text-slate-600 whitespace-nowrap"
                >
                  Select Exact Unit:
                </label>
                <select
                  id="floor-plan-unit-select"
                  value={selectedUnitId || ''}
                  onChange={(e) => {
                    const nextId = e.target.value || null;
                    if (nextId) {
                      const picked = units.find((u) => u.id === nextId);
                      const matchedCfg = findMatchingFlatConfigForUnit(
                        picked,
                        flatConfigs
                      );
                      if (matchedCfg && matchedCfg.id !== selectedConfig.id) {
                        onSelectConfig(matchedCfg.id);
                      }
                    }
                    onSelectUnitId?.(nextId);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
                >
                  <option value="">
                    {selectedConfig.label} (All matching units)
                  </option>
                  {activeGroupUnitsGroupedByTower.map(({ towerName, units: tUnits }) => (
                    <optgroup key={towerName} label={towerName}>
                      {tUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          Unit {u.unitNumber} · Fl {u.floorNumber} · {u.facing} ·{' '}
                          {u.configLabel} ({u.status})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Variant Selector Strip */}
          <div className="flex flex-wrap gap-2">
            {(similarGroups.length > 1 && activeGroup
              ? activeGroup.configs
              : flatConfigs
            ).map((cfg) => {
              const active = cfg.id === selectedConfig.id;
              const cfgUnitCount = activeGroup?.unitsByConfigId[cfg.id]?.length || 0;
              return (
                <button
                  key={cfg.id}
                  type="button"
                  onClick={() => {
                    onSelectConfig(cfg.id);
                    onSelectUnitId?.(null);
                  }}
                  className={`px-3.5 py-2 text-left rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold leading-tight">
                    {cfg.label}
                  </div>
                  <div
                    className={`font-mono-nums text-[11px] mt-0.5 ${
                      active ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {cfg.plotSizeSqYards
                      ? `${cfg.plotSizeSqYards.toLocaleString()} Sq.Yds`
                      : `${cfg.superBuiltUpSqFt.toLocaleString()} sq.ft.`}
                    {' · '}
                    {cfg.facing}
                    {cfg.unitSeries ? ` · ${cfg.unitSeries}` : ''}
                    {cfgUnitCount > 0 ? ` · ${cfgUnitCount} units` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Quick Individual Unit Picker Strip for Selected Variant */}
          {unitsForSelectedConfig.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] text-slate-500 mr-1 whitespace-nowrap">
                Units ({unitsForSelectedConfig.length}):
              </span>
              {unitsForSelectedConfig.slice(0, 8).map((u) => {
                const active = selectedUnit?.id === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() =>
                      onSelectUnitId?.(active ? null : u.id)
                    }
                    className={`px-2.5 py-1 text-[11px] font-mono-nums rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 border-slate-900 text-white font-semibold'
                        : u.status === 'available'
                          ? 'bg-white border-teal-200 text-teal-900 hover:bg-teal-50'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {u.unitNumber} · Fl {u.floorNumber}
                  </button>
                );
              })}
              {unitsForSelectedConfig.length > 8 && (
                <button
                  type="button"
                  onClick={() => setSidebarTab('units')}
                  className="px-2 py-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap"
                >
                  +{unitsForSelectedConfig.length - 8} more units
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. Unified Interactive Viewer Frame */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        {/* Unit Spec Strip (Super Built-Up -> Carpet Area -> Specs -> Price) */}
        {isPlot ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-slate-50 border-b border-slate-200">
            <div>
              <p className="text-[11px] text-slate-500">Plot Area</p>
              <p className="font-mono-nums text-sm font-semibold text-slate-950">
                {(
                  selectedConfig.plotSizeSqYards ||
                  Math.round(selectedConfig.superBuiltUpSqFt / 9)
                ).toLocaleString()}{' '}
                Sq.Yds
              </p>
              <p className="font-mono-nums text-[11px] text-slate-500">
                ({selectedConfig.superBuiltUpSqFt.toLocaleString()} sq.ft.)
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Carpet / Plot Footprint</p>
              <p className="font-mono-nums text-sm font-semibold text-slate-950">
                {selectedConfig.carpetAreaSqFt.toLocaleString()} sq.ft.
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Road & Corner Spec</p>
              <p className="text-xs font-semibold text-slate-950 mt-0.5">
                {selectedConfig.roadWidthFt
                  ? `${selectedConfig.roadWidthFt} ft Road`
                  : 'Avenue Road'}
                {selectedConfig.isCornerUnit ? ' · Corner Plot' : ''}
              </p>
            </div>
            <div className="flex flex-col justify-between">
              <div>
                <p className="text-[11px] text-slate-500">All-Inclusive Price</p>
                <p className="font-mono-nums text-sm font-semibold text-teal-800">
                  {selectedConfig.priceFormatted}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 p-4 bg-slate-50 border-b border-slate-200">
            <div>
              <p className="text-[11px] text-slate-500">
                {isVilla ? 'Super Built-Up & Typology' : 'Super Built-Up Area'}
              </p>
              <p className="font-mono-nums text-sm font-semibold text-slate-950">
                {selectedConfig.superBuiltUpSqFt.toLocaleString()} sq.ft.
              </p>
              {isVilla && selectedConfig.villaType && (
                <p className="text-[11px] text-teal-800 font-medium mt-0.5">
                  {selectedConfig.villaType} Villa
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] text-slate-500">Carpet Area</p>
              <p className="font-mono-nums text-sm font-semibold text-slate-950">
                {resolvedDisplayedCarpetSqFt.toLocaleString()} sq.ft.
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                {efficiencyPct && (
                  <span className="font-mono-nums text-[11px] text-slate-500">
                    {efficiencyPct} eff.
                  </span>
                )}
                {selectedConfig.carpetAreaSource === 'floor_plan_dimensions' && (
                  <span className="text-[11px] text-teal-800 font-medium">
                    · From plan
                  </span>
                )}
                {configImageUrls.length > 0 && (
                  <button
                    type="button"
                    disabled={calculatingCarpetConfigId === selectedConfig.id}
                    onClick={() => void onCalculateCarpetArea(selectedConfig.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-60"
                  >
                    {calculatingCarpetConfigId === selectedConfig.id ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Calculating...
                      </>
                    ) : selectedConfig.carpetAreaRooms?.length ? (
                      'Recalculate'
                    ) : (
                      'Calc from plan'
                    )}
                  </button>
                )}
              </div>
            </div>

            <div>
              <p className="text-[11px] text-slate-500">Exposure & Spaces</p>
              <p className="text-xs font-semibold text-slate-950 mt-0.5">
                {[
                  `${selectedConfig.facing} Facing`,
                  `${selectedConfig.bathrooms} Bath`,
                  `${selectedConfig.balconies} Balc`,
                  selectedConfig.hasMaidRoom ? 'Maid Room' : '',
                  selectedConfig.hasHomeTheater ? 'Home Theater' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] text-slate-500">All-Inclusive Price</p>
                <p className="font-mono-nums text-sm font-semibold text-teal-800">
                  {selectedConfig.priceFormatted}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenMortgageForConfig(selectedConfig.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Calculator className="w-3 h-3" />
                EMI
              </button>
            </div>
          </div>
        )}

        {carpetCalcError && (
          <div className="px-4 py-2.5 border-b border-red-200 bg-red-50 text-xs text-red-700">
            {carpetCalcError}
          </div>
        )}

        {/* Villa Floor Level Bar */}
        {(isVilla || hasVillaFloorLevels) && (
          <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">
              Villa Floor Level:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                ['Ground Floor', 'First Floor', 'Second Floor'] as FloorLevelFilter[]
              ).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onSelectFloorLevel(lvl)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    selectedFloorLevel === lvl
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Selected Concrete Unit Banner */}
        {selectedUnit && (
          <div className="px-4 py-2.5 border-b border-teal-200 bg-teal-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Building2 className="w-3.5 h-3.5 text-teal-800 shrink-0" />
              <span className="font-semibold text-teal-950">
                Unit {selectedUnit.unitNumber}
              </span>
              <span className="text-teal-700/60" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-700">{selectedUnit.blockName}</span>
              <span className="text-teal-700/60" aria-hidden="true">
                ·
              </span>
              <span className="font-mono-nums text-slate-700">
                Floor {selectedUnit.floorNumber}
              </span>
              <span className="text-teal-700/60" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-700">{selectedUnit.facing} Facing</span>
              <span className="text-teal-700/60" aria-hidden="true">
                ·
              </span>
              <span className="font-medium text-teal-900">
                {selectedConfig.label}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {selectedUnit.priceFormatted && (
                <span className="font-mono-nums font-semibold text-teal-900">
                  {selectedUnit.priceFormatted}
                </span>
              )}
              {activeGroup && activeGroup.units.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSidebarTab('units')}
                  className="text-[11px] font-semibold text-teal-800 hover:underline whitespace-nowrap"
                >
                  All {activeGroup.units.length} similar units
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectUnitId?.(null)}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-900 underline whitespace-nowrap"
              >
                Clear unit
              </button>
            </div>
          </div>
        )}

        {/* Interactive Canvas Control Toolbar */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          {/* Left: View Mode Switcher (3D / Plan Drawing) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setDisplayMode('3d')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  displayMode === '3d'
                    ? 'bg-[#0071BC] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                3D Plan
              </button>
              {matchingFloorPlanImage && (
                <button
                  type="button"
                  onClick={() => setDisplayMode('brochure')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    displayMode === 'brochure'
                      ? 'bg-[#0071BC] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <ImageIcon
                    className={`w-3.5 h-3.5 ${
                      displayMode === 'brochure' ? 'text-white' : 'text-teal-700'
                    }`}
                  />
                  {selectedUnit ? 'Exact Unit Plan' : 'Exact Drawing'}
                </button>
              )}
            </div>

            {matchingFloorPlanImage && !isPlot && (displayMode === 'brochure' || isScanningDrawing || !hasBlueprintImageBounds) && (
              <button
                type="button"
                disabled={isScanningDrawing}
                onClick={() => void handleScanExactDrawing(hasBlueprintImageBounds)}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:text-[#0071BC] hover:border-[#0071BC]/40 disabled:opacity-60 transition-colors whitespace-nowrap ml-1"
              >
                {isScanningDrawing ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-[#0071BC]" />
                    Syncing Drawing...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-[#0071BC]" />
                    {displayMode === 'brochure'
                      ? hasBlueprintImageBounds
                        ? 'Re-scan Highlights'
                        : 'Detect Room Highlights'
                      : 'Sync to Exact Drawing'}
                  </>
                )}
              </button>
            )}
          </div>

          {/* Right: Zoom, Rotate, Reset, Studio Full Screen, 360° Tour */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center border border-slate-200 rounded-lg bg-white">
              <button
                type="button"
                onClick={() => {
                  if (displayMode === '3d') {
                    threeCanvasRef.current?.zoomOut();
                  } else {
                    setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))));
                  }
                }}
                disabled={displayMode !== '3d' && zoom <= 0.75}
                aria-label="Zoom out floor plan"
                className="p-1.5 text-slate-600 hover:text-slate-950 disabled:opacity-40"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              {displayMode !== '3d' && (
                <span className="px-2 text-[11px] font-mono-nums text-slate-700 min-w-[3rem] text-center">
                  {Math.round(zoom * 100)}%
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  if (displayMode === '3d') {
                    threeCanvasRef.current?.zoomIn();
                  } else {
                    setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))));
                  }
                }}
                disabled={displayMode !== '3d' && zoom >= 2.5}
                aria-label="Zoom in floor plan"
                className="p-1.5 text-slate-600 hover:text-slate-950 disabled:opacity-40"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            {displayMode !== '3d' && (
              <button
                type="button"
                onClick={() => setRotationDeg((deg) => (deg + 90) % 360)}
                aria-label="Rotate floor plan 90 degrees"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate
              </button>
            )}

            <button
              type="button"
              onClick={handleResetView}
              className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              Reset
            </button>

            <button
              type="button"
              onClick={() => setStudioOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Full Screen
            </button>

            {!isPlot && (
              <button
                type="button"
                onClick={onOpenVirtualTour}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <View className="w-3.5 h-3.5" />
                360° Tour
              </button>
            )}
          </div>
        </div>

        {/* 3. Main 2-Column Split-Pane Workspace: Room Schedule (Left) + 3D Viewport (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)]">
          {/* Left Panel: Room Dimension Schedule (Matching Reference Layout) + Sq.Ft/Sq.M Switch */}
          <aside className="bg-[#F5F6F8] border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between order-2 lg:order-1">
            <div>
              {/* BHK & Total Area Header OR Tabs if units exist */}
              {activeGroup && activeGroup.units.length > 0 ? (
                <div className="px-3 pt-2.5 pb-2 border-b border-slate-200 bg-[#EFEFEF] space-y-2">
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-200/80 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setSidebarTab('rooms')}
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                        sidebarTab === 'rooms'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      Room Sizes ({blueprint.rooms.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSidebarTab('units')}
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                        sidebarTab === 'units'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      Similar Units ({activeGroup.units.length})
                    </button>
                  </div>

                  {sidebarTab === 'rooms' ? (
                    <div className="flex items-center justify-between px-1 pt-0.5 text-xs font-bold text-slate-900">
                      <span>{selectedConfig.bhk || selectedConfig.label}</span>
                      <span className="font-mono-nums">
                        {formatAreaByUnit(
                          blueprint.superBuiltUpSqFt || blueprint.carpetAreaSqFt,
                          displayUnit
                        )}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1.5 px-0.5">
                      <p className="text-[11px] text-slate-500">
                        Units sharing{' '}
                        <span className="font-medium text-slate-800">
                          {activeGroup.groupTitle}
                        </span>
                      </p>
                      {activeGroup.towersCovered.length > 1 && (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => setSimilarTowerFilter('all')}
                            className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors whitespace-nowrap ${
                              similarTowerFilter === 'all'
                                ? 'bg-[#0071BC] border-[#0071BC] text-white'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            All Towers
                          </button>
                          {activeGroup.towersCovered.map((tower) => (
                            <button
                              key={tower}
                              type="button"
                              onClick={() => setSimilarTowerFilter(tower)}
                              className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors whitespace-nowrap ${
                                similarTowerFilter === tower
                                  ? 'bg-[#0071BC] border-[#0071BC] text-white'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {tower}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="px-4 py-3 border-b border-slate-200 bg-[#EFEFEF] flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {selectedConfig.bhk || selectedConfig.label}
                  </span>
                  <span className="font-mono-nums text-xs font-bold text-slate-900 shrink-0">
                    {formatAreaByUnit(
                      blueprint.superBuiltUpSqFt || blueprint.carpetAreaSqFt,
                      displayUnit
                    )}
                  </span>
                </div>
              )}

              {sidebarTab === 'units' && activeGroup && activeGroup.units.length > 0 ? (
                <div
                  onWheel={handleScrollChaining}
                  className={`divide-y divide-slate-200/70 max-h-[360px] bg-white overscroll-auto ${SUB_SCROLLER_CLASS}`}
                >
                  {filteredSidebarSimilarUnits.map((unit) => {
                    const isUnitSelected = selectedUnit?.id === unit.id;
                    const statusColor =
                      unit.status === 'available'
                        ? 'text-teal-700'
                        : unit.status === 'reserved'
                          ? 'text-amber-700'
                          : 'text-slate-400';
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => {
                          const matchedCfg = findMatchingFlatConfigForUnit(
                            unit,
                            flatConfigs
                          );
                          if (matchedCfg && matchedCfg.id !== selectedConfig.id) {
                            onSelectConfig(matchedCfg.id);
                          }
                          onSelectUnitId?.(unit.id);
                        }}
                        className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                          isUnitSelected ? 'bg-[#0071BC] text-white' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-mono-nums truncate ${
                              isUnitSelected
                                ? 'text-white font-semibold'
                                : 'text-slate-900 font-medium'
                            }`}
                          >
                            Unit {unit.unitNumber} · {unit.blockName}
                          </p>
                          <p
                            className={`text-[11px] truncate ${
                              isUnitSelected ? 'text-sky-100' : 'text-slate-500'
                            }`}
                          >
                            Fl {unit.floorNumber} · {unit.facing} · {unit.configLabel}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-[11px] font-semibold capitalize ${
                              isUnitSelected ? 'text-white' : statusColor
                            }`}
                          >
                            {unit.status}
                          </p>
                          <p
                            className={`font-mono-nums text-[10px] ${
                              isUnitSelected ? 'text-sky-100' : 'text-slate-500'
                            }`}
                          >
                            {formatAreaByUnit(unit.areaSqFt, displayUnit)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  onWheel={handleScrollChaining}
                  className={`divide-y divide-slate-200/75 max-h-[360px] overscroll-auto ${SUB_SCROLLER_CLASS}`}
                >
                  {blueprint.rooms.map((room) => {
                    const isSelected = selectedRoomId === room.id;
                    const isHovered = hoveredRoomId === room.id;
                    const active = isSelected || isHovered;
                    const dimText = formatDimensionsByUnit(
                      room.dimensionsLabel,
                      room.areaSqFt,
                      displayUnit
                    );
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() =>
                          setSelectedRoomId((prev) =>
                            prev === room.id ? null : room.id
                          )
                        }
                        onMouseEnter={() => setHoveredRoomId(room.id)}
                        onMouseLeave={() =>
                          setHoveredRoomId((prev) => (prev === room.id ? null : prev))
                        }
                        className={`w-full px-4 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                          active
                            ? 'bg-[#0071BC] text-white font-semibold'
                            : 'bg-white/60 text-slate-600 hover:bg-slate-200/60'
                        }`}
                      >
                        <span className="truncate">{room.name}</span>
                        <span
                          className={`font-mono-nums whitespace-nowrap shrink-0 ${
                            active ? 'text-white font-bold' : 'text-slate-700 font-semibold'
                          }`}
                        >
                          {dimText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Unit Switcher (Sq.Ft / Sq.M) + Carpet Area Footer */}
            <div className="border-t border-slate-200 bg-[#F3F4F6]">
              {/* Sq.Ft / Sq.M Pill Toggle Switch matching reference screenshot */}
              <div className="py-3 px-4 border-b border-slate-200 flex flex-col items-center justify-center gap-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={displayUnit === 'sqm'}
                  aria-label="Toggle between Square Feet and Square Meters"
                  onClick={() =>
                    setDisplayUnit((u) => (u === 'sqft' ? 'sqm' : 'sqft'))
                  }
                  className="relative w-10 h-5 rounded-full bg-[#0071BC] transition-colors focus:outline-none focus:ring-2 focus:ring-[#0071BC]/40"
                >
                  <span
                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-150 ${
                      displayUnit === 'sqm' ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
                <div className="flex items-center gap-3 text-[11px] font-mono-nums">
                  <button
                    type="button"
                    onClick={() => setDisplayUnit('sqft')}
                    className={
                      displayUnit === 'sqft'
                        ? 'font-bold text-slate-900'
                        : 'text-slate-500 hover:text-slate-800'
                    }
                  >
                    Sq.Ft
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisplayUnit('sqm')}
                    className={
                      displayUnit === 'sqm'
                        ? 'font-bold text-slate-900'
                        : 'text-slate-500 hover:text-slate-800'
                    }
                  >
                    Sq.M
                  </button>
                </div>
              </div>

              <div className="p-3.5 space-y-1 text-xs bg-slate-50">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Super Built-Up</span>
                  <span className="font-mono-nums font-semibold text-slate-900">
                    {formatAreaByUnit(blueprint.superBuiltUpSqFt, displayUnit)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-teal-900 font-semibold">
                  <span>
                    Carpet Area{efficiencyPct ? ` (${efficiencyPct})` : ''}
                  </span>
                  <span className="font-mono-nums">
                    {formatAreaByUnit(blueprint.carpetAreaSqFt, displayUnit)}
                  </span>
                </div>
                {!isPlot &&
                  (blueprint.balconyAreaSqFt > 0 || blueprint.utilityAreaSqFt > 0) && (
                    <div className="flex items-center justify-between text-slate-500 text-[11px]">
                      <span>Incl. Utility &amp; Balconies</span>
                      <span className="font-mono-nums">
                        {formatAreaByUnit(
                          blueprint.utilityAreaSqFt + blueprint.balconyAreaSqFt,
                          displayUnit
                        )}
                      </span>
                    </div>
                  )}
              </div>
            </div>
          </aside>

          {/* Right Interactive 3D / Drawing Viewport */}
          <div className="relative bg-white overflow-hidden select-none order-1 lg:order-2 flex flex-col">
            {/* Top Orientation Compass & Scale Readout (no backdrop-blur over WebGL canvas) */}
            <div className="relative z-10 flex items-center justify-between px-4 pt-3 pointer-events-none">
              <div className="text-[11px] text-slate-600 font-medium bg-white border border-slate-200 rounded-md px-2.5 py-1 shadow-xs">
                <span>{blueprint.scaleLabel}</span>
                {displayMode !== '3d' && rotationDeg !== 0 && (
                  <span className="font-mono-nums text-slate-400 ml-1.5">
                    · {rotationDeg}°
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1 text-[11px] text-slate-700 shadow-xs">
                <Compass
                  className="w-3.5 h-3.5 text-[#0071BC] transition-transform duration-200"
                  style={{ transform: `rotate(${compassDeg}deg)` }}
                />
                <span className="font-medium">{selectedConfig.facing} Facing</span>
              </div>
            </div>

            {/* Main Interactive 3D / Drawing Viewport */}
            {displayMode === 'brochure' && matchingFloorPlanImage ? (
              <div className="relative h-[430px] sm:h-[470px] w-full">
                <ExactDrawingInteractiveOverlay
                  imageUrl={matchingFloorPlanImage}
                  alt={`${
                    selectedUnit
                      ? `Unit ${selectedUnit.unitNumber} (${selectedConfig.label})`
                      : selectedConfig.label
                  } exact floor plan`}
                  rooms={blueprint.rooms}
                  displayUnit={displayUnit}
                  selectedRoomId={selectedRoomId}
                  hoveredRoomId={hoveredRoomId}
                  onSelectRoom={setSelectedRoomId}
                  onHoverRoom={setHoveredRoomId}
                  zoom={zoom}
                  pan={pan}
                  rotationDeg={rotationDeg}
                  onPanChange={setPan}
                  isScanning={isScanningDrawing}
                  scanError={drawingScanError}
                  onScanDrawing={
                    !isPlot ? () => void handleScanExactDrawing(true) : undefined
                  }
                  imgMaxHeightClass="max-h-[400px] sm:max-h-[435px]"
                  onImageClickFallback={() =>
                    onOpenLightbox(
                      matchingFloorPlanImage,
                      `${selectedConfig.label} Floor Plan${
                        isVilla || hasVillaFloorLevels ? ` · ${selectedFloorLevel}` : ''
                      }`
                    )
                  }
                />
              </div>
            ) : (
              <div className="relative h-[430px] sm:h-[470px] w-full">
                {isScanningDrawing && (
                  <div className="pointer-events-none absolute top-2 left-4 z-20 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs">
                    <Loader2 className="w-3 h-3 animate-spin text-[#0071BC]" />
                    Syncing 3D plan to exact drawing...
                  </div>
                )}
                <FloorPlan3DCanvas
                  ref={threeCanvasRef}
                  blueprint={blueprint}
                  viewMode="3d"
                  displayUnit={displayUnit}
                  selectedRoomId={selectedRoomId}
                  hoveredRoomId={hoveredRoomId}
                  onSelectRoom={setSelectedRoomId}
                  onHoverRoom={setHoveredRoomId}
                  isPlot={isPlot}
                  facingLabel={selectedConfig.facing}
                  onWebglFallback={
                    matchingFloorPlanImage
                      ? () => setDisplayMode('brochure')
                      : undefined
                  }
                />
              </div>
            )}

            {/* Bottom Inspector & Disclaimer Bar */}
            <div className="px-4 py-2 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              {activeRoom ? (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700">
                  <span className="font-semibold text-[#0071BC]">
                    {activeRoom.name}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-nums">
                    {formatDimensionsByUnit(
                      activeRoom.dimensionsLabel,
                      activeRoom.areaSqFt,
                      displayUnit
                    )}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-nums font-semibold text-slate-950">
                    {formatAreaByUnit(activeRoom.areaSqFt, displayUnit)}
                  </span>
                </div>
              ) : (
                <span className="text-[11px] text-slate-500">
                  {displayMode === '3d'
                    ? 'Drag to orbit 3D plan · Click any room to highlight dimensions'
                    : hasBlueprintImageBounds
                      ? 'Click any room on the drawing or left list to highlight dimensions'
                      : isScanningDrawing
                        ? 'Scanning drawing rooms to map interactive highlights...'
                        : 'Select a room on the left to inspect dimensions · Click Detect Room Highlights'}
                </span>
              )}

              <div className="flex items-center gap-3 ml-auto">
                <span className="text-[11px] text-slate-400">
                  Disclaimer: All Dimension and Sizes mentioned are approximate.
                </span>
                {selectedRoomId && (
                  <button
                    type="button"
                    onClick={() => setSelectedRoomId(null)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-900 underline whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-Screen 3D Studio Showcase Modal */}
      <FloorPlanShowcaseModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        bhkLabel={selectedConfig.bhk || selectedConfig.label}
        titleLabel={
          selectedUnit
            ? `Unit ${selectedUnit.unitNumber} · ${selectedConfig.label}`
            : selectedConfig.label
        }
        facingLabel={selectedConfig.facing}
        blueprint={blueprint}
        matchingFloorPlanImage={matchingFloorPlanImage}
        initialViewMode={displayMode}
        initialDisplayUnit={displayUnit}
        isPlot={isPlot}
        isScanningDrawing={isScanningDrawing}
        drawingScanError={drawingScanError}
        onScanDrawing={!isPlot ? () => void handleScanExactDrawing(true) : undefined}
      />

      {/* 3. AI Floor Plan Layout Strengths & Limitations Analysis */}
      <FloorPlanAiAnalysisPanel
        propertyId={propertyId}
        projectTitle={projectTitle}
        propertyType={propertyType}
        locality={locality}
        config={selectedConfig}
        floorPlanMedia={floorPlanMedia}
        selectedUnit={selectedUnit}
        floorLevel={isVilla || hasVillaFloorLevels ? selectedFloorLevel : undefined}
        matchingFloorPlanImage={matchingFloorPlanImage}
        onSaveConfigAnalysis={onSaveConfigAnalysis}
      />
    </div>
  );
};
