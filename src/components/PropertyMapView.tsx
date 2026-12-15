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
  computeLocalityClusters,
  formatCompactCurrencyShort,
  formatCurrencyPerSqFt,
  formatMarkerSqFtRate,
  formatPropertyPossessionMonthYear,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
  LocalityClusterItem,
  PropertyRateSummary,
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

interface DeoverlappedProperty {
  property: PropertyRecord;
  displayLat: number;
  displayLng: number;
}

function deoverlapPropertyPins(
  items: PropertyRecord[],
  zoom: number
): DeoverlappedProperty[] {
  const valid = items.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)
  );
  if (valid.length <= 1) {
    return valid.map((p) => ({
      property: p,
      displayLat: p.lat,
      displayLng: p.lng,
    }));
  }

  const clampedZoom = Math.max(9, Math.min(20, zoom));
  const scale = Math.pow(2, clampedZoom);
  const lngDegPerPx = 360 / (256 * scale);
  const minDxPx = 58;
  const minDyPx = 28;

  const placed: Array<{ lat: number; lng: number }> = [];
  const resolved = new Map<string, DeoverlappedProperty>();
  const sorted = [...valid].sort((a, b) => a.id.localeCompare(b.id));

  for (const prop of sorted) {
    const cosLat = Math.max(0.25, Math.cos((prop.lat * Math.PI) / 180));
    const latDegPerPx = lngDegPerPx * cosLat;

    let candidateLat = prop.lat;
    let candidateLng = prop.lng;

    const collides = (cLat: number, cLng: number) =>
      placed.some((other) => {
        const dxPx = Math.abs(cLng - other.lng) / lngDegPerPx;
        const dyPx = Math.abs(cLat - other.lat) / latDegPerPx;
        return dxPx < minDxPx && dyPx < minDyPx;
      });

    if (collides(candidateLat, candidateLng)) {
      let found = false;
      for (let ring = 1; ring <= 4 && !found; ring++) {
        const radiusPx = 24 + ring * 14;
        const steps = 8 + ring * 4;
        for (let step = 0; step < steps; step++) {
          const angle = (step / steps) * Math.PI * 2 + ring * 0.45;
          const testLat =
            prop.lat + Math.sin(angle) * radiusPx * latDegPerPx * 0.72;
          const testLng = prop.lng + Math.cos(angle) * radiusPx * lngDegPerPx;
          if (!collides(testLat, testLng)) {
            candidateLat = testLat;
            candidateLng = testLng;
            found = true;
            break;
          }
        }
      }
    }

    placed.push({ lat: candidateLat, lng: candidateLng });
    resolved.set(prop.id, {
      property: prop,
      displayLat: candidateLat,
      displayLng: candidateLng,
    });
  }

  return valid.map((p) => resolved.get(p.id)!);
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
  visibleProperties: PropertyRecord[];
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
  visibleProperties,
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
  const propertiesRef = useRef(visibleProperties);
  propertiesRef.current = visibleProperties;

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
    const targetList = visibleProperties.length > 0 ? visibleProperties : properties;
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
      map.fitBounds(bounds, { top: 48, right: 44, bottom: 40, left: 32 });
    }
  }, [map, visibleProperties, properties, resetSignal, jumpTarget]);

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
  }, [map, searchAsIMove, visibleProperties, onZoomChange, onVisibleIdsChange]);

  return null;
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
  displayLat: number;
  displayLng: number;
  rateSummary: PropertyRateSummary;
  primaryRate: number;
  displayMode: PinDisplayMode;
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
  displayLat,
  displayLng,
  rateSummary,
  primaryRate,
  displayMode,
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
    ? 'bg-slate-950 text-white border-amber-400 scale-110 ring-2 ring-amber-400/55 shadow-[0_8px_24px_rgba(15,23,42,0.55)]'
    : isNewLaunch
      ? 'bg-rose-600 text-white border-white ring-1 ring-rose-400/50 shadow-[0_4px_14px_rgba(225,29,72,0.42)] hover:bg-rose-700 hover:scale-105'
      : isVillaOrPlot
        ? 'bg-amber-600 text-white border-white ring-1 ring-amber-400/50 shadow-[0_4px_14px_rgba(217,119,6,0.4)] hover:bg-amber-700 hover:scale-105'
        : 'bg-teal-700 text-white border-white ring-1 ring-teal-400/50 shadow-[0_4px_14px_rgba(15,118,110,0.42)] hover:bg-teal-800 hover:scale-105';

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
      position={{ lat: displayLat, lng: displayLng }}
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
        className={`property-highlight-marker relative flex flex-col items-center cursor-pointer select-none transition-all duration-150 ${
          isDimmedByOtherFocus && !isFocused
            ? 'opacity-65 scale-95'
            : 'opacity-100 scale-100'
        }`}
      >
        {/* Subtle luminous beacon wave behind each property */}
        {isSpotlightActive && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full ${
              isFocused
                ? 'property-beacon-wave-active bg-amber-400/45 ring-2 ring-amber-400'
                : isNewLaunch
                  ? 'property-beacon-wave bg-rose-500/30 ring-1 ring-rose-400/35'
                  : isVillaOrPlot
                    ? 'property-beacon-wave bg-amber-500/30 ring-1 ring-amber-400/35'
                    : 'property-beacon-wave bg-teal-500/30 ring-1 ring-teal-400/35'
            }`}
          />
        )}

        {/* Single rich preview card on hover or list-card highlight */}
        {isFocused && !isSelectedInWindow && (
          <div className="pointer-events-none absolute bottom-full mb-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-xl bg-slate-950 px-2.5 py-1.5 text-[11px] font-medium text-white shadow-2xl border border-slate-700 flex items-center gap-2 z-50">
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
          className={`px-2 py-0.5 rounded-full border-[1.5px] transition-all duration-150 whitespace-nowrap flex items-center gap-1 ${pinSurfaceClasses}`}
        >
          <MarkerIcon className="w-2.5 h-2.5 shrink-0 opacity-95" />
          <span className="font-sans text-[11px] font-bold tracking-tight tabular-nums leading-tight">
            {showSqFt ? formattedSqFt : shortPrice}
          </span>
          {showSqFt && (
            <span className="text-[9px] font-semibold tracking-tight leading-none text-white/85">
              /sft
            </span>
          )}
        </div>
        <div
          aria-hidden="true"
          className={`w-2 h-2 rotate-45 -mt-1 border-r-[1.5px] border-b-[1.5px] transition-colors duration-150 ${pointerStemClasses}`}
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

  const [spotlightMode, setSpotlightMode] = useState<boolean>(true);
  const [showTransitLayer, setShowTransitLayer] = useState(true);
  const [showOrrLayer, setShowOrrLayer] = useState(true);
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
    () => computeLocalityClusters(baseProperties),
    [baseProperties]
  );

  const shouldRenderClusters =
    showClusters && currentZoom < 13 && baseProperties.length > 4;

  const { clusteredGroups, individualProperties } = useMemo(() => {
    if (!shouldRenderClusters) {
      return {
        clusteredGroups: [] as LocalityClusterItem[],
        individualProperties: baseProperties,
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
    baseProperties,
    highlightedPropertyId,
    selectedPropertyId,
    activeInfo,
  ]);

  const positionedProperties = useMemo(
    () => deoverlapPropertyPins(individualProperties, currentZoom),
    [individualProperties, currentZoom]
  );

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
      } else if (onlyNewLaunches) {
        onBoundsPropertiesChange?.(baseProperties.map((p) => p.id));
      } else {
        onBoundsPropertiesChange?.(null);
      }
    },
    [
      searchAsIMove,
      onlyNewLaunches,
      baseProperties,
      onBoundsPropertiesChange,
    ]
  );

  // Sync parent filter state immediately if user toggles searchAsIMove or new launches
  useEffect(() => {
    if (!searchAsIMove) {
      if (onlyNewLaunches) {
        onBoundsPropertiesChange?.(baseProperties.map((p) => p.id));
      } else {
        onBoundsPropertiesChange?.(null);
      }
    } else if (inViewIds !== null) {
      onBoundsPropertiesChange?.(inViewIds);
    }
  }, [
    searchAsIMove,
    onlyNewLaunches,
    baseProperties,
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
    const total = baseProperties.length;
    const visibleCount =
      inViewIds !== null ? inViewIds.length : baseProperties.length;

    return { total, visibleCount };
  }, [baseProperties, inViewIds]);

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
      {/* Compact Top-Left Map Controls — kept minimal so the map canvas stays unobstructed */}
      <div className="absolute top-2.5 left-2.5 right-14 z-10 flex items-center gap-1.5 pointer-events-none">
        <div ref={nearbyMenuRef} className="relative pointer-events-auto">
          <button
            type="button"
            aria-expanded={nearbyMenuOpen}
            aria-haspopup="dialog"
            onClick={() => setNearbyMenuOpen((prev) => !prev)}
            className="h-8 px-2.5 rounded-lg border border-slate-200/90 bg-white/95 backdrop-blur-sm text-xs font-semibold text-slate-900 hover:border-teal-700 inline-flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>Layers</span>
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
              className="mt-1.5 w-68 bg-white/98 backdrop-blur-sm border border-slate-200 rounded-xl shadow-xl p-3 space-y-2.5 text-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-semibold text-slate-900">
                  Map Layers & Pins
                </span>
                <span className="text-[11px] font-mono-nums text-slate-500">
                  {baseProperties.length} pins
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
            className={`pointer-events-auto h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 shadow-sm transition-colors whitespace-nowrap shrink-0 ${
              showOrrLayer
                ? 'bg-orange-600 border-orange-700 text-white hover:bg-orange-700'
                : 'bg-white/95 border-slate-200 text-slate-700 hover:border-orange-500 hover:text-orange-700'
            }`}
          >
            <Route className="w-3.5 h-3.5 shrink-0" />
            <span>ORR</span>
          </button>
        )}

        <span className="pointer-events-none h-8 px-2.5 rounded-lg bg-slate-900/85 backdrop-blur-sm text-white text-[11px] font-medium tabular-nums inline-flex items-center whitespace-nowrap shrink-0 shadow-sm">
          {mapStats.visibleCount}/{mapStats.total} shown
        </span>
      </div>

      {/* Compact Top-Right Vertical Map Control Stack */}
      <div className="absolute top-2.5 right-2.5 z-10 flex flex-col items-end gap-1.5">
        <div ref={styleMenuRef} className="relative">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={styleMenuOpen}
            aria-label="Select map style"
            title={`Map Style: ${activeMapStyle.label}`}
            onClick={() => setStyleMenuOpen((prev) => !prev)}
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white/95 hover:border-teal-700 text-slate-700 hover:text-teal-700 flex items-center justify-center shadow-sm transition-colors"
          >
            <activeMapStyle.icon className="w-4 h-4" />
          </button>

          {styleMenuOpen && (
            <div
              role="listbox"
              aria-label="Map styles"
              className="absolute right-0 top-10 w-60 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-1.5 space-y-0.5"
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
          aria-pressed={spotlightMode}
          title={
            spotlightMode
              ? 'Spotlight Active: Surroundings subdued and properties highlighted'
              : 'Enable Spotlight: Highlight properties and subdue surroundings'
          }
          aria-label="Toggle property spotlight mode"
          onClick={() => setSpotlightMode((v) => !v)}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center shadow-sm transition-colors ${
            spotlightMode
              ? 'bg-amber-500 border-amber-600 text-slate-950'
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
            setResetSignal((n) => n + 1);
          }}
          className="w-8 h-8 rounded-lg border border-slate-200 bg-white/95 hover:border-teal-700 text-slate-700 hover:text-teal-700 flex items-center justify-center shadow-sm transition-colors"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Bottom-Left "Search as I move" Toggle */}
      {onSearchAsIMoveChange && (
        <label className="absolute bottom-3 left-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/95 backdrop-blur-sm border border-slate-200 shadow-sm cursor-pointer select-none">
          <input
            type="checkbox"
            checked={searchAsIMove}
            onChange={(e) => onSearchAsIMoveChange(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
          />
          <span className="text-[11px] font-medium text-slate-800 whitespace-nowrap">
            Search as I move
          </span>
        </label>
      )}

      {/* Compact Bottom-Right Zoom +/- Controls */}
      <div className="absolute bottom-3 right-2.5 z-10 flex flex-col bg-white/95 border border-slate-200 rounded-lg shadow-sm overflow-hidden">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => setZoomStepSignal({ delta: 1, ts: Date.now() })}
          className="w-8 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors border-b border-slate-200"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => setZoomStepSignal({ delta: -1, ts: Date.now() })}
          className="w-8 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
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
          clickableIcons={false}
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
            visibleProperties={baseProperties}
            jumpTarget={jumpTarget}
            focusTarget={focusTarget}
            clusterTarget={clusterTarget}
            resetSignal={resetSignal}
            zoomStepSignal={zoomStepSignal}
            searchAsIMove={searchAsIMove}
            onZoomChange={setCurrentZoom}
            onVisibleIdsChange={handleVisibleIdsChange}
          />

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

          {/* Individual Project Pins (compact + de-overlapped so pins don't cover neighboring property places) */}
          {positionedProperties.map(({ property, displayLat, displayLng }) => {
          const rateEntry = rateLookup[property.id];
          return (
            <PropertyMarkerItem
              key={property.id}
              property={property}
              displayLat={displayLat}
              displayLng={displayLng}
              rateSummary={
                rateEntry?.summary ?? getPropertyRatePerSqFt(property)
              }
              primaryRate={rateEntry?.primaryRate ?? 0}
              displayMode={pinDisplayMode}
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
              <button
                type="button"
                onClick={() => {
                  const target = activeInfo.property;
                  setActiveInfo(null);
                  onSelectProperty(target);
                }}
                aria-label={`Open full details for ${activeInfo.property.title}`}
                className="w-full text-left group cursor-pointer focus:outline-none"
              >
                <div className="aspect-[16/9] w-full rounded-lg overflow-hidden bg-slate-100 mb-2.5">
                  {activeInfo.property.coverImage ? (
                    <img
                      src={activeInfo.property.coverImage}
                      alt={activeInfo.property.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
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
                <h4 className="font-display text-base font-semibold text-slate-950 group-hover:text-teal-800 transition-colors mb-1">
                  {activeInfo.property.title}
                </h4>
                <div className="flex flex-wrap items-baseline gap-2 mb-1.5">
                  <span className="font-mono-nums text-sm font-bold text-teal-900">
                    {getSanitizedPropertyMetrics(activeInfo.property).priceDisplay}
                  </span>
                  {activeInfoRate && activeInfoRate.avgRate > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 text-xs">
                        ·
                      </span>
                      <span className="font-mono-nums text-[11px] font-medium text-slate-600">
                        {formatCurrencyPerSqFt(
                          Number.isFinite(activeInfoRate.minRate) &&
                            activeInfoRate.minRate > 0
                            ? activeInfoRate.minRate
                            : activeInfoRate.avgRate,
                          activeInfo.property.currency
                        )}
                      </span>
                    </>
                  )}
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
              </button>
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
