import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMapView,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Landmark,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquareText,
  PhoneCall,
  Share2,
  ShieldCheck,
  Sparkles,
  View,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCleanElevationImage } from '../hooks/useCleanElevationImage';
import {
  fetchPropertyMedia,
  fetchPropertyUnits,
  submitInquiry,
  updatePropertyFlatConfigs,
} from '../services/propertyService';
import {
  FlatConfig,
  FloorPlanLayoutAnalysis,
  PROJECT_MICROSITE_THEMES,
  ProjectMicrositeTheme,
  PropertyMediaItem,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
} from '../types/property';
import { resolveCategorizedAmenities } from '../utils/amenitiesAndSpecs';
import {
  isBlankOrContactTitle,
  sanitizeDisplayMediaTitle,
} from '../utils/brochureSections';
import { formatCurrencyExact } from '../utils/costSheetGenerator';
import {
  CarpetAreaCalculationResult,
  collectFloorPlanImagesForConfig,
  detectDrawingRoomsWithCache,
  getCachedCarpetAreaResult,
  resolveEffectiveCarpetAreaSqFt,
} from '../utils/carpetAreaCalculator';
import { resolveExactFloorPlanForConfig } from '../utils/floorPlanGrouping';
import {
  buildProjectWhatsAppUrl,
  formatCurrencyPerSqFt,
  formatPropertyPossessionMonthYear,
  formatPropertyScaleParts,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { getCanonicalMicrositeUrl } from '../utils/seoManager';
import {
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  slugifyEntity,
} from '../data/portalTaxonomy';
import {
  getCanonicalLocalityPath,
  slugifyLocality,
} from '../data/localityGuides';
import {
  buildDescriptivePropertyImageAlt,
  getCanonicalProjectPath,
} from '../utils/seoMeta';
import { resolve3DWalkthroughEmbed, resolveVideoEmbed } from '../utils/virtualTourEmbed';
import {
  AreaDisplayUnit,
  generateUnitFloorPlanLayout,
} from '../utils/floorPlanLayout';
import { FloorPlanAiAnalysisPanel } from './FloorPlanAiAnalysisPanel';
import { FloorPlan3DCanvas } from './FloorPlan3DCanvas';
import {
  ExactDrawingInteractiveOverlay,
  FloorPlanShowcaseModal,
  FloorPlanViewMode,
} from './FloorPlanShowcaseModal';
import { buildPropertyUnitInventory } from '../utils/unitInventory';
import { GroupBuyWidget } from './GroupBuyWidget';
import { MortgageCalculator } from './MortgageCalculator';
import { ProjectAiChatbotWidget } from './ProjectAiChatbotWidget';
import { ResalePropertiesSection } from './ResalePropertiesSection';
import { VirtualTour360Viewer } from './VirtualTour360Viewer';

interface ProjectMicrositeViewProps {
  property: PropertyRecord;
  allProperties?: PropertyRecord[];
  onExit: () => void;
  onOpenPortalDetails?: () => void;
  onSelectPeerProperty?: (property: PropertyRecord) => void;
  onOpenCity?: (cityName: string) => void;
  onOpenLocality?: (localityName: string) => void;
  onOpenCategory?: (category: string) => void;
  onOpenDeveloper?: (developerName: string) => void;
  allowThemePreview?: boolean;
}

interface MicrositePalette {
  pageBg: string;
  pageText: string;
  mutedText: string;
  surfaceBg: string;
  altSurfaceBg: string;
  border: string;
  accentBg: string;
  accentBgHover: string;
  accentText: string;
  accentContrastText: string;
  navBg: string;
  contrastBandBg: string;
  contrastBandText: string;
  contrastBandMuted: string;
  contrastBandBorder: string;
  inputBg: string;
  inputBorder: string;
  isDark: boolean;
}

const THEME_PALETTES: Record<ProjectMicrositeTheme, MicrositePalette> = {
  obsidian_gold: {
    pageBg: 'bg-[#0C0D10]',
    pageText: 'text-[#F5F2EB]',
    mutedText: 'text-[#A6A095]',
    surfaceBg: 'bg-[#14161B]',
    altSurfaceBg: 'bg-[#1A1D24]',
    border: 'border-[#272622]',
    accentBg: 'bg-[#C9A461]',
    accentBgHover: 'hover:bg-[#D8B574]',
    accentText: 'text-[#D6B472]',
    accentContrastText: 'text-[#0C0D10]',
    navBg: 'bg-[#0C0D10]/90',
    contrastBandBg: 'bg-[#14161B]',
    contrastBandText: 'text-[#F5F2EB]',
    contrastBandMuted: 'text-[#A6A095]',
    contrastBandBorder: 'border-[#272622]',
    inputBg: 'bg-[#0C0D10]',
    inputBorder: 'border-[#31302B]',
    isDark: true,
  },
  travertine_forest: {
    pageBg: 'bg-[#F5F1E9]',
    pageText: 'text-[#16211D]',
    mutedText: 'text-[#5A635E]',
    surfaceBg: 'bg-[#FFFFFF]',
    altSurfaceBg: 'bg-[#ECE6DA]',
    border: 'border-[#DFD7C8]',
    accentBg: 'bg-[#0F3D32]',
    accentBgHover: 'hover:bg-[#0B2D25]',
    accentText: 'text-[#0F3D32]',
    accentContrastText: 'text-[#F9F6F0]',
    navBg: 'bg-[#F5F1E9]/92',
    contrastBandBg: 'bg-[#0F2922]',
    contrastBandText: 'text-[#F6F2EA]',
    contrastBandMuted: 'text-[#B5C4BE]',
    contrastBandBorder: 'border-[#204238]',
    inputBg: 'bg-[#FAF8F4]',
    inputBorder: 'border-[#D5CCB9]',
    isDark: false,
  },
  ivory_slate: {
    pageBg: 'bg-[#FAFAFA]',
    pageText: 'text-[#0F172A]',
    mutedText: 'text-[#526071]',
    surfaceBg: 'bg-[#FFFFFF]',
    altSurfaceBg: 'bg-[#F1F5F9]',
    border: 'border-slate-200',
    accentBg: 'bg-[#0F2942]',
    accentBgHover: 'hover:bg-[#163B5E]',
    accentText: 'text-[#165178]',
    accentContrastText: 'text-white',
    navBg: 'bg-white/92',
    contrastBandBg: 'bg-[#0B1724]',
    contrastBandText: 'text-white',
    contrastBandMuted: 'text-slate-300',
    contrastBandBorder: 'border-slate-800',
    inputBg: 'bg-white',
    inputBorder: 'border-slate-300',
    isDark: false,
  },
};

const SERIF_HEADING_STYLE: React.CSSProperties = {
  fontFamily: "'Cormorant Garamond', Georgia, serif",
};

type GalleryFilter = 'all' | 'elevation' | 'layout' | 'floor_plan';
type FloorLevelTab = 'Ground Floor' | 'First Floor' | 'Second Floor';

export const ProjectMicrositeView: React.FC<ProjectMicrositeViewProps> = ({
  property,
  allProperties = [],
  onExit,
  onOpenPortalDetails,
  onSelectPeerProperty,
  onOpenCity,
  onOpenLocality,
  onOpenCategory,
  onOpenDeveloper,
  allowThemePreview = false,
}) => {
  const { user, isAdmin, signInWithGoogle } = useAuth();
  const microsite = property.microsite;

  const citySlug = useMemo(
    () => slugifyEntity(property.city || 'Hyderabad'),
    [property.city]
  );
  const localitySlug = useMemo(
    () => slugifyLocality(property.locality || property.city || 'location'),
    [property.locality, property.city]
  );
  const categorySlug = useMemo(
    () => slugifyEntity(property.propertyType || 'Apartments'),
    [property.propertyType]
  );
  const developerSlug = useMemo(
    () => slugifyEntity(property.developer || ''),
    [property.developer]
  );

  const peerProperties = useMemo(() => {
    if (!allProperties || allProperties.length === 0) return [];
    const normCity = (property.city || '').toLowerCase().trim();
    const normLoc = (property.locality || '').toLowerCase().trim();
    return allProperties
      .filter((p) => {
        if (p.id === property.id) return false;
        if (p.publishStatus === 'draft') return false;
        const pCity = (p.city || '').toLowerCase().trim();
        const pLoc = (p.locality || '').toLowerCase().trim();
        return pLoc === normLoc || pCity === normCity;
      })
      .slice(0, 3);
  }, [allProperties, property.id, property.city, property.locality]);

  const [activeTheme, setActiveTheme] = useState<ProjectMicrositeTheme>(
    microsite?.theme || 'obsidian_gold'
  );

  useEffect(() => {
    setActiveTheme(microsite?.theme || 'obsidian_gold');
  }, [property.id, microsite?.theme]);

  const palette = THEME_PALETTES[activeTheme];
  const [media, setMedia] = useState<PropertyMediaItem[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(true);
  const [liveUnits, setLiveUnits] = useState<Array<Partial<PropertyUnitItem>>>([]);
  const [liveFlatConfigs, setLiveFlatConfigs] = useState<FlatConfig[]>(
    property.flatConfigs || []
  );

  useEffect(() => {
    setLiveFlatConfigs(property.flatConfigs || []);
  }, [property.id, property.flatConfigs]);

  const [selectedConfigId, setSelectedConfigId] = useState<string>(
    property.flatConfigs[0]?.id || ''
  );
  const [selectedFloorLevel, setSelectedFloorLevel] =
    useState<FloorLevelTab>('Ground Floor');
  const [galleryFilter, setGalleryFilter] = useState<GalleryFilter>('all');
  const [lightboxState, setLightboxState] = useState<{
    index: number;
    items: Array<{ url: string; title: string; subtitle?: string }>;
  } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [shareCopied, setShareCopied] = useState(false);
  const [isProjectChatOpen, setIsProjectChatOpen] = useState(false);
  const [micrositePlanMode, setMicrositePlanMode] =
    useState<FloorPlanViewMode>('3d');
  const [micrositeDisplayUnit, setMicrositeDisplayUnit] =
    useState<AreaDisplayUnit>('sqft');
  const [micrositeSelectedRoomId, setMicrositeSelectedRoomId] = useState<
    string | null
  >(null);
  const [micrositeHoveredRoomId, setMicrositeHoveredRoomId] = useState<
    string | null
  >(null);
  const [micrositeStudioOpen, setMicrositeStudioOpen] = useState(false);
  const [micrositeScannedByPlanKey, setMicrositeScannedByPlanKey] = useState<
    Record<string, CarpetAreaCalculationResult>
  >({});
  const [isScanningMicrositeDrawing, setIsScanningMicrositeDrawing] =
    useState(false);
  const [micrositeScanError, setMicrositeScanError] = useState<string | null>(
    null
  );
  const micrositeScanAttemptedRef = useRef<Set<string>>(new Set());

  // Private viewing inquiry state
  const [visitorName, setVisitorName] = useState(user?.displayName || '');
  const [visitorEmail, setVisitorEmail] = useState(user?.email || '');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [preferredConfig, setPreferredConfig] = useState(
    property.flatConfigs[0]?.label || property.bhkOptions[0] || ''
  );
  const [visitMode, setVisitMode] = useState<'site_visit' | 'private_virtual'>(
    'site_visit'
  );
  const [preferredDate, setPreferredDate] = useState('');
  const [visitorNotes, setVisitorNotes] = useState('');
  const [submittingInquiry, setSubmittingInquiry] = useState(false);
  const [inquiryFeedback, setInquiryFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const viewingSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setSelectedConfigId(property.flatConfigs[0]?.id || '');
    setPreferredConfig(
      property.flatConfigs[0]?.label || property.bhkOptions[0] || ''
    );
    setInquiryFeedback(null);
  }, [property.id]);

  useEffect(() => {
    if (user) {
      setVisitorName((prev) => prev || user.displayName || '');
      setVisitorEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    setLoadingMedia(true);
    Promise.all([
      fetchPropertyMedia(property.id, false).catch(() => []),
      fetchPropertyUnits(property.id, false).catch(() => []),
    ])
      .then(([mediaItems, unitItems]) => {
        if (!active) return;
        setMedia(mediaItems);
        setLiveUnits(unitItems);
        setLoadingMedia(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadingMedia(false);
      });
    return () => {
      active = false;
    };
  }, [property.id]);

  const cleanCoverImage = useCleanElevationImage(property.coverImage, {
    targetAspect: 16 / 9,
  });

  const displayMetrics = useMemo(
    () => getSanitizedPropertyMetrics(property, liveUnits),
    [property, liveUnits]
  );
  const rateSummary = useMemo(() => getPropertyRatePerSqFt(property), [property]);
  const scaleParts = useMemo(() => formatPropertyScaleParts(property), [property]);
  const possessionLabel = useMemo(
    () => formatPropertyPossessionMonthYear(property),
    [property]
  );
  const categorizedAmenities = useMemo(
    () => resolveCategorizedAmenities(property),
    [property]
  );
  const activePaymentPlans = useMemo(
    () => sanitizePaymentPlansList(property.paymentPlans, ['Flexible']),
    [property.paymentPlans]
  );

  const visibleMedia = useMemo(
    () =>
      media.filter(
        (m) => Boolean(m.imageUrl) && !isBlankOrContactTitle(m.title || '')
      ),
    [media]
  );

  const elevationGallery = useMemo(
    () => visibleMedia.filter((m) => m.category === 'elevation'),
    [visibleMedia]
  );
  const layoutGallery = useMemo(
    () => visibleMedia.filter((m) => m.category === 'layout'),
    [visibleMedia]
  );
  const floorPlanMedia = useMemo(
    () => visibleMedia.filter((m) => m.category === 'floor_plan'),
    [visibleMedia]
  );

  const allCuratedPhotos = useMemo(() => {
    const out: Array<{
      url: string;
      title: string;
      category: 'elevation' | 'layout' | 'floor_plan';
      subtitle?: string;
    }> = [];
    const seen = new Set<string>();

    if (cleanCoverImage) {
      seen.add(cleanCoverImage);
      out.push({
        url: cleanCoverImage,
        title: `${property.title} Architectural Perspective`,
        category: 'elevation',
        subtitle: `${property.locality}, ${property.city}`,
      });
    }

    for (const item of visibleMedia) {
      if (seen.has(item.imageUrl)) continue;
      seen.add(item.imageUrl);
      out.push({
        url: item.imageUrl,
        title: sanitizeDisplayMediaTitle(item),
        category: item.category,
        subtitle: item.flatConfigLabel || item.floorLevel || undefined,
      });
    }
    return out;
  }, [cleanCoverImage, visibleMedia, property.title, property.locality, property.city]);

  const filteredGallery = useMemo(() => {
    if (galleryFilter === 'all') return allCuratedPhotos;
    return allCuratedPhotos.filter((item) => item.category === galleryFilter);
  }, [allCuratedPhotos, galleryFilter]);

  const secondaryFeatureImage = useMemo(() => {
    return (
      elevationGallery[0]?.imageUrl ||
      layoutGallery[0]?.imageUrl ||
      allCuratedPhotos[1]?.url ||
      cleanCoverImage
    );
  }, [elevationGallery, layoutGallery, allCuratedPhotos, cleanCoverImage]);

  const selectedConfig: FlatConfig | undefined = useMemo(
    () =>
      liveFlatConfigs.find((c) => c.id === selectedConfigId) ||
      liveFlatConfigs[0],
    [liveFlatConfigs, selectedConfigId]
  );

  const unitCountsByConfigId = useMemo(() => {
    const map = new Map<string, { total: number; available: number }>();
    for (const u of liveUnits) {
      const cfgKey = u.configId || u.configLabel || '';
      if (!cfgKey) continue;
      const entry = map.get(cfgKey) || { total: 0, available: 0 };
      entry.total += 1;
      if (u.status === 'available') entry.available += 1;
      map.set(cfgKey, entry);
    }
    return map;
  }, [liveUnits]);

  const resaleInventoryUnits = useMemo(() => {
    const inv = buildPropertyUnitInventory(property, liveUnits);
    return inv.units.filter((u) => u.sellerType === 'Resale' && u.status !== 'sold');
  }, [property, liveUnits]);

  const peerResaleListings = useMemo(() => {
    if (!allProperties || allProperties.length === 0) return [];
    const normalizeProjectName = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/\bresale\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const baseTitle = normalizeProjectName(property.title || '');
    const baseDev = (property.developer || '').toLowerCase().trim();
    const baseLoc = (property.locality || '').toLowerCase().trim();

    return allProperties.filter((p) => {
      if (p.id === property.id || p.publishStatus === 'draft') return false;
      const isResale =
        p.listingType === 'resale' || /\bresale\b/i.test(p.title || '');
      if (!isResale) return false;
      const pTitle = normalizeProjectName(p.title || '');
      const titleMatch =
        Boolean(baseTitle) &&
        Boolean(pTitle) &&
        (pTitle === baseTitle ||
          (baseTitle.length >= 5 &&
            (pTitle.includes(baseTitle) || baseTitle.includes(pTitle))));
      const sameProjectContext =
        Boolean(baseDev) &&
        Boolean(baseLoc) &&
        (p.developer || '').toLowerCase().trim() === baseDev &&
        (p.locality || '').toLowerCase().trim() === baseLoc;
      return titleMatch || sameProjectContext;
    });
  }, [allProperties, property.id, property.title, property.developer, property.locality]);

  const isVilla = property.propertyType === 'Villa';
  const resolvedFloorPlanUrl = useMemo(() => {
    if (!selectedConfig) return null;
    if (isVilla) {
      if (selectedFloorLevel === 'Ground Floor' && selectedConfig.groundFloorPlanUrl) {
        return selectedConfig.groundFloorPlanUrl;
      }
      if (selectedFloorLevel === 'First Floor' && selectedConfig.firstFloorPlanUrl) {
        return selectedConfig.firstFloorPlanUrl;
      }
      if (selectedFloorLevel === 'Second Floor' && selectedConfig.secondFloorPlanUrl) {
        return selectedConfig.secondFloorPlanUrl;
      }
    }
    return resolveExactFloorPlanForConfig({
      config: selectedConfig,
      floorPlanMedia,
      propertyType: property.propertyType,
      selectedFloorLevel,
      totalConfigsCount: property.flatConfigs.length,
    });
  }, [
    selectedConfig,
    isVilla,
    selectedFloorLevel,
    floorPlanMedia,
    property.propertyType,
    property.flatConfigs.length,
  ]);

  const hasVillaLevels = Boolean(
    isVilla &&
      selectedConfig &&
      (selectedConfig.groundFloorPlanUrl ||
        selectedConfig.firstFloorPlanUrl ||
        selectedConfig.secondFloorPlanUrl)
  );

  const micrositePlanKey =
    selectedConfig && resolvedFloorPlanUrl
      ? `${selectedConfig.id}::${resolvedFloorPlanUrl}`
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
      (micrositePlanKey ? micrositeScannedByPlanKey[micrositePlanKey] : undefined) ||
      (resolvedFloorPlanUrl
        ? getCachedCarpetAreaResult(resolvedFloorPlanUrl, selectedConfig.label)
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
  }, [
    selectedConfig,
    micrositePlanKey,
    micrositeScannedByPlanKey,
    resolvedFloorPlanUrl,
  ]);

  const micrositeBlueprint = useMemo(() => {
    if (!effectiveSelectedConfig) return null;
    return generateUnitFloorPlanLayout(
      effectiveSelectedConfig,
      property.propertyType,
      isVilla ? selectedFloorLevel : undefined
    );
  }, [effectiveSelectedConfig, property.propertyType, isVilla, selectedFloorLevel]);

  const micrositeHasBounds = useMemo(
    () =>
      Boolean(
        micrositeBlueprint?.rooms.some(
          (r) =>
            Boolean(r.imageBounds) &&
            r.imageBounds!.xMax > r.imageBounds!.xMin &&
            r.imageBounds!.yMax > r.imageBounds!.yMin
        )
      ),
    [micrositeBlueprint]
  );

  const handleScanMicrositeDrawing = async (forceRefresh = false) => {
    if (
      !selectedConfig ||
      !resolvedFloorPlanUrl ||
      property.propertyType === 'Plot'
    ) {
      return;
    }
    const cfgUrls = collectFloorPlanImagesForConfig(
      selectedConfig,
      floorPlanMedia,
      property.propertyType
    );
    const urls = [
      resolvedFloorPlanUrl,
      ...cfgUrls.filter((u) => u !== resolvedFloorPlanUrl),
    ].slice(0, 4);

    const key = `${selectedConfig.id}::${resolvedFloorPlanUrl}`;
    setIsScanningMicrositeDrawing(true);
    setMicrositeScanError(null);
    try {
      const result = await detectDrawingRoomsWithCache({
        imageUrls: urls,
        unitLabel: selectedConfig.label,
        bhk: selectedConfig.bhk,
        superBuiltUpSqFt: selectedConfig.superBuiltUpSqFt,
        propertyType: property.propertyType,
        forceRefresh,
      });
      setMicrositeScannedByPlanKey((prev) => ({ ...prev, [key]: result }));
      if (result.rooms?.length) {
        const nextConfigs = liveFlatConfigs.map((cfg) =>
          cfg.id === selectedConfig.id
            ? {
                ...cfg,
                carpetAreaSqFt:
                  result.carpetAreaSqFt > 0
                    ? result.carpetAreaSqFt
                    : cfg.carpetAreaSqFt,
                carpetAreaRooms: result.rooms,
                carpetAreaSource: result.source,
              }
            : cfg
        );
        setLiveFlatConfigs(nextConfigs);
        if (isAdmin && user) {
          await updatePropertyFlatConfigs(property.id, nextConfigs).catch(
            () => {}
          );
        }
      }
    } catch (err) {
      setMicrositeScanError(
        err instanceof Error
          ? err.message
          : 'Unable to detect room highlights on this drawing.'
      );
    } finally {
      setIsScanningMicrositeDrawing(false);
    }
  };

  useEffect(() => {
    setMicrositeSelectedRoomId(null);
    setMicrositeHoveredRoomId(null);
    setMicrositeScanError(null);
    if (micrositePlanMode === 'brochure' && !resolvedFloorPlanUrl) {
      setMicrositePlanMode('3d');
    }
  }, [selectedConfig?.id, selectedFloorLevel, micrositePlanMode, resolvedFloorPlanUrl]);

  useEffect(() => {
    if (
      !resolvedFloorPlanUrl ||
      !selectedConfig ||
      property.propertyType === 'Plot' ||
      micrositeHasBounds
    ) {
      return;
    }
    const key = `${selectedConfig.id}::${resolvedFloorPlanUrl}`;
    if (micrositeScanAttemptedRef.current.has(key)) return;
    micrositeScanAttemptedRef.current.add(key);
    void handleScanMicrositeDrawing(false);
  }, [
    resolvedFloorPlanUrl,
    selectedConfig?.id,
    property.propertyType,
    micrositeHasBounds,
  ]);

  const areaRangeDisplay = useMemo(() => {
    if (property.propertyType === 'Plot') {
      const sqYds = (property.flatConfigs || [])
        .map((c) => Number(c.plotSizeSqYards))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (sqYds.length > 0) {
        const minYd = Math.min(...sqYds);
        const maxYd = Math.max(...sqYds);
        return minYd === maxYd
          ? `${minYd.toLocaleString('en-IN')} Sq.Yds`
          : `${minYd.toLocaleString('en-IN')} – ${maxYd.toLocaleString('en-IN')} Sq.Yds`;
      }
    }
    if (displayMetrics.minAreaSqFt > 0) {
      return displayMetrics.minAreaSqFt === displayMetrics.maxAreaSqFt
        ? `${displayMetrics.minAreaSqFt.toLocaleString('en-IN')} sq.ft.`
        : `${displayMetrics.minAreaSqFt.toLocaleString('en-IN')} – ${displayMetrics.maxAreaSqFt.toLocaleString('en-IN')} sq.ft.`;
    }
    return 'Upon Request';
  }, [property.propertyType, property.flatConfigs, displayMetrics]);

  const curatedHighlights = useMemo(() => {
    if (microsite?.highlights && microsite.highlights.length > 0) {
      return microsite.highlights;
    }
    const auto: string[] = [];
    if (property.landExtent) auto.push(`${property.landExtent} Master-Planned Enclave`);
    if (property.hasClubhouse) auto.push('Dedicated Residents Clubhouse');
    if (property.roadWidthsFt && property.roadWidthsFt.length > 0) {
      auto.push(`${Math.max(...property.roadWidthsFt)} ft. Internal Boulevard`);
    }
    if (property.reraId) auto.push(`RERA Registered (${property.reraId})`);
    if (property.approvedBanks && property.approvedBanks.length > 0) {
      auto.push(`Approved by ${property.approvedBanks.slice(0, 3).join(', ')}`);
    }
    if (property.pros && property.pros.length > 0 && auto.length < 4) {
      for (const pro of property.pros) {
        if (auto.length >= 4) break;
        auto.push(pro);
      }
    }
    return auto.slice(0, 6);
  }, [microsite?.highlights, property]);

  const resolved3DTour = useMemo(
    () => resolve3DWalkthroughEmbed(property.virtualTourUrl),
    [property.virtualTourUrl]
  );
  const resolvedVideo = useMemo(
    () => resolveVideoEmbed(property.walkthroughVideoUrl),
    [property.walkthroughVideoUrl]
  );

  const shareableMicrositeUrl = useMemo(
    () => getCanonicalMicrositeUrl(property.id),
    [property.id]
  );

  const handleCopyShareLink = async () => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareableMicrositeUrl);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2500);
      }
    } catch {
      // Clipboard blocked in restricted iframe context
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleOpenLightbox = (
    items: Array<{ url: string; title: string; subtitle?: string }>,
    index: number
  ) => {
    setLightboxZoom(1);
    setLightboxState({ items, index });
  };

  const handleViewingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitorName.trim()) {
      setInquiryFeedback({ type: 'error', text: 'Please enter your name.' });
      return;
    }
    if (!visitorPhone.trim() || visitorPhone.replace(/\D/g, '').length < 8) {
      setInquiryFeedback({
        type: 'error',
        text: 'Please provide a valid phone or WhatsApp number.',
      });
      return;
    }

    const composedMessage = [
      `[Project Microsite Private Viewing Request]`,
      `Mode: ${visitMode === 'site_visit' ? 'On-Site Private Tour' : 'Private Online Presentation'}`,
      preferredDate ? `Preferred Date: ${preferredDate}` : '',
      visitorNotes.trim() ? `Notes: ${visitorNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    if (!user) {
      const whatsappHref = buildProjectWhatsAppUrl(
        property,
        `Hello, I am ${visitorName.trim()} (${visitorPhone.trim()}). I would like to schedule a ${
          visitMode === 'site_visit' ? 'private site visit' : 'private presentation'
        } for ${property.title}${preferredConfig ? ` (${preferredConfig})` : ''}.`
      );
      setInquiryFeedback({
        type: 'success',
        text: 'Sign in with Google to save your request directly in our concierge desk, or continue instantly via WhatsApp below.',
      });
      if (typeof window !== 'undefined') {
        window.open(whatsappHref, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    setSubmittingInquiry(true);
    setInquiryFeedback(null);
    try {
      await submitInquiry({
        propertyId: property.id,
        propertyTitle: property.title,
        userId: user.uid,
        userName: visitorName.trim(),
        userEmail: visitorEmail.trim() || user.email || 'concierge@sirinava.com',
        phone: visitorPhone.trim(),
        preferredConfig: preferredConfig || undefined,
        message: composedMessage,
      });
      setInquiryFeedback({
        type: 'success',
        text: `Private viewing request confirmed for ${property.title}. Our dedicated advisor will contact you shortly.`,
      });
      setVisitorNotes('');
    } catch (err) {
      setInquiryFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to submit request right now. Please try WhatsApp concierge.',
      });
    } finally {
      setSubmittingInquiry(false);
    }
  };

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const mapsExternalUrl =
    property.googleMapsUrl?.trim() ||
    `https://www.google.com/maps/search/?api=1&query=${property.lat},${property.lng}`;
  const whatsappUrl = buildProjectWhatsAppUrl(
    property,
    `Hello, I am exploring the official project website for ${property.title} (${property.locality}, ${property.city}) and would like to arrange a private viewing.`
  );

  const ctaText = microsite?.ctaLabel?.trim() || 'Private Viewing';
  const heroHeadline = microsite?.headline?.trim() || property.title;
  const heroSubheadline =
    microsite?.subheadline?.trim() ||
    property.description ||
    `${property.bhkOptions.join(', ') || property.propertyType} residences by ${property.developer} in ${property.locality}, ${property.city}.`;

  const hasSpecifications =
    Array.isArray(property.specifications) && property.specifications.length > 0;
  const hasTowers = Array.isArray(property.towers) && property.towers.length > 0;
  const hasPaymentSchedule =
    Array.isArray(property.costSheet?.paymentSchedule) &&
    property.costSheet.paymentSchedule.length > 0;

  return (
    <div className={`min-h-screen flex flex-col ${palette.pageBg} ${palette.pageText}`}>
      {/* Sticky 3-Zone Architectural Header */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-md ${palette.navBg} ${palette.border}`}
      >
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Project Identity */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onExit}
              title="Back to Sirinava Portal"
              className={`h-9 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors shrink-0 ${palette.border} ${palette.mutedText} hover:opacity-100`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Portal</span>
            </button>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="text-left min-w-0"
            >
              <p
                style={SERIF_HEADING_STYLE}
                className="text-xl sm:text-2xl font-semibold tracking-tight leading-none truncate"
              >
                {property.title}
              </p>
              <p className={`text-[10px] uppercase tracking-[0.2em] mt-0.5 truncate ${palette.mutedText}`}>
                {property.developer}
              </p>
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Navigation */}
          <nav
            aria-label="Project website sections"
            className="hidden lg:flex items-center gap-7 text-xs font-medium uppercase tracking-[0.14em]"
          >
            <button
              type="button"
              onClick={() => scrollToSection('overview')}
              className={`whitespace-nowrap shrink-0 transition-opacity hover:opacity-100 ${palette.mutedText}`}
            >
              Overview
            </button>
            {property.flatConfigs.length > 0 && (
              <button
                type="button"
                onClick={() => scrollToSection('residences')}
                className={`whitespace-nowrap shrink-0 transition-opacity hover:opacity-100 ${palette.mutedText}`}
              >
                Residences
              </button>
            )}
            <button
              type="button"
              onClick={() => scrollToSection('gallery')}
              className={`whitespace-nowrap shrink-0 transition-opacity hover:opacity-100 ${palette.mutedText}`}
            >
              Gallery
            </button>
            {categorizedAmenities.length > 0 && (
              <button
                type="button"
                onClick={() => scrollToSection('amenities')}
                className={`whitespace-nowrap shrink-0 transition-opacity hover:opacity-100 ${palette.mutedText}`}
              >
                Amenities
              </button>
            )}
            <button
              type="button"
              onClick={() => scrollToSection('location')}
              className={`whitespace-nowrap shrink-0 transition-opacity hover:opacity-100 ${palette.mutedText}`}
            >
              Location
            </button>
          </nav>

          {/* Zone 3: Theme switcher (optional) + Share + Primary CTA */}
          <div className="flex items-center gap-2.5 shrink-0">
            {allowThemePreview && (
              <select
                aria-label="Preview microsite theme"
                value={activeTheme}
                onChange={(e) =>
                  setActiveTheme(e.target.value as ProjectMicrositeTheme)
                }
                className={`hidden md:block h-9 px-2.5 rounded-lg border text-xs ${palette.inputBg} ${palette.inputBorder}`}
              >
                {PROJECT_MICROSITE_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              title="Copy project website link"
              aria-label="Copy project website link"
              className={`h-9 px-3 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${palette.border} ${palette.mutedText}`}
            >
              {shareCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="hidden sm:inline">Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Share</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsProjectChatOpen(true)}
              title={`Ask ${property.title} AI Specialist`}
              className={`h-9 px-3 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${palette.border} ${palette.pageText}`}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('viewing')}
              className={`h-9 px-4 sm:px-5 rounded-lg text-xs font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 ${palette.accentBg} ${palette.accentBgHover} ${palette.accentContrastText}`}
            >
              {ctaText}
            </button>
          </div>
        </div>
      </header>

      {/* Full-Bleed Architectural Hero */}
      <section className="relative min-h-[78vh] lg:min-h-[84vh] flex items-end overflow-hidden bg-slate-950">
        {cleanCoverImage ? (
          <img
            src={cleanCoverImage}
            alt={buildDescriptivePropertyImageAlt(property, 'elevation')}
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-[center_35%]"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 to-slate-950" />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/30"
        />

        <div className="relative z-10 w-full max-w-[1400px] mx-auto px-5 sm:px-8 pt-24 pb-14 sm:pb-20">
          <div className="max-w-3xl space-y-5 text-white">
            {/* Semantic Breadcrumb Navigation: City -> Locality -> Project */}
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-amber-200/90 overflow-x-auto whitespace-nowrap"
            >
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onExit();
                }}
                className="hover:underline transition-opacity"
              >
                Sirinava
              </a>
              <span className="text-amber-200/50">/</span>
              <a
                href={getCanonicalCityPath(citySlug)}
                onClick={(e) => {
                  e.preventDefault();
                  if (onOpenCity) onOpenCity(property.city);
                  else onExit();
                }}
                className="hover:underline transition-opacity"
              >
                {property.city}
              </a>
              <span className="text-amber-200/50">/</span>
              <a
                href={getCanonicalLocalityPath(localitySlug)}
                onClick={(e) => {
                  e.preventDefault();
                  if (onOpenLocality) onOpenLocality(property.locality);
                  else onExit();
                }}
                className="hover:underline transition-opacity"
              >
                {property.locality}
              </a>
              <span className="text-amber-200/50">/</span>
              <span className="text-white font-semibold truncate" aria-current="page">
                {property.title}
              </span>
            </nav>

            <p className="text-[11px] sm:text-xs uppercase tracking-[0.22em] text-amber-200/90 font-medium">
              {property.developer} · {property.locality}, {property.city} ·{' '}
              {property.possessionStatus}
            </p>

            <h1
              style={SERIF_HEADING_STYLE}
              className="text-4xl sm:text-6xl lg:text-[68px] font-semibold tracking-tight leading-[1.02] text-white [text-wrap:balance]"
            >
              {heroHeadline}
            </h1>

            <p className="text-sm sm:text-base lg:text-lg text-slate-200 leading-relaxed max-w-2xl line-clamp-3">
              {heroSubheadline}
            </p>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs text-slate-200">
              {property.reraId && (
                <span className="inline-flex items-center gap-1.5 font-mono-nums">
                  <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0" />
                  RERA: {property.reraId}
                </span>
              )}
              {possessionLabel && (
                <span className="inline-flex items-center gap-1.5 font-mono-nums">
                  <Calendar className="w-4 h-4 text-amber-300 shrink-0" />
                  Possession: {possessionLabel}
                </span>
              )}
              {rateSummary.minRate > 0 && (
                <span className="font-mono-nums text-slate-300">
                  From {formatCurrencyPerSqFt(rateSummary.minRate, property.currency)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-3">
              <button
                type="button"
                onClick={() => scrollToSection('viewing')}
                className={`h-11 px-6 rounded-lg text-xs sm:text-sm font-semibold tracking-wide inline-flex items-center gap-2 transition-colors ${palette.accentBg} ${palette.accentBgHover} ${palette.accentContrastText}`}
              >
                <span>{ctaText}</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>

              {property.flatConfigs.length > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToSection('residences')}
                  className="h-11 px-5 rounded-lg border border-white/35 bg-black/35 hover:bg-black/55 text-white text-xs sm:text-sm font-medium backdrop-blur-sm transition-colors"
                >
                  Explore Residences
                </button>
              )}

              {onOpenPortalDetails && (
                <button
                  type="button"
                  onClick={onOpenPortalDetails}
                  className="h-11 px-4 rounded-lg border border-white/25 text-slate-100 hover:text-white hover:border-white/50 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Full Cost Sheet & Inventory</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Architectural KPI Ledger Bar */}
      <section className={`border-b ${palette.border} ${palette.surfaceBg}`}>
        <div className="max-w-[1400px] mx-auto grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-current/10">
          <div className="p-6 sm:p-8 space-y-1">
            <p className={`text-[11px] uppercase tracking-[0.18em] ${palette.mutedText}`}>
              Price Spectrum
            </p>
            <p className="font-mono-nums text-xl sm:text-2xl font-semibold tracking-tight">
              {displayMetrics.priceDisplay}
            </p>
            <p className={`text-xs ${palette.mutedText}`}>
              {activePaymentPlans.slice(0, 3).join(' · ')}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-1">
            <p className={`text-[11px] uppercase tracking-[0.18em] ${palette.mutedText}`}>
              Residence Typologies
            </p>
            <p className="font-display text-xl sm:text-2xl font-semibold tracking-tight">
              {property.bhkOptions.length > 0
                ? property.bhkOptions.join(' · ')
                : property.propertyType}
            </p>
            <p className={`text-xs ${palette.mutedText}`}>{property.propertyType}</p>
          </div>

          <div className="p-6 sm:p-8 space-y-1">
            <p className={`text-[11px] uppercase tracking-[0.18em] ${palette.mutedText}`}>
              Spatial Proportions
            </p>
            <p className="font-mono-nums text-xl sm:text-2xl font-semibold tracking-tight">
              {areaRangeDisplay}
            </p>
            <p className={`text-xs ${palette.mutedText}`}>
              {property.landExtent ? `Site Extent: ${property.landExtent}` : 'Verified Dimensions'}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-1">
            <p className={`text-[11px] uppercase tracking-[0.18em] ${palette.mutedText}`}>
              Development Scale
            </p>
            <p className="font-mono-nums text-xl sm:text-2xl font-semibold tracking-tight">
              {scaleParts.length > 0 ? scaleParts.join(' · ') : property.possessionStatus}
            </p>
            <p className={`text-xs ${palette.mutedText}`}>
              {possessionLabel ? `Target Delivery: ${possessionLabel}` : property.locality}
            </p>
          </div>
        </div>
      </section>

      {/* Architectural Narrative & Verified Highlights */}
      <section id="overview" className="py-16 sm:py-24">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6 space-y-6">
            <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
              Architectural Vision
            </p>
            <h2
              style={SERIF_HEADING_STYLE}
              className="text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.08] [text-wrap:balance]"
            >
              Crafted for enduring value in {property.locality}.
            </h2>
            {property.description && (
              <p className={`text-sm sm:text-base leading-relaxed ${palette.mutedText}`}>
                {property.description}
              </p>
            )}

            {curatedHighlights.length > 0 && (
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t ${palette.border}`}>
                {curatedHighlights.map((item, idx) => (
                  <div key={`${item}-${idx}`} className="flex items-start gap-2.5">
                    <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${palette.accentText}`} />
                    <span className="text-xs sm:text-sm leading-snug">{item}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className={`rounded-2xl overflow-hidden border aspect-[4/3] ${palette.border} ${palette.surfaceBg}`}>
              {secondaryFeatureImage ? (
                <img
                  src={secondaryFeatureImage}
                  alt={buildDescriptivePropertyImageAlt(
                    property,
                    `${property.title} architectural showcase`
                  )}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onClick={() =>
                    handleOpenLightbox(
                      [{ url: secondaryFeatureImage, title: `${property.title} Elevation` }],
                      0
                    )
                  }
                  className="w-full h-full object-cover cursor-zoom-in hover:scale-[1.02] transition-transform duration-500"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                  <Building2 className={`w-10 h-10 mb-2 ${palette.mutedText}`} />
                  <p className={`text-xs ${palette.mutedText}`}>{property.title}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Residences & Interactive Floor Plans */}
      {property.flatConfigs.length > 0 && (
        <section
          id="residences"
          className={`py-16 sm:py-24 border-y ${palette.border} ${palette.surfaceBg}`}
        >
          <div className="max-w-[1400px] mx-auto px-5 sm:px-8 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                  Curated Residences & Floor Plans
                </p>
                <h2
                  style={SERIF_HEADING_STYLE}
                  className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight [text-wrap:balance]"
                >
                  Select a Residence Typology
                </h2>
              </div>
              <p className={`text-xs sm:text-sm ${palette.mutedText}`}>
                {property.flatConfigs.length} verified floor plan configuration
                {property.flatConfigs.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Configuration Selector List */}
              <div className="lg:col-span-5 space-y-2.5 max-h-[540px] overflow-y-auto pr-1 thin-scrollbar">
                {property.flatConfigs.map((cfg) => {
                  const isActive = selectedConfig?.id === cfg.id;
                  const unitStats =
                    unitCountsByConfigId.get(cfg.id) ||
                    unitCountsByConfigId.get(cfg.label);
                  const displayPrice =
                    cfg.allInclusivePrice > 0
                      ? formatCurrencyExact(cfg.allInclusivePrice, property.currency)
                      : cfg.basePrice > 0
                        ? formatCurrencyExact(cfg.basePrice, property.currency)
                        : cfg.priceFormatted || 'On Request';

                  return (
                    <button
                      key={cfg.id}
                      type="button"
                      onClick={() => {
                        setSelectedConfigId(cfg.id);
                        setPreferredConfig(cfg.label);
                      }}
                      className={`w-full text-left p-4 sm:p-5 rounded-xl border transition-all ${
                        isActive
                          ? `${palette.altSurfaceBg} border-current shadow-sm`
                          : `${palette.pageBg} ${palette.border} hover:opacity-95`
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className={`font-semibold ${palette.accentText}`}>
                              {cfg.bhk}
                            </span>
                            <span className={palette.mutedText}>·</span>
                            <span className={`truncate ${palette.mutedText}`}>
                              {cfg.facing} Facing
                            </span>
                          </div>
                          <h3 className="font-display text-base font-semibold mt-1 truncate">
                            {cfg.label}
                          </h3>
                        </div>
                        <span className="font-mono-nums text-sm sm:text-base font-semibold whitespace-nowrap shrink-0">
                          {displayPrice}
                        </span>
                      </div>

                      <div className={`mt-3 pt-3 border-t ${palette.border} flex flex-wrap items-center justify-between gap-2 text-xs ${palette.mutedText}`}>
                        <span className="font-mono-nums">
                          {cfg.plotSizeSqYards
                            ? `${cfg.plotSizeSqYards} Sq.Yds`
                            : `${cfg.superBuiltUpSqFt.toLocaleString('en-IN')} sq.ft. SBA`}
                          {(() => {
                            const effCarpet = resolveEffectiveCarpetAreaSqFt({
                              carpetAreaSqFt: cfg.carpetAreaSqFt,
                              carpetAreaRooms: cfg.carpetAreaRooms,
                              superBuiltUpSqFt: cfg.superBuiltUpSqFt,
                              plotSizeSqYards: cfg.plotSizeSqYards,
                              propertyType: property.propertyType,
                            });
                            return effCarpet > 0
                              ? ` · ${effCarpet.toLocaleString('en-IN')} sq.ft. Carpet`
                              : '';
                          })()}
                        </span>
                        {unitStats && unitStats.total > 0 && (
                          <span className="font-mono-nums font-medium">
                            {unitStats.available} available of {unitStats.total}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Selected Floor Plan Canvas & Specs */}
              {selectedConfig && (
                <div
                  className={`lg:col-span-7 rounded-2xl border overflow-hidden ${palette.border} ${palette.pageBg}`}
                >
                  <div className={`p-5 sm:p-6 border-b ${palette.border} flex flex-wrap items-center justify-between gap-4`}>
                    <div>
                      <p className={`text-[11px] uppercase tracking-[0.18em] ${palette.mutedText}`}>
                        {selectedConfig.bhk} · {selectedConfig.facing} Facing
                      </p>
                      <h3
                        style={SERIF_HEADING_STYLE}
                        className="text-2xl sm:text-3xl font-semibold mt-0.5"
                      >
                        {selectedConfig.label}
                      </h3>
                    </div>

                    {hasVillaLevels && (
                      <div className="flex items-center gap-1.5">
                        {(['Ground Floor', 'First Floor', 'Second Floor'] as FloorLevelTab[])
                          .filter((lvl) => {
                            if (lvl === 'Ground Floor') return Boolean(selectedConfig.groundFloorPlanUrl);
                            if (lvl === 'First Floor') return Boolean(selectedConfig.firstFloorPlanUrl);
                            return Boolean(selectedConfig.secondFloorPlanUrl);
                          })
                          .map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setSelectedFloorLevel(lvl)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                selectedFloorLevel === lvl
                                  ? `${palette.accentBg} ${palette.accentContrastText} border-transparent`
                                  : `${palette.border} ${palette.mutedText}`
                              }`}
                            >
                              {lvl.replace(' Floor', '')}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className={`px-5 py-2.5 border-b ${palette.border} flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 text-slate-900`}>
                    <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setMicrositePlanMode('3d')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                          micrositePlanMode === '3d'
                            ? 'bg-[#0071BC] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        3D Plan
                      </button>
                      {resolvedFloorPlanUrl && (
                        <button
                          type="button"
                          onClick={() => setMicrositePlanMode('brochure')}
                          className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                            micrositePlanMode === 'brochure'
                              ? 'bg-[#0071BC] text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-950'
                          }`}
                        >
                          Exact Drawing
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setMicrositeStudioOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      Open 3D Room Studio
                    </button>
                  </div>

                  <div className="relative h-[380px] sm:h-[420px] bg-white flex items-center justify-center">
                    {isScanningMicrositeDrawing && micrositePlanMode === '3d' && (
                      <div className="pointer-events-none absolute top-2.5 left-3 z-20 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs">
                        <Loader2 className="w-3 h-3 animate-spin text-[#0071BC]" />
                        Syncing 3D plan to exact drawing...
                      </div>
                    )}
                    {micrositePlanMode === 'brochure' && resolvedFloorPlanUrl && micrositeBlueprint ? (
                      <ExactDrawingInteractiveOverlay
                        imageUrl={resolvedFloorPlanUrl}
                        alt={buildDescriptivePropertyImageAlt(
                          property,
                          `${selectedConfig.label} floor plan`
                        )}
                        rooms={micrositeBlueprint.rooms}
                        displayUnit={micrositeDisplayUnit}
                        selectedRoomId={micrositeSelectedRoomId}
                        hoveredRoomId={micrositeHoveredRoomId}
                        onSelectRoom={setMicrositeSelectedRoomId}
                        onHoverRoom={setMicrositeHoveredRoomId}
                        isScanning={isScanningMicrositeDrawing}
                        scanError={micrositeScanError}
                        onScanDrawing={
                          property.propertyType !== 'Plot'
                            ? () => void handleScanMicrositeDrawing(true)
                            : undefined
                        }
                        imgMaxHeightClass="max-h-[348px] sm:max-h-[388px]"
                        onImageClickFallback={() =>
                          handleOpenLightbox(
                            [
                              {
                                url: resolvedFloorPlanUrl,
                                title: `${selectedConfig.label} Floor Plan`,
                                subtitle: `${selectedConfig.bhk} · ${selectedConfig.superBuiltUpSqFt.toLocaleString('en-IN')} sq.ft.`,
                              },
                            ],
                            0
                          )
                        }
                      />
                    ) : micrositeBlueprint ? (
                      <FloorPlan3DCanvas
                        blueprint={micrositeBlueprint}
                        viewMode="3d"
                        displayUnit={micrositeDisplayUnit}
                        selectedRoomId={micrositeSelectedRoomId}
                        hoveredRoomId={micrositeHoveredRoomId}
                        onSelectRoom={setMicrositeSelectedRoomId}
                        onHoverRoom={setMicrositeHoveredRoomId}
                        isPlot={property.propertyType === 'Plot'}
                        facingLabel={selectedConfig.facing}
                        onWebglFallback={
                          resolvedFloorPlanUrl
                            ? () => setMicrositePlanMode('brochure')
                            : undefined
                        }
                      />
                    ) : (
                      <div className="text-center text-slate-500 p-6">
                        <Layers className="w-8 h-8 mx-auto mb-2 opacity-60" />
                        <p className="text-xs font-medium">
                          Architectural floor plan available on private consultation
                        </p>
                      </div>
                    )}
                  </div>

                  <div className={`p-5 sm:p-6 grid grid-cols-2 sm:grid-cols-4 gap-4 border-t ${palette.border}`}>
                    <div>
                      <p className={`text-[11px] uppercase tracking-wider ${palette.mutedText}`}>
                        Super Built-up
                      </p>
                      <p className="font-mono-nums text-sm font-semibold mt-0.5">
                        {selectedConfig.superBuiltUpSqFt > 0
                          ? `${selectedConfig.superBuiltUpSqFt.toLocaleString('en-IN')} sq.ft.`
                          : selectedConfig.plotSizeSqYards
                            ? `${selectedConfig.plotSizeSqYards} Sq.Yds`
                            : '—'}
                      </p>
                    </div>
                    <div>
                      <p className={`text-[11px] uppercase tracking-wider ${palette.mutedText}`}>
                        Carpet Area
                      </p>
                      <p className="font-mono-nums text-sm font-semibold mt-0.5">
                        {(() => {
                          const effCarpet =
                            micrositeBlueprint?.carpetAreaSqFt ||
                            resolveEffectiveCarpetAreaSqFt({
                              carpetAreaSqFt: effectiveSelectedConfig?.carpetAreaSqFt,
                              carpetAreaRooms: effectiveSelectedConfig?.carpetAreaRooms,
                              superBuiltUpSqFt: selectedConfig.superBuiltUpSqFt,
                              plotSizeSqYards: selectedConfig.plotSizeSqYards,
                              propertyType: property.propertyType,
                            });
                          return effCarpet > 0
                            ? `${effCarpet.toLocaleString('en-IN')} sq.ft.`
                            : '—';
                        })()}
                      </p>
                    </div>
                    <div>
                      <p className={`text-[11px] uppercase tracking-wider ${palette.mutedText}`}>
                        Rooms & Decks
                      </p>
                      <p className="font-mono-nums text-sm font-semibold mt-0.5">
                        {selectedConfig.bathrooms} Bath · {selectedConfig.balconies} Balc.
                      </p>
                    </div>
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setPreferredConfig(selectedConfig.label);
                          scrollToSection('viewing');
                        }}
                        className={`h-9 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${palette.accentBg} ${palette.accentBgHover} ${palette.accentContrastText}`}
                      >
                        Request Plan & Quote
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {selectedConfig && micrositeBlueprint && (
                <FloorPlanShowcaseModal
                  open={micrositeStudioOpen}
                  onClose={() => setMicrositeStudioOpen(false)}
                  bhkLabel={selectedConfig.bhk || selectedConfig.label}
                  titleLabel={selectedConfig.label}
                  facingLabel={selectedConfig.facing}
                  blueprint={micrositeBlueprint}
                  matchingFloorPlanImage={resolvedFloorPlanUrl}
                  initialViewMode={micrositePlanMode}
                  initialDisplayUnit={micrositeDisplayUnit}
                  isPlot={property.propertyType === 'Plot'}
                  isScanningDrawing={isScanningMicrositeDrawing}
                  drawingScanError={micrositeScanError}
                  onScanDrawing={
                    property.propertyType !== 'Plot'
                      ? () => void handleScanMicrositeDrawing(true)
                      : undefined
                  }
                />
              )}
            </div>

            {selectedConfig && (
              <FloorPlanAiAnalysisPanel
                propertyId={property.id}
                projectTitle={property.title}
                propertyType={property.propertyType}
                locality={property.locality}
                config={selectedConfig}
                floorPlanMedia={floorPlanMedia}
                floorLevel={hasVillaLevels ? selectedFloorLevel : undefined}
                matchingFloorPlanImage={resolvedFloorPlanUrl}
                palette={palette}
                onSaveConfigAnalysis={async (
                  configId: string,
                  analysis: FloorPlanLayoutAnalysis
                ) => {
                  const nextConfigs = liveFlatConfigs.map((cfg) =>
                    cfg.id === configId ? { ...cfg, layoutAnalysis: analysis } : cfg
                  );
                  setLiveFlatConfigs(nextConfigs);
                  if (isAdmin && user) {
                    await updatePropertyFlatConfigs(property.id, nextConfigs).catch(
                      () => {}
                    );
                  }
                }}
              />
            )}
          </div>
        </section>
      )}

      {(resaleInventoryUnits.length > 0 || peerResaleListings.length > 0) && (
        <section
          aria-label={`Resale Properties in ${property.title}`}
          className={`py-12 sm:py-16 border-b ${palette.border} ${palette.pageBg}`}
        >
          <div className="max-w-[1400px] mx-auto px-5 sm:px-8">
            <ResalePropertiesSection
              property={property}
              resaleUnits={resaleInventoryUnits}
              peerResaleListings={peerResaleListings}
              propertyMedia={visibleMedia}
              isDarkTheme={palette.isDark}
              onCallUnit={(unit) => {
                setPreferredConfig(unit.configLabel || unit.bhk || preferredConfig);
                setVisitorNotes(
                  `Interested in Resale unit ${unit.unitNumber} (${unit.blockName}, ${unit.bhk}, ${unit.priceFormatted}).`
                );
                scrollToSection('viewing');
              }}
              onSelectUnit={(unit) => {
                if (unit.configId) setSelectedConfigId(unit.configId);
                setPreferredConfig(unit.configLabel || unit.bhk || preferredConfig);
                setVisitorNotes(
                  `Inspecting Resale unit ${unit.unitNumber} (${unit.blockName}, ${unit.bhk}, ${unit.priceFormatted}).`
                );
                scrollToSection('viewing');
              }}
              onViewUnitFloorPlan={(unit) => {
                if (unit.configId) setSelectedConfigId(unit.configId);
                scrollToSection('residences');
              }}
              onSelectPeerProperty={onSelectPeerProperty}
              onCallPeerProperty={onSelectPeerProperty}
            />
          </div>
        </section>
      )}

      {/* Curated Gallery & Virtual Walkthrough */}
      <section id="gallery" className="py-16 sm:py-24">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                Visual Archive
              </p>
              <h2
                style={SERIF_HEADING_STYLE}
                className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight"
              >
                Perspectives, Spaces & Masterplan
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `All (${allCuratedPhotos.length})` },
                  {
                    id: 'elevation',
                    label: `Elevations (${
                      allCuratedPhotos.filter((m) => m.category === 'elevation').length
                    })`,
                  },
                  {
                    id: 'layout',
                    label: `Masterplans (${
                      allCuratedPhotos.filter((m) => m.category === 'layout').length
                    })`,
                  },
                  {
                    id: 'floor_plan',
                    label: `Floor Plans (${
                      allCuratedPhotos.filter((m) => m.category === 'floor_plan').length
                    })`,
                  },
                ] as Array<{ id: GalleryFilter; label: string }>
              )
                .filter((tab) => tab.id === 'all' || !tab.label.endsWith('(0)'))
                .map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setGalleryFilter(tab.id)}
                    className={`h-9 px-4 rounded-lg border text-xs font-medium transition-colors ${
                      galleryFilter === tab.id
                        ? `${palette.accentBg} ${palette.accentContrastText} border-transparent`
                        : `${palette.border} ${palette.mutedText}`
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
            </div>
          </div>

          {loadingMedia ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={`h-64 rounded-2xl border animate-pulse ${palette.border} ${palette.surfaceBg}`}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {filteredGallery.slice(0, 9).map((item, idx) => {
                const spanClass =
                  idx === 0 && filteredGallery.length > 2
                    ? 'md:col-span-8 aspect-[16/10]'
                    : idx === 1 && filteredGallery.length > 2
                      ? 'md:col-span-4 aspect-[16/10] md:aspect-auto md:h-full'
                      : 'md:col-span-4 aspect-[16/10]';
                return (
                  <div
                    key={`${item.url}-${idx}`}
                    onClick={() => handleOpenLightbox(filteredGallery, idx)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenLightbox(filteredGallery, idx);
                      }
                    }}
                    className={`group relative rounded-2xl overflow-hidden border cursor-pointer ${palette.border} ${palette.surfaceBg} ${spanClass}`}
                  >
                    <img
                      src={item.url}
                      alt={buildDescriptivePropertyImageAlt(
                        property,
                        item.title || 'Gallery showcase'
                      )}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent opacity-80 group-hover:opacity-95 transition-opacity"
                    />
                    <div className="absolute bottom-4 left-4 right-4 text-white flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{item.title}</p>
                        {item.subtitle && (
                          <p className="text-[11px] text-slate-300 truncate">{item.subtitle}</p>
                        )}
                      </div>
                      <Maximize2 className="w-4 h-4 text-white/80 shrink-0" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Optional Interactive 3D / Video Walkthrough */}
          {(resolved3DTour || resolvedVideo || visibleMedia.length > 0) && (
            <div className={`mt-10 rounded-2xl border overflow-hidden ${palette.border} ${palette.surfaceBg}`}>
              <div className={`px-6 py-4 border-b ${palette.border} flex flex-wrap items-center justify-between gap-3`}>
                <div className="flex items-center gap-2">
                  <View className={`w-4 h-4 ${palette.accentText}`} />
                  <h3 className="font-display text-sm font-semibold">
                    {resolved3DTour
                      ? resolved3DTour.providerLabel
                      : resolvedVideo
                        ? resolvedVideo.providerLabel
                        : '360° Interactive Elevation Panorama'}
                  </h3>
                </div>
                <span className={`text-xs ${palette.mutedText}`}>
                  Drag or inspect architectural perspectives
                </span>
              </div>
              {resolved3DTour ? (
                <div className="aspect-[16/9] w-full bg-black">
                  <iframe
                    src={resolved3DTour.embedUrl}
                    title={`${property.title} 3D Walkthrough`}
                    className="w-full h-full border-0"
                    allow="fullscreen; xr-spatial-tracking"
                  />
                </div>
              ) : resolvedVideo ? (
                <div className="aspect-[16/9] w-full bg-black">
                  {resolvedVideo.kind === 'native_video' ? (
                    <video
                      src={resolvedVideo.src}
                      controls
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <iframe
                      src={resolvedVideo.src}
                      title={`${property.title} Walkthrough Video`}
                      className="w-full h-full border-0"
                      allow="autoplay; fullscreen; picture-in-picture"
                    />
                  )}
                </div>
              ) : (
                <div className="bg-slate-950">
                  <VirtualTour360Viewer
                    property={property}
                    selectedConfig={selectedConfig}
                    media={visibleMedia}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Lifestyle Amenities & Architectural Specifications */}
      {(categorizedAmenities.length > 0 || hasSpecifications) && (
        <section
          id="amenities"
          className={`py-16 sm:py-24 border-y ${palette.contrastBandBg} ${palette.contrastBandText} ${palette.contrastBandBorder}`}
        >
          <div className="max-w-[1400px] mx-auto px-5 sm:px-8 space-y-16">
            {categorizedAmenities.length > 0 && (
              <div className="space-y-10">
                <div className="max-w-2xl space-y-2">
                  <p className="text-[11px] uppercase tracking-[0.22em] font-semibold text-amber-300">
                    Curated Lifestyle
                  </p>
                  <h2
                    style={SERIF_HEADING_STYLE}
                    className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight [text-wrap:balance]"
                  >
                    Amenities Engineered for Every Generation
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {categorizedAmenities.map((group) => (
                    <div
                      key={group.meta.key}
                      className={`p-6 rounded-2xl border ${palette.contrastBandBorder} bg-white/[0.03] space-y-4`}
                    >
                      <div>
                        <h3 className="font-display text-base font-semibold">
                          {group.meta.label}
                        </h3>
                        <p className={`text-xs mt-0.5 ${palette.contrastBandMuted}`}>
                          {group.meta.description}
                        </p>
                      </div>
                      <ul className="space-y-2 text-xs sm:text-sm">
                        {group.items.map((amenity) => (
                          <li key={amenity} className="flex items-start gap-2">
                            <span className="text-amber-300 mt-1 text-[10px]">◆</span>
                            <span>{amenity}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasSpecifications && (
              <div className={`pt-12 border-t ${palette.contrastBandBorder} space-y-8`}>
                <div className="max-w-2xl space-y-2">
                  <p className="text-[11px] uppercase tracking-[0.22em] font-semibold text-amber-300">
                    Materiality & Engineering
                  </p>
                  <h2
                    style={SERIF_HEADING_STYLE}
                    className="text-3xl sm:text-4xl font-semibold tracking-tight"
                  >
                    Verified Architectural Specifications
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6">
                  {property.specifications!.map((spec, idx) => (
                    <div
                      key={`${spec.category}-${idx}`}
                      className={`pb-5 border-b ${palette.contrastBandBorder} space-y-1.5`}
                    >
                      <p className="text-xs uppercase tracking-[0.14em] font-semibold text-amber-200">
                        {spec.category}
                      </p>
                      <p className={`text-xs sm:text-sm leading-relaxed ${palette.contrastBandMuted}`}>
                        {spec.details}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Towers / Delivery Schedule & Financial Ledger */}
      {(hasTowers || hasPaymentSchedule || (displayMetrics.minPrice > 0 && microsite?.showMortgageSection !== false)) && (
        <section className="py-16 sm:py-24">
          <div className="max-w-[1400px] mx-auto px-5 sm:px-8 space-y-14">
            {(hasTowers || hasPaymentSchedule) && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {hasTowers && (
                  <div className="lg:col-span-6 space-y-5">
                    <div className="space-y-1">
                      <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                        Architectural Phasing
                      </p>
                      <h2
                        style={SERIF_HEADING_STYLE}
                        className="text-3xl font-semibold tracking-tight"
                      >
                        Towers & Handover Schedule
                      </h2>
                    </div>

                    <div className={`rounded-2xl border overflow-hidden ${palette.border} ${palette.surfaceBg}`}>
                      <div className={`divide-y ${palette.border}`}>
                        {property.towers.map((tower) => (
                          <div
                            key={tower.name}
                            className="p-4 sm:p-5 flex items-center justify-between gap-4"
                          >
                            <div className="min-w-0">
                              <p className="font-display text-sm font-semibold">
                                {tower.name}
                                {tower.phaseName ? ` · ${tower.phaseName}` : ''}
                              </p>
                              <p className={`text-xs mt-0.5 ${palette.mutedText}`}>
                                {tower.floors} Floors · {tower.unitsPerFloor} Units/Floor
                                {tower.highlights ? ` · ${tower.highlights}` : ''}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs font-semibold">{tower.status}</p>
                              <p className={`font-mono-nums text-[11px] ${palette.mutedText}`}>
                                {tower.completionDate}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {hasPaymentSchedule && (
                  <div className={`${hasTowers ? 'lg:col-span-6' : 'lg:col-span-12'} space-y-5`}>
                    <div className="space-y-1">
                      <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                        Payment Milestones
                      </p>
                      <h2
                        style={SERIF_HEADING_STYLE}
                        className="text-3xl font-semibold tracking-tight"
                      >
                        Verified Construction-Linked Schedule
                      </h2>
                    </div>

                    <div className={`rounded-2xl border overflow-hidden ${palette.border} ${palette.surfaceBg}`}>
                      <div className={`divide-y ${palette.border}`}>
                        {property.costSheet.paymentSchedule.slice(0, 8).map((row, idx) => (
                          <div
                            key={`${row.milestone}-${idx}`}
                            className="p-4 flex items-center justify-between gap-4 text-xs sm:text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-medium truncate">{row.milestone}</p>
                              {row.notes && (
                                <p className={`text-[11px] truncate ${palette.mutedText}`}>
                                  {row.notes}
                                </p>
                              )}
                            </div>
                            <span className={`font-mono-nums font-semibold whitespace-nowrap ${palette.accentText}`}>
                              {row.percentage}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {displayMetrics.minPrice > 0 && microsite?.showMortgageSection !== false && (
              <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white text-slate-900">
                <MortgageCalculator
                  property={property}
                  selectedConfig={selectedConfig}
                  onSelectConfig={(id) => setSelectedConfigId(id)}
                />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Optional Group Buy Wholesale Advantage */}
      {property.isGroupBuyEnabled && microsite?.showGroupBuy !== false && (
        <section className={`py-14 border-t ${palette.border} ${palette.surfaceBg}`}>
          <div className="max-w-[1400px] mx-auto px-5 sm:px-8 space-y-6">
            <div className="space-y-1 max-w-2xl">
              <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                Group Buying Privilege
              </p>
              <h2
                style={SERIF_HEADING_STYLE}
                className="text-3xl sm:text-4xl font-semibold tracking-tight"
              >
                Unlock Collective Wholesale Pricing
              </h2>
            </div>
            <GroupBuyWidget property={property} />
          </div>
        </section>
      )}

      {/* Location & Connectivity */}
      <section
        id="location"
        className={`py-16 sm:py-24 border-t ${palette.border} ${palette.surfaceBg}`}
      >
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-2">
              <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                Address & Connectivity
              </p>
              <h2
                style={SERIF_HEADING_STYLE}
                className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight"
              >
                {property.locality}, {property.city}
              </h2>
              <p className={`text-xs sm:text-sm leading-relaxed ${palette.mutedText}`}>
                {property.address}
              </p>
            </div>

            {property.locationHighlights.length > 0 && (
              <div className={`divide-y border-y ${palette.border}`}>
                {property.locationHighlights.slice(0, 8).map((loc, idx) => (
                  <div
                    key={`${loc.name}-${idx}`}
                    className="py-3 flex items-center justify-between gap-4 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{loc.name}</p>
                      <p className={`text-[11px] ${palette.mutedText}`}>{loc.category}</p>
                    </div>
                    <span className="font-mono-nums text-xs whitespace-nowrap shrink-0">
                      {loc.distance}
                      {loc.travelTime ? ` · ${loc.travelTime}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <a
              href={mapsExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`h-10 px-4 rounded-lg border inline-flex items-center gap-2 text-xs font-semibold transition-colors ${palette.border}`}
            >
              <Compass className="w-4 h-4" />
              <span>Open Directions in Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="lg:col-span-7">
            <div className={`relative h-[360px] sm:h-[440px] rounded-2xl overflow-hidden border ${palette.border} bg-slate-900 map-spotlight-active shadow-inner`}>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 shadow-[inset_0_0_90px_rgba(15,23,42,0.22)] z-[1]"
              />
              <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 px-2.5 py-1 rounded-full bg-slate-950/80 backdrop-blur-sm text-white text-[10px] font-medium shadow-sm border border-slate-800 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-300 fill-amber-300" />
                <span>Spotlight</span>
              </div>
              {apiKey ? (
                <GoogleMapView
                  defaultCenter={{ lat: property.lat, lng: property.lng }}
                  defaultZoom={14}
                  mapId="SIRINAVA_MICROSITE_MAP"
                  colorScheme={palette.isDark ? 'DARK' : 'LIGHT'}
                  gestureHandling="cooperative"
                  clickableIcons={false}
                  className="w-full h-full"
                >
                  <AdvancedMarker
                    position={{ lat: property.lat, lng: property.lng }}
                    title={property.title}
                  >
                    <div className="property-highlight-marker relative flex flex-col items-center cursor-default select-none">
                      {/* Radiant pulsing beacon wave halo */}
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full property-beacon-wave-active ${
                          palette.isDark ? 'bg-amber-400/35 ring-1 ring-amber-400' : 'bg-teal-500/35 ring-1 ring-teal-400'
                        }`}
                      />
                      {/* High-contrast luxury beacon pin */}
                      <div className="relative px-2.5 py-1 rounded-full bg-slate-950 text-white border-[1.5px] border-amber-400 ring-2 ring-amber-400/40 shadow-[0_8px_20px_rgba(15,23,42,0.6)] flex items-center gap-1.5 whitespace-nowrap">
                        <Building2 className="w-3 h-3 text-amber-300 shrink-0" />
                        <div className="flex flex-col text-left">
                          <span className="font-semibold text-[11px] text-white leading-tight">
                            {property.title}
                          </span>
                          <span className="text-[9.5px] text-amber-300 font-mono-nums leading-tight">
                            {property.locality} · {property.priceDisplay}
                          </span>
                        </div>
                      </div>
                      <div
                        aria-hidden="true"
                        className="w-2 h-2 rotate-45 -mt-1 bg-slate-950 border-r-[1.5px] border-b-[1.5px] border-amber-400"
                      />
                    </div>
                  </AdvancedMarker>
                </GoogleMapView>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white">
                  <MapPin className="w-8 h-8 mb-2 text-amber-300" />
                  <p className="text-sm font-medium">{property.address}</p>
                  <a
                    href={mapsExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 text-xs underline text-amber-200"
                  >
                    View Coordinates ({property.lat.toFixed(4)}, {property.lng.toFixed(4)})
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Developer Credentials & Private Viewing Concierge */}
      <section
        id="viewing"
        ref={viewingSectionRef}
        className={`py-16 sm:py-24 border-t ${palette.border}`}
      >
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          {/* Developer & Regulatory Dossier */}
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-2">
              <p className={`text-[11px] uppercase tracking-[0.22em] font-semibold ${palette.accentText}`}>
                Verified Developer & Financing
              </p>
              <h2
                style={SERIF_HEADING_STYLE}
                className="text-3xl sm:text-4xl font-semibold tracking-tight"
              >
                {property.developer}
              </h2>
            </div>

            {property.builderAbout && (
              <p className={`text-xs sm:text-sm leading-relaxed ${palette.mutedText}`}>
                {property.builderAbout}
              </p>
            )}

            <div className={`grid grid-cols-2 gap-4 pt-4 border-t ${palette.border}`}>
              {property.builderExperienceYears && (
                <div>
                  <p className={`text-[11px] uppercase tracking-wider ${palette.mutedText}`}>
                    Track Record
                  </p>
                  <p className="font-mono-nums text-lg font-semibold mt-0.5">
                    {property.builderExperienceYears}+ Years
                  </p>
                </div>
              )}
              {property.reraId && (
                <div>
                  <p className={`text-[11px] uppercase tracking-wider ${palette.mutedText}`}>
                    RERA Registration
                  </p>
                  <p className="font-mono-nums text-xs sm:text-sm font-semibold mt-1 break-all">
                    {property.reraId}
                  </p>
                </div>
              )}
            </div>

            {property.approvedBanks && property.approvedBanks.length > 0 && (
              <div className={`pt-4 border-t ${palette.border} space-y-2`}>
                <p className={`text-[11px] uppercase tracking-wider flex items-center gap-1.5 ${palette.mutedText}`}>
                  <Landmark className="w-3.5 h-3.5" />
                  Approved Home Finance Partners
                </p>
                <p className="text-xs sm:text-sm font-medium leading-relaxed">
                  {property.approvedBanks.join(' · ')}
                </p>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-4 rounded-lg bg-[#0B875B] hover:bg-[#086d49] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp Concierge</span>
              </a>

              {onOpenPortalDetails && (
                <button
                  type="button"
                  onClick={onOpenPortalDetails}
                  className={`h-10 px-4 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${palette.border}`}
                >
                  <span>Full Project Dossier</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Private Viewing Reservation Form */}
          <div
            className={`lg:col-span-7 p-6 sm:p-10 rounded-2xl border ${palette.border} ${palette.surfaceBg} space-y-6`}
          >
            <div className="space-y-1">
              <p className={`text-[11px] uppercase tracking-[0.2em] font-semibold ${palette.accentText}`}>
                Private Appointment
              </p>
              <h3
                style={SERIF_HEADING_STYLE}
                className="text-2xl sm:text-4xl font-semibold tracking-tight"
              >
                Arrange a Private Site Tour or Presentation
              </h3>
              <p className={`text-xs sm:text-sm ${palette.mutedText}`}>
                Receive floor plans, verified cost sheets, and unit availability directly for{' '}
                {property.title}.
              </p>
            </div>

            <form onSubmit={(e) => void handleViewingSubmit(e)} className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setVisitMode('site_visit')}
                  className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                    visitMode === 'site_visit'
                      ? `${palette.accentBg} ${palette.accentContrastText} border-transparent`
                      : `${palette.border} ${palette.mutedText}`
                  }`}
                >
                  On-Site Private Tour
                </button>
                <button
                  type="button"
                  onClick={() => setVisitMode('private_virtual')}
                  className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                    visitMode === 'private_virtual'
                      ? `${palette.accentBg} ${palette.accentContrastText} border-transparent`
                      : `${palette.border} ${palette.mutedText}`
                  }`}
                >
                  Virtual Presentation
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[11px] uppercase tracking-wider mb-1.5 ${palette.mutedText}`}>
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="Your name"
                    className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] uppercase tracking-wider mb-1.5 ${palette.mutedText}`}>
                    Phone / WhatsApp
                  </label>
                  <input
                    type="tel"
                    required
                    value={visitorPhone}
                    onChange={(e) => setVisitorPhone(e.target.value)}
                    placeholder="+91 98xxx xxxxx"
                    className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[11px] uppercase tracking-wider mb-1.5 ${palette.mutedText}`}>
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={visitorEmail}
                    onChange={(e) => setVisitorEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] uppercase tracking-wider mb-1.5 ${palette.mutedText}`}>
                    Preferred Residence
                  </label>
                  {property.flatConfigs.length > 0 ? (
                    <select
                      value={preferredConfig}
                      onChange={(e) => setPreferredConfig(e.target.value)}
                      className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                    >
                      {property.flatConfigs.map((cfg) => (
                        <option key={cfg.id} value={cfg.label}>
                          {cfg.label} ({cfg.bhk})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={preferredConfig}
                      onChange={(e) => setPreferredConfig(e.target.value)}
                      placeholder={property.bhkOptions.join(', ') || property.propertyType}
                      className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[11px] uppercase tracking-wider mb-1.5 ${palette.mutedText}`}>
                    Preferred Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] uppercase tracking-wider mb-1.5 ${palette.mutedText}`}>
                    Specific Preferences
                  </label>
                  <input
                    type="text"
                    value={visitorNotes}
                    onChange={(e) => setVisitorNotes(e.target.value)}
                    placeholder="Floor preference, Vastu, payment plan..."
                    className={`w-full h-11 px-3.5 rounded-lg border text-sm ${palette.inputBg} ${palette.inputBorder}`}
                  />
                </div>
              </div>

              {inquiryFeedback && (
                <div
                  role="status"
                  className={`p-3.5 rounded-lg border text-xs ${
                    inquiryFeedback.type === 'success'
                      ? 'bg-emerald-950/15 border-emerald-500/40 text-emerald-500'
                      : 'bg-red-950/15 border-red-500/40 text-red-400'
                  }`}
                >
                  {inquiryFeedback.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {!user ? (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    className={`text-xs underline ${palette.mutedText}`}
                  >
                    Sign in with Google for direct CRM booking
                  </button>
                ) : (
                  <span className={`text-xs ${palette.mutedText}`}>
                    Zero brokerage · Direct developer advisory
                  </span>
                )}

                <button
                  type="submit"
                  disabled={submittingInquiry}
                  className={`h-11 px-6 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60 ${palette.accentBg} ${palette.accentBgHover} ${palette.accentContrastText}`}
                >
                  {submittingInquiry ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Confirming...</span>
                    </>
                  ) : (
                    <>
                      <PhoneCall className="w-4 h-4" />
                      <span>{ctaText}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* Internal Linking: Related Projects, City Hub, Locality Guides & Developer Hub */}
      <section className={`border-t ${palette.border} ${palette.altSurfaceBg} py-14 sm:py-18`}>
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className={`text-xs uppercase tracking-[0.2em] font-semibold ${palette.accentText}`}>
                Explore Connected Destinations
              </p>
              <h2 style={SERIF_HEADING_STYLE} className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Locality Guides &amp; Related Projects
              </h2>
              <p className={`text-sm max-w-2xl leading-relaxed ${palette.mutedText}`}>
                Discover surrounding masterplans, connectivity corridors, and verified alternatives across {property.locality} and {property.city}.
              </p>
            </div>
            {onOpenPortalDetails && (
              <button
                type="button"
                onClick={onOpenPortalDetails}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-4 ${palette.accentText}`}
              >
                <span>View Full Portal Details &amp; Analysis</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Hierarchy Exploration Cards (Our Property Portal -> City -> Locality / Category / Developer) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Locality Guide Card */}
            <a
              href={getCanonicalLocalityPath(localitySlug)}
              onClick={(e) => {
                e.preventDefault();
                if (onOpenLocality) onOpenLocality(property.locality);
                else onExit();
              }}
              className={`p-5 rounded-2xl border transition-all duration-150 ${palette.surfaceBg} ${palette.border} hover:-translate-y-0.5 hover:shadow-sm block group`}
            >
              <div className="flex items-center justify-between text-xs font-medium mb-3">
                <span className={`uppercase tracking-wider text-[10px] font-bold ${palette.accentText}`}>
                  Locality Guide
                </span>
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
              <h3 className="font-semibold text-base mb-1.5">{property.locality} Real Estate Guide</h3>
              <p className={`text-xs leading-relaxed ${palette.mutedText}`}>
                Price trends, upcoming metro connectivity, top schools, and RERA micro-market insights.
              </p>
            </a>

            {/* City Hub Card */}
            <a
              href={getCanonicalCityPath(citySlug)}
              onClick={(e) => {
                e.preventDefault();
                if (onOpenCity) onOpenCity(property.city);
                else onExit();
              }}
              className={`p-5 rounded-2xl border transition-all duration-150 ${palette.surfaceBg} ${palette.border} hover:-translate-y-0.5 hover:shadow-sm block group`}
            >
              <div className="flex items-center justify-between text-xs font-medium mb-3">
                <span className={`uppercase tracking-wider text-[10px] font-bold ${palette.accentText}`}>
                  City Hub
                </span>
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
              <h3 className="font-semibold text-base mb-1.5">{property.city} Real Estate Hub</h3>
              <p className={`text-xs leading-relaxed ${palette.mutedText}`}>
                Browse all verified luxury developments, high-rises, and gated enclaves in {property.city}.
              </p>
            </a>

            {/* Category Hub Card */}
            <a
              href={getCanonicalCategoryPath(categorySlug, citySlug)}
              onClick={(e) => {
                e.preventDefault();
                if (onOpenCategory) onOpenCategory(property.propertyType || 'Apartments');
                else onExit();
              }}
              className={`p-5 rounded-2xl border transition-all duration-150 ${palette.surfaceBg} ${palette.border} hover:-translate-y-0.5 hover:shadow-sm block group`}
            >
              <div className="flex items-center justify-between text-xs font-medium mb-3">
                <span className={`uppercase tracking-wider text-[10px] font-bold ${palette.accentText}`}>
                  Property Category
                </span>
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
              <h3 className="font-semibold text-base mb-1.5">{property.propertyType || 'Apartments'} in {property.city}</h3>
              <p className={`text-xs leading-relaxed ${palette.mutedText}`}>
                Compare carpet sizes, tower configurations, clubhouses, and transparent cost sheets.
              </p>
            </a>

            {/* Developer Hub Card */}
            <a
              href={getCanonicalDeveloperPath(developerSlug)}
              onClick={(e) => {
                e.preventDefault();
                if (onOpenDeveloper) onOpenDeveloper(property.developer);
                else onExit();
              }}
              className={`p-5 rounded-2xl border transition-all duration-150 ${palette.surfaceBg} ${palette.border} hover:-translate-y-0.5 hover:shadow-sm block group`}
            >
              <div className="flex items-center justify-between text-xs font-medium mb-3">
                <span className={`uppercase tracking-wider text-[10px] font-bold ${palette.accentText}`}>
                  Developer
                </span>
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
              <h3 className="font-semibold text-base mb-1.5">{property.developer} Projects</h3>
              <p className={`text-xs leading-relaxed ${palette.mutedText}`}>
                Track RERA delivery records, current pipeline, and master-planned portfolio developments.
              </p>
            </a>
          </div>

          {/* Similar / Peer Projects in same locality/city */}
          {peerProperties.length > 0 && (
            <div className="space-y-4 pt-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-xs opacity-75">
                Similar Developments Nearby
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {peerProperties.map((peer) => {
                  const peerMetrics = getSanitizedPropertyMetrics(peer);
                  return (
                    <article
                      key={peer.id}
                      className={`rounded-2xl border overflow-hidden flex flex-col ${palette.surfaceBg} ${palette.border} transition-all hover:-translate-y-0.5 hover:shadow-md group`}
                    >
                      <a
                        href={getCanonicalProjectPath(peer.id)}
                        onClick={(e) => {
                          e.preventDefault();
                          if (onSelectPeerProperty) onSelectPeerProperty(peer);
                          else onExit();
                        }}
                        className="aspect-[16/10] relative overflow-hidden bg-slate-900 block"
                      >
                        <img
                          src={peer.coverImage}
                          alt={buildDescriptivePropertyImageAlt(peer, 'elevation')}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded text-[11px] font-medium text-white">
                          {peer.locality}
                        </div>
                      </a>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <p className={`text-[11px] uppercase tracking-wider ${palette.mutedText}`}>
                            {peer.developer}
                          </p>
                          <h4 className="font-semibold text-base leading-snug mt-0.5 line-clamp-1">
                            <a
                              href={getCanonicalProjectPath(peer.id)}
                              onClick={(e) => {
                                e.preventDefault();
                                if (onSelectPeerProperty) onSelectPeerProperty(peer);
                                else onExit();
                              }}
                              className="hover:underline"
                            >
                              {peer.title}
                            </a>
                          </h4>
                          <p className={`text-xs mt-1 ${palette.mutedText}`}>
                            {peer.bhkOptions?.join(', ') || peer.propertyType} · {peer.possessionStatus}
                          </p>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-200/20 text-xs">
                          <span className="font-semibold">{peerMetrics.priceDisplay}</span>
                          <span className={`inline-flex items-center gap-1 font-medium ${palette.accentText}`}>
                            Details <ArrowUpRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Architectural Microsite Footer */}
      <footer className={`border-t ${palette.border} ${palette.surfaceBg} py-8 mt-auto`}>
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-center sm:text-left">
            <span className="font-semibold">{property.title}</span>
            <span className={palette.mutedText}>·</span>
            <span className={palette.mutedText}>{property.developer}</span>
            {property.reraId && (
              <>
                <span className={palette.mutedText}>·</span>
                <span className={`font-mono-nums ${palette.mutedText}`}>
                  RERA: {property.reraId}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onExit}
            className={`inline-flex items-center gap-1.5 font-medium underline underline-offset-4 ${palette.mutedText}`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Powered by Sirinava Estates</span>
          </button>
        </div>
      </footer>

      {/* High-Resolution Lightbox Modal */}
      {lightboxState && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col"
        >
          <div className="px-5 py-4 flex items-center justify-between border-b border-white/10">
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">
                {lightboxState.items[lightboxState.index]?.title}
              </p>
              {lightboxState.items[lightboxState.index]?.subtitle && (
                <p className="text-xs text-slate-400 truncate">
                  {lightboxState.items[lightboxState.index]?.subtitle}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.max(1, z - 0.5))}
                aria-label="Zoom out"
                className="w-9 h-9 rounded-lg border border-white/20 flex items-center justify-center hover:bg-white/10"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.min(3, z + 0.5))}
                aria-label="Zoom in"
                className="w-9 h-9 rounded-lg border border-white/20 flex items-center justify-center hover:bg-white/10"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxState(null)}
                aria-label="Close gallery"
                className="w-9 h-9 rounded-lg border border-white/20 flex items-center justify-center hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 relative flex items-center justify-center overflow-auto p-6">
            {lightboxState.items.length > 1 && (
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => {
                  setLightboxZoom(1);
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index:
                            (prev.index - 1 + prev.items.length) %
                            prev.items.length,
                        }
                      : null
                  );
                }}
                className="fixed left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/70 border border-white/20 flex items-center justify-center hover:bg-black"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <img
              src={lightboxState.items[lightboxState.index]?.url}
              alt={lightboxState.items[lightboxState.index]?.title || 'Preview'}
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${lightboxZoom})` }}
              className="max-h-[82vh] max-w-full object-contain transition-transform duration-200"
            />

            {lightboxState.items.length > 1 && (
              <button
                type="button"
                aria-label="Next image"
                onClick={() => {
                  setLightboxZoom(1);
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index: (prev.index + 1) % prev.items.length,
                        }
                      : null
                  );
                }}
                className="fixed right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/70 border border-white/20 flex items-center justify-center hover:bg-black"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      <ProjectAiChatbotWidget
        property={property}
        persistedUnits={liveUnits}
        open={isProjectChatOpen}
        onOpenChange={setIsProjectChatOpen}
        variant="microsite"
        micrositeTheme={activeTheme}
        onRequestTour={() => scrollToSection('viewing')}
      />
    </div>
  );
};
