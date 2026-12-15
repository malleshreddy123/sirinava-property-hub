import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Image as ImageIcon,
  Loader2,
  RotateCw,
  Scan,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AreaDisplayUnit,
  BlueprintLayoutResult,
  BlueprintRoom,
  formatAreaByUnit,
  formatDimensionsByUnit,
} from '../utils/floorPlanLayout';
import {
  FloorPlan3DCanvas,
  FloorPlan3DCanvasHandle,
} from './FloorPlan3DCanvas';

export type FloorPlanViewMode = '3d' | 'brochure';

export interface ExactDrawingInteractiveOverlayProps {
  imageUrl: string;
  alt: string;
  rooms: BlueprintRoom[];
  displayUnit: AreaDisplayUnit;
  selectedRoomId: string | null;
  hoveredRoomId: string | null;
  onSelectRoom: (id: string | null) => void;
  onHoverRoom: (id: string | null) => void;
  zoom?: number;
  pan?: { x: number; y: number };
  rotationDeg?: number;
  onPanChange?: (next: { x: number; y: number }) => void;
  isScanning?: boolean;
  scanError?: string | null;
  onScanDrawing?: () => void;
  imgMaxHeightClass?: string;
  onImageClickFallback?: () => void;
}

export const ExactDrawingInteractiveOverlay: React.FC<
  ExactDrawingInteractiveOverlayProps
