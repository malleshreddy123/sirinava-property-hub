import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Grid3X3,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  RotateCw,
  Ruler,
  ScanLine,
  View,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  FlatConfig,
  FloorPlanLayoutAnalysis,
  PropertyMediaItem,
  PropertyType,
  PropertyUnitItem,
  TowerSpec,
} from '../types/property';
import { FloorPlanAiAnalysisPanel } from './FloorPlanAiAnalysisPanel';
import {
  collectFloorPlanImagesForConfig,
  formatCarpetEfficiency,
} from '../utils/carpetAreaCalculator';
import {
  buildSimilarFloorPlanGroups,
  findMatchingFlatConfigForUnit,
  SimilarFloorPlanGroup,
} from '../utils/floorPlanGrouping';
import {
  BlueprintRoom,
  FixtureType,
  generateUnitFloorPlanLayout,
  RoomCategory,
} from '../utils/floorPlanLayout';

export type FloorLevelFilter = 'Ground Floor' | 'First Floor' | 'Second Floor';
type ViewerDisplayMode = 'blueprint' | 'brochure';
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
}

const CATEGORY_FILL: Record<RoomCategory, { fill: string; selectedFill: string; label: string }> = {
  living: {
    fill: '#F8FAFC',
    selectedFill: '#CCFBF1',
    label: 'Living & Dining',
  },
  bedroom: {
    fill: '#FFFFFF',
    selectedFill: '#CCFBF1',
    label: 'Bedroom Suite',
  },
  kitchen: {
    fill: '#F8FAFC',
    selectedFill: '#CCFBF1',
    label: 'Kitchen',
  },
  bathroom: {
    fill: '#F1F5F9',
    selectedFill: '#CCFBF1',
    label: 'Bathroom',
  },
  balcony: {
    fill: '#F0FDFA',
    selectedFill: '#99F6E4',
    label: 'Balcony / Deck',
  },
  utility: {
    fill: '#F1F5F9',
    selectedFill: '#CCFBF1',
    label: 'Utility / Service',
  },
  circulation: {
    fill: '#F8FAFC',
    selectedFill: '#CCFBF1',
    label: 'Foyer / Circulation',
  },
  specialty: {
    fill: '#FFFFFF',
    selectedFill: '#CCFBF1',
    label: 'Study / Media',
  },
  site: {
    fill: '#F0FDFA',
    selectedFill: '#99F6E4',
    label: 'Buildable Plot',
  },
};

