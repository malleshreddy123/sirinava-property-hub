import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMapView,
  Polyline,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Globe,
  Home,
  Layers,
  LocateFixed,
  MapPin,
  MessageCircle,
  Minus,
  Moon,
  Mountain,
  Plus,
  Route,
  Sparkles,
  Sun,
  TrainFront,
} from 'lucide-react';
import {
  HYDERABAD_ORR_ENCODED_PATH,
  HYDERABAD_ORR_META,
} from '../data/hyderabadOrr';
import { PropertyRecord } from '../types/property';
import {
  buildProjectWhatsAppUrl,
  classifyPropertiesByZone,
  computeLocalityClusters,
  formatCompactCurrencyShort,
  formatCurrencyPerSqFt,
  formatMarkerSqFtRate,
  formatPropertyPossessionMonthYear,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
  LocalityClusterItem,
  MAP_ZONE_ORDER,
  MapZoneKey,
  PropertyRateSummary,
  ZoneSummaryItem,
} from '../utils/propertyMetrics';

export type MapStyleKey = 'light' | 'dark' | 'satellite' | 'hybrid' | 'terrain';
type PinDisplayMode = 'price' | 'sqft';

interface MapStylePreset {
  key: MapStyleKey;
  label: string;
  description: string;
  mapTypeId: 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
  colorScheme: 'LIGHT' | 'DARK';
  icon: React.FC<{ className?: string }>;
}

const MAP_STYLE_PRESETS: MapStylePreset[] = [
  {
    key: 'light',
    label: 'Architectural Light',
    description: 'Crisp daylight street grid',
    mapTypeId: 'roadmap',
    colorScheme: 'LIGHT',
    icon: Sun,
  },
  {
    key: 'dark',
    label: 'Dark Architectural',
    description: 'High-contrast slate night theme',
    mapTypeId: 'roadmap',
    colorScheme: 'DARK',
    icon: Moon,
  },
  {
    key: 'satellite',
    label: 'Satellite',
    description: 'Aerial high-resolution imagery',
    mapTypeId: 'satellite',
    colorScheme: 'DARK',
    icon: Globe,
  },
  {
    key: 'hybrid',
    label: 'Satellite + Labels',
    description: 'Aerial imagery with street overlay',
    mapTypeId: 'hybrid',
    colorScheme: 'DARK',
    icon: Layers,
  },
  {
    key: 'terrain',
    label: 'Terrain',
    description: 'Topography & elevation contours',
    mapTypeId: 'terrain',
    colorScheme: 'LIGHT',
    icon: Mountain,
  },
];

function formatMapPropertySummary(property: PropertyRecord): string {
  const specs = property.bhkOptions.join(', ') || 'Custom Units';
  if (property.propertyType === 'Villa') {
    const extent = property.landExtent ? `${property.landExtent} · ` : '';
    return `${specs} · ${extent}Villas`;
  }
  if (property.propertyType === 'Plot') {
    const extent = property.landExtent ? `${property.landExtent} · ` : '';
    return `${specs} · ${extent}Open Plots`;
  }
  return `${specs} · ${property.totalTowers} ${
    property.totalTowers === 1 ? 'Tower' : 'Towers'
  }`;
}

export interface PropertyMapViewProps {
  properties: PropertyRecord[];
  highlightedPropertyId: string | null;
  selectedPropertyId: string | null;
  jumpTarget?: { lat: number; lng: number; label: string } | null;
  focusTarget?: {
    propertyId: string;
    lat: number;
    lng: number;
    ts: number;
  } | null;
  onSelectProperty: (property: PropertyRecord) => void;
  onHoverProperty?: (propertyId: string | null) => void;
  searchAsIMove?: boolean;
  onSearchAsIMoveChange?: (enabled: boolean) => void;
  onBoundsPropertiesChange?: (visibleIds: string[] | null) => void;
  className?: string;
  fullBleed?: boolean;
}

const DEFAULT_CENTER = { lat: 17.3924, lng: 78.3324 };

/**
 * Native Google Maps TransitLayer integration using useMapsLibrary('maps') + useMap().
 */
const TransitNetworkLayer: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !mapsLib || !enabled) return;
    const transitLayer = new mapsLib.TransitLayer();
    transitLayer.setMap(map);
    return () => {
      transitLayer.setMap(null);
    };
  }, [map, mapsLib, enabled]);

  return null;
};

/**
 * Subdued map styles to soften background roads, terrain, and eliminate commercial POI clutter
 * so properties command dominant visual focus.
 */
const SUBDUED_LIGHT_MAP_STYLES: google.maps.MapTypeStyle[] = [
  {
    featureType: 'poi.business',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'poi',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#94a3b8' }, { lightness: 15 }],
  },
  {
    featureType: 'poi',
    elementType: 'labels.icon',
    stylers: [{ saturation: -70 }, { lightness: 35 }, { opacity: 40 }],
  },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ saturation: -50 }, { lightness: 12 }],
  },
  {
    featureType: 'road.local',
    elementType: 'labels',
    stylers: [{ visibility: 'simplified' }, { lightness: 25 }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ saturation: -30 }, { lightness: 10 }],
  },
  {
    featureType: 'landscape',
    stylers: [{ saturation: -40 }, { lightness: 8 }],
  },
  {
    featureType: 'transit',
    stylers: [{ saturation: -35 }, { lightness: 15 }],
  },
];

const SUBDUED_DARK_MAP_STYLES: google.maps.MapTypeStyle[] = [
  {
    featureType: 'poi.business',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'poi',
    elementType: 'labels',
    stylers: [{ visibility: 'simplified' }, { lightness: -20 }],
  },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ saturation: -60 }, { lightness: -15 }],
  },
  {
    featureType: 'landscape',
    stylers: [{ saturation: -50 }, { lightness: -10 }],
  },
];

const SubduedSurroundingsController: React.FC<{
  enabled: boolean;
  isDark: boolean;
  mapStyleKey: MapStyleKey;
}> = ({ enabled, isDark, mapStyleKey }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    if (!enabled || mapStyleKey === 'satellite') {
      map.setOptions({ styles: null });
      return;
    }
    const styles = isDark ? SUBDUED_DARK_MAP_STYLES : SUBDUED_LIGHT_MAP_STYLES;
    map.setOptions({ styles });

    return () => {
      map.setOptions({ styles: null });
    };
  }, [map, enabled, isDark, mapStyleKey]);

  return null;
};

