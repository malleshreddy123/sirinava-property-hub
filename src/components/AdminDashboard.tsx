import React, { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMapView,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  ScanSearch,
  Scissors,
  Sparkles,
  Table,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  SAMPLE_BROCHURE_TEXT,
  SAMPLE_COST_SHEET_TEXT,
} from '../data/samplePortfolio';
import {
  getCanonicalMicrositePath,
  getCanonicalMicrositeUrl,
} from '../utils/seoManager';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import {
  DriveAssetRole,
  DriveFolderScanResult,
  groupProjectFilesByRole,
  scanDriveProjectFolders,
  ScannedDriveProject,
} from '../services/googleDriveService';
import {
  buildSampleMassUploadCsv,
  DriveSpreadsheetSummary,
  extractSpreadsheetId,
  fetchSpreadsheetMetadata,
  fetchSpreadsheetRows,
  listDriveSpreadsheets,
  SheetImportRow,
  SpreadsheetTabInfo,
} from '../services/googleSheetsService';
import {
  classifyFirestoreError,
  deletePropertyWithMedia,
  fetchAdminPropertiesPage,
  fetchPropertyMedia,
  FirestoreUiError,
  formatFirestoreErrorMessage,
  PROPERTIES_PAGE_SIZE,
  PropertyPageResult,
  sanitizeId,
  saveExtractedUnitsBatch,
  savePropertyWithMedia,
  seedSamplePortfolio,
  subscribeInquiries,
  subscribePropertyCacheUpdates,
  updateInquiryStatus,
  updatePropertyCoverImage,
  updatePropertyMicrositeConfig,
  updatePropertyPublishStatus,
} from '../services/propertyService';
import {
  AmenityCategoryKey,
  CategorizedAmenities,
  CostComponentInclusionMode,
  CostComponentPricingUnit,
  FlatConfig,
  FlatConfigAvailabilityStatus,
  InquiryRecord,
  InquiryStatus,
  MediaCategory,
  PAYMENT_PLAN_DETAILS,
  PAYMENT_PLAN_OPTIONS,
  ParsedPropertyPayload,
  PaymentPlanOption,
  PlanComponentPricingProfile,
  PossessionStatus,
  PriceComponentOverride,
  PricingComponentKey,
  PROJECT_MICROSITE_THEMES,
  ProjectMicrositeTheme,
  PropertyMediaItem,
  PropertyRecord,
  PropertyType,
  PropertyUnitItem,
  PublishStatus,
  sanitizePaymentPlansList,
  UNIT_SELLER_CATEGORIES,
  UnitSellerCategory,
} from '../types/property';
import {
  AMENITY_CATEGORY_META,
  mergeCategorizedIntoFlatAmenities,
  resolveCategorizedAmenities,
  sanitizeCategorizedAmenities,
  sanitizeSpecificationsList,
} from '../utils/amenitiesAndSpecs';
import {
  compressImageFile,
  ExtractedPageImage,
  extractNeatMasterElevationImage,
  extractPageImagesFromBase64,
  PreparedDocument,
  prepareBrochureDocument,
  prepareCostSheetDocument,
  reextractHighResFloorPlanPages,
} from '../utils/documentProcessor';
import {
  buildCleanMediaTitle,
  collectFloorPlanPageNumbers,
  normalizeSectionType,
  resolveCategoryForSection,
  resolvePersistedSectionTag,
  shouldSkipBrochurePage,
} from '../utils/brochureSections';
import {
  buildMediaToSaveFromDraft,
  enrichDraftWithElevationAndUnits,
  mergeDriveAssetsIntoPropertyDraft,
  mergeWithExistingPropertyRecord,
  parseDriveBundleWithServer,
  prepareDriveProjectBundle,
} from '../utils/driveProjectImporter';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  calculateCarpetAreaFromFloorPlanApi,
  collectFloorPlanImagesForConfig,
} from '../utils/carpetAreaCalculator';
import {
  cropDetectedFloorPlanPanels,
  matchDetectedPanelToFlatConfig,
  resolveExactFloorPlanForConfig,
  splitFloorPlanImageWithApi,
} from '../utils/floorPlanGrouping';
import {
  detectMasterLayoutHotspotsWithApi,
  mergeDetectedHotspotsIntoTowers,
} from '../utils/masterLayoutHotspots';
import {
  formatCompactPriceToken,
  isCorruptedPriceDisplay,
  isPlausibleUnitPrice,
} from '../utils/propertyMetrics';
import { ReraValidationSection } from './ReraValidationSection';
import { AdminCostSheetStudio } from './AdminCostSheetStudio';
import { AdminUnitManager } from './AdminUnitManager';
import { AdminProsConsFaqEditor } from './AdminProsConsFaqEditor';
import { AdminCrmFeedPanel } from './AdminCrmFeedPanel';
import { AdminVisitorAnalytics } from './AdminVisitorAnalytics';

type AdminTab =
  | 'upload'
  | 'mass_upload'
  | 'portfolio'
  | 'unit_inventory'
  | 'cost_sheet_studio'
  | 'rera_validation'
  | 'inquiries'
  | 'crm_feed'
  | 'visitor_analytics';
type EditorSection =
  | 'overview'
  | 'media'
  | 'towers_flats'
  | 'cost_sheet'
  | 'highlights'
  | 'pros_faqs';

interface DraftMediaItem {
  id: string;
  category: MediaCategory;
  title: string;
  flatConfigLabel: string;
  floorLevel: string;
  imageUrl: string;
}

interface RowImportState {
  status: 'pending' | 'importing' | 'done' | 'error';
  message?: string;
  warnings?: string[];
  savedId?: string;
}

const BUILDER_COMPONENT_FIELDS: Array<{
  key: PricingComponentKey;
  label: string;
  supportsThreshold?: boolean;
  defaultUnit?: CostComponentPricingUnit;
}> = [
  { key: 'floorRise', label: 'Floor Rise', supportsThreshold: true, defaultUnit: 'per_area' },
  { key: 'facing', label: 'Facing Charges', defaultUnit: 'per_area' },
  { key: 'amenities', label: 'Amenities Charges', defaultUnit: 'fixed' },
  { key: 'carParking', label: 'Car Parking Charges', defaultUnit: 'fixed' },
  { key: 'corner', label: 'Corner Premium', defaultUnit: 'per_area' },
  { key: 'view', label: 'View Premium', defaultUnit: 'per_area' },
  { key: 'clubhouse', label: 'Clubhouse Charges', defaultUnit: 'fixed' },
  { key: 'infra', label: 'Infra & EV Charges', defaultUnit: 'fixed' },
  { key: 'gst', label: 'GST on Agreement Value', defaultUnit: 'percent_of_base' },
  { key: 'registration', label: 'Registration & Stamp Duty', defaultUnit: 'percent_of_base' },
  { key: 'corpus', label: 'Corpus Fund', defaultUnit: 'per_area' },
  { key: 'maintenance', label: 'Advance Maintenance', defaultUnit: 'per_area' },
  { key: 'legal', label: 'Legal & Doc Charges', defaultUnit: 'fixed' },
];