> = ({
  imageUrl,
  alt,
  rooms,
  displayUnit,
  selectedRoomId,
  hoveredRoomId,
  onSelectRoom,
  onHoverRoom,
  zoom = 1,
  pan = { x: 0, y: 0 },
  rotationDeg = 0,
  onPanChange,
  isScanning = false,
  scanError = null,
  onScanDrawing,
  imgMaxHeightClass = 'max-h-[400px] sm:max-h-[435px]',
  onImageClickFallback,
}) => {
  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  const boundedRooms = useMemo(
    () =>
      rooms.filter(
        (r) =>
          Boolean(r.imageBounds) &&
          r.imageBounds!.xMax > r.imageBounds!.xMin &&
          r.imageBounds!.yMax > r.imageBounds!.yMin
      ),
    [rooms]
  );

  const activeRoomId = hoveredRoomId || selectedRoomId;
  const activeRoom = useMemo(
    () => (activeRoomId ? rooms.find((r) => r.id === activeRoomId) || null : null),
    [rooms, activeRoomId]
  );

  const calloutCoords = useMemo(() => {
    if (!activeRoom?.imageBounds) return null;
    const b = activeRoom.imageBounds;
    const cxPct = ((b.xMin + b.xMax) / 2) / 10;
    const cyPct = ((b.yMin + b.yMax) / 2) / 10;
    return {
      leftPct: Math.max(14, Math.min(86, cxPct)),
      topPct: Math.max(13, Math.min(87, cyPct)),
    };
  }, [activeRoom]);

  const canPan = Boolean(onPanChange);

  return (
    <div
      onPointerDown={(e) => {
        if (!canPan || e.button !== 0) return;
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
      }}
      onPointerMove={(e) => {
        if (!canPan || !dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
        onPanChange?.({
          x: dragRef.current.originX + dx,
          y: dragRef.current.originY + dy,
        });
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      className={`relative w-full h-full flex items-center justify-center overflow-hidden p-3 sm:p-5 bg-white select-none ${
        canPan ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      {/* Top-Left Scan Status or Trigger */}
      {(isScanning || (boundedRooms.length === 0 && onScanDrawing) || scanError) && (
        <div className="absolute bottom-3 left-3 z-30 flex items-center gap-2">
          {isScanning ? (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/95 border border-slate-200 shadow-xs text-[11px] font-medium text-[#0071BC]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Scanning drawing rooms...
            </div>
          ) : scanError ? (
            <button
              type="button"
              onClick={onScanDrawing}
              title={scanError}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/95 border border-amber-300 shadow-xs text-[11px] font-medium text-amber-800 hover:bg-amber-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Retry Room Highlights
            </button>
          ) : onScanDrawing ? (
            <button
              type="button"
              onClick={onScanDrawing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/95 border border-slate-200 shadow-xs text-[11px] font-medium text-slate-700 hover:text-[#0071BC] hover:border-[#0071BC]/40"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0071BC]" />
              Detect Room Highlights
            </button>
          ) : null}
        </div>
      )}

      {/* Fallback Selected Room Callout when room has no bounding box yet */}
      {activeRoom && !calloutCoords && (
        <div className="pointer-events-none absolute top-3 left-3 z-30 px-3 py-2 rounded-md bg-[#0071BC] border border-white text-white shadow-lg">
          <p className="text-[11px] font-bold leading-tight">{activeRoom.name}</p>
          <p className="font-mono-nums text-[11px] font-bold whitespace-nowrap mt-0.5">
            {formatDimensionsByUnit(
              activeRoom.dimensionsLabel,
              activeRoom.areaSqFt,
              displayUnit
            )}
          </p>
        </div>
      )}

      <div
        className="max-w-full max-h-full flex items-center justify-center transition-transform duration-150 ease-out"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotationDeg}deg)`,
        }}
      >
        <div className="relative inline-flex items-center justify-center max-w-full max-h-full leading-none">
          <img
            src={imageUrl}
            alt={alt}
            referrerPolicy="no-referrer"
            draggable={false}
            onClick={() => {
              if (!dragRef.current.moved && boundedRooms.length === 0) {
                onImageClickFallback?.();
              }
            }}
            className={`block w-auto h-auto max-w-full ${imgMaxHeightClass} object-contain rounded shadow-xs bg-white ${
              boundedRooms.length === 0 && onImageClickFallback ? 'cursor-zoom-in' : ''
            }`}
          />

          {boundedRooms.length > 0 && (
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full z-10"
              role="group"
              aria-label="Interactive room highlights over exact drawing"
            >
              {boundedRooms.map((room) => {
                const b = room.imageBounds!;
                const rx = b.xMin;
                const ry = b.yMin;
                const rw = Math.max(8, b.xMax - b.xMin);
                const rh = Math.max(8, b.yMax - b.yMin);
                const isSelected = selectedRoomId === room.id;
                const isHovered = hoveredRoomId === room.id;
                const isHighlighted = isSelected || isHovered;
                return (
                  <rect
                    key={room.id}
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    vectorEffect="non-scaling-stroke"
                    fill={
                      isHighlighted
                        ? 'rgba(0, 113, 188, 0.28)'
                        : 'rgba(0, 113, 188, 0.01)'
                    }
                    stroke={
                      isSelected
                        ? '#0071BC'
                        : isHighlighted
                          ? '#0284C7'
                          : 'rgba(15, 23, 42, 0.12)'
                    }
                    strokeWidth={isHighlighted ? 2.5 : 0.9}
                    strokeDasharray={isHighlighted ? undefined : '4 3'}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (dragRef.current.moved) return;
                      onSelectRoom(isSelected ? null : room.id);
                    }}
                    onMouseEnter={() => onHoverRoom(room.id)}
                    onMouseLeave={() => onHoverRoom(null)}
                    className="cursor-pointer transition-colors duration-100"
                  />
                );
              })}
            </svg>
          )}

          {activeRoom && calloutCoords && (
            <div
              style={{
                left: `${calloutCoords.leftPct}%`,
                top: `${calloutCoords.topPct}%`,
                transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg)`,
              }}
              className="pointer-events-none absolute z-20 px-3 py-1.5 rounded-md bg-[#0071BC] border border-white/95 text-white shadow-lg min-w-[126px] max-w-[210px] leading-tight"
            >
              <p className="text-[11px] font-bold truncate">{activeRoom.name}</p>
              <p className="font-mono-nums text-[11px] font-bold whitespace-nowrap mt-0.5">
                {formatDimensionsByUnit(
                  activeRoom.dimensionsLabel,
                  activeRoom.areaSqFt,
                  displayUnit
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ---------- Full-Screen Lightbox Studio Modal matching reference screenshot ----------

export interface FloorPlanShowcaseModalProps {
  open: boolean;
  onClose: () => void;
  bhkLabel: string;
  titleLabel?: string;
  facingLabel?: string;
  blueprint: BlueprintLayoutResult;
  matchingFloorPlanImage?: string | null;
  initialViewMode?: FloorPlanViewMode;
  initialDisplayUnit?: AreaDisplayUnit;
  isPlot?: boolean;
  isScanningDrawing?: boolean;
  drawingScanError?: string | null;
  onScanDrawing?: () => void;
}

export const FloorPlanShowcaseModal: React.FC<FloorPlanShowcaseModalProps> = ({
  open,
  onClose,
  bhkLabel,
  titleLabel,
  facingLabel = 'North',
  blueprint,
  matchingFloorPlanImage = null,
  initialViewMode = '3d',
  initialDisplayUnit = 'sqft',
  isPlot = false,
  isScanningDrawing = false,
  drawingScanError = null,
  onScanDrawing,
}) => {
  const [viewMode, setViewMode] = useState<FloorPlanViewMode>(
    initialViewMode === 'brochure' && matchingFloorPlanImage ? 'brochure' : '3d'
  );
  const [displayUnit, setDisplayUnit] =
    useState<AreaDisplayUnit>(initialDisplayUnit);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(
    blueprint.rooms[0]?.id || null
  );
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [zoom2D, setZoom2D] = useState(1);
  const [pan2D, setPan2D] = useState({ x: 0, y: 0 });
  const [rotation2D, setRotation2D] = useState(0);

  const threeRef = useRef<FloorPlan3DCanvasHandle | null>(null);

  useEffect(() => {
    if (!open) return;
    setViewMode(
      initialViewMode === 'brochure' && matchingFloorPlanImage ? 'brochure' : '3d'
    );
    setDisplayUnit(initialDisplayUnit);
    setSelectedRoomId(blueprint.rooms[0]?.id || null);
    setHoveredRoomId(null);
    setZoom2D(1);
    setPan2D({ x: 0, y: 0 });
    setRotation2D(0);
  }, [open, initialViewMode, initialDisplayUnit, blueprint, matchingFloorPlanImage]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const totalAreaFormatted = formatAreaByUnit(
    blueprint.superBuiltUpSqFt || blueprint.carpetAreaSqFt,
    displayUnit
  );

  const handleZoomIn = () => {
    if (viewMode === '3d') {
      threeRef.current?.zoomIn();
    } else {
      setZoom2D((z) => Math.min(2.6, Number((z + 0.25).toFixed(2))));
    }
  };

  const handleZoomOut = () => {
    if (viewMode === '3d') {
      threeRef.current?.zoomOut();
    } else {
      setZoom2D((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))));
    }
  };

  const handleReset = () => {
    if (viewMode === '3d') {
      threeRef.current?.resetView();
    } else {
      setZoom2D(1);
      setPan2D({ x: 0, y: 0 });
      setRotation2D(0);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${bhkLabel} Interactive 3D Floorplan Viewer`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[120] bg-slate-950/75 flex items-center justify-center p-3 sm:p-6"
    >
      <div className="relative w-full max-w-[1160px] h-[min(86vh,720px)] bg-white rounded-lg shadow-2xl overflow-hidden flex flex-col md:flex-row">
        {/* Top-Right Close Square Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close floorplan viewer"
          className="absolute top-0 right-0 z-30 w-9 h-9 bg-slate-950 text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Left Dimension Schedule Panel (Exact match to reference screenshot) */}
        <aside className="w-full md:w-[270px] lg:w-[290px] bg-[#F3F4F6] border-b md:border-b-0 md:border-r border-slate-200 flex flex-col justify-between shrink-0 max-h-[38%] md:max-h-full">
          <div className="flex flex-col min-h-0 flex-1">
            {/* Header Row: BHK | Total Area */}
            <div className="px-4 py-3.5 bg-[#EFEFEF] border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs sm:text-[13px] font-bold text-slate-900">
                  {bhkLabel}
                </span>
                {titleLabel && (
                  <p className="text-[10px] text-slate-500 truncate mt-0.5">
                    {titleLabel}
                  </p>
                )}
              </div>
              <span className="font-mono-nums text-xs sm:text-[13px] font-bold text-slate-900 whitespace-nowrap shrink-0">
                {totalAreaFormatted}
              </span>
            </div>

            {/* Room Dimensions Scrollable Table */}
            <div className="overflow-y-auto divide-y divide-slate-200/80 flex-1">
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
                    onMouseLeave={() => setHoveredRoomId(null)}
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
          </div>

          {/* Bottom Sq.Ft / Sq.M Toggle Switch */}
          <div className="py-4 px-4 bg-[#F3F4F6] border-t border-slate-200 flex flex-col items-center justify-center gap-1.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={displayUnit === 'sqm'}
              aria-label="Toggle between Square Feet and Square Meters"
              onClick={() =>
                setDisplayUnit((u) => (u === 'sqft' ? 'sqm' : 'sqft'))
              }
              className="relative w-11 h-5 rounded-full bg-[#0071BC] transition-colors focus:outline-none focus:ring-2 focus:ring-[#0071BC]/40"
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-150 ${
                  displayUnit === 'sqm' ? 'translate-x-6' : 'translate-x-0.5'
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
        </aside>

        {/* Right Floorplan Viewport */}
        <div className="relative flex-1 bg-white flex flex-col min-h-0">
          {/* Top-Right Architectural Controls Toolbar */}
          <div className="flex items-center justify-between px-4 pt-3 pb-1 pr-12 bg-white z-20">
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <Compass className="w-3.5 h-3.5 text-[#0071BC]" />
              <span className="font-medium text-slate-700">
                {facingLabel} Facing
              </span>
              {viewMode === '3d' && (
                <span className="hidden sm:inline text-slate-400">
                  · Drag to orbit · Pinch or scroll to zoom · Click room to inspect
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={handleZoomIn}
                title="Zoom In"
                aria-label="Zoom in"
                className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                title="Zoom Out"
                aria-label="Zoom out"
                className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleReset}
                title="Reset / Fit View"
                aria-label="Reset floorplan view"
                className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <Scan className="w-4 h-4" />
              </button>
              {viewMode === 'brochure' && (
                <button
                  type="button"
                  onClick={() => setRotation2D((d) => (d + 90) % 360)}
                  title="Rotate 90°"
                  aria-label="Rotate floor plan"
                  className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              )}

              <div className="w-px h-4 bg-slate-200 mx-0.5" />

              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`px-2 py-1 text-xs font-extrabold tracking-tight rounded transition-colors ${
                  viewMode === '3d'
                    ? 'bg-[#0071BC] text-white'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                3D
              </button>

              {matchingFloorPlanImage && (
                <button
                  type="button"
                  onClick={() => setViewMode('brochure')}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors ${
                    viewMode === 'brochure'
                      ? 'bg-[#0071BC] text-white'
                      : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Plan</span>
                </button>
              )}
            </div>
          </div>

          {/* Interactive 3D / Plan Viewport */}
          <div className="relative flex-1 min-h-0">
            {viewMode === 'brochure' && matchingFloorPlanImage ? (
              <ExactDrawingInteractiveOverlay
                imageUrl={matchingFloorPlanImage}
                alt={`${bhkLabel} exact floor plan`}
                rooms={blueprint.rooms}
                displayUnit={displayUnit}
                selectedRoomId={selectedRoomId}
                hoveredRoomId={hoveredRoomId}
                onSelectRoom={setSelectedRoomId}
                onHoverRoom={setHoveredRoomId}
                zoom={zoom2D}
                pan={pan2D}
                rotationDeg={rotation2D}
                onPanChange={setPan2D}
                isScanning={isScanningDrawing}
                scanError={drawingScanError}
                onScanDrawing={onScanDrawing}
                imgMaxHeightClass="max-h-[68vh]"
              />
            ) : (
              <FloorPlan3DCanvas
                ref={threeRef}
                blueprint={blueprint}
                viewMode="3d"
                displayUnit={displayUnit}
                selectedRoomId={selectedRoomId}
                hoveredRoomId={hoveredRoomId}
                onSelectRoom={setSelectedRoomId}
                onHoverRoom={setHoveredRoomId}
                isPlot={isPlot}
                facingLabel={facingLabel}
                scrollZoomMode="always"
                onWebglFallback={
                  matchingFloorPlanImage ? () => setViewMode('brochure') : undefined
                }
              />
            )}
          </div>

          {/* Disclaimer Footer */}
          <div className="py-2 px-4 text-center border-t border-slate-100 bg-white text-[11px] text-slate-500 shrink-0">
            Disclaimer: All Dimension and Sizes mentioned are approximate.
          </div>
        </div>
      </div>
    </div>
  );
};
