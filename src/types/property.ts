export type PropertyType = 'Apartment' | 'Villa' | 'Penthouse' | 'Plot' | 'Mixed-Use';
export type PossessionStatus = 'Ready to Move' | 'Under Construction' | 'New Launch';
export type PublishStatus = 'published' | 'draft' | 'sold_out';
export type MediaCategory = 'elevation' | 'layout' | 'floor_plan';
export type InquiryStatus = 'new' | 'contacted' | 'scheduled';
export type UnitAvailabilityStatus = 'available' | 'reserved' | 'sold';
export type ListingType = 'new_development' | 'resale' | 'rental';

export interface RentalDetails {
  monthlyRent?: number;
  securityDeposit?: number;
  furnishedStatus?: 'Unfurnished' | 'Semi-Furnished' | 'Fully Furnished';
  availableFrom?: string;
  maintenanceIncluded?: boolean;
}

export const PAYMENT_PLAN_OPTIONS = [
  'OTP',
  '50:50',
  '20:80',
  '10:80:10',
  'No Pre-EMI',
  '1% Monthly',
  'Flexible',
  'Group Buy',
] as const;

export type PaymentPlanOption = (typeof PAYMENT_PLAN_OPTIONS)[number];

export function normalizePaymentPlan(raw: unknown): PaymentPlanOption | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') return null;
  const lower = trimmed.toLowerCase();

  const exact = PAYMENT_PLAN_OPTIONS.find((opt) => opt.toLowerCase() === lower);
  if (exact) return exact;

  if (/\b(group\s*buy|groupbuy|wholesale\s*buy|group\s*purchase)\b/.test(lower)) {
    return 'Group Buy';
  }
  if (
    lower === 'payment plan' ||
    /\b(clp|construction\s*linked|custom|customized|flexible|milestone|stage\s*payment)\b/.test(lower)
  ) {
    return 'Flexible';
  }
  if (
    /\b(otp|one[\s-]*time|single[\s-]*payment|100%\s*(?:upfront|down|cash|payment|otp)|full\s*(?:upfront|down\s*payment|payment)|outright|down\s*payment)\b/.test(
      lower
    )
  ) {
    return 'OTP';
  }
  if (/(?:^|[\s,:;/|-])50\s*[:/-]\s*50(?:$|[\s,:;/|-])/.test(lower)) {
    return '50:50';
  }
  if (
    /(?:^|[\s,:;/|-])20\s*[:/-]\s*80(?:$|[\s,:;/|-])/.test(lower) ||
    /(?:^|[\s,:;/|-])80\s*[:/-]\s*20(?:$|[\s,:;/|-])/.test(lower)
  ) {
    return '20:80';
  }
  if (/(?:^|[\s,:;/|-])10\s*[:/-]\s*80\s*[:/-]\s*10(?:$|[\s,:;/|-])/.test(lower)) {
    return '10:80:10';
  }
  if (/\b(?:no|zero)\s*pre[\s-]*emi\b|\bsubvention\b|\bemi\s*free\b/.test(lower)) {
    return 'No Pre-EMI';
  }
  if (/\b1\s*%\s*(?:monthly|per\s*month|p\.?m\.?|pm)\b/.test(lower)) {
    return '1% Monthly';
  }

  return null;
}

export function extractPaymentPlansFromText(raw: unknown): PaymentPlanOption[] {
  if (Array.isArray(raw)) {
    return sanitizePaymentPlansList(
      raw.flatMap((entry) =>
        typeof entry === 'string' ? entry.split(/[,;|/&+]+/) : []
      )
    );
  }
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const found = new Set<PaymentPlanOption>();
  const direct = normalizePaymentPlan(trimmed);
  if (direct) found.add(direct);

  const tokens = trimmed.split(/[,;|/&+\n]+/);
  for (const token of tokens) {
    const m = normalizePaymentPlan(token);
    if (m) found.add(m);
  }

  const lower = trimmed.toLowerCase();
  if (/\b(group\s*buy|groupbuy|wholesale\s*buy|group\s*purchase)\b/.test(lower)) {
    found.add('Group Buy');
  }
  if (
    /\b(otp|one[\s-]*time|single[\s-]*payment|100%\s*(?:upfront|down|payment|otp)|full\s*(?:upfront|down\s*payment|payment)|outright)\b/.test(
      lower
    )
  ) {
    found.add('OTP');
  }
  if (/50\s*[:/-]\s*50/.test(lower)) found.add('50:50');
  if (/20\s*[:/-]\s*80|80\s*[:/-]\s*20/.test(lower)) found.add('20:80');
  if (/10\s*[:/-]\s*80\s*[:/-]\s*10/.test(lower)) found.add('10:80:10');
  if (/(?:no|zero)\s*pre[\s-]*emi|subvention|emi\s*free/.test(lower)) {
    found.add('No Pre-EMI');
  }
  if (/1\s*%\s*(?:monthly|per\s*month|p\.?m\.?|pm)/.test(lower)) found.add('1% Monthly');
  if (/\b(flexible|clp|construction[\s-]*linked|stage[\s-]*payment)\b/.test(lower)) {
    found.add('Flexible');
  }

  return Array.from(found).slice(0, 10);
}