function renderRoomFixtures(room: BlueprintRoom, selected: boolean) {
  const stroke = selected ? '#0F766E' : '#94A3B8';
  const subtle = selected ? '#14B8A6' : '#CBD5E1';
  const { x, y, width, height, fixtureType } = room;

  if (width < 46 || height < 40) return null;

  switch (fixtureType as FixtureType) {
    case 'bed_master':
    case 'bed_single': {
      const bw = Math.min(width * 0.56, fixtureType === 'bed_master' ? 74 : 58);
      const bh = Math.min(height * 0.58, fixtureType === 'bed_master' ? 84 : 72);
      const bx = x + (width - bw) / 2;
      const by = y + 10;
      const pillowW = (bw - 10) / 2;
      return (
        <g pointerEvents="none" opacity={0.75}>
          <rect
            x={bx}
            y={by}
            width={bw}
            height={bh}
            rx={3}
            fill="none"
            stroke={stroke}
            strokeWidth={1.1}
          />
          <rect
            x={bx + 3}
            y={by + 3}
            width={pillowW}
            height={11}
            rx={2}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
          <rect
            x={bx + bw - pillowW - 3}
            y={by + 3}
            width={pillowW}
            height={11}
            rx={2}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
          <line
            x1={bx}
            y1={by + bh * 0.35}
            x2={bx + bw}
            y2={by + bh * 0.35}
            stroke={subtle}
            strokeWidth={0.9}
          />
        </g>
      );
    }
    case 'sofa_dining': {
      const sofaW = Math.min(width * 0.52, 86);
      const sofaX = x + 14;
      const sofaY = y + 14;
      const tableR = Math.min(width, height) * 0.14;
      const diningCx = x + width * 0.7;
      const diningCy = y + height * 0.32;
      return (
        <g pointerEvents="none" opacity={0.75}>
          <rect
            x={sofaX}
            y={sofaY}
            width={sofaW}
            height={22}
            rx={3}
            fill="none"
            stroke={stroke}
            strokeWidth={1.1}
          />
          <rect
            x={sofaX + 8}
            y={sofaY + 30}
            width={sofaW * 0.65}
            height={14}
            rx={2}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
          {width > 150 && (
            <g>
              <circle
                cx={diningCx}
                cy={diningCy}
                r={Math.max(12, Math.min(20, tableR))}
                fill="none"
                stroke={stroke}
                strokeWidth={1.1}
              />
              <circle
                cx={diningCx - 20}
                cy={diningCy}
                r={4}
                fill="none"
                stroke={subtle}
                strokeWidth={1}
              />
              <circle
                cx={diningCx + 20}
                cy={diningCy}
                r={4}
                fill="none"
                stroke={subtle}
                strokeWidth={1}
              />
            </g>
          )}
        </g>
      );
    }
    case 'kitchen': {
      const counterDepth = 16;
      return (
        <g pointerEvents="none" opacity={0.75}>
          <path
            d={`M ${x + 4} ${y + height - 4} L ${x + 4} ${y + 4} L ${x + width - 4} ${y + 4} L ${x + width - 4} ${y + 4 + counterDepth} L ${x + 4 + counterDepth} ${y + 4 + counterDepth} L ${x + 4 + counterDepth} ${y + height - 4} Z`}
            fill="none"
            stroke={stroke}
            strokeWidth={1}
          />
          <rect
            x={x + width * 0.45}
            y={y + 7}
            width={18}
            height={10}
            rx={1.5}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
          <circle
            cx={x + 12}
            cy={y + height * 0.45}
            r={3.5}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
          <circle
            cx={x + 12}
            cy={y + height * 0.58}
            r={3.5}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
        </g>
      );
    }
    case 'bath': {
      return (
        <g pointerEvents="none" opacity={0.7}>
          <rect
            x={x + 6}
            y={y + 6}
            width={Math.min(24, width * 0.38)}
            height={12}
            rx={2}
            fill="none"
            stroke={stroke}
            strokeWidth={1}
          />
          <ellipse
            cx={x + width - 16}
            cy={y + height - 18}
            rx={7}
            ry={10}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
        </g>
      );
    }
    case 'balcony': {
      const steps = Math.max(3, Math.floor(width / 26));
      return (
        <g pointerEvents="none" opacity={0.45}>
          {Array.from({ length: steps }).map((_, idx) => {
            const lx = x + ((idx + 1) * width) / (steps + 1);
            return (
              <line
                key={idx}
                x1={lx}
                y1={y + 4}
                x2={lx}
                y2={y + height - 4}
                stroke={subtle}
                strokeWidth={0.8}
                strokeDasharray="3 3"
              />
            );
          })}
        </g>
      );
    }
    case 'home_theater': {
      return (
        <g pointerEvents="none" opacity={0.75}>
          <line
            x1={x + 14}
            y1={y + 10}
            x2={x + width - 14}
            y2={y + 10}
            stroke={stroke}
            strokeWidth={2.5}
          />
          <rect
            x={x + width * 0.22}
            y={y + height * 0.55}
            width={width * 0.56}
            height={18}
            rx={3}
            fill="none"
            stroke={subtle}
            strokeWidth={1.1}
          />
        </g>
      );
    }
    case 'study': {
      return (
        <g pointerEvents="none" opacity={0.75}>
          <rect
            x={x + 10}
            y={y + 10}
            width={Math.min(64, width * 0.5)}
            height={18}
            rx={2}
            fill="none"
            stroke={stroke}
            strokeWidth={1}
          />
          <circle
            cx={x + 10 + Math.min(32, width * 0.25)}
            cy={y + 38}
            r={7}
            fill="none"
            stroke={subtle}
            strokeWidth={1}
          />
        </g>
      );
    }
    default:
      return null;
  }
}