/**
 * Highlights Hyderabad's Nehru Outer Ring Road (ORR) 158 km expressway loop
 * with a two-pass casing + vibrant corridor stroke for contrast across light, dark, and satellite tiles.
 */
const HyderabadOrrLayer: React.FC<{
  enabled: boolean;
  isDarkBase: boolean;
  zoom: number;
}> = ({ enabled, isDarkBase, zoom }) => {
  if (!enabled) return null;

  const casingWeight = zoom >= 13 ? 11 : 8;
  const coreWeight = zoom >= 13 ? 5 : 3.5;

  return (
    <>
      <Polyline
        encodedPath={HYDERABAD_ORR_ENCODED_PATH}
        strokeColor={isDarkBase ? '#FEF3C7' : '#FFFFFF'}
        strokeOpacity={isDarkBase ? 0.36 : 0.9}
        strokeWeight={casingWeight}
        zIndex={3}
        clickable={false}
      />
      <Polyline
        encodedPath={HYDERABAD_ORR_ENCODED_PATH}
        strokeColor={isDarkBase ? '#FB923C' : '#EA580C'}
        strokeOpacity={isDarkBase ? 0.96 : 0.92}
        strokeWeight={coreWeight}
        zIndex={4}
        clickable={false}
      />
    </>
  );
};

/**
 * Handles camera fitting, programmatic jumps, zoom tracking, and "Search as I move the map".
 */
const MapCameraAndBoundsController: React.FC<{
  properties: PropertyRecord[];
  zoneProperties: PropertyRecord[];
  activeZone: MapZoneKey;
  jumpTarget?: { lat: number; lng: number; label: string } | null;
  focusTarget?: {
    propertyId: string;
    lat: number;
    lng: number;
    ts: number;
  } | null;
  clusterTarget?: { lat: number; lng: number; zoom: number; ts: number } | null;
  resetSignal: number;
  zoomStepSignal: { delta: number; ts: number } | null;
  searchAsIMove: boolean;
  onZoomChange: (zoom: number) => void;
  onVisibleIdsChange: (visibleIds: string[] | null) => void;
}> = ({
  properties,
  zoneProperties,
  activeZone,
  jumpTarget,
  focusTarget,
  clusterTarget,
  resetSignal,
  zoomStepSignal,
  searchAsIMove,
  onZoomChange,
  onVisibleIdsChange,
}) => {
  const map = useMap();
  const propertiesRef = useRef(zoneProperties);
  propertiesRef.current = zoneProperties;

  useEffect(() => {
    if (!map || !clusterTarget) return;
    map.panTo({ lat: clusterTarget.lat, lng: clusterTarget.lng });
    map.setZoom(clusterTarget.zoom);
  }, [map, clusterTarget]);

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    const currentZoom = map.getZoom() ?? 11;
    if (currentZoom < 14) {
      map.setZoom(14);
    }
  }, [map, focusTarget]);

  useEffect(() => {
    if (!map || !jumpTarget) return;
    map.panTo({ lat: jumpTarget.lat, lng: jumpTarget.lng });
    map.setZoom(13);
  }, [map, jumpTarget]);

  useEffect(() => {
    if (!map || !zoomStepSignal) return;
    const current = map.getZoom() ?? 11;
    const next = Math.max(4, Math.min(20, current + zoomStepSignal.delta));
    map.setZoom(next);
  }, [map, zoomStepSignal]);

  const focusTargetRef = useRef(focusTarget);
  focusTargetRef.current = focusTarget;

  useEffect(() => {
    if (!map || jumpTarget) return;
    const targetList = zoneProperties.length > 0 ? zoneProperties : properties;
    if (targetList.length === 0) {
      if (!focusTargetRef.current) {
        map.panTo(DEFAULT_CENTER);
        map.setZoom(12);
      }
      return;
    }

    if (targetList.length === 1) {
      const only = targetList[0];
      if (Number.isFinite(only.lat) && Number.isFinite(only.lng)) {
        map.panTo({ lat: only.lat, lng: only.lng });
        map.setZoom(14);
      }
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    targetList.forEach((p) => {
      if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
        bounds.extend({ lat: p.lat, lng: p.lng });
      }
    });
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { top: 84, right: 64, bottom: 72, left: 48 });
    }
  }, [map, zoneProperties, properties, activeZone, resetSignal, jumpTarget]);

  useEffect(() => {
    if (!map) return;

    const evaluateViewport = () => {
      const z = map.getZoom();
      if (typeof z === 'number' && Number.isFinite(z)) {
        onZoomChange(z);
      }

      const bounds = map.getBounds();
      if (!bounds) {
        onVisibleIdsChange(null);
        return;
      }

      const visibleIds = propertiesRef.current
        .filter(
          (p) =>
            Number.isFinite(p.lat) &&
            Number.isFinite(p.lng) &&
            bounds.contains({ lat: p.lat, lng: p.lng })
        )
        .map((p) => p.id);

      onVisibleIdsChange(visibleIds);
    };

    const zoomListener = map.addListener('zoom_changed', () => {
      const z = map.getZoom();
      if (typeof z === 'number' && Number.isFinite(z)) {
        onZoomChange(z);
      }
    });
    const idleListener = map.addListener('idle', evaluateViewport);

    evaluateViewport();

    return () => {
      zoomListener.remove();
      idleListener.remove();
    };
  }, [map, searchAsIMove, zoneProperties, onZoomChange, onVisibleIdsChange]);

  return null;
};

interface ZoneSummaryMarkerProps {
  summary: ZoneSummaryItem;
  isSelected: boolean;
  onSelectZone: (zone: Exclude<MapZoneKey, 'all'>) => void;
}

