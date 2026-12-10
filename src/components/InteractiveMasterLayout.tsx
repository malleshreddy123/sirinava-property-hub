import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  Ruler,
  ScanSearch,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  FlatConfig,
  MasterLayoutHotspot,
  PropertyMediaItem,
  PropertyType,
  PropertyUnitItem,
  TowerSpec,
} from '../types/property';
import { resolveExactFloorPlanForConfig } from '../utils/floorPlanGrouping';
import { generateUnitFloorPlanLayout } from '../utils/floorPlanLayout';
import {
  detectMasterLayoutHotspotsWithApi,
  hasAnyTowerHotspots,
  loadCachedMasterLayoutTowers,
  mergeDetectedHotspotsIntoTowers,
  resolveHotspotTargetUnitsAndConfig,
  saveCachedMasterLayoutTowers,
  towersMatchName,
} from '../utils/masterLayoutHotspots';

interface InteractiveMasterLayoutProps {
  propertyId: string;
  propertyTitle: string;
  propertyType: PropertyType;
  layoutImageUrl: string;
  layoutTitle: string;
  towers: TowerSpec[];
  flatConfigs: FlatConfig[];
  units: PropertyUnitItem[];
  floorPlanMedia: PropertyMediaItem[];
  isAdmin: boolean;
  onUpdateTowers?: (nextTowers: TowerSpec[]) => Promise<void> | void;
  onOpenFloorPlanForUnit: (configId: string, unitId?: string | null) => void;
  onOpenCostSheetForUnit?: (configId: string, unitId?: string | null) => void;
  onSelectUnitForInquiry?: (unit: PropertyUnitItem) => void;
  onOpenLightbox: (url: string, title: string) => void;
}

interface DraftDrawnBox {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export const InteractiveMasterLayout: React.FC<InteractiveMasterLayoutProps> = ({
  propertyId,
  propertyType,
  layoutImageUrl,
  layoutTitle,
  towers,
  flatConfigs,
  units,
  floorPlanMedia,
  isAdmin,
  onUpdateTowers,
  onOpenFloorPlanForUnit,
  onOpenCostSheetForUnit,
  onSelectUnitForInquiry,
  onOpenLightbox,
}) => {
  const [localTowers, setLocalTowers] = useState<TowerSpec[]>(towers);
  const [selectedTowerFilter, setSelectedTowerFilter] = useState<string>('all');
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);
  const [hoveredHotspotId, setHoveredHotspotId] = useState<string | null>(null);
  const [selectedConcreteUnitId, setSelectedConcreteUnitId] = useState<string | null>(
    null
  );
  const [showOverlayBoxes, setShowOverlayBoxes] = useState<boolean>(true);
  const [previewMode, setPreviewMode] = useState<'image' | 'blueprint'>('image');
  const [zoom, setZoom] = useState<number>(1);
  const [detecting, setDetecting] = useState<boolean>(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detectSummary, setDetectSummary] = useState<string | null>(null);