function renderDoorArc(room: BlueprintRoom, selected: boolean) {
  if (room.doorSide === 'none' || room.category === 'site') return null;
  const radius = Math.min(22, Math.min(room.width, room.height) * 0.28);
  if (radius < 10) return null;
  const stroke = selected ? '#0F766E' : '#64748B';

  if (room.doorSide === 'left') {
    const sx = room.x;
    const sy = room.y + Math.min(18, room.height * 0.25);
    return (
      <g pointerEvents="none" opacity={0.8}>
        <line x1={sx} y1={sy} x2={sx + radius} y2={sy} stroke={stroke} strokeWidth={1.2} />
        <path
          d={`M ${sx + radius} ${sy} A ${radius} ${radius} 0 0 1 ${sx} ${sy + radius}`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.85}
          strokeDasharray="2.5 2"
        />
      </g>
    );
  }
  if (room.doorSide === 'top') {
    const sx = room.x + Math.min(20, room.width * 0.25);
    const sy = room.y;
    return (
      <g pointerEvents="none" opacity={0.8}>
        <line x1={sx} y1={sy} x2={sx} y2={sy + radius} stroke={stroke} strokeWidth={1.2} />
        <path
          d={`M ${sx} ${sy + radius} A ${radius} ${radius} 0 0 0 ${sx + radius} ${sy}`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.85}
          strokeDasharray="2.5 2"
        />
      </g>
    );
  }
  if (room.doorSide === 'right') {
    const sx = room.x + room.width;
    const sy = room.y + Math.min(18, room.height * 0.25);
    return (
      <g pointerEvents="none" opacity={0.8}>
        <line x1={sx} y1={sy} x2={sx - radius} y2={sy} stroke={stroke} strokeWidth={1.2} />
        <path
          d={`M ${sx - radius} ${sy} A ${radius} ${radius} 0 0 0 ${sx} ${sy + radius}`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.85}
          strokeDasharray="2.5 2"
        />
      </g>
    );
  }
  return null;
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
}) => {
  const isPlot = propertyType === 'Plot';
  const isVilla = propertyType === 'Villa';

  const selectedIndex = useMemo(() => {
    const idx = flatConfigs.findIndex((c) => c.id === selectedConfigId);
    return idx >= 0 ? idx : 0;
  }, [flatConfigs, selectedConfigId]);

  const selectedConfig = flatConfigs[selectedIndex] || flatConfigs[0];

  const [displayMode, setDisplayMode] = useState<ViewerDisplayMode>(() =>
    matchingFloorPlanImage ? 'brochure' : 'blueprint'
  );
  const [manualModeOverride, setManualModeOverride] =
    useState<ViewerDisplayMode | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('rooms');
  const [similarTowerFilter, setSimilarTowerFilter] = useState<string>('all');
  const [zoom, setZoom] = useState<number>(1);
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showDimensions, setShowDimensions] = useState<boolean>(true);
  const [showFixtures, setShowFixtures] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Reset viewport framing cleanly when switching unit, configuration, or level
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSelectedRoomId(null);
    setHoveredRoomId(null);
  }, [selectedConfig?.id, selectedUnitId, selectedFloorLevel]);

  // Default to the exact unit floor plan drawing whenever available unless user manually pinned blueprint
  useEffect(() => {
    if (!matchingFloorPlanImage) {
      setDisplayMode('blueprint');
      return;
    }
    if (manualModeOverride === 'blueprint') {
      setDisplayMode('blueprint');
    } else {
      setDisplayMode('brochure');
    }
  }, [matchingFloorPlanImage, manualModeOverride]);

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

  const blueprint = useMemo(() => {
    if (!selectedConfig) return null;
    return generateUnitFloorPlanLayout(
      selectedConfig,
      propertyType,
      isVilla ? selectedFloorLevel : undefined
    );
  }, [selectedConfig, propertyType, isVilla, selectedFloorLevel]);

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
  const efficiencyPct = formatCarpetEfficiency(
    selectedConfig.carpetAreaSqFt,
    selectedConfig.superBuiltUpSqFt
  );

  const handleResetView = () => {
    setZoom(1);
    setRotationDeg(0);
    setPan({ x: 0, y: 0 });
  };

  const handleStepConfig = (delta: number) => {
    if (flatConfigs.length <= 1) return;
    const nextIdx = (selectedIndex + delta + flatConfigs.length) % flatConfigs.length;
    onSelectConfig(flatConfigs[nextIdx].id);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      dragRef.current.moved = true;
    }
    setPan({
      x: dragRef.current.originX + dx,
      y: dragRef.current.originY + dy,
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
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
                {selectedConfig.carpetAreaSqFt.toLocaleString()} sq.ft.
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
          {/* Left: View Mode Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg">
              {matchingFloorPlanImage && (
                <button
                  type="button"
                  onClick={() => {
                    setManualModeOverride('brochure');
                    setDisplayMode('brochure');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    displayMode === 'brochure'
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 text-teal-700" />
                  {selectedUnit ? 'Exact Unit Plan' : 'Exact Floor Plan'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setManualModeOverride('blueprint');
                  setDisplayMode('blueprint');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  displayMode === 'blueprint'
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-teal-700" />
                Interactive Blueprint
              </button>
            </div>

            {displayMode === 'blueprint' && (
              <div className="hidden sm:flex items-center gap-1 ml-1">
                <button
                  type="button"
                  onClick={() => setShowDimensions((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                    showDimensions
                      ? 'bg-teal-50 border-teal-200 text-teal-900'
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ScanLine className="w-3 h-3" />
                  Dimensions
                </button>
                {!isPlot && (
                  <button
                    type="button"
                    onClick={() => setShowFixtures((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      showFixtures
                        ? 'bg-teal-50 border-teal-200 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    Fixtures
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGrid((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                    showGrid
                      ? 'bg-teal-50 border-teal-200 text-teal-900'
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Grid3X3 className="w-3 h-3" />
                  Grid
                </button>
              </div>
            )}
          </div>

          {/* Right: Zoom, Rotate, Reset, Virtual Tour */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center border border-slate-200 rounded-lg bg-white">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                disabled={zoom <= 0.75}
                aria-label="Zoom out floor plan"
                className="p-1.5 text-slate-600 hover:text-slate-950 disabled:opacity-40"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-[11px] font-mono-nums text-slate-700 min-w-[3rem] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                disabled={zoom >= 2.5}
                aria-label="Zoom in floor plan"
                className="p-1.5 text-slate-600 hover:text-slate-950 disabled:opacity-40"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRotationDeg((deg) => (deg + 90) % 360)}
              aria-label="Rotate floor plan 90 degrees"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Rotate
            </button>

            {(zoom !== 1 || rotationDeg !== 0 || pan.x !== 0 || pan.y !== 0) && (
              <button
                type="button"
                onClick={handleResetView}
                className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                Reset
              </button>
            )}

            {matchingFloorPlanImage && (
              <button
                type="button"
                onClick={() =>
                  onOpenLightbox(
                    matchingFloorPlanImage,
                    `${selectedConfig.label} Floor Plan${
                      isVilla || hasVillaFloorLevels ? ` · ${selectedFloorLevel}` : ''
                    }`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Full Screen
              </button>
            )}

            {!isPlot && (
              <button
                type="button"
                onClick={onOpenVirtualTour}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <View className="w-3.5 h-3.5" />
                3D / 360° Tour
              </button>
            )}
          </div>
        </div>

        {/* 3. Main 2-Column Interactive Workspace: Viewport + Room Schedule */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_285px]">
          {/* Left Interactive Drafting / Drawing Canvas */}
          <div className="relative bg-[#FAFBFD] border-b lg:border-b-0 lg:border-r border-slate-200 overflow-hidden select-none">
            {/* Subtle CAD Grid overlay */}
            {displayMode === 'blueprint' && showGrid && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none opacity-60"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #E2E8F0 1px, transparent 1px), linear-gradient(to bottom, #E2E8F0 1px, transparent 1px)',
                  backgroundSize: '28px 28px',
                }}
              />
            )}

            {/* Top-left Orientation Compass & Scale Readout */}
            <div className="relative z-10 flex items-center justify-between px-4 pt-3 pointer-events-none">
              <div className="text-[11px] text-slate-600 font-medium bg-white/90 backdrop-blur-xs border border-slate-200 rounded-md px-2.5 py-1">
                <span>{blueprint.scaleLabel}</span>
                {rotationDeg !== 0 && (
                  <span className="font-mono-nums text-slate-400 ml-1.5">
                    · {rotationDeg}°
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 bg-white/90 backdrop-blur-xs border border-slate-200 rounded-md px-2.5 py-1 text-[11px] text-slate-700">
                <Compass
                  className="w-3.5 h-3.5 text-teal-700 transition-transform duration-200"
                  style={{ transform: `rotate(${compassDeg}deg)` }}
                />
                <span className="font-medium">{selectedConfig.facing} Facing</span>
              </div>
            </div>

            {/* Interactive Pan / Zoom / Rotate Viewport */}
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="relative h-[420px] sm:h-[460px] w-full flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing p-3 sm:p-5"
            >
              <div
                className="w-full h-full flex items-center justify-center transition-transform duration-150 ease-out"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotationDeg}deg)`,
                }}
              >
                {displayMode === 'brochure' && matchingFloorPlanImage ? (
                  <img
                    src={matchingFloorPlanImage}
                    alt={`${
                      selectedUnit
                        ? `Unit ${selectedUnit.unitNumber} (${selectedConfig.label})`
                        : selectedConfig.label
                    } exact floor plan`}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="max-w-full max-h-full object-contain rounded shadow-sm bg-white"
                  />
                ) : (
                  <svg
                    viewBox={`0 0 ${blueprint.canvasWidth} ${blueprint.canvasHeight}`}
                    className="w-full h-full max-h-full"
                    role="img"
                    aria-label={`${selectedConfig.label} interactive floor plan`}
                  >
                    {/* Plot Facing Road Corridor (when Open Plot) */}
                    {isPlot && (
                      <g>
                        <rect
                          x={blueprint.outerFrame.x - 40}
                          y={blueprint.outerFrame.y + blueprint.outerFrame.height + 10}
                          width={blueprint.outerFrame.width + 80}
                          height={44}
                          fill="#E2E8F0"
                          stroke="#CBD5E1"
                          strokeWidth={1}
                        />
                        <line
                          x1={blueprint.outerFrame.x - 20}
                          y1={blueprint.outerFrame.y + blueprint.outerFrame.height + 32}
                          x2={blueprint.outerFrame.x + blueprint.outerFrame.width + 20}
                          y2={blueprint.outerFrame.y + blueprint.outerFrame.height + 32}
                          stroke="#94A3B8"
                          strokeWidth={1.5}
                          strokeDasharray="10 8"
                        />
                        <text
                          x={blueprint.canvasWidth / 2}
                          y={blueprint.outerFrame.y + blueprint.outerFrame.height + 36}
                          textAnchor="middle"
                          fontSize={11}
                          fontWeight={600}
                          fill="#334155"
                        >
                          {blueprint.roadWidthFt || 40} FT APPROACH ROAD ({selectedConfig.facing.toUpperCase()} FACING)
                        </text>
                        {blueprint.isCornerUnit && (
                          <g>
                            <rect
                              x={blueprint.outerFrame.x + blueprint.outerFrame.width + 10}
                              y={blueprint.outerFrame.y - 20}
                              width={40}
                              height={blueprint.outerFrame.height + 74}
                              fill="#E2E8F0"
                              stroke="#CBD5E1"
                              strokeWidth={1}
                            />
                            <text
                              x={blueprint.outerFrame.x + blueprint.outerFrame.width + 30}
                              y={blueprint.outerFrame.y + blueprint.outerFrame.height / 2}
                              textAnchor="middle"
                              fontSize={10}
                              fontWeight={600}
                              fill="#334155"
                              transform={`rotate(-90 ${blueprint.outerFrame.x + blueprint.outerFrame.width + 30} ${blueprint.outerFrame.y + blueprint.outerFrame.height / 2})`}
                            >
                              CORNER SIDE ROAD
                            </text>
                          </g>
                        )}
                      </g>
                    )}

                    {/* Outer Structural Slab Shadow / Frame */}
                    <rect
                      x={blueprint.outerFrame.x - 4}
                      y={blueprint.outerFrame.y - 4}
                      width={blueprint.outerFrame.width + 8}
                      height={blueprint.outerFrame.height + 8}
                      fill="#FFFFFF"
                      stroke="#0F172A"
                      strokeWidth={4}
                      rx={2}
                    />

                    {/* Individual Rooms */}
                    {blueprint.rooms.map((room) => {
                      const isSelected = selectedRoomId === room.id;
                      const isHovered = hoveredRoomId === room.id;
                      const highlighted = isSelected || isHovered;
                      const style = CATEGORY_FILL[room.category];
                      const cx = room.x + room.width / 2;
                      const cy = room.y + room.height / 2;
                      const compact = room.width < 95 || room.height < 64;

                      return (
                        <g
                          key={room.id}
                          onClick={() => {
                            if (dragRef.current.moved) return;
                            setSelectedRoomId((prev) =>
                              prev === room.id ? null : room.id
                            );
                          }}
                          onMouseEnter={() => setHoveredRoomId(room.id)}
                          onMouseLeave={() =>
                            setHoveredRoomId((prev) => (prev === room.id ? null : prev))
                          }
                          className="cursor-pointer"
                        >
                          <rect
                            x={room.x}
                            y={room.y}
                            width={room.width}
                            height={room.height}
                            fill={highlighted ? style.selectedFill : style.fill}
                            stroke={highlighted ? '#0F766E' : '#334155'}
                            strokeWidth={highlighted ? 2.4 : 1.4}
                          />

                          {/* Fixtures & Architectural Furniture */}
                          {showFixtures && renderRoomFixtures(room, highlighted)}

                          {/* Door Swing Arc */}
                          {renderDoorArc(room, highlighted)}

                          {/* Exterior Window Glazing Marker */}
                          {room.windowSide === 'top' && (
                            <line
                              x1={room.x + room.width * 0.25}
                              y1={room.y}
                              x2={room.x + room.width * 0.75}
                              y2={room.y}
                              stroke="#0F766E"
                              strokeWidth={3.5}
                            />
                          )}
                          {room.windowSide === 'bottom' && (
                            <line
                              x1={room.x + room.width * 0.25}
                              y1={room.y + room.height}
                              x2={room.x + room.width * 0.75}
                              y2={room.y + room.height}
                              stroke="#0F766E"
                              strokeWidth={3.5}
                            />
                          )}
                          {room.windowSide === 'right' && (
                            <line
                              x1={room.x + room.width}
                              y1={room.y + room.height * 0.25}
                              x2={room.x + room.width}
                              y2={room.y + room.height * 0.75}
                              stroke="#0F766E"
                              strokeWidth={3.5}
                            />
                          )}
                          {room.windowSide === 'left' && (
                            <line
                              x1={room.x}
                              y1={room.y + room.height * 0.25}
                              x2={room.x}
                              y2={room.y + room.height * 0.75}
                              stroke="#0F766E"
                              strokeWidth={3.5}
                            />
                          )}

                          {/* Room Label & Dimension Callout */}
                          <text
                            x={cx}
                            y={showDimensions ? cy - 8 : cy + 3}
                            textAnchor="middle"
                            fontSize={compact ? 9.5 : 11.5}
                            fontWeight={600}
                            fill={highlighted ? '#0F766E' : '#0F172A'}
                          >
                            {room.name.length > 22 && compact
                              ? `${room.name.slice(0, 19)}…`
                              : room.name}
                          </text>

                          {showDimensions && (
                            <>
                              <text
                                x={cx}
                                y={cy + 7}
                                textAnchor="middle"
                                fontSize={compact ? 8.5 : 10}
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                fill="#475569"
                              >
                                {room.dimensionsLabel}
                              </text>
                              <text
                                x={cx}
                                y={cy + 20}
                                textAnchor="middle"
                                fontSize={compact ? 8.5 : 9.5}
                                fontWeight={600}
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                fill={highlighted ? '#0F766E' : '#334155'}
                              >
                                {room.areaSqFt} sq.ft.
                              </text>
                            </>
                          )}
                        </g>
                      );
                    })}

                    {/* Outer Envelope Total Area Dimension Callout */}
                    {showDimensions && (
                      <g pointerEvents="none">
                        <line
                          x1={blueprint.outerFrame.x}
                          y1={blueprint.outerFrame.y - 20}
                          x2={blueprint.outerFrame.x + blueprint.outerFrame.width}
                          y2={blueprint.outerFrame.y - 20}
                          stroke="#94A3B8"
                          strokeWidth={1}
                        />
                        <line
                          x1={blueprint.outerFrame.x}
                          y1={blueprint.outerFrame.y - 25}
                          x2={blueprint.outerFrame.x}
                          y2={blueprint.outerFrame.y - 15}
                          stroke="#94A3B8"
                          strokeWidth={1}
                        />
                        <line
                          x1={blueprint.outerFrame.x + blueprint.outerFrame.width}
                          y1={blueprint.outerFrame.y - 25}
                          x2={blueprint.outerFrame.x + blueprint.outerFrame.width}
                          y2={blueprint.outerFrame.y - 15}
                          stroke="#94A3B8"
                          strokeWidth={1}
                        />
                        <rect
                          x={blueprint.canvasWidth / 2 - 115}
                          y={blueprint.outerFrame.y - 30}
                          width={230}
                          height={18}
                          fill="#FAFBFD"
                        />
                        <text
                          x={blueprint.canvasWidth / 2}
                          y={blueprint.outerFrame.y - 17}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          fontWeight={600}
                          fill="#334155"
                        >
                          SBU {blueprint.superBuiltUpSqFt.toLocaleString()} SQ.FT. · CARPET{' '}
                          {blueprint.carpetAreaSqFt.toLocaleString()} SQ.FT.
                        </text>
                      </g>
                    )}
                  </svg>
                )}
              </div>
            </div>

            {/* Bottom Inspector Bar: Selected Room Telemetry or Pan/Click Hint */}
            <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              {activeRoom ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                  <span className="font-semibold text-teal-800">
                    {activeRoom.name}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-nums">{activeRoom.dimensionsLabel}</span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-nums font-semibold text-slate-950">
                    {activeRoom.areaSqFt.toLocaleString()} sq.ft.
                  </span>
                  {blueprint.carpetAreaSqFt > 0 && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono-nums text-slate-500">
                        {Math.round(
                          (activeRoom.areaSqFt / blueprint.carpetAreaSqFt) * 100
                        )}
                        % of Carpet Area
                      </span>
                    </>
                  )}
                </div>
              ) : (
                <span className="text-slate-500">
                  {displayMode === 'blueprint'
                    ? 'Click any room to inspect dimensions · Drag canvas to pan'
                    : 'Drag drawing to pan · Use controls above to zoom, rotate, or inspect full screen'}
                </span>
              )}

              {selectedRoomId && (
                <button
                  type="button"
                  onClick={() => setSelectedRoomId(null)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 underline"
                >
                  Clear selection
                </button>
              )}
            </div>
          </div>

          {/* Right Panel: Synchronized Room Schedule & Similar Units Across Project */}
          <aside className="bg-white flex flex-col justify-between">
            <div>
              {activeGroup && activeGroup.units.length > 0 ? (
                <div className="px-3 pt-2.5 pb-2 border-b border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setSidebarTab('rooms')}
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                        sidebarTab === 'rooms'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      Room Schedule ({blueprint.rooms.length})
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
                    <p className="text-[11px] text-slate-500 px-1">
                      {blueprint.dataSource === 'measured_floor_plan'
                        ? 'Extracted from unit floor plan drawing'
                        : `${selectedConfig.label} layout breakdown`}
                    </p>
                  ) : (
                    <div className="space-y-1.5 px-0.5">
                      <p className="text-[11px] text-slate-500">
                        Units sharing{' '}
                        <span className="font-medium text-slate-800">
                          {activeGroup.groupTitle}
                        </span>{' '}
                        across{' '}
                        {activeGroup.towersCovered.length > 0
                          ? activeGroup.towersCovered.join(', ')
                          : 'the project'}
                      </p>
                      {activeGroup.towersCovered.length > 1 && (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => setSimilarTowerFilter('all')}
                            className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors whitespace-nowrap ${
                              similarTowerFilter === 'all'
                                ? 'bg-teal-700 border-teal-700 text-white'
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
                                  ? 'bg-teal-700 border-teal-700 text-white'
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
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-950">
                      {isPlot ? 'Site & Setback Schedule' : 'Room & Area Schedule'}
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {blueprint.dataSource === 'measured_floor_plan'
                        ? 'Extracted from floor plan drawing'
                        : `${selectedConfig.label} architectural plan`}
                    </p>
                  </div>
                  <span className="font-mono-nums text-[11px] text-slate-500 shrink-0">
                    {blueprint.rooms.length} spaces
                  </span>
                </div>
              )}

              {sidebarTab === 'units' && activeGroup && activeGroup.units.length > 0 ? (
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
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
                          isUnitSelected ? 'bg-teal-50/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-mono-nums truncate ${
                              isUnitSelected
                                ? 'text-teal-950 font-semibold'
                                : 'text-slate-900 font-medium'
                            }`}
                          >
                            Unit {unit.unitNumber} · {unit.blockName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            Fl {unit.floorNumber} · {unit.facing} · {unit.configLabel}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-[11px] font-semibold capitalize ${statusColor}`}>
                            {unit.status}
                          </p>
                          <p className="font-mono-nums text-[10px] text-slate-500">
                            {unit.areaSqFt.toLocaleString()} sq.ft.
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                  {blueprint.rooms.map((room) => {
                    const isSelected = selectedRoomId === room.id;
                    const isHovered = hoveredRoomId === room.id;
                    const active = isSelected || isHovered;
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
                        className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                          active ? 'bg-teal-50/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-medium truncate ${
                              active ? 'text-teal-900 font-semibold' : 'text-slate-800'
                            }`}
                          >
                            {room.name}
                          </p>
                          <p className="font-mono-nums text-[11px] text-slate-500">
                            {room.dimensionsLabel}
                          </p>
                        </div>
                        <span
                          className={`font-mono-nums text-xs font-semibold shrink-0 ${
                            active ? 'text-teal-800' : 'text-slate-900'
                          }`}
                        >
                          {room.areaSqFt.toLocaleString()} sq.ft.
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Area Breakdown Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Super Built-Up Area</span>
                <span className="font-mono-nums font-semibold text-slate-900">
                  {blueprint.superBuiltUpSqFt.toLocaleString()} sq.ft.
                </span>
              </div>
              <div className="flex items-center justify-between text-teal-900 font-semibold">
                <span>
                  RERA Carpet Area{efficiencyPct ? ` (${efficiencyPct})` : ''}
                </span>
                <span className="font-mono-nums">
                  {blueprint.carpetAreaSqFt.toLocaleString()} sq.ft.
                </span>
              </div>
              {!isPlot && blueprint.balconyAreaSqFt > 0 && (
                <div className="flex items-center justify-between text-slate-500 text-[11px]">
                  <span>Balconies / Outdoor Decks</span>
                  <span className="font-mono-nums">
                    {blueprint.balconyAreaSqFt.toLocaleString()} sq.ft.
                  </span>
                </div>
              )}
              {!isPlot && blueprint.wallAndCommonAreaSqFt > 0 && (
                <div className="flex items-center justify-between text-slate-500 text-[11px]">
                  <span>Walls, Shafts & Common Loading</span>
                  <span className="font-mono-nums">
                    {blueprint.wallAndCommonAreaSqFt.toLocaleString()} sq.ft.
                  </span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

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