const ZoneSummaryMarker: React.FC<ZoneSummaryMarkerProps> = ({
  summary,
  isSelected,
  onSelectZone,
}) => {
  const [markerRef] = useAdvancedMarkerRef();

  const priceText =
    summary.avgPrice > 0
      ? formatCompactCurrencyShort(summary.avgPrice, summary.currency)
      : summary.avgRatePerSqFt > 0
        ? formatMarkerSqFtRate(summary.avgRatePerSqFt, summary.currency)
        : '';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: summary.centroidLat, lng: summary.centroidLng }}
      zIndex={isSelected ? 45 : 28}
      title={`${summary.zone} Zone · ${summary.count} ${
        summary.count === 1 ? 'project' : 'projects'
      }`}
      onClick={() => onSelectZone(summary.zone)}
    >
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border shadow-md cursor-pointer select-none transition-transform hover:scale-105 ${
          isSelected
            ? 'bg-teal-700 text-white border-teal-900'
            : 'bg-slate-900/92 text-white border-slate-700/80'
        }`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0" />
        <span className="text-[11px] font-semibold tracking-tight">
          {summary.zone}
        </span>
        {priceText && (
          <span className="font-mono-nums text-[11px] text-slate-200">
            {priceText}
          </span>
        )}
        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-white/15 text-[10px] font-bold tabular-nums text-white">
          {summary.count}
        </span>
      </div>
    </AdvancedMarker>
  );
};

interface LocalityClusterMarkerProps {
  cluster: LocalityClusterItem;
  onClusterClick: (cluster: LocalityClusterItem) => void;
}

const LocalityClusterMarker: React.FC<LocalityClusterMarkerProps> = ({
  cluster,
  onClusterClick,
}) => {
  const [markerRef] = useAdvancedMarkerRef();
  const [hovered, setHovered] = useState(false);

  const startPrice =
    cluster.minPrice > 0
      ? `${formatCompactCurrencyShort(cluster.minPrice, cluster.currency)}+`
      : cluster.avgRatePerSqFt > 0
        ? `${formatMarkerSqFtRate(cluster.avgRatePerSqFt, cluster.currency)}/sft`
        : cluster.locality;

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: cluster.centroidLat, lng: cluster.centroidLng }}
      zIndex={hovered ? 55 : 24}
      title={`${cluster.locality} · ${cluster.count} projects`}
      onClick={() => onClusterClick(cluster)}
    >
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className="relative flex flex-col items-center cursor-pointer select-none"
      >
        {hovered && (
          <div className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-950/95 px-2.5 py-1 text-[11px] font-medium text-white shadow-lg border border-slate-800">
            <span>{cluster.locality}</span>
            <span className="text-emerald-300 ml-1.5 font-mono-nums">
              {cluster.count} {cluster.count === 1 ? 'project' : 'projects'}
            </span>
          </div>
        )}

        <div className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-slate-900/95 text-white border border-slate-700/90 shadow-[0_4px_12px_rgba(15,23,42,0.28)] transition-transform duration-150 hover:scale-105">
          <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded-full bg-orange-500 text-white text-[11px] font-bold tabular-nums">
            {cluster.count}
          </span>
          <span className="font-mono-nums text-[11.5px] font-semibold tracking-tight whitespace-nowrap">
            {startPrice}
          </span>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              cluster.newLaunchCount > 0 ? 'bg-emerald-400' : 'bg-teal-400'
            }`}
          />
        </div>
      </div>
    </AdvancedMarker>
  );
};