function pruneBuilderPlanProfile(
  profile?: PlanComponentPricingProfile
): PlanComponentPricingProfile | undefined {
  if (!profile) return undefined;
  const next: PlanComponentPricingProfile = {};
  if (typeof profile.baseRatePerSqFt === 'number' && profile.baseRatePerSqFt > 0) {
    next.baseRatePerSqFt = profile.baseRatePerSqFt;
  }
  if (typeof profile.totalPackagePrice === 'number' && profile.totalPackagePrice > 0) {
    next.totalPackagePrice = profile.totalPackagePrice;
  }
  if (typeof profile.gstPct === 'number' && profile.gstPct >= 0) {
    next.gstPct = profile.gstPct;
  }
  for (const field of BUILDER_COMPONENT_FIELDS) {
    const ov = profile[field.key];
    if (ov && (ov.mode === 'charge' || ov.mode === 'included' || ov.mode === 'excluded')) {
      const cleanedOv: PriceComponentOverride = { mode: ov.mode };
      if (ov.mode === 'charge') {
        if (typeof ov.amount === 'number' && Number.isFinite(ov.amount) && ov.amount >= 0) {
          cleanedOv.amount = ov.amount;
        }
        if (
          ov.unit === 'per_area' ||
          ov.unit === 'fixed' ||
          ov.unit === 'percent_of_base'
        ) {
          cleanedOv.unit = ov.unit;
        }
        if (
          field.supportsThreshold &&
          typeof ov.thresholdFloor === 'number' &&
          ov.thresholdFloor >= 0
        ) {
          cleanedOv.thresholdFloor = ov.thresholdFloor;
        }
      }
      next[field.key] = cleanedOv;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function pruneBuilderPlanPricingMap(
  map?: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>>
): Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> | undefined {
  if (!map) return undefined;
  const cleaned: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> = {};
  for (const [planKey, profile] of Object.entries(map)) {
    const pruned = pruneBuilderPlanProfile(profile);
    if (pruned) {
      cleaned[planKey as PaymentPlanOption] = pruned;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function createBlankDraft(): Omit<
  PropertyRecord,
  'createdBy' | 'createdAt' | 'updatedAt'
> {
  return {
    id: `prop-${Date.now()}`,
    title: '',
    developer: '',
    propertyType: 'Apartment',
    possessionStatus: 'Under Construction',
    publishStatus: 'published',
    reraId: '',
    description: '',
    address: '',
    locality: 'Kokapet',
    city: 'Hyderabad',
    lat: 17.3924,
    lng: 78.3324,
    googleMapsUrl: '',
    virtualTourUrl: '',
    walkthroughVideoUrl: '',
    currency: 'INR',
    minPrice: 0,
    maxPrice: 0,
    priceDisplay: '',
    minAreaSqFt: 0,
    maxAreaSqFt: 0,
    totalUnits: 0,
    totalTowers: 1,
    landExtent: '',
    roadWidthsFt: [],
    hasClubhouse: false,
    isGroupBuyEnabled: false,
    groupBuyMaxSavings: '₹9.8 Lakhs',
    microsite: {
      enabled: false,
      theme: 'obsidian_gold',
      headline: '',
      subheadline: '',
      ctaLabel: 'Private Viewing',
      showGroupBuy: true,
      showMortgageSection: true,
    },
    aiKnowledge: {
      enabled: true,
      welcomeNote: '',
      customKnowledge: '',
      suggestedPrompts: [],
    },
    coverImage: '/src/assets/images/elevation_skyline_residences_1795283065022.jpg',
    bhkOptions: [],
    towers: [],
    flatConfigs: [],
    costSheet: {
      baseRatePerSqFt: '',
      floorRiseCharge: '',
      plcNotes: '',
      carParkingFee: '',
      clubhouseFee: '',
      amenitiesFee: '',
      infraFee: '',
      gstNotes: '',
      stampDutyNotes: '',
      otherCharges: '',
      paymentSchedule: [],
      builderPlanPricing: undefined,
      seo: {
        canonicalSlug: '',
        previousSlugs: [],
      },
    },
    seo: {
      canonicalSlug: '',
      previousSlugs: [],
    },
    locationHighlights: [],
    amenities: [],
    categorizedAmenities: undefined,
    specifications: [],
    paymentPlans: ['Flexible'],
    approvedBanks: ['ICICI Bank', 'SBI', 'Axis Bank', 'Kotak Mahindra Bank', 'HDFC Bank'],
    builderAbout: '',
    builderExperienceYears: undefined,
    builderLocations: [],
    brochureFileName: '',
    costSheetFileName: '',
    pros: [],
    cons: [],
    faqs: [],
  };
}

function buildPropertyDraftFromParsed(
  parsed: ParsedPropertyPayload,
  pageImages: ExtractedPageImage[],
  brochureFileName: string,
  costSheetFileName: string,
  publishStatus: PublishStatus = 'published'
): {
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  media: DraftMediaItem[];
} {
  const generatedId = sanitizeId(parsed.title || `prop-${Date.now()}`);
  const validTypes: PropertyType[] = ['Apartment', 'Villa', 'Penthouse', 'Plot', 'Mixed-Use'];
  const validPossessions: PossessionStatus[] = [
    'Ready to Move',
    'Under Construction',
    'New Launch',
  ];
  const resolvedType: PropertyType = validTypes.includes(parsed.propertyType)
    ? parsed.propertyType
    : 'Apartment';
  const isNoTowerType = resolvedType === 'Villa' || resolvedType === 'Plot';

  const segregatedMedia: DraftMediaItem[] = [];

  if (pageImages.length > 0) {
    const classificationMap = new Map<number, (typeof parsed.pageClassification)[number]>();
    (parsed.pageClassification || []).forEach((item) => {
      classificationMap.set(item.pageNumber, item);
    });

    pageImages.forEach((pg, index) => {
      const cls = classificationMap.get(pg.pageNumber);
      if (shouldSkipBrochurePage(cls, resolvedType)) {
        return;
      }
      const sectionType = normalizeSectionType(
        cls?.sectionType,
        cls?.category,
        cls?.title,
        resolvedType
      );
      if (sectionType === 'blank_or_contact') {
        return;
      }
      const mappedCategory = resolveCategoryForSection(
        sectionType,
        cls?.category || (index === 0 ? 'elevation' : 'layout')
      );
      if (!mappedCategory) return;

      const cleanFloorLevel =
        mappedCategory === 'floor_plan'
          ? (cls?.floorLevel || '').trim()
          : resolvePersistedSectionTag(sectionType, mappedCategory);

      const cleanTitle = buildCleanMediaTitle({
        rawTitle: cls?.title,
        sectionType,
        category: mappedCategory,
        propertyTitle: parsed.title,
        flatConfigLabel: cls?.flatConfigLabel,
        floorLevel: cls?.floorLevel,
      });

      segregatedMedia.push({
        id: `page-${pg.pageNumber}`,
        category: mappedCategory,
        title: cleanTitle,
        flatConfigLabel: cls?.flatConfigLabel || '',
        floorLevel: cleanFloorLevel,
        imageUrl: pg.dataUrl,
      });
    });
  }

  if (segregatedMedia.length === 0) {
    const defaultElevation =
      resolvedType === 'Villa'
        ? '/src/assets/images/elevation_courtyard_villas_1795283064609.jpg'
        : '/src/assets/images/elevation_skyline_residences_1795283065022.jpg';

    segregatedMedia.push(
      {
        id: 'sample-elevation',
        category: 'elevation',
        title: `${parsed.title || 'Project'} Exterior Elevation`,
        flatConfigLabel: '',
        floorLevel: '',
        imageUrl: defaultElevation,
      },
      {
        id: 'sample-layout',
        category: 'layout',
        title: 'Master Site Plan',
        flatConfigLabel: '',
        floorLevel: '',
        imageUrl: '/src/assets/images/master_layout_plan_1795283064321.jpg',
      },
      {
        id: 'sample-floorplan',
        category: 'floor_plan',
        title: parsed.flatConfigs?.[0]?.label || 'Unit Floor Plan',
        flatConfigLabel: parsed.flatConfigs?.[0]?.label || '',
        floorLevel: resolvedType === 'Villa' ? 'Ground Floor' : '',
        imageUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
      }
    );
  }

  const firstElevation =
    segregatedMedia.find((m) => m.category === 'elevation')?.imageUrl ||
    segregatedMedia[0]?.imageUrl ||
    '/src/assets/images/elevation_skyline_residences_1795283065022.jpg';

  const findPageUrl = (pageNum?: number) =>
    pageNum && pageNum > 0
      ? pageImages.find((p) => p.pageNumber === pageNum)?.dataUrl
      : undefined;

  const findFloorMediaUrl = (cfgLabel: string, bhk: string, level: string) =>
    segregatedMedia.find(
      (m) =>
        m.category === 'floor_plan' &&
        (m.floorLevel.toLowerCase() === level.toLowerCase() ||
          m.title.toLowerCase().includes(level.toLowerCase())) &&
        (!m.flatConfigLabel ||
          m.flatConfigLabel.toLowerCase() === cfgLabel.toLowerCase() ||
          m.title.toLowerCase().includes(bhk.toLowerCase()))
    )?.imageUrl;

  const mappedFlats: FlatConfig[] = (parsed.flatConfigs || []).map((f, idx) => {
    const plotSqYds =
      f.plotSizeSqYards !== undefined && Number(f.plotSizeSqYards) > 0
        ? Math.round(Number(f.plotSizeSqYards))
        : undefined;
    const rawSbu = Number(f.superBuiltUpSqFt) || (plotSqYds ? plotSqYds * 9 : 0);
    const rawCarpet =
      Number(f.carpetAreaSqFt) > 0
        ? Math.round(Number(f.carpetAreaSqFt))
        : plotSqYds
          ? plotSqYds * 9
          : rawSbu > 0
            ? Math.round(rawSbu * 0.72)
            : 0;

    const matchedPage =
      findPageUrl(f.brochurePageNumber) ||
      resolveExactFloorPlanForConfig({
        config: {
          id: f.id || `flat-${idx + 1}`,
          label: f.label || `Unit ${idx + 1}`,
          bhk: f.bhk || (plotSqYds ? `${plotSqYds} Sq.Yds` : '3 BHK'),
          carpetAreaSqFt: rawCarpet,
          superBuiltUpSqFt: rawSbu,
          facing: f.facing || 'East',
          bathrooms: Number(f.bathrooms) || (resolvedType === 'Plot' ? 0 : 2),
          balconies: Number(f.balconies) || (resolvedType === 'Plot' ? 0 : 1),
          basePrice: Number(f.basePrice) || 0,
          allInclusivePrice: Number(f.allInclusivePrice) || 0,
          priceFormatted: f.priceFormatted || 'On Request',
          ...(plotSqYds ? { plotSizeSqYards: plotSqYds } : {}),
        },
        floorPlanMedia: segregatedMedia,
        propertyType: resolvedType,
        totalConfigsCount: (parsed.flatConfigs || []).length,
      });

    const groundUrl =
      findPageUrl(f.groundFloorPageNumber) ||
      findFloorMediaUrl(f.label || '', f.bhk || '', 'Ground Floor');
    const firstUrl =
      findPageUrl(f.firstFloorPageNumber) ||
      findFloorMediaUrl(f.label || '', f.bhk || '', 'First Floor');
    const secondUrl =
      findPageUrl(f.secondFloorPageNumber) ||
      findFloorMediaUrl(f.label || '', f.bhk || '', 'Second Floor');

    return {
      id: f.id || `flat-${idx + 1}`,
      label: f.label || `Unit ${idx + 1}`,
      bhk: f.bhk || (plotSqYds ? `${plotSqYds} Sq.Yds` : '3 BHK'),
      carpetAreaSqFt: rawCarpet,
      superBuiltUpSqFt: rawSbu,
      facing: f.facing || 'East',
      bathrooms: Number(f.bathrooms) || (resolvedType === 'Plot' ? 0 : 2),
      balconies: Number(f.balconies) || (resolvedType === 'Plot' ? 0 : 1),
      basePrice: Number(f.basePrice) || 0,
      allInclusivePrice: Number(f.allInclusivePrice) || 0,
      priceFormatted: f.priceFormatted || 'On Request',
      ...(matchedPage ? { floorPlanUrl: matchedPage } : {}),
      ...(f.floorPlanGroup?.trim() ? { floorPlanGroup: f.floorPlanGroup.trim() } : {}),
      ...(f.unitSeries?.trim() ? { unitSeries: f.unitSeries.trim() } : {}),
      ...(f.villaType ? { villaType: f.villaType } : {}),
      ...(typeof f.hasMaidRoom === 'boolean' ? { hasMaidRoom: f.hasMaidRoom } : {}),
      ...(typeof f.hasHomeTheater === 'boolean'
        ? { hasHomeTheater: f.hasHomeTheater }
        : {}),
      ...(groundUrl ? { groundFloorPlanUrl: groundUrl } : {}),
      ...(firstUrl ? { firstFloorPlanUrl: firstUrl } : {}),
      ...(secondUrl ? { secondFloorPlanUrl: secondUrl } : {}),
      ...(plotSqYds ? { plotSizeSqYards: plotSqYds } : {}),
      ...(typeof f.isCornerUnit === 'boolean' ? { isCornerUnit: f.isCornerUnit } : {}),
      ...(f.roadWidthFt !== undefined && Number(f.roadWidthFt) > 0
        ? { roadWidthFt: Math.round(Number(f.roadWidthFt)) }
        : {}),
      ...(Array.isArray(f.carpetAreaRooms) && f.carpetAreaRooms.length > 0
        ? { carpetAreaRooms: f.carpetAreaRooms }
        : {}),
      ...(f.carpetAreaSource ? { carpetAreaSource: f.carpetAreaSource } : {}),
      ...(f.availabilityStatus === 'available' ||
      f.availabilityStatus === 'limited' ||
      f.availabilityStatus === 'sold_out'
        ? { availabilityStatus: f.availabilityStatus }
        : {}),
    };
  });

  const cleanRoadWidths = Array.isArray(parsed.roadWidthsFt)
    ? Array.from(
        new Set(
          parsed.roadWidthsFt
            .map((r) => Math.round(Number(r)))
            .filter((r) => Number.isFinite(r) && r > 0 && r <= 300)
        )
      ).sort((a, b) => a - b)
    : [];

  const towers = isNoTowerType
    ? []
    : (parsed.towers || []).map((t) => {
        const cleanBaseRate =
          t.baseRatePerSqFt !== undefined &&
          Number.isFinite(Number(t.baseRatePerSqFt)) &&
          Number(t.baseRatePerSqFt) > 0
            ? Math.round(Number(t.baseRatePerSqFt))
            : undefined;
        const planBaseRates: Partial<Record<PaymentPlanOption, number>> = {};
        if (t.planBaseRates && typeof t.planBaseRates === 'object') {
          for (const plan of PAYMENT_PLAN_OPTIONS) {
            const val = Number(t.planBaseRates[plan]);
            if (Number.isFinite(val) && val > 0) {
              planBaseRates[plan] = Math.round(val);
            }
          }
        }
        return {
          name: t.name || 'Tower',
          ...(typeof t.phaseName === 'string' && t.phaseName.trim()
            ? { phaseName: t.phaseName.trim().slice(0, 60) }
            : {}),
          ...(typeof t.reraId === 'string' && t.reraId.trim()
            ? { reraId: t.reraId.trim().slice(0, 80) }
            : {}),
          floors: Math.max(1, Number(t.floors) || 1),
          unitsPerFloor: Math.max(1, Number(t.unitsPerFloor) || 1),
          ...(t.liftsPerFloor !== undefined && Number(t.liftsPerFloor) >= 0
            ? { liftsPerFloor: Math.round(Number(t.liftsPerFloor)) }
            : {}),
          status: t.status || 'Under Construction',
          completionDate: t.completionDate || 'TBD',
          highlights: t.highlights || '',
          ...(cleanBaseRate ? { baseRatePerSqFt: cleanBaseRate } : {}),
          ...(Object.keys(planBaseRates).length > 0 ? { planBaseRates } : {}),
        };
      });

  const resolvedCurrency = parsed.currency || 'INR';

  const sanitizeCfgPrice = (val: unknown): number => {
    const n = Number(val);
    return isPlausibleUnitPrice(n, resolvedCurrency) ? Math.round(n) : 0;
  };

  const normalizedFlats: FlatConfig[] = mappedFlats.map((cfg) => {
    const cleanBase = sanitizeCfgPrice(cfg.basePrice);
    const cleanAllInc = sanitizeCfgPrice(cfg.allInclusivePrice);
    const displayNum = cleanAllInc || cleanBase;
    return {
      ...cfg,
      basePrice: cleanBase,
      allInclusivePrice: cleanAllInc,
      priceFormatted:
        displayNum > 0
          ? formatCompactPriceToken(displayNum, resolvedCurrency)
          : isCorruptedPriceDisplay(cfg.priceFormatted, resolvedCurrency)
            ? 'On Request'
            : cfg.priceFormatted,
    };
  });

  const minSqFtFromFlats = normalizedFlats.length
    ? Math.min(
        ...normalizedFlats
          .map((f) => f.superBuiltUpSqFt)
          .filter((n) => n >= 200 && n <= (resolvedType === 'Plot' ? 250_000 : 60_000)),
        Infinity
      )
    : 0;
  const maxSqFtFromFlats = normalizedFlats.length
    ? Math.max(
        ...normalizedFlats
          .map((f) => f.superBuiltUpSqFt)
          .filter((n) => n >= 200 && n <= (resolvedType === 'Plot' ? 250_000 : 60_000)),
        0
      )
    : 0;

  let minAreaSqFt = Number(parsed.minAreaSqFt) || 0;
  let maxAreaSqFt = Number(parsed.maxAreaSqFt) || 0;
  if (Number.isFinite(minSqFtFromFlats) && minSqFtFromFlats > 0 && maxSqFtFromFlats > 0) {
    if (
      minAreaSqFt <= 0 ||
      maxAreaSqFt <= 0 ||
      minAreaSqFt > maxAreaSqFt ||
      minAreaSqFt < minSqFtFromFlats * 0.65 ||
      maxAreaSqFt > maxSqFtFromFlats * 1.55
    ) {
      minAreaSqFt = minSqFtFromFlats;
      maxAreaSqFt = maxSqFtFromFlats;
    } else {
      minAreaSqFt = Math.min(minAreaSqFt, minSqFtFromFlats);
      maxAreaSqFt = Math.max(maxAreaSqFt, maxSqFtFromFlats);
    }
  } else if (minAreaSqFt > maxAreaSqFt && maxAreaSqFt > 0) {
    maxAreaSqFt = minAreaSqFt;
  } else if (minAreaSqFt <= 0) {
    minAreaSqFt = maxAreaSqFt;
  } else if (maxAreaSqFt <= 0) {
    maxAreaSqFt = minAreaSqFt;
  }

  const flatPricePool = normalizedFlats
    .flatMap((f) => [f.allInclusivePrice, f.basePrice])
    .filter((p) => isPlausibleUnitPrice(p, resolvedCurrency));
  const rawParsedMin = Number(parsed.minPrice) || 0;
  const rawParsedMax = Number(parsed.maxPrice) || 0;
  const validParsedMin = isPlausibleUnitPrice(rawParsedMin, resolvedCurrency)
    ? rawParsedMin
    : 0;
  const validParsedMax = isPlausibleUnitPrice(rawParsedMax, resolvedCurrency)
    ? rawParsedMax
    : 0;

  const minPrice =
    validParsedMin || (flatPricePool.length > 0 ? Math.min(...flatPricePool) : 0);
  const maxPrice = Math.max(
    minPrice,
    validParsedMax || (flatPricePool.length > 0 ? Math.max(...flatPricePool) : 0)
  );
  const priceDisplay =
    minPrice > 0
      ? !isCorruptedPriceDisplay(parsed.priceDisplay, resolvedCurrency) && validParsedMin > 0
        ? parsed.priceDisplay
        : (() => {
            const lo = formatCompactPriceToken(minPrice, resolvedCurrency);
            const hi = formatCompactPriceToken(maxPrice, resolvedCurrency);
            return minPrice === maxPrice || lo === hi ? lo : `${lo} – ${hi}`;
          })()
      : 'Price on Request';

  return {
    property: {
      id: generatedId,
      title: parsed.title || 'New Residential Project',
      developer: parsed.developer || 'Developer',
      propertyType: resolvedType,
      possessionStatus: validPossessions.includes(parsed.possessionStatus)
        ? parsed.possessionStatus
        : 'Under Construction',
      publishStatus,
      reraId: parsed.reraId || '',
      description: parsed.description || '',
      address: parsed.address || '',
      locality:
        parsed.locality ||
        (parsed.city && parsed.city.toLowerCase() !== 'hyderabad' ? '' : 'Kokapet'),
      city: parsed.city || 'Hyderabad',
      lat: Number(parsed.approximateLat) || 17.3924,
      lng: Number(parsed.approximateLng) || 78.3324,
      googleMapsUrl: parsed.googleMapsUrl || '',
      virtualTourUrl: parsed.virtualTourUrl || '',
      walkthroughVideoUrl: parsed.walkthroughVideoUrl || '',
      currency: resolvedCurrency,
      minPrice,
      maxPrice,
      priceDisplay,
      minAreaSqFt,
      maxAreaSqFt,
      totalUnits: Number(parsed.totalUnits) || 0,
      totalTowers: isNoTowerType
        ? 0
        : Number(parsed.totalTowers) || towers.length || 1,
      landExtent: parsed.landExtent || '',
      roadWidthsFt: cleanRoadWidths,
      hasClubhouse: Boolean(parsed.hasClubhouse),
      coverImage: firstElevation,
      bhkOptions: parsed.bhkOptions || [],
      towers,
      flatConfigs: normalizedFlats,
      costSheet: {
        ...createBlankDraft().costSheet,
        ...(parsed.costSheet || {}),
        baseRatePerSqFt:
          (parsed.costSheet?.baseRatePerSqFt || '').trim() ||
          (() => {
            const rates = towers
              .map((t) => Number(t.baseRatePerSqFt))
              .filter((r) => Number.isFinite(r) && r > 0);
            if (rates.length === 0) return '';
            const lo = Math.min(...rates);
            const hi = Math.max(...rates);
            return lo === hi
              ? `₹${lo.toLocaleString('en-IN')}/sq.ft.`
              : `₹${lo.toLocaleString('en-IN')} – ₹${hi.toLocaleString('en-IN')}/sq.ft.`;
          })(),
      },
      locationHighlights: parsed.locationHighlights || [],
      amenities: (() => {
        const cleanCat = sanitizeCategorizedAmenities(parsed.categorizedAmenities);
        return cleanCat
          ? mergeCategorizedIntoFlatAmenities(cleanCat, parsed.amenities || [])
          : parsed.amenities || [];
      })(),
      categorizedAmenities: sanitizeCategorizedAmenities(parsed.categorizedAmenities),
      specifications: sanitizeSpecificationsList(parsed.specifications) || [],
      paymentPlans: sanitizePaymentPlansList(parsed.paymentPlans, ['Flexible']),
      approvedBanks:
        Array.isArray(parsed.approvedBanks) && parsed.approvedBanks.length > 0
          ? parsed.approvedBanks.filter((b) => typeof b === 'string' && b.trim())
          : ['ICICI Bank', 'SBI', 'Axis Bank', 'Kotak Mahindra Bank', 'HDFC Bank'],
      builderAbout: (parsed.builderAbout || '').trim(),
      builderExperienceYears:
        parsed.builderExperienceYears && Number(parsed.builderExperienceYears) > 0
          ? Math.round(Number(parsed.builderExperienceYears))
          : undefined,
      builderLocations:
        Array.isArray(parsed.builderLocations) && parsed.builderLocations.length > 0
          ? parsed.builderLocations.filter((l) => typeof l === 'string' && l.trim())
          : parsed.city
            ? [parsed.city]
            : [],
      brochureFileName,
      costSheetFileName,
      pros: [],
      cons: [],
      faqs: [],
    },
    media: segregatedMedia,
  };
}

export const AdminDashboard: React.FC<{
  onBackToExplore: () => void;
  onOpenMicrosite?: (property: PropertyRecord) => void;
}> = ({
  onBackToExplore,
  onOpenMicrosite,
}) => {
  const {
    user,
    isAdmin,
    signInWithGoogle,
    workspaceAccessToken,
    connectGoogleWorkspace,
    connectGoogleWorkspaceDirect,
    clearWorkspaceToken,
  } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('upload');
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [loadingProperties, setLoadingProperties] = useState(true);
  const [loadingMoreProperties, setLoadingMoreProperties] = useState(false);
  const [hasMoreProperties, setHasMoreProperties] = useState(false);
  const [propertiesCursor, setPropertiesCursor] =
    useState<PropertyPageResult['nextCursor']>(null);
  const [usingCachedPortfolio, setUsingCachedPortfolio] = useState(false);
  const [portfolioError, setPortfolioError] = useState<FirestoreUiError | null>(null);
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [inquiriesError, setInquiriesError] = useState<FirestoreUiError | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [togglingSiteId, setTogglingSiteId] = useState<string | null>(null);
  const [copiedSiteId, setCopiedSiteId] = useState<string | null>(null);

  // Upload & Parse State
  const [brochureDoc, setBrochureDoc] = useState<PreparedDocument | null>(null);
  const [costSheetDoc, setCostSheetDoc] = useState<PreparedDocument | null>(null);
  const [inventorySheetDoc, setInventorySheetDoc] = useState<PreparedDocument | null>(null);
  const [inventorySheetSellerType, setInventorySheetSellerType] = useState<
    'auto' | UnitSellerCategory
  >('auto');
  const [dragTarget, setDragTarget] = useState<
    'brochure' | 'costSheet' | 'inventorySheet' | null
  >(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [resolvingMapLink, setResolvingMapLink] = useState(false);

  // Segregated Property Draft Editor
  const [draft, setDraft] = useState(createBlankDraft);
  const [draftMedia, setDraftMedia] = useState<DraftMediaItem[]>([]);
  const [editingOriginal, setEditingOriginal] = useState<PropertyRecord | undefined>(
    undefined
  );
  const [editorSection, setEditorSection] = useState<EditorSection>('overview');
  const [showBuilderPlanPricing, setShowBuilderPlanPricing] = useState(false);
  const [selectedBuilderPlanTab, setSelectedBuilderPlanTab] =
    useState<PaymentPlanOption>('Flexible');
  const [batchPhaseName, setBatchPhaseName] = useState('Phase 1');
  const [batchTowerList, setBatchTowerList] = useState('');
  const [batchBaseRate, setBatchBaseRate] = useState('');
  const [batchHandover, setBatchHandover] = useState('');
  const [batchReraId, setBatchReraId] = useState('');
  const [batchPhaseFeedback, setBatchPhaseFeedback] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [lastSavedPropertyId, setLastSavedPropertyId] = useState<string | null>(null);
  const [unitManagerPropertyId, setUnitManagerPropertyId] = useState<string | undefined>(
    undefined
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [calculatingConfigIndex, setCalculatingConfigIndex] = useState<number | null>(null);

  // Google Drive & Sheets Mass Upload State
  const [massUploadMode, setMassUploadMode] = useState<'drive' | 'sheets'>('drive');
  const [driveFolderInput, setDriveFolderInput] = useState('');
  const [scanningDriveFolder, setScanningDriveFolder] = useState(false);
  const [driveScanResult, setDriveScanResult] = useState<DriveFolderScanResult | null>(
    null
  );
  const [selectedDriveFolderIds, setSelectedDriveFolderIds] = useState<string[]>([]);
  const [driveImportStates, setDriveImportStates] = useState<
    Record<string, RowImportState>
  >({});
  const [driveBatchImporting, setDriveBatchImporting] = useState(false);
  const [driveBatchProgress, setDriveBatchProgress] = useState({
    current: 0,
    total: 0,
  });
  const [expandedDriveFolderId, setExpandedDriveFolderId] = useState<string | null>(
    null
  );
  const [loadingSingleDriveId, setLoadingSingleDriveId] = useState<string | null>(null);
  const [driveDefaultSellerType, setDriveDefaultSellerType] = useState<
    'auto' | UnitSellerCategory
  >('auto');
  const [driveDefaultPaymentPlans, setDriveDefaultPaymentPlans] = useState<
    PaymentPlanOption[]
  >([]);
  const [driveMergeExisting, setDriveMergeExisting] = useState(true);
  const [driveFolderSellerOverrides, setDriveFolderSellerOverrides] = useState<
    Record<string, 'auto' | UnitSellerCategory>
  >({});
  const [driveFolderTargetIds, setDriveFolderTargetIds] = useState<
    Record<string, string>
  >({});
  const [pendingExtractedUnits, setPendingExtractedUnits] = useState<
    Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>>
  >([]);
  const [fittingCoverId, setFittingCoverId] = useState<string | null>(null);
  const [splittingMediaId, setSplittingMediaId] = useState<string | null>(null);
  const [detectingLayoutMediaId, setDetectingLayoutMediaId] = useState<string | null>(null);
  const [showDraftCoverPicker, setShowDraftCoverPicker] = useState(false);
  const [draftCoverFilter, setDraftCoverFilter] = useState<'all' | MediaCategory>('all');
  const [uploadingDraftCover, setUploadingDraftCover] = useState(false);

  // Portfolio Quick Cover Change Modal (allows changing any property's cover anytime)
  const [coverModalProp, setCoverModalProp] = useState<PropertyRecord | null>(null);
  const [coverModalMedia, setCoverModalMedia] = useState<PropertyMediaItem[]>([]);
  const [loadingCoverModalMedia, setLoadingCoverModalMedia] = useState(false);
  const [coverModalSelectedUrl, setCoverModalSelectedUrl] = useState<string>('');
  const [coverModalUploadedTitle, setCoverModalUploadedTitle] = useState<string>('');
  const [coverModalFilter, setCoverModalFilter] = useState<'all' | MediaCategory>('all');
  const [coverModalFitLandscape, setCoverModalFitLandscape] = useState(true);
  const [savingCoverModal, setSavingCoverModal] = useState(false);
  const [fittingQuickCover, setFittingQuickCover] = useState(false);
  const [quickCoverError, setQuickCoverError] = useState<string | null>(null);

  const [connectingWorkspace, setConnectingWorkspace] = useState(false);
  const [driveSpreadsheets, setDriveSpreadsheets] = useState<DriveSpreadsheetSummary[]>([]);
  const [loadingDriveSheets, setLoadingDriveSheets] = useState(false);
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [activeSpreadsheetId, setActiveSpreadsheetId] = useState('');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState('');
  const [sheetTabs, setSheetTabs] = useState<SpreadsheetTabInfo[]>([]);
  const [selectedTabTitle, setSelectedTabTitle] = useState('');
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [sheetRows, setSheetRows] = useState<SheetImportRow[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [selectedRowNums, setSelectedRowNums] = useState<number[]>([]);
  const [rowImportStates, setRowImportStates] = useState<Record<number, RowImportState>>({});
  const [massPublishStatus, setMassPublishStatus] = useState<PublishStatus>('published');
  const [batchImporting, setBatchImporting] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
  const [massUploadError, setMassUploadError] = useState<string | null>(null);

  // Places Autocomplete for property address lookup in Admin Editor
  const [addressQuery, setAddressQuery] = useState('');
  const [showAddrSuggestions, setShowAddrSuggestions] = useState(false);
  const { suggestions: addrSuggestions, resetSession: resetAddrSession } =
    useAutocompleteSuggestions(addressQuery);

  const loadAdminProperties = useCallback(
    async (forceRefresh = false) => {
      if (!user || !isAdmin) return;
      setLoadingProperties(true);
      try {
        const page = await fetchAdminPropertiesPage({
          pageSize: PROPERTIES_PAGE_SIZE,
          forceRefresh,
        });
        setProperties(page.items);
        setPropertiesCursor(page.nextCursor);
        setHasMoreProperties(page.hasMore);
        setUsingCachedPortfolio(page.fromCache);
        setPortfolioError(page.error || null);
      } catch (err) {
        setPortfolioError(classifyFirestoreError(err));
      } finally {
        setLoadingProperties(false);
      }
    },
    [user, isAdmin]
  );

  const handleLoadMoreAdminProperties = useCallback(async () => {
    if (!user || !isAdmin || !propertiesCursor || loadingMoreProperties) return;
    setLoadingMoreProperties(true);
    try {
      const page = await fetchAdminPropertiesPage({
        pageSize: PROPERTIES_PAGE_SIZE,
        cursor: propertiesCursor,
      });
      setProperties((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = page.items.filter((item) => !seen.has(item.id));
        return [...prev, ...appended];
      });
      setPropertiesCursor(page.nextCursor);
      setHasMoreProperties(page.hasMore);
      if (page.error) {
        setPortfolioError(page.error);
      }
    } catch (err) {
      setPortfolioError(classifyFirestoreError(err));
    } finally {
      setLoadingMoreProperties(false);
    }
  }, [user, isAdmin, propertiesCursor, loadingMoreProperties]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!user || !isAdmin) return;
    void loadAdminProperties(false);
    const unsubCache = subscribePropertyCacheUpdates((event) => {
      if (event.type === 'upsert') {
        setProperties((prev) => {
          const exists = prev.some((item) => item.id === event.property.id);
          return exists
            ? prev.map((item) =>
                item.id === event.property.id ? event.property : item
              )
            : [event.property, ...prev];
        });
      } else if (event.type === 'delete') {
        setProperties((prev) =>
          prev.filter((item) => item.id !== event.propertyId)
        );
      }
    });
    const unsubInq = subscribeInquiries(
      user.uid,
      true,
      (rows) => {
        setInquiries(rows);
        setInquiriesError(null);
      },
      (err) => {
        setInquiriesError(err);
      }
    );
    return () => {
      unsubCache();
      unsubInq();
    };
  }, [user, isAdmin, loadAdminProperties]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto my-16 bg-white border border-slate-200 rounded-xl p-8 text-center">
        <Building2 className="w-10 h-10 text-teal-700 mx-auto mb-3" />
        <h2 className="font-display text-xl font-bold text-slate-950 mb-2">
          Admin Studio Sign-In
        </h2>
        <p className="text-sm text-slate-600 mb-6">
          Sign in with your authorized administrator Google account to upload property brochures, parse cost sheets, and manage listings.
        </p>
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-16 bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="font-display text-xl font-bold text-slate-950 mb-2">
          Admin Authorization Required
        </h2>
        <p className="text-sm text-slate-600 mb-6">
          Signed in as <span className="font-medium text-slate-900">{user.email}</span>. This workspace is reserved for portfolio administrators.
        </p>
        <button
          type="button"
          onClick={onBackToExplore}
          className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
        >
          Return to Property Explorer
        </button>
      </div>
    );
  }

  const processBrochureFile = async (file: File) => {
    setParseError(null);
    try {
      const prepared = await prepareBrochureDocument(file);
      setBrochureDoc(prepared);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to read brochure file.'
      );
    }
  };

  const processCostSheetFile = async (file: File) => {
    setParseError(null);
    try {
      const prepared = await prepareCostSheetDocument(file);
      setCostSheetDoc(prepared);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to read cost sheet file.'
      );
    }
  };

  const processInventorySheetFile = async (file: File) => {
    setParseError(null);
    try {
      const prepared = await prepareCostSheetDocument(file);
      setInventorySheetDoc(prepared);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to read Landlord / Investor sheet file.'
      );
    }
  };

  const handleBrochureFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processBrochureFile(file);
  };

  const handleCostSheetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processCostSheetFile(file);
  };

  const handleInventorySheetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processInventorySheetFile(file);
  };

  const applyParsedResponse = async (
    parsed: ParsedPropertyPayload,
    sourceBrochure: PreparedDocument | null,
    sourceCostSheet: PreparedDocument | null,
    sourceInventorySheet: PreparedDocument | null = null
  ) => {
    const floorPlanPages = collectFloorPlanPageNumbers(parsed);
    const highResPageImages = await reextractHighResFloorPlanPages(
      sourceBrochure,
      floorPlanPages
    );

    const { property, media } = buildPropertyDraftFromParsed(
      parsed,
      highResPageImages,
      sourceBrochure?.name || '',
      sourceCostSheet?.name || sourceInventorySheet?.name || '',
      'published'
    );

    const rawInvText = sourceInventorySheet?.textContent?.trim() || '';
    const labeledInvText = rawInvText
      ? rawInvText.includes('=== Sheet:')
        ? rawInvText
        : `=== Sheet: ${sourceInventorySheet?.name || 'Inventory'} ===\n${rawInvText}`
      : '';

    const enriched = await enrichDraftWithElevationAndUnits({
      property,
      media,
      parsed,
      brochurePageImages: highResPageImages,
      costSheetText: sourceCostSheet?.textContent || '',
      landlordUnitsText: labeledInvText,
      defaultSellerType:
        inventorySheetSellerType !== 'auto' ? inventorySheetSellerType : undefined,
    });

    setDraft(enriched.property);
    setAddressQuery(enriched.property.address || '');
    setDraftMedia(enriched.media);
    setPendingExtractedUnits(enriched.extractedUnits);
    setEditingOriginal(undefined);
    setShowEditor(true);
    setEditorSection('overview');
  };

  const runAiParse = async (
    customBrochure?: PreparedDocument,
    customCostSheet?: PreparedDocument,
    customInventorySheet?: PreparedDocument
  ) => {
    const bDoc = customBrochure ?? brochureDoc;
    const cDoc = customCostSheet ?? costSheetDoc;
    const invDoc = customInventorySheet ?? inventorySheetDoc;
    if (!bDoc && !cDoc && !invDoc) {
      setParseError(
        'Upload at least a Property Brochure, Cost Sheet, or Landlord / Investor Inventory Sheet first.'
      );
      return;
    }

    setParsing(true);
    setParseError(null);
    setSaveMessage(null);

    try {
      const capPageImages = (pages?: PreparedDocument['pageImages']) => {
        if (!pages || pages.length === 0) return undefined;
        const kept: typeof pages = [];
        let total = 0;
        for (const pg of pages) {
          if (total + pg.dataUrl.length > 14_000_000) break;
          kept.push(pg);
          total += pg.dataUrl.length;
        }
        return kept;
      };

      const serializeDoc = (doc: PreparedDocument | null) =>
        doc
          ? {
              name: doc.name,
              mimeType: doc.mimeType,
              base64: doc.base64,
              textContent: doc.textContent,
              pageCount: doc.pageCount,
              pageImages: doc.base64 ? undefined : capPageImages(doc.pageImages),
            }
          : undefined;

      const response = await fetch('/api/parse-property', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brochure: serializeDoc(bDoc),
          costSheet: serializeDoc(cDoc),
          landlordUnits: serializeDoc(invDoc),
          projectHint: invDoc
            ? {
                landlordUnitsFileNames: [invDoc.name],
                ...(inventorySheetSellerType !== 'auto'
                  ? { defaultSellerType: inventorySheetSellerType }
                  : {}),
              }
            : undefined,
        }),
      });

      const payload = await parseApiJsonResponse<{
        data?: ParsedPropertyPayload;
        error?: string;
      }>(response, 'Document parsing failed.');
      if (!payload.data) {
        throw new Error(payload.error || 'Document parsing failed.');
      }

      await applyParsedResponse(payload.data, bDoc, cDoc, invDoc);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse documents.');
    } finally {
      setParsing(false);
    }
  };

  const handleResolveMapsLink = async () => {
    const targetUrl = (draft.googleMapsUrl || '').trim();
    const fallbackAddress = [draft.address, draft.locality, draft.city]
      .filter(Boolean)
      .join(', ');
    if (!targetUrl && !fallbackAddress) {
      setParseError('Enter a Google Maps link or project address first.');
      return;
    }
    setResolvingMapLink(true);
    setParseError(null);
    try {
      const resp = await fetch('/api/resolve-maps-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, fallbackAddress }),
      });
      const json = await parseApiJsonResponse<{
        data?: { lat: number; lng: number; resolvedUrl?: string };
        error?: string;
      }>(resp, 'Could not resolve coordinates from link.');
      if (!json.data) {
        throw new Error(json.error || 'Could not resolve coordinates from link.');
      }
      setDraft((prev) => ({
        ...prev,
        lat: json.data!.lat,
        lng: json.data!.lng,
        googleMapsUrl: prev.googleMapsUrl || json.data!.resolvedUrl || '',
      }));
      setSaveMessage(
        `Resolved coordinates (${json.data.lat}, ${json.data.lng}) from Google Maps link.`
      );
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to resolve Google Maps link.'
      );
    } finally {
      setResolvingMapLink(false);
    }
  };

  const handleTestSampleDocs = async () => {
    const sampleBrochure: PreparedDocument = {
      name: 'Meridian_Crest_Sample_Brochure.txt',
      mimeType: 'text/plain',
      formatLabel: 'Text',
      textContent: SAMPLE_BROCHURE_TEXT,
      pageCount: 1,
      pageImages: [],
    };
    const sampleCostSheet: PreparedDocument = {
      name: 'Meridian_Crest_Sample_CostSheet.txt',
      mimeType: 'text/plain',
      formatLabel: 'Text',
      textContent: SAMPLE_COST_SHEET_TEXT,
      pageCount: 1,
      pageImages: [],
    };
    setBrochureDoc(sampleBrochure);
    setCostSheetDoc(sampleCostSheet);
    await runAiParse(sampleBrochure, sampleCostSheet);
  };

  const handleExtraMediaUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    category: MediaCategory
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    try {
      const added: DraftMediaItem[] = [];
      for (const file of files) {
        const isFloorPlan = category === 'floor_plan';
        const dataUrl = await compressImageFile(
          file,
          isFloorPlan ? 2400 : 1800,
          isFloorPlan ? 342000 : 338000,
          isFloorPlan
            ? { preserveOriginalIfUnderBudget: true, minQuality: 0.72, minWidth: 1400 }
            : { preserveOriginalIfUnderBudget: true }
        );
        added.push({
          id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          category,
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim(),
          flatConfigLabel: '',
          floorLevel:
            isFloorPlan && draft.propertyType === 'Villa'
              ? 'Ground Floor'
              : resolvePersistedSectionTag(
                  normalizeSectionType(undefined, category, file.name, draft.propertyType),
                  category
                ),
          imageUrl: dataUrl,
        });
      }
      setDraftMedia((prev) => [...prev, ...added]);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Image upload failed.');
    }
  };

  const handleCalculateDraftCarpetArea = async (cfgIndex: number) => {
    const targetCfg = draft.flatConfigs[cfgIndex];
    if (!targetCfg || draft.propertyType === 'Plot') return;

    const imageUrls = collectFloorPlanImagesForConfig(
      targetCfg,
      draftMedia,
      draft.propertyType
    );
    if (imageUrls.length === 0) {
      setParseError(
        `Attach or extract a floor plan image for "${targetCfg.label}" first.`
      );
      return;
    }

    setCalculatingConfigIndex(cfgIndex);
    setParseError(null);
    try {
      const calc = await calculateCarpetAreaFromFloorPlanApi({
        imageUrls,
        unitLabel: targetCfg.label,
        bhk: targetCfg.bhk,
        superBuiltUpSqFt: targetCfg.superBuiltUpSqFt,
        propertyType: draft.propertyType,
      });

      setDraft((prev) => {
        const nextConfigs = [...prev.flatConfigs];
        if (!nextConfigs[cfgIndex]) return prev;
        nextConfigs[cfgIndex] = {
          ...nextConfigs[cfgIndex],
          carpetAreaSqFt: calc.carpetAreaSqFt,
          carpetAreaRooms: calc.rooms,
          carpetAreaSource: calc.source,
        };
        return { ...prev, flatConfigs: nextConfigs };
      });
      setSaveMessage(
        `Calculated carpet area for ${targetCfg.label}: ${calc.carpetAreaSqFt.toLocaleString()} sq.ft. (${calc.notes})`
      );
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'Failed to calculate carpet area from floor plan.'
      );
    } finally {
      setCalculatingConfigIndex(null);
    }
  };

  const handleSelectAddressSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['formattedAddress', 'location', 'displayName'],
      });
      const loc = place.location;
      const addr = place.formattedAddress || suggestion.placePrediction.text.text;
      setAddressQuery(addr);
      setDraft((prev) => ({
        ...prev,
        address: addr,
        ...(loc ? { lat: loc.lat(), lng: loc.lng() } : {}),
      }));
      setShowAddrSuggestions(false);
      resetAddrSession();
    } catch {
      setShowAddrSuggestions(false);
    }
  };

  const handleSaveProperty = async (targetStatus: PublishStatus) => {
    if (!draft.title.trim() || !draft.address.trim()) {
      setParseError('Property title and address are required before saving.');
      return;
    }

    setSaving(true);
    setParseError(null);
    setSaveMessage(null);

    try {
      const mediaToSave: Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>[] =
        draftMedia.map((m, idx) => ({
          id: m.id,
          propertyId: draft.id,
          publishStatus: targetStatus,
          category: m.category,
          title: m.title,
          flatConfigLabel: m.flatConfigLabel || undefined,
          floorLevel: m.floorLevel || undefined,
          imageUrl: m.imageUrl,
          sortOrder: idx,
        }));

      const isNoTower = draft.propertyType === 'Villa' || draft.propertyType === 'Plot';
      const normalizedDraft = {
        ...draft,
        publishStatus: targetStatus,
        totalTowers: isNoTower ? 0 : draft.totalTowers,
        towers: isNoTower ? [] : draft.towers,
      };

      const savedId = await savePropertyWithMedia(
        normalizedDraft,
        mediaToSave,
        user.uid,
        editingOriginal
      );

      let syncedUnitsCount = 0;
      if (pendingExtractedUnits.length > 0) {
        syncedUnitsCount = await saveExtractedUnitsBatch({
          propertyId: savedId,
          publishStatus: targetStatus,
          units: pendingExtractedUnits,
          uid: user.uid,
        });
        setPendingExtractedUnits([]);
      }

      setLastSavedPropertyId(savedId);
      setUnitManagerPropertyId(savedId);
      setSaveMessage(
        `${
          targetStatus === 'published'
            ? `Published "${draft.title}" (${savedId}) to live explorer and map.`
            : `Saved "${draft.title}" as draft.`
        }${syncedUnitsCount > 0 ? ` Synced ${syncedUnitsCount} unit sheet entries.` : ''}`
      );
      setShowEditor(false);
      setActiveTab('portfolio');
    } catch (err) {
      setParseError(formatFirestoreErrorMessage(err, 'Failed to save property.'));
    } finally {
      setSaving(false);
    }
  };

  const handleFitExploreCover = async (item: DraftMediaItem, idx: number) => {
    setFittingCoverId(item.id);
    setParseError(null);
    try {
      const fitted = await extractNeatMasterElevationImage(item.imageUrl, {
        focalPoint: 'center',
        targetAspect: 16 / 10,
        maxWidth: 1600,
        maxCharLength: 238000,
      });
      setDraftMedia((prev) =>
        prev.map((m, i) =>
          i === idx ? { ...m, category: 'elevation', imageUrl: fitted } : m
        )
      );
      setDraft((prev) => ({ ...prev, coverImage: fitted }));
      setSaveMessage(`Fitted "${item.title || 'Elevation'}" to 16:10 Explore card cover.`);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to crop cover image.');
    } finally {
      setFittingCoverId(null);
    }
  };

  const handleSplitFloorPlanMedia = async (item: DraftMediaItem, idx: number) => {
    setSplittingMediaId(item.id);
    setParseError(null);
    setSaveMessage(null);
    try {
      const splitRes = await splitFloorPlanImageWithApi({
        imageUrl: item.imageUrl,
        propertyType: draft.propertyType,
        existingConfigs: draft.flatConfigs,
      });

      if (!splitRes.panels || splitRes.panels.length === 0) {
        setSaveMessage('No individual unit floor plan boundaries were detected on this image.');
        return;
      }

      const croppedPanels = await cropDetectedFloorPlanPanels(item.imageUrl, splitRes.panels, {
        maxWidth: 1440,
        maxCharLength: 140000,
      });

      const nextConfigs = [...draft.flatConfigs];
      const usedCfgIds = new Set<string>();
      const generatedMediaItems: DraftMediaItem[] = [];

      for (let pIdx = 0; pIdx < croppedPanels.length; pIdx++) {
        const panel = croppedPanels[pIdx];
        let matchedCfg = matchDetectedPanelToFlatConfig(panel, nextConfigs, usedCfgIds);

        if (matchedCfg) {
          usedCfgIds.add(matchedCfg.id);
          const cfgIdx = nextConfigs.findIndex((c) => c.id === matchedCfg!.id);
          if (cfgIdx >= 0) {
            nextConfigs[cfgIdx] = {
              ...nextConfigs[cfgIdx],
              floorPlanUrl: panel.croppedImageUrl,
              ...(panel.floorPlanGroup && !nextConfigs[cfgIdx].floorPlanGroup
                ? { floorPlanGroup: panel.floorPlanGroup }
                : {}),
              ...(panel.unitSeries && !nextConfigs[cfgIdx].unitSeries
                ? { unitSeries: panel.unitSeries }
                : {}),
              ...(nextConfigs[cfgIdx].superBuiltUpSqFt <= 0 && panel.superBuiltUpSqFt > 0
                ? { superBuiltUpSqFt: panel.superBuiltUpSqFt }
                : {}),
              ...(nextConfigs[cfgIdx].carpetAreaSqFt <= 0 && panel.carpetAreaSqFt > 0
                ? { carpetAreaSqFt: panel.carpetAreaSqFt }
                : {}),
            };
            matchedCfg = nextConfigs[cfgIdx];
          }
        } else {
          const newId = sanitizeId(`unit-${nextConfigs.length + 1}-${panel.label.slice(0, 20)}`);
          const newCfg: FlatConfig = {
            id: newId,
            label: panel.label,
            bhk: panel.bhk || '3 BHK',
            carpetAreaSqFt:
              panel.carpetAreaSqFt > 0
                ? panel.carpetAreaSqFt
                : panel.superBuiltUpSqFt > 0
                  ? Math.round(panel.superBuiltUpSqFt * 0.72)
                  : 0,
            superBuiltUpSqFt: panel.superBuiltUpSqFt || 0,
            facing: panel.facing || 'East',
            bathrooms: panel.bathrooms || 2,
            balconies: panel.balconies || 1,
            basePrice: 0,
            allInclusivePrice: 0,
            priceFormatted: 'On Request',
            floorPlanUrl: panel.croppedImageUrl,
            ...(panel.floorPlanGroup ? { floorPlanGroup: panel.floorPlanGroup } : {}),
            ...(panel.unitSeries ? { unitSeries: panel.unitSeries } : {}),
          };
          nextConfigs.push(newCfg);
          usedCfgIds.add(newCfg.id);
          matchedCfg = newCfg;
        }

        generatedMediaItems.push({
          id: `floorplan-${sanitizeId(matchedCfg.id)}-${pIdx + 1}`,
          category: 'floor_plan',
          title: `${matchedCfg.label} Floor Plan`,
          flatConfigLabel: matchedCfg.label,
          floorLevel: item.floorLevel || (draft.propertyType === 'Villa' ? 'Ground Floor' : ''),
          imageUrl: panel.croppedImageUrl,
        });
      }

      setDraft((prev) => ({ ...prev, flatConfigs: nextConfigs }));
      setDraftMedia((prev) => {
        if (generatedMediaItems.length > 1) {
          const nextList = [...prev];
          nextList.splice(idx, 1, ...generatedMediaItems);
          return nextList;
        }
        return prev.map((m, i) => (i === idx ? generatedMediaItems[0] || m : m));
      });
      setSaveMessage(
        `Split ${generatedMediaItems.length} individual unit floor plan${
          generatedMediaItems.length === 1 ? '' : 's'
        } and linked them to configurations.`
      );
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to split multi-unit floor plan sheet.'
      );
    } finally {
      setSplittingMediaId(null);
    }
  };

  const handleDetectMasterLayoutHotspots = async (item: DraftMediaItem) => {
    setDetectingLayoutMediaId(item.id);
    setParseError(null);
    setSaveMessage(null);
    try {
      const detected = await detectMasterLayoutHotspotsWithApi({
        imageUrl: item.imageUrl,
        propertyType: draft.propertyType,
        towers: draft.towers,
        existingConfigs: draft.flatConfigs,
      });

      const mergedTowers = mergeDetectedHotspotsIntoTowers({
        towers: draft.towers,
        detection: detected,
        flatConfigs: draft.flatConfigs,
      });
      const totalHotspots = mergedTowers.reduce(
        (sum, t) => sum + (t.layoutHotspots?.length || 0),
        0
      );

      setDraft((prev) => ({ ...prev, towers: mergedTowers }));
      setSaveMessage(
        totalHotspots > 0
          ? `Detected ${detected.towers.length} tower${
              detected.towers.length === 1 ? '' : 's'
            } and ${totalHotspots} clickable unit footprint${
              totalHotspots === 1 ? '' : 's'
            } on the Master Layout. Save changes to publish interactive unit selection.`
          : 'No unit footprints were automatically detected on this layout sheet. You can also draw unit boxes manually in the property Master Layout tab.'
      );
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'Unable to detect towers and unit footprints on this Master Layout.'
      );
    } finally {
      setDetectingLayoutMediaId(null);
    }
  };

  const handleSelectMediaAsDraftCover = async (item: {
    title: string;
    imageUrl: string;
  }) => {
    setParseError(null);
    try {
      let nextCover = item.imageUrl;
      if (nextCover.startsWith('data:image/') && nextCover.length > 242000) {
        nextCover = await extractNeatMasterElevationImage(nextCover, {
          focalPoint: 'center',
          targetAspect: 16 / 10,
          maxWidth: 1600,
          maxCharLength: 238000,
        });
      }
      setDraft((prev) => ({ ...prev, coverImage: nextCover }));
      setShowDraftCoverPicker(false);
      setSaveMessage(
        `Selected "${item.title || 'Project Image'}" as Cover Image. Click Publish/Save Draft to update live.`
      );
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to set cover image.');
    }
  };

  const handleUploadDraftCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingDraftCover(true);
    setParseError(null);
    try {
      const rawUrl = await compressImageFile(file, 1800, 338000, {
        preserveOriginalIfUnderBudget: true,
      });
      const fitted = await extractNeatMasterElevationImage(rawUrl, {
        focalPoint: 'center',
        targetAspect: 16 / 10,
        maxWidth: 1600,
        maxCharLength: 238000,
      });
      const cleanTitle =
        file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
        `${draft.title || 'Project'} Cover Elevation`;
      const sectionLabel =
        draft.propertyType === 'Villa' ? 'Villa Elevations' : 'Tower Elevations';
      setDraft((prev) => ({ ...prev, coverImage: fitted }));
      setDraftMedia((prev) => [
        {
          id: `cover-${Date.now()}`,
          category: 'elevation',
          title: cleanTitle,
          flatConfigLabel: '',
          floorLevel: sectionLabel,
          imageUrl: fitted,
        },
        ...prev,
      ]);
      setSaveMessage(
        `Uploaded "${cleanTitle}" as 16:10 Cover Image. Click Publish/Save Draft to apply.`
      );
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Cover image upload failed.');
    } finally {
      setUploadingDraftCover(false);
    }
  };

  const handleFitCurrentDraftCover = async () => {
    if (!draft.coverImage || !draft.coverImage.startsWith('data:image/')) {
      setParseError('Select or upload an image file first before fitting to 16:10.');
      return;
    }
    setFittingCoverId('draft-cover');
    setParseError(null);
    try {
      const fitted = await extractNeatMasterElevationImage(draft.coverImage, {
        focalPoint: 'center',
        targetAspect: 16 / 10,
        maxWidth: 1600,
        maxCharLength: 238000,
      });
      setDraft((prev) => ({ ...prev, coverImage: fitted }));
      setSaveMessage('Optimized Cover Image to clean 16:10 framing.');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to optimize cover image.');
    } finally {
      setFittingCoverId(null);
    }
  };

  const openQuickCoverModal = async (prop: PropertyRecord) => {
    setCoverModalProp(prop);
    setCoverModalSelectedUrl(prop.coverImage || '');
    setCoverModalUploadedTitle('');
    setCoverModalFilter('all');
    setCoverModalMedia([]);
    setQuickCoverError(null);
    setLoadingCoverModalMedia(true);
    try {
      const items = await fetchPropertyMedia(prop.id, true);
      setCoverModalMedia(items);
    } catch (err) {
      setCoverModalMedia([]);
      setQuickCoverError(
        formatFirestoreErrorMessage(err, 'Unable to load stored images for this property.')
      );
    } finally {
      setLoadingCoverModalMedia(false);
    }
  };

  const handleUploadQuickCoverFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFittingQuickCover(true);
    setParseError(null);
    try {
      const compressed = await compressImageFile(file, 1600, 238000, {
        preserveOriginalIfUnderBudget: !coverModalFitLandscape,
      });
      const finalUrl = coverModalFitLandscape
        ? await extractNeatMasterElevationImage(compressed, {
            focalPoint: 'center',
            targetAspect: 16 / 10,
            maxWidth: 1600,
            maxCharLength: 238000,
          })
        : compressed;
      const cleanTitle =
        file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
        'Custom Cover Elevation';
      setCoverModalSelectedUrl(finalUrl);
      setCoverModalUploadedTitle(cleanTitle);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to process cover image.');
    } finally {
      setFittingQuickCover(false);
    }
  };

  const handleFitQuickCoverSelection = async () => {
    if (!coverModalSelectedUrl || !coverModalSelectedUrl.startsWith('data:image/')) {
      return;
    }
    setFittingQuickCover(true);
    try {
      const fitted = await extractNeatMasterElevationImage(coverModalSelectedUrl, {
        focalPoint: 'center',
        targetAspect: 16 / 10,
        maxWidth: 1600,
        maxCharLength: 238000,
      });
      setCoverModalSelectedUrl(fitted);
    } finally {
      setFittingQuickCover(false);
    }
  };

  const handleSaveQuickCover = async () => {
    if (!coverModalProp || !coverModalSelectedUrl) return;
    setSavingCoverModal(true);
    setParseError(null);
    try {
      const sectionTag =
        coverModalProp.propertyType === 'Villa'
          ? 'Villa Elevations'
          : 'Tower Elevations';
      const savedCover = await updatePropertyCoverImage({
        propertyId: coverModalProp.id,
        coverImage: coverModalSelectedUrl,
        publishStatus: coverModalProp.publishStatus,
        uid: user.uid,
        addToMediaTitle: coverModalUploadedTitle || undefined,
        addToMediaSectionTag: coverModalUploadedTitle ? sectionTag : undefined,
      });
      if (editingOriginal?.id === coverModalProp.id || draft.id === coverModalProp.id) {
        setDraft((prev) => ({ ...prev, coverImage: savedCover }));
      }
      setSaveMessage(`Updated Cover Image for "${coverModalProp.title}".`);
      setCoverModalProp(null);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to save Cover Image.');
    } finally {
      setSavingCoverModal(false);
    }
  };

  const handleEditExisting = async (prop: PropertyRecord) => {
    const activePlans = sanitizePaymentPlansList(prop.paymentPlans, ['Flexible']);
    const hasBuilderPlanOverrides = Boolean(
      prop.costSheet?.builderPlanPricing &&
        Object.keys(prop.costSheet.builderPlanPricing).length > 0
    );
    setDraft({
      ...createBlankDraft(),
      ...prop,
      costSheet: {
        ...createBlankDraft().costSheet,
        ...(prop.costSheet || {}),
      },
      landExtent: prop.landExtent || '',
      roadWidthsFt: prop.roadWidthsFt || [],
      hasClubhouse: Boolean(prop.hasClubhouse),
      isGroupBuyEnabled: Boolean(prop.isGroupBuyEnabled),
      groupBuyMaxSavings: prop.groupBuyMaxSavings || '₹9.8 Lakhs',
      microsite: {
        enabled: Boolean(prop.microsite?.enabled ?? prop.costSheet?.microsite?.enabled),
        theme:
          prop.microsite?.theme ??
          prop.costSheet?.microsite?.theme ??
          'obsidian_gold',
        headline:
          prop.microsite?.headline ?? prop.costSheet?.microsite?.headline ?? '',
        subheadline:
          prop.microsite?.subheadline ?? prop.costSheet?.microsite?.subheadline ?? '',
        ctaLabel:
          prop.microsite?.ctaLabel ??
          prop.costSheet?.microsite?.ctaLabel ??
          'Private Viewing',
        showGroupBuy:
          prop.microsite?.showGroupBuy ??
          prop.costSheet?.microsite?.showGroupBuy ??
          true,
        showMortgageSection:
          prop.microsite?.showMortgageSection ??
          prop.costSheet?.microsite?.showMortgageSection ??
          true,
      },
      aiKnowledge: {
        enabled:
          prop.aiKnowledge?.enabled ??
          prop.costSheet?.aiKnowledge?.enabled ??
          true,
        welcomeNote:
          prop.aiKnowledge?.welcomeNote ??
          prop.costSheet?.aiKnowledge?.welcomeNote ??
          '',
        customKnowledge:
          prop.aiKnowledge?.customKnowledge ??
          prop.costSheet?.aiKnowledge?.customKnowledge ??
          '',
        suggestedPrompts:
          prop.aiKnowledge?.suggestedPrompts ??
          prop.costSheet?.aiKnowledge?.suggestedPrompts ??
          [],
      },
      googleMapsUrl: prop.googleMapsUrl || '',
      virtualTourUrl: prop.virtualTourUrl || '',
      walkthroughVideoUrl: prop.walkthroughVideoUrl || '',
      paymentPlans: activePlans,
      approvedBanks: prop.approvedBanks || [],
      builderAbout: prop.builderAbout || '',
      builderExperienceYears: prop.builderExperienceYears,
      builderLocations: prop.builderLocations || [],
      pros: prop.pros || [],
      cons: prop.cons || [],
      faqs: prop.faqs || [],
      seo: {
        canonicalSlug:
          prop.seo?.canonicalSlug ??
          prop.costSheet?.seo?.canonicalSlug ??
          '',
        previousSlugs:
          prop.seo?.previousSlugs ??
          prop.costSheet?.seo?.previousSlugs ??
          [],
      },
    });
    setShowBuilderPlanPricing(hasBuilderPlanOverrides);
    setSelectedBuilderPlanTab(activePlans[0] || 'Flexible');
    setPendingExtractedUnits([]);
    setAddressQuery(prop.address);
    setEditingOriginal(prop);
    setShowEditor(true);
    setActiveTab('upload');
    setEditorSection('overview');
    try {
      const existingMedia = await fetchPropertyMedia(prop.id, true);
      setDraftMedia(
        existingMedia.map((m, idx) => ({
          id: m.id || `media-${idx + 1}`,
          category: m.category,
          title: m.title,
          flatConfigLabel: m.flatConfigLabel || '',
          floorLevel: m.floorLevel || '',
          imageUrl: m.imageUrl,
        }))
      );
    } catch (err) {
      setDraftMedia([]);
      setParseError(
        formatFirestoreErrorMessage(
          err,
          'Loaded property specifications, but existing media images failed to load.'
        )
      );
    }
  };

  const handleSeedPortfolio = async () => {
    setSeeding(true);
    setParseError(null);
    try {
      const count = await seedSamplePortfolio(user.uid);
      setSaveMessage(`Published ${count} sample architectural developments to Firestore.`);
    } catch (err) {
      setParseError(formatFirestoreErrorMessage(err, 'Failed to seed portfolio.'));
    } finally {
      setSeeding(false);
    }
  };

  // --- GOOGLE SHEETS MASS UPLOAD HANDLERS ---
  const handleLoadDriveSheets = async (tokenOverride?: string) => {
    const token = tokenOverride || workspaceAccessToken;
    if (!token) return;
    setLoadingDriveSheets(true);
    setMassUploadError(null);
    try {
      const files = await listDriveSpreadsheets(token);
      setDriveSpreadsheets(files);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to list spreadsheets.';
      const lower = msg.toLowerCase();
      if (lower.includes('expired') || lower.includes('insufficient') || lower.includes('scope')) {
        clearWorkspaceToken();
      }
      setMassUploadError(msg);
    } finally {
      setLoadingDriveSheets(false);
    }
  };

  const handleConnectWorkspace = async () => {
    setConnectingWorkspace(true);
    setMassUploadError(null);
    try {
      const token = await connectGoogleWorkspace();
      if (token) {
        await handleLoadDriveSheets(token);
      }
    } catch (err) {
      setMassUploadError(
        err instanceof Error
          ? err.message
          : 'Unable to connect Google Sheets & Drive.'
      );
    } finally {
      setConnectingWorkspace(false);
    }
  };

  const handleConnectWorkspaceDirect = async () => {
    setConnectingWorkspace(true);
    setMassUploadError(null);
    try {
      const token = await connectGoogleWorkspaceDirect();
      if (token) {
        await handleLoadDriveSheets(token);
      }
    } catch (err) {
      setMassUploadError(
        err instanceof Error
          ? err.message
          : 'Unable to complete direct Google Drive authorization.'
      );
    } finally {
      setConnectingWorkspace(false);
    }
  };

  const handleLoadSheetTabs = async (idOrUrl: string) => {
    if (!workspaceAccessToken) {
      setMassUploadError('Connect Google Sheets & Drive first.');
      return;
    }
    const id = extractSpreadsheetId(idOrUrl);
    if (!id) {
      setMassUploadError('Please enter a valid Google Sheet URL or Spreadsheet ID.');
      return;
    }
    setLoadingTabs(true);
    setMassUploadError(null);
    setSheetRows([]);
    setSelectedRowNums([]);
    setRowImportStates({});
    try {
      const meta = await fetchSpreadsheetMetadata(id, workspaceAccessToken);
      setActiveSpreadsheetId(id);
      setSpreadsheetTitle(meta.title);
      setSheetTabs(meta.tabs);
      const firstTab = meta.tabs[0]?.title || '';
      setSelectedTabTitle(firstTab);
      if (firstTab) {
        await handleLoadRowsForTab(id, firstTab, workspaceAccessToken);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to load spreadsheet tabs.';
      const lower = msg.toLowerCase();
      if (lower.includes('expired') || lower.includes('insufficient') || lower.includes('scope')) {
        clearWorkspaceToken();
      }
      setMassUploadError(msg);
    } finally {
      setLoadingTabs(false);
    }
  };

  const handleLoadRowsForTab = async (
    sheetId: string,
    tabTitle: string,
    tokenOverride?: string
  ) => {
    const token = tokenOverride || workspaceAccessToken;
    if (!token || !sheetId || !tabTitle) return;
    setLoadingRows(true);
    setMassUploadError(null);
    setRowImportStates({});
    try {
      const { rows } = await fetchSpreadsheetRows(sheetId, tabTitle, token);
      setSheetRows(rows);
      setSelectedRowNums(rows.map((r) => r.rowNumber));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to load rows from sheet tab.';
      const lower = msg.toLowerCase();
      if (lower.includes('expired') || lower.includes('insufficient') || lower.includes('scope')) {
        clearWorkspaceToken();
      }
      setMassUploadError(msg);
    } finally {
      setLoadingRows(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const csv = buildSampleMassUploadCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sirinava_estates_mass_upload_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleBatchImportRows = async () => {
    if (!workspaceAccessToken) {
      setMassUploadError('Connect Google Sheets & Drive before importing rows.');
      return;
    }
    const targetRows = sheetRows.filter((r) =>
      selectedRowNums.includes(r.rowNumber)
    );
    if (targetRows.length === 0) {
      setMassUploadError('Select at least one row to import.');
      return;
    }

    setBatchImporting(true);
    setMassUploadError(null);
    setSaveMessage(null);
    setBatchProgress({ current: 0, total: targetRows.length });

    let successCount = 0;
    let errorCount = 0;
    let haltedOnQuota = false;

    for (let i = 0; i < targetRows.length; i++) {
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
      const row = targetRows[i];
      setBatchProgress({ current: i + 1, total: targetRows.length });
      setRowImportStates((prev) => ({
        ...prev,
        [row.rowNumber]: { status: 'importing', message: 'Parsing & fetching links...' },
      }));

      try {
        let resp: Response | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          resp = await fetch('/api/import-sheet-row', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${workspaceAccessToken}`,
            },
            body: JSON.stringify({ row }),
          });
          if (resp.status === 503 || resp.status === 502 || resp.status === 504) {
            if (attempt === 0) {
              setRowImportStates((prev) => ({
                ...prev,
                [row.rowNumber]: {
                  status: 'importing',
                  message: 'High AI demand (503) — retrying automatically...',
                },
              }));
              await new Promise((resolve) => setTimeout(resolve, 2500));
              continue;
            }
          }
          break;
        }

        if (!resp) {
          throw new Error('Row synthesis failed.');
        }

        if (resp.status === 401) {
          clearWorkspaceToken();
          throw new Error('Google Workspace session expired. Reconnect and retry.');
        }

        const payload = await parseApiJsonResponse<{
          data?: ParsedPropertyPayload;
          warnings?: string[];
          brochureFileName?: string;
          costSheetFileName?: string;
          brochureAsset?: {
            name: string;
            mimeType: string;
            base64: string;
          };
          error?: string;
        }>(resp, 'Row synthesis failed.');

        if (!payload.data) {
          throw new Error(payload.error || 'Row synthesis failed.');
        }

        const floorPlanPages = collectFloorPlanPageNumbers(payload.data);
        const pageImages = payload.brochureAsset
          ? await extractPageImagesFromBase64(
              payload.brochureAsset.base64,
              payload.brochureAsset.mimeType,
              floorPlanPages
            )
          : [];

        const { property, media } = buildPropertyDraftFromParsed(
          payload.data,
          pageImages,
          payload.brochureFileName || row.brochureUrl || '',
          payload.costSheetFileName || row.costSheetUrl || '',
          massPublishStatus
        );

        const enriched = await enrichDraftWithElevationAndUnits({
          property,
          media,
          parsed: payload.data,
          brochurePageImages: pageImages,
        });

        const mediaToSave: Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>[] =
          enriched.media.map((m, idx) => ({
            id: m.id,
            propertyId: enriched.property.id,
            publishStatus: massPublishStatus,
            category: m.category,
            title: m.title,
            flatConfigLabel: m.flatConfigLabel || undefined,
            floorLevel: m.floorLevel || undefined,
            imageUrl: m.imageUrl,
            sortOrder: idx,
          }));

        const savedId = await savePropertyWithMedia(
          enriched.property,
          mediaToSave,
          user.uid
        );

        let unitsCount = 0;
        if (enriched.extractedUnits.length > 0) {
          unitsCount = await saveExtractedUnitsBatch({
            propertyId: savedId,
            publishStatus: massPublishStatus,
            units: enriched.extractedUnits,
            uid: user.uid,
          });
        }

        successCount += 1;
        setRowImportStates((prev) => ({
          ...prev,
          [row.rowNumber]: {
            status: 'done',
            savedId,
            warnings: payload.warnings,
            message: `${
              massPublishStatus === 'published'
                ? `Published (${savedId})`
                : `Saved Draft (${savedId})`
            }${unitsCount > 0 ? ` · ${unitsCount} units` : ''}`,
          },
        }));
      } catch (err) {
        errorCount += 1;
        const message = err instanceof Error ? err.message : 'Import failed';
        setRowImportStates((prev) => ({
          ...prev,
          [row.rowNumber]: {
            status: 'error',
            message,
          },
        }));
        const lowerMsg = message.toLowerCase();
        if (lowerMsg.includes('429') || lowerMsg.includes('quota')) {
          haltedOnQuota = true;
          setMassUploadError(
            'Gemini API quota limit reached (429). Batch import paused to prevent further quota errors — check Settings > Secrets or retry remaining rows shortly.'
          );
          break;
        }
      }
    }

    if (haltedOnQuota) {
      setBatchImporting(false);
      return;
    }

    setBatchImporting(false);
    if (successCount > 0) {
      setSaveMessage(
        `Mass upload finished: ${successCount} ${
          successCount === 1 ? 'property' : 'properties'
        } ${massPublishStatus === 'published' ? 'published' : 'saved as drafts'}${
          errorCount > 0 ? ` (${errorCount} failed — see row status)` : '.'
        }`
      );
    } else if (errorCount > 0) {
      setMassUploadError(`Mass upload failed for ${errorCount} selected row(s). Review row status notes below.`);
    }
  };

  // --- GOOGLE DRIVE FOLDER MASS UPLOAD HANDLERS ---
  const handleScanDriveFolder = async (folderInputOverride?: string) => {
    const targetInput = (folderInputOverride ?? driveFolderInput).trim();
    if (!workspaceAccessToken) {
      setMassUploadError('Connect Google Drive & Sheets first.');
      return;
    }
    if (!targetInput) {
      setMassUploadError('Paste a Google Drive folder link or folder ID.');
      return;
    }

    setScanningDriveFolder(true);
    setMassUploadError(null);
    setSaveMessage(null);
    setDriveImportStates({});
    setExpandedDriveFolderId(null);

    try {
      const result = await scanDriveProjectFolders(targetInput, workspaceAccessToken);
      setDriveScanResult(result);
      const selectableIds = result.projects
        .filter(
          (p) =>
            p.brochures.length +
              p.costSheets.length +
              p.landlordUnitFiles.length +
              p.floorPlans.length +
              p.layouts.length +
              p.elevations.length >
            0
        )
        .map((p) => p.folderId);
      setSelectedDriveFolderIds(selectableIds);

      if (result.projects.length === 0) {
        setMassUploadError(
          `Folder "${result.rootFolderName}" contains no project subfolders or supported files.`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to scan Google Drive folder.';
      const lower = msg.toLowerCase();
      if (lower.includes('expired') || lower.includes('insufficient') || lower.includes('scope')) {
        clearWorkspaceToken();
      }
      setMassUploadError(msg);
    } finally {
      setScanningDriveFolder(false);
    }
  };

  const handleUpdateDriveFileRole = (
    folderId: string,
    fileId: string,
    newRole: DriveAssetRole
  ) => {
    setDriveScanResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        projects: prev.projects.map((proj) => {
          if (proj.folderId !== folderId) return proj;
          const updatedFiles = proj.files.map((f) =>
            f.id === fileId ? { ...f, role: newRole } : f
          );
          return {
            ...proj,
            files: updatedFiles,
            ...groupProjectFilesByRole(updatedFiles),
          };
        }),
      };
    });
  };

  const handleLoadDriveProjectToEditor = async (project: ScannedDriveProject) => {
    if (!workspaceAccessToken) {
      setMassUploadError('Connect Google Drive & Sheets first.');
      return;
    }
    setLoadingSingleDriveId(project.folderId);
    setMassUploadError(null);
    setSaveMessage(null);
    setDriveImportStates((prev) => ({
      ...prev,
      [project.folderId]: {
        status: 'importing',
        message: 'Downloading Drive assets...',
      },
    }));

    try {
      const bundle = await prepareDriveProjectBundle(
        project,
        workspaceAccessToken,
        (stepMessage) => {
          setDriveImportStates((prev) => ({
            ...prev,
            [project.folderId]: { status: 'importing', message: stepMessage },
          }));
        }
      );

      setDriveImportStates((prev) => ({
        ...prev,
        [project.folderId]: {
          status: 'importing',
          message: 'Synthesizing brochure & plans...',
        },
      }));

      const sellerChoice =
        driveFolderSellerOverrides[project.folderId] ?? driveDefaultSellerType;
      const effectiveSellerType =
        sellerChoice === 'auto' ? undefined : sellerChoice;

      const parsed = await parseDriveBundleWithServer(
        bundle,
        project,
        (stepMessage) => {
          setDriveImportStates((prev) => ({
            ...prev,
            [project.folderId]: { status: 'importing', message: stepMessage },
          }));
        },
        {
          defaultSellerType: effectiveSellerType,
          defaultPaymentPlans: driveDefaultPaymentPlans,
        }
      );
      const floorPlanPages = collectFloorPlanPageNumbers(parsed);
      const highResBrochurePages = await reextractHighResFloorPlanPages(
        bundle.brochureDoc,
        floorPlanPages
      );
      if (bundle.brochureDoc && highResBrochurePages.length > 0) {
        bundle.brochureDoc = {
          ...bundle.brochureDoc,
          pageImages: highResBrochurePages,
        };
      }

      const { property, media } = buildPropertyDraftFromParsed(
        parsed,
        highResBrochurePages,
        bundle.brochureFileName,
        bundle.costSheetFileName,
        massPublishStatus
      );
      const merged = mergeDriveAssetsIntoPropertyDraft(
        property,
        media,
        bundle.driveMediaAssets,
        project.folderName
      );

      setDriveImportStates((prev) => ({
        ...prev,
        [project.folderId]: {
          status: 'importing',
          message: 'Fitting 16:10 elevation & unit inventory...',
        },
      }));

      const enriched = await enrichDraftWithElevationAndUnits({
        property: merged.property,
        media: merged.media,
        parsed,
        brochurePageImages: highResBrochurePages,
        costSheetText: bundle.costSheetDoc?.textContent || '',
        landlordUnitsText: bundle.landlordUnitsText,
        folderName: project.folderName,
        defaultSellerType: effectiveSellerType,
        defaultPaymentPlans: driveDefaultPaymentPlans,
      });

      const explicitTargetId = driveFolderTargetIds[project.folderId] || '';
      const matchedExisting = explicitTargetId
        ? properties.find((p) => p.id === explicitTargetId)
        : driveMergeExisting
          ? properties.find(
              (p) =>
                p.id === enriched.property.id ||
                p.title.trim().toLowerCase() ===
                  enriched.property.title.trim().toLowerCase()
            )
          : undefined;

      let finalProperty = enriched.property;
      let finalMedia = enriched.media;
      if (matchedExisting) {
        const existingMedia = await fetchPropertyMedia(matchedExisting.id, true).catch(
          (err) => {
            throw new Error(
              formatFirestoreErrorMessage(
                err,
                `Unable to load existing media for "${matchedExisting.title}" before merging.`
              )
            );
          }
        );
        const hasVisualAssets =
          project.brochures.length > 0 ||
          project.elevations.length > 0 ||
          project.layouts.length > 0 ||
          project.floorPlans.length > 0;
        const combinedExisting = mergeWithExistingPropertyRecord({
          incoming: enriched.property,
          incomingMedia: enriched.media,
          existing: matchedExisting,
          existingMedia,
          hasNewBrochureOrElevation: hasVisualAssets,
        });
        finalProperty = combinedExisting.property;
        finalMedia = combinedExisting.media;
      }

      setBrochureDoc(bundle.brochureDoc);
      setCostSheetDoc(bundle.costSheetDoc);
      setDraft(finalProperty);
      setAddressQuery(finalProperty.address || '');
      setDraftMedia(finalMedia);
      setPendingExtractedUnits(enriched.extractedUnits);
      setEditingOriginal(matchedExisting);
      setShowEditor(true);
      setEditorSection('overview');
      setActiveTab('upload');
      setDriveImportStates((prev) => ({
        ...prev,
        [project.folderId]: {
          status: 'done',
          message: `Loaded in Editor (${enriched.extractedUnits.length} units)`,
        },
      }));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load Drive folder.';
      const lower = msg.toLowerCase();
      if (lower.includes('expired') || lower.includes('insufficient') || lower.includes('scope')) {
        clearWorkspaceToken();
      }
      setDriveImportStates((prev) => ({
        ...prev,
        [project.folderId]: { status: 'error', message: msg },
      }));
      setMassUploadError(msg);
    } finally {
      setLoadingSingleDriveId(null);
    }
  };

  const handleBatchImportDriveProjects = async () => {
    if (!workspaceAccessToken) {
      setMassUploadError('Connect Google Drive & Sheets before importing folders.');
      return;
    }
    if (!driveScanResult) return;

    const targetProjects = driveScanResult.projects.filter((p) =>
      selectedDriveFolderIds.includes(p.folderId)
    );
    if (targetProjects.length === 0) {
      setMassUploadError('Select at least one project folder to import.');
      return;
    }

    setDriveBatchImporting(true);
    setMassUploadError(null);
    setSaveMessage(null);
    setDriveBatchProgress({ current: 0, total: targetProjects.length });

    let successCount = 0;
    let errorCount = 0;

    for (let i = 0; i < targetProjects.length; i++) {
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, 750));
      }
      const project = targetProjects[i];
      setDriveBatchProgress({ current: i + 1, total: targetProjects.length });
      setDriveImportStates((prev) => ({
        ...prev,
        [project.folderId]: {
          status: 'importing',
          message: 'Preparing Drive files...',
        },
      }));

      try {
        const bundle = await prepareDriveProjectBundle(
          project,
          workspaceAccessToken,
          (stepMessage) => {
            setDriveImportStates((prev) => ({
              ...prev,
              [project.folderId]: { status: 'importing', message: stepMessage },
            }));
          }
        );

        setDriveImportStates((prev) => ({
          ...prev,
          [project.folderId]: {
            status: 'importing',
            message: 'Extracting specs, plans, elevation & cost sheet...',
          },
        }));

        const sellerChoice =
          driveFolderSellerOverrides[project.folderId] ?? driveDefaultSellerType;
        const effectiveSellerType =
          sellerChoice === 'auto' ? undefined : sellerChoice;

        const parsed = await parseDriveBundleWithServer(
          bundle,
          project,
          (stepMessage) => {
            setDriveImportStates((prev) => ({
              ...prev,
              [project.folderId]: { status: 'importing', message: stepMessage },
            }));
          },
          {
            defaultSellerType: effectiveSellerType,
            defaultPaymentPlans: driveDefaultPaymentPlans,
          }
        );
        const floorPlanPages = collectFloorPlanPageNumbers(parsed);
        const highResBrochurePages = await reextractHighResFloorPlanPages(
          bundle.brochureDoc,
          floorPlanPages
        );

        const { property, media } = buildPropertyDraftFromParsed(
          parsed,
          highResBrochurePages,
          bundle.brochureFileName,
          bundle.costSheetFileName,
          massPublishStatus
        );
        const merged = mergeDriveAssetsIntoPropertyDraft(
          property,
          media,
          bundle.driveMediaAssets,
          project.folderName
        );

        setDriveImportStates((prev) => ({
          ...prev,
          [project.folderId]: {
            status: 'importing',
            message: 'Cropping master elevation & parsing unit sheet...',
          },
        }));

        const enriched = await enrichDraftWithElevationAndUnits({
          property: merged.property,
          media: merged.media,
          parsed,
          brochurePageImages: highResBrochurePages,
          costSheetText: bundle.costSheetDoc?.textContent || '',
          landlordUnitsText: bundle.landlordUnitsText,
          folderName: project.folderName,
          defaultSellerType: effectiveSellerType,
          defaultPaymentPlans: driveDefaultPaymentPlans,
        });

        const explicitTargetId = driveFolderTargetIds[project.folderId] || '';
        const matchedExisting = explicitTargetId
          ? properties.find((p) => p.id === explicitTargetId)
          : driveMergeExisting
            ? properties.find(
                (p) =>
                  p.id === enriched.property.id ||
                  p.title.trim().toLowerCase() ===
                    enriched.property.title.trim().toLowerCase()
              )
            : undefined;

        let finalProperty = enriched.property;
        let finalMedia = enriched.media;
        if (matchedExisting) {
          const existingMedia = await fetchPropertyMedia(matchedExisting.id, true).catch(
            (err) => {
              throw new Error(
                formatFirestoreErrorMessage(
                  err,
                  `Unable to load existing media for "${matchedExisting.title}" before merging.`
                )
              );
            }
          );
          const hasVisualAssets =
            project.brochures.length > 0 ||
            project.elevations.length > 0 ||
            project.layouts.length > 0 ||
            project.floorPlans.length > 0;
          const combinedExisting = mergeWithExistingPropertyRecord({
            incoming: enriched.property,
            incomingMedia: enriched.media,
            existing: matchedExisting,
            existingMedia,
            hasNewBrochureOrElevation: hasVisualAssets,
          });
          finalProperty = combinedExisting.property;
          finalMedia = combinedExisting.media;
        }

        setDriveImportStates((prev) => ({
          ...prev,
          [project.folderId]: {
            status: 'importing',
            message: matchedExisting
              ? `Updating "${matchedExisting.title}" & unit inventory...`
              : 'Saving project & unit inventory...',
          },
        }));

        const mediaToSave = buildMediaToSaveFromDraft(
          finalProperty.id,
          massPublishStatus,
          finalMedia
        );

        const savedId = await savePropertyWithMedia(
          finalProperty,
          mediaToSave,
          user.uid,
          matchedExisting
        );

        let savedUnitsCount = 0;
        if (enriched.extractedUnits.length > 0) {
          savedUnitsCount = await saveExtractedUnitsBatch({
            propertyId: savedId,
            publishStatus: massPublishStatus,
            units: enriched.extractedUnits,
            uid: user.uid,
          });
        }

        const uniqueOwners = Array.from(
          new Set(enriched.extractedUnits.map((u) => u.sellerType).filter(Boolean))
        );
        const ownerSuffix =
          uniqueOwners.length > 0 ? ` (${uniqueOwners.join('/')})` : '';

        successCount += 1;
        setLastSavedPropertyId(savedId);
        setUnitManagerPropertyId(savedId);
        setDriveImportStates((prev) => ({
          ...prev,
          [project.folderId]: {
            status: 'done',
            savedId,
            message: `${
              matchedExisting
                ? `Updated (${savedId})`
                : massPublishStatus === 'published'
                  ? `Published (${savedId})`
                  : `Saved Draft (${savedId})`
            }${savedUnitsCount > 0 ? ` · ${savedUnitsCount} units${ownerSuffix}` : ''} · ${finalMedia.length} media`,
          },
        }));
      } catch (err) {
        errorCount += 1;
        const msg = err instanceof Error ? err.message : 'Folder import failed';
        if (msg.toLowerCase().includes('expired')) {
          clearWorkspaceToken();
        }
        setDriveImportStates((prev) => ({
          ...prev,
          [project.folderId]: {
            status: 'error',
            message: msg,
          },
        }));
      }
    }

    setDriveBatchImporting(false);
    if (successCount > 0) {
      setSaveMessage(
        `Drive mass upload complete: ${successCount} ${
          successCount === 1 ? 'project' : 'projects'
        } ${massPublishStatus === 'published' ? 'published' : 'saved as drafts'}${
          errorCount > 0 ? ` (${errorCount} failed — check folder status below)` : '.'
        }`
      );
    } else if (errorCount > 0) {
      setMassUploadError(
        `Drive mass upload failed for ${errorCount} selected project folder(s). Review status notes below.`
      );
    }
  };

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8">
      {/* Studio Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-6 border-b border-slate-200 mb-6">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Portfolio Management · Authenticated as {user.email}
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-950">
            Admin Property Studio
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'upload'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Document Ingestion
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('mass_upload');
                if (workspaceAccessToken && driveSpreadsheets.length === 0) {
                  void handleLoadDriveSheets(workspaceAccessToken);
                }
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'mass_upload'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Mass Upload (Drive & Sheets)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('portfolio')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'portfolio'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Portfolio ({properties.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unit_inventory')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'unit_inventory'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Units & Seller Plans
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cost_sheet_studio')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'cost_sheet_studio'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Cost Sheet Studio
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rera_validation')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'rera_validation'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              RERA Validation
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('inquiries')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'inquiries'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Inquiries ({inquiries.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('crm_feed')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'crm_feed'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              CRM Feed API
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('visitor_analytics')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'visitor_analytics'
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Visitor Traffic
            </button>
          </div>
        </div>
      </div>

      {saveMessage && (
        <div className="mb-6 px-4 py-3 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
            {saveMessage}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {lastSavedPropertyId && (
              <button
                type="button"
                onClick={() => {
                  setUnitManagerPropertyId(lastSavedPropertyId);
                  setActiveTab('unit_inventory');
                }}
                className="px-3 py-1 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
              >
                Add / Edit Flats, Villas & Plots
              </button>
            )}
            <button
              type="button"
              onClick={() => setSaveMessage(null)}
              className="text-teal-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {(isOffline || portfolioError) && (
        <div
          role="alert"
          className="mb-6 px-4 py-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {isOffline ? (
              <WifiOff className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">
                  {isOffline
                    ? 'You are currently offline'
                    : portfolioError?.kind === 'quota-exceeded'
                      ? 'Firestore Daily Quota Exceeded'
                      : 'Firestore Read Error'}
                </p>
                {portfolioError?.code && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono-nums bg-amber-100 border border-amber-300 rounded text-amber-900">
                    {portfolioError.code}
                  </span>
                )}
                {usingCachedPortfolio && (
                  <span className="px-1.5 py-0.5 text-[10px] font-medium bg-white border border-amber-300 rounded text-amber-900">
                    Showing cached records
                  </span>
                )}
              </div>
              <p className="text-amber-900 leading-relaxed">
                {portfolioError?.message ||
                  'Browser appears offline. Cached records remain visible until connectivity is restored.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {portfolioError?.kind === 'quota-exceeded' && portfolioError.upgradeUrl && (
              <a
                href={portfolioError.upgradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-amber-800 hover:bg-amber-900 rounded-lg transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Upgrade Firebase Plan
              </a>
            )}
            <button
              type="button"
              onClick={() => void loadAdminProperties(true)}
              disabled={loadingProperties}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingProperties ? 'animate-spin' : ''}`} />
              Retry Sync
            </button>
          </div>
        </div>
      )}

      {parseError && (
        <div className="mb-6 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-center justify-between gap-3">
          <span>{parseError}</span>
          <button
            type="button"
            onClick={() => setParseError(null)}
            className="text-red-700 hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: UPLOAD BROCHURE + COST SHEET & SEGREGATION EDITOR */}
      {activeTab === 'upload' && (
        <div className="space-y-8">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-950">
                  Upload Brochure & Cost Sheet
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  AI document parsing segregates elevations, master layouts, flat floor plans, unit sizes, towers, pricing, and location highlights.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleTestSampleDocs()}
                  disabled={parsing}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Parse Sample Docs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(createBlankDraft());
                    setDraftMedia([]);
                    setPendingExtractedUnits([]);
                    setEditingOriginal(undefined);
                    setShowEditor(true);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Manual Entry
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-6">
              {/* Brochure Dropzone */}
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget('brochure');
                }}
                onDragLeave={() => setDragTarget((cur) => (cur === 'brochure' ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(null);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processBrochureFile(file);
                }}
                className={`block border border-dashed rounded-xl p-5 cursor-pointer transition-colors ${
                  dragTarget === 'brochure'
                    ? 'border-teal-700 bg-teal-50/60'
                    : 'border-slate-300 hover:border-teal-700 bg-slate-50/70'
                }`}
              >
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.rtf,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleBrochureFile(e)}
                  className="hidden"
                />
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5 text-teal-700" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">
                      Property Brochure
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      PDF (multi-page), JPEG/PNG Image, or MS Word (.doc/.docx)
                    </p>
                    {brochureDoc ? (
                      <p className="mt-2.5 text-xs font-medium text-teal-800 truncate">
                        Loaded: {brochureDoc.name} · {brochureDoc.formatLabel} ({brochureDoc.pageCount}{' '}
                        {brochureDoc.pageCount === 1 ? 'page' : 'pages'}
                        {brochureDoc.pageImages.length > 0
                          ? `, ${brochureDoc.pageImages.length} visual sheets`
                          : ''}
                        )
                      </p>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 mt-3 text-xs font-medium text-teal-700">
                        <Upload className="w-3.5 h-3.5" />
                        Select or Drop Brochure
                      </span>
                    )}
                  </div>
                </div>
              </label>

              {/* Cost Sheet Dropzone */}
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget('costSheet');
                }}
                onDragLeave={() => setDragTarget((cur) => (cur === 'costSheet' ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(null);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processCostSheetFile(file);
                }}
                className={`block border border-dashed rounded-xl p-5 cursor-pointer transition-colors ${
                  dragTarget === 'costSheet'
                    ? 'border-teal-700 bg-teal-50/60'
                    : 'border-slate-300 hover:border-teal-700 bg-slate-50/70'
                }`}
              >
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.tsv,.xlsx,.xls,.ods,.doc,.docx,.rtf,.txt,application/pdf,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleCostSheetFile(e)}
                  className="hidden"
                />
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-5 h-5 text-teal-700" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">
                      Property Cost Sheet
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Builder pricing &amp; payment schedule (PDF, Image, Excel/CSV)
                    </p>
                    {costSheetDoc ? (
                      <p className="mt-2.5 text-xs font-medium text-teal-800 truncate">
                        Loaded: {costSheetDoc.name} · {costSheetDoc.formatLabel}
                        {costSheetDoc.pageCount > 1
                          ? ` (${costSheetDoc.pageCount} ${costSheetDoc.mimeType === 'application/pdf' ? 'pages' : 'sheets'})`
                          : ''}
                      </p>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 mt-3 text-xs font-medium text-teal-700">
                        <Upload className="w-3.5 h-3.5" />
                        Select or Drop Cost Sheet
                      </span>
                    )}
                  </div>
                </div>
              </label>

              {/* Landlord / Investor Inventory Sheet Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget('inventorySheet');
                }}
                onDragLeave={() => setDragTarget((cur) => (cur === 'inventorySheet' ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(null);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processInventorySheetFile(file);
                }}
                className={`border border-dashed rounded-xl p-5 transition-colors flex flex-col justify-between gap-3 ${
                  dragTarget === 'inventorySheet'
                    ? 'border-teal-700 bg-teal-50/60'
                    : 'border-slate-300 hover:border-teal-700 bg-slate-50/70'
                }`}
              >
                <label className="block cursor-pointer">
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.tsv,.xlsx,.xls,.ods,.doc,.docx,.rtf,.txt,application/pdf,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleInventorySheetFile(e)}
                    className="hidden"
                  />
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                      <FileSpreadsheet className="w-5 h-5 text-teal-700" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900">
                        Landlord / Investor Inventory
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Separate unit availability, prices &amp; payment model (PDF, Image, Excel)
                      </p>
                      {inventorySheetDoc ? (
                        <p className="mt-2 text-xs font-medium text-teal-800 truncate">
                          Loaded: {inventorySheetDoc.name} · {inventorySheetDoc.formatLabel}
                        </p>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 mt-2.5 text-xs font-medium text-teal-700">
                          <Upload className="w-3.5 h-3.5" />
                          Optional: Drop Inventory Sheet
                        </span>
                      )}
                    </div>
                  </div>
                </label>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                  <select
                    aria-label="Inventory sheet seller category"
                    value={inventorySheetSellerType}
                    onChange={(e) =>
                      setInventorySheetSellerType(
                        e.target.value as 'auto' | UnitSellerCategory
                      )
                    }
                    className="flex-1 h-7 px-2 text-[11px] bg-white border border-slate-200 rounded-md text-slate-700"
                  >
                    <option value="auto">Seller: Auto-Detect</option>
                    {UNIT_SELLER_CATEGORIES.map((s) => (
                      <option key={s} value={s}>
                        Force: {s}
                      </option>
                    ))}
                  </select>
                  {inventorySheetDoc && (
                    <button
                      type="button"
                      onClick={() => setInventorySheetDoc(null)}
                      className="text-[11px] font-medium text-slate-500 hover:text-red-700 px-1.5"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Extracted pages, pricing, and Landlord/Investor units open below for review before publishing.
              </p>
              <button
                type="button"
                disabled={parsing || (!brochureDoc && !costSheetDoc && !inventorySheetDoc)}
                onClick={() => void runAiParse()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {parsing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Parsing &amp; Segregating Documents...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Extract &amp; Segregate Property Details
                  </>
                )}
              </button>
            </div>
          </div>

          {/* SEGREGATED PROPERTY EDITOR */}
          {showEditor && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-950">
                    {editingOriginal ? `Editing: ${draft.title}` : 'Segregated Property Review'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Verify extracted details, pin exact coordinates on Google Maps, and publish.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveProperty('draft')}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveProperty('published')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Publish Property
                  </button>
                </div>
              </div>

              {/* Editor Section Tabs */}
              <div className="px-6 border-b border-slate-200 flex items-center gap-2 overflow-x-auto">
                {(
                  [
                    ['overview', '1. Overview & Map Pin'],
                    ['media', `2. Elevations, Layout & Plans (${draftMedia.length})`],
                    ['towers_flats', `3. Towers & Flat Sizes (${draft.flatConfigs.length})`],
                    ['cost_sheet', '4. Cost Sheet & Payment Plans'],
                    ['highlights', '5. Location, Amenities & Specs'],
                    ['pros_faqs', '6. Pros, Cons & FAQs'],
                  ] as [EditorSection, string][]
                ).map(([sec, label]) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setEditorSection(sec)}
                    className={`px-3.5 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      editorSection === sec
                        ? 'border-teal-700 text-teal-800'
                        : 'border-transparent text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="p-6">
                {/* SECTION 1: OVERVIEW & MAP PIN */}
                {editorSection === 'overview' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Property Title
                        </label>
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                          className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Developer
                        </label>
                        <input
                          type="text"
                          value={draft.developer}
                          onChange={(e) => setDraft({ ...draft, developer: e.target.value })}
                          className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          RERA ID
                        </label>
                        <input
                          type="text"
                          value={draft.reraId || ''}
                          onChange={(e) => setDraft({ ...draft, reraId: e.target.value })}
                          className="w-full h-9 px-3 text-sm font-mono-nums border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Property Type
                        </label>
                        <select
                          value={draft.propertyType}
                          onChange={(e) => {
                            const nextType = e.target.value as PropertyType;
                            const isNoTower = nextType === 'Villa' || nextType === 'Plot';
                            setDraft({
                              ...draft,
                              propertyType: nextType,
                              ...(isNoTower
                                ? { totalTowers: 0, towers: [] }
                                : { totalTowers: Math.max(1, draft.totalTowers) }),
                            });
                          }}
                          className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="Apartment">Apartment</option>
                          <option value="Villa">Villa</option>
                          <option value="Penthouse">Penthouse</option>
                          <option value="Plot">Plot</option>
                          <option value="Mixed-Use">Mixed-Use</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Possession Status
                        </label>
                        <select
                          value={draft.possessionStatus}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              possessionStatus: e.target.value as PossessionStatus,
                            })
                          }
                          className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="Ready to Move">Ready to Move</option>
                          <option value="Under Construction">Under Construction</option>
                          <option value="New Launch">New Launch</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Display Price Range
                        </label>
                        <input
                          type="text"
                          value={draft.priceDisplay}
                          onChange={(e) =>
                            setDraft({ ...draft, priceDisplay: e.target.value })
                          }
                          placeholder="₹1.76 Cr – ₹3.64 Cr"
                          className="w-full h-9 px-3 text-sm font-mono-nums border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Min Price
                          </label>
                          <input
                            type="number"
                            value={draft.minPrice}
                            onChange={(e) =>
                              setDraft({ ...draft, minPrice: Number(e.target.value) })
                            }
                            className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Max Price
                          </label>
                          <input
                            type="number"
                            value={draft.maxPrice}
                            onChange={(e) =>
                              setDraft({ ...draft, maxPrice: Number(e.target.value) })
                            }
                            className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Min Area (sq.ft.)
                          </label>
                          <input
                            type="number"
                            value={draft.minAreaSqFt}
                            onChange={(e) =>
                              setDraft({ ...draft, minAreaSqFt: Number(e.target.value) })
                            }
                            className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Max Area (sq.ft.)
                          </label>
                          <input
                            type="number"
                            value={draft.maxAreaSqFt}
                            onChange={(e) =>
                              setDraft({ ...draft, maxAreaSqFt: Number(e.target.value) })
                            }
                            className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Total Towers
                          </label>
                          <input
                            type="number"
                            disabled={
                              draft.propertyType === 'Villa' ||
                              draft.propertyType === 'Plot'
                            }
                            value={
                              draft.propertyType === 'Villa' ||
                              draft.propertyType === 'Plot'
                                ? 0
                                : draft.totalTowers
                            }
                            onChange={(e) =>
                              setDraft({ ...draft, totalTowers: Number(e.target.value) })
                            }
                            className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {draft.propertyType === 'Plot'
                              ? 'Total Plots'
                              : draft.propertyType === 'Villa'
                                ? 'Total Villas'
                                : 'Total Units'}
                          </label>
                          <input
                            type="number"
                            value={draft.totalUnits}
                            onChange={(e) =>
                              setDraft({ ...draft, totalUnits: Number(e.target.value) })
                            }
                            className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Total Land Extent
                        </label>
                        <input
                          type="text"
                          value={draft.landExtent || ''}
                          onChange={(e) =>
                            setDraft({ ...draft, landExtent: e.target.value })
                          }
                          placeholder="e.g. 18 Acres"
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Internal Road Widths (ft, comma-separated)
                        </label>
                        <input
                          type="text"
                          value={(draft.roadWidthsFt || []).join(', ')}
                          onChange={(e) => {
                            const nums = e.target.value
                              .split(',')
                              .map((s) => Math.round(Number(s.trim())))
                              .filter((n) => Number.isFinite(n) && n > 0 && n <= 300);
                            setDraft({ ...draft, roadWidthsFt: nums });
                          }}
                          placeholder="30, 33, 40, 60, 80, 100"
                          className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="sm:col-span-2 flex items-center gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(draft.hasClubhouse)}
                            onChange={(e) =>
                              setDraft({ ...draft, hasClubhouse: e.target.checked })
                            }
                            className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                          />
                          Dedicated Clubhouse Included
                        </label>
                      </div>

                      <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                        <div className="flex items-center gap-3">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-900 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={Boolean(draft.isGroupBuyEnabled)}
                              onChange={(e) =>
                                setDraft({ ...draft, isGroupBuyEnabled: e.target.checked })
                              }
                              className="w-4 h-4 rounded border-amber-600 text-amber-600 focus:ring-amber-500"
                            />
                            Enable Group Buy Feature for this Project
                          </label>
                        </div>
                        {draft.isGroupBuyEnabled && (
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Max Savings Highlight (e.g. ₹9.8 Lakhs)
                            </label>
                            <input
                              type="text"
                              value={draft.groupBuyMaxSavings || '₹9.8 Lakhs'}
                              onChange={(e) =>
                                setDraft({ ...draft, groupBuyMaxSavings: e.target.value })
                              }
                              placeholder="₹9.8 Lakhs"
                              className="w-full h-9 px-3 text-xs border border-amber-300 rounded-lg bg-amber-50/30 text-amber-900 font-medium"
                            />
                          </div>
                        )}
                      </div>

                      {/* Standalone Luxury Project Microsite Configuration */}
                      <div className="sm:col-span-2 pt-3 border-t border-slate-100 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={Boolean(draft.microsite?.enabled)}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  microsite: {
                                    theme: draft.microsite?.theme || 'obsidian_gold',
                                    headline: draft.microsite?.headline || '',
                                    subheadline: draft.microsite?.subheadline || '',
                                    ctaLabel: draft.microsite?.ctaLabel || 'Private Viewing',
                                    showGroupBuy: draft.microsite?.showGroupBuy ?? true,
                                    showMortgageSection:
                                      draft.microsite?.showMortgageSection ?? true,
                                    enabled: e.target.checked,
                                  },
                                })
                              }
                              className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                            />
                            <Globe className="w-3.5 h-3.5 text-teal-700" />
                            Convert into Dedicated Luxury Project Website (Only Selected Projects)
                          </label>

                          {draft.microsite?.enabled && draft.id && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const siteUrl = getCanonicalMicrositeUrl(draft.id);
                                  void navigator.clipboard?.writeText(siteUrl);
                                  setCopiedSiteId(draft.id);
                                  window.setTimeout(() => setCopiedSiteId(null), 2000);
                                }}
                                className="h-8 px-2.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 inline-flex items-center gap-1"
                              >
                                {copiedSiteId === draft.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-600" />
                                    URL Copied
                                  </>
                                ) : (
                                  <>
                                    <Link2 className="w-3 h-3" />
                                    Copy Site Link
                                  </>
                                )}
                              </button>
                              {onOpenMicrosite && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenMicrosite({
                                      ...(draft as PropertyRecord),
                                      createdBy: user?.uid || 'admin',
                                    })
                                  }
                                  className="h-8 px-3 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Preview Website
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {draft.microsite?.enabled && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Architectural Design Theme
                              </label>
                              <select
                                value={draft.microsite.theme}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    microsite: {
                                      ...draft.microsite!,
                                      theme: e.target.value as ProjectMicrositeTheme,
                                    },
                                  })
                                }
                                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                              >
                                {PROJECT_MICROSITE_THEMES.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Primary CTA Button Label
                              </label>
                              <input
                                type="text"
                                value={draft.microsite.ctaLabel || ''}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    microsite: {
                                      ...draft.microsite!,
                                      ctaLabel: e.target.value,
                                    },
                                  })
                                }
                                placeholder="Private Viewing"
                                className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Custom Hero Headline (Optional)
                              </label>
                              <input
                                type="text"
                                value={draft.microsite.headline || ''}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    microsite: {
                                      ...draft.microsite!,
                                      headline: e.target.value,
                                    },
                                  })
                                }
                                placeholder={draft.title || 'Project Headline'}
                                className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Custom Hero Subheadline (Optional)
                              </label>
                              <input
                                type="text"
                                value={draft.microsite.subheadline || ''}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    microsite: {
                                      ...draft.microsite!,
                                      subheadline: e.target.value,
                                    },
                                  })
                                }
                                placeholder="Defaults to verified project description"
                                className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                              />
                            </div>

                            <div className="sm:col-span-2 flex flex-wrap items-center gap-5 pt-1 text-[11px] text-slate-700">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draft.microsite.showMortgageSection !== false}
                                  onChange={(e) =>
                                    setDraft({
                                      ...draft,
                                      microsite: {
                                        ...draft.microsite!,
                                        showMortgageSection: e.target.checked,
                                      },
                                    })
                                  }
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                                />
                                Show EMI & Financing Calculator
                              </label>
                              {draft.isGroupBuyEnabled && (
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={draft.microsite.showGroupBuy !== false}
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        microsite: {
                                          ...draft.microsite!,
                                          showGroupBuy: e.target.checked,
                                        },
                                      })
                                    }
                                    className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                                  />
                                  Include Group Buy Advantage Section
                                </label>
                              )}
                              <span className="ml-auto font-mono-nums text-slate-500">
                                Share path: {getCanonicalMicrositePath(draft.id)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Architectural Description
                        </label>
                        <textarea
                          rows={3}
                          value={draft.description || ''}
                          onChange={(e) =>
                            setDraft({ ...draft, description: e.target.value })
                          }
                          className="w-full p-3 text-xs border border-slate-200 rounded-lg resize-none"
                        />
                      </div>

                      <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-3">
                        <p className="text-xs font-semibold text-slate-900">
                          Project Approved Banks &amp; Builder Profile
                        </p>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Approved Home Loan Banks (comma-separated)
                          </label>
                          <input
                            type="text"
                            value={(draft.approvedBanks || []).join(', ')}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                approvedBanks: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="ICICI Bank, SBI, Axis Bank, Kotak Mahindra Bank, HDFC Bank"
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Builder Experience (Years)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={150}
                              value={draft.builderExperienceYears ?? ''}
                              onChange={(e) => {
                                const val = e.target.value.trim();
                                setDraft({
                                  ...draft,
                                  builderExperienceYears: val
                                    ? Math.max(0, Math.round(Number(val)))
                                    : undefined,
                                });
                              }}
                              placeholder="e.g. 12"
                              className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Builder Operating Locations (comma-separated)
                            </label>
                            <input
                              type="text"
                              value={(draft.builderLocations || []).join(', ')}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  builderLocations: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="Bengaluru, Hyderabad, Pune"
                              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            About Builder Overview
                          </label>
                          <textarea
                            rows={2}
                            value={draft.builderAbout || ''}
                            onChange={(e) =>
                              setDraft({ ...draft, builderAbout: e.target.value })
                            }
                            placeholder="Builder pedigree, delivery track record, and architectural standards..."
                            className="w-full p-3 text-xs border border-slate-200 rounded-lg resize-none"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Right Column: Cover Image Picker, Places Autocomplete, Maps Link & Interactive Map Pin */}
                    <div className="lg:col-span-5 space-y-4">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-slate-900">
                              Explore Cover Image (16:10)
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Default shows max towers elevation; choose any image or upload custom anytime.
                            </p>
                          </div>
                        </div>

                        <div className="relative aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                          {draft.coverImage ? (
                            <img
                              src={draft.coverImage}
                              alt={`${draft.title || 'Property'} cover`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-[center_35%]"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs">
                              <ImageIcon className="w-6 h-6 mb-1" />
                              No cover image selected
                            </div>
                          )}
                          <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-slate-950/75 text-white rounded">
                            Active Explore Cover
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftCoverFilter('all');
                              setShowDraftCoverPicker(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            Select Any Image ({draftMedia.length})
                          </button>

                          <label className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors">
                            {uploadingDraftCover ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            {uploadingDraftCover ? 'Uploading...' : 'Upload Cover'}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => void handleUploadDraftCover(e)}
                              className="hidden"
                            />
                          </label>

                          {draft.coverImage?.startsWith('data:image/') && (
                            <button
                              type="button"
                              disabled={fittingCoverId === 'draft-cover'}
                              onClick={() => void handleFitCurrentDraftCover()}
                              className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg disabled:opacity-50"
                            >
                              {fittingCoverId === 'draft-cover' ? 'Fitting...' : 'Fit 16:10'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Google Maps Link (optional)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="url"
                            value={draft.googleMapsUrl || ''}
                            onChange={(e) =>
                              setDraft({ ...draft, googleMapsUrl: e.target.value })
                            }
                            placeholder="https://maps.app.goo.gl/... or https://maps.google.com/?q=..."
                            className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={resolvingMapLink}
                            onClick={() => void handleResolveMapsLink()}
                            className="h-9 px-3 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            {resolvingMapLink ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5" />
                            )}
                            Resolve Coords
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            3D Walkthrough URL (optional)
                          </label>
                          <input
                            type="url"
                            value={draft.virtualTourUrl || ''}
                            onChange={(e) =>
                              setDraft({ ...draft, virtualTourUrl: e.target.value })
                            }
                            placeholder="Matterport, Kuula, Sketchfab, or WebGL embed URL"
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Walkthrough Video URL (optional)
                          </label>
                          <input
                            type="url"
                            value={draft.walkthroughVideoUrl || ''}
                            onChange={(e) =>
                              setDraft({ ...draft, walkthroughVideoUrl: e.target.value })
                            }
                            placeholder="YouTube, Vimeo, Drive preview, or .mp4 URL"
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>
                      <div className="relative">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Project Address (Places Lookup)
                        </label>
                        <input
                          type="text"
                          value={addressQuery || draft.address}
                          onFocus={() => setShowAddrSuggestions(true)}
                          onBlur={() => setTimeout(() => setShowAddrSuggestions(false), 180)}
                          onChange={(e) => {
                            setAddressQuery(e.target.value);
                            setDraft({ ...draft, address: e.target.value });
                            setShowAddrSuggestions(true);
                          }}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                        />
                        {showAddrSuggestions && addrSuggestions.length > 0 && (
                          <ul className="absolute left-0 right-0 top-16 z-30 bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100 max-h-48 overflow-y-auto">
                            {addrSuggestions.slice(0, 5).map((s, i) => (
                              <li key={i}>
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    void handleSelectAddressSuggestion(s);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                  <span className="truncate">
                                    {s.placePrediction?.text.text}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Locality
                          </label>
                          <input
                            type="text"
                            value={draft.locality}
                            onChange={(e) =>
                              setDraft({ ...draft, locality: e.target.value })
                            }
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            City
                          </label>
                          <input
                            type="text"
                            value={draft.city}
                            onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Latitude
                          </label>
                          <input
                            type="number"
                            step="0.0001"
                            value={draft.lat}
                            onChange={(e) =>
                              setDraft({ ...draft, lat: Number(e.target.value) })
                            }
                            className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Longitude
                          </label>
                          <input
                            type="number"
                            step="0.0001"
                            value={draft.lng}
                            onChange={(e) =>
                              setDraft({ ...draft, lng: Number(e.target.value) })
                            }
                            className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>

                      {apiKey && (
                        <div className="h-[240px] rounded-xl overflow-hidden border border-slate-200">
                          <GoogleMapView
                            mapId="DEMO_MAP_ID"
                            center={{ lat: draft.lat, lng: draft.lng }}
                            defaultZoom={13}
                            gestureHandling="greedy"
                            onClick={(ev) => {
                              if (ev.detail.latLng) {
                                setDraft({
                                  ...draft,
                                  lat: Number(ev.detail.latLng.lat.toFixed(6)),
                                  lng: Number(ev.detail.latLng.lng.toFixed(6)),
                                });
                              }
                            }}
                            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                            style={{ width: '100%', height: '100%' }}
                          >
                            <AdvancedMarker position={{ lat: draft.lat, lng: draft.lng }}>
                              <Pin
                                background="#0F766E"
                                borderColor="#115E59"
                                glyphColor="#FFFFFF"
                              />
                            </AdvancedMarker>
                          </GoogleMapView>
                        </div>
                      )}
                      <p className="text-[11px] text-slate-500">
                        Click anywhere on the map above to reposition the property pin.
                      </p>
                    </div>
                  </div>
                )}

                {/* SECTION 2: SEGREGATED MEDIA (ELEVATIONS, LAYOUT, FLOOR PLANS) */}
                {editorSection === 'media' && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        Organize extracted brochure sheets or upload dedicated Elevation, Master Layout, and Individual Flat Floor Plan images.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            ['elevation', '+ Elevation Image'],
                            ['layout', '+ Master Layout'],
                            ['floor_plan', '+ Floor Plan'],
                          ] as [MediaCategory, string][]
                        ).map(([cat, label]) => (
                          <label
                            key={cat}
                            className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                          >
                            {label}
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={(e) => void handleExtraMediaUpload(e, cat)}
                              className="hidden"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    {draftMedia.length === 0 ? (
                      <div className="p-8 text-center border border-dashed border-slate-200 rounded-xl text-xs text-slate-500">
                        No visual sheets extracted yet. Upload elevation, layout, or floor plan images above.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {draftMedia.map((item, idx) => {
                          const isCurrentCover = draft.coverImage === item.imageUrl;
                          return (
                          <div
                            key={item.id}
                            className={`rounded-xl overflow-hidden bg-white flex flex-col border transition-colors ${
                              isCurrentCover
                                ? 'border-teal-700 ring-2 ring-teal-700/15'
                                : 'border-slate-200'
                            }`}
                          >
                            <div className="aspect-[4/3] bg-slate-100 relative">
                              <img
                                src={item.imageUrl}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              {isCurrentCover && (
                                <span className="absolute top-2 left-2 px-2 py-0.5 text-[11px] font-medium bg-teal-700 text-white rounded">
                                  Active Cover Image
                                </span>
                              )}
                            </div>
                            <div className="p-3 space-y-2">
                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) => {
                                  const next = [...draftMedia];
                                  next[idx] = { ...item, title: e.target.value };
                                  setDraftMedia(next);
                                }}
                                className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md"
                                placeholder="Caption"
                              />
                              <div className="flex items-center gap-2">
                                <select
                                  value={item.category}
                                  onChange={(e) => {
                                    const next = [...draftMedia];
                                    next[idx] = {
                                      ...item,
                                      category: e.target.value as MediaCategory,
                                    };
                                    setDraftMedia(next);
                                  }}
                                  className="flex-1 h-8 px-2 text-xs border border-slate-200 rounded-md bg-white"
                                >
                                  <option value="elevation">Elevation</option>
                                  <option value="layout">Master Layout</option>
                                  <option value="floor_plan">Floor Plan</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => void handleSelectMediaAsDraftCover(item)}
                                  className={`px-2 h-8 text-[11px] font-medium border rounded-md whitespace-nowrap transition-colors ${
                                    isCurrentCover
                                      ? 'bg-teal-700 border-teal-700 text-white'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  {isCurrentCover ? 'Cover ✓' : 'Set Cover'}
                                </button>
                                <button
                                  type="button"
                                  disabled={fittingCoverId === item.id}
                                  onClick={() => void handleFitExploreCover(item, idx)}
                                  title="Crop & optimize to 16:10 landscape framing for Explore cards"
                                  className="px-2 h-8 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap"
                                >
                                  {fittingCoverId === item.id ? 'Fitting...' : 'Fit 16:10'}
                                </button>
                                <button
                                  type="button"
                                  aria-label="Remove media"
                                  onClick={() =>
                                    setDraftMedia((prev) =>
                                      prev.filter((_, i) => i !== idx)
                                    )
                                  }
                                  className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {item.category === 'floor_plan' && (
                                <div className="space-y-1.5">
                                  <input
                                    type="text"
                                    value={item.flatConfigLabel}
                                    onChange={(e) => {
                                      const next = [...draftMedia];
                                      next[idx] = {
                                        ...item,
                                        flatConfigLabel: e.target.value,
                                      };
                                      setDraftMedia(next);
                                    }}
                                    placeholder="Linked flat/villa config (e.g. 4 BHK Triplex)"
                                    className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md"
                                  />
                                  <select
                                    aria-label={`Floor level for ${item.title}`}
                                    value={item.floorLevel}
                                    onChange={(e) => {
                                      const next = [...draftMedia];
                                      next[idx] = {
                                        ...item,
                                        floorLevel: e.target.value,
                                      };
                                      setDraftMedia(next);
                                    }}
                                    className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md bg-white"
                                  >
                                    <option value="">Floor Level: Standard / Single Level</option>
                                    <option value="Ground Floor">Ground Floor</option>
                                    <option value="First Floor">First Floor</option>
                                    <option value="Second Floor">Second Floor</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={splittingMediaId === item.id}
                                    onClick={() => void handleSplitFloorPlanMedia(item, idx)}
                                    className="w-full h-8 px-2.5 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                                  >
                                    {splittingMediaId === item.id ? (
                                      <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        Splitting unit plans...
                                      </>
                                    ) : (
                                      <>
                                        <Scissors className="w-3.5 h-3.5" />
                                        Split Into Individual Unit Plans
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}
                              {item.category === 'layout' && (
                                <div className="space-y-1.5">
                                  <button
                                    type="button"
                                    disabled={detectingLayoutMediaId === item.id}
                                    onClick={() => void handleDetectMasterLayoutHotspots(item)}
                                    className="w-full h-8 px-2.5 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                                  >
                                    {detectingLayoutMediaId === item.id ? (
                                      <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        Detecting towers &amp; units...
                                      </>
                                    ) : (
                                      <>
                                        <ScanSearch className="w-3.5 h-3.5" />
                                        Detect Tower &amp; Unit Hotspots
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* SECTION 3: TOWERS, VILLAS & PLOT CONFIGS */}
                {editorSection === 'towers_flats' && (
                  <div className="space-y-8">
                    {draft.propertyType === 'Villa' || draft.propertyType === 'Plot' ? (
                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center gap-2.5">
                        <Layers className="w-4 h-4 text-teal-700 shrink-0" />
                        <span>
                          {draft.propertyType === 'Villa'
                            ? 'Villa developments have zero residential towers. Configure Land Extent, Internal Roads (33/40/60/80/100 ft), and Clubhouse in Overview, plus Ground/First/Second Floor specs below.'
                            : 'Open Plot projects have zero towers. Configure Land Extent, Road Widths (30/33/40/60/80/100 ft) in Overview, and Sq.Yds plot sizes (150–700 Sq.Yds), facings, and corner units below.'}
                        </span>
                      </div>
                    ) : (
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <div>
                            <h4 className="font-display text-sm font-semibold text-slate-950 flex items-center gap-2">
                              <Layers className="w-4 h-4 text-teal-700" />
                              Phases, Towers &amp; Base Pricing
                            </h4>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Configure Phase Name, Builder Base Rate (₹/sft), Handover Date, and Phase-specific RERA ID per tower.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                towers: [
                                  ...draft.towers,
                                  {
                                    name: `Tower ${draft.towers.length + 1}`,
                                    phaseName: 'Phase 1',
                                    floors: 15,
                                    unitsPerFloor: 4,
                                    liftsPerFloor: 3,
                                    status: 'Under Construction',
                                    completionDate: 'Dec 2027',
                                    highlights: '',
                                  },
                                ],
                              })
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg hover:bg-teal-100 whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Tower
                          </button>
                        </div>

                        {/* Batch Apply Phase Toolbar */}
                        <div className="mb-3 p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-800">
                              Quick Batch Apply Phase &amp; Base Rate Across Towers
                            </span>
                            {batchPhaseFeedback && (
                              <span className="text-[11px] font-medium text-teal-800">
                                {batchPhaseFeedback}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-0.5">
                                Phase Name
                              </label>
                              <input
                                type="text"
                                value={batchPhaseName}
                                onChange={(e) => setBatchPhaseName(e.target.value)}
                                placeholder="e.g. Phase 1"
                                className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-0.5">
                                Towers (e.g. A, B, C)
                              </label>
                              <input
                                type="text"
                                value={batchTowerList}
                                onChange={(e) => setBatchTowerList(e.target.value)}
                                placeholder="A, B, C (blank = all)"
                                className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-0.5">
                                Base Rate (₹/sft)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={batchBaseRate}
                                onChange={(e) => setBatchBaseRate(e.target.value)}
                                placeholder="e.g. 9499"
                                className="w-full h-8 px-2 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-0.5">
                                Handover Date
                              </label>
                              <input
                                type="text"
                                value={batchHandover}
                                onChange={(e) => setBatchHandover(e.target.value)}
                                placeholder="e.g. Dec 2027"
                                className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-0.5">
                                Phase RERA (Optional)
                              </label>
                              <input
                                type="text"
                                value={batchReraId}
                                onChange={(e) => setBatchReraId(e.target.value)}
                                placeholder="Phase RERA ID"
                                className="w-full h-8 px-2 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const tokens = batchTowerList
                                  .split(/[,;|]+/)
                                  .map((s) =>
                                    s
                                      .trim()
                                      .toLowerCase()
                                      .replace(/^(?:tower|block|wing|phase)\s*[-:.]?\s*/i, '')
                                  )
                                  .filter(Boolean);
                                const rateNum = Number(batchBaseRate);
                                let updatedCount = 0;
                                const nextTowers = draft.towers.map((tw) => {
                                  const twNorm = tw.name
                                    .trim()
                                    .toLowerCase()
                                    .replace(/^(?:tower|block|wing|phase)\s*[-:.]?\s*/i, '');
                                  const matches =
                                    tokens.length === 0 ||
                                    tokens.includes(twNorm) ||
                                    tokens.includes(tw.name.trim().toLowerCase());
                                  if (!matches) return tw;
                                  updatedCount += 1;
                                  return {
                                    ...tw,
                                    ...(batchPhaseName.trim()
                                      ? { phaseName: batchPhaseName.trim().slice(0, 60) }
                                      : {}),
                                    ...(Number.isFinite(rateNum) && rateNum > 0
                                      ? { baseRatePerSqFt: Math.round(rateNum) }
                                      : {}),
                                    ...(batchHandover.trim()
                                      ? { completionDate: batchHandover.trim() }
                                      : {}),
                                    ...(batchReraId.trim()
                                      ? { reraId: batchReraId.trim().slice(0, 80) }
                                      : {}),
                                  };
                                });
                                setDraft({ ...draft, towers: nextTowers });
                                setBatchPhaseFeedback(
                                  updatedCount > 0
                                    ? `Applied to ${updatedCount} tower(s)`
                                    : 'No existing towers matched. Add towers first or check names.'
                                );
                              }}
                              className="h-8 px-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded transition-colors whitespace-nowrap shrink-0"
                            >
                              Apply to Towers
                            </button>
                          </div>
                        </div>

                        <div className="space-y-3">
                          {draft.towers.map((tower, i) => {
                            const activePlans = sanitizePaymentPlansList(
                              draft.paymentPlans,
                              ['Flexible']
                            );
                            return (
                              <div
                                key={i}
                                className="p-3 border border-slate-200 rounded-lg bg-slate-50/50 space-y-2.5"
                              >
                                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Tower Name
                                    </label>
                                    <input
                                      type="text"
                                      value={tower.name}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = { ...tower, name: e.target.value };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      placeholder="Tower A"
                                      className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Phase
                                    </label>
                                    <input
                                      type="text"
                                      maxLength={60}
                                      value={tower.phaseName || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        const next = [...draft.towers];
                                        if (val) {
                                          next[i] = { ...tower, phaseName: val };
                                        } else {
                                          const { phaseName: _omitPhase, ...restTower } = tower;
                                          next[i] = restTower;
                                        }
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      placeholder="e.g. Phase 1"
                                      className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Floors
                                    </label>
                                    <input
                                      type="number"
                                      value={tower.floors}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = { ...tower, floors: Number(e.target.value) };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Units/Floor
                                    </label>
                                    <input
                                      type="number"
                                      value={tower.unitsPerFloor}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = {
                                          ...tower,
                                          unitsPerFloor: Number(e.target.value),
                                        };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Lifts/Floor
                                    </label>
                                    <input
                                      type="number"
                                      value={tower.liftsPerFloor ?? 2}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = {
                                          ...tower,
                                          liftsPerFloor: Number(e.target.value),
                                        };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Builder Base (₹/sft)
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={tower.baseRatePerSqFt || ''}
                                      onChange={(e) => {
                                        const val = Number(e.target.value);
                                        const next = [...draft.towers];
                                        if (Number.isFinite(val) && val > 0) {
                                          next[i] = {
                                            ...tower,
                                            baseRatePerSqFt: Math.round(val),
                                          };
                                        } else {
                                          const { baseRatePerSqFt: _omit, ...restTower } = tower;
                                          next[i] = restTower;
                                        }
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      placeholder="Sheet default"
                                      className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Status
                                    </label>
                                    <input
                                      type="text"
                                      value={tower.status}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = { ...tower, status: e.target.value };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Handover Date
                                    </label>
                                    <input
                                      type="text"
                                      value={tower.completionDate}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = { ...tower, completionDate: e.target.value };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Tower / Phase RERA (if distinct)
                                    </label>
                                    <input
                                      type="text"
                                      maxLength={80}
                                      value={tower.reraId || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        const next = [...draft.towers];
                                        if (val) {
                                          next[i] = { ...tower, reraId: val };
                                        } else {
                                          const { reraId: _omitRera, ...restTower } = tower;
                                          next[i] = restTower;
                                        }
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      placeholder="Inherit project RERA"
                                      className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 mb-0.5">
                                      Highlights
                                    </label>
                                    <input
                                      type="text"
                                      value={tower.highlights}
                                      onChange={(e) => {
                                        const next = [...draft.towers];
                                        next[i] = { ...tower, highlights: e.target.value };
                                        setDraft({ ...draft, towers: next });
                                      }}
                                      placeholder="Corner view, sky lounge..."
                                      className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraft({
                                        ...draft,
                                        towers: draft.towers.filter((_, idx) => idx !== i),
                                      })
                                    }
                                    className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 rounded justify-self-end whitespace-nowrap shrink-0"
                                  >
                                    Remove
                                  </button>
                                </div>

                                {activePlans.length > 0 && (
                                  <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-2">
                                    <span className="text-[10px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                                      Per-Plan Builder Rate Override (₹/sft):
                                    </span>
                                    {activePlans.map((plan) => (
                                      <div key={plan} className="flex items-center gap-1">
                                        <span className="text-[10px] text-slate-600 whitespace-nowrap">
                                          {plan}
                                        </span>
                                        <input
                                          type="number"
                                          min={0}
                                          value={tower.planBaseRates?.[plan] || ''}
                                          onChange={(e) => {
                                            const val = Number(e.target.value);
                                            const next = [...draft.towers];
                                            const nextMap: Partial<Record<PaymentPlanOption, number>> = {
                                              ...(tower.planBaseRates || {}),
                                            };
                                            if (Number.isFinite(val) && val > 0) {
                                              nextMap[plan] = Math.round(val);
                                            } else {
                                              delete nextMap[plan];
                                            }
                                            if (Object.keys(nextMap).length > 0) {
                                              next[i] = { ...tower, planBaseRates: nextMap };
                                            } else {
                                              const { planBaseRates: _omitMap, ...restTower } = tower;
                                              next[i] = restTower;
                                            }
                                            setDraft({ ...draft, towers: next });
                                          }}
                                          placeholder={
                                            tower.baseRatePerSqFt
                                              ? `${tower.baseRatePerSqFt}`
                                              : 'Default'
                                          }
                                          className="w-24 h-7 px-2 text-[11px] font-mono-nums border border-slate-200 rounded bg-white"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-display text-sm font-semibold text-slate-950">
                          {draft.propertyType === 'Plot'
                            ? 'Open Plot Dimensions (150–700 Sq.Yds) & Facings'
                            : draft.propertyType === 'Villa'
                              ? 'Villa Typologies (Duplex / Triplex, 3–6 BHK)'
                              : 'Flat Configurations & Sizes'}
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            const isPlotType = draft.propertyType === 'Plot';
                            const isVillaType = draft.propertyType === 'Villa';
                            setDraft({
                              ...draft,
                              flatConfigs: [
                                ...draft.flatConfigs,
                                isPlotType
                                  ? {
                                      id: `plot-${draft.flatConfigs.length + 1}`,
                                      label: '240 Sq.Yds East Plot',
                                      bhk: '240 Sq.Yds',
                                      plotSizeSqYards: 240,
                                      carpetAreaSqFt: 2160,
                                      superBuiltUpSqFt: 2160,
                                      facing: 'East',
                                      roadWidthFt: 40,
                                      isCornerUnit: false,
                                      bathrooms: 0,
                                      balconies: 0,
                                      basePrice: 11500000,
                                      allInclusivePrice: 12000000,
                                      priceFormatted: '₹1.20 Cr',
                                    }
                                  : isVillaType
                                    ? {
                                        id: `villa-${draft.flatConfigs.length + 1}`,
                                        label: '4 BHK Triplex Villa',
                                        bhk: '4 BHK',
                                        villaType: 'Triplex',
                                        hasMaidRoom: true,
                                        hasHomeTheater: true,
                                        carpetAreaSqFt: 2800,
                                        superBuiltUpSqFt: 3600,
                                        facing: 'East',
                                        bathrooms: 4,
                                        balconies: 3,
                                        basePrice: 41000000,
                                        allInclusivePrice: 44500000,
                                        priceFormatted: '₹4.45 Cr',
                                      }
                                    : {
                                        id: `unit-${draft.flatConfigs.length + 1}`,
                                        label: '3 BHK Residence',
                                        bhk: '3 BHK',
                                        carpetAreaSqFt: 1200,
                                        superBuiltUpSqFt: 1650,
                                        facing: 'East',
                                        bathrooms: 3,
                                        balconies: 2,
                                        basePrice: 18500000,
                                        allInclusivePrice: 20500000,
                                        priceFormatted: '₹2.05 Cr',
                                      },
                              ],
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg hover:bg-teal-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {draft.propertyType === 'Plot'
                            ? 'Add Plot Size'
                            : draft.propertyType === 'Villa'
                              ? 'Add Villa Spec'
                              : 'Add Flat Config'}
                        </button>
                      </div>

                      <div className="space-y-3">
                        {draft.flatConfigs.map((cfg, i) => (
                          <div
                            key={cfg.id + i}
                            className="p-3.5 border border-slate-200 rounded-lg bg-slate-50/50 space-y-2.5"
                          >
                            <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end">
                              <div className="sm:col-span-2">
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  Unit Label
                                </label>
                                <input
                                  type="text"
                                  value={cfg.label}
                                  onChange={(e) => {
                                    const next = [...draft.flatConfigs];
                                    next[i] = { ...cfg, label: e.target.value };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  {draft.propertyType === 'Plot' ? 'Size Tag' : 'BHK'}
                                </label>
                                <input
                                  type="text"
                                  value={cfg.bhk}
                                  onChange={(e) => {
                                    const next = [...draft.flatConfigs];
                                    next[i] = { ...cfg, bhk: e.target.value };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  Facing
                                </label>
                                <input
                                  type="text"
                                  value={cfg.facing}
                                  onChange={(e) => {
                                    const next = [...draft.flatConfigs];
                                    next[i] = { ...cfg, facing: e.target.value };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  placeholder="East / West / North / South"
                                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  Price Display
                                </label>
                                <input
                                  type="text"
                                  value={cfg.priceFormatted}
                                  onChange={(e) => {
                                    const next = [...draft.flatConfigs];
                                    next[i] = { ...cfg, priceFormatted: e.target.value };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  Availability
                                </label>
                                <select
                                  value={cfg.availabilityStatus || 'auto'}
                                  onChange={(e) => {
                                    const val = e.target.value as FlatConfigAvailabilityStatus;
                                    const next = [...draft.flatConfigs];
                                    next[i] = {
                                      ...cfg,
                                      availabilityStatus: val === 'auto' ? undefined : val,
                                    };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                                >
                                  <option value="auto">Auto (Units)</option>
                                  <option value="available">Available</option>
                                  <option value="limited">Limited</option>
                                  <option value="sold_out">Sold Out</option>
                                </select>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    flatConfigs: draft.flatConfigs.filter(
                                      (_, idx) => idx !== i
                                    ),
                                  })
                                }
                                className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 rounded justify-self-end"
                              >
                                Remove
                              </button>
                            </div>

                            {draft.propertyType === 'Plot' ? (
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-center pt-1">
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Plot Size (Sq.Yds)
                                  </label>
                                  <input
                                    type="number"
                                    value={
                                      cfg.plotSizeSqYards ??
                                      Math.round(cfg.superBuiltUpSqFt / 9)
                                    }
                                    onChange={(e) => {
                                      const yds = Number(e.target.value);
                                      const sqFt = Math.max(0, Math.round(yds * 9));
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        plotSizeSqYards: yds,
                                        superBuiltUpSqFt: sqFt,
                                        carpetAreaSqFt: sqFt,
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Area (Sq.Ft.)
                                  </label>
                                  <input
                                    type="number"
                                    value={cfg.superBuiltUpSqFt}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        superBuiltUpSqFt: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Road Width (ft)
                                  </label>
                                  <input
                                    type="number"
                                    value={cfg.roadWidthFt ?? 40}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        roadWidthFt: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-4">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(cfg.isCornerUnit)}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        isCornerUnit: e.target.checked,
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-4 h-4 rounded border-slate-300 text-teal-700"
                                  />
                                  Corner Plot
                                </label>
                              </div>
                            ) : draft.propertyType === 'Villa' ? (
                              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center pt-1">
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Built-Up (sq.ft.)
                                  </label>
                                  <input
                                    type="number"
                                    value={cfg.superBuiltUpSqFt}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        superBuiltUpSqFt: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between gap-1 mb-0.5">
                                    <label className="block text-[10px] text-slate-500">
                                      Carpet (sq.ft.)
                                    </label>
                                    <button
                                      type="button"
                                      disabled={calculatingConfigIndex === i}
                                      onClick={() => void handleCalculateDraftCarpetArea(i)}
                                      className="text-[10px] font-semibold text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-50"
                                    >
                                      {calculatingConfigIndex === i ? 'Calc...' : 'Calc from Plan'}
                                    </button>
                                  </div>
                                  <input
                                    type="number"
                                    value={cfg.carpetAreaSqFt}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        carpetAreaSqFt: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Typology
                                  </label>
                                  <select
                                    value={cfg.villaType || 'Triplex'}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = { ...cfg, villaType: e.target.value };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                                  >
                                    <option value="Duplex">Duplex</option>
                                    <option value="Triplex">Triplex</option>
                                  </select>
                                </div>
                                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-4">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(cfg.hasMaidRoom)}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        hasMaidRoom: e.target.checked,
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-4 h-4 rounded border-slate-300 text-teal-700"
                                  />
                                  Maid Room
                                </label>
                                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-4">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(cfg.hasHomeTheater)}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        hasHomeTheater: e.target.checked,
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-4 h-4 rounded border-slate-300 text-teal-700"
                                  />
                                  Home Theater
                                </label>
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Super Built-Up (sq.ft.)
                                  </label>
                                  <input
                                    type="number"
                                    value={cfg.superBuiltUpSqFt}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        superBuiltUpSqFt: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between gap-1 mb-0.5">
                                    <label className="block text-[10px] text-slate-500">
                                      Carpet Area (sq.ft.)
                                    </label>
                                    <button
                                      type="button"
                                      disabled={calculatingConfigIndex === i}
                                      onClick={() => void handleCalculateDraftCarpetArea(i)}
                                      className="text-[10px] font-semibold text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-50"
                                    >
                                      {calculatingConfigIndex === i ? 'Calc...' : 'Calc from Plan'}
                                    </button>
                                  </div>
                                  <input
                                    type="number"
                                    value={cfg.carpetAreaSqFt}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        carpetAreaSqFt: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Bathrooms
                                  </label>
                                  <input
                                    type="number"
                                    value={cfg.bathrooms}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        bathrooms: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500 mb-0.5">
                                    Balconies
                                  </label>
                                  <input
                                    type="number"
                                    value={cfg.balconies}
                                    onChange={(e) => {
                                      const next = [...draft.flatConfigs];
                                      next[i] = {
                                        ...cfg,
                                        balconies: Number(e.target.value),
                                      };
                                      setDraft({ ...draft, flatConfigs: next });
                                    }}
                                    className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                                  />
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70">
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  Similar Plan Group (Shared across Towers/Units)
                                </label>
                                <input
                                  type="text"
                                  value={cfg.floorPlanGroup || ''}
                                  onChange={(e) => {
                                    const next = [...draft.flatConfigs];
                                    next[i] = { ...cfg, floorPlanGroup: e.target.value };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  placeholder="e.g. Type A · 3 BHK 1890 (auto-grouped if blank)"
                                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  Unit Series / Stack Applicability
                                </label>
                                <input
                                  type="text"
                                  value={cfg.unitSeries || ''}
                                  onChange={(e) => {
                                    const next = [...draft.flatConfigs];
                                    next[i] = { ...cfg, unitSeries: e.target.value };
                                    setDraft({ ...draft, flatConfigs: next });
                                  }}
                                  placeholder="e.g. Series 01, 04 · Tower A & B"
                                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* SECTION 4: COST SHEET & PAYMENT PLANS */}
                {editorSection === 'cost_sheet' && (
                  <div className="space-y-6">
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-display text-sm font-semibold text-slate-950">
                            Project Payment Plan Options
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Select all payment plans available at the project level. Unit-specific Builder, Investor, Landlord, and Resale overrides can be managed in Units & Seller Plans after saving.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              paymentPlans: [...PAYMENT_PLAN_OPTIONS],
                            }))
                          }
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Select All 7 Plans
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {PAYMENT_PLAN_OPTIONS.map((plan) => {
                          const selectedPlans = sanitizePaymentPlansList(
                            draft.paymentPlans,
                            ['Flexible']
                          );
                          const active = selectedPlans.includes(plan);
                          return (
                            <button
                              key={plan}
                              type="button"
                              onClick={() => {
                                const exists = selectedPlans.includes(plan);
                                if (exists && selectedPlans.length === 1) return;
                                const next: PaymentPlanOption[] = exists
                                  ? selectedPlans.filter((p) => p !== plan)
                                  : [...selectedPlans, plan];
                                setDraft((prev) => ({ ...prev, paymentPlans: next }));
                              }}
                              className={`p-2.5 rounded-lg border text-left transition-colors ${
                                active
                                  ? 'bg-teal-700 border-teal-700 text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div className="text-xs font-semibold">{plan}</div>
                              <div
                                className={`text-[10px] mt-0.5 truncate ${
                                  active ? 'text-teal-100' : 'text-slate-500'
                                }`}
                              >
                                {PAYMENT_PLAN_DETAILS[plan].shortLabel}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {(
                        [
                          ['baseRatePerSqFt', 'Base Rate per Sq.Ft.'],
                          ['floorRiseCharge', 'Floor Rise Charge'],
                          ['plcNotes', 'Preferential Location (PLC / Facing / Corner)'],
                          ['carParkingFee', 'Car Parking Fee'],
                          ['clubhouseFee', 'Clubhouse Charges Fee'],
                          ['amenitiesFee', 'Amenities Fee (Optional)'],
                          ['infraFee', 'Infrastructure Fee (Optional)'],
                          ['gstNotes', 'GST / Taxes'],
                          ['stampDutyNotes', 'Stamp Duty & Registration'],
                          ['otherCharges', 'Other / Corpus Charges'],
                        ] as const
                      ).map(([key, label]) => (
                        <div key={key}>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {label}
                          </label>
                          <input
                            type="text"
                            value={(draft.costSheet[key] as string | undefined) || ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                costSheet: { ...draft.costSheet, [key]: e.target.value },
                              })
                            }
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                        </div>
                      ))}
                    </div>

                    {/* Builder Payment-Plan Pricing Variations */}
                    {(() => {
                      const activeBuilderPlans = sanitizePaymentPlansList(draft.paymentPlans, [
                        'Flexible',
                      ]);
                      const activePlanKey = activeBuilderPlans.includes(selectedBuilderPlanTab)
                        ? selectedBuilderPlanTab
                        : activeBuilderPlans[0];
                      const activePlanProfile =
                        draft.costSheet.builderPlanPricing?.[activePlanKey] || {};

                      const updateBuilderPlanProfile = (
                        updater: (
                          prev: PlanComponentPricingProfile
                        ) => PlanComponentPricingProfile
                      ) => {
                        setDraft((prev) => {
                          const currentMap = prev.costSheet.builderPlanPricing || {};
                          const currentProfile = currentMap[activePlanKey] || {};
                          const nextProfile = updater(currentProfile);
                          const nextMap = pruneBuilderPlanPricingMap({
                            ...currentMap,
                            [activePlanKey]: nextProfile,
                          });
                          return {
                            ...prev,
                            costSheet: {
                              ...prev.costSheet,
                              builderPlanPricing: nextMap,
                            },
                          };
                        });
                      };

                      const overridePlanCount = Object.keys(
                        draft.costSheet.builderPlanPricing || {}
                      ).length;

                      return (
                        <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
                          <button
                            type="button"
                            onClick={() => setShowBuilderPlanPricing((prev) => !prev)}
                            className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-white hover:bg-slate-50 text-left transition-colors"
                          >
                            <div>
                              <h5 className="font-display text-xs font-semibold text-slate-950">
                                Builder Payment-Plan Pricing Variations (Per Plan)
                              </h5>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                Define Builder base rate changes, GST %, or included/excluded components for specific payment plans (e.g. OTP vs CLP).
                              </p>
                            </div>
                            <span className="text-xs font-mono-nums font-semibold text-teal-800 whitespace-nowrap shrink-0">
                              {showBuilderPlanPricing
                                ? 'Hide'
                                : overridePlanCount > 0
                                  ? `Configured (${overridePlanCount} plan${overridePlanCount > 1 ? 's' : ''})`
                                  : 'Configure'}
                            </span>
                          </button>

                          {showBuilderPlanPricing && (
                            <div className="p-4 border-t border-slate-200 space-y-4">
                              <div className="flex flex-wrap gap-1.5">
                                {activeBuilderPlans.map((plan) => {
                                  const active = activePlanKey === plan;
                                  const hasConfig = Boolean(
                                    draft.costSheet.builderPlanPricing?.[plan]
                                  );
                                  return (
                                    <button
                                      key={plan}
                                      type="button"
                                      onClick={() => setSelectedBuilderPlanTab(plan)}
                                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                                        active
                                          ? 'bg-teal-700 border-teal-700 text-white'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {plan}
                                      {hasConfig ? ' *' : ''}
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                    {activePlanKey} Base Rate (₹/sq.ft.)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={activePlanProfile.baseRatePerSqFt ?? ''}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      updateBuilderPlanProfile((prev) => ({
                                        ...prev,
                                        baseRatePerSqFt:
                                          raw === '' ? undefined : Math.max(0, Number(raw) || 0),
                                      }));
                                    }}
                                    placeholder="Inherit Builder Cost Sheet"
                                    className="w-full h-9 px-3 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                    {activePlanKey} GST Override (%)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={30}
                                    step="0.5"
                                    value={activePlanProfile.gstPct ?? ''}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      updateBuilderPlanProfile((prev) => ({
                                        ...prev,
                                        gstPct:
                                          raw === ''
                                            ? undefined
                                            : Math.max(0, Math.min(30, Number(raw) || 0)),
                                      }));
                                    }}
                                    placeholder="Default (e.g. 5%)"
                                    className="w-full h-9 px-3 text-xs font-mono-nums bg-white border border-slate-200 rounded-lg"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                {BUILDER_COMPONENT_FIELDS.map((field) => {
                                  const currentOv = activePlanProfile[field.key];
                                  const modeVal: '' | CostComponentInclusionMode =
                                    currentOv?.mode || '';
                                  return (
                                    <div
                                      key={field.key}
                                      className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-medium text-slate-800">
                                          {field.label}
                                        </span>
                                        <select
                                          aria-label={`${activePlanKey} ${field.label} mode`}
                                          value={modeVal}
                                          onChange={(e) => {
                                            const nextMode = e.target.value as
                                              | ''
                                              | CostComponentInclusionMode;
                                            updateBuilderPlanProfile((prev) => {
                                              const next = { ...prev };
                                              if (!nextMode) {
                                                delete next[field.key];
                                                return next;
                                              }
                                              if (nextMode === 'charge') {
                                                next[field.key] = {
                                                  mode: 'charge',
                                                  amount: prev[field.key]?.amount ?? 0,
                                                  unit:
                                                    prev[field.key]?.unit ??
                                                    field.defaultUnit ??
                                                    'fixed',
                                                  ...(field.supportsThreshold
                                                    ? {
                                                        thresholdFloor:
                                                          prev[field.key]?.thresholdFloor ?? 5,
                                                      }
                                                    : {}),
                                                };
                                              } else {
                                                next[field.key] = { mode: nextMode };
                                              }
                                              return next;
                                            });
                                          }}
                                          className="h-7 px-2 text-xs border border-slate-200 rounded bg-white text-slate-800"
                                        >
                                          <option value="">Project Default</option>
                                          <option value="charge">Custom Charge</option>
                                          <option value="included">Included (₹0)</option>
                                          <option value="excluded">Not Included (₹0)</option>
                                        </select>
                                      </div>

                                      {modeVal === 'charge' && (
                                        <div className="grid grid-cols-12 gap-1.5">
                                          <input
                                            type="number"
                                            min={0}
                                            step={currentOv?.unit === 'percent_of_base' ? '0.1' : '1'}
                                            aria-label={`${activePlanKey} ${field.label} amount`}
                                            value={currentOv?.amount ?? 0}
                                            onChange={(e) => {
                                              const val = Math.max(0, Number(e.target.value) || 0);
                                              updateBuilderPlanProfile((prev) => ({
                                                ...prev,
                                                [field.key]: {
                                                  ...(prev[field.key] || { mode: 'charge' }),
                                                  mode: 'charge',
                                                  amount: val,
                                                },
                                              }));
                                            }}
                                            placeholder="Amount"
                                            className="col-span-5 h-7 px-2 text-xs font-mono-nums border border-slate-200 rounded"
                                          />
                                          <select
                                            aria-label={`${activePlanKey} ${field.label} unit`}
                                            value={currentOv?.unit || field.defaultUnit || 'fixed'}
                                            onChange={(e) => {
                                              const unitVal = e.target
                                                .value as CostComponentPricingUnit;
                                              updateBuilderPlanProfile((prev) => ({
                                                ...prev,
                                                [field.key]: {
                                                  ...(prev[field.key] || { mode: 'charge' }),
                                                  mode: 'charge',
                                                  unit: unitVal,
                                                },
                                              }));
                                            }}
                                            className="col-span-4 h-7 px-1.5 text-xs border border-slate-200 rounded bg-white text-slate-800"
                                          >
                                            <option value="fixed">Fixed (₹)</option>
                                            <option value="per_area">Per Sq.Ft.</option>
                                            <option value="percent_of_base">% of Base</option>
                                          </select>
                                          {field.supportsThreshold && (
                                            <input
                                              type="number"
                                              min={0}
                                              max={100}
                                              aria-label={`${activePlanKey} floor rise starts from floor`}
                                              value={currentOv?.thresholdFloor ?? 5}
                                              onChange={(e) => {
                                                const thr = Math.max(
                                                  0,
                                                  Math.min(100, Number(e.target.value) || 0)
                                                );
                                                updateBuilderPlanProfile((prev) => ({
                                                  ...prev,
                                                  floorRise: {
                                                    ...(prev.floorRise || { mode: 'charge' }),
                                                    mode: 'charge',
                                                    thresholdFloor: thr,
                                                  },
                                                }));
                                              }}
                                              placeholder="Flr ≥"
                                              title="Charge starts above floor"
                                              className="col-span-3 h-7 px-1.5 text-xs font-mono-nums border border-slate-200 rounded"
                                            />
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* SECTION 5: LOCATION HIGHLIGHTS & AMENITIES */}
                {editorSection === 'highlights' && (
                  <div className="space-y-6">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-display text-sm font-semibold text-slate-950">
                          Location Highlights
                        </h4>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              locationHighlights: [
                                ...draft.locationHighlights,
                                {
                                  category: 'Transit',
                                  name: 'Metro Station',
                                  distance: '1.5 km',
                                  travelTime: '5 mins',
                                },
                              ],
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg hover:bg-teal-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Highlight
                        </button>
                      </div>
                      <div className="space-y-2">
                        {draft.locationHighlights.map((h, i) => (
                          <div
                            key={i}
                            className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 border border-slate-200 rounded-lg"
                          >
                            <input
                              type="text"
                              value={h.category}
                              onChange={(e) => {
                                const next = [...draft.locationHighlights];
                                next[i] = { ...h, category: e.target.value };
                                setDraft({ ...draft, locationHighlights: next });
                              }}
                              placeholder="Category"
                              className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                            />
                            <input
                              type="text"
                              value={h.name}
                              onChange={(e) => {
                                const next = [...draft.locationHighlights];
                                next[i] = { ...h, name: e.target.value };
                                setDraft({ ...draft, locationHighlights: next });
                              }}
                              placeholder="Landmark Name"
                              className="h-8 px-2.5 text-xs border border-slate-200 rounded sm:col-span-2"
                            />
                            <input
                              type="text"
                              value={h.distance}
                              onChange={(e) => {
                                const next = [...draft.locationHighlights];
                                next[i] = { ...h, distance: e.target.value };
                                setDraft({ ...draft, locationHighlights: next });
                              }}
                              placeholder="Distance"
                              className="h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded"
                            />
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={h.travelTime}
                                onChange={(e) => {
                                  const next = [...draft.locationHighlights];
                                  next[i] = { ...h, travelTime: e.target.value };
                                  setDraft({ ...draft, locationHighlights: next });
                                }}
                                placeholder="Time"
                                className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    locationHighlights: draft.locationHighlights.filter(
                                      (_, idx) => idx !== i
                                    ),
                                  })
                                }
                                className="text-xs text-red-600 px-1.5"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-100 items-start">
                      {/* Column 1: Categorized Amenities (Case-by-Case) */}
                      <div className="lg:col-span-6 space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                        <div>
                          <h4 className="font-display text-sm font-semibold text-slate-950">
                            Categorized Amenities (Case-by-Case)
                          </h4>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Leave any category blank if this project does not have it; only populated categories display on the property page.
                          </p>
                        </div>

                        {(() => {
                          const resolvedGroups = resolveCategorizedAmenities({
                            amenities: draft.amenities,
                            categorizedAmenities: draft.categorizedAmenities,
                          });
                          const bucketValue = (key: AmenityCategoryKey): string[] => {
                            if (draft.categorizedAmenities) {
                              return draft.categorizedAmenities[key] || [];
                            }
                            return (
                              resolvedGroups.find((g) => g.meta.key === key)?.items || []
                            );
                          };

                          const updateCategoryBucket = (
                            key: AmenityCategoryKey,
                            rawInput: string
                          ) => {
                            const items = rawInput
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const nextCategorized: CategorizedAmenities = {};
                            for (const meta of AMENITY_CATEGORY_META) {
                              const vals =
                                meta.key === key ? items : bucketValue(meta.key);
                              if (vals.length > 0) {
                                nextCategorized[meta.key] = vals;
                              }
                            }
                            const cleanCat =
                              sanitizeCategorizedAmenities(nextCategorized);
                            const mergedFlat =
                              mergeCategorizedIntoFlatAmenities(cleanCat);
                            setDraft({
                              ...draft,
                              categorizedAmenities: cleanCat,
                              amenities: mergedFlat,
                            });
                          };

                          return (
                            <div className="space-y-2.5">
                              {AMENITY_CATEGORY_META.map((meta) => (
                                <div key={meta.key}>
                                  <label className="block text-xs font-medium text-slate-700 mb-1">
                                    {meta.label}{' '}
                                    <span className="text-[10px] font-normal text-slate-400">
                                      (comma-separated)
                                    </span>
                                  </label>
                                  <input
                                    type="text"
                                    value={bucketValue(meta.key).join(', ')}
                                    onChange={(e) =>
                                      updateCategoryBucket(meta.key, e.target.value)
                                    }
                                    placeholder={meta.description}
                                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                                  />
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Column 2: Specifications (Separate Column) */}
                      <div className="lg:col-span-6 space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="font-display text-sm font-semibold text-slate-950">
                              Specifications (Separate Column)
                            </h4>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Structure, flooring, doors/windows, kitchen, sanitary, electrical &amp; lifts.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                specifications: [
                                  ...(draft.specifications || []),
                                  {
                                    category: 'Structure',
                                    details: '',
                                  },
                                ],
                              })
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg hover:bg-teal-100 whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Spec
                          </button>
                        </div>

                        {(draft.specifications || []).length === 0 ? (
                          <div className="p-4 rounded-lg border border-dashed border-slate-200 bg-white text-center text-xs text-slate-500">
                            No specifications captured yet. Upload a brochure or click &ldquo;Add Spec&rdquo; to enter structural and finishing details.
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                            {(draft.specifications || []).map((spec, idx) => (
                              <div
                                key={idx}
                                className="p-2.5 border border-slate-200 rounded-lg bg-white space-y-1.5"
                              >
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={spec.category}
                                    onChange={(e) => {
                                      const next = [...(draft.specifications || [])];
                                      next[idx] = { ...spec, category: e.target.value };
                                      setDraft({ ...draft, specifications: next });
                                    }}
                                    placeholder="Category (e.g. Structure, Flooring, Electrical)"
                                    className="flex-1 h-8 px-2.5 text-xs font-medium border border-slate-200 rounded"
                                  />
                                  <button
                                    type="button"
                                    aria-label="Remove specification"
                                    onClick={() =>
                                      setDraft({
                                        ...draft,
                                        specifications: (draft.specifications || []).filter(
                                          (_, i) => i !== idx
                                        ),
                                      })
                                    }
                                    className="text-xs text-red-600 px-2 py-1 hover:bg-red-50 rounded"
                                  >
                                    ×
                                  </button>
                                </div>
                                <textarea
                                  rows={2}
                                  value={spec.details}
                                  onChange={(e) => {
                                    const next = [...(draft.specifications || [])];
                                    next[idx] = { ...spec, details: e.target.value };
                                    setDraft({ ...draft, specifications: next });
                                  }}
                                  placeholder="Brochure specification details..."
                                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded resize-y"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {editorSection === 'pros_faqs' && (
                  <AdminProsConsFaqEditor draft={draft} onChange={setDraft} />
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: GOOGLE DRIVE FOLDERS & SHEETS MASS UPLOAD */}
      {activeTab === 'mass_upload' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-950 flex items-center gap-2">
                  {massUploadMode === 'drive' ? (
                    <FolderOpen className="w-5 h-5 text-teal-700" />
                  ) : (
                    <Table className="w-5 h-5 text-teal-700" />
                  )}
                  {massUploadMode === 'drive'
                    ? 'Google Drive Folder Mass Upload'
                    : 'Google Sheets Mass Property Upload'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {massUploadMode === 'drive'
                    ? 'Paste a Google Drive folder link containing project subfolders (with brochures, floor plans, elevations, and cost sheets) to ingest and publish all projects in bulk.'
                    : 'Import Apartments, Villa Projects, and Open Plot layouts in bulk from a Google Sheet—including linked Brochures, Cost Sheets, and Google Map links.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setMassUploadMode('drive');
                      setMassUploadError(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      massUploadMode === 'drive'
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Google Drive Folders
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMassUploadMode('sheets');
                      setMassUploadError(null);
                      if (workspaceAccessToken && driveSpreadsheets.length === 0) {
                        void handleLoadDriveSheets(workspaceAccessToken);
                      }
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      massUploadMode === 'sheets'
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Google Sheets Batch
                  </button>
                </div>

                {massUploadMode === 'sheets' && (
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Sample CSV Template
                  </button>
                )}
              </div>
            </div>

            {massUploadError && (
              <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{massUploadError}</span>
                </div>
                {!workspaceAccessToken && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={connectingWorkspace}
                      onClick={() => void handleConnectWorkspaceDirect()}
                      className="px-3 py-1.5 rounded-md bg-white border border-red-300 text-red-900 hover:bg-red-100 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      Retry Direct Google Auth
                    </button>
                    {typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-red-800 text-white hover:bg-red-900 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open App in New Tab
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {!workspaceAccessToken ? (
              <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-950">
                    Authorize Google Drive & Sheets (Read-Only)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Grant read-only access so Sirinava Studio can scan your Google Drive project folders, download brochures, floor plans, and cost sheets, or read spreadsheets.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={connectingWorkspace}
                  onClick={() => void handleConnectWorkspace()}
                  className="inline-flex items-center justify-center gap-2.5 h-10 px-4 bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 text-xs font-medium rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                >
                  {connectingWorkspace ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.02 21.17 7.19 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.89 0 10.4c0 1.51.37 2.95 1.01 4.23l4.01-3.14z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.83c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.29 0 12 0 7.19 0 3.02 2.83 1.01 6.86l4.01 3.14C6 7.02 8.75 4.83 12 4.83z"
                      />
                    </svg>
                  )}
                  Connect Google Drive & Sheets
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-teal-900">
                    <CheckCircle2 className="w-4 h-4 text-teal-700" />
                    Google Drive & Sheets connected for this session
                  </span>
                  <div className="flex items-center gap-2">
                    {massUploadMode === 'sheets' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleLoadDriveSheets()}
                          disabled={loadingDriveSheets}
                          className="inline-flex items-center gap-1 text-teal-800 hover:underline font-medium"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${loadingDriveSheets ? 'animate-spin' : ''}`}
                          />
                          Refresh Drive List
                        </button>
                        <span className="text-teal-300">|</span>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleConnectWorkspace()}
                      className="text-slate-600 hover:text-slate-900 font-medium"
                    >
                      Switch Account / Reconnect
                    </button>
                  </div>
                </div>

                {/* MODE A: GOOGLE DRIVE FOLDER SCANNER */}
                {massUploadMode === 'drive' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                      <div className="lg:col-span-8">
                        <label
                          htmlFor="drive-folder-url-input"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Google Drive Master Folder Link or Folder ID
                        </label>
                        <input
                          id="drive-folder-url-input"
                          type="text"
                          value={driveFolderInput}
                          onChange={(e) => setDriveFolderInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && driveFolderInput.trim()) {
                              e.preventDefault();
                              void handleScanDriveFolder();
                            }
                          }}
                          placeholder="https://drive.google.com/drive/folders/1-F4Bv6KOWA_HFH14bY9Z6Kh6znlgdCqq"
                          className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                        />
                      </div>
                      <div className="lg:col-span-4 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={scanningDriveFolder || driveBatchImporting || !driveFolderInput.trim()}
                          onClick={() => void handleScanDriveFolder()}
                          className="h-10 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 flex-1 lg:flex-initial"
                        >
                          {scanningDriveFolder ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Scanning Folder...
                            </>
                          ) : (
                            <>
                              <FolderOpen className="w-3.5 h-3.5" />
                              Scan Project Folders
                            </>
                          )}
                        </button>
                        {driveScanResult && (
                          <button
                            type="button"
                            disabled={scanningDriveFolder || driveBatchImporting}
                            onClick={() =>
                              void handleScanDriveFolder(driveScanResult.rootFolderId)
                            }
                            className="h-10 px-3 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${scanningDriveFolder ? 'animate-spin' : ''}`}
                            />
                            Rescan
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                        <div className="md:col-span-4">
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Default Unit Owner / Quota (for Sheet Rows)
                          </label>
                          <select
                            value={driveDefaultSellerType}
                            onChange={(e) =>
                              setDriveDefaultSellerType(
                                e.target.value as 'auto' | UnitSellerCategory
                              )
                            }
                            className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                          >
                            <option value="auto">
                              Auto-detect (Builder / Landlord / Investor)
                            </option>
                            {UNIT_SELLER_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-8">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-medium text-slate-700">
                              Payment Plans to Include (Merged with Sheet &amp; Brochure)
                            </span>
                            {driveDefaultPaymentPlans.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setDriveDefaultPaymentPlans([])}
                                className="text-[11px] text-teal-700 hover:underline"
                              >
                                Clear selection
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {PAYMENT_PLAN_OPTIONS.map((plan) => {
                              const active = driveDefaultPaymentPlans.includes(plan);
                              return (
                                <button
                                  key={plan}
                                  type="button"
                                  onClick={() =>
                                    setDriveDefaultPaymentPlans((prev) =>
                                      prev.includes(plan)
                                        ? prev.filter((p) => p !== plan)
                                        : [...prev, plan]
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                                    active
                                      ? 'bg-teal-700 border-teal-700 text-white'
                                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                                  }`}
                                >
                                  {plan}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={driveMergeExisting}
                            onChange={(e) => setDriveMergeExisting(e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-teal-700"
                          />
                          <span>
                            Merge Landlord / Investor sheets &amp; plans into matching existing project (preserves brochure elevations if folder has sheets only)
                          </span>
                        </label>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Each subfolder inside the Drive link is processed as a project or Landlord/Investor unit sheet batch—capturing sheet-mentioned prices, unit-level payment plans (OTP, 50:50, 20:80, etc.), and cropping the brochure Master Elevation to 16:10 for Explore cards.
                    </p>

                    {driveScanResult && driveScanResult.projects.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-end justify-between gap-4">
                        <div className="space-y-0.5">
                          <p className="text-[11px] text-slate-500">Scanned Drive Root</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                            <a
                              href={driveScanResult.rootFolderUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-slate-950 hover:text-teal-700 inline-flex items-center gap-1"
                            >
                              {driveScanResult.rootFolderName}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-nums">
                              {driveScanResult.projects.length}{' '}
                              {driveScanResult.projects.length === 1 ? 'Project' : 'Projects'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-nums">
                              {driveScanResult.projects.reduce(
                                (sum, p) => sum + p.brochures.length,
                                0
                              )}{' '}
                              Brochures
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-nums">
                              {driveScanResult.projects.reduce(
                                (sum, p) => sum + p.floorPlans.length,
                                0
                              )}{' '}
                              Floor Plans
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-nums">
                              {driveScanResult.projects.reduce(
                                (sum, p) => sum + p.costSheets.length,
                                0
                              )}{' '}
                              Cost Sheets
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-nums">
                              {driveScanResult.projects.reduce(
                                (sum, p) => sum + p.landlordUnitFiles.length,
                                0
                              )}{' '}
                              Landlord Units
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Target Visibility
                            </label>
                            <select
                              value={massPublishStatus}
                              onChange={(e) =>
                                setMassPublishStatus(e.target.value as PublishStatus)
                              }
                              className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                            >
                              <option value="published">Publish Immediately</option>
                              <option value="draft">Save as Draft</option>
                            </select>
                          </div>
                          <button
                            type="button"
                            disabled={
                              driveBatchImporting ||
                              selectedDriveFolderIds.length === 0 ||
                              Boolean(loadingSingleDriveId)
                            }
                            onClick={() => void handleBatchImportDriveProjects()}
                            className="h-9 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0 mt-4 sm:mt-0"
                          >
                            {driveBatchImporting ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Importing {driveBatchProgress.current} of{' '}
                                {driveBatchProgress.total}...
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                Import Selected ({selectedDriveFolderIds.length})
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* MODE B: DRIVE SPREADSHEET PICKER OR SHEET URL INPUT */}
                {massUploadMode === 'sheets' && (
                  <>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Select Spreadsheet from Google Drive
                        </label>
                        <select
                          value={activeSpreadsheetId}
                          onChange={(e) => {
                            const chosenId = e.target.value;
                            if (chosenId) {
                              setSheetUrlInput(chosenId);
                              void handleLoadSheetTabs(chosenId);
                            }
                          }}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                        >
                          <option value="">
                            {loadingDriveSheets
                              ? 'Loading spreadsheets from Drive...'
                              : driveSpreadsheets.length > 0
                                ? `Choose from ${driveSpreadsheets.length} Drive spreadsheets`
                                : 'No spreadsheets loaded yet — paste URL on right'}
                          </option>
                          {driveSpreadsheets.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="lg:col-span-7">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Or Paste Google Sheet URL / Spreadsheet ID
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={sheetUrlInput}
                            onChange={(e) => setSheetUrlInput(e.target.value)}
                            placeholder="https://docs.google.com/spreadsheets/d/..."
                            className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={loadingTabs || !sheetUrlInput.trim()}
                            onClick={() => void handleLoadSheetTabs(sheetUrlInput)}
                            className="h-9 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            {loadingTabs && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Load Sheet
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Dynamic Sheet Tab Selector */}
                    {sheetTabs.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-end justify-between gap-4">
                        <div className="flex flex-wrap items-end gap-3">
                          <div>
                            <p className="text-[11px] text-slate-500">Loaded Workbook</p>
                            <p className="text-xs font-semibold text-slate-900">
                              {spreadsheetTitle}
                            </p>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Worksheet Tab
                            </label>
                            <select
                              value={selectedTabTitle}
                              onChange={(e) => {
                                const tab = e.target.value;
                                setSelectedTabTitle(tab);
                                void handleLoadRowsForTab(activeSpreadsheetId, tab);
                              }}
                              className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white min-w-[200px]"
                            >
                              {sheetTabs.map((t) => (
                                <option key={t.sheetId} value={t.title}>
                                  {t.title}
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="button"
                            disabled={loadingRows}
                            onClick={() =>
                              void handleLoadRowsForTab(activeSpreadsheetId, selectedTabTitle)
                            }
                            className="h-9 px-3 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${loadingRows ? 'animate-spin' : ''}`}
                            />
                            Reload Rows
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Target Visibility
                            </label>
                            <select
                              value={massPublishStatus}
                              onChange={(e) =>
                                setMassPublishStatus(e.target.value as PublishStatus)
                              }
                              className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                            >
                              <option value="published">Publish Immediately</option>
                              <option value="draft">Save as Draft</option>
                            </select>
                          </div>
                          <button
                            type="button"
                            disabled={batchImporting || selectedRowNums.length === 0}
                            onClick={() => void handleBatchImportRows()}
                            className="h-9 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0 mt-4 sm:mt-0"
                          >
                            {batchImporting ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Importing {batchProgress.current} of {batchProgress.total}...
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                Import Selected ({selectedRowNums.length})
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Drive Scanned Project Folders Table */}
          {massUploadMode === 'drive' &&
            driveScanResult &&
            driveScanResult.projects.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-900">
                    Discovered Project Folders ({driveScanResult.projects.length})
                  </span>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        driveScanResult.projects.length > 0 &&
                        selectedDriveFolderIds.length ===
                          driveScanResult.projects.length
                      }
                      disabled={driveBatchImporting}
                      onChange={(e) =>
                        setSelectedDriveFolderIds(
                          e.target.checked
                            ? driveScanResult.projects.map((p) => p.folderId)
                            : []
                        )
                      }
                      className="w-4 h-4 rounded border-slate-300 text-teal-700"
                    />
                    Select All Folders
                  </label>
                </div>

                {driveBatchImporting && driveBatchProgress.total > 0 && (
                  <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
                    <span className="text-xs text-slate-700 font-medium">
                      Batch processing project {driveBatchProgress.current} of{' '}
                      {driveBatchProgress.total}
                    </span>
                    <div className="w-48 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-700 transition-all"
                        style={{
                          width: `${Math.round(
                            (driveBatchProgress.current / driveBatchProgress.total) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 w-10">Pick</th>
                        <th className="py-2.5 px-4 font-medium">Project Folder</th>
                        <th className="py-2.5 px-4 font-medium">Brochures</th>
                        <th className="py-2.5 px-4 font-medium">Floor Plans</th>
                        <th className="py-2.5 px-4 font-medium">Layouts & Elevations</th>
                        <th className="py-2.5 px-4 font-medium">Cost Sheets</th>
                        <th className="py-2.5 px-4 font-medium">Landlord Units</th>
                        <th className="py-2.5 px-4 font-medium">Import Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {driveScanResult.projects.map((proj) => {
                        const state = driveImportStates[proj.folderId];
                        const isChecked = selectedDriveFolderIds.includes(
                          proj.folderId
                        );
                        const isExpanded = expandedDriveFolderId === proj.folderId;
                        const hasAssets =
                          proj.brochures.length +
                            proj.costSheets.length +
                            proj.landlordUnitFiles.length +
                            proj.floorPlans.length +
                            proj.layouts.length +
                            proj.elevations.length >
                          0;

                        return (
                          <React.Fragment key={proj.folderId}>
                            <tr className="hover:bg-slate-50/70">
                              <td className="py-3 px-4">
                                <input
                                  type="checkbox"
                                  aria-label={`Select project ${proj.folderName}`}
                                  checked={isChecked}
                                  disabled={driveBatchImporting || !hasAssets}
                                  onChange={(e) => {
                                    setSelectedDriveFolderIds((prev) =>
                                      e.target.checked
                                        ? [...prev, proj.folderId]
                                        : prev.filter((id) => id !== proj.folderId)
                                    );
                                  }}
                                  className="w-4 h-4 rounded border-slate-300 text-teal-700"
                                />
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDriveFolderId(
                                        isExpanded ? null : proj.folderId
                                      )
                                    }
                                    className="text-slate-400 hover:text-slate-700"
                                    aria-label={`Toggle file details for ${proj.folderName}`}
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-4 h-4" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4" />
                                    )}
                                  </button>
                                  <div>
                                    <div className="font-semibold text-slate-950">
                                      {proj.folderName}
                                    </div>
                                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                                      <span className="font-mono-nums">
                                        {proj.files.length} files
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono-nums">
                                        {(proj.totalSizeBytes / (1024 * 1024)).toFixed(
                                          1
                                        )}{' '}
                                        MB
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <a
                                        href={proj.folderUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-teal-700 hover:underline inline-flex items-center gap-0.5"
                                      >
                                        Open Drive
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                      <select
                                        aria-label={`Owner quota for ${proj.folderName}`}
                                        value={
                                          driveFolderSellerOverrides[proj.folderId] ??
                                          'auto'
                                        }
                                        disabled={driveBatchImporting}
                                        onChange={(e) =>
                                          setDriveFolderSellerOverrides((prev) => ({
                                            ...prev,
                                            [proj.folderId]: e.target.value as
                                              | 'auto'
                                              | UnitSellerCategory,
                                          }))
                                        }
                                        className="h-6 px-1.5 text-[10px] border border-slate-200 rounded bg-white text-slate-700"
                                      >
                                        <option value="auto">
                                          Quota: Inherit ({driveDefaultSellerType === 'auto' ? 'Auto' : driveDefaultSellerType})
                                        </option>
                                        {UNIT_SELLER_CATEGORIES.map((cat) => (
                                          <option key={cat} value={cat}>
                                            Quota: {cat}
                                          </option>
                                        ))}
                                      </select>

                                      {properties.length > 0 && (
                                        <select
                                          aria-label={`Attach ${proj.folderName} to project`}
                                          value={driveFolderTargetIds[proj.folderId] || ''}
                                          disabled={driveBatchImporting}
                                          onChange={(e) =>
                                            setDriveFolderTargetIds((prev) => ({
                                              ...prev,
                                              [proj.folderId]: e.target.value,
                                            }))
                                          }
                                          className="h-6 px-1.5 text-[10px] border border-slate-200 rounded bg-white text-slate-700 max-w-[180px]"
                                        >
                                          <option value="">
                                            Target: New / Auto-match
                                          </option>
                                          {properties.map((p) => (
                                            <option key={p.id} value={p.id}>
                                              Merge into: {p.title}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono-nums">
                                <span
                                  className={
                                    proj.brochures.length > 0
                                      ? 'text-slate-900 font-medium'
                                      : 'text-slate-400'
                                  }
                                >
                                  {proj.brochures.length}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono-nums">
                                <span
                                  className={
                                    proj.floorPlans.length > 0
                                      ? 'text-slate-900 font-medium'
                                      : 'text-slate-400'
                                  }
                                >
                                  {proj.floorPlans.length}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono-nums text-slate-700">
                                {proj.layouts.length + proj.elevations.length}
                              </td>
                              <td className="py-3 px-4 font-mono-nums">
                                <span
                                  className={
                                    proj.costSheets.length > 0
                                      ? 'text-slate-900 font-medium'
                                      : 'text-slate-400'
                                  }
                                >
                                  {proj.costSheets.length}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono-nums">
                                <span
                                  className={
                                    proj.landlordUnitFiles.length > 0
                                      ? 'text-teal-800 font-semibold'
                                      : 'text-slate-400'
                                  }
                                >
                                  {proj.landlordUnitFiles.length}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                {!state ? (
                                  <span className="text-slate-500">
                                    {hasAssets ? 'Ready' : 'No supported files'}
                                  </span>
                                ) : state.status === 'importing' ? (
                                  <span className="inline-flex items-center gap-1.5 text-teal-800 font-medium">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                    <span className="max-w-[220px] truncate">
                                      {state.message}
                                    </span>
                                  </span>
                                ) : state.status === 'done' ? (
                                  <span className="text-teal-800 font-semibold">
                                    {state.message}
                                  </span>
                                ) : (
                                  <span className="text-red-700 font-medium">
                                    {state.message}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  disabled={
                                    driveBatchImporting ||
                                    !hasAssets ||
                                    loadingSingleDriveId === proj.folderId
                                  }
                                  onClick={() =>
                                    void handleLoadDriveProjectToEditor(proj)
                                  }
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-md whitespace-nowrap"
                                >
                                  {loadingSingleDriveId === proj.folderId
                                    ? 'Loading...'
                                    : 'Review in Editor'}
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-slate-50/70">
                                <td colSpan={9} className="px-10 py-3">
                                  {proj.files.length === 0 ? (
                                    <p className="text-xs text-slate-500">
                                      No supported PDF, Office, spreadsheet, or image files detected inside this folder.
                                    </p>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <p className="text-[11px] font-semibold text-slate-700 mb-2">
                                        Detected Assets in "{proj.folderName}" — adjust classification if needed before importing
                                      </p>
                                      {proj.files.map((file) => (
                                        <div
                                          key={file.id}
                                          className="flex flex-wrap items-center justify-between gap-3 py-1.5 px-3 bg-white border border-slate-200 rounded-md text-[11px]"
                                        >
                                          <div className="min-w-0 flex-1">
                                            <span className="font-medium text-slate-900 truncate block">
                                              {file.relativePath}
                                            </span>
                                          </div>
                                          <div className="flex items-center gap-3 shrink-0">
                                            <span className="font-mono-nums text-slate-500">
                                              {file.sizeBytes > 0
                                                ? `${(file.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                                                : 'Google Doc'}
                                            </span>
                                            <select
                                              aria-label={`Classification for ${file.name}`}
                                              value={file.role}
                                              disabled={driveBatchImporting}
                                              onChange={(e) =>
                                                handleUpdateDriveFileRole(
                                                  proj.folderId,
                                                  file.id,
                                                  e.target.value as DriveAssetRole
                                                )
                                              }
                                              className="h-7 px-2 text-[11px] border border-slate-200 rounded bg-white text-slate-800"
                                            >
                                              <option value="brochure">Brochure</option>
                                              <option value="cost_sheet">Cost Sheet</option>
                                              <option value="landlord_units">Landlord Units</option>
                                              <option value="floor_plan">Floor Plan</option>
                                              <option value="layout">Master Layout</option>
                                              <option value="elevation">Elevation</option>
                                              <option value="other">Ignore / Other</option>
                                            </select>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          {/* Preview Rows Table (Google Sheets Mode) */}
          {massUploadMode === 'sheets' && sheetRows.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Parsed Spreadsheet Rows ({sheetRows.length})
                </span>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      sheetRows.length > 0 &&
                      selectedRowNums.length === sheetRows.length
                    }
                    onChange={(e) =>
                      setSelectedRowNums(
                        e.target.checked ? sheetRows.map((r) => r.rowNumber) : []
                      )
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700"
                  />
                  Select All Rows
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 w-10">Pick</th>
                      <th className="py-2.5 px-4 font-medium">Row</th>
                      <th className="py-2.5 px-4 font-medium">Property & Developer</th>
                      <th className="py-2.5 px-4 font-medium">Type & Location</th>
                      <th className="py-2.5 px-4 font-medium">Linked Assets</th>
                      <th className="py-2.5 px-4 font-medium">Import Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sheetRows.map((row) => {
                      const state = rowImportStates[row.rowNumber];
                      const isChecked = selectedRowNums.includes(row.rowNumber);
                      return (
                        <tr key={row.rowNumber} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <input
                              type="checkbox"
                              aria-label={`Select row ${row.rowNumber}`}
                              checked={isChecked}
                              disabled={batchImporting}
                              onChange={(e) => {
                                setSelectedRowNums((prev) =>
                                  e.target.checked
                                    ? [...prev, row.rowNumber]
                                    : prev.filter((n) => n !== row.rowNumber)
                                );
                              }}
                              className="w-4 h-4 rounded border-slate-300 text-teal-700"
                            />
                          </td>
                          <td className="py-3 px-4 font-mono-nums text-slate-500">
                            #{row.rowNumber}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-950">{row.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {row.developer || 'Developer'} · {row.priceDisplay || 'Price TBA'}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-800">
                              {row.propertyType || 'Auto-detect'}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                              {[row.locality, row.city].filter(Boolean).join(', ')}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span
                                className={
                                  row.googleMapsUrl
                                    ? 'text-teal-700 font-medium'
                                    : 'text-slate-400'
                                }
                              >
                                {row.googleMapsUrl ? 'Map Link ✓' : 'No Map Link'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  row.brochureUrl
                                    ? 'text-teal-700 font-medium'
                                    : 'text-slate-400'
                                }
                              >
                                {row.brochureUrl ? 'Brochure ✓' : 'No Brochure'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  row.costSheetUrl
                                    ? 'text-teal-700 font-medium'
                                    : 'text-slate-400'
                                }
                              >
                                {row.costSheetUrl ? 'Cost Sheet ✓' : 'No Cost Sheet'}
                              </span>
                            </div>
                            {row.googleMapsUrl && (
                              <a
                                href={row.googleMapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-teal-700 mt-0.5"
                              >
                                Verify Map Pin <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {!state ? (
                              <span className="text-slate-500">Ready</span>
                            ) : state.status === 'importing' ? (
                              <span className="inline-flex items-center gap-1.5 text-teal-800 font-medium">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                {state.message}
                              </span>
                            ) : state.status === 'done' ? (
                              <div className="space-y-0.5">
                                <span className="text-teal-800 font-semibold block">
                                  {state.message}
                                </span>
                                {state.warnings && state.warnings.length > 0 && (
                                  <span className="text-[11px] text-amber-700 block">
                                    {state.warnings.join(' | ')}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-red-700 font-medium">
                                {state.message}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PORTFOLIO MANAGEMENT TABLE */}
      {activeTab === 'portfolio' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                Posted Developments
              </h2>
              <p className="text-xs text-slate-500">
                Control publication state, update parsed specifications, or seed starter projects.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingProperties}
                onClick={() => void loadAdminProperties(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingProperties ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedPortfolio()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                {seeding ? 'Publishing Samples...' : 'Publish Sample Portfolio'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('upload')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Post Property
              </button>
            </div>
          </div>

          {loadingProperties && properties.length === 0 ? (
            <div className="p-12 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-teal-700 mx-auto mb-3" />
              <p className="text-xs font-medium text-slate-600">
                Loading developments from Firestore (up to {PROPERTIES_PAGE_SIZE} per page)...
              </p>
            </div>
          ) : properties.length === 0 && (portfolioError || isOffline) ? (
            <div className="p-12 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto mb-3" />
              <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
                {isOffline
                  ? 'Offline — Unable to Sync Portfolio'
                  : portfolioError?.kind === 'quota-exceeded'
                    ? 'Firestore Quota Exceeded'
                    : 'Unable to Load Portfolio from Firestore'}
              </h3>
              <p className="text-xs text-slate-600 max-w-lg mx-auto mb-5">
                {portfolioError?.message ||
                  'No local cached developments found while offline. Check your connection and retry.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadAdminProperties(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Loading Portfolio
                </button>
                {portfolioError?.kind === 'quota-exceeded' && portfolioError.upgradeUrl && (
                  <a
                    href={portfolioError.upgradeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-950 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Upgrade Firebase Plan
                  </a>
                )}
              </div>
            </div>
          ) : properties.length === 0 ? (
            <div className="p-12 text-center">
              <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <h3 className="font-display text-base font-semibold text-slate-900 mb-1">
                No Developments Posted Yet
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mb-5">
                Upload a Property Brochure and Cost Sheet in Document Ingestion, or publish the 3 architectural sample developments to populate the explorer and map.
              </p>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedPortfolio()}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {seeding ? 'Publishing...' : 'Publish Sample Portfolio'}
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-medium">Property</th>
                    <th className="py-3 px-4 font-medium">Builder Profile</th>
                    <th className="py-3 px-4 font-medium">Location</th>
                    <th className="py-3 px-4 font-medium">Price Range</th>
                    <th className="py-3 px-4 font-medium text-right">Sq.Ft.</th>
                    <th className="py-3 px-4 font-medium text-right">Scale</th>
                    <th className="py-3 px-4 font-medium">Visibility</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {properties.map((prop) => (
                    <tr key={prop.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void openQuickCoverModal(prop)}
                            title="Change Cover Image"
                            className="w-16 aspect-[16/10] rounded-md overflow-hidden border border-slate-200 bg-slate-100 shrink-0 hover:border-teal-700 transition-colors"
                          >
                            <img
                              src={prop.coverImage}
                              alt={prop.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-[center_35%]"
                            />
                          </button>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-950 truncate">{prop.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {prop.propertyType} · {prop.possessionStatus}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[260px]">
                        <div className="font-semibold text-slate-900 truncate">
                          {prop.developer}
                          {prop.builderExperienceYears ? (
                            <span className="ml-1.5 font-mono-nums font-medium text-teal-800">
                              · {prop.builderExperienceYears} yrs
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {(prop.builderLocations && prop.builderLocations.length > 0
                            ? prop.builderLocations.join(', ')
                            : prop.city)}
                          {prop.approvedBanks && prop.approvedBanks.length > 0
                            ? ` · ${prop.approvedBanks.length} Approved Banks`
                            : ''}
                        </div>
                        {prop.builderAbout && (
                          <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5 leading-snug">
                            {prop.builderAbout}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {prop.locality}, {prop.city}
                      </td>
                      <td className="py-3 px-4 font-mono-nums font-medium text-slate-900">
                        {prop.priceDisplay}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-nums text-slate-700">
                        {prop.minAreaSqFt.toLocaleString()}–{prop.maxAreaSqFt.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-nums text-slate-700">
                        {prop.propertyType === 'Villa'
                          ? `${prop.totalUnits} Villas`
                          : prop.propertyType === 'Plot'
                            ? `${prop.totalUnits} Plots`
                            : `${prop.totalTowers} Towers`}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Visibility for ${prop.title}`}
                          value={prop.publishStatus}
                          onChange={(e) => {
                            const nextStatus = e.target.value as PublishStatus;
                            void updatePropertyPublishStatus(prop.id, nextStatus).catch(
                              (err) => {
                                setParseError(
                                  formatFirestoreErrorMessage(
                                    err,
                                    `Failed to update visibility for "${prop.title}".`
                                  )
                                );
                              }
                            );
                          }}
                          className="h-8 px-2 text-xs border border-slate-200 rounded bg-white text-slate-800"
                        >
                          <option value="published">Published</option>
                          <option value="draft">Draft</option>
                          <option value="sold_out">Sold Out</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={togglingSiteId === prop.id}
                            onClick={async () => {
                              setTogglingSiteId(prop.id);
                              setParseError(null);
                              try {
                                const currentlyEnabled = Boolean(prop.microsite?.enabled);
                                await updatePropertyMicrositeConfig(
                                  prop.id,
                                  currentlyEnabled
                                    ? null
                                    : {
                                        enabled: true,
                                        theme: prop.microsite?.theme || 'obsidian_gold',
                                        headline: prop.microsite?.headline,
                                        subheadline: prop.microsite?.subheadline,
                                        ctaLabel:
                                          prop.microsite?.ctaLabel || 'Private Viewing',
                                        showGroupBuy: prop.microsite?.showGroupBuy ?? true,
                                        showMortgageSection:
                                          prop.microsite?.showMortgageSection ?? true,
                                      }
                                );
                              } catch (err) {
                                setParseError(
                                  formatFirestoreErrorMessage(
                                    err,
                                    `Failed to update microsite setting for "${prop.title}".`
                                  )
                                );
                              } finally {
                                setTogglingSiteId(null);
                              }
                            }}
                            title={
                              prop.microsite?.enabled
                                ? 'Disable standalone website for this project'
                                : 'Convert this project into a luxury standalone website'
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                              prop.microsite?.enabled
                                ? 'text-amber-900 bg-amber-50 border-amber-300 hover:bg-amber-100'
                                : 'text-slate-600 bg-white border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <Globe className="w-3 h-3" />
                            {togglingSiteId === prop.id
                              ? '...'
                              : prop.microsite?.enabled
                                ? 'Site Live'
                                : 'Enable Site'}
                          </button>
                          {prop.microsite?.enabled && onOpenMicrosite && (
                            <button
                              type="button"
                              onClick={() => onOpenMicrosite(prop)}
                              title="Open standalone luxury project website"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded"
                            >
                              <ExternalLink className="w-3 h-3" />
                              View
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setUnitManagerPropertyId(prop.id);
                              setActiveTab('unit_inventory');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                          >
                            <Layers className="w-3 h-3" />
                            Units
                          </button>
                          <button
                            type="button"
                            onClick={() => void openQuickCoverModal(prop)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100"
                          >
                            <ImageIcon className="w-3 h-3" />
                            Cover
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleEditExisting(prop)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-100"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          {confirmDeleteId === prop.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void deletePropertyWithMedia(prop.id)
                                  .then(() => {
                                    setSaveMessage(
                                      `Deleted "${prop.title}" (${prop.id}).`
                                    );
                                  })
                                  .catch((err) => {
                                    setParseError(
                                      formatFirestoreErrorMessage(
                                        err,
                                        `Failed to delete "${prop.title}".`
                                      )
                                    );
                                  });
                              }}
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(prop.id)}
                              className="px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded hover:bg-red-50"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(hasMoreProperties || properties.length > 0) && (
              <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-600">
                  Loaded {properties.length} {properties.length === 1 ? 'development' : 'developments'}
                  {usingCachedPortfolio ? ' (from local cache)' : ''}
                </span>
                {hasMoreProperties && (
                  <button
                    type="button"
                    disabled={loadingMoreProperties}
                    onClick={() => void handleLoadMoreAdminProperties()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-teal-800 bg-white border border-teal-300 hover:bg-teal-50 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {loadingMoreProperties && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    {loadingMoreProperties
                      ? 'Loading Next 20...'
                      : `Load More (${PROPERTIES_PAGE_SIZE} per request)`}
                  </button>
                )}
              </div>
            )}
            </>
          )}
        </div>
      )}

      {/* TAB 3B: UNIT INVENTORY & SELLER PAYMENT PLANS MANAGER */}
      {activeTab === 'unit_inventory' && (
        <AdminUnitManager
          properties={properties}
          initialPropertyId={unitManagerPropertyId}
          adminUid={user.uid}
          onBackToPortfolio={() => setActiveTab('portfolio')}
        />
      )}

      {/* TAB 4: COST SHEET STUDIO */}
      {activeTab === 'cost_sheet_studio' && (
        <AdminCostSheetStudio
          properties={properties}
          defaultPreparedBy={user.displayName || user.email || 'Sirinava Advisory Desk'}
          adminUid={user.uid}
        />
      )}

      {/* TAB 4: RERA VALIDATION */}
      {activeTab === 'rera_validation' && (
        <ReraValidationSection properties={properties} />
      )}

      {/* TAB 5: CRM LIVE FEED API */}
      {activeTab === 'crm_feed' && (
        <AdminCrmFeedPanel properties={properties} />
      )}

      {/* TAB 5B: VISITOR TRAFFIC & NAVIGATION ANALYTICS */}
      {activeTab === 'visitor_analytics' && (
        <AdminVisitorAnalytics properties={properties} />
      )}

      {/* TAB 6: SITE VISIT INQUIRIES */}
      {activeTab === 'inquiries' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-950">
              Prospective Buyer Inquiries
            </h2>
            <p className="text-xs text-slate-500">
              Track tour schedules and cost sheet requests submitted from property detail views.
            </p>
          </div>

          {inquiriesError && (
            <div className="mx-6 mt-4 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>{inquiriesError.message}</span>
              {inquiriesError.code && (
                <span className="font-mono-nums text-[10px] px-1.5 py-0.5 bg-amber-100 rounded">
                  {inquiriesError.code}
                </span>
              )}
            </div>
          )}

          {inquiries.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">
              {inquiriesError
                ? 'Unable to display inquiries while Firestore read error is active.'
                : 'No buyer inquiries recorded yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-medium">Property</th>
                    <th className="py-3 px-4 font-medium">Buyer</th>
                    <th className="py-3 px-4 font-medium">Contact</th>
                    <th className="py-3 px-4 font-medium">Preferred Unit</th>
                    <th className="py-3 px-4 font-medium">Notes</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inquiries.map((inq) => (
                    <tr key={inq.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-950">
                        {inq.propertyTitle}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-900 font-medium">{inq.userName}</div>
                        <div className="text-[11px] text-slate-500">{inq.userEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-mono-nums text-slate-700">
                        {inq.phone}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {inq.preferredConfig || 'General'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                        {inq.message || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Status for inquiry ${inq.id}`}
                          value={inq.status}
                          onChange={(e) => {
                            if (!inq.id) return;
                            const nextStatus = e.target.value as InquiryStatus;
                            void updateInquiryStatus(inq.id, nextStatus).catch(
                              (err) => {
                                setParseError(
                                  formatFirestoreErrorMessage(
                                    err,
                                    'Failed to update inquiry status.'
                                  )
                                );
                              }
                            );
                          }}
                          className="h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                        >
                          <option value="new">New</option>
                          <option value="contacted">Contacted</option>
                          <option value="scheduled">Scheduled</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL: SELECT ANY PROJECT IMAGE AS DRAFT COVER */}
      {showDraftCoverPicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-950">
                  Select Cover Image ({draftMedia.length} Project Images)
                </h3>
                <p className="text-xs text-slate-500">
                  Pick any Elevation, Master Layout, Park, or Floor Plan image—or upload a new image file.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close cover picker"
                onClick={() => setShowDraftCoverPicker(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `All (${draftMedia.length})`],
                    [
                      'elevation',
                      `Elevations (${draftMedia.filter((m) => m.category === 'elevation').length})`,
                    ],
                    [
                      'layout',
                      `Layouts & Maps (${draftMedia.filter((m) => m.category === 'layout').length})`,
                    ],
                    [
                      'floor_plan',
                      `Floor Plans (${draftMedia.filter((m) => m.category === 'floor_plan').length})`,
                    ],
                  ] as const
                ).map(([cat, label]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDraftCoverFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      draftCoverFilter === cat
                        ? 'bg-teal-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload New Cover Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    setShowDraftCoverPicker(false);
                    void handleUploadDraftCover(e);
                  }}
                  className="hidden"
                />
              </label>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {draftMedia
                .filter((m) => draftCoverFilter === 'all' || m.category === draftCoverFilter)
                .map((m) => {
                  const isActive = draft.coverImage === m.imageUrl;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void handleSelectMediaAsDraftCover(m)}
                      className={`text-left rounded-xl overflow-hidden border transition-all group ${
                        isActive
                          ? 'border-teal-700 ring-2 ring-teal-700/20'
                          : 'border-slate-200 hover:border-teal-600'
                      }`}
                    >
                      <div className="aspect-[16/10] bg-slate-100 relative overflow-hidden">
                        <img
                          src={m.imageUrl}
                          alt={m.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-[center_35%] group-hover:scale-[1.02] transition-transform"
                        />
                        {isActive && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-teal-700 text-white rounded">
                            Current Cover
                          </span>
                        )}
                      </div>
                      <div className="p-2.5 bg-white flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 truncate">
                            {m.title}
                          </p>
                          <p className="text-[10px] text-slate-500 capitalize">
                            {m.floorLevel || m.category.replace('_', ' ')}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold text-teal-800 shrink-0">
                          {isActive ? 'Selected' : 'Use'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              {draftMedia.filter(
                (m) => draftCoverFilter === 'all' || m.category === draftCoverFilter
              ).length === 0 && (
                <div className="sm:col-span-2 lg:col-span-3 py-12 text-center text-xs text-slate-500">
                  No images in this category yet. Upload a custom Cover Image above or switch filter tabs.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PORTFOLIO QUICK COVER IMAGE MANAGER (CHANGE ANYTIME IN FUTURE) */}
      {coverModalProp && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-950">
                  Change Cover Image · {coverModalProp.title}
                </h3>
                <p className="text-xs text-slate-500">
                  Select any existing project image or upload a new image. Updates live on Explore and Project Detail pages immediately.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close quick cover manager"
                onClick={() => setCoverModalProp(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Live 16:10 Preview + Upload Controls */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="md:col-span-6 aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100 relative">
                  {coverModalSelectedUrl ? (
                    <img
                      src={coverModalSelectedUrl}
                      alt={`${coverModalProp.title} cover preview`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-[center_35%]"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                      No cover selected
                    </div>
                  )}
                  <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-slate-950/75 text-white rounded">
                    16:10 Explore Preview
                  </span>
                </div>

                <div className="md:col-span-6 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Upload a New Cover Image
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Wide residential towers elevation is ideal for apartments; crisp Villa exterior for villas.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={coverModalFitLandscape}
                      onChange={(e) => setCoverModalFitLandscape(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    Auto-fit uploaded image to 16:10 landscape framing
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer">
                      {fittingQuickCover ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {fittingQuickCover ? 'Processing...' : 'Upload Image File'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleUploadQuickCoverFile(e)}
                        className="hidden"
                      />
                    </label>

                    {coverModalSelectedUrl?.startsWith('data:image/') && (
                      <button
                        type="button"
                        disabled={fittingQuickCover}
                        onClick={() => void handleFitQuickCoverSelection()}
                        className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg disabled:opacity-50"
                      >
                        Fit 16:10 Crop
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Stored Project Images Picker */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900">
                    Choose from Uploaded Project Images ({coverModalMedia.length})
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['all', 'All'],
                        ['elevation', 'Elevations'],
                        ['layout', 'Layouts & Maps'],
                        ['floor_plan', 'Floor Plans'],
                      ] as const
                    ).map(([cat, label]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCoverModalFilter(cat)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                          coverModalFilter === cat
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {quickCoverError && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    {quickCoverError}
                  </div>
                )}

                {loadingCoverModalMedia ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                    Loading project images...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {coverModalMedia
                      .filter(
                        (m) =>
                          coverModalFilter === 'all' || m.category === coverModalFilter
                      )
                      .map((m) => {
                        const isSelected = coverModalSelectedUrl === m.imageUrl;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setCoverModalSelectedUrl(m.imageUrl);
                              setCoverModalUploadedTitle('');
                            }}
                            className={`text-left rounded-xl overflow-hidden border transition-all ${
                              isSelected
                                ? 'border-teal-700 ring-2 ring-teal-700/20'
                                : 'border-slate-200 hover:border-teal-600'
                            }`}
                          >
                            <div className="aspect-[16/10] bg-slate-100 relative">
                              <img
                                src={m.imageUrl}
                                alt={m.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover object-[center_35%]"
                              />
                              {isSelected && (
                                <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-teal-700 text-white rounded">
                                  Selected
                                </span>
                              )}
                            </div>
                            <div className="p-2 bg-white">
                              <p className="text-xs font-medium text-slate-900 truncate">
                                {m.title}
                              </p>
                              <p className="text-[10px] text-slate-500 capitalize">
                                {m.floorLevel || m.category.replace('_', ' ')}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    {coverModalMedia.filter(
                      (m) =>
                        coverModalFilter === 'all' || m.category === coverModalFilter
                    ).length === 0 && (
                      <div className="sm:col-span-2 lg:col-span-3 py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                        No stored images in this category. Upload an image file above to use as cover.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCoverModalProp(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingCoverModal || !coverModalSelectedUrl}
                onClick={() => void handleSaveQuickCover()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                {savingCoverModal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {savingCoverModal ? 'Saving Cover...' : 'Save Cover Image'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