  // Admin manual hotspot mapping state
  const [mappingMode, setMappingMode] = useState<boolean>(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [draftBox, setDraftBox] = useState<DraftDrawnBox | null>(null);
  const [mapTowerName, setMapTowerName] = useState<string>(
    towers[0]?.name || 'Block A'
  );
  const [mapSeriesNumber, setMapSeriesNumber] = useState<string>('1');
  const [mapAreaSqFt, setMapAreaSqFt] = useState<string>('');
  const [mapConfigId, setMapConfigId] = useState<string>(flatConfigs[0]?.id || '');

  const imageStageRef = useRef<HTMLDivElement | null>(null);

  // Sync towers prop + hydrate cached hotspots if none persisted yet
  useEffect(() => {
    if (hasAnyTowerHotspots(towers)) {
      setLocalTowers(towers);
      return;
    }
    const cached = loadCachedMasterLayoutTowers(propertyId, layoutImageUrl);
    if (cached) {
      setLocalTowers(cached);
    } else {
      setLocalTowers(towers);
    }
  }, [propertyId, layoutImageUrl, towers]);

  useEffect(() => {
    if (localTowers[0]?.name && !localTowers.some((t) => t.name === mapTowerName)) {
      setMapTowerName(localTowers[0].name);
    }
  }, [localTowers, mapTowerName]);

  const allHotspots = useMemo<MasterLayoutHotspot[]>(() => {
    const list: MasterLayoutHotspot[] = [];
    for (const tower of localTowers) {
      if (!Array.isArray(tower.layoutHotspots)) continue;
      for (const h of tower.layoutHotspots) {
        list.push({
          ...h,
          towerName: h.towerName || tower.name,
        });
      }
    }
    return list;
  }, [localTowers]);

  const visibleHotspots = useMemo(() => {
    if (selectedTowerFilter === 'all') return allHotspots;
    return allHotspots.filter((h) =>
      towersMatchName(h.towerName, selectedTowerFilter)
    );
  }, [allHotspots, selectedTowerFilter]);

  const selectedHotspot = useMemo(
    () => allHotspots.find((h) => h.id === selectedHotspotId) || null,
    [allHotspots, selectedHotspotId]
  );

  const hoveredHotspot = useMemo(
    () => allHotspots.find((h) => h.id === hoveredHotspotId) || null,
    [allHotspots, hoveredHotspotId]
  );

  const resolvedTarget = useMemo(() => {
    if (!selectedHotspot) return null;
    return resolveHotspotTargetUnitsAndConfig({
      hotspot: selectedHotspot,
      flatConfigs,
      units,
    });
  }, [selectedHotspot, flatConfigs, units]);

  // Synchronize default concrete floor unit whenever selected hotspot changes
  useEffect(() => {
    if (!resolvedTarget) {
      setSelectedConcreteUnitId(null);
      return;
    }
    setSelectedConcreteUnitId(resolvedTarget.defaultUnit?.id || null);
  }, [selectedHotspotId, resolvedTarget?.defaultUnit?.id]);

  const activeConcreteUnit = useMemo(() => {
    if (!resolvedTarget) return null;
    if (selectedConcreteUnitId) {
      return (
        resolvedTarget.matchingUnits.find((u) => u.id === selectedConcreteUnitId) ||
        resolvedTarget.defaultUnit
      );
    }
    return resolvedTarget.defaultUnit;
  }, [resolvedTarget, selectedConcreteUnitId]);

  const resolvedFloorPlanImage = useMemo(() => {
    if (!resolvedTarget?.matchedConfig) return null;
    return resolveExactFloorPlanForConfig({
      config: resolvedTarget.matchedConfig,
      floorPlanMedia,
      propertyType,
      totalConfigsCount: flatConfigs.length,
    });
  }, [
    resolvedTarget?.matchedConfig,
    floorPlanMedia,
    propertyType,
    flatConfigs.length,
  ]);

  useEffect(() => {
    setPreviewMode(resolvedFloorPlanImage ? 'image' : 'blueprint');
  }, [selectedHotspotId, resolvedFloorPlanImage]);

  const fallbackBlueprint = useMemo(() => {
    if (!resolvedTarget?.matchedConfig) return null;
    return generateUnitFloorPlanLayout(
      resolvedTarget.matchedConfig,
      propertyType
    );
  }, [resolvedTarget?.matchedConfig, propertyType]);

  const handleDetectHotspots = async () => {
    setDetecting(true);
    setDetectError(null);
    setDetectSummary(null);
    try {
      const detection = await detectMasterLayoutHotspotsWithApi({
        imageUrl: layoutImageUrl,
        propertyType,
        towers: localTowers,
        existingConfigs: flatConfigs,
      });

      const mergedTowers = mergeDetectedHotspotsIntoTowers({
        towers: localTowers,
        detection,
        flatConfigs,
      });

      setLocalTowers(mergedTowers);
      saveCachedMasterLayoutTowers(propertyId, layoutImageUrl, mergedTowers);
      setShowOverlayBoxes(true);
      setDetectSummary(detection.summary);

      const firstHotspot = mergedTowers
        .flatMap((t) => t.layoutHotspots || [])
        .find(Boolean);
      if (firstHotspot) {
        setSelectedHotspotId(firstHotspot.id);
      }

      if (isAdmin && onUpdateTowers) {
        await Promise.resolve(onUpdateTowers(mergedTowers)).catch(() => {});
      }
    } catch (err) {
      setDetectError(
        err instanceof Error
          ? err.message
          : 'Could not detect units on this Master Layout.'
      );
    } finally {
      setDetecting(false);
    }
  };

  const toNormalizedCoords = (
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null => {
    const el = imageStageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(
      0,
      Math.min(1000, Math.round(((clientX - rect.left) / rect.width) * 1000))
    );
    const y = Math.max(
      0,
      Math.min(1000, Math.round(((clientY - rect.top) / rect.height) * 1000))
    );
    return { x, y };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!mappingMode || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    const pt = toNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;
    setDrawStart(pt);
    setDraftBox({ xMin: pt.x, yMin: pt.y, xMax: pt.x, yMax: pt.y });
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!mappingMode || !drawStart) return;
    const pt = toNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;
    setDraftBox({
      xMin: Math.min(drawStart.x, pt.x),
      yMin: Math.min(drawStart.y, pt.y),
      xMax: Math.max(drawStart.x, pt.x),
      yMax: Math.max(drawStart.y, pt.y),
    });
  };

  const handleStagePointerUp = () => {
    if (!mappingMode || !drawStart) return;
    setDrawStart(null);
    if (draftBox && (draftBox.xMax - draftBox.xMin < 14 || draftBox.yMax - draftBox.yMin < 14)) {
      // Single click quick-box (approx 4% x 4% footprint around click)
      const cx = Math.round((draftBox.xMin + draftBox.xMax) / 2);
      const cy = Math.round((draftBox.yMin + draftBox.yMax) / 2);
      setDraftBox({
        xMin: Math.max(0, cx - 22),
        yMin: Math.max(0, cy - 22),
        xMax: Math.min(1000, cx + 22),
        yMax: Math.min(1000, cy + 22),
      });
    }
  };

  const handleSaveManualHotspot = async () => {
    if (!draftBox) return;
    const cfg = flatConfigs.find((c) => c.id === mapConfigId) || flatConfigs[0];
    const parsedArea = Number(mapAreaSqFt) || cfg?.superBuiltUpSqFt || undefined;
    const towerLabel = mapTowerName.trim() || localTowers[0]?.name || 'Block A';
    const seriesLabel = mapSeriesNumber.trim() || '1';
    const newId = `hs-${Date.now().toString(36)}-${seriesLabel.replace(/[^a-zA-Z0-9]/g, '') || 'u'}`;

    const newHotspot: MasterLayoutHotspot = {
      id: newId,
      unitSeriesNumber: seriesLabel,
      towerName: towerLabel,
      ...(parsedArea ? { areaSqFt: Math.round(parsedArea) } : {}),
      ...(cfg?.bhk ? { bhk: cfg.bhk } : {}),
      ...(cfg?.facing ? { facing: cfg.facing } : {}),
      ...(cfg ? { configId: cfg.id, configLabel: cfg.label } : {}),
      ...draftBox,
    };

    const existingIdx = localTowers.findIndex((t) =>
      towersMatchName(t.name, towerLabel)
    );
    const nextTowers = [...localTowers];
    if (existingIdx >= 0) {
      nextTowers[existingIdx] = {
        ...nextTowers[existingIdx],
        layoutHotspots: [
          ...(nextTowers[existingIdx].layoutHotspots || []),
          newHotspot,
        ],
      };
    } else {
      nextTowers.push({
        name: towerLabel,
        floors: 12,
        unitsPerFloor: 4,
        status: 'Active',
        completionDate: 'TBD',
        highlights: '',
        layoutHotspots: [newHotspot],
      });
    }

    setLocalTowers(nextTowers);
    saveCachedMasterLayoutTowers(propertyId, layoutImageUrl, nextTowers);
    setDraftBox(null);
    setSelectedHotspotId(newHotspot.id);
    setShowOverlayBoxes(true);
    setMapSeriesNumber((prev) => {
      const n = Number(prev);
      return Number.isFinite(n) && n > 0 ? String(n + 1) : prev;
    });

    if (isAdmin && onUpdateTowers) {
      await Promise.resolve(onUpdateTowers(nextTowers)).catch(() => {});
    }
  };

  const handleDeleteHotspot = async (hotspot: MasterLayoutHotspot) => {
    const nextTowers = localTowers.map((t) => ({
      ...t,
      layoutHotspots: (t.layoutHotspots || []).filter((h) => h.id !== hotspot.id),
    }));
    setLocalTowers(nextTowers);
    saveCachedMasterLayoutTowers(propertyId, layoutImageUrl, nextTowers);
    if (selectedHotspotId === hotspot.id) {
      setSelectedHotspotId(null);
    }
    if (isAdmin && onUpdateTowers) {
      await Promise.resolve(onUpdateTowers(nextTowers)).catch(() => {});
    }
  };

  const towersWithHotspots = useMemo(
    () =>
      localTowers.filter(
        (t) => Array.isArray(t.layoutHotspots) && t.layoutHotspots.length > 0
      ),
    [localTowers]
  );

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
      {/* Top Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h4 className="text-xs font-semibold text-slate-950 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-teal-700" />
            {layoutTitle || 'Interactive Master Site Layout'}
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {allHotspots.length > 0
              ? `Click any of the ${allHotspots.length} unit footprints across ${
                  towersWithHotspots.length || localTowers.length
                } towers to inspect its exact unit floor plan.`
              : 'Detect clickable tower and unit footprints directly on this Master Layout to inspect individual floor plans.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={detecting}
            onClick={() => void handleDetectHotspots()}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              allHotspots.length === 0
                ? 'bg-teal-700 border-teal-700 text-white hover:bg-teal-800'
                : 'bg-white border-teal-200 text-teal-800 hover:bg-teal-50'
            }`}
          >
            {detecting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Detecting Units...
              </>
            ) : (
              <>
                <ScanSearch className="w-3.5 h-3.5" />
                {allHotspots.length > 0 ? 'Re-Detect Units' : 'Detect Clickable Units'}
              </>
            )}
          </button>

          {allHotspots.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOverlayBoxes((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {showOverlayBoxes ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  Hide Hotspots
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  Show Hotspots
                </>
              )}
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setMappingMode((m) => !m);
                setDraftBox(null);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                mappingMode
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              {mappingMode ? 'Done Mapping' : 'Map Unit Box'}
            </button>
          )}

          <div className="inline-flex items-center border border-slate-200 rounded-lg bg-white">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              disabled={zoom <= 1}
              aria-label="Zoom out master layout"
              className="p-1.5 text-slate-600 hover:text-slate-950 disabled:opacity-40"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono-nums text-slate-700 min-w-[2.75rem] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              disabled={zoom >= 2.5}
              aria-label="Zoom in master layout"
              className="p-1.5 text-slate-600 hover:text-slate-950 disabled:opacity-40"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenLightbox(layoutImageUrl, layoutTitle)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Full Screen
          </button>
        </div>
      </div>

      {/* Tower Quick Filter Bar */}
      {towersWithHotspots.length > 0 && (
        <div className="px-4 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 mr-1 whitespace-nowrap">
            Filter Tower:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTowerFilter('all')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              selectedTowerFilter === 'all'
                ? 'bg-teal-700 border-teal-700 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Towers ({allHotspots.length})
          </button>
          {towersWithHotspots.map((tower) => {
            const active = towersMatchName(selectedTowerFilter, tower.name);
            const count = tower.layoutHotspots?.length || 0;
            return (
              <button
                key={tower.name}
                type="button"
                onClick={() => setSelectedTowerFilter(active ? 'all' : tower.name)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tower.name} · {count}
              </button>
            );
          })}
        </div>
      )}

      {/* Admin Draw-Hotspot Form Bar */}
      {mappingMode && (
        <div className="px-4 py-3 border-b border-slate-200 bg-amber-50/70 flex flex-wrap items-end gap-2.5 text-xs">
          <div className="w-full text-[11px] font-medium text-amber-950">
            Click and drag directly over any unit on the Master Layout image below to mark its clickable box, then click Add Unit Hotspot.
          </div>
          <div>
            <label className="block text-[10px] text-slate-600 mb-0.5">Tower / Block</label>
            <input
              type="text"
              value={mapTowerName}
              onChange={(e) => setMapTowerName(e.target.value)}
              placeholder="e.g. Astrid (A)"
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md w-36"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-600 mb-0.5">Unit / Series #</label>
            <input
              type="text"
              value={mapSeriesNumber}
              onChange={(e) => setMapSeriesNumber(e.target.value)}
              placeholder="e.g. 1 or 402"
              className="h-8 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-md w-24"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-600 mb-0.5">Area (sq.ft.)</label>
            <input
              type="number"
              value={mapAreaSqFt}
              onChange={(e) => setMapAreaSqFt(e.target.value)}
              placeholder="Optional"
              className="h-8 px-2.5 text-xs font-mono-nums bg-white border border-slate-200 rounded-md w-24"
            />
          </div>
          {flatConfigs.length > 0 && (
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">
                Floor Plan Configuration
              </label>
              <select
                value={mapConfigId}
                onChange={(e) => setMapConfigId(e.target.value)}
                className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md max-w-[200px]"
              >
                {flatConfigs.map((cfg) => (
                  <option key={cfg.id} value={cfg.id}>
                    {cfg.label} ({cfg.superBuiltUpSqFt} sq.ft.)
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            disabled={!draftBox}
            onClick={() => void handleSaveManualHotspot()}
            className="inline-flex items-center gap-1 h-8 px-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Unit Hotspot
          </button>
        </div>
      )}

      {detectError && (
        <div className="px-4 py-2.5 border-b border-red-200 bg-red-50 text-xs text-red-700">
          {detectError}
        </div>
      )}

      {detectSummary && (
        <div className="px-4 py-2 border-b border-teal-200 bg-teal-50/70 text-[11px] text-teal-900 flex items-center justify-between gap-2">
          <span>{detectSummary}</span>
          <button
            type="button"
            onClick={() => setDetectSummary(null)}
            aria-label="Dismiss summary"
            className="text-teal-700 hover:text-teal-950"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Workspace: Interactive Master Site Plan + Selected Unit Floor Plan Panel */}
      <div
        className={`grid grid-cols-1 ${
          selectedHotspot ? 'lg:grid-cols-[minmax(0,1fr)_370px]' : ''
        }`}
      >
        {/* Left: Interactive Master Layout Image + Pixel-Locked Hotspot Overlay */}
        <div className="bg-slate-100/70 overflow-auto max-h-[620px] p-2 sm:p-3">
          <div
            ref={imageStageRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            style={{ width: `${Math.round(zoom * 100)}%` }}
            className={`relative inline-block min-w-full align-top bg-white rounded-lg overflow-hidden border border-slate-200 ${
              mappingMode ? 'cursor-crosshair select-none' : ''
            }`}
          >
            <img
              src={layoutImageUrl}
              alt={layoutTitle}
              referrerPolicy="no-referrer"
              draggable={false}
              className="block w-full h-auto select-none"
            />

            {/* Tower Outlines when a Tower filter is active */}
            {showOverlayBoxes &&
              localTowers.map((tower) => {
                if (!tower.layoutBounds) return null;
                const matchesFilter =
                  selectedTowerFilter !== 'all' &&
                  towersMatchName(tower.name, selectedTowerFilter);
                if (!matchesFilter) return null;
                const b = tower.layoutBounds;
                return (
                  <div
                    key={`tb-${tower.name}`}
                    style={{
                      left: `${b.xMin / 10}%`,
                      top: `${b.yMin / 10}%`,
                      width: `${(b.xMax - b.xMin) / 10}%`,
                      height: `${(b.yMax - b.yMin) / 10}%`,
                    }}
                    className="absolute pointer-events-none border-2 border-dashed border-teal-700/80 bg-teal-500/5 rounded-md"
                  >
                    <span className="inline-block -mt-5 px-2 py-0.5 text-[10px] font-semibold bg-teal-800 text-white rounded">
                      {tower.name}
                    </span>
                  </div>
                );
              })}

            {/* Clickable Unit Footprints */}
            {showOverlayBoxes &&
              visibleHotspots.map((hotspot) => {
                const isSelected = selectedHotspotId === hotspot.id;
                const isHovered = hoveredHotspotId === hotspot.id;
                const areaNum = hotspot.areaSqFt;
                return (
                  <button
                    key={hotspot.id}
                    type="button"
                    onClick={() => {
                      if (mappingMode) return;
                      setSelectedHotspotId(hotspot.id);
                    }}
                    onMouseEnter={() => setHoveredHotspotId(hotspot.id)}
                    onMouseLeave={() =>
                      setHoveredHotspotId((prev) =>
                        prev === hotspot.id ? null : prev
                      )
                    }
                    aria-label={`${hotspot.towerName} Unit ${hotspot.unitSeriesNumber}${
                      areaNum ? `, ${areaNum.toLocaleString()} sq.ft.` : ''
                    }`}
                    style={{
                      left: `${hotspot.xMin / 10}%`,
                      top: `${hotspot.yMin / 10}%`,
                      width: `${(hotspot.xMax - hotspot.xMin) / 10}%`,
                      height: `${(hotspot.yMax - hotspot.yMin) / 10}%`,
                    }}
                    className={`group absolute rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                      isSelected
                        ? 'border-2 border-teal-700 bg-teal-600/30 ring-2 ring-teal-500/35 z-20'
                        : isHovered
                          ? 'border-2 border-teal-600 bg-teal-500/25 z-10'
                          : 'border border-teal-700/55 bg-teal-500/10 hover:bg-teal-500/25'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 px-1 py-0.25 text-[9px] font-mono-nums font-bold leading-tight rounded ${
                        isSelected
                          ? 'bg-teal-800 text-white'
                          : 'bg-slate-900/75 text-white group-hover:bg-teal-800'
                      }`}
                    >
                      {hotspot.unitSeriesNumber}
                    </span>
                  </button>
                );
              })}

            {/* Currently Drawn Manual Box in Admin Mapping Mode */}
            {mappingMode && draftBox && (
              <div
                style={{
                  left: `${draftBox.xMin / 10}%`,
                  top: `${draftBox.yMin / 10}%`,
                  width: `${(draftBox.xMax - draftBox.xMin) / 10}%`,
                  height: `${(draftBox.yMax - draftBox.yMin) / 10}%`,
                }}
                className="absolute pointer-events-none border-2 border-amber-600 bg-amber-400/25 z-30 rounded"
              />
            )}

            {/* Hover Tooltip */}
            {hoveredHotspot && !mappingMode && (
              <div
                style={{
                  left: `${Math.min(82, Math.max(18, (hoveredHotspot.xMin + hoveredHotspot.xMax) / 20))}%`,
                  top: `${Math.max(4, hoveredHotspot.yMin / 10)}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-full mb-1.5 z-30 pointer-events-none px-2.5 py-1.5 rounded-lg bg-slate-950/92 text-white text-[11px] shadow-md whitespace-nowrap"
              >
                <span className="font-semibold">{hoveredHotspot.towerName}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="font-mono-nums">
                  Unit {hoveredHotspot.unitSeriesNumber}
                </span>
                {hoveredHotspot.areaSqFt && hoveredHotspot.areaSqFt > 0 && (
                  <>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="font-mono-nums text-teal-300">
                      {hoveredHotspot.areaSqFt.toLocaleString()} sq.ft.
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Instant Unit Floor Plan Drawer when a Unit is Clicked on the Master Layout */}
        {selectedHotspot && (
          <aside className="border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col justify-between">
            <div className="p-4 space-y-4">
              {/* Header */}
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-teal-800">
                    {selectedHotspot.towerName}
                  </p>
                  <h5 className="font-display text-sm font-semibold text-slate-950 mt-0.5">
                    Unit {selectedHotspot.unitSeriesNumber}
                    {activeConcreteUnit
                      ? ` · ${activeConcreteUnit.unitNumber} (Fl ${activeConcreteUnit.floorNumber})`
                      : ''}
                  </h5>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {[
                      resolvedTarget?.matchedConfig?.label ||
                        selectedHotspot.configLabel ||
                        selectedHotspot.bhk,
                      selectedHotspot.areaSqFt ||
                      resolvedTarget?.matchedConfig?.superBuiltUpSqFt
                        ? `${(
                            selectedHotspot.areaSqFt ||
                            resolvedTarget?.matchedConfig?.superBuiltUpSqFt ||
                            0
                          ).toLocaleString()} sq.ft.`
                        : null,
                      selectedHotspot.facing ||
                        resolvedTarget?.matchedConfig?.facing,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isAdmin && (
                    <button
                      type="button"
                      aria-label="Delete unit hotspot"
                      onClick={() => void handleDeleteHotspot(selectedHotspot)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Close unit floor plan panel"
                    onClick={() => setSelectedHotspotId(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Floor Stack Selector (e.g. A-101, A-201, A-301...) */}
              {resolvedTarget && resolvedTarget.matchingUnits.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="master-layout-floor-unit"
                      className="text-[11px] font-medium text-slate-600"
                    >
                      Select Floor in Stack ({resolvedTarget.matchingUnits.length}):
                    </label>
                    {activeConcreteUnit && (
                      <span
                        className={`text-[11px] font-semibold capitalize ${
                          activeConcreteUnit.status === 'available'
                            ? 'text-teal-700'
                            : activeConcreteUnit.status === 'reserved'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {activeConcreteUnit.status}
                      </span>
                    )}
                  </div>
                  <select
                    id="master-layout-floor-unit"
                    value={activeConcreteUnit?.id || ''}
                    onChange={(e) => setSelectedConcreteUnitId(e.target.value || null)}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
                  >
                    {resolvedTarget.matchingUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unitNumber} · Floor {u.floorNumber} · {u.priceFormatted} ({u.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Exact Unit Floor Plan Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Exact Unit Floor Plan
                  </span>
                  {resolvedFloorPlanImage && fallbackBlueprint && (
                    <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('image')}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded ${
                          previewMode === 'image'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        <ImageIcon className="w-3 h-3" />
                        Drawing
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('blueprint')}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded ${
                          previewMode === 'blueprint'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        Blueprint
                      </button>
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50 relative">
                  {previewMode === 'image' && resolvedFloorPlanImage ? (
                    <div className="relative group bg-white">
                      <img
                        src={resolvedFloorPlanImage}
                        alt={`${selectedHotspot.towerName} Unit ${selectedHotspot.unitSeriesNumber} floor plan`}
                        referrerPolicy="no-referrer"
                        onClick={() =>
                          onOpenLightbox(
                            resolvedFloorPlanImage,
                            `${selectedHotspot.towerName} · Unit ${selectedHotspot.unitSeriesNumber}${
                              resolvedTarget?.matchedConfig
                                ? ` (${resolvedTarget.matchedConfig.label})`
                                : ''
                            }`
                          )
                        }
                        className="w-full aspect-[4/3] object-contain bg-white cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onOpenLightbox(
                            resolvedFloorPlanImage,
                            `${selectedHotspot.towerName} · Unit ${selectedHotspot.unitSeriesNumber}`
                          )
                        }
                        aria-label="Inspect unit floor plan full screen"
                        className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-950/75 text-white opacity-85 hover:bg-slate-950 transition-opacity"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : fallbackBlueprint ? (
                    <div className="bg-[#FAFBFD] p-2">
                      <svg
                        viewBox={`0 0 ${fallbackBlueprint.canvasWidth} ${fallbackBlueprint.canvasHeight}`}
                        className="w-full aspect-[4/3]"
                        role="img"
                        aria-label={`Blueprint for Unit ${selectedHotspot.unitSeriesNumber}`}
                      >
                        <rect
                          x={fallbackBlueprint.outerFrame.x - 2}
                          y={fallbackBlueprint.outerFrame.y - 2}
                          width={fallbackBlueprint.outerFrame.width + 4}
                          height={fallbackBlueprint.outerFrame.height + 4}
                          fill="#FFFFFF"
                          stroke="#0F172A"
                          strokeWidth={3}
                        />
                        {fallbackBlueprint.rooms.map((room) => (
                          <g key={room.id}>
                            <rect
                              x={room.x}
                              y={room.y}
                              width={room.width}
                              height={room.height}
                              fill="#F8FAFC"
                              stroke="#334155"
                              strokeWidth={1.2}
                            />
                            <text
                              x={room.x + room.width / 2}
                              y={room.y + room.height / 2}
                              textAnchor="middle"
                              fontSize={room.width < 90 ? 8.5 : 10.5}
                              fontWeight={600}
                              fill="#0F172A"
                            >
                              {room.name.length > 18
                                ? `${room.name.slice(0, 15)}…`
                                : room.name}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No matching unit floor plan attached yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Tabular Spec Grid */}
              {resolvedTarget?.matchedConfig && (
                <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                    <p className="text-[10px] text-slate-500">Super Built-Up</p>
                    <p className="font-mono-nums font-semibold text-slate-950 mt-0.5">
                      {(
                        activeConcreteUnit?.areaSqFt ||
                        selectedHotspot.areaSqFt ||
                        resolvedTarget.matchedConfig.superBuiltUpSqFt
                      ).toLocaleString()}{' '}
                      sq.ft.
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                    <p className="text-[10px] text-slate-500">Carpet Area</p>
                    <p className="font-mono-nums font-semibold text-slate-950 mt-0.5">
                      {resolvedTarget.matchedConfig.carpetAreaSqFt > 0
                        ? `${resolvedTarget.matchedConfig.carpetAreaSqFt.toLocaleString()} sq.ft.`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                    <p className="text-[10px] text-slate-500">Facing &amp; Layout</p>
                    <p className="font-semibold text-slate-950 mt-0.5 flex items-center gap-1 truncate">
                      <Compass className="w-3 h-3 text-teal-700 shrink-0" />
                      {activeConcreteUnit?.facing ||
                        selectedHotspot.facing ||
                        resolvedTarget.matchedConfig.facing}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                    <p className="text-[10px] text-slate-500">Indicative Price</p>
                    <p className="font-mono-nums font-semibold text-teal-800 mt-0.5">
                      {activeConcreteUnit?.priceFormatted ||
                        resolvedTarget.matchedConfig.priceFormatted}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2">
              {resolvedTarget?.matchedConfig && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenFloorPlanForUnit(
                      resolvedTarget.matchedConfig!.id,
                      activeConcreteUnit?.id || null
                    )
                  }
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Ruler className="w-3.5 h-3.5" />
                  Open Full Interactive Floor Plan
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                {resolvedTarget?.matchedConfig && onOpenCostSheetForUnit && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCostSheetForUnit(
                        resolvedTarget.matchedConfig!.id,
                        activeConcreteUnit?.id || null
                      )
                    }
                    className="py-2 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Cost Sheet
                  </button>
                )}

                {activeConcreteUnit && onSelectUnitForInquiry && (
                  <button
                    type="button"
                    onClick={() => onSelectUnitForInquiry(activeConcreteUnit)}
                    className="py-2 px-3 text-xs font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    Enquire Unit
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