interface PropertyMarkerItemProps {
  property: PropertyRecord;
  rateSummary: PropertyRateSummary;
  primaryRate: number;
  displayMode: PinDisplayMode;
  showProjectName?: boolean;
  isActive: boolean;
  isSelectedInWindow: boolean;
  isSpotlightActive?: boolean;
  isDimmedByOtherFocus?: boolean;
  onMarkerClick: (
    property: PropertyRecord,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
  onHover?: (propertyId: string | null) => void;
}

const PropertyMarkerItem: React.FC<PropertyMarkerItemProps> = ({
  property,
  rateSummary,
  primaryRate,
  displayMode,
  showProjectName = false,
  isActive,
  isSelectedInWindow,
  isSpotlightActive = true,
  isDimmedByOtherFocus = false,
  onMarkerClick,
  onHover,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [locallyHovered, setLocallyHovered] = useState(false);

  const sanitizedMetrics = useMemo(
    () => getSanitizedPropertyMetrics(property),
    [property]
  );

  const shortPrice = useMemo(() => {
    if (sanitizedMetrics.minPrice > 0) {
      return formatCompactCurrencyShort(sanitizedMetrics.minPrice, property.currency);
    }
    const firstPart = sanitizedMetrics.priceDisplay.split('–')[0]?.split('-')[0]?.trim();
    return firstPart || sanitizedMetrics.priceDisplay;
  }, [sanitizedMetrics, property.currency]);

  const hasValidSqFtRate = Number.isFinite(primaryRate) && primaryRate > 0;
  const showSqFt = displayMode === 'sqft' && hasValidSqFtRate;

  const formattedSqFt = useMemo(() => {
    if (!hasValidSqFtRate) return '';
    return formatMarkerSqFtRate(primaryRate, property.currency);
  }, [hasValidSqFtRate, primaryRate, property.currency]);

  const isFocused = isActive || isSelectedInWindow || locallyHovered;
  const isNewLaunch = property.possessionStatus === 'New Launch';
  const isVillaOrPlot =
    property.propertyType === 'Villa' || property.propertyType === 'Plot';

  const pinSurfaceClasses = isFocused
    ? 'bg-slate-950 text-white border-amber-400 scale-110 ring-4 ring-amber-400/55 shadow-[0_12px_32px_rgba(15,23,42,0.65)]'
    : isNewLaunch
      ? 'bg-rose-600 text-white border-white ring-2 ring-rose-400/50 shadow-[0_6px_22px_rgba(225,29,72,0.5)] hover:bg-rose-700 hover:scale-105'
      : isVillaOrPlot
        ? 'bg-amber-600 text-white border-white ring-2 ring-amber-400/50 shadow-[0_6px_22px_rgba(217,119,6,0.48)] hover:bg-amber-700 hover:scale-105'
        : 'bg-teal-700 text-white border-white ring-2 ring-teal-400/50 shadow-[0_6px_22px_rgba(15,118,110,0.5)] hover:bg-teal-800 hover:scale-105';

  const pointerStemClasses = isFocused
    ? 'bg-slate-950 border-amber-400'
    : isNewLaunch
      ? 'bg-rose-600 border-white'
      : isVillaOrPlot
        ? 'bg-amber-600 border-white'
        : 'bg-teal-700 border-white';

  const MarkerIcon = isNewLaunch
    ? Sparkles
    : isVillaOrPlot
      ? Home
      : Building2;

  const zIndex = isFocused ? 70 : isNewLaunch ? 24 : 18;

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: property.lat, lng: property.lng }}
      zIndex={zIndex}
      title={`${property.title} · ${
        hasValidSqFtRate ? rateSummary.display : sanitizedMetrics.priceDisplay
      }`}
      onClick={() => onMarkerClick(property, marker)}
    >
      <div
        onMouseEnter={() => {
          setLocallyHovered(true);
          onHover?.(property.id);
        }}
        onMouseLeave={() => {
          setLocallyHovered(false);
          onHover?.(null);
        }}
        className={`property-highlight-marker relative flex flex-col items-center cursor-pointer select-none transition-all duration-200 ${
          isDimmedByOtherFocus && !isFocused
            ? 'opacity-65 scale-95'
            : 'opacity-100 scale-100'
        }`}
      >
        {/* Luminous beacon wave pulsing behind each property */}
        {isSpotlightActive && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full ${
              isFocused
                ? 'property-beacon-wave-active bg-amber-400/50 ring-2 ring-amber-400'
                : isNewLaunch
                  ? 'property-beacon-wave bg-rose-500/35 ring-1 ring-rose-400/40'
                  : isVillaOrPlot
                    ? 'property-beacon-wave bg-amber-500/35 ring-1 ring-amber-400/40'
                    : 'property-beacon-wave bg-teal-500/35 ring-1 ring-teal-400/40'
            }`}
          />
        )}

        {/* Rich preview card on hover */}
        {locallyHovered && !isSelectedInWindow && (
          <div className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-xl bg-slate-950/95 px-3 py-1.5 text-[11px] font-medium text-white shadow-2xl border border-slate-700/90 flex items-center gap-2 z-50">
            {property.coverImage && (
              <img
                src={property.coverImage}
                alt=""
                className="w-7 h-7 rounded-md object-cover border border-white/20 shrink-0"
              />
            )}
            <div className="flex flex-col text-left">
              <span className="font-semibold text-white leading-tight">{property.title}</span>
              <span className="text-[10px] text-amber-300 font-mono-nums leading-tight">
                {property.locality} · {sanitizedMetrics.priceDisplay}
              </span>
            </div>
          </div>
        )}

        <div
          className={`px-2.5 py-1 rounded-full border-2 transition-all duration-150 whitespace-nowrap flex items-center gap-1.5 ${pinSurfaceClasses}`}
        >
          <MarkerIcon className="w-3 h-3 shrink-0 opacity-95" />
          <span className="font-sans text-[12px] font-bold tracking-tight tabular-nums leading-tight">
            {showSqFt ? formattedSqFt : shortPrice}
          </span>
          {showSqFt && (
            <span className="text-[9.5px] font-semibold tracking-tight leading-none text-white/85">
              /sft
            </span>
          )}
          {(showProjectName || isFocused) && (
            <span className="max-w-[118px] truncate text-[11px] font-semibold text-white/95 border-l border-white/30 pl-1.5 leading-tight">
              {property.title}
            </span>
          )}
        </div>
        <div
          aria-hidden="true"
          className={`w-2.5 h-2.5 rotate-45 -mt-1.5 border-r-2 border-b-2 transition-colors duration-150 ${pointerStemClasses}`}
        />
      </div>
    </AdvancedMarker>
  );
};

export const PropertyMapView: React.FC<PropertyMapViewProps> = ({
  properties,
  highlightedPropertyId,
  selectedPropertyId,
  jumpTarget,
  focusTarget,
  onSelectProperty,
  onHoverProperty,
  searchAsIMove = true,
  onSearchAsIMoveChange,
  onBoundsPropertiesChange,
  className = 'w-full h-full min-h-[520px]',
  fullBleed = false,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const apiLoadingStatus = useApiLoadingStatus();
  const [mapStyleKey, setMapStyleKey] = useState<MapStyleKey>('light');
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [nearbyMenuOpen, setNearbyMenuOpen] = useState(false);

  const [activeZone, setActiveZone] = useState<MapZoneKey>('all');
  const [spotlightMode, setSpotlightMode] = useState<boolean>(true);
  const [showTransitLayer, setShowTransitLayer] = useState(true);
  const [showOrrLayer, setShowOrrLayer] = useState(true);
  const [showZonesLayer, setShowZonesLayer] = useState(true);
  const [showClusters, setShowClusters] = useState(true);
  const [onlyNewLaunches, setOnlyNewLaunches] = useState(false);
  const [pinDisplayMode, setPinDisplayMode] = useState<PinDisplayMode>('price');

  const [currentZoom, setCurrentZoom] = useState(11);
  const [inViewIds, setInViewIds] = useState<string[] | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [zoomStepSignal, setZoomStepSignal] = useState<{
    delta: number;
    ts: number;
  } | null>(null);
  const [clusterTarget, setClusterTarget] = useState<{
    lat: number;
    lng: number;
    zoom: number;
    ts: number;
  } | null>(null);

  const styleMenuRef = useRef<HTMLDivElement>(null);
  const nearbyMenuRef = useRef<HTMLDivElement>(null);

  const [activeInfo, setActiveInfo] = useState<{
    property: PropertyRecord;
    marker: google.maps.marker.AdvancedMarkerElement;
  } | null>(null);

  const activeMapStyle = useMemo(
    () =>
      MAP_STYLE_PRESETS.find((preset) => preset.key === mapStyleKey) ||
      MAP_STYLE_PRESETS[0],
    [mapStyleKey]
  );

  useEffect(() => {
    if (!styleMenuOpen && !nearbyMenuOpen) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (
        styleMenuRef.current &&
        !styleMenuRef.current.contains(ev.target as Node)
      ) {
        setStyleMenuOpen(false);
      }
      if (
        nearbyMenuRef.current &&
        !nearbyMenuRef.current.contains(ev.target as Node)
      ) {
        setNearbyMenuOpen(false);
      }
    };
    const handleEscape = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setStyleMenuOpen(false);
        setNearbyMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [styleMenuOpen, nearbyMenuOpen]);

  const baseProperties = useMemo(() => {
    if (!onlyNewLaunches) return properties;
    return properties.filter((p) => p.possessionStatus === 'New Launch');
  }, [properties, onlyNewLaunches]);

  const { zoneByPropertyId, zoneSummaries } = useMemo(
    () => classifyPropertiesByZone(baseProperties),
    [baseProperties]
  );

  // Reset activeZone to 'all' if city/filter set changes such that activeZone no longer has projects
  useEffect(() => {
    if (
      activeZone !== 'all' &&
      !zoneSummaries.some((z) => z.zone === activeZone)
    ) {
      setActiveZone('all');
    }
  }, [activeZone, zoneSummaries]);

  const zoneFilteredProperties = useMemo(() => {
    if (activeZone === 'all') return baseProperties;
    return baseProperties.filter((p) => zoneByPropertyId[p.id] === activeZone);
  }, [baseProperties, activeZone, zoneByPropertyId]);

  const rateLookup = useMemo(() => {
    const record: Record<
      string,
      { summary: PropertyRateSummary; primaryRate: number }
    > = {};
    properties.forEach((prop) => {
      const summary = getPropertyRatePerSqFt(prop);
      const primaryRate =
        Number.isFinite(summary.minRate) && summary.minRate > 0
          ? summary.minRate
          : summary.avgRate;
      record[prop.id] = { summary, primaryRate };
    });
    return record;
  }, [properties]);

  const localityClusters = useMemo(
    () => computeLocalityClusters(zoneFilteredProperties),
    [zoneFilteredProperties]
  );

  const shouldRenderClusters =
    showClusters && currentZoom < 13 && zoneFilteredProperties.length > 4;

  const { clusteredGroups, individualProperties } = useMemo(() => {
    if (!shouldRenderClusters) {
      return {
        clusteredGroups: [] as LocalityClusterItem[],
        individualProperties: zoneFilteredProperties,
      };
    }

    const groups: LocalityClusterItem[] = [];
    const singles: PropertyRecord[] = [];
    localityClusters.forEach((cluster) => {
      const hasFocused = cluster.properties.some(
        (p) =>
          p.id === highlightedPropertyId ||
          p.id === selectedPropertyId ||
          p.id === activeInfo?.property.id
      );
      if (cluster.count >= 2 && !hasFocused) {
        groups.push(cluster);
      } else {
        singles.push(...cluster.properties);
      }
    });

    return { clusteredGroups: groups, individualProperties: singles };
  }, [
    shouldRenderClusters,
    localityClusters,
    zoneFilteredProperties,
    highlightedPropertyId,
    selectedPropertyId,
    activeInfo,
  ]);

  const anyPropertyFocused = Boolean(
    highlightedPropertyId ||
      selectedPropertyId ||
      focusTarget?.propertyId ||
      activeInfo
  );

  const handleVisibleIdsChange = useCallback(
    (visibleIds: string[] | null) => {
      setInViewIds(visibleIds);
      if (searchAsIMove) {
        onBoundsPropertiesChange?.(visibleIds);
      } else if (activeZone !== 'all' || onlyNewLaunches) {
        onBoundsPropertiesChange?.(zoneFilteredProperties.map((p) => p.id));
      } else {
        onBoundsPropertiesChange?.(null);
      }
    },
    [
      searchAsIMove,
      activeZone,
      onlyNewLaunches,
      zoneFilteredProperties,
      onBoundsPropertiesChange,
    ]
  );

  // Sync parent filter state immediately if user unchecks searchAsIMove or toggles zone
  useEffect(() => {
    if (!searchAsIMove) {
      if (activeZone !== 'all' || onlyNewLaunches) {
        onBoundsPropertiesChange?.(zoneFilteredProperties.map((p) => p.id));
      } else {
        onBoundsPropertiesChange?.(null);
      }
    } else if (inViewIds !== null) {
      onBoundsPropertiesChange?.(inViewIds);
    }
  }, [
    searchAsIMove,
    activeZone,
    onlyNewLaunches,
    zoneFilteredProperties,
    inViewIds,
    onBoundsPropertiesChange,
  ]);

  const handleMarkerClick = useCallback(
    (
      property: PropertyRecord,
      marker: google.maps.marker.AdvancedMarkerElement | null
    ) => {
      if (marker) {
        setActiveInfo({ property, marker });
      }
    },
    []
  );

  const initialCenter = useMemo(() => {
    if (properties.length > 0) {
      return { lat: properties[0].lat, lng: properties[0].lng };
    }
    return DEFAULT_CENTER;
  }, [properties]);

  const activeInfoRate = useMemo(() => {
    if (!activeInfo) return null;
    return (
      rateLookup[activeInfo.property.id]?.summary ??
      getPropertyRatePerSqFt(activeInfo.property)
    );
  }, [activeInfo, rateLookup]);

  const mapStats = useMemo(() => {
    const total = zoneFilteredProperties.length;
    const visibleCount =
      inViewIds !== null ? inViewIds.length : zoneFilteredProperties.length;
    const newLaunchCount = zoneFilteredProperties.filter(
      (p) => p.possessionStatus === 'New Launch'
    ).length;

    const cities = Array.from(
      new Set(zoneFilteredProperties.map((p) => p.city).filter(Boolean))
    );
    const cityLabel = cities.length === 1 ? cities[0] : '';

    return { total, visibleCount, newLaunchCount, cityLabel };
  }, [zoneFilteredProperties, inViewIds]);

  const zoneCountMap = useMemo(() => {
    const counts: Record<string, number> = {};
    zoneSummaries.forEach((z) => {
      counts[z.zone] = z.count;
    });
    return counts;
  }, [zoneSummaries]);

  const isHyderabadContext = useMemo(() => {
    if (
      jumpTarget &&
      jumpTarget.lat >= 17.0 &&
      jumpTarget.lat <= 17.8 &&
      jumpTarget.lng >= 78.0 &&
      jumpTarget.lng <= 79.0
    ) {
      return true;
    }
    if (properties.length === 0) return true;
    return properties.some((p) => {
      const city = (p.city || '').toLowerCase();
      if (city.includes('hyderabad')) return true;
      return (
        p.lat >= 17.0 &&
        p.lat <= 17.8 &&
        p.lng >= 78.0 &&
        p.lng <= 79.0
      );
    });
  }, [properties, jumpTarget]);

  if (!apiKey) {
    return (
      <div
        className={`${className} min-h-[480px] bg-slate-100 border border-slate-200 rounded-xl flex flex-col items-center justify-center p-8 text-center`}
      >
        <MapPin className="w-8 h-8 text-slate-400 mb-3" />
        <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
          Google Maps Key Pending
        </h3>
        <p className="text-xs text-slate-600 max-w-sm">
          Enable Google Maps Platform in AI Studio Settings to render interactive property pins and neighborhood corridors.
        </p>
      </div>
    );
  }

  if (
    apiLoadingStatus === APILoadingStatus.FAILED ||
    apiLoadingStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div
        className={`${className} min-h-[480px] bg-slate-100 border border-slate-200 rounded-xl flex flex-col items-center justify-center p-8 text-center`}
      >
        <MapPin className="w-8 h-8 text-amber-600 mb-3" />
        <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
          Unable to Load Interactive Map
        </h3>
        <p className="text-xs text-slate-600 max-w-sm">
          Google Maps could not initialize right now. Please verify your network connection or Maps API key configuration and reload.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`${className} min-h-[480px] relative overflow-hidden bg-slate-100 ${
        fullBleed
          ? 'border-b border-slate-200'
          : 'rounded-xl border border-slate-200'
      }`}
    >
      {/* Top-Left Floating Zone Bar & Nearby Layers Control */}
      <div className="absolute top-3 left-3 right-16 z-10 flex flex-wrap items-center gap-2 pointer-events-none">
        <div
          className="pointer-events-auto inline-flex items-center gap-0.5 p-1 bg-white/95 backdrop-blur-sm border border-slate-200/90 rounded-full shadow-[0_4px_16px_rgba(15,23,42,0.12)] overflow-x-auto max-w-full"
          role="group"
          aria-label="Filter map by geographic zone"
        >
          <button
            type="button"
            onClick={() => setActiveZone('all')}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeZone === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
            }`}
          >
            All zones
          </button>
          {MAP_ZONE_ORDER.map((zone) => {
            const count = zoneCountMap[zone] ?? 0;
            const selected = activeZone === zone;
            return (
              <button
                key={zone}
                type="button"
                disabled={count === 0}
                onClick={() => setActiveZone(zone)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-slate-900 text-white font-semibold shadow-xs'
                    : count === 0
                      ? 'text-slate-300 cursor-not-allowed'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                {zone}
              </button>
            );
          })}
        </div>

        {isHyderabadContext && (
          <button
            type="button"
            aria-pressed={showOrrLayer}
            title={
              showOrrLayer
                ? `Hide ${HYDERABAD_ORR_META.name}`
                : `Highlight ${HYDERABAD_ORR_META.name}`
            }
            onClick={() => setShowOrrLayer((prev) => !prev)}
            className={`pointer-events-auto h-8 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(15,23,42,0.1)] transition-colors whitespace-nowrap shrink-0 ${
              showOrrLayer
                ? 'bg-orange-600 border-orange-700 text-white hover:bg-orange-700'
                : 'bg-white/95 border-slate-200 text-slate-700 hover:border-orange-500 hover:text-orange-700'
            }`}
          >
            <Route className="w-3.5 h-3.5 shrink-0" />
            <span>ORR</span>
          </button>
        )}

        {/* Spotlight Properties (Subdue Surroundings) Toggle */}
        <button
          type="button"
          aria-pressed={spotlightMode}
          title={
            spotlightMode
              ? 'Spotlight Active: Properties highlighted & surroundings subdued (Click to disable)'
              : 'Enable Spotlight: Highlight properties with beacons & subdue surroundings'
          }
          onClick={() => setSpotlightMode((prev) => !prev)}
          className={`pointer-events-auto h-8 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(15,23,42,0.1)] transition-all whitespace-nowrap shrink-0 ${
            spotlightMode
              ? 'bg-amber-500 border-amber-600 text-slate-950 shadow-amber-500/25 ring-2 ring-amber-400/40'
              : 'bg-white/95 border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <Sparkles className={`w-3.5 h-3.5 ${spotlightMode ? 'fill-slate-950' : 'text-slate-500'}`} />
          <span>{spotlightMode ? 'Spotlight ON' : 'Spotlight'}</span>
        </button>

        {/* Nearby & Map Layers Popover Trigger */}
        <div ref={nearbyMenuRef} className="relative pointer-events-auto">
          <button
            type="button"
            aria-expanded={nearbyMenuOpen}
            aria-haspopup="dialog"
            onClick={() => setNearbyMenuOpen((prev) => !prev)}
            className={`h-8 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(15,23,42,0.1)] transition-colors whitespace-nowrap shrink-0 ${
              nearbyMenuOpen || showTransitLayer || onlyNewLaunches
                ? 'bg-white/95 border-slate-200 text-slate-900 hover:border-teal-700'
                : 'bg-white/95 border-slate-200 text-slate-700 hover:border-slate-300'
            }`}
          >
            <span>Nearby</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${
                nearbyMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {nearbyMenuOpen && (
            <div
              role="dialog"
              aria-label="Map layers and marker preferences"
              className="mt-2 w-72 bg-white/98 backdrop-blur-sm border border-slate-200 rounded-xl shadow-xl p-3.5 space-y-3 text-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-semibold text-slate-900">
                  Map Layers & Display
                </span>
                <span className="text-[11px] font-mono-nums text-slate-500">
                  {zoneFilteredProperties.length} pins
                </span>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="font-semibold text-slate-900">Spotlight Properties</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={spotlightMode}
                    onChange={(e) => setSpotlightMode(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-600"
                  />
                </label>
                <p className="text-[10.5px] text-slate-500 -mt-1 pl-5.5 leading-snug">
                  Highlights properties with luminous beacons and subdues surroundings
                </p>

                {isHyderabadContext && (
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
                    <span className="inline-flex items-center gap-2">
                      <Route className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      Hyderabad ORR Corridor
                    </span>
                    <input
                      type="checkbox"
                      checked={showOrrLayer}
                      onChange={(e) => setShowOrrLayer(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-600"
                    />
                  </label>
                )}

                <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <TrainFront className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    Metro & Transit Lines
                  </span>
                  <input
                    type="checkbox"
                    checked={showTransitLayer}
                    onChange={(e) => setShowTransitLayer(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <Compass className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    Zone Summary Badges
                  </span>
                  <input
                    type="checkbox"
                    checked={showZonesLayer}
                    onChange={(e) => setShowZonesLayer(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                    Cluster Nearby Localities
                  </span>
                  <input
                    type="checkbox"
                    checked={showClusters}
                    onChange={(e) => setShowClusters(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    Only New Launches
                  </span>
                  <input
                    type="checkbox"
                    checked={onlyNewLaunches}
                    onChange={(e) => setOnlyNewLaunches(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <p className="text-[11px] font-medium text-slate-500 mb-1.5">
                  Pin Label Format
                </p>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPinDisplayMode('price')}
                    className={`py-1 rounded-md text-xs font-semibold transition-colors ${
                      pinDisplayMode === 'price'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Starting Price
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinDisplayMode('sqft')}
                    className={`py-1 rounded-md text-xs font-semibold transition-colors ${
                      pinDisplayMode === 'sqft'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ₹ / Sq.Ft.
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-teal-700 inline-block" />
                  Apartments
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-600 inline-block" />
                  Villas
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-600 inline-block" />
                  New Launch
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Vertical Map Control Stack matching reference screenshot */}
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-2">
        <div ref={styleMenuRef} className="relative">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={styleMenuOpen}
            aria-label="Select map style"
            title={`Map Style: ${activeMapStyle.label}`}
            onClick={() => setStyleMenuOpen((prev) => !prev)}
            className="w-9 h-9 rounded-xl border border-slate-200 bg-white/95 hover:border-teal-700 text-slate-700 hover:text-teal-700 flex items-center justify-center shadow-md transition-colors"
          >
            <activeMapStyle.icon className="w-4 h-4" />
          </button>

          {styleMenuOpen && (
            <div
              role="listbox"
              aria-label="Map styles"
              className="absolute right-0 top-11 w-60 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-1.5 space-y-0.5"
            >
              {MAP_STYLE_PRESETS.map((preset) => {
                const Icon = preset.icon;
                const isSelected = preset.key === activeMapStyle.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setMapStyleKey(preset.key);
                      setStyleMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-teal-50 text-teal-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Icon
                        className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                          isSelected ? 'text-teal-700' : 'text-slate-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">
                          {preset.label}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {preset.description}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          aria-pressed={showTransitLayer}
          title={showTransitLayer ? 'Hide Metro & Transit Layer' : 'Show Metro & Transit Layer'}
          aria-label="Toggle Metro and Transit Layer"
          onClick={() => setShowTransitLayer((v) => !v)}
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shadow-md transition-colors ${
            showTransitLayer
              ? 'bg-teal-700 border-teal-800 text-white'
              : 'bg-white/95 border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-700'
          }`}
        >
          <TrainFront className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-pressed={showZonesLayer}
          title={showZonesLayer ? 'Hide Zone Badges' : 'Show Zone Badges'}
          aria-label="Toggle Zone Summary Badges"
          onClick={() => setShowZonesLayer((v) => !v)}
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shadow-md transition-colors ${
            showZonesLayer
              ? 'bg-slate-900 border-slate-950 text-white'
              : 'bg-white/95 border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-700'
          }`}
        >
          <Compass className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-pressed={spotlightMode}
          title={
            spotlightMode
              ? 'Spotlight Mode Active: Surroundings subdued and properties highlighted (Click to toggle standard view)'
              : 'Enable Spotlight Mode: Highlight properties and subdue surroundings'
          }
          aria-label="Toggle property spotlight mode"
          onClick={() => setSpotlightMode((v) => !v)}
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shadow-md transition-colors ${
            spotlightMode
              ? 'bg-amber-500 border-amber-600 text-slate-950 shadow-amber-500/25 ring-2 ring-amber-400/40'
              : 'bg-white/95 border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-700'
          }`}
        >
          <Sparkles className={`w-4 h-4 ${spotlightMode ? 'fill-slate-950' : ''}`} />
        </button>

