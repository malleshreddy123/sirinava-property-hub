import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMapView,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Box,
  Building2,
  Calculator,
  Car,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FileCheck2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Film,
  GitCompareArrows,
  Globe,
  Heart,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquareText,
  Monitor,
  Play,
  QrCode,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  View,
  X,
  ZoomIn,
  ZoomOut,
  Users,
} from 'lucide-react';
import QRCode from 'qrcode';
import { GroupBuyWidget } from './GroupBuyWidget';
import { useAuth } from '../contexts/AuthContext';
import { getCanonicalProjectUrl } from '../utils/seoManager';
import {
  getCategorySlugForPropertyType,
  getProjectDiscoveryTaxonomyLinks,
  slugifyEntity,
} from '../data/portalTaxonomy';
import {
  fetchPropertyMedia,
  fetchPropertyUnits,
  formatFirestoreErrorMessage,
  updatePropertyFlatConfigs,
  updatePropertyTowers,
} from '../services/propertyService';
import { trackVisitorProjectTab } from '../services/visitorTracking';
import {
  ActiveSearchUnitCriteria,
  FlatConfig,
  PAYMENT_PLAN_DETAILS,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PropertyMediaItem,
  PropertyRecord,
  PropertyUnitItem,
  RecentSearchRecord,
  SearchFilterState,
  UNIT_SELLER_CATEGORIES,
  UnitSellerCategory,
  sanitizePaymentPlansList,
} from '../types/property';
import {
  calculateCarpetAreaFromFloorPlanApi,
  collectFloorPlanImagesForConfig,
  resolveEffectiveCarpetAreaSqFt,
} from '../utils/carpetAreaCalculator';
import {
  buildGeneratedCostSheet,
  buildWhatsAppShareUrl,
  canSharePdfFileNatively,
  downloadCostSheetPdf,
  formatCurrencyExact,
  shareCostSheetPdfNatively,
} from '../utils/costSheetGenerator';
import { computeAssetGranularDossier } from '../utils/granularIntelligence';
import {
  buildProjectWhatsAppUrl,
  formatCurrencyPerSqFt,
  formatPropertyPossessionMonthYear,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { ALL_PROPERTIES_FILTERS } from '../utils/propertyFilters';
import { isSafeHttpUrl } from '../utils/reraQrParser';
import { validateReraNumber } from '../utils/reraValidator';
import { computeSimilarProperties } from '../utils/similarPropertyEngine';
import {
  resolve3DWalkthroughEmbed,
  resolveVideoEmbed,
} from '../utils/virtualTourEmbed';
import {
  classifyDisplaySectionForMedia,
  isBlankOrContactTitle,
  sanitizeDisplayMediaTitle,
} from '../utils/brochureSections';
import { sanitizeElevationCollageIfNeeded } from '../utils/documentProcessor';
import { applyCostSheetAvailabilityOverrides } from '../utils/costSheetAvailability';
import {
  findMatchingFlatConfigForUnit,
  resolveExactFloorPlanForConfig,
} from '../utils/floorPlanGrouping';
import { buildPropertyUnitInventory } from '../utils/unitInventory';
import { useCleanElevationImage } from '../hooks/useCleanElevationImage';
import { resolveCategorizedAmenities } from '../utils/amenitiesAndSpecs';
import { ConstructionProgressTab } from './ConstructionProgressTab';
import { AmenitiesGrid } from './AmenitiesGrid';
import { PropertySpecificationsPanel } from './PropertySpecificationsPanel';
import { InteractiveFloorPlanViewer } from './InteractiveFloorPlanViewer';
import { InteractiveMasterLayout } from './InteractiveMasterLayout';
import { MortgageCalculator } from './MortgageCalculator';
import { PriceAppreciationChart } from './PriceAppreciationChart';
import { ProjectApprovalsAndBuilderSection } from './ProjectApprovalsAndBuilderSection';
import { PropertyFaqSection } from './PropertyFaqSection';
import { PropertyProsConsSection } from './PropertyProsConsSection';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';
import { PropertyUnitsTab } from './PropertyUnitsTab';
import { ResalePropertiesSection } from './ResalePropertiesSection';
import { SimilarPropertiesSection } from './SimilarPropertiesSection';
import { UnitPriceComparisonPanel } from './UnitPriceComparisonPanel';
import {
  fetchReraDocumentsApi,
  ReraDocumentsApiPayload,
  ReraDocumentsViewer,
  ReraPortalDocumentItem,
  ReraViewerTarget,
} from './ReraDocumentsViewer';
import { PropertyInquirySidebar } from './PropertyInquirySidebar';
import { ProjectAiChatbotWidget } from './ProjectAiChatbotWidget';
import { VirtualTour360Viewer } from './VirtualTour360Viewer';

// Feature toggles for Overview verification & market appreciation sections (enable when required)
const ENABLE_OVERVIEW_RERA_CARD = false;
const ENABLE_PRICE_APPRECIATION_CHART = false;

interface PropertyDetailModalProps {
  property: PropertyRecord;
  allProperties?: PropertyRecord[];
  isSaved: boolean;
  onToggleSave: (property: PropertyRecord) => void;
  onSelectPeerProperty?: (property: PropertyRecord) => void;
  onOpenQrScanner?: (initialReraId?: string) => void;
  initialTab?: DetailTab;
  initialUnitFocus?: {
    unitId?: string;
    sellerType?: UnitSellerCategory;
    paymentPlan?: PaymentPlanOption;
  };
  activeSearchUnitCriteria?: ActiveSearchUnitCriteria | null;
  activeFilters?: SearchFilterState;
  recentSearches?: RecentSearchRecord[];
  recentlyViewedIds?: string[];
  savedIds?: string[];
  compareIds?: string[];
  onToggleCompare?: (property: PropertyRecord) => void;
  onOpenMicrosite?: (property: PropertyRecord) => void;
  onOpenCity?: (citySlug: string) => void;
  onOpenLocality?: (localitySlug: string) => void;
  onOpenCategory?: (typeSlug: string, citySlug?: string | null) => void;
  onOpenDeveloper?: (developerSlug: string) => void;
  onClose: () => void;
}

type DetailTab =
  | 'elevations'
  | 'virtual_tour'
  | 'layout'
  | 'floor_plans'
  | 'specifications'
  | 'units'
  | 'timeline'
  | 'cost_sheet'
  | 'mortgage'
  | 'intelligence'
  | 'rera_docs'
  | 'location'
  | 'group_buy';
type FloorLevelFilter = 'Ground Floor' | 'First Floor' | 'Second Floor';
type VirtualTourMode = '3d_walkthrough' | 'video' | 'panorama';

export const PropertyDetailModal: React.FC<PropertyDetailModalProps> = ({
  property,
  allProperties,
  isSaved,
  onToggleSave,
  onSelectPeerProperty,
  onOpenQrScanner,
  initialTab,
  initialUnitFocus,
  activeSearchUnitCriteria = null,
  activeFilters = ALL_PROPERTIES_FILTERS,
  recentSearches = [],
  recentlyViewedIds = [],
  savedIds = [],
  compareIds = [],
  onToggleCompare,
  onOpenMicrosite,
  onOpenCity,
  onOpenLocality,
  onOpenCategory,
  onOpenDeveloper,
  onClose,
}) => {
  const { user, isAdmin, signInWithGoogle } = useAuth();
  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab || 'elevations');

  useEffect(() => {
    trackVisitorProjectTab(property.id, activeTab);
  }, [property.id, activeTab]);
  const [media, setMedia] = useState<PropertyMediaItem[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [liveUnits, setLiveUnits] = useState<Array<Partial<PropertyUnitItem>>>([]);
  const [unitsError, setUnitsError] = useState<string | null>(null);
  const [selectedConfigId, setSelectedConfigId] = useState<string>(
    property.flatConfigs[0]?.id || ''
  );
  const [selectedFloorPlanUnitId, setSelectedFloorPlanUnitId] = useState<string | null>(
    null
  );
  const [selectedFloorLevel, setSelectedFloorLevel] =
    useState<FloorLevelFilter>('Ground Floor');
  const [liveFlatConfigs, setLiveFlatConfigs] = useState<FlatConfig[]>(
    property.flatConfigs
  );
  const [liveTowers, setLiveTowers] = useState(property.towers);
  const [calculatingCarpetConfigId, setCalculatingCarpetConfigId] = useState<
    string | null
  >(null);
  const [carpetCalcError, setCarpetCalcError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState<number>(1);
  const [isProjectChatOpen, setIsProjectChatOpen] = useState(false);

  const resolved3DWalkthrough = useMemo(
    () => resolve3DWalkthroughEmbed(property.virtualTourUrl),
    [property.virtualTourUrl]
  );
  const resolvedVideoAsset = useMemo(
    () => resolveVideoEmbed(property.walkthroughVideoUrl),
    [property.walkthroughVideoUrl]
  );

  const [tourMode, setTourMode] = useState<VirtualTourMode>(() =>
    property.virtualTourUrl && resolve3DWalkthroughEmbed(property.virtualTourUrl)
      ? '3d_walkthrough'
      : property.walkthroughVideoUrl && resolveVideoEmbed(property.walkthroughVideoUrl)
        ? 'video'
        : 'panorama'
  );
  const tourViewportRef = useRef<HTMLDivElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  // Inquiry form state (shared with PropertyInquirySidebar)
  const [preferredConfig, setPreferredConfig] = useState(
    property.flatConfigs[0]?.label || ''
  );
  const [message, setMessage] = useState('');
  const [unitSelectionEpoch, setUnitSelectionEpoch] = useState(0);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [costSheetTower, setCostSheetTower] = useState<string>(
    property.towers[0]?.name || 'Tower A'
  );
  const [costSheetFloor, setCostSheetFloor] = useState<number>(
    property.propertyType === 'Plot' || property.propertyType === 'Villa' ? 0 : 5
  );
  const [costSheetMode, setCostSheetMode] = useState<'single' | 'compare'>('single');
  const [costSheetUnitId, setCostSheetUnitId] = useState<string>('');
  const [costSheetSellerFilter, setCostSheetSellerFilter] = useState<
    'all' | UnitSellerCategory
  >('all');
  const [showBuyerAvailableUnitsInline, setShowBuyerAvailableUnitsInline] =
    useState<boolean>(false);
  const [showInquirySection, setShowInquirySection] = useState<boolean>(false);
  const [costSheetPlan, setCostSheetPlan] = useState<PaymentPlanOption | 'default'>(
    'default'
  );
  const [compareUnitIds, setCompareUnitIds] = useState<string[]>([]);
  const [compareFocusUnitId, setCompareFocusUnitId] = useState<string | null>(null);
  const [costSheetFeedback, setCostSheetFeedback] = useState<string | null>(null);
  const shareResetTimerRef = useRef<number | null>(null);
  const costSheetTimerRef = useRef<number | null>(null);
  const officialDocsSectionRef = useRef<HTMLDivElement | null>(null);
  const inquirySectionRef = useRef<HTMLDivElement | null>(null);
  const overviewScheduleRef = useRef<HTMLDivElement | null>(null);
  const tabsNavRef = useRef<HTMLElement | null>(null);
  const tabsScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Partial<Record<DetailTab, HTMLButtonElement | null>>>({});
  const sectionRefs = useRef<Partial<Record<DetailTab, HTMLElement | null>>>({});
  const programmaticScrollUntilRef = useRef<number>(0);

  const [mountedHeavySections, setMountedHeavySections] = useState<{
    virtual_tour: boolean;
    units: boolean;
    rera_docs: boolean;
    location: boolean;
  }>(() => ({
    virtual_tour: initialTab === 'virtual_tour',
    units: initialTab === 'units',
    rera_docs: initialTab === 'rera_docs',
    location: initialTab === 'location',
  }));

  const reraValidation = useMemo(
    () => validateReraNumber(property.reraId, property.city),
    [property.reraId, property.city]
  );
  const hasValidReraId =
    Boolean(reraValidation.normalizedId) &&
    (reraValidation.status === 'valid' || reraValidation.status === 'warning');

  const [reraQrDataUrl, setReraQrDataUrl] = useState<string>('');
  const [officialDocsLoading, setOfficialDocsLoading] = useState(false);
  const [officialDocsError, setOfficialDocsError] = useState<string | null>(null);
  const [officialDocsData, setOfficialDocsData] =
    useState<ReraDocumentsApiPayload | null>(null);
  const [showOfficialDocsList, setShowOfficialDocsList] = useState(false);
  const [selectedOfficialDoc, setSelectedOfficialDoc] =
    useState<ReraPortalDocumentItem | null>(null);
  const [selectedViewerTarget, setSelectedViewerTarget] =
    useState<ReraViewerTarget | null>(null);

  const reraQrTargetValue = useMemo(() => {
    if (!hasValidReraId) return '';
    if (isSafeHttpUrl(reraValidation.portalUrl)) {
      try {
        const u = new URL(reraValidation.portalUrl);
        if (!u.searchParams.has('reraNo')) {
          u.searchParams.set('reraNo', reraValidation.normalizedId);
        }
        return u.toString();
      } catch {
        return reraValidation.normalizedId;
      }
    }
    return reraValidation.normalizedId;
  }, [hasValidReraId, reraValidation.portalUrl, reraValidation.normalizedId]);

  useEffect(() => {
    if (!hasValidReraId || !reraQrTargetValue) {
      setReraQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(reraQrTargetValue, {
      width: 160,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setReraQrDataUrl(url);
      })
      .catch(() => {
        if (active) setReraQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [hasValidReraId, reraQrTargetValue]);

  const handleViewOfficialDocuments = async (options?: {
    forceRefresh?: boolean;
    scrollToCard?: boolean;
  }) => {
    if (!hasValidReraId) return;
    setShowOfficialDocsList(true);
    setOfficialDocsError(null);

    if (options?.scrollToCard) {
      if (!ENABLE_OVERVIEW_RERA_CARD) {
        programmaticScrollUntilRef.current = Date.now() + 850;
        setActiveTab('rera_docs');
        setMountedHeavySections((prev) =>
          prev.rera_docs ? prev : { ...prev, rera_docs: true }
        );
        window.setTimeout(() => {
          sectionRefs.current.rera_docs?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 40);
      } else {
        if (activeTab !== 'elevations') {
          programmaticScrollUntilRef.current = Date.now() + 850;
          setActiveTab('elevations');
        }
        window.setTimeout(() => {
          officialDocsSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 60);
      }
    }

    if (officialDocsData && !options?.forceRefresh) {
      return;
    }

    setOfficialDocsLoading(true);
    try {
      const data = await fetchReraDocumentsApi({
        reraId: reraValidation.normalizedId,
        title: property.title,
        developer: property.developer,
        city: property.city,
        authorityHint: reraValidation.authorityShort,
      });
      setOfficialDocsData(data);
    } catch (err) {
      setOfficialDocsError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch official RERA documents.'
      );
    } finally {
      setOfficialDocsLoading(false);
    }
  };

  useEffect(() => {
    const startTab = initialTab || 'elevations';
    setActiveTab(startTab);
    setMountedHeavySections({
      virtual_tour: startTab === 'virtual_tour',
      units: startTab === 'units',
      rera_docs: startTab === 'rera_docs',
      location: startTab === 'location',
    });
    setLiveFlatConfigs(property.flatConfigs);
    setLiveTowers(property.towers);
    setSelectedConfigId(property.flatConfigs[0]?.id || '');
    setSelectedFloorPlanUnitId(null);
    setPreferredConfig(property.flatConfigs[0]?.label || '');
    setSelectedFloorLevel('Ground Floor');
    setShareStatus('idle');
    setCarpetCalcError(null);
    setCalculatingCarpetConfigId(null);
    setOfficialDocsLoading(false);
    setOfficialDocsError(null);
    setOfficialDocsData(null);
    setShowOfficialDocsList(false);
    setSelectedOfficialDoc(null);
    setSelectedViewerTarget(null);
    setCostSheetTower(
      property.towers[0]?.name ||
        (property.propertyType === 'Plot'
          ? 'Phase A'
          : property.propertyType === 'Villa'
            ? 'Cluster East'
            : 'Tower A')
    );
    setCostSheetFloor(
      property.propertyType === 'Plot' || property.propertyType === 'Villa' ? 0 : 5
    );
    setCostSheetMode('single');
    setCostSheetUnitId('');
    setShowBuyerAvailableUnitsInline(false);
    setShowInquirySection(false);
    setCostSheetPlan('default');
    setCompareUnitIds([]);
    setCompareFocusUnitId(null);
    setCostSheetFeedback(null);
    setLightboxImage(null);
    setLightboxZoom(1);
    setTourMode(
      resolved3DWalkthrough
        ? '3d_walkthrough'
        : resolvedVideoAsset
          ? 'video'
          : 'panorama'
    );
    if (typeof window !== 'undefined') {
      if (startTab !== 'elevations') {
        programmaticScrollUntilRef.current = Date.now() + 850;
        window.setTimeout(() => {
          sectionRefs.current[startTab]?.scrollIntoView({
            behavior: 'auto',
            block: 'start',
          });
        }, 80);
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    }
  }, [
    property.id,
    property.flatConfigs,
    property.towers,
    property.propertyType,
    resolved3DWalkthrough,
    resolvedVideoAsset,
    initialTab,
  ]);


  const openLightbox = (url: string, title: string) => {
    setLightboxImage({ url, title });
    setLightboxZoom(1);
  };

  const handleToggleEmbedFullscreen = () => {
    const el = tourViewportRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => {});
    }
  };

  const handleSelectUnitForInquiry = (unit: PropertyUnitItem) => {
    setSelectedConfigId(unit.configId);
    setPreferredConfig(unit.configLabel);
    const sellerLabel = unit.sellerType || 'Builder Unit';
    const acceptedPlans = sanitizePaymentPlansList(
      unit.paymentPlans,
      sanitizePaymentPlansList(property.paymentPlans, ['Flexible'])
    );
    setMessage(
      unit.status === 'reserved'
        ? `Requesting waitlist notification and backup availability for reserved ${sellerLabel} ${unit.unitNumber} (${unit.blockName}, ${unit.bhk}, ${unit.facing} facing, ${unit.priceFormatted}; Plans: ${acceptedPlans.join(', ')}).`
        : `Requesting availability, floor sheet, and payment schedule for ${sellerLabel} ${unit.unitNumber} (${unit.blockName}, ${unit.bhk}, ${unit.facing} facing, ${unit.priceFormatted}; Plans: ${acceptedPlans.join(', ')}).`
    );
    setUnitSelectionEpoch((n) => n + 1);
    if (activeTab === 'elevations') {
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          overviewScheduleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          phoneInputRef.current?.focus();
        }, 60);
      }
    } else {
      setShowInquirySection(true);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          inquirySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          phoneInputRef.current?.focus();
        }, 60);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (shareResetTimerRef.current !== null) {
        window.clearTimeout(shareResetTimerRef.current);
      }
      if (costSheetTimerRef.current !== null) {
        window.clearTimeout(costSheetTimerRef.current);
      }
    };
  }, []);

  const handleShare = async () => {
    const url = getCanonicalProjectUrl(property.id);
    let copied = false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    setShareStatus(copied ? 'copied' : 'error');
    if (shareResetTimerRef.current !== null) {
      window.clearTimeout(shareResetTimerRef.current);
    }
    shareResetTimerRef.current = window.setTimeout(() => {
      setShareStatus('idle');
      shareResetTimerRef.current = null;
    }, 2800);
  };

  useEffect(() => {
    let active = true;
    setLoadingMedia(true);
    setMediaError(null);
    fetchPropertyMedia(property.id, isAdmin)
      .then(async (items) => {
        const sanitized = await Promise.all(
          items.map(async (m) => {
            if (m.category !== 'elevation' || !m.imageUrl?.startsWith('data:image/')) {
              return m;
            }
            const cleanUrl = await sanitizeElevationCollageIfNeeded(m.imageUrl);
            return cleanUrl !== m.imageUrl ? { ...m, imageUrl: cleanUrl } : m;
          })
        );
        if (active) setMedia(sanitized);
      })
      .catch((err) => {
        if (active) {
          setMediaError(
            formatFirestoreErrorMessage(
              err,
              'Unable to load project media gallery from Firestore.'
            )
          );
        }
      })
      .finally(() => {
        if (active) setLoadingMedia(false);
      });
    return () => {
      active = false;
    };
  }, [property.id, isAdmin]);

  useEffect(() => {
    let active = true;
    setLiveUnits([]);
    setUnitsError(null);
    fetchPropertyUnits(property.id, isAdmin)
      .then((items) => {
        if (active) setLiveUnits(items);
      })
      .catch((err) => {
        if (active) {
          setLiveUnits([]);
          setUnitsError(
            formatFirestoreErrorMessage(
              err,
              'Unable to load persisted unit inventory from Firestore.'
            )
          );
        }
      });
    return () => {
      active = false;
    };
  }, [property.id, isAdmin]);

  const cleanedMedia = useMemo(
    () =>
      media
        .filter((m) => !isBlankOrContactTitle(m.title))
        .map((m) => ({
          ...m,
          title: sanitizeDisplayMediaTitle(m, property.propertyType),
        })),
    [media, property.propertyType]
  );

  const elevationMedia = useMemo(
    () => cleanedMedia.filter((m) => m.category === 'elevation'),
    [cleanedMedia]
  );
  const layoutMedia = useMemo(
    () => cleanedMedia.filter((m) => m.category === 'layout'),
    [cleanedMedia]
  );
  const floorPlanMedia = useMemo(
    () => cleanedMedia.filter((m) => m.category === 'floor_plan'),
    [cleanedMedia]
  );

  const heroElevationItem = useMemo(() => {
    if (property.coverImage) {
      const exactMatch = cleanedMedia.find(
        (m) => m.imageUrl === property.coverImage
      );
      if (exactMatch) return exactMatch;
    }
    const targetExteriorSection =
      property.propertyType === 'Villa' ? 'villa_elevation' : 'tower_elevation';
    return (
      elevationMedia.find(
        (m) =>
          classifyDisplaySectionForMedia(m, property.propertyType) ===
          targetExteriorSection
      ) ||
      elevationMedia.find((m) => {
        const sec = classifyDisplaySectionForMedia(m, property.propertyType);
        return sec === 'tower_elevation' || sec === 'villa_elevation' || sec === 'entrance_arch';
      }) ||
      elevationMedia[0]
    );
  }, [cleanedMedia, elevationMedia, property.coverImage, property.propertyType]);

  const rawHeroCoverSrc = property.coverImage || heroElevationItem?.imageUrl || '';
  const heroCoverSrc = useCleanElevationImage(rawHeroCoverSrc);
  const heroCoverTitle =
    (property.coverImage &&
      cleanedMedia.find((m) => m.imageUrl === property.coverImage)?.title) ||
    (!property.coverImage && heroElevationItem?.title) ||
    `${property.title} Exterior Elevation`;

  const allPropertyGalleryItems = useMemo(() => {
    const ordered: Array<{ url: string; title: string }> = [];
    const seenUrls = new Set<string>();
    const pushItem = (url?: string | null, title?: string) => {
      if (!url || !url.trim() || seenUrls.has(url)) return;
      seenUrls.add(url);
      ordered.push({ url, title: title || property.title });
    };

    pushItem(heroCoverSrc, heroCoverTitle);
    for (const m of elevationMedia) pushItem(m.imageUrl, m.title);
    for (const m of layoutMedia) pushItem(m.imageUrl, m.title);
    for (const m of floorPlanMedia) pushItem(m.imageUrl, m.title);
    for (const cfg of liveFlatConfigs) {
      pushItem(cfg.floorPlanUrl, `${cfg.label} Floor Plan`);
    }
    return ordered;
  }, [
    heroCoverSrc,
    heroCoverTitle,
    elevationMedia,
    layoutMedia,
    floorPlanMedia,
    liveFlatConfigs,
    property.title,
  ]);

  useEffect(() => {
    if (!lightboxImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxImage(null);
        setLightboxZoom(1);
        return;
      }
      if (allPropertyGalleryItems.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const currentIdx = allPropertyGalleryItems.findIndex((g) => g.url === lightboxImage.url);
        if (currentIdx < 0) return;
        const nextIdx =
          e.key === 'ArrowLeft'
            ? (currentIdx - 1 + allPropertyGalleryItems.length) % allPropertyGalleryItems.length
            : (currentIdx + 1) % allPropertyGalleryItems.length;
        const target = allPropertyGalleryItems[nextIdx];
        if (target) {
          setLightboxImage({ url: target.url, title: target.title });
          setLightboxZoom(1);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxImage, allPropertyGalleryItems]);

  const layoutSectionGroups = useMemo(() => {
    const groups: Array<{ heading: string; items: PropertyMediaItem[] }> = [
      {
        heading: 'Master Site & Layout Plan',
        items: layoutMedia.filter(
          (m) =>
            classifyDisplaySectionForMedia(m, property.propertyType) === 'layout_plan'
        ),
      },
      {
        heading: 'Parks, Courtyards, Walking Tracks & Play Areas',
        items: layoutMedia.filter(
          (m) =>
            classifyDisplaySectionForMedia(m, property.propertyType) ===
            'parks_courtyards'
        ),
      },
      {
        heading: 'Location Map & Highlights',
        items: layoutMedia.filter((m) => {
          const sec = classifyDisplaySectionForMedia(m, property.propertyType);
          return sec === 'location_map' || sec === 'location_highlights';
        }),
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [layoutMedia, property.propertyType]);

  const locationBrochureMedia = useMemo(
    () =>
      layoutMedia.filter((m) => {
        const sec = classifyDisplaySectionForMedia(m, property.propertyType);
        return sec === 'location_map' || sec === 'location_highlights';
      }),
    [layoutMedia, property.propertyType]
  );

  const displayMetrics = useMemo(
    () =>
      getSanitizedPropertyMetrics(
        { ...property, flatConfigs: liveFlatConfigs },
        liveUnits
      ),
    [property, liveFlatConfigs, liveUnits]
  );

  const effectiveProperty = useMemo(
    () => ({
      ...property,
      towers: liveTowers,
      flatConfigs: liveFlatConfigs,
      minPrice: displayMetrics.minPrice,
      maxPrice: displayMetrics.maxPrice,
      priceDisplay: displayMetrics.priceDisplay,
      minAreaSqFt: displayMetrics.minAreaSqFt,
      maxAreaSqFt: displayMetrics.maxAreaSqFt,
    }),
    [property, liveTowers, liveFlatConfigs, displayMetrics]
  );

  const projectWhatsappUrl = useMemo(
    () => buildProjectWhatsAppUrl(effectiveProperty),
    [effectiveProperty]
  );

  const selectedFlatConfig = useMemo(
    () =>
      liveFlatConfigs.find((f) => f.id === selectedConfigId) ||
      liveFlatConfigs[0],
    [liveFlatConfigs, selectedConfigId]
  );

  const isVilla = property.propertyType === 'Villa';
  const isPlot = property.propertyType === 'Plot';

  const handleCalculateCarpetAreaForConfig = async (configId: string) => {
    const targetCfg =
      liveFlatConfigs.find((c) => c.id === configId) || selectedFlatConfig;
    if (!targetCfg || isPlot) return;

    const imageUrls = collectFloorPlanImagesForConfig(
      targetCfg,
      floorPlanMedia,
      property.propertyType
    );
    if (imageUrls.length === 0) {
      setCarpetCalcError(
        `No floor plan image attached for ${targetCfg.label} to calculate carpet area.`
      );
      return;
    }

    setCalculatingCarpetConfigId(targetCfg.id);
    setCarpetCalcError(null);
    try {
      const calc = await calculateCarpetAreaFromFloorPlanApi({
        imageUrls,
        unitLabel: targetCfg.label,
        bhk: targetCfg.bhk,
        superBuiltUpSqFt: targetCfg.superBuiltUpSqFt,
        propertyType: property.propertyType,
      });

      const nextConfigs = liveFlatConfigs.map((cfg) =>
        cfg.id === targetCfg.id
          ? {
              ...cfg,
              carpetAreaSqFt: calc.carpetAreaSqFt,
              carpetAreaRooms: calc.rooms,
              carpetAreaSource: calc.source,
            }
          : cfg
      );
      setLiveFlatConfigs(nextConfigs);

      if (isAdmin && user) {
        await updatePropertyFlatConfigs(property.id, nextConfigs).catch(() => {});
      }
    } catch (err) {
      setCarpetCalcError(
        err instanceof Error
          ? err.message
          : 'Failed to calculate carpet area from floor plan.'
      );
    } finally {
      setCalculatingCarpetConfigId(null);
    }
  };

  const resolvedInventoryUnits = useMemo(() => {
    const baseInv = buildPropertyUnitInventory(effectiveProperty, liveUnits);
    return applyCostSheetAvailabilityOverrides(baseInv.units, effectiveProperty).units;
  }, [effectiveProperty, liveUnits]);

  const resaleInventoryUnits = useMemo(
    () =>
      resolvedInventoryUnits.filter(
        (u) => u.sellerType === 'Resale' && u.status !== 'sold'
      ),
    [resolvedInventoryUnits]
  );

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

  const selectedFloorPlanUnit = useMemo(
    () =>
      selectedFloorPlanUnitId
        ? resolvedInventoryUnits.find((u) => u.id === selectedFloorPlanUnitId) || null
        : null,
    [resolvedInventoryUnits, selectedFloorPlanUnitId]
  );

  const effectiveConfigForFloorPlan = useMemo(() => {
    if (selectedFloorPlanUnit) {
      return (
        findMatchingFlatConfigForUnit(selectedFloorPlanUnit, liveFlatConfigs) ||
        selectedFlatConfig
      );
    }
    return selectedFlatConfig;
  }, [selectedFloorPlanUnit, liveFlatConfigs, selectedFlatConfig]);

  const selectedCostSheetUnit = useMemo(
    () =>
      costSheetUnitId
        ? resolvedInventoryUnits.find((u) => u.id === costSheetUnitId) || null
        : null,
    [resolvedInventoryUnits, costSheetUnitId]
  );

  const hasNonBuilderSellerUnits = useMemo(
    () =>
      resolvedInventoryUnits.some(
        (u) => u.sellerType && u.sellerType !== 'Builder Unit'
      ),
    [resolvedInventoryUnits]
  );

  const costSheetCategoryCounts = useMemo(() => {
    const counts: Record<'all' | UnitSellerCategory, number> = {
      all: 0,
      'Builder Unit': 0,
      'Investor Unit': 0,
      'Landlord Unit': 0,
      Resale: 0,
    };
    for (const u of resolvedInventoryUnits) {
      if (u.status !== 'available') continue;
      const seller = u.sellerType || 'Builder Unit';
      counts.all += 1;
      counts[seller] += 1;
    }
    return counts;
  }, [resolvedInventoryUnits]);

  const filteredCostSheetUnits = useMemo(() => {
    if (costSheetSellerFilter === 'all') return resolvedInventoryUnits;
    return resolvedInventoryUnits.filter(
      (u) => (u.sellerType || 'Builder Unit') === costSheetSellerFilter
    );
  }, [resolvedInventoryUnits, costSheetSellerFilter]);

  const applyBuyerPickedUnit = (picked: PropertyUnitItem) => {
    setCostSheetUnitId(picked.id);
    if (picked.configId) setSelectedConfigId(picked.configId);
    setCostSheetTower(picked.blockName);
    setCostSheetFloor(picked.floorNumber);
    const unitFirstPlan = sanitizePaymentPlansList(picked.paymentPlans)[0];
    if (unitFirstPlan) setCostSheetPlan(unitFirstPlan);
  };

  const handleBuyerSellerCategoryChange = (cat: 'all' | UnitSellerCategory) => {
    setCostSheetSellerFilter(cat);
    if (cat !== 'all') {
      const firstAvail = resolvedInventoryUnits.find(
        (u) =>
          u.status === 'available' && (u.sellerType || 'Builder Unit') === cat
      );
      if (firstAvail) {
        applyBuyerPickedUnit(firstAvail);
      }
    }
  };

  const detailSimilarFeed = useMemo(
    () =>
      computeSimilarProperties({
        allProperties: allProperties || [],
        filters: activeFilters,
        recentSearches,
        recentlyViewedIds,
        savedIds,
        compareIds,
        anchorProperty: effectiveProperty,
        limit: 3,
      }),
    [
      allProperties,
      activeFilters,
      recentSearches,
      recentlyViewedIds,
      savedIds,
      compareIds,
      effectiveProperty,
    ]
  );

  const generatedBuyerCostSheet = useMemo(
    () =>
      buildGeneratedCostSheet({
        property: effectiveProperty,
        towerName: selectedCostSheetUnit?.blockName || costSheetTower,
        unitNumber: selectedCostSheetUnit?.unitNumber,
        floorNumber: selectedCostSheetUnit?.floorNumber ?? costSheetFloor,
        config: selectedFlatConfig,
        unit: selectedCostSheetUnit,
        paymentPlan: costSheetPlan === 'default' ? undefined : costSheetPlan,
      }),
    [
      effectiveProperty,
      costSheetTower,
      costSheetFloor,
      selectedFlatConfig,
      selectedCostSheetUnit,
      costSheetPlan,
    ]
  );

  const buyerWhatsappShareUrl = useMemo(() => {
    const url = typeof window !== 'undefined' ? window.location.href : undefined;
    return buildWhatsAppShareUrl(generatedBuyerCostSheet, url);
  }, [generatedBuyerCostSheet]);

  const canNativeSharePdf = useMemo(() => canSharePdfFileNatively(), []);

  const handleDownloadBuyerCostSheetPdf = () => {
    downloadCostSheetPdf(generatedBuyerCostSheet);
    setCostSheetFeedback(
      `Downloaded ${generatedBuyerCostSheet.propertyTitle} (${generatedBuyerCostSheet.configLabel}) Cost Sheet PDF.`
    );
    if (costSheetTimerRef.current !== null) {
      window.clearTimeout(costSheetTimerRef.current);
    }
    costSheetTimerRef.current = window.setTimeout(
      () => setCostSheetFeedback(null),
      3500
    );
  };

  const handleShareBuyerCostSheetPdf = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : undefined;
    const outcome = await shareCostSheetPdfNatively(generatedBuyerCostSheet, url);
    if (outcome === 'shared') {
      setCostSheetFeedback('Cost Sheet PDF shared.');
    }
  };

  const hasVillaFloorLevels = useMemo(() => {
    if (!isVilla) return false;
    const cfg = effectiveConfigForFloorPlan || selectedFlatConfig;
    if (
      cfg?.groundFloorPlanUrl ||
      cfg?.firstFloorPlanUrl ||
      cfg?.secondFloorPlanUrl
    ) {
      return true;
    }
    return floorPlanMedia.some((m) => Boolean(m.floorLevel));
  }, [isVilla, effectiveConfigForFloorPlan, selectedFlatConfig, floorPlanMedia]);

  const matchingFloorPlanImage = useMemo(
    () =>
      resolveExactFloorPlanForConfig({
        config: effectiveConfigForFloorPlan || selectedFlatConfig,
        floorPlanMedia,
        propertyType: property.propertyType,
        selectedFloorLevel,
        totalConfigsCount: liveFlatConfigs.length,
      }),
    [
      effectiveConfigForFloorPlan,
      selectedFlatConfig,
      floorPlanMedia,
      property.propertyType,
      selectedFloorLevel,
      liveFlatConfigs.length,
    ]
  );

  const plotRangeSummary = useMemo(() => {
    const sqYds = (effectiveProperty.flatConfigs || [])
      .map((c) => Number(c.plotSizeSqYards))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (sqYds.length > 0) {
      const minYd = Math.min(...sqYds);
      const maxYd = Math.max(...sqYds);
      return minYd === maxYd
        ? `${minYd.toLocaleString()} Sq.Yds`
        : `${minYd.toLocaleString()}–${maxYd.toLocaleString()} Sq.Yds`;
    }
    const minYd = Math.round(displayMetrics.minAreaSqFt / 9);
    const maxYd = Math.round(displayMetrics.maxAreaSqFt / 9);
    if (minYd > 0) {
      return minYd === maxYd
        ? `${minYd.toLocaleString()} Sq.Yds`
        : `${minYd.toLocaleString()}–${maxYd.toLocaleString()} Sq.Yds`;
    }
    return displayMetrics.minAreaSqFt > 0
      ? `${displayMetrics.minAreaSqFt.toLocaleString()}–${displayMetrics.maxAreaSqFt.toLocaleString()} sq.ft.`
      : 'Size on Request';
  }, [effectiveProperty.flatConfigs, displayMetrics.minAreaSqFt, displayMetrics.maxAreaSqFt]);

  const granularDossier = useMemo(
    () => computeAssetGranularDossier(property, allProperties || [property]),
    [property, allProperties]
  );

  const tabClass = (tab: DetailTab) =>
    `px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
      activeTab === tab
        ? 'border-teal-700 text-teal-800'
        : 'border-transparent text-slate-600 hover:text-slate-950'
    }`;

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

  const switchDetailTab = useCallback((tab: DetailTab) => {
    programmaticScrollUntilRef.current = Date.now() + 850;
    setActiveTab(tab);
    if (
      tab === 'virtual_tour' ||
      tab === 'units' ||
      tab === 'rera_docs' ||
      tab === 'location'
    ) {
      setMountedHeavySections((prev) =>
        prev[tab] ? prev : { ...prev, [tab]: true }
      );
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const targetEl = sectionRefs.current[tab];
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 40);
    }
  }, []);

  // Pre-mount heavy sub-sections (360 WebGL, live unit listener, RERA fetch, Google Map) just before scrolling into view
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      setMountedHeavySections({
        virtual_tour: true,
        units: true,
        rera_docs: true,
        location: true,
      });
      return;
    }

    const targets: Array<{
      key: 'virtual_tour' | 'units' | 'rera_docs' | 'location';
      el: HTMLElement | null | undefined;
    }> = [
      { key: 'virtual_tour', el: sectionRefs.current.virtual_tour },
      { key: 'units', el: sectionRefs.current.units },
      { key: 'rera_docs', el: sectionRefs.current.rera_docs },
      { key: 'location', el: sectionRefs.current.location },
    ];

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const match = targets.find((t) => t.el === entry.target);
          if (match) {
            setMountedHeavySections((prev) =>
              prev[match.key] ? prev : { ...prev, [match.key]: true }
            );
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '700px 0px' }
    );

    for (const item of targets) {
      if (item.el) observer.observe(item.el);
    }

    return () => observer.disconnect();
  }, [property.id]);

  // Continuous Scroll-Spy: highlight the sticky tab corresponding to the section currently being read
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;

    const updateActiveFromScroll = () => {
      rafId = null;
      if (Date.now() < programmaticScrollUntilRef.current) return;

      const navBottom = tabsNavRef.current
        ? tabsNavRef.current.getBoundingClientRect().bottom
        : 126;
      const triggerY = navBottom + 44;

      const orderedTabs: DetailTab[] = [
        'elevations',
        'virtual_tour',
        'layout',
        'floor_plans',
        'specifications',
        'units',
        'timeline',
        'cost_sheet',
        'mortgage',
        'intelligence',
        'rera_docs',
        'location',
        ...(property.isGroupBuyEnabled ? (['group_buy'] as DetailTab[]) : []),
      ];

      const isNearDocBottom =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 60;

      let current: DetailTab = orderedTabs[0];
      if (isNearDocBottom) {
        current = orderedTabs[orderedTabs.length - 1];
      } else {
        for (const tabKey of orderedTabs) {
          const el = sectionRefs.current[tabKey];
          if (!el) continue;
          if (el.getBoundingClientRect().top <= triggerY) {
            current = tabKey;
          }
        }
      }

      setActiveTab((prev) => (prev === current ? prev : current));
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateActiveFromScroll);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [property.id, property.isGroupBuyEnabled]);

  // Keep the active sticky tab visible inside the horizontal tab scroller without disturbing vertical page scroll
  useEffect(() => {
    const container = tabsScrollContainerRef.current;
    const btn = tabButtonRefs.current[activeTab];
    if (!container || !btn) return;

    const containerRect = container.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const offsetLeft = btnRect.left - containerRect.left + container.scrollLeft;
    const targetLeft = Math.max(
      0,
      offsetLeft - container.clientWidth / 2 + btn.clientWidth / 2
    );

    if (
      btnRect.left < containerRect.left + 8 ||
      btnRect.right > containerRect.right - 8
    ) {
      container.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
  }, [activeTab]);

  const heroMosaicSlots = allPropertyGalleryItems.slice(0, 5);
  const extraGalleryCount = Math.max(0, allPropertyGalleryItems.length - 5);

  const renderSectionTransitionFooter = (
    currentLabel: string,
    nextTab: DetailTab | null,
    nextLabel: string | null
  ) => {
    if (!nextTab || !nextLabel) {
      return (
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs text-slate-500">
          <span className="text-[11px] text-slate-400">
            End of {property.title} project details
          </span>
          <button
            type="button"
            onClick={() => switchDetailTab('elevations')}
            className="inline-flex items-center gap-1.5 font-semibold text-teal-700 hover:text-teal-900 transition-colors cursor-pointer group"
          >
            <span>Back to Overview</span>
            <ArrowUp className="w-3.5 h-3.5 group-hover:-translate-y-0.5 transition-transform" />
          </button>
        </div>
      );
    }

    return (
      <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs text-slate-500">
        <span className="text-[11px] text-slate-400">
          Scroll down or click to advance to next area
        </span>
        <button
          type="button"
          onClick={() => switchDetailTab(nextTab)}
          className="inline-flex items-center gap-1.5 font-semibold text-teal-700 hover:text-teal-900 transition-colors cursor-pointer group"
        >
          <span>Continue to {nextLabel}</span>
          <ArrowDown className="w-3.5 h-3.5 group-hover:translate-y-0.5 transition-transform" />
        </button>
      </div>
    );
  };

  return (
    <div className="bg-[#F8F9FA] flex-1">
      {/* Full-Page Editorial Property Header + 5-Tile Architectural Bento Gallery */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-4 pb-6 space-y-4">
          {/* Row 1: Breadcrumb Trail & RERA / Updated Meta */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-teal-800 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Home
              </button>
              <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
              {(() => {
                const taxLinks = getProjectDiscoveryTaxonomyLinks(property);
                const citySlug = slugifyEntity(
                  taxLinks.cityLabel.toLowerCase() === 'bangalore'
                    ? 'Bengaluru'
                    : taxLinks.cityLabel
                );
                const locSlug = taxLinks.localityPath
                  ? taxLinks.localityPath.replace(/^\/areas\//, '')
                  : null;
                return (
                  <>
                    <a
                      href={taxLinks.cityPath}
                      onClick={(e) => {
                        if (onOpenCity) {
                          e.preventDefault();
                          onOpenCity(citySlug);
                        }
                      }}
                      className="hover:text-teal-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      {property.city}
                    </a>
                    <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                    {taxLinks.localityPath && locSlug ? (
                      <a
                        href={taxLinks.localityPath}
                        onClick={(e) => {
                          if (onOpenLocality) {
                            e.preventDefault();
                            onOpenLocality(locSlug);
                          }
                        }}
                        className="hover:text-teal-800 transition-colors truncate max-w-[180px]"
                      >
                        {property.locality}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => switchDetailTab('location')}
                        className="hover:text-teal-800 transition-colors truncate max-w-[180px]"
                      >
                        {property.locality}
                      </button>
                    )}
                  </>
                );
              })()}
              <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="text-teal-700 font-medium truncate max-w-[240px]">
                {property.title}
              </span>
            </nav>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {property.reraId && (
                <button
                  type="button"
                  onClick={() => switchDetailTab('rera_docs')}
                  className="inline-flex items-center gap-1 font-mono-nums text-[11px] text-teal-800 hover:underline font-medium"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                  RERA: {property.reraId}
                </button>
              )}
              <span className="text-[11px] text-slate-500 font-mono-nums">
                Possession: {formatPropertyPossessionMonthYear(property)}
              </span>
            </div>
          </div>

          {/* Row 2: Title & Builder/Locality Left — Share + Price + Tour + Live Chat Right */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <h1
                id="property-detail-title"
                className="font-display text-2xl sm:text-[32px] leading-tight font-bold tracking-tight text-[#0F2942] [text-wrap:balance]"
              >
                {property.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-600">
                <Building2 className="w-4 h-4 text-[#165178] shrink-0" />
                <span>
                  By{' '}
                  <button
                    type="button"
                    onClick={() => switchDetailTab('elevations')}
                    className="underline underline-offset-2 font-medium text-slate-800 hover:text-teal-800 transition-colors"
                  >
                    {property.developer}
                  </button>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => switchDetailTab('location')}
                  className="underline underline-offset-2 text-slate-700 hover:text-teal-800 transition-colors text-left"
                >
                  {property.locality}, {property.city}
                </button>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-slate-500">
                  {property.propertyType} · {property.possessionStatus}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-start sm:items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="Share property URL"
                title={shareStatus === 'copied' ? 'Link copied!' : 'Share property'}
                className={`w-10 h-10 rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                  shareStatus === 'copied'
                    ? 'bg-teal-50 border-teal-600 text-teal-800'
                    : shareStatus === 'error'
                      ? 'bg-red-50 border-red-300 text-red-700'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                {shareStatus === 'copied' ? (
                  <Check className="w-4 h-4 text-teal-700" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
              </button>

              <div className="flex flex-col sm:items-end gap-2">
                <div className="flex items-baseline gap-1.5 flex-wrap sm:justify-end">
                  <span className="font-mono-nums text-xl sm:text-[26px] leading-none font-bold text-[#0F2942]">
                    {displayMetrics.priceDisplay}
                  </span>
                  {displayMetrics.minPrice > 0 && (
                    <span className="text-xs font-semibold text-[#0F2942]">
                      All inc.
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTab === 'elevations' && overviewScheduleRef.current) {
                        overviewScheduleRef.current.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        });
                      } else {
                        setShowInquirySection(true);
                        if (typeof window !== 'undefined') {
                          window.setTimeout(() => {
                            inquirySectionRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'start',
                            });
                          }, 60);
                        }
                      }
                    }}
                    className="h-9 px-4 rounded-md bg-[#165178] hover:bg-[#113f5e] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Monitor className="w-3.5 h-3.5 shrink-0" />
                    <span aria-hidden="true" className="text-white/50">
                      |
                    </span>
                    <Car className="w-3.5 h-3.5 shrink-0" />
                    <span>Tour</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsProjectChatOpen(true)}
                    className="h-9 px-3.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                    <span>Ask Project AI</span>
                  </button>

                  <a
                    href={projectWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-4 rounded-md bg-[#0B875B] hover:bg-[#086d49] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Live Chat</span>
                  </a>

                  {property.microsite?.enabled && onOpenMicrosite && (
                    <button
                      type="button"
                      onClick={() => onOpenMicrosite(property)}
                      className="h-9 px-3.5 rounded-md bg-slate-900 hover:bg-slate-800 text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span>Project Website</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: 5-Tile Architectural Photo Bento Mosaic (1 Large Left + 2x2 Grid Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Main Left Hero Photo */}
            <div className="lg:col-span-6 relative h-[280px] sm:h-[380px] lg:h-[440px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 group">
              {heroMosaicSlots[0]?.url ? (
                <img
                  src={heroMosaicSlots[0].url}
                  alt={heroMosaicSlots[0].title}
                  referrerPolicy="no-referrer"
                  onClick={() =>
                    openLightbox(heroMosaicSlots[0].url, heroMosaicSlots[0].title)
                  }
                  className="w-full h-full object-cover object-[center_35%] cursor-zoom-in group-hover:scale-[1.01] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400">
                  <Building2 className="w-10 h-10 mb-2" />
                  <span className="text-xs font-medium">{property.title}</span>
                </div>
              )}

              {/* Top-Right Save / Heart Icon */}
              <button
                type="button"
                onClick={() => onToggleSave(property)}
                aria-label={isSaved ? 'Remove from saved properties' : 'Save property'}
                title={isSaved ? 'Saved' : 'Save property'}
                className={`absolute top-3 right-3 w-9 h-9 rounded-full flex items-center justify-center transition-colors backdrop-blur-xs border ${
                  isSaved
                    ? 'bg-rose-600 border-rose-600 text-white shadow-sm'
                    : 'bg-slate-950/35 border-white/40 text-white hover:bg-slate-950/60'
                }`}
              >
                <Heart className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
              </button>

              {/* Bottom-Right Quick Virtual Tour & Video Walkthrough Buttons */}
              <div className="absolute bottom-3 right-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTourMode(resolved3DWalkthrough ? '3d_walkthrough' : 'panorama');
                    switchDetailTab('virtual_tour');
                  }}
                  aria-label="Open 360 Virtual Tour"
                  title="360° & 3D Virtual Tour"
                  className="w-9 h-9 rounded-full bg-[#0F2942]/85 hover:bg-[#0F2942] border border-white/30 text-white flex items-center justify-center shadow-md transition-colors"
                >
                  <View className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTourMode(resolvedVideoAsset ? 'video' : 'panorama');
                    switchDetailTab('virtual_tour');
                  }}
                  aria-label="Play Video Walkthrough"
                  title={resolvedVideoAsset ? 'Watch Video Walkthrough' : 'Virtual Tour'}
                  className="w-9 h-9 rounded-full bg-[#0F2942]/85 hover:bg-[#0F2942] border border-white/30 text-white flex items-center justify-center shadow-md transition-colors"
                >
                  <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                </button>
              </div>
            </div>

            {/* Right 2x2 Grid Tiles */}
            <div className="lg:col-span-6 grid grid-cols-2 grid-rows-2 gap-3 h-[260px] sm:h-[340px] lg:h-[440px]">
              {[1, 2, 3, 4].map((slotIdx) => {
                const slot = heroMosaicSlots[slotIdx];
                const isLastMoreTile = slotIdx === 4;
                const fallbackItem = heroMosaicSlots[slotIdx % Math.max(1, heroMosaicSlots.length)];
                const displaySlot = slot || fallbackItem;

                return (
                  <button
                    key={`mosaic-slot-${slotIdx}`}
                    type="button"
                    onClick={() => {
                      if (displaySlot) {
                        openLightbox(displaySlot.url, displaySlot.title);
                      }
                    }}
                    className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 group text-left cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                  >
                    {displaySlot?.url ? (
                      <img
                        src={displaySlot.url}
                        alt={displaySlot.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400">
                        <Building2 className="w-6 h-6" />
                      </div>
                    )}

                    {isLastMoreTile && (
                      <div className="absolute inset-0 bg-slate-950/55 group-hover:bg-slate-950/65 transition-colors flex flex-col items-center justify-center text-white px-2 text-center">
                        <span className="font-mono-nums text-sm sm:text-base font-bold tracking-tight">
                          {extraGalleryCount > 0
                            ? `${extraGalleryCount}+ more`
                            : `View ${allPropertyGalleryItems.length} photos`}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Sticky Segregated Document Tabs */}
      <nav
        ref={tabsNavRef}
        aria-label="Property detail sections"
        className="sticky top-[106px] md:top-16 z-30 bg-white/95 backdrop-blur border-b border-slate-200"
      >
        <div
          ref={tabsScrollContainerRef}
          className="max-w-[1440px] mx-auto px-4 sm:px-6 flex items-center gap-2 overflow-x-auto"
        >
          <button
            ref={(el) => {
              tabButtonRefs.current.elevations = el;
            }}
            type="button"
            onClick={() => switchDetailTab('elevations')}
            className={tabClass('elevations')}
          >
            Overview &amp; Gallery
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.virtual_tour = el;
            }}
            type="button"
            onClick={() => switchDetailTab('virtual_tour')}
            className={tabClass('virtual_tour')}
          >
            Virtual Tour
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.layout = el;
            }}
            type="button"
            onClick={() => switchDetailTab('layout')}
            className={tabClass('layout')}
          >
            {isVilla || isPlot ? 'Master Layout & Roads' : 'Master Layout & Towers'}
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.floor_plans = el;
            }}
            type="button"
            onClick={() => switchDetailTab('floor_plans')}
            className={tabClass('floor_plans')}
          >
            {isPlot
              ? 'Plot Sizes & Facings'
              : isVilla
                ? 'Villa Floor Plans & Specs'
                : 'Flat Floor Plans & Sizes'}
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.specifications = el;
            }}
            type="button"
            onClick={() => switchDetailTab('specifications')}
            className={tabClass('specifications')}
          >
            Specifications
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.units = el;
            }}
            type="button"
            onClick={() => switchDetailTab('units')}
            className={tabClass('units')}
          >
            Units
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.timeline = el;
            }}
            type="button"
            onClick={() => switchDetailTab('timeline')}
            className={tabClass('timeline')}
          >
            Construction Progress
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.cost_sheet = el;
            }}
            type="button"
            onClick={() => switchDetailTab('cost_sheet')}
            className={tabClass('cost_sheet')}
          >
            Cost Sheet &amp; Payment
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.mortgage = el;
            }}
            type="button"
            onClick={() => switchDetailTab('mortgage')}
            className={tabClass('mortgage')}
          >
            Mortgage Calculator
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.intelligence = el;
            }}
            type="button"
            onClick={() => switchDetailTab('intelligence')}
            className={tabClass('intelligence')}
          >
            Granular Intelligence
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.rera_docs = el;
            }}
            type="button"
            onClick={() => switchDetailTab('rera_docs')}
            className={tabClass('rera_docs')}
          >
            RERA &amp; Docs
          </button>
          <button
            ref={(el) => {
              tabButtonRefs.current.location = el;
            }}
            type="button"
            onClick={() => switchDetailTab('location')}
            className={tabClass('location')}
          >
            Location Highlights &amp; Map
          </button>
          {property.isGroupBuyEnabled && (
            <button
              ref={(el) => {
                tabButtonRefs.current.group_buy = el;
              }}
              type="button"
              onClick={() => switchDetailTab('group_buy')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                activeTab === 'group_buy'
                  ? 'border-amber-600 text-amber-700 bg-amber-50/50'
                  : 'border-transparent text-amber-800 hover:text-amber-950'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-amber-600" /> Group Buy ({property.groupBuyMaxSavings || 'Save up to ₹9.8L'})
            </button>
          )}
        </div>
      </nav>

      {/* Full-Page Continuous Property Showcase Content */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        <section
          id="section-elevations"
          ref={(el) => {
            sectionRefs.current.elevations = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-8 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
                {/* Key Architectural Specifications & Quick Verification Strip */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-100">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 flex-1">
                    <div>
                      <p className="text-[11px] text-slate-500">All-Inclusive Price</p>
                      <p className="font-mono-nums text-sm sm:text-base font-semibold text-slate-950 mt-0.5">
                        {displayMetrics.priceDisplay}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">
                        {isPlot ? 'Plot Sizes' : isVilla ? 'Villa Sizes' : 'Flat Sizes'}
                      </p>
                      <p className="font-mono-nums text-sm sm:text-base font-semibold text-slate-950 mt-0.5">
                        {isPlot
                          ? plotRangeSummary
                          : displayMetrics.minAreaSqFt > 0
                            ? displayMetrics.minAreaSqFt === displayMetrics.maxAreaSqFt
                              ? `${displayMetrics.minAreaSqFt.toLocaleString()} sq.ft.`
                              : `${displayMetrics.minAreaSqFt.toLocaleString()}–${displayMetrics.maxAreaSqFt.toLocaleString()} sq.ft.`
                            : 'Size on Request'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">
                        {isVilla || isPlot ? 'Land & Scale' : 'Scale & Towers'}
                      </p>
                      <p className="font-mono-nums text-sm sm:text-base font-semibold text-slate-950 mt-0.5">
                        {isVilla
                          ? `${property.landExtent ? `${property.landExtent} · ` : ''}${property.totalUnits} Villas`
                          : isPlot
                            ? `${property.landExtent ? `${property.landExtent} · ` : ''}${property.totalUnits} Plots`
                            : `${property.totalTowers} Towers · ${property.totalUnits} Units`}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Possession</p>
                      <p className="text-sm sm:text-base font-semibold text-slate-950 mt-0.5">
                        {property.possessionStatus}
                      </p>
                      <p className="font-mono-nums text-xs text-slate-600 mt-0.5">
                        {formatPropertyPossessionMonthYear(property)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasValidReraId && (
                      <button
                        type="button"
                        disabled={officialDocsLoading}
                        onClick={() =>
                          void handleViewOfficialDocuments({ scrollToCard: true })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                      >
                        {officialDocsLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-teal-700" />
                        )}
                        Official RERA Docs
                      </button>
                    )}
                    {onOpenQrScanner && (
                      <button
                        type="button"
                        onClick={() => onOpenQrScanner(property.reraId)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-teal-700 hover:text-teal-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <QrCode className="w-3.5 h-3.5 text-teal-700" />
                        Scan RERA QR
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-base font-semibold text-slate-950 mb-2">
                    Architectural Overview
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {property.description ||
                      `${property.title} by ${property.developer} located at ${property.address}.`}
                  </p>
                </div>

                {ENABLE_OVERVIEW_RERA_CARD && hasValidReraId && (
                  <div
                    ref={officialDocsSectionRef}
                    id="official-rera-documents"
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0">
                        {reraQrDataUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleViewOfficialDocuments()
                            }
                            title="Scan with phone or click to view official RERA documents"
                            className="shrink-0 p-1.5 rounded-xl bg-white border border-slate-200 hover:border-teal-700 transition-colors"
                          >
                            <img
                              src={reraQrDataUrl}
                              alt={`RERA QR Code for ${reraValidation.normalizedId}`}
                              className="w-20 h-20 rounded-md"
                            />
                          </button>
                        ) : (
                          <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                            <QrCode className="w-8 h-8 text-teal-700" />
                          </div>
                        )}

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800">
                              <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                              {reraValidation.authorityName} ({reraValidation.authorityShort})
                            </span>
                            <span className="text-[11px] text-slate-500">
                              · {reraValidation.stateName}
                            </span>
                          </div>
                          <p className="font-mono-nums text-xs sm:text-sm font-bold text-slate-950 break-all">
                            {reraValidation.normalizedId}
                          </p>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            Scan the RERA QR code or click below to fetch and inspect official RERA portal documents internally.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={officialDocsLoading}
                          onClick={() => void handleViewOfficialDocuments()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          {officialDocsLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FileText className="w-3.5 h-3.5" />
                          )}
                          {officialDocsLoading
                            ? 'Fetching Documents...'
                            : 'View Official Documents'}
                        </button>
                      </div>
                    </div>

                    {showOfficialDocsList && (
                      <div className="pt-4 border-t border-slate-200 space-y-3">
                        {officialDocsLoading && !officialDocsData && (
                          <div className="flex items-center gap-2 text-xs text-slate-600 py-2">
                            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                            Fetching official RERA records and document list from{' '}
                            {reraValidation.authorityShort}...
                          </div>
                        )}

                        {officialDocsError && (
                          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
                            <span>{officialDocsError}</span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleViewOfficialDocuments({
                                  forceRefresh: true,
                                })
                              }
                              className="font-semibold underline shrink-0"
                            >
                              Retry
                            </button>
                          </div>
                        )}

                        {officialDocsData && (
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs font-semibold text-slate-900">
                                  Official RERA &amp; Project Document List (
                                  {officialDocsData.portalDocuments.length +
                                    2 +
                                    Math.min(4, layoutMedia.length + floorPlanMedia.length)}
                                  )
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {officialDocsData.projectRecord.summary}
                                </p>
                              </div>
                              <button
                                type="button"
                                  onClick={() => {
                                    setSelectedOfficialDoc(null);
                                    setSelectedViewerTarget({ kind: 'overview' });
                                    switchDetailTab('rera_docs');
                                  }}
                                  className="text-xs font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                >
                                  Open Full Document Reader
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {officialDocsData.geminiNote && (
                                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                                  {officialDocsData.geminiNote}
                                </div>
                              )}

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {officialDocsData.portalDocuments.map((doc) => (
                                  <button
                                    key={`${doc.id}-${doc.url}`}
                                    type="button"
                                    onClick={() => {
                                      setSelectedOfficialDoc(doc);
                                      setSelectedViewerTarget({
                                        kind: 'portal_doc',
                                        doc,
                                      });
                                      switchDetailTab('rera_docs');
                                    }}
                                    className="text-left p-3 rounded-lg border border-slate-200 bg-white hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-start gap-2.5"
                                  >
                                    {doc.docType === 'pdf' ? (
                                      <FileText className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                    ) : (
                                      <Globe className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                                    )}
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-xs font-semibold text-slate-900 truncate">
                                        {doc.title}
                                      </span>
                                      <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                                        {doc.category} · {doc.sourceLabel}
                                      </span>
                                    </span>
                                  </button>
                                ))}

                                {isSafeHttpUrl(reraValidation.portalUrl) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const portalDoc: ReraPortalDocumentItem = {
                                        id: 'official_state_portal',
                                        title: `${reraValidation.authorityShort} Official Portal View`,
                                        category: 'Official Portal Record',
                                        docType: 'portal_page',
                                        url: reraValidation.portalUrl,
                                        canProxyInline: true,
                                        sourceLabel: new URL(reraValidation.portalUrl)
                                          .hostname,
                                      };
                                      setSelectedOfficialDoc(portalDoc);
                                      setSelectedViewerTarget({
                                        kind: 'portal_doc',
                                        doc: portalDoc,
                                      });
                                      switchDetailTab('rera_docs');
                                    }}
                                    className="text-left p-3 rounded-lg border border-slate-200 bg-white hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-start gap-2.5"
                                  >
                                    <Globe className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-xs font-semibold text-slate-900 truncate">
                                        {reraValidation.authorityShort} Portal Record (Inspect Internally)
                                      </span>
                                      <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                                        {reraValidation.normalizedId} · State RERA Site
                                      </span>
                                    </span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedOfficialDoc(null);
                                    setSelectedViewerTarget({
                                      kind: 'local_cost_sheet',
                                    });
                                    switchDetailTab('rera_docs');
                                  }}
                                  className="text-left p-3 rounded-lg border border-slate-200 bg-white hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-start gap-2.5"
                                >
                                  <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-xs font-semibold text-slate-900 truncate">
                                      Official Cost Sheet &amp; Payment Schedule (PDF)
                                    </span>
                                    <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                                      {property.costSheetFileName ||
                                        generatedBuyerCostSheet.quoteNumber}
                                    </span>
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedOfficialDoc(null);
                                    setSelectedViewerTarget({
                                      kind: 'local_brochure',
                                    });
                                    switchDetailTab('rera_docs');
                                  }}
                                  className="text-left p-3 rounded-lg border border-slate-200 bg-white hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-start gap-2.5"
                                >
                                  <FileCheck2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-xs font-semibold text-slate-900 truncate">
                                      Project Brochure &amp; Technical Specs
                                    </span>
                                    <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                                      {property.brochureFileName || property.title}
                                    </span>
                                  </span>
                                </button>

                                {[...layoutMedia, ...floorPlanMedia]
                                  .slice(0, 4)
                                  .map((item, idx) => (
                                    <button
                                      key={`${item.id || idx}-${item.imageUrl}`}
                                      type="button"
                                      onClick={() => {
                                        setSelectedOfficialDoc(null);
                                        setSelectedViewerTarget({
                                          kind: 'local_media',
                                          item,
                                        });
                                        switchDetailTab('rera_docs');
                                      }}
                                    className="text-left p-3 rounded-lg border border-slate-200 bg-white hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-start gap-2.5"
                                  >
                                    <Layers className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-xs font-semibold text-slate-900 truncate">
                                        {item.title}
                                      </span>
                                      <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                                        {item.category === 'layout'
                                          ? 'Sanctioned Master Layout'
                                          : item.flatConfigLabel || 'Approved Floor Plan'}
                                      </span>
                                    </span>
                                  </button>
                                ))}
                            </div>

                            {isSafeHttpUrl(reraValidation.portalUrl) && (
                              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span>
                                  Verify directly on {reraValidation.authorityName} with ID{' '}
                                  <strong className="font-mono-nums text-slate-800">
                                    {reraValidation.normalizedId}
                                  </strong>
                                </span>
                                <a
                                  href={reraValidation.portalUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Open {reraValidation.authorityShort} Search Portal
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {ENABLE_PRICE_APPRECIATION_CHART && (
                  <PriceAppreciationChart property={property} />
                )}

                {(() => {
                  const hasAmenities =
                    resolveCategorizedAmenities({
                      amenities: property.amenities,
                      categorizedAmenities: property.categorizedAmenities,
                    }).length > 0;

                  return (
                    <div className="pt-4 border-t border-slate-100">
                      <div
                        className={
                          hasAmenities
                            ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
                            : 'max-w-lg'
                        }
                      >
                        {hasAmenities && (
                          <div className="lg:col-span-7">
                            <h3 className="font-display text-base font-semibold text-slate-950 mb-3">
                              Development Amenities
                            </h3>
                            <AmenitiesGrid
                              key={property.id}
                              amenities={property.amenities}
                              categorizedAmenities={property.categorizedAmenities}
                              compactColumns
                            />
                          </div>
                        )}

                        <div
                          ref={overviewScheduleRef}
                          className={hasAmenities ? 'lg:col-span-5' : ''}
                        >
                          <PropertyInquirySidebar
                            property={property}
                            allProperties={allProperties}
                            preferredConfig={preferredConfig}
                            onPreferredConfigChange={setPreferredConfig}
                            message={message}
                            onMessageChange={setMessage}
                            phoneInputRef={phoneInputRef}
                            unitSelectionEpoch={unitSelectionEpoch}
                            layout="column"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <PropertyProsConsSection property={effectiveProperty} />

                <PropertyFaqSection
                  property={effectiveProperty}
                  persistedUnits={liveUnits}
                />

                <ProjectApprovalsAndBuilderSection
                  property={property}
                  allProperties={allProperties}
                  onOpenMortgageTab={() => switchDetailTab('mortgage')}
                  onSelectPeerProperty={onSelectPeerProperty}
                />

                {renderSectionTransitionFooter(
                  'Overview & Project Highlights',
                  'virtual_tour',
                  '3D Virtual Tour & Walkthrough'
                )}
        </section>

        {(resaleInventoryUnits.length > 0 || peerResaleListings.length > 0) && (
          <section
            aria-label={`Resale Properties in ${property.title}`}
            className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-5"
          >
            <ResalePropertiesSection
              property={effectiveProperty}
              resaleUnits={resaleInventoryUnits}
              peerResaleListings={peerResaleListings}
              propertyMedia={cleanedMedia}
              onCallUnit={(unit) => handleSelectUnitForInquiry(unit)}
              onSelectUnit={(unit) => {
                applyBuyerPickedUnit(unit);
                setCostSheetMode('single');
                switchDetailTab('cost_sheet');
              }}
              onViewUnitFloorPlan={(unit) => {
                if (unit.configId) setSelectedConfigId(unit.configId);
                setSelectedFloorPlanUnitId(unit.id);
                switchDetailTab('floor_plans');
              }}
              onSelectPeerProperty={onSelectPeerProperty}
              onCallPeerProperty={onSelectPeerProperty}
            />

            {renderSectionTransitionFooter(
              'Resale Properties',
              'virtual_tour',
              '3D Virtual Tour & Walkthrough'
            )}
          </section>
        )}

        <section
          id="section-virtual_tour"
          ref={(el) => {
            sectionRefs.current.virtual_tour = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          {mountedHeavySections.virtual_tour ? (
            <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                      <View className="w-4 h-4 text-teal-700" />
                      {isVilla
                        ? 'Villa Virtual Tour & Walkthrough'
                        : isPlot
                          ? 'Model Villa & Enclave Virtual Tour'
                          : 'Apartment Virtual Tour & Walkthrough'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {tourMode === '3d_walkthrough'
                        ? 'Explore the embedded 3D digital twin walkthrough provided in the property record.'
                        : tourMode === 'video'
                          ? 'Watch the high-definition architectural walkthrough video attached to this property.'
                          : 'Drag inside the viewport to look around 360°, scroll to zoom, and click room markers to transition between spaces.'}
                    </p>
                  </div>
                </div>

                {/* Experience Mode Switcher: 3D Walkthrough / Video Tour / 360° Interactive */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTourMode('3d_walkthrough')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        tourMode === '3d_walkthrough'
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Box className="w-3.5 h-3.5" />
                      3D Walkthrough
                      {resolved3DWalkthrough && (
                        <span
                          className={`ml-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                            tourMode === '3d_walkthrough'
                              ? 'bg-teal-800 text-teal-100'
                              : 'bg-teal-50 text-teal-800'
                          }`}
                        >
                          Embedded
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setTourMode('video')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        tourMode === 'video'
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Film className="w-3.5 h-3.5" />
                      Video Walkthrough
                      {resolvedVideoAsset && (
                        <span
                          className={`ml-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                            tourMode === 'video'
                              ? 'bg-teal-800 text-teal-100'
                              : 'bg-teal-50 text-teal-800'
                          }`}
                        >
                          Video
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setTourMode('panorama')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        tourMode === 'panorama'
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <View className="w-3.5 h-3.5" />
                      360° Interactive
                    </button>
                  </div>

                  {tourMode === '3d_walkthrough' && resolved3DWalkthrough && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleEmbedFullscreen}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                      >
                        <Maximize2 className="w-3 h-3" />
                        Fullscreen
                      </button>
                      <a
                        href={resolved3DWalkthrough.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors"
                      >
                        Open Source
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}

                  {tourMode === 'video' && resolvedVideoAsset && (
                    <a
                      href={resolvedVideoAsset.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors"
                    >
                      Open Video Link
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {tourMode === '3d_walkthrough' && (
                  resolved3DWalkthrough ? (
                    <div
                      ref={tourViewportRef}
                      className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950 shadow-sm"
                    >
                      <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                        <span className="font-medium text-white flex items-center gap-1.5">
                          <Box className="w-3.5 h-3.5 text-teal-400" />
                          {resolved3DWalkthrough.providerLabel}
                        </span>
                        <span className="text-[11px] text-slate-400 truncate max-w-[260px]">
                          {property.title}
                        </span>
                      </div>
                      <div className="relative w-full aspect-[16/9] min-h-[380px]">
                        <iframe
                          src={resolved3DWalkthrough.embedUrl}
                          title={`${property.title} 3D Walkthrough`}
                          className="w-full h-full border-0"
                          allow="fullscreen; vr; xr-spatial-tracking; accelerometer; gyroscope"
                          allowFullScreen
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-3">
                      <div className="w-10 h-10 rounded-full bg-white border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
                        <Box className="w-5 h-5" />
                      </div>
                      <div className="max-w-md mx-auto space-y-1">
                        <p className="text-sm font-semibold text-slate-900">
                          No external 3D walkthrough link attached
                        </p>
                        <p className="text-xs text-slate-500">
                          An embedded Matterport, Kuula, Sketchfab, or WebGL 3D walkthrough URL has not been added to this property record yet.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        {resolvedVideoAsset && (
                          <button
                            type="button"
                            onClick={() => setTourMode('video')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                          >
                            <Film className="w-3.5 h-3.5" />
                            Watch Video Walkthrough
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setTourMode('panorama')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                        >
                          <View className="w-3.5 h-3.5" />
                          Launch 360° Interactive Tour
                        </button>
                      </div>
                    </div>
                  )
                )}

                {tourMode === 'video' && (
                  resolvedVideoAsset ? (
                    <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950 shadow-sm">
                      <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                        <span className="font-medium text-white flex items-center gap-1.5">
                          <Film className="w-3.5 h-3.5 text-teal-400" />
                          {resolvedVideoAsset.providerLabel}
                        </span>
                        <span className="text-[11px] text-slate-400 truncate max-w-[260px]">
                          {property.title}
                        </span>
                      </div>
                      <div className="relative w-full aspect-[16/9] min-h-[360px] bg-black">
                        {resolvedVideoAsset.kind === 'native_video' ? (
                          <video
                            src={resolvedVideoAsset.src}
                            poster={property.coverImage || elevationMedia[0]?.imageUrl}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-contain bg-black"
                          />
                        ) : (
                          <iframe
                            src={resolvedVideoAsset.src}
                            title={`${property.title} Video Walkthrough`}
                            className="w-full h-full border-0"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                            allowFullScreen
                            loading="lazy"
                            referrerPolicy="no-referrer-when-downgrade"
                          />
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-3">
                      <div className="w-10 h-10 rounded-full bg-white border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
                        <Film className="w-5 h-5" />
                      </div>
                      <div className="max-w-md mx-auto space-y-1">
                        <p className="text-sm font-semibold text-slate-900">
                          No walkthrough video asset attached
                        </p>
                        <p className="text-xs text-slate-500">
                          A YouTube, Vimeo, Google Drive, or MP4 walkthrough video URL has not been added to this property record yet.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        {resolved3DWalkthrough && (
                          <button
                            type="button"
                            onClick={() => setTourMode('3d_walkthrough')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                          >
                            <Box className="w-3.5 h-3.5" />
                            Open 3D Walkthrough
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setTourMode('panorama')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                        >
                          <View className="w-3.5 h-3.5" />
                          Launch 360° Interactive Tour
                        </button>
                      </div>
                    </div>
                  )
                )}

                {tourMode === 'panorama' && (
                  <>
                    {property.flatConfigs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-slate-500 mr-1">
                          Tour Unit:
                        </span>
                        {property.flatConfigs.map((cfg) => (
                          <button
                            key={cfg.id}
                            type="button"
                            onClick={() => setSelectedConfigId(cfg.id)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                              selectedFlatConfig?.id === cfg.id
                                ? 'bg-teal-700 border-teal-700 text-white'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {cfg.label} · {cfg.facing}
                          </button>
                        ))}
                      </div>
                    )}

                    <VirtualTour360Viewer
                      property={property}
                      selectedConfig={selectedFlatConfig}
                      media={media}
                    />
                  </>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                    <p className="text-[11px] text-slate-500">Active Unit</p>
                    <p className="text-xs font-semibold text-slate-950 mt-0.5 truncate">
                      {selectedFlatConfig?.label || property.title}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {selectedFlatConfig?.facing
                        ? `${selectedFlatConfig.facing} Facing`
                        : property.propertyType}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                    <p className="text-[11px] text-slate-500">Interior Footprint</p>
                    <p className="font-mono-nums text-xs font-semibold text-slate-950 mt-0.5">
                      {selectedFlatConfig
                        ? `${selectedFlatConfig.superBuiltUpSqFt.toLocaleString()} sq.ft.`
                        : displayMetrics.minAreaSqFt > 0
                          ? `${displayMetrics.minAreaSqFt.toLocaleString()}–${displayMetrics.maxAreaSqFt.toLocaleString()} sq.ft.`
                          : 'Size on Request'}
                    </p>
                    <p className="font-mono-nums text-[11px] text-slate-500 mt-0.5">
                      {selectedFlatConfig
                        ? `${resolveEffectiveCarpetAreaSqFt({
                            carpetAreaSqFt: selectedFlatConfig.carpetAreaSqFt,
                            carpetAreaRooms: selectedFlatConfig.carpetAreaRooms,
                            superBuiltUpSqFt: selectedFlatConfig.superBuiltUpSqFt,
                            plotSizeSqYards: selectedFlatConfig.plotSizeSqYards,
                            propertyType: property.propertyType,
                          }).toLocaleString()} sq.ft. carpet`
                        : `${property.totalUnits} total units`}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                    <p className="text-[11px] text-slate-500">
                      {tourMode === 'panorama' ? 'Controls & Navigation' : 'Available Tour Assets'}
                    </p>
                    <p className="text-xs font-semibold text-slate-950 mt-0.5">
                      {tourMode === 'panorama'
                        ? 'Drag · Scroll Zoom · Hotspots'
                        : [
                            resolved3DWalkthrough ? '3D Model' : null,
                            resolvedVideoAsset ? 'Video' : null,
                            '360° Panorama',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {tourMode === 'panorama'
                        ? 'Press H to hide/show bottom dock'
                        : 'Switch modes above at any time'}
                    </p>
                  </div>
                </div>
            </div>
          ) : (
            <div className="space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                <View className="w-4 h-4 text-teal-700" />
                {isVilla
                  ? 'Villa Virtual Tour & Walkthrough'
                  : isPlot
                    ? 'Model Villa & Enclave Virtual Tour'
                    : 'Apartment Virtual Tour & Walkthrough'}
              </h3>
              <div className="min-h-[260px] rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
                Preparing 360° &amp; walkthrough tour...
              </div>
            </div>
          )}

          {renderSectionTransitionFooter(
            'Virtual Tour & Walkthrough',
            'layout',
            isVilla || isPlot ? 'Master Layout & Roads' : 'Master Layout & Towers'
          )}
        </section>

        <section
          id="section-layout"
          ref={(el) => {
            sectionRefs.current.layout = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-6">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-950 mb-3 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-teal-700" />
                    Master Site Plan, Courtyards &amp; Location Visuals
                  </h3>
                  {loadingMedia ? (
                    <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
                  ) : mediaError ? (
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>{mediaError}</span>
                    </div>
                  ) : layoutSectionGroups.length > 0 ? (
                    <div className="space-y-6">
                      {layoutSectionGroups.map((group) => (
                        <div key={group.heading} className="space-y-3">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            {group.heading}
                          </h4>
                          <div className="space-y-4">
                            {group.items.map((item, idx) =>
                              group.heading === 'Master Site & Layout Plan' ? (
                                <InteractiveMasterLayout
                                  key={item.id || `${group.heading}-${idx}`}
                                  propertyId={property.id}
                                  propertyTitle={property.title}
                                  propertyType={property.propertyType}
                                  layoutImageUrl={item.imageUrl}
                                  layoutTitle={item.title}
                                  towers={liveTowers}
                                  flatConfigs={liveFlatConfigs}
                                  units={resolvedInventoryUnits}
                                  floorPlanMedia={floorPlanMedia}
                                  isAdmin={isAdmin}
                                  onUpdateTowers={async (nextTowers) => {
                                    setLiveTowers(nextTowers);
                                    if (isAdmin && user) {
                                      await updatePropertyTowers(property.id, nextTowers);
                                    }
                                  }}
                                  onOpenFloorPlanForUnit={(configId, unitId) => {
                                    setSelectedConfigId(configId);
                                    setSelectedFloorPlanUnitId(unitId || null);
                                    switchDetailTab('floor_plans');
                                  }}
                                  onOpenCostSheetForUnit={(configId, unitId) => {
                                    setSelectedConfigId(configId);
                                    if (unitId) setCostSheetUnitId(unitId);
                                    setCostSheetMode('single');
                                    switchDetailTab('cost_sheet');
                                  }}
                                  onSelectUnitForInquiry={(unit) =>
                                    handleSelectUnitForInquiry(unit)
                                  }
                                  onOpenLightbox={openLightbox}
                                />
                              ) : (
                                <div
                                  key={item.id || `${group.heading}-${idx}`}
                                  className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50"
                                >
                                  <div className="relative bg-white group">
                                    <img
                                      src={item.imageUrl}
                                      alt={item.title}
                                      referrerPolicy="no-referrer"
                                      onClick={() => openLightbox(item.imageUrl, item.title)}
                                      className="w-full max-h-[540px] object-contain bg-white cursor-zoom-in"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => openLightbox(item.imageUrl, item.title)}
                                      className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-white bg-slate-950/75 hover:bg-slate-950 rounded-lg shadow-sm transition-colors"
                                    >
                                      <Maximize2 className="w-3.5 h-3.5" />
                                      Zoom High-Res
                                    </button>
                                  </div>
                                  <div className="px-4 py-2.5 border-t border-slate-200 text-xs font-medium text-slate-700 flex items-center justify-between gap-2">
                                    <span>{item.title}</span>
                                    <button
                                      type="button"
                                      onClick={() => openLightbox(item.imageUrl, item.title)}
                                      className="text-[11px] font-semibold text-teal-700 hover:text-teal-900"
                                    >
                                      Inspect Full Screen
                                    </button>
                                  </div>
                                </div>
                              )
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
                      Master layout sheet was not included in the uploaded brochure.
                    </div>
                  )}
                </div>

                {unitsError && (
                  <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{unitsError}</span>
                  </div>
                )}

                {(property.landExtent ||
                  (property.roadWidthsFt && property.roadWidthsFt.length > 0) ||
                  property.hasClubhouse !== undefined) && (
                  <div className="pt-4 border-t border-slate-100">
                    <h3 className="font-display text-base font-semibold text-slate-950 mb-3">
                      Estate Land Extent & Road Network
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                        <p className="text-[11px] text-slate-500">Total Land Extent</p>
                        <p className="font-mono-nums text-sm font-semibold text-slate-950 mt-0.5">
                          {property.landExtent || 'As per master plan'}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                        <p className="text-[11px] text-slate-500">Internal Road Widths</p>
                        <p className="font-mono-nums text-sm font-semibold text-slate-950 mt-0.5">
                          {property.roadWidthsFt && property.roadWidthsFt.length > 0
                            ? property.roadWidthsFt.map((r) => `${r} ft`).join(' · ')
                            : 'Standard blacktop roads'}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                        <p className="text-[11px] text-slate-500">Clubhouse Provision</p>
                        <p className="text-sm font-semibold text-slate-950 mt-0.5">
                          {property.hasClubhouse
                            ? 'Dedicated Clubhouse Included'
                            : isPlot
                              ? 'Open Plotted Layout'
                              : 'Integrated Amenities'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {liveTowers.length > 0 && (
                  <div className="pt-4 border-t border-slate-100">
                    <h3 className="font-display text-base font-semibold text-slate-950 mb-3 flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-teal-700" />
                      Towers & Wing Breakdown
                    </h3>
                    {(() => {
                      const hasTowerBaseRates = liveTowers.some(
                        (t) =>
                          (t.baseRatePerSqFt && t.baseRatePerSqFt > 0) ||
                          (t.planBaseRates && Object.keys(t.planBaseRates).length > 0)
                      );
                      const hasTowerPhases = liveTowers.some((t) =>
                        Boolean(t.phaseName?.trim())
                      );
                      const hasTowerReras = liveTowers.some((t) =>
                        Boolean(t.reraId?.trim())
                      );
                      return (
                        <div className="border border-slate-200 rounded-xl overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                              <tr>
                                {hasTowerPhases && (
                                  <th className="py-2.5 px-4 font-medium">Phase</th>
                                )}
                                <th className="py-2.5 px-4 font-medium">Tower Name</th>
                                <th className="py-2.5 px-4 font-medium text-right">Floors</th>
                                <th className="py-2.5 px-4 font-medium text-right">Units/Floor</th>
                                <th className="py-2.5 px-4 font-medium text-right">Lifts/Floor</th>
                                {hasTowerBaseRates && (
                                  <th className="py-2.5 px-4 font-medium text-right">
                                    Builder Base Rate
                                  </th>
                                )}
                                <th className="py-2.5 px-4 font-medium">Status</th>
                                <th className="py-2.5 px-4 font-medium">Completion</th>
                                {hasTowerReras && (
                                  <th className="py-2.5 px-4 font-medium">Phase / Tower RERA</th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {liveTowers.map((tower, idx) => {
                                const planRateEntries = Object.entries(
                                  tower.planBaseRates || {}
                                ).filter(([, v]) => Number(v) > 0);
                                return (
                                  <tr key={idx} className="hover:bg-slate-50">
                                    {hasTowerPhases && (
                                      <td className="py-3 px-4 font-medium text-teal-800 whitespace-nowrap">
                                        {tower.phaseName || '—'}
                                      </td>
                                    )}
                                    <td className="py-3 px-4 font-medium text-slate-900">
                                      <div>{tower.name}</div>
                                      {tower.highlights && (
                                        <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                                          {tower.highlights}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-3 px-4 text-right font-mono-nums text-slate-700">
                                      {tower.floors}
                                    </td>
                                    <td className="py-3 px-4 text-right font-mono-nums text-slate-700">
                                      {tower.unitsPerFloor}
                                    </td>
                                    <td className="py-3 px-4 text-right font-mono-nums text-slate-700">
                                      {tower.liftsPerFloor !== undefined && tower.liftsPerFloor > 0
                                        ? tower.liftsPerFloor
                                        : '—'}
                                    </td>
                                    {hasTowerBaseRates && (
                                      <td className="py-3 px-4 text-right font-mono-nums text-slate-900">
                                        <div>
                                          {tower.baseRatePerSqFt && tower.baseRatePerSqFt > 0
                                            ? formatCurrencyPerSqFt(
                                                tower.baseRatePerSqFt,
                                                property.currency
                                              )
                                            : property.costSheet.baseRatePerSqFt || '—'}
                                        </div>
                                        {planRateEntries.length > 0 && (
                                          <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                                            {planRateEntries
                                              .map(
                                                ([p, r]) =>
                                                  `${p}: ${formatCurrencyExact(Number(r), property.currency)}/sq.ft.`
                                              )
                                              .join(' · ')}
                                          </div>
                                        )}
                                      </td>
                                    )}
                                    <td className="py-3 px-4 text-slate-700">{tower.status}</td>
                                    <td className="py-3 px-4 font-mono-nums text-slate-700">
                                      {tower.completionDate}
                                    </td>
                                    {hasTowerReras && (
                                      <td className="py-3 px-4 font-mono-nums text-[11px] text-slate-700 whitespace-nowrap">
                                        {tower.reraId || property.reraId || '—'}
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })()}
                  </div>
                )}
          </div>

          {renderSectionTransitionFooter(
            'Master Layout & Enclave Plan',
            'floor_plans',
            isPlot ? 'Plot Sizes & Facings' : isVilla ? 'Villa Floor Plans' : 'Flat Floor Plans & Sizes'
          )}
        </section>

        <section
          id="section-floor_plans"
          ref={(el) => {
            sectionRefs.current.floor_plans = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-6">
                <InteractiveFloorPlanViewer
                  propertyId={property.id}
                  projectTitle={property.title}
                  locality={property.locality}
                  propertyType={property.propertyType}
                  flatConfigs={liveFlatConfigs}
                  selectedConfigId={
                    effectiveConfigForFloorPlan?.id ||
                    selectedFlatConfig?.id ||
                    selectedConfigId
                  }
                  onSelectConfig={(configId) => {
                    setSelectedConfigId(configId);
                    setSelectedFloorPlanUnitId(null);
                  }}
                  units={resolvedInventoryUnits}
                  towers={effectiveProperty.towers}
                  selectedUnitId={selectedFloorPlanUnitId}
                  onSelectUnitId={(unitId) => {
                    setSelectedFloorPlanUnitId(unitId);
                    if (unitId) {
                      const pickedUnit = resolvedInventoryUnits.find(
                        (u) => u.id === unitId
                      );
                      const matchedCfg = findMatchingFlatConfigForUnit(
                        pickedUnit,
                        liveFlatConfigs
                      );
                      if (matchedCfg) {
                        setSelectedConfigId(matchedCfg.id);
                      }
                    }
                  }}
                  selectedFloorLevel={selectedFloorLevel}
                  onSelectFloorLevel={setSelectedFloorLevel}
                  hasVillaFloorLevels={hasVillaFloorLevels}
                  matchingFloorPlanImage={matchingFloorPlanImage}
                  floorPlanMedia={floorPlanMedia}
                  onCalculateCarpetArea={handleCalculateCarpetAreaForConfig}
                  calculatingCarpetConfigId={calculatingCarpetConfigId}
                  carpetCalcError={carpetCalcError}
                  onOpenLightbox={openLightbox}
                  onOpenVirtualTour={() => switchDetailTab('virtual_tour')}
                  onOpenMortgageForConfig={(configId) => {
                    setSelectedConfigId(configId);
                    switchDetailTab('mortgage');
                  }}
                  onSaveConfigAnalysis={async (configId, analysis) => {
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
                  onSaveScannedCarpetRooms={async (
                    configId,
                    carpetAreaSqFt,
                    rooms,
                    source
                  ) => {
                    const nextConfigs = liveFlatConfigs.map((cfg) =>
                      cfg.id === configId
                        ? {
                            ...cfg,
                            carpetAreaSqFt:
                              carpetAreaSqFt > 0
                                ? carpetAreaSqFt
                                : cfg.carpetAreaSqFt,
                            carpetAreaRooms: rooms,
                            carpetAreaSource: source,
                          }
                        : cfg
                    );
                    setLiveFlatConfigs(nextConfigs);
                    if (isAdmin && user) {
                      await updatePropertyFlatConfigs(property.id, nextConfigs).catch(
                        () => {}
                      );
                    }
                  }}
                />

                {floorPlanMedia.length > 1 && (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <h4 className="text-xs font-semibold text-slate-700">
                        All Individual & Extracted{' '}
                        {isVilla ? 'Villa Floor Plans' : 'Unit Floor Plans'} (
                        {floorPlanMedia.length})
                      </h4>
                      <span className="text-[11px] text-slate-500">
                        Click a unit plan card to focus it above, or zoom full screen
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {floorPlanMedia.map((fp, i) => {
                        const matchedCfg = liveFlatConfigs.find((cfg) => {
                          const normalizedCfgId = cfg.id
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '');
                          const normalizedMediaId = (fp.id || '')
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '');
                          if (
                            normalizedCfgId &&
                            normalizedMediaId === `floorplan${normalizedCfgId}`
                          ) {
                            return true;
                          }
                          if (
                            fp.flatConfigLabel &&
                            cfg.label.toLowerCase().trim() ===
                              fp.flatConfigLabel.toLowerCase().trim()
                          ) {
                            return true;
                          }
                          return false;
                        });
                        const isActivePlan =
                          (matchedCfg &&
                            matchedCfg.id ===
                              (effectiveConfigForFloorPlan?.id ||
                                selectedFlatConfig?.id)) ||
                          matchingFloorPlanImage === fp.imageUrl;

                        return (
                          <div
                            key={fp.id || i}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (matchedCfg) {
                                setSelectedConfigId(matchedCfg.id);
                                setSelectedFloorPlanUnitId(null);
                              } else {
                                openLightbox(fp.imageUrl, fp.title);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (matchedCfg) {
                                  setSelectedConfigId(matchedCfg.id);
                                  setSelectedFloorPlanUnitId(null);
                                } else {
                                  openLightbox(fp.imageUrl, fp.title);
                                }
                              }
                            }}
                            className={`group text-left border rounded-xl overflow-hidden bg-white transition-colors cursor-pointer ${
                              isActivePlan
                                ? 'border-teal-700 ring-1 ring-teal-700'
                                : 'border-slate-200 hover:border-teal-600'
                            }`}
                          >
                            <div className="relative bg-slate-50">
                              <img
                                src={fp.imageUrl}
                                alt={fp.title}
                                referrerPolicy="no-referrer"
                                className="w-full aspect-[4/3] object-contain bg-slate-50"
                              />
                              <button
                                type="button"
                                aria-label={`Inspect ${fp.title} full screen`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openLightbox(fp.imageUrl, fp.title);
                                }}
                                className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-slate-950/75 text-white opacity-80 group-hover:opacity-100 transition-opacity hover:bg-slate-950"
                              >
                                <Maximize2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="px-3 py-2 border-t border-slate-100 text-xs text-slate-700 font-medium flex items-center justify-between gap-2">
                              <span className="truncate">
                                {fp.flatConfigLabel || fp.title}
                              </span>
                              {fp.floorLevel ? (
                                <span className="text-[11px] font-mono-nums text-teal-800 shrink-0">
                                  {fp.floorLevel}
                                </span>
                              ) : isActivePlan ? (
                                <span className="text-[11px] font-medium text-teal-700 shrink-0">
                                  Active
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
          </div>

          {renderSectionTransitionFooter(
            'Floor Plans & Unit Layouts',
            'specifications',
            'Building Specifications'
          )}
        </section>

        <section
          id="section-specifications"
          ref={(el) => {
            sectionRefs.current.specifications = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-4">
            {(property.specifications || []).length > 0 ? (
              <PropertySpecificationsPanel
                specifications={property.specifications}
                collapsedLimit={50}
              />
            ) : (
              <div className="p-8 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
                <Layers className="w-7 h-7 text-teal-700 mx-auto" />
                <h3 className="font-display text-base font-semibold text-slate-950">
                  No Detailed Specifications Recorded
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Structural, flooring, doors, electrical, and MEP build standards will appear here once added for {property.title}.
                </p>
              </div>
            )}
          </div>

          {renderSectionTransitionFooter(
            'Building Specifications',
            'units',
            'Live Units & Availability'
          )}
        </section>

        <section
          id="section-units"
          ref={(el) => {
            sectionRefs.current.units = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          {mountedHeavySections.units ? (
            <PropertyUnitsTab
              property={effectiveProperty}
              isAdmin={isAdmin}
              adminUid={user?.uid}
              floorPlanMedia={floorPlanMedia}
              onCalculateConfigCarpetArea={handleCalculateCarpetAreaForConfig}
              calculatingCarpetConfigId={calculatingCarpetConfigId}
              carpetCalcError={carpetCalcError}
              onSelectUnitForInquiry={handleSelectUnitForInquiry}
              onCalculateEmiForConfig={(configId) => {
                setSelectedConfigId(configId);
                switchDetailTab('mortgage');
              }}
              onViewFloorPlanForConfig={(configId, unitId) => {
                setSelectedConfigId(configId);
                setSelectedFloorPlanUnitId(unitId || null);
                switchDetailTab('floor_plans');
              }}
              onCompareUnits={(unitIds, focusUnitId) => {
                setCompareUnitIds(unitIds);
                setCompareFocusUnitId(focusUnitId || null);
                setCostSheetMode('compare');
                switchDetailTab('cost_sheet');
              }}
              initialUnitId={initialUnitFocus?.unitId}
              initialSellerFilter={initialUnitFocus?.sellerType || 'all'}
              initialPaymentPlanFilter={initialUnitFocus?.paymentPlan || 'all'}
              activeSearchCriteria={activeSearchUnitCriteria}
            />
          ) : (
            <div className="min-h-[240px] rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
              Loading live unit availability &amp; inventory grid...
            </div>
          )}

          {renderSectionTransitionFooter(
            'Live Units Inventory',
            'timeline',
            'Construction Progress'
          )}
        </section>

        <section
          id="section-timeline"
          ref={(el) => {
            sectionRefs.current.timeline = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <ConstructionProgressTab property={effectiveProperty} />

          {renderSectionTransitionFooter(
            'Construction Progress',
            'cost_sheet',
            'Cost Sheet & Payment Breakdown'
          )}
        </section>

        <section
          id="section-cost_sheet"
          ref={(el) => {
            sectionRefs.current.cost_sheet = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-6">
                {/* Cost Sheet Mode Switcher: Single Unit vs Side-by-Side Comparison */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setCostSheetMode('single')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        costSheetMode === 'single'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Unit Cost Sheet
                    </button>
                    <button
                      type="button"
                      onClick={() => setCostSheetMode('compare')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        costSheetMode === 'compare'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      <GitCompareArrows className="w-3.5 h-3.5" />
                      Compare Units &amp; Payment Plans
                    </button>
                  </div>

                  {costSheetMode === 'single' && (
                    <button
                      type="button"
                      onClick={() => setCostSheetMode('compare')}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap shrink-0"
                    >
                      <GitCompareArrows className="w-3.5 h-3.5" />
                      {hasNonBuilderSellerUnits
                        ? 'Compare Landlord vs Builder vs Resale'
                        : 'Compare Units Side-by-Side'}
                    </button>
                  )}
                </div>

                {costSheetFeedback && (
                  <div className="px-3.5 py-2 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>{costSheetFeedback}</span>
                  </div>
                )}

                {costSheetMode === 'compare' ? (
                  <UnitPriceComparisonPanel
                    property={effectiveProperty}
                    units={resolvedInventoryUnits}
                    initialSelectedUnitIds={
                      compareUnitIds.length >= 2 ? compareUnitIds : undefined
                    }
                    initialFocusUnitId={compareFocusUnitId}
                    onSelectUnitForInquiry={handleSelectUnitForInquiry}
                    onFeedback={(msg) => {
                      setCostSheetFeedback(msg);
                      if (costSheetTimerRef.current !== null) {
                        window.clearTimeout(costSheetTimerRef.current);
                      }
                      costSheetTimerRef.current = window.setTimeout(
                        () => setCostSheetFeedback(null),
                        3500
                      );
                    }}
                  />
                ) : (
                <>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                      <FileSpreadsheet className="w-4 h-4 text-teal-700" />
                      Segregated Cost Sheet Breakdown
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadBuyerCostSheetPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        Download PDF Cost Sheet
                      </button>

                      <a
                        href={buyerWhatsappShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Share to WhatsApp
                      </a>

                      {canNativeSharePdf && (
                        <button
                          type="button"
                          onClick={() => void handleShareBuyerCostSheetPdf()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          Send PDF File
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => switchDetailTab('mortgage')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                        Estimate Monthly EMI
                      </button>
                    </div>
                  </div>

                  {/* Seller Category Filter & Available Units Popup Trigger */}
                  <div className="mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(
                        [
                          ['all', `All Units (${costSheetCategoryCounts.all})`],
                          ...UNIT_SELLER_CATEGORIES.map((cat) => [
                            cat,
                            `${cat} (${costSheetCategoryCounts[cat]})`,
                          ]),
                        ] as Array<['all' | UnitSellerCategory, string]>
                      ).map(([cat, label]) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => handleBuyerSellerCategoryChange(cat)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            costSheetSellerFilter === cat
                              ? 'bg-white text-slate-950 shadow-xs font-semibold'
                              : 'text-slate-600 hover:text-slate-950'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setShowBuyerAvailableUnitsInline((prev) => !prev)
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto ${
                        showBuyerAvailableUnitsInline
                          ? 'bg-teal-50 border-teal-700 text-teal-800'
                          : 'text-slate-900 bg-white border-slate-200 hover:border-teal-700 hover:text-teal-800'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 text-teal-700" />
                      {showBuyerAvailableUnitsInline
                        ? `Hide Available Units (${costSheetCategoryCounts[costSheetSellerFilter]})`
                        : `Browse Available Units (${costSheetCategoryCounts[costSheetSellerFilter]})`}
                    </button>
                  </div>

                  {showBuyerAvailableUnitsInline && (
                    <div className="mb-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900">
                          {costSheetSellerFilter === 'all'
                            ? 'Available Units in Project'
                            : `Available ${costSheetSellerFilter}s`}{' '}
                          ({filteredCostSheetUnits.filter((u) => u.status === 'available').length})
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowBuyerAvailableUnitsInline(false)}
                          className="text-xs font-medium text-slate-500 hover:text-slate-900"
                        >
                          Close list
                        </button>
                      </div>
                      <div
                        onWheel={handleScrollChaining}
                        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 max-h-72 overscroll-auto ${SUB_SCROLLER_CLASS}`}
                      >
                        {filteredCostSheetUnits
                          .filter((u) => u.status === 'available')
                          .slice(0, 60)
                          .map((unit) => {
                            const isPicked = costSheetUnitId === unit.id;
                            return (
                              <button
                                key={unit.id}
                                type="button"
                                onClick={() => {
                                  applyBuyerPickedUnit(unit);
                                  setShowBuyerAvailableUnitsInline(false);
                                }}
                                className={`p-3 rounded-lg border text-left transition-colors ${
                                  isPicked
                                    ? 'border-teal-700 bg-teal-50 ring-1 ring-teal-700'
                                    : 'border-slate-200 bg-white hover:border-teal-600'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono-nums text-xs font-bold text-slate-950">
                                    {unit.unitNumber}
                                  </span>
                                  <span className="font-mono-nums text-xs font-semibold text-teal-800">
                                    {unit.price > 0
                                      ? formatCurrencyExact(
                                          unit.price,
                                          effectiveProperty.currency || 'INR'
                                        )
                                      : unit.priceFormatted}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-600 truncate mt-0.5">
                                  {unit.blockName} · {unit.bhk} ·{' '}
                                  {unit.plotSizeSqYards
                                    ? `${unit.plotSizeSqYards} Sq.Yds`
                                    : `${unit.areaSqFt} SFT`}{' '}
                                  · {unit.facing}
                                </p>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {/* Quick Unit Estimate Bar for Generated PDF */}
                  <div className="mb-4 p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Specific Unit / Seller
                      </label>
                      <select
                        value={costSheetUnitId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setCostSheetUnitId(nextId);
                          const picked = resolvedInventoryUnits.find((u) => u.id === nextId);
                          if (picked) {
                            applyBuyerPickedUnit(picked);
                          }
                        }}
                        className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md bg-white text-slate-900"
                      >
                        <option value="">Standard Builder Template</option>
                        {filteredCostSheetUnits.slice(0, 120).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.unitNumber} · {u.sellerType || 'Builder Unit'}
                            {u.ownerName ? ` (${u.ownerName})` : ''} · {u.priceFormatted}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Payment Plan
                      </label>
                      <select
                        value={costSheetPlan}
                        onChange={(e) =>
                          setCostSheetPlan(e.target.value as PaymentPlanOption | 'default')
                        }
                        className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md bg-white text-slate-900"
                      >
                        <option value="default">Default Schedule</option>
                        {PAYMENT_PLAN_OPTIONS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Configuration
                      </label>
                      <select
                        value={selectedFlatConfig?.id || ''}
                        onChange={(e) => {
                          setCostSheetUnitId('');
                          setSelectedConfigId(e.target.value);
                        }}
                        className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md bg-white text-slate-900"
                      >
                        {property.flatConfigs.map((cfg) => (
                          <option key={cfg.id} value={cfg.id}>
                            {cfg.label} ({cfg.superBuiltUpSqFt.toLocaleString()} SFT)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Tower / Cluster
                      </label>
                      <select
                        value={costSheetTower}
                        onChange={(e) => {
                          setCostSheetUnitId('');
                          setCostSheetTower(e.target.value);
                        }}
                        className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md bg-white text-slate-900"
                      >
                        {(property.towers.length > 0
                          ? property.towers.map((t) => ({
                              name: t.name,
                              phaseName: t.phaseName,
                              baseRatePerSqFt: t.baseRatePerSqFt,
                            }))
                          : [{ name: isPlot ? 'Phase A' : isVilla ? 'Cluster East' : 'Tower A', phaseName: undefined, baseRatePerSqFt: undefined }]
                        ).map((tObj) => (
                          <option key={tObj.name} value={tObj.name}>
                            {tObj.phaseName ? `${tObj.phaseName} · ` : ''}
                            {tObj.name}
                            {tObj.baseRatePerSqFt && tObj.baseRatePerSqFt > 0
                              ? ` (${formatCurrencyPerSqFt(tObj.baseRatePerSqFt, property.currency)})`
                              : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        {isPlot || isVilla ? 'Row / Level' : 'Floor No.'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={costSheetFloor}
                        onChange={(e) => {
                          setCostSheetUnitId('');
                          setCostSheetFloor(Math.max(0, Math.min(60, Number(e.target.value) || 0)));
                        }}
                        className="w-full h-8 px-2 text-xs font-mono-nums border border-slate-200 rounded-md bg-white text-slate-900"
                      />
                    </div>

                    <div className="sm:text-right">
                      <p className="text-[11px] text-slate-500">
                        Est. All-Inclusive Total
                      </p>
                      <p className="font-mono-nums text-sm font-bold text-teal-800">
                        {formatCurrencyExact(
                          generatedBuyerCostSheet.grandTotalPayable,
                          generatedBuyerCostSheet.currency
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Generated Itemized Ledger Preview */}
                  <div className="mb-5 border border-slate-200 rounded-xl overflow-hidden text-xs">
                    <div className="px-4 py-2.5 bg-slate-950 text-white flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-semibold block">
                          Itemized Estimate ·{' '}
                          {generatedBuyerCostSheet.phaseName
                            ? `${generatedBuyerCostSheet.phaseName} · `
                            : ''}
                          {generatedBuyerCostSheet.towerName} · Unit{' '}
                          {generatedBuyerCostSheet.unitNumber}
                          {generatedBuyerCostSheet.floorNumber > 0
                            ? ` (Floor ${generatedBuyerCostSheet.floorNumber})`
                            : ''}
                          {generatedBuyerCostSheet.sellerType
                            ? ` · ${generatedBuyerCostSheet.sellerType}${
                                generatedBuyerCostSheet.ownerName
                                  ? ` (${generatedBuyerCostSheet.ownerName})`
                                  : ''
                              }`
                            : ''}
                          {generatedBuyerCostSheet.paymentPlanUsed
                            ? ` · ${generatedBuyerCostSheet.paymentPlanUsed} Plan`
                            : ''}
                        </span>
                        {(generatedBuyerCostSheet.towerCompletionDate ||
                          generatedBuyerCostSheet.towerReraId) && (
                          <span className="block text-[11px] font-mono-nums text-slate-300 mt-0.5">
                            {generatedBuyerCostSheet.towerCompletionDate
                              ? `Handover: ${generatedBuyerCostSheet.towerCompletionDate}`
                              : ''}
                            {generatedBuyerCostSheet.towerCompletionDate &&
                            generatedBuyerCostSheet.towerReraId
                              ? ' · '
                              : ''}
                            {generatedBuyerCostSheet.towerReraId
                              ? `RERA: ${generatedBuyerCostSheet.towerReraId}`
                              : ''}
                          </span>
                        )}
                      </div>
                      <span className="font-mono-nums text-teal-300 shrink-0">
                        {generatedBuyerCostSheet.plotSizeSqYards
                          ? `${generatedBuyerCostSheet.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds`
                          : `${generatedBuyerCostSheet.areaSqFt.toLocaleString('en-IN')} SFT`}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {(() => {
                        const activePlanKey = generatedBuyerCostSheet.paymentPlanUsed;
                        const hasPlanOrUnitMatrix = Boolean(
                          (activePlanKey &&
                            property.costSheet?.builderPlanPricing?.[activePlanKey]) ||
                            selectedCostSheetUnit?.pricingMatrix ||
                            (selectedCostSheetUnit?.sellerType &&
                              selectedCostSheetUnit.sellerType !== 'Builder Unit')
                        );
                        return generatedBuyerCostSheet.items
                          .filter(
                            (i) =>
                              i.amount > 0 ||
                              i.componentMode === 'included' ||
                              (i.componentMode === 'excluded' && hasPlanOrUnitMatrix)
                          )
                          .map((item) => {
                            const isZeroIncluded =
                              item.amount === 0 && item.componentMode === 'included';
                            const isZeroExcluded =
                              item.amount === 0 && item.componentMode === 'excluded';
                            return (
                              <div
                                key={item.id}
                                className="px-4 py-2 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-slate-800">
                                    {item.label}
                                  </span>
                                  {!isZeroIncluded && !isZeroExcluded && (
                                    <span className="ml-2 text-[11px] font-mono-nums text-slate-400">
                                      {item.calcMode === 'per_area'
                                        ? `(${item.qtyOrArea.toLocaleString('en-IN')} ${item.uom} × ${item.rate.toLocaleString('en-IN')}${item.taxPct > 0 ? ` + ${item.taxPct}% GST` : ''})`
                                        : item.calcMode === 'percent_of_base'
                                          ? `(${item.rate}%${item.taxPct > 0 ? ` + ${item.taxPct}% GST` : ''})`
                                          : item.taxPct > 0
                                            ? `(Fixed + ${item.taxPct}% GST)`
                                            : '(Fixed)'}
                                    </span>
                                  )}
                                </div>
                                {isZeroIncluded ? (
                                  <span className="text-xs font-semibold text-teal-700 shrink-0">
                                    Included
                                  </span>
                                ) : isZeroExcluded ? (
                                  <span className="text-xs font-medium text-slate-500 shrink-0">
                                    Not Included
                                  </span>
                                ) : (
                                  <span className="font-mono-nums font-semibold text-slate-900 shrink-0">
                                    {formatCurrencyExact(
                                      item.amount,
                                      generatedBuyerCostSheet.currency
                                    )}
                                  </span>
                                )}
                              </div>
                            );
                          });
                      })()}
                    </div>
                    <div className="px-4 py-2 bg-teal-50/70 border-t border-teal-200 flex items-center justify-between text-teal-900 font-semibold">
                      <span>Total Base Price</span>
                      <span className="font-mono-nums">
                        {formatCurrencyExact(
                          generatedBuyerCostSheet.totalBasePrice,
                          generatedBuyerCostSheet.currency
                        )}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 bg-teal-700 text-white flex items-center justify-between font-bold">
                      <span>Grand Total (All-Inclusive)</span>
                      <span className="font-mono-nums text-sm">
                        {formatCurrencyExact(
                          generatedBuyerCostSheet.grandTotalPayable,
                          generatedBuyerCostSheet.currency
                        )}
                      </span>
                    </div>
                  </div>

                  <h4 className="text-xs font-semibold text-slate-700 mb-2">
                    Parsed Price Sheet Notes
                  </h4>
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm">
                    {[
                      [
                        isPlot ? 'Base Rate per Sq.Yd. / Sq.Ft.' : 'Base Rate per Sq.Ft.',
                        property.costSheet.baseRatePerSqFt,
                      ],
                      ...(property.towers.some(
                        (t) => t.baseRatePerSqFt && t.baseRatePerSqFt > 0
                      )
                        ? [
                            [
                              'Phase / Tower Builder Base Rates',
                              property.towers
                                .filter((t) => t.baseRatePerSqFt && t.baseRatePerSqFt > 0)
                                .map(
                                  (t) =>
                                    `${t.phaseName ? `${t.phaseName} · ` : ''}${t.name}: ${formatCurrencyPerSqFt(t.baseRatePerSqFt!, property.currency)}`
                                )
                                .join(' · '),
                            ] as const,
                          ]
                        : []),
                      ['Floor Rise Charges', property.costSheet.floorRiseCharge],
                      ['Preferential Location (PLC)', property.costSheet.plcNotes],
                      ['Car Parking Charges', property.costSheet.carParkingFee],
                      ['Clubhouse Charges', property.costSheet.clubhouseFee],
                      ...(property.costSheet.amenitiesFee
                        ? [['Amenities Charges', property.costSheet.amenitiesFee] as const]
                        : []),
                      ...(property.costSheet.infraFee
                        ? [['Infrastructure Charges', property.costSheet.infraFee] as const]
                        : []),
                      ['GST / Indirect Tax', property.costSheet.gstNotes],
                      ['Stamp Duty & Registration', property.costSheet.stampDutyNotes],
                      ['Other / Corpus Charges', property.costSheet.otherCharges],
                    ].map(([label, val]) => (
                      <div
                        key={label}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                      >
                        <span className="text-xs font-medium text-slate-500">{label}</span>
                        <span className="font-mono-nums text-xs font-semibold text-slate-900">
                          {val || 'As per builder schedule'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Accepted Property Payment Plans & Unit Seller Options */}
                <div className="pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-950">
                        Available Payment Plan Options
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Standard project schemes plus unit-level options across Builder, Investor, Landlord, and Resale inventory.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchDetailTab('units')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap shrink-0"
                    >
                      Inspect Units by Seller Type
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PAYMENT_PLAN_OPTIONS.map((plan) => {
                      const activePlans = sanitizePaymentPlansList(
                        property.paymentPlans,
                        ['Flexible']
                      );
                      const isEnabled = activePlans.includes(plan);
                      const isSelected =
                        costSheetPlan === plan ||
                        (costSheetPlan === 'default' &&
                          generatedBuyerCostSheet.paymentPlanUsed === plan);
                      const detail = PAYMENT_PLAN_DETAILS[plan];
                      return (
                        <button
                          key={plan}
                          type="button"
                          onClick={() => setCostSheetPlan(plan)}
                          className={`p-3 rounded-xl border text-left text-xs transition-colors ${
                            isSelected
                              ? 'border-teal-700 bg-teal-50 ring-1 ring-teal-700'
                              : isEnabled
                              ? 'border-teal-300 bg-teal-50/45 hover:bg-teal-50/75'
                              : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-950">
                              {plan}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
                                isSelected
                                  ? 'text-teal-900 font-semibold'
                                  : isEnabled
                                  ? 'text-teal-800'
                                  : 'text-slate-500'
                              }`}
                            >
                              {(isSelected || isEnabled) && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
                              )}
                              {isSelected
                                ? 'Previewing'
                                : isEnabled
                                ? 'Available'
                                : 'Preview / On Request'}
                            </span>
                          </div>
                          <p className="text-[11px] font-medium text-slate-700 mt-1">
                            {detail.shortLabel}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                            {detail.summary}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {generatedBuyerCostSheet.paymentSchedule.length > 0 && (
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-950 mb-3">
                      {generatedBuyerCostSheet.paymentPlanUsed
                        ? `Payment Schedule (${generatedBuyerCostSheet.paymentPlanUsed})`
                        : 'Construction-Linked Payment Schedule'}
                    </h3>
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-4 font-medium">Milestone</th>
                            <th className="py-2.5 px-4 font-medium text-right">Due %</th>
                            <th className="py-2.5 px-4 font-medium text-right">Est. Amount</th>
                            <th className="py-2.5 px-4 font-medium">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {generatedBuyerCostSheet.paymentSchedule.map((row) => (
                            <tr key={row.id}>
                              <td className="py-2.5 px-4 font-medium text-slate-900">
                                {row.milestone}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-teal-800">
                                {row.percentageText}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono-nums font-medium text-slate-900">
                                {formatCurrencyExact(row.amount, generatedBuyerCostSheet.currency)}
                              </td>
                              <td className="py-2.5 px-4 text-slate-600">{row.notes}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                </>
                )}
          </div>

          {renderSectionTransitionFooter(
            'Cost Sheet & Payment Breakdown',
            'mortgage',
            'Mortgage & Home Loan Calculator'
          )}
        </section>

        <section
          id="section-mortgage"
          ref={(el) => {
            sectionRefs.current.mortgage = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <MortgageCalculator
            property={effectiveProperty}
            selectedConfig={selectedFlatConfig}
            onSelectConfig={setSelectedConfigId}
          />

          {renderSectionTransitionFooter(
            'Mortgage Calculator',
            'intelligence',
            'Granular Market Intelligence'
          )}
        </section>

        <section
          id="section-intelligence"
          ref={(el) => {
            sectionRefs.current.intelligence = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-6">
                {/* PriceIQ Valuation Strip */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-teal-700" />
                      PriceIQ & Micro-Market Valuation
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Benchmarked against {granularDossier.microMarketSourceLabel} (
                      {granularDossier.microMarketSampleCount}{' '}
                      {granularDossier.microMarketSampleCount === 1
                        ? 'project'
                        : 'projects'}
                      )
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-[11px] text-slate-500">Headline Base Rate</p>
                      <p className="font-mono-nums text-lg font-bold text-slate-950 mt-1">
                        {formatCurrencyPerSqFt(
                          granularDossier.projectRow.baseRatePerSqFt,
                          property.currency
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Developer quoted floor rate
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-[11px] text-slate-500">
                        Effective All-Inclusive Rate
                      </p>
                      <p className="font-mono-nums text-lg font-bold text-teal-800 mt-1">
                        {formatCurrencyPerSqFt(
                          granularDossier.projectRow.effectiveRatePerSqFt,
                          property.currency
                        )}
                      </p>
                      <p className="text-[11px] font-mono-nums text-slate-500 mt-0.5">
                        {granularDossier.projectRow.overheadPct > 0
                          ? `+${granularDossier.projectRow.overheadPct}% add-on & statutory load`
                          : 'Inclusive pricing aligned with base'}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-[11px] text-slate-500">
                        Micro-Market Position
                      </p>
                      <p
                        className={`font-mono-nums text-lg font-bold mt-1 ${
                          granularDossier.projectRow.deltaVsMicroMarketPct <= -5
                            ? 'text-teal-700'
                            : granularDossier.projectRow.deltaVsMicroMarketPct >= 5
                              ? 'text-amber-700'
                              : 'text-slate-950'
                        }`}
                      >
                        {granularDossier.projectRow.deltaVsMicroMarketPct > 0
                          ? '+'
                          : ''}
                        {granularDossier.projectRow.deltaVsMicroMarketPct}%{' '}
                        <span className="text-xs font-semibold">
                          ({granularDossier.projectRow.valuationBand})
                        </span>
                      </p>
                      <p className="text-[11px] font-mono-nums text-slate-500 mt-0.5">
                        Peer Mean:{' '}
                        {formatCurrencyPerSqFt(
                          granularDossier.projectRow.microMarketAvgRate,
                          property.currency
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Unit-Level PriceIQ Trace */}
                {granularDossier.projectRow.configRows.length > 0 && (
                  <div>
                    <h4 className="font-display text-sm font-semibold text-slate-950 mb-2.5">
                      Unit-Level Effective Rate Decomposition
                    </h4>
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3.5 font-medium">Configuration</th>
                            <th className="py-2.5 px-3 font-medium">Facing</th>
                            <th className="py-2.5 px-3 font-medium text-right">Size</th>
                            <th className="py-2.5 px-3 font-medium text-right">
                              Base / Sq.Ft.
                            </th>
                            <th className="py-2.5 px-3 font-medium text-right">
                              All-In / Sq.Ft.
                            </th>
                            <th className="py-2.5 px-3.5 font-medium text-right">
                              vs. Locality
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {granularDossier.projectRow.configRows.map((cfg) => (
                            <tr key={cfg.configId} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3.5 font-medium text-slate-900">
                                {cfg.label}
                                {cfg.villaType ? ` · ${cfg.villaType}` : ''}
                                {cfg.isCornerUnit ? ' · Corner' : ''}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{cfg.facing}</td>
                              <td className="py-2.5 px-3 text-right font-mono-nums text-slate-700">
                                {cfg.plotSizeSqYards
                                  ? `${cfg.plotSizeSqYards} Sq.Yds`
                                  : `${cfg.areaSqFt.toLocaleString()} sq.ft.`}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-nums text-slate-600">
                                {formatCurrencyPerSqFt(
                                  cfg.baseRatePerSqFt,
                                  property.currency
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-teal-800">
                                {formatCurrencyPerSqFt(
                                  cfg.effectiveRatePerSqFt,
                                  property.currency
                                )}
                              </td>
                              <td
                                className={`py-2.5 px-3.5 text-right font-mono-nums font-medium ${
                                  cfg.deltaVsLocalityPct <= -5
                                    ? 'text-teal-700'
                                    : cfg.deltaVsLocalityPct >= 5
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {cfg.deltaVsLocalityPct > 0 ? '+' : ''}
                                {cfg.deltaVsLocalityPct}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 6-Point Regulatory & Technical Filing Dossier */}
                <div className="pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-display text-sm font-semibold text-slate-950">
                      Regulatory & Sanction Dossier Audit
                    </h4>
                    <span className="font-mono-nums text-xs text-slate-600">
                      {granularDossier.projectRow.verifiedChecks}/
                      {granularDossier.projectRow.totalChecks} records documented
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {granularDossier.projectRow.complianceChecks.map((chk) => (
                      <div
                        key={chk.key}
                        className="p-3 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {chk.verified ? (
                            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                          ) : (
                            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900">
                              {chk.label}
                            </p>
                            <p className="font-mono-nums text-[11px] text-slate-600 truncate mt-0.5">
                              {chk.detail}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            chk.verified ? 'text-teal-700' : 'text-amber-700'
                          }`}
                        >
                          {chk.verified ? 'Verified' : 'Pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Micro-Market Peer Comparison */}
                {granularDossier.microMarketPeers.length > 0 && (
                  <div className="pt-4 border-t border-slate-100">
                    <h4 className="font-display text-sm font-semibold text-slate-950 mb-2.5">
                      Nearby Micro-Market Comparables
                    </h4>
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3.5 font-medium">Comparable</th>
                            <th className="py-2 px-3 font-medium">Type & Density</th>
                            <th className="py-2 px-3 font-medium text-right">
                              Effective Rate
                            </th>
                            <th className="py-2 px-3.5 font-medium text-right">
                              Inspect
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {granularDossier.microMarketPeers.map((peer) => (
                            <tr key={peer.property.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3.5">
                                <div className="font-medium text-slate-900">
                                  {peer.property.title}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {peer.property.locality} · {peer.reraIdDisplay}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono-nums text-slate-600">
                                {peer.property.propertyType} · {peer.densityLabel}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-teal-800 whitespace-nowrap">
                                {formatCurrencyPerSqFt(
                                  peer.effectiveRatePerSqFt,
                                  peer.property.currency
                                )}
                              </td>
                              <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => onSelectPeerProperty?.(peer.property)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
                                >
                                  Compare
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
          </div>

          {renderSectionTransitionFooter(
            'Granular Market Intelligence',
            'rera_docs',
            'RERA Approvals & Documents'
          )}
        </section>

        <section
          id="section-rera_docs"
          ref={(el) => {
            sectionRefs.current.rera_docs = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-4">
            {property.reraId ? (
              mountedHeavySections.rera_docs ? (
                <ReraDocumentsViewer
                  reraId={property.reraId}
                  cityHint={property.city}
                  allProperties={allProperties}
                  matchedProperty={effectiveProperty}
                  preloadedMedia={media}
                  initialData={officialDocsData}
                  initialSelectedDoc={selectedOfficialDoc}
                  initialViewerTarget={selectedViewerTarget}
                  onScanAnother={
                    onOpenQrScanner
                      ? () => onOpenQrScanner(property.reraId)
                      : undefined
                  }
                />
              ) : (
                <div className="min-h-[240px] rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
                  Loading official RERA records &amp; sanctioned document viewer...
                </div>
              )
            ) : (
              <div className="p-8 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-3">
                <QrCode className="w-8 h-8 text-teal-700 mx-auto" />
                <h3 className="font-display text-base font-semibold text-slate-950">
                  No RERA Registration ID Declared on Listing
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Scan a RERA QR code from the developer brochure or site hoarding to inspect official RERA portal documents internally.
                </p>
                {onOpenQrScanner && (
                  <button
                    type="button"
                    onClick={() => onOpenQrScanner()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Scan RERA QR Code
                  </button>
                )}
              </div>
            )}
          </div>

          {renderSectionTransitionFooter(
            'RERA & Official Documents',
            'location',
            'Location Highlights & Map'
          )}
        </section>

        <section
          id="section-location"
          ref={(el) => {
            sectionRefs.current.location = el;
          }}
          className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
        >
          <div className="space-y-6">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
                      <Compass className="w-4 h-4 text-teal-700" />
                      Location & Neighborhood Highlights
                    </h3>
                    {property.googleMapsUrl && (
                      <a
                        href={property.googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline"
                      >
                        Open in Google Maps
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mb-4">{property.address}</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                    {property.locationHighlights.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-teal-700">
                            {item.category}
                          </p>
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {item.name}
                          </p>
                        </div>
                        <div className="text-right shrink-0 font-mono-nums">
                          <p className="text-xs font-semibold text-slate-900">
                            {item.distance}
                          </p>
                          <p className="text-[11px] text-slate-500">{item.travelTime}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {locationBrochureMedia.length > 0 && (
                    <div className="mb-6 space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Brochure Location Map &amp; Connectivity Highlights
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {locationBrochureMedia.map((item, idx) => (
                          <button
                            key={item.id || `loc-media-${idx}`}
                            type="button"
                            onClick={() => openLightbox(item.imageUrl, item.title)}
                            className="group text-left border border-slate-200 hover:border-teal-600 rounded-xl overflow-hidden bg-white transition-colors cursor-zoom-in"
                          >
                            <div className="relative bg-slate-50">
                              <img
                                src={item.imageUrl}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                className="w-full aspect-[4/3] object-contain bg-white"
                              />
                              <span className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-slate-950/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                <Maximize2 className="w-3.5 h-3.5" />
                              </span>
                            </div>
                            <p className="px-3 py-2 border-t border-slate-100 text-xs font-medium text-slate-800 truncate">
                              {item.title}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {apiKey ? (
                  mountedHeavySections.location ? (
                    <div className="relative h-[340px] rounded-xl overflow-hidden border border-slate-200 map-spotlight-active shadow-inner">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 shadow-[inset_0_0_80px_rgba(15,23,42,0.18)] z-[1]"
                      />
                      <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 px-2.5 py-1 rounded-full bg-slate-950/80 backdrop-blur-sm text-white text-[10px] font-medium shadow-sm border border-slate-800 flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-amber-300 fill-amber-300" />
                        <span>Spotlight</span>
                      </div>
                      <GoogleMapView
                        mapId="DEMO_MAP_ID"
                        defaultCenter={{ lat: property.lat, lng: property.lng }}
                        defaultZoom={14}
                        gestureHandling="cooperative"
                        clickableIcons={false}
                        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                        style={{ width: '100%', height: '100%' }}
                      >
                        <AdvancedMarker position={{ lat: property.lat, lng: property.lng }}>
                          <div className="property-highlight-marker relative flex flex-col items-center cursor-default select-none">
                            {/* Radiant pulsing beacon wave halo */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full property-beacon-wave-active bg-teal-500/35 ring-1 ring-teal-400"
                            />
                            {/* High-contrast luxury beacon pin */}
                            <div className="relative px-2.5 py-1 rounded-full bg-slate-950 text-white border-[1.5px] border-amber-400 ring-2 ring-amber-400/40 shadow-[0_8px_20px_rgba(15,23,42,0.55)] flex items-center gap-1.5 whitespace-nowrap">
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
                    </div>
                  ) : (
                    <div className="h-[340px] rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
                      Loading interactive neighborhood map...
                    </div>
                  )
                ) : (
                  <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-teal-700" />
                    Coordinates: {property.lat.toFixed(4)}, {property.lng.toFixed(4)}
                  </div>
                )}
          </div>
        </section>

        {property.isGroupBuyEnabled && (
          <section
            id="section-group_buy"
            ref={(el) => {
              sectionRefs.current.group_buy = el;
            }}
            className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 scroll-mt-[170px] md:scroll-mt-[126px]"
          >
            <GroupBuyWidget property={property} />
          </section>
        )}

        {detailSimilarFeed.items.length > 0 && onSelectPeerProperty && (
          <section className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
            <SimilarPropertiesSection
              feed={detailSimilarFeed}
              variant="detail"
              title={`Similar Properties to ${property.title}`}
              savedIds={savedIds}
              compareIds={compareIds}
              onSelectProperty={onSelectPeerProperty}
              onToggleSave={onToggleSave}
              onToggleCompare={onToggleCompare}
            />
          </section>
        )}

        {/* Upward Category, Locality & Developer Discovery Links */}
        {(() => {
          const taxLinks = getProjectDiscoveryTaxonomyLinks(property);
          const citySlug = slugifyEntity(
            taxLinks.cityLabel.toLowerCase() === 'bangalore'
              ? 'Bengaluru'
              : taxLinks.cityLabel
          );
          const catSlug = getCategorySlugForPropertyType(property.propertyType);
          const locSlug = taxLinks.localityPath
            ? taxLinks.localityPath.replace(/^\/areas\//, '')
            : null;
          const devSlug = taxLinks.developerPath
            ? taxLinks.developerPath.replace(/^\/developers\//, '')
            : null;
          return (
            <nav
              aria-label="Explore Related Category, Locality & Builder Pages"
              className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-950">
                  Discover Related Projects &amp; Guides
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Browse verified alternatives by city, neighborhood guide, property category, or developer portfolio.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                <a
                  href={taxLinks.cityPath}
                  onClick={(e) => {
                    if (onOpenCity) {
                      e.preventDefault();
                      onOpenCity(citySlug);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800 transition-colors whitespace-nowrap"
                >
                  {taxLinks.cityLabel} Hub
                </a>
                {taxLinks.localityPath && locSlug && (
                  <a
                    href={taxLinks.localityPath}
                    onClick={(e) => {
                      if (onOpenLocality) {
                        e.preventDefault();
                        onOpenLocality(locSlug);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800 transition-colors whitespace-nowrap"
                  >
                    {taxLinks.localityLabel} Guide
                  </a>
                )}
                <a
                  href={taxLinks.categoryPath}
                  onClick={(e) => {
                    if (onOpenCategory) {
                      e.preventDefault();
                      onOpenCategory(catSlug, citySlug);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800 transition-colors whitespace-nowrap"
                >
                  {taxLinks.categoryLabel}
                </a>
                {taxLinks.developerPath && devSlug && taxLinks.developerLabel && (
                  <a
                    href={taxLinks.developerPath}
                    onClick={(e) => {
                      if (onOpenDeveloper) {
                        e.preventDefault();
                        onOpenDeveloper(devSlug);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800 transition-colors whitespace-nowrap"
                  >
                    More by {taxLinks.developerLabel}
                  </a>
                )}
              </div>
            </nav>
          );
        })()}

          {showInquirySection && (
            <section
              ref={inquirySectionRef}
              aria-label="Schedule Site Visit or Unit Inquiry"
              className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-950">
                    Schedule Site Visit &amp; Instant Callback
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Request unit cost sheets, schedule a private site tour, or book an online presentation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInquirySection(false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 hover:text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Close
                </button>
              </div>
              <PropertyInquirySidebar
                property={property}
                allProperties={allProperties}
                preferredConfig={preferredConfig}
                onPreferredConfigChange={setPreferredConfig}
                message={message}
                onMessageChange={setMessage}
                phoneInputRef={phoneInputRef}
                unitSelectionEpoch={unitSelectionEpoch}
                layout="inline"
              />
            </section>
          )}
        </div>

        {shareStatus !== 'idle' && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2.5 px-4 py-2.5 rounded-xl shadow-xl border text-xs font-medium whitespace-nowrap ${
              shareStatus === 'copied'
                ? 'bg-slate-950 border-slate-800 text-white'
                : 'bg-red-950 border-red-800 text-red-100'
            }`}
          >
            {shareStatus === 'copied' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Current URL copied to clipboard</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-4 h-4 text-red-300 shrink-0" />
                <span>Unable to copy URL to clipboard</span>
              </>
            )}
            <button
              type="button"
              onClick={() => setShareStatus('idle')}
              aria-label="Dismiss notification"
              className="ml-1 p-0.5 rounded text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {lightboxImage && (() => {
          const currentIdx = allPropertyGalleryItems.findIndex(
            (g) => g.url === lightboxImage.url
          );
          const hasGalleryNav = allPropertyGalleryItems.length > 1 && currentIdx >= 0;
          const prevItem = hasGalleryNav
            ? allPropertyGalleryItems[
                (currentIdx - 1 + allPropertyGalleryItems.length) %
                  allPropertyGalleryItems.length
              ]
            : null;
          const nextItem = hasGalleryNav
            ? allPropertyGalleryItems[(currentIdx + 1) % allPropertyGalleryItems.length]
            : null;

          return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.title}
            className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-sm flex flex-col"
            onClick={() => {
              setLightboxImage(null);
              setLightboxZoom(1);
            }}
          >
            <div
              className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-white/10 bg-slate-950/80 text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 min-w-0">
                <p className="text-xs sm:text-sm font-medium truncate">
                  {lightboxImage.title}
                </p>
                {hasGalleryNav && (
                  <span className="font-mono-nums text-xs text-slate-400 whitespace-nowrap shrink-0">
                    {currentIdx + 1} / {allPropertyGalleryItems.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasGalleryNav && prevItem && nextItem && (
                  <>
                    <button
                      type="button"
                      onClick={() => openLightbox(prevItem.url, prevItem.title)}
                      aria-label="Previous photo"
                      className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openLightbox(nextItem.url, nextItem.title)}
                      aria-label="Next photo"
                      className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                  disabled={lightboxZoom <= 1}
                  aria-label="Zoom out"
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 transition-colors"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-2.5 py-1 text-xs font-mono-nums text-slate-200 min-w-[3.25rem] text-center">
                  {Math.round(lightboxZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                  disabled={lightboxZoom >= 3}
                  aria-label="Zoom in"
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 transition-colors"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {lightboxZoom > 1 && (
                  <button
                    type="button"
                    onClick={() => setLightboxZoom(1)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setLightboxImage(null);
                    setLightboxZoom(1);
                  }}
                  aria-label="Close full resolution view"
                  className="ml-1 p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div
              className="flex-1 overflow-auto p-4 sm:p-8 flex relative"
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={lightboxImage.url}
                alt={lightboxImage.title}
                referrerPolicy="no-referrer"
                onClick={() =>
                  setLightboxZoom((z) => (z >= 3 ? 1 : Number((z + 0.5).toFixed(1))))
                }
                style={
                  lightboxZoom > 1
                    ? {
                        width: `${Math.round(lightboxZoom * 80)}vw`,
                        maxWidth: 'none',
                        height: 'auto',
                      }
                    : undefined
                }
                className={`m-auto object-contain rounded-lg shadow-2xl ${
                  lightboxZoom === 1 ? 'max-w-full max-h-full' : ''
                } ${lightboxZoom >= 3 ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
              />
            </div>
          </div>
          );
        })()}

      <ProjectAiChatbotWidget
        property={property}
        persistedUnits={liveUnits}
        open={isProjectChatOpen}
        onOpenChange={setIsProjectChatOpen}
        variant="portal"
        onJumpToTab={(tab) => switchDetailTab(tab)}
        onRequestTour={() => {
          setShowInquirySection(true);
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              inquirySectionRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
              });
            }, 60);
          }
        }}
      />
    </div>
  );
};