export function sanitizePaymentPlansList(
  raw: unknown,
  fallback: PaymentPlanOption[] = []
): PaymentPlanOption[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = Array.from(
    new Set(
      raw
        .map((item) => normalizePaymentPlan(item))
        .filter((item): item is PaymentPlanOption => item !== null)
    )
  ).slice(0, 10);
  return cleaned.length > 0 ? cleaned : fallback;
}

export const PAYMENT_PLAN_DETAILS: Record<
  PaymentPlanOption,
  { shortLabel: string; summary: string }
> = {
  OTP: {
    shortLabel: 'One-Time Payment',
    summary: 'Full upfront settlement (typically within 30–45 days) with maximum price benefit.',
  },
  '50:50': {
    shortLabel: '50% Now · 50% Handover',
    summary: 'Pay 50% on booking/agreement and the remaining 50% at possession or OC.',
  },
  '20:80': {
    shortLabel: '20% Down · 80% Possession',
    summary: 'Pay 20% upfront and 80% upon superstructure completion or handover.',
  },
  '10:80:10': {
    shortLabel: '10% Booking · 80% Bank · 10% OC',
    summary: '10% at allotment, 80% loan disbursement milestones, and 10% on handover.',
  },
  'No Pre-EMI': {
    shortLabel: 'Zero Pre-EMI Till Possession',
    summary: 'Developer services interest on disbursed construction loan until possession.',
  },
  '1% Monthly': {
    shortLabel: '1% Monthly Plan',
    summary: 'Low monthly 1% developer-backed installment schedule post initial booking.',
  },
  Flexible: {
    shortLabel: 'Customized Schedule',
    summary: 'Tailored milestone split negotiated directly with builder, investor, or landlord.',
  },
  'Group Buy': {
    shortLabel: 'Group Buy / Wholesale Price',
    summary: 'Consolidated group buying power to get the absolute best discounted wholesale price directly from developer with zero brokerage.',
  },
};

export const UNIT_SELLER_CATEGORIES = [
  'Builder Unit',
  'Investor Unit',
  'Landlord Unit',
  'Resale',
] as const;

export type UnitSellerCategory = (typeof UNIT_SELLER_CATEGORIES)[number];

export function normalizeSellerType(raw: unknown): UnitSellerCategory | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (
    /\b(land[\s_-]*lord(?:s)?|land[\s_-]*owner(?:s)?|owner[\s_-]*share|lo[\s_-]*unit(?:s)?|lo[\s_-]*share)\b/.test(
      lower
    )
  ) {
    return 'Landlord Unit';
  }
  if (/\b(investor(?:s)?|inv[\s_-]*unit(?:s)?|inv[\s_-]*share|investor[\s_-]*share)\b/.test(lower)) {
    return 'Investor Unit';
  }
  if (/\b(resale|secondary)\b/.test(lower)) {
    return 'Resale';
  }
  if (/\b(builder|developer|primary)\b/.test(lower)) {
    return 'Builder Unit';
  }
  return null;
}