        <button
          type="button"
          title="Recenter map to fit all projects"
          aria-label="Fit all projects on map"
          onClick={() => {
            setActiveZone('all');
            setResetSignal((n) => n + 1);
          }}
          className="w-9 h-9 rounded-xl border border-slate-200 bg-white/95 hover:border-teal-700 text-slate-700 hover:text-teal-700 flex items-center justify-center shadow-md transition-colors"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom-Left "Search as I move the map" Toggle */}
      {onSearchAsIMoveChange && (
        <label className="absolute bottom-6 left-3 z-10 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/95 backdrop-blur-sm border border-slate-200 shadow-[0_4px_14px_rgba(15,23,42,0.12)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={searchAsIMove}
            onChange={(e) => onSearchAsIMoveChange(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
          />
          <span className="text-xs font-medium text-slate-800 whitespace-nowrap">
            Search as I move the map
          </span>
        </label>
      )}

      {/* Bottom-Center Dark Map Summary Status Pill */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 hidden sm:flex">
        <div className="px-4 py-1.5 rounded-full bg-slate-950/90 backdrop-blur-sm text-white text-xs font-medium shadow-lg border border-slate-800 whitespace-nowrap tabular-nums flex items-center gap-1.5">
          <span>
            {mapStats.visibleCount} of {mapStats.total}{' '}
            {mapStats.cityLabel ? `${mapStats.cityLabel} ` : ''}
            {mapStats.total === 1 ? 'project' : 'projects'} on the map
          </span>
          {spotlightMode && (
            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
              <span aria-hidden="true">·</span>
              <Sparkles className="w-3 h-3 fill-amber-400" />
              <span>Properties Highlighted · Surroundings Subdued</span>
            </span>
          )}
          {mapStats.newLaunchCount > 0 && (
            <span className="text-amber-300">
              · {mapStats.newLaunchCount}{' '}
              {mapStats.newLaunchCount === 1 ? 'new launch' : 'new launches'}
            </span>
          )}
          {showOrrLayer && isHyderabadContext && (
            <span className="inline-flex items-center gap-1.5 text-orange-300">
              <span aria-hidden="true">·</span>
              <span className="w-3 h-0.5 rounded-full bg-orange-400 inline-block" />
              <span>ORR {HYDERABAD_ORR_META.lengthKm} km</span>
            </span>
          )}
        </div>
      </div>

      {/* Bottom-Right Custom Zoom +/- Controls */}
      <div className="absolute bottom-6 right-3 z-10 flex flex-col bg-white/95 border border-slate-200 rounded-xl shadow-md overflow-hidden">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => setZoomStepSignal({ delta: 1, ts: Date.now() })}
          className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors border-b border-slate-200"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => setZoomStepSignal({ delta: -1, ts: Date.now() })}
          className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors"
        >
          <Minus className="w-4 h-4" />
        </button>
      </div>

      <div className={`absolute inset-0 w-full h-full ${spotlightMode ? 'map-spotlight-active' : ''}`}>
        {spotlightMode && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 shadow-[inset_0_0_90px_rgba(15,23,42,0.18)] z-[1]"
          />
        )}
        <GoogleMapView
          mapId="DEMO_MAP_ID"
          mapTypeId={activeMapStyle.mapTypeId}
          colorScheme={activeMapStyle.colorScheme}
          reuseMaps
          defaultCenter={initialCenter}
          defaultZoom={11}
          gestureHandling="greedy"
          disableDefaultUI={false}
          zoomControl={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%', minHeight: '480px' }}
        >
          <SubduedSurroundingsController
            enabled={spotlightMode}
            isDark={activeMapStyle.colorScheme === 'DARK'}
            mapStyleKey={activeMapStyle.key}
          />
          <TransitNetworkLayer enabled={showTransitLayer} />
          <HyderabadOrrLayer
            enabled={showOrrLayer && isHyderabadContext}
            isDarkBase={activeMapStyle.colorScheme === 'DARK'}
            zoom={currentZoom}
          />

          <MapCameraAndBoundsController
            properties={baseProperties}
            zoneProperties={zoneFilteredProperties}
            activeZone={activeZone}
            jumpTarget={jumpTarget}
            focusTarget={focusTarget}
            clusterTarget={clusterTarget}
            resetSignal={resetSignal}
            zoomStepSignal={zoomStepSignal}
            searchAsIMove={searchAsIMove}
            onZoomChange={setCurrentZoom}
            onVisibleIdsChange={handleVisibleIdsChange}
          />

          {/* Zone Aggregate Markers (only for multi-project zones at regional zoom so single property pins are never obscured) */}
          {showZonesLayer &&
            activeZone === 'all' &&
            zoneFilteredProperties.length >= 5 &&
            currentZoom <= 12 &&
            zoneSummaries
              .filter((summary) => summary.count >= 2)
              .map((summary) => (
                <ZoneSummaryMarker
                  key={summary.zone}
                  summary={summary}
                  isSelected={false}
                  onSelectZone={(zone) =>
                    setActiveZone((prev) => (prev === zone ? 'all' : zone))
                  }
                />
              ))}

          {/* Locality Cluster Markers (shown when multiple projects share a locality at city zoom) */}
          {clusteredGroups.map((cluster) => (
            <LocalityClusterMarker
              key={cluster.key}
              cluster={cluster}
              onClusterClick={(c) =>
                setClusterTarget({
                  lat: c.centroidLat,
                  lng: c.centroidLng,
                  zoom: 14,
                  ts: Date.now(),
                })
              }
            />
          ))}

          {/* Individual Project Pins */}
          {individualProperties
            .filter((property) => Number.isFinite(property.lat) && Number.isFinite(property.lng))
            .map((property) => {
          const rateEntry = rateLookup[property.id];
          return (
            <PropertyMarkerItem
              key={property.id}
              property={property}
              rateSummary={
                rateEntry?.summary ?? getPropertyRatePerSqFt(property)
              }
              primaryRate={rateEntry?.primaryRate ?? 0}
              displayMode={pinDisplayMode}
              showProjectName={currentZoom >= 13}
              isActive={
                highlightedPropertyId === property.id ||
                selectedPropertyId === property.id ||
                focusTarget?.propertyId === property.id
              }
              isSelectedInWindow={activeInfo?.property.id === property.id}
              isSpotlightActive={spotlightMode}
              isDimmedByOtherFocus={spotlightMode && anyPropertyFocused}
              onMarkerClick={handleMarkerClick}
              onHover={onHoverProperty}
            />
          );
        })}

        {activeInfo && (
          <InfoWindow
            anchor={activeInfo.marker}
            maxWidth={290}
            onCloseClick={() => setActiveInfo(null)}
          >
            <div className="p-1 font-sans text-slate-900">
              <div className="aspect-[16/9] w-full rounded-lg overflow-hidden bg-slate-100 mb-2.5">
                {activeInfo.property.coverImage ? (
                  <img
                    src={activeInfo.property.coverImage}
                    alt={activeInfo.property.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <Building2 className="w-6 h-6" />
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mb-0.5">
                {activeInfo.property.locality}, {activeInfo.property.city} ·{' '}
                {activeInfo.property.possessionStatus}
              </p>
              <h4 className="font-display text-sm font-semibold text-slate-950 mb-1.5">
                {activeInfo.property.title}
              </h4>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                {activeInfoRate && activeInfoRate.avgRate > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-mono-nums text-[11px] font-bold text-slate-900">
                    {formatCurrencyPerSqFt(
                      Number.isFinite(activeInfoRate.minRate) &&
                        activeInfoRate.minRate > 0
                        ? activeInfoRate.minRate
                        : activeInfoRate.avgRate,
                      activeInfo.property.currency
                    )}
                  </span>
                )}
                <span className="font-mono-nums text-xs font-semibold text-teal-800">
                  {getSanitizedPropertyMetrics(activeInfo.property).priceDisplay}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mb-1">
                {formatMapPropertySummary(activeInfo.property)}
              </p>
              <p className="font-mono-nums text-[11px] text-slate-600 mb-2">
                Possession:{' '}
                <span className="font-semibold text-slate-800">
                  {formatPropertyPossessionMonthYear(activeInfo.property)}
                </span>
              </p>
              {activeInfo.property.locationHighlights?.length > 0 && (
                <p className="text-[11px] text-slate-500 mb-2.5 truncate">
                  Nearby:{' '}
                  {activeInfo.property.locationHighlights
                    .slice(0, 2)
                    .map((h) => `${h.name} (${h.distance})`)
                    .join(' · ')}
                </p>
              )}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = activeInfo.property;
                    setActiveInfo(null);
                    onSelectProperty(target);
                  }}
                  className="flex-1 py-2 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  Inspect & Enquire
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <a
                  href={buildProjectWhatsAppUrl(activeInfo.property)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Contact on WhatsApp about ${activeInfo.property.title}`}
                  title={`WhatsApp about ${activeInfo.property.title}`}
                  className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              </div>
            </div>
          </InfoWindow>
        )}
        </GoogleMapView>
      </div>
    </div>
  );
};