export interface NormalizedLayoutBox {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export interface MasterLayoutHotspot {
  id: string;
  unitSeriesNumber: string;
  towerName: string;
  areaSqFt?: number;
  bhk?: string;
  facing?: string;
  configId?: string;
  configLabel?: string;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export interface TowerSpec {
  name: string;
  phaseName?: string;
  reraId?: string;
  floors: number;
  unitsPerFloor: number;
  liftsPerFloor?: number;
  status: string;
  completionDate: string;
  highlights: string;
  /** Optional Builder base price rate per sq.ft. specific to this tower when towers carry distinct base prices in uploaded price sheets. */
  baseRatePerSqFt?: number;
  /** Optional per-payment-plan Builder base price rate per sq.ft. for this tower (e.g. OTP vs CLP). */
  planBaseRates?: Partial<Record<PaymentPlanOption, number>>;
  /** Optional normalized (0..1000) bounding box of this tower/block on the Master Layout image. */
  layoutBounds?: NormalizedLayoutBox;
  /** Clickable unit footprints/series detected or mapped on the Master Layout image for this tower. */
  layoutHotspots?: MasterLayoutHotspot[];
}

export type CarpetAreaSource =
  | 'floor_plan_dimensions'
  | 'brochure_stated'
  | 'estimated';

export interface CarpetAreaRoom {
  room: string;
  dimensions: string;
  areaSqFt: number;
  /** Optional normalized (0..1000) bounding box on the Exact Drawing floor plan image. */
  bounds?: NormalizedLayoutBox;
  /** Which wall of this room contains its primary doorway on the drawing. */
  doorSide?: 'top' | 'right' | 'bottom' | 'left' | 'none';
  /** Which wall of this room contains an exterior window or balcony glazing on the drawing. */
  windowSide?: 'top' | 'right' | 'bottom' | 'left' | 'none';
  /** True if this room contains the unit's main entrance door from the common corridor. */
  isMainEntrance?: boolean;
}

export type FloorPlanAnalysisCategory =
  | 'Space Efficiency'
  | 'Natural Light & Ventilation'
  | 'Zoning & Privacy'
  | 'Vastu & Orientation'
  | 'Circulation & Dead Space'
  | 'Balcony & Utility'
  | 'Dimensions & Furniture Fit'
  | 'Plot & Road Geometry';

export interface FloorPlanAnalysisPoint {
  title: string;
  detail: string;
  category: FloorPlanAnalysisCategory;
}

export interface FloorPlanLayoutAnalysis {
  summary: string;
  idealBuyerFit: string;
  efficiencyVerdict: string;
  strengths: FloorPlanAnalysisPoint[];
  limitations: FloorPlanAnalysisPoint[];
  practicalTips: string[];
  vastuAndOrientationNote: string;
  analysisMode: 'vision_and_specs' | 'specs_only';
  analyzedAt: string;
}

export type FlatConfigAvailabilityStatus =
  | 'auto'
  | 'available'
  | 'limited'
  | 'sold_out';

export interface FlatConfig {
  id: string;
  label: string;
  bhk: string;
  carpetAreaSqFt: number;
  superBuiltUpSqFt: number;
  facing: string;
  bathrooms: number;
  balconies: number;
  basePrice: number;
  allInclusivePrice: number;
  priceFormatted: string;
  availabilityStatus?: FlatConfigAvailabilityStatus;
  floorPlanUrl?: string;
  floorPlanGroup?: string;
  unitSeries?: string;
  villaType?: 'Duplex' | 'Triplex' | string;
  hasMaidRoom?: boolean;
  hasHomeTheater?: boolean;
  groundFloorPlanUrl?: string;
  firstFloorPlanUrl?: string;
  secondFloorPlanUrl?: string;
  plotSizeSqYards?: number;
  isCornerUnit?: boolean;
  roadWidthFt?: number;
  carpetAreaRooms?: CarpetAreaRoom[];
  carpetAreaSource?: CarpetAreaSource;
  layoutAnalysis?: FloorPlanLayoutAnalysis;
}

export interface PaymentMilestone {
  milestone: string;
  percentage: string;
  notes: string;
}

export type CostComponentInclusionMode = 'charge' | 'included' | 'excluded';
export type CostComponentPricingUnit = 'per_area' | 'fixed' | 'percent_of_base';

export type BasePricingComponentKey =
  | 'floorRise'
  | 'facing'
  | 'amenities'
  | 'carParking'
  | 'corner'
  | 'view'
  | 'clubhouse'
  | 'infra';

export type StatutoryPossessionComponentKey =
  | 'gst'
  | 'registration'
  | 'corpus'
  | 'maintenance'
  | 'legal';

export type PricingComponentKey =
  | BasePricingComponentKey
  | StatutoryPossessionComponentKey;

export interface PriceComponentOverride {
  mode: CostComponentInclusionMode;
  amount?: number;
  unit?: CostComponentPricingUnit;
  thresholdFloor?: number;
  note?: string;
}

export interface PlanComponentPricingProfile {
  baseRatePerSqFt?: number;
  totalPackagePrice?: number;
  gstPct?: number;
  floorRise?: PriceComponentOverride;
  facing?: PriceComponentOverride;
  amenities?: PriceComponentOverride;
  carParking?: PriceComponentOverride;
  corner?: PriceComponentOverride;
  view?: PriceComponentOverride;
  clubhouse?: PriceComponentOverride;
  infra?: PriceComponentOverride;
  gst?: PriceComponentOverride;
  registration?: PriceComponentOverride;
  corpus?: PriceComponentOverride;
  maintenance?: PriceComponentOverride;
  legal?: PriceComponentOverride;
}

export interface UnitPricingMatrix {
  defaultPricing?: PlanComponentPricingProfile;
  byPlan?: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>>;
}

export type ProjectMicrositeTheme =
  | 'obsidian_gold'
  | 'travertine_forest'
  | 'ivory_slate';

export interface ProjectMicrositeConfig {
  enabled: boolean;
  theme: ProjectMicrositeTheme;
  headline?: string;
  subheadline?: string;
  ctaLabel?: string;
  showGroupBuy?: boolean;
  showMortgageSection?: boolean;
  highlights?: string[];
}

export const PROJECT_MICROSITE_THEMES: ReadonlyArray<{
  id: ProjectMicrositeTheme;
  name: string;
  subtitle: string;
}> = [
  {
    id: 'obsidian_gold',
    name: 'Obsidian & Champagne Gold',
    subtitle: 'Architectural dark stone with warm brass & gold accents',
  },
  {
    id: 'travertine_forest',
    name: 'Travertine & Forest',
    subtitle: 'Warm limestone ivory paired with deep heritage emerald',
  },
  {
    id: 'ivory_slate',
    name: 'Ivory & Slate Atelier',
    subtitle: 'Gallery white canvas with crisp architectural slate & ocean teal',
  },
];

export interface ProjectAiKnowledgeConfig {
  enabled?: boolean;
  welcomeNote?: string;
  customKnowledge?: string;
  suggestedPrompts?: string[];
}

export interface ProjectSeoConfig {
  canonicalSlug?: string;
  previousSlugs?: string[];
  manualTitle?: string;
  manualDescription?: string;
  robotsDirective?: 'index, follow' | 'noindex, follow' | 'index, nofollow' | 'noindex, nofollow';
  customSocialImage?: string;
}

export interface CostSheetBreakdown {
  baseRatePerSqFt: string;
  floorRiseCharge: string;
  plcNotes: string;
  carParkingFee: string;
  clubhouseFee: string;
  amenitiesFee?: string;
  infraFee?: string;
  gstNotes: string;
  stampDutyNotes: string;
  otherCharges: string;
  paymentSchedule: PaymentMilestone[];
  builderPlanPricing?: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>>;
  microsite?: ProjectMicrositeConfig;
  aiKnowledge?: ProjectAiKnowledgeConfig;
  seo?: ProjectSeoConfig;
  listingType?: ListingType;
  rentalDetails?: RentalDetails;
}

export interface LocationHighlight {
  category: string;
  name: string;
  distance: string;
  travelTime: string;
}

export interface PropertyFaqItem {
  id: string;
  question: string;
  answer: string;
  source?: 'admin' | 'override' | 'custom';
}

export interface PropertyMediaItem {
  id?: string;
  propertyId: string;
  publishStatus: PublishStatus;
  category: MediaCategory;
  title: string;
  flatConfigLabel?: string;
  floorLevel?: string;
  imageUrl: string;
  sortOrder: number;
  createdBy: string;
  createdAt?: unknown;
}

export interface PropertyUnitItem {
  id: string;
  propertyId: string;
  publishStatus?: PublishStatus;
  unitNumber: string;
  blockName: string;
  floorNumber: number;
  unitIndexOnFloor: number;
  configId: string;
  configLabel: string;
  bhk: string;
  areaSqFt: number;
  carpetAreaSqFt?: number;
  carpetAreaRooms?: CarpetAreaRoom[];
  carpetAreaSource?: CarpetAreaSource;
  plotSizeSqYards?: number;
  facing: string;
  price: number;
  priceFormatted: string;
  status: UnitAvailabilityStatus;
  unitCategory?: PropertyType;
  sellerType?: UnitSellerCategory;
  ownerName?: string;
  paymentPlans?: PaymentPlanOption[];
  pricingMatrix?: UnitPricingMatrix;
  notes?: string;
  isCornerUnit?: boolean;
  isPersisted?: boolean;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AmenityCategoryKey =
  | 'outdoor'
  | 'indoorClubhouse'
  | 'rooftop'
  | 'stilt'
  | 'wellness';

export interface CategorizedAmenities {
  outdoor?: string[];
  indoorClubhouse?: string[];
  rooftop?: string[];
  stilt?: string[];
  wellness?: string[];
}

export interface PropertySpecificationItem {
  category: string;
  details: string;
}

export interface PropertyRecord {
  id: string;
  title: string;
  developer: string;
  propertyType: PropertyType;
  possessionStatus: PossessionStatus;
  publishStatus: PublishStatus;
  reraId?: string;
  description?: string;
  address: string;
  locality: string;
  city: string;
  lat: number;
  lng: number;
  currency: string;
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
  minAreaSqFt: number;
  maxAreaSqFt: number;
  totalUnits: number;
  totalTowers: number;
  landExtent?: string;
  roadWidthsFt?: number[];
  hasClubhouse?: boolean;
  isGroupBuyEnabled?: boolean;
  groupBuyMaxSavings?: string;
  microsite?: ProjectMicrositeConfig;
  aiKnowledge?: ProjectAiKnowledgeConfig;
  seo?: ProjectSeoConfig;
  listingType?: ListingType;
  rentalDetails?: RentalDetails;
  googleMapsUrl?: string;
  virtualTourUrl?: string;
  walkthroughVideoUrl?: string;
  coverImage: string;
  bhkOptions: string[];
  towers: TowerSpec[];
  flatConfigs: FlatConfig[];
  costSheet: CostSheetBreakdown;
  locationHighlights: LocationHighlight[];
  amenities: string[];
  categorizedAmenities?: CategorizedAmenities;
  specifications?: PropertySpecificationItem[];
  paymentPlans?: PaymentPlanOption[];
  approvedBanks?: string[];
  builderAbout?: string;
  builderExperienceYears?: number;
  builderLocations?: string[];
  pros?: string[];
  cons?: string[];
  faqs?: PropertyFaqItem[];
  brochureFileName?: string;
  costSheetFileName?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedPropertyRecord {
  propertyId: string;
  title: string;
  savedAt?: unknown;
}

export interface InquiryRecord {
  id?: string;
  propertyId: string;
  propertyTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  phone: string;
  preferredConfig?: string;
  message?: string;
  status: InquiryStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'user' | 'admin';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BrochureSectionType =
  | 'entrance_arch'
  | 'layout_plan'
  | 'tower_elevation'
  | 'villa_elevation'
  | 'model_flat_interior'
  | 'clubhouse_amenities'
  | 'floor_plan'
  | 'location_map'
  | 'location_highlights'
  | 'parks_courtyards'
  | 'blank_or_contact';

export interface ParsedPageClassification {
  pageNumber: number;
  category: 'elevation' | 'layout' | 'floor_plan' | 'other';
  sectionType?: BrochureSectionType;
  includeInGallery?: boolean;
  title: string;
  flatConfigLabel?: string;
  floorLevel?: string;
  yMin?: number;
  xMin?: number;
  yMax?: number;
  xMax?: number;
}

export interface MasterElevationSpec {
  pageNumber: number;
  title: string;
  yMin?: number;
  xMin?: number;
  yMax?: number;
  xMax?: number;
  focalPoint?: 'top' | 'center' | 'bottom' | string;
}

export interface ExtractedUnitPayload {
  unitNumber: string;
  blockName?: string;
  floorNumber?: number;
  configLabel?: string;
  bhk?: string;
  areaSqFt?: number;
  plotSizeSqYards?: number;
  facing?: string;
  price?: number;
  priceFormatted?: string;
  status?: UnitAvailabilityStatus;
  sellerType?: UnitSellerCategory;
  ownerName?: string;
  paymentPlans?: PaymentPlanOption[];
  pricingMatrix?: UnitPricingMatrix;
  notes?: string;
}

export interface ParsedPropertyPayload {
  title: string;
  developer: string;
  propertyType: PropertyType;
  possessionStatus: PossessionStatus;
  reraId: string;
  description: string;
  address: string;
  locality: string;
  city: string;
  approximateLat: number;
  approximateLng: number;
  googleMapsUrl?: string;
  virtualTourUrl?: string;
  walkthroughVideoUrl?: string;
  currency: string;
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
  minAreaSqFt: number;
  maxAreaSqFt: number;
  totalUnits: number;
  totalTowers: number;
  landExtent?: string;
  roadWidthsFt?: number[];
  hasClubhouse?: boolean;
  bhkOptions: string[];
  towers: TowerSpec[];
  flatConfigs: (FlatConfig & {
    brochurePageNumber?: number;
    groundFloorPageNumber?: number;
    firstFloorPageNumber?: number;
    secondFloorPageNumber?: number;
    floorPlanYMin?: number;
    floorPlanXMin?: number;
    floorPlanYMax?: number;
    floorPlanXMax?: number;
  })[];
  costSheet: CostSheetBreakdown;
  locationHighlights: LocationHighlight[];
  amenities: string[];
  categorizedAmenities?: CategorizedAmenities;
  specifications?: PropertySpecificationItem[];
  paymentPlans?: PaymentPlanOption[];
  approvedBanks?: string[];
  builderAbout?: string;
  builderExperienceYears?: number;
  builderLocations?: string[];
  masterElevation?: MasterElevationSpec;
  extractedUnits?: ExtractedUnitPayload[];
  pageClassification: ParsedPageClassification[];
}

export interface SearchFilterState {
  query: string;
  city: string;
  propertyType: string;
  possessionStatus: string;
  paymentPlans: PaymentPlanOption[];
  paymentPlan?: string;
  bhk: string[];
  minPrice: number | null;
  maxPrice: number | null;
  minArea: number | null;
  maxArea: number | null;
  sortBy: 'recommended' | 'newest' | 'price_asc' | 'price_desc' | 'area_desc';
}

export interface HybridSearchUnitPreferences {
  facing: string;
  sellerType: UnitSellerCategory | 'all';
  floorPreference: 'any' | 'ground' | 'low' | 'mid' | 'high';
  onlyAvailable: boolean;
  cornerUnitOnly: boolean;
  roadWidthMinFt: number | null;
  requireClubhouse?: boolean;
  requireHomeTheater?: boolean;
  requireMaidRoom?: boolean;
  requiredBanks?: string[];
  minPlotSqYards?: number | null;
}

export interface HybridSearchParsedQuery {
  interpretation: string;
  summaryTokens: string[];
  filters: Omit<SearchFilterState, 'query' | 'paymentPlan'> & {
    localities?: string[];
    developers?: string[];
  };
  unitPreferences: HybridSearchUnitPreferences;
  semanticKeywords: string[];
  rankedProperties: Array<{
    propertyId: string;
    reason: string;
  }>;
}

export interface HybridMatchedUnit {
  property: PropertyRecord;
  unit: PropertyUnitItem;
  matchScore: number;
  matchReasons: string[];
}

export interface ActiveSearchUnitCriteria {
  label: string;
  bhk: string[];
  paymentPlans: PaymentPlanOption[];
  minPrice: number | null;
  maxPrice: number | null;
  minArea: number | null;
  maxArea: number | null;
  facing?: string;
  sellerType?: UnitSellerCategory | 'all';
  floorPreference?: 'any' | 'ground' | 'low' | 'mid' | 'high';
  cornerUnitOnly?: boolean;
  onlyAvailable?: boolean;
  minPlotSqYards?: number | null;
}

export interface HybridSearchResult {
  rawQuery: string;
  parsed: HybridSearchParsedQuery;
  matchedPropertyIds: string[];
  propertyReasonsById: Record<string, string>;
  matchedUnitCountsByPropertyId: Record<string, number>;
  loadedUnitsByPropertyId: Record<string, HybridMatchedUnit[]>;
  selectedProjectId: string | null;
  loadingProjectUnitsId: string | null;
  matchedUnits: HybridMatchedUnit[];
  scannedUnitsTotal: number;
  executedAtMs: number;
  databaseNote?: string;
}

export interface RecentSearchRecord {
  id: string;
  signature: string;
  label: string;
  resultCount: number;
  filters: SearchFilterState;
  searchedAtMs: number;
}

export interface PriceAlertRecord {
  id: string;
  name: string;
  active: boolean;
  targetMaxPrice: number | null;
  targetMaxRatePerSqFt: number | null;
  filters: SearchFilterState;
  knownMatchingIds: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PriceAlertNotification {
  id: string;
  alertId: string;
  alertName: string;
  property: PropertyRecord;
  matchedAtMs: number;
}

export type VisitorDeviceType = 'desktop' | 'mobile' | 'tablet';
export type VisitorRoleType = 'guest' | 'user' | 'admin';

export interface VisitorProjectEngagement {
  propertyId: string;
  propertyTitle: string;
  locality: string;
  city: string;
  viewMode: 'portal' | 'microsite' | 'both';
  views: number;
  dwellSeconds: number;
  tabsVisited: string[];
  firstViewedAtMs: number;
  lastViewedAtMs: number;
}

export interface VisitorNavigationStep {
  stepIndex: number;
  path: string;
  label: string;
  section: string;
  propertyId: string;
  propertyTitle: string;
  enteredAtMs: number;
  dwellSeconds: number;
}

export interface VisitorSessionRecord {
  sessionId: string;
  visitorId: string;
  sessionToken: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  viewerRole: VisitorRoleType;
  isReturningVisitor: boolean;
  landingPath: string;
  currentPath: string;
  referrer: string;
  utmSource: string;
  deviceType: VisitorDeviceType;
  browser: string;
  screenSummary: string;
  dateKey: string;
  startedAtMs: number;
  lastActiveAtMs: number;
  totalActiveSeconds: number;
  pageViewCount: number;
  projectViewCount: number;
  searchCount: number;
  inquirySubmittedCount: number;
  projectViews: VisitorProjectEngagement[];
  navigationTrail: VisitorNavigationStep[];
  searchQueries: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

// Synchronized validation limits matching firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  TITLE_MAX: 140,
  DEVELOPER_MAX: 120,
  RERA_MAX: 80,
  DESCRIPTION_MAX: 2500,
  ADDRESS_MAX: 240,
  LOCALITY_MAX: 100,
  CITY_MAX: 80,
  CURRENCY_MAX: 10,
  PRICE_DISPLAY_MAX: 80,
  COVER_IMAGE_MAX: 250000,
  MEDIA_IMAGE_MAX: 350000,
  BHK_OPTIONS_MAX: 10,
  TOWERS_MAX: 20,
  FLAT_CONFIGS_MAX: 25,
  LOCATION_HIGHLIGHTS_MAX: 20,
  AMENITIES_MAX: 80,
  CATEGORIZED_AMENITY_BUCKET_MAX: 30,
  SPECIFICATIONS_MAX: 25,
  SPEC_CATEGORY_MAX: 60,
  SPEC_DETAILS_MAX: 400,
  APPROVED_BANKS_MAX: 16,
  BUILDER_ABOUT_MAX: 2000,
  BUILDER_LOCATIONS_MAX: 20,
  FILE_NAME_MAX: 160,
  MEDIA_TITLE_MAX: 120,
  FLAT_LABEL_MAX: 80,
  FLOOR_LEVEL_MAX: 40,
  LAND_EXTENT_MAX: 80,
  ROAD_WIDTHS_MAX: 10,
  GOOGLE_MAPS_URL_MAX: 500,
  VIRTUAL_TOUR_URL_MAX: 800,
  WALKTHROUGH_VIDEO_URL_MAX: 800,
  UNIT_NUMBER_MAX: 40,
  UNIT_BLOCK_MAX: 80,
  OWNER_NAME_MAX: 80,
  UNIT_NOTES_MAX: 300,
  USER_NAME_MAX: 100,
  EMAIL_MAX: 160,
  PHONE_MAX: 30,
  MESSAGE_MAX: 1000,
  PROS_CONS_MAX: 12,
  PRO_CON_ITEM_MAX: 350,
  FAQS_MAX: 30,
  FAQ_QUESTION_MAX: 220,
  FAQ_ANSWER_MAX: 1500,
  VISITOR_PROJECT_VIEWS_MAX: 25,
  VISITOR_NAV_TRAIL_MAX: 60,
  VISITOR_SEARCH_QUERIES_MAX: 15,
} as const;
