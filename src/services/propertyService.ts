import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  DocumentData,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  FIREBASE_UPGRADE_URL,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  isDataImageUrl,
  uploadImageDataUrlToStorage,
  uploadPropertyAssetsToStorage,
} from './storageService';
import { trackVisitorInquiryConversion } from './visitorTracking';
import {
  CarpetAreaSource,
  CostComponentInclusionMode,
  CostComponentPricingUnit,
  FIELD_LIMITS,
  FlatConfig,
  FloorPlanAnalysisCategory,
  FloorPlanAnalysisPoint,
  FloorPlanLayoutAnalysis,
  InquiryRecord,
  InquiryStatus,
  NormalizedLayoutBox,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PlanComponentPricingProfile,
  PriceAlertRecord,
  PriceComponentOverride,
  PricingComponentKey,
  ProjectAiKnowledgeConfig,
  ProjectMicrositeConfig,
  ProjectMicrositeTheme,
  ProjectSeoConfig,
  PropertyFaqItem,
  PropertyMediaItem,
  PropertyRecord,
  PropertyType,
  PropertyUnitItem,
  PublishStatus,
  RecentSearchRecord,
  SavedPropertyRecord,
  sanitizePaymentPlansList,
  SearchFilterState,
  UNIT_SELLER_CATEGORIES,
  UnitAvailabilityStatus,
  UnitPricingMatrix,
  UnitSellerCategory,
} from '../types/property';
import { SAMPLE_PORTFOLIO_SEEDS } from '../data/samplePortfolio';
import { MAX_PRICE_ALERTS } from '../utils/priceAlerts';
import {
  mergeCategorizedIntoFlatAmenities,
  sanitizeCategorizedAmenities,
  sanitizeSpecificationsList,
} from '../utils/amenitiesAndSpecs';
import {
  buildSearchId,
  buildSearchSignature,
  formatRecentSearchSummary,
  hasMeaningfulFilters,
  MAX_RECENT_SEARCHES,
  normalizeSearchFilters,
} from '../utils/recentSearches';

export const PROPERTIES_PAGE_SIZE = 20;

export type FirestoreErrorKind =
  | 'quota-exceeded'
  | 'offline'
  | 'permission-denied'
  | 'index-required'
  | 'storage-error'
  | 'unknown';

export interface FirestoreUiError {
  kind: FirestoreErrorKind;
  code: string;
  message: string;
  rawMessage: string;
  operation: OperationType;
  path: string | null;
  upgradeUrl?: string;
}

export interface PropertyPageResult {
  items: PropertyRecord[];
  nextCursor: QueryDocumentSnapshot<DocumentData, DocumentData> | null;
  hasMore: boolean;
  fromCache: boolean;
  cachedAt?: number;
  error?: FirestoreUiError | null;
}

export function extractRawErrorInfo(err: unknown): { code: string; rawMessage: string } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').trim()
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (msg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(msg) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return { code, rawMessage: parsed.error.trim() };
      }
    } catch {
      // Keep original string if not valid JSON
    }
  }

  return { code, rawMessage: msg || 'Unknown Firestore error' };
}

function isQuotaError(err: unknown): boolean {
  const { code, rawMessage } = extractRawErrorInfo(err);
  const lowerCode = code.toLowerCase();
  const msg = rawMessage.toLowerCase();
  return (
    lowerCode === 'resource-exhausted' ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('exhausted') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily') ||
    msg.includes('quota limit exceeded')
  );
}

function isOfflineOrUnavailableError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const { code, rawMessage } = extractRawErrorInfo(err);
  const lowerCode = code.toLowerCase();
  const msg = rawMessage.toLowerCase();
  return (
    lowerCode === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('network error') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable') ||
    msg.includes('failed to get document')
  );
}

export function classifyFirestoreError(
  err: unknown,
  operation: OperationType = OperationType.GET,
  path: string | null = null
): FirestoreUiError {
  const { code, rawMessage } = extractRawErrorInfo(err);
  const lowerCode = code.toLowerCase();
  const lowerMsg = rawMessage.toLowerCase();

  if (lowerCode.startsWith('storage/') || lowerMsg.includes('firebase storage')) {
    return {
      kind: 'storage-error',
      code: code || 'storage-error',
      message: rawMessage,
      rawMessage,
      operation,
      path,
    };
  }

  if (isQuotaError(err)) {
    const isFreeTierDaily = lowerMsg.includes('free daily');
    const detail = isFreeTierDaily
      ? 'Firestore free-tier daily quota has been reached (resets daily at midnight Pacific Time).'
      : 'Firestore read/write quota limit has been exceeded.';
    return {
      kind: 'quota-exceeded',
      code: code || 'resource-exhausted',
      message: `${detail} Details: ${rawMessage}`,
      rawMessage,
      operation,
      path,
      upgradeUrl: FIREBASE_UPGRADE_URL,
    };
  }

  if (isOfflineOrUnavailableError(err)) {
    return {
      kind: 'offline',
      code: code || 'unavailable',
      message: `Unable to reach Firestore because the connection is offline or unavailable. Details: ${rawMessage}`,
      rawMessage,
      operation,
      path,
    };
  }

  if (
    lowerCode === 'permission-denied' ||
    lowerMsg.includes('missing or insufficient permissions') ||
    lowerMsg.includes('permission_denied')
  ) {
    return {
      kind: 'permission-denied',
      code: code || 'permission-denied',
      message: `Firestore permission denied${path ? ` (${path})` : ''}: ${rawMessage}`,
      rawMessage,
      operation,
      path,
    };
  }

  if (lowerCode === 'failed-precondition' || lowerMsg.includes('requires an index')) {
    return {
      kind: 'index-required',
      code: code || 'failed-precondition',
      message: `Firestore query requires an index or precondition: ${rawMessage}`,
      rawMessage,
      operation,
      path,
    };
  }

  return {
    kind: 'unknown',
    code: code || 'firestore-error',
    message: rawMessage,
    rawMessage,
    operation,
    path,
  };
}

export function formatFirestoreErrorMessage(
  err: unknown,
  fallback = 'Firestore operation failed.'
): string {
  if (!err) return fallback;
  const classified = classifyFirestoreError(err);
  return classified.message || fallback;
}

const READ_CACHE_TTL_MS = 5 * 60_000;
const QUOTA_COOLDOWN_MS = 5 * 60_000;
const PUBLISHED_PROPERTIES_STORAGE_KEY = 'sirinava_cached_published_properties_v2';
const ADMIN_PROPERTIES_STORAGE_KEY = 'sirinava_cached_admin_properties_v2';

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

interface ListCacheEntry {
  data: PropertyRecord[];
  fetchedAt: number;
  hasMore: boolean;
  nextCursor: QueryDocumentSnapshot<DocumentData, DocumentData> | null;
}

interface StoredPropertyListPayload {
  cachedAt: number;
  hasMore: boolean;
  items: PropertyRecord[];
}

const propertyByIdCache = new Map<string, CacheEntry<PropertyRecord | null>>();
const propertyByIdInFlight = new Map<string, Promise<PropertyRecord | null>>();
const propertyMediaCache = new Map<string, CacheEntry<PropertyMediaItem[]>>();
const propertyMediaInFlight = new Map<string, Promise<PropertyMediaItem[]>>();
const propertyUnitsCache = new Map<string, CacheEntry<Partial<PropertyUnitItem>[]>>();
const propertyUnitsInFlight = new Map<string, Promise<Partial<PropertyUnitItem>[]>>();

let publishedPageCache: ListCacheEntry | null = null;
let adminPageCache: ListCacheEntry | null = null;
let publishedPageInFlight: Promise<PropertyPageResult> | null = null;
let adminPageInFlight: Promise<PropertyPageResult> | null = null;
let firestoreQuotaCooldownUntil = 0;
let lastQuotaUiError: FirestoreUiError | null = null;

function compactPropertyForLocalStorage(
  prop: PropertyRecord,
  mode: 'trim-plans' | 'trim-all-inline'
): PropertyRecord {
  const cleanCover =
    mode === 'trim-all-inline' &&
    typeof prop.coverImage === 'string' &&
    prop.coverImage.startsWith('data:') &&
    prop.coverImage.length > 60_000
      ? ''
      : prop.coverImage;

  const cleanConfigs = (prop.flatConfigs || []).map((cfg) => {
    const nextCfg = { ...cfg };
    for (const field of [
      'floorPlanUrl',
      'groundFloorPlanUrl',
      'firstFloorPlanUrl',
      'secondFloorPlanUrl',
    ] as const) {
      const val = nextCfg[field];
      if (typeof val === 'string' && val.startsWith('data:')) {
        delete nextCfg[field];
      }
    }
    return nextCfg;
  });

  return {
    ...prop,
    coverImage: cleanCover,
    flatConfigs: cleanConfigs,
    createdAt: undefined,
    updatedAt: undefined,
  };
}

function loadPropertyEnvelopeFromStorage(storageKey: string): StoredPropertyListPayload {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { cachedAt: 0, hasMore: false, items: [] };
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { cachedAt: 0, hasMore: false, items: [] };
    const parsed = JSON.parse(raw) as unknown;

    if (Array.isArray(parsed)) {
      const items = parsed
        .filter(
          (item): item is PropertyRecord =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as PropertyRecord).id === 'string'
            )
        )
        .map((item) => normalizePropertyDoc(item.id, item));
      return { cachedAt: 0, hasMore: false, items };
    }

    if (parsed && typeof parsed === 'object') {
      const env = parsed as Partial<StoredPropertyListPayload>;
      const rawItems = Array.isArray(env.items) ? env.items : [];
      const items = rawItems
        .filter(
          (item): item is PropertyRecord =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as PropertyRecord).id === 'string'
            )
        )
        .map((item) => normalizePropertyDoc(item.id, item));
      return {
        cachedAt:
          typeof env.cachedAt === 'number' && Number.isFinite(env.cachedAt)
            ? env.cachedAt
            : 0,
        hasMore: Boolean(env.hasMore),
        items,
      };
    }

    return { cachedAt: 0, hasMore: false, items: [] };
  } catch {
    return { cachedAt: 0, hasMore: false, items: [] };
  }
}

function savePropertyEnvelopeToStorage(
  storageKey: string,
  payload: StoredPropertyListPayload
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const compact = payload.items.map((p) =>
      compactPropertyForLocalStorage(p, 'trim-plans')
    );
    const json = JSON.stringify({
      cachedAt: payload.cachedAt,
      hasMore: payload.hasMore,
      items: compact,
    });
    if (json.length <= 2_500_000) {
      window.localStorage.setItem(storageKey, json);
      return;
    }
    const ultraCompact = payload.items.map((p) =>
      compactPropertyForLocalStorage(p, 'trim-all-inline')
    );
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        cachedAt: payload.cachedAt,
        hasMore: payload.hasMore,
        items: ultraCompact,
      })
    );
  } catch {
    try {
      const ultraCompact = payload.items.map((p) =>
        compactPropertyForLocalStorage(p, 'trim-all-inline')
      );
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          cachedAt: payload.cachedAt,
          hasMore: payload.hasMore,
          items: ultraCompact,
        })
      );
    } catch {
      // Ignore localStorage quota exceeded errors
    }
  }
}

function stampStorageEnvelopeStale(storageKey: string): void {
  const existing = loadPropertyEnvelopeFromStorage(storageKey);
  if (existing.items.length > 0 && existing.cachedAt !== 0) {
    savePropertyEnvelopeToStorage(storageKey, {
      ...existing,
      cachedAt: 0,
    });
  }
}

export function getCachedPublishedProperties(): PropertyRecord[] {
  if (publishedPageCache && publishedPageCache.data.length > 0) {
    return publishedPageCache.data;
  }
  const storedPublished = loadPropertyEnvelopeFromStorage(
    PUBLISHED_PROPERTIES_STORAGE_KEY
  );
  if (storedPublished.items.length > 0) {
    publishedPageCache = {
      data: storedPublished.items,
      fetchedAt: storedPublished.cachedAt,
      hasMore: storedPublished.hasMore,
      nextCursor: null,
    };
    return storedPublished.items;
  }
  const adminSource =
    adminPageCache && adminPageCache.data.length > 0
      ? adminPageCache.data
      : loadPropertyEnvelopeFromStorage(ADMIN_PROPERTIES_STORAGE_KEY).items;
  return adminSource.filter((p) => p.publishStatus === 'published');
}

export function getCachedAdminProperties(): PropertyRecord[] {
  if (adminPageCache && adminPageCache.data.length > 0) {
    return adminPageCache.data;
  }
  const storedAdmin = loadPropertyEnvelopeFromStorage(ADMIN_PROPERTIES_STORAGE_KEY);
  if (storedAdmin.items.length > 0) {
    adminPageCache = {
      data: storedAdmin.items,
      fetchedAt: storedAdmin.cachedAt,
      hasMore: storedAdmin.hasMore,
      nextCursor: null,
    };
    return storedAdmin.items;
  }
  const storedPublished =
    publishedPageCache && publishedPageCache.data.length > 0
      ? publishedPageCache.data
      : loadPropertyEnvelopeFromStorage(PUBLISHED_PROPERTIES_STORAGE_KEY).items;
  return storedPublished;
}

function seedPropertyByIdCacheFromList(items: PropertyRecord[], now = Date.now()): void {
  for (const item of items) {
    propertyByIdCache.set(item.id, { data: item, fetchedAt: now });
  }
}

export type PropertyCacheChangeEvent =
  | { type: 'upsert'; property: PropertyRecord }
  | { type: 'delete'; propertyId: string }
  | { type: 'invalidate'; propertyId?: string };

const propertyCacheListeners = new Set<(event: PropertyCacheChangeEvent) => void>();

export function subscribePropertyCacheUpdates(
  listener: (event: PropertyCacheChangeEvent) => void
): () => void {
  propertyCacheListeners.add(listener);
  return () => {
    propertyCacheListeners.delete(listener);
  };
}

function emitPropertyCacheUpdate(event: PropertyCacheChangeEvent): void {
  propertyCacheListeners.forEach((cb) => {
    try {
      cb(event);
    } catch {
      // Isolate listener errors
    }
  });
}

function upsertPropertyInLocalCaches(record: PropertyRecord): void {
  const normalized = normalizePropertyDoc(record.id, record);
  const now = Date.now();
  propertyByIdCache.set(normalized.id, { data: normalized, fetchedAt: now });

  const baseAdmin =
    adminPageCache?.data ?? loadPropertyEnvelopeFromStorage(ADMIN_PROPERTIES_STORAGE_KEY).items;
  const nextAdmin = [
    normalized,
    ...baseAdmin.filter((p) => p.id !== normalized.id),
  ];
  const adminHasMore = adminPageCache?.hasMore ?? false;
  adminPageCache = {
    data: nextAdmin,
    fetchedAt: now,
    hasMore: adminHasMore,
    nextCursor: adminPageCache?.nextCursor ?? null,
  };
  savePropertyEnvelopeToStorage(ADMIN_PROPERTIES_STORAGE_KEY, {
    cachedAt: now,
    hasMore: adminHasMore,
    items: nextAdmin,
  });

  const basePublished =
    publishedPageCache?.data ??
    loadPropertyEnvelopeFromStorage(PUBLISHED_PROPERTIES_STORAGE_KEY).items;
  const nextPublished =
    normalized.publishStatus === 'published'
      ? [normalized, ...basePublished.filter((p) => p.id !== normalized.id)]
      : basePublished.filter((p) => p.id !== normalized.id);
  const pubHasMore = publishedPageCache?.hasMore ?? false;
  publishedPageCache = {
    data: nextPublished,
    fetchedAt: now,
    hasMore: pubHasMore,
    nextCursor: publishedPageCache?.nextCursor ?? null,
  };
  savePropertyEnvelopeToStorage(PUBLISHED_PROPERTIES_STORAGE_KEY, {
    cachedAt: now,
    hasMore: pubHasMore,
    items: nextPublished,
  });

  emitToPropertyByIdSubscribers(normalized.id, normalized);
  emitPropertyCacheUpdate({ type: 'upsert', property: normalized });
}

function removePropertyFromLocalCaches(cleanId: string): void {
  const now = Date.now();
  propertyByIdCache.set(cleanId, { data: null, fetchedAt: now });

  const baseAdmin =
    adminPageCache?.data ?? loadPropertyEnvelopeFromStorage(ADMIN_PROPERTIES_STORAGE_KEY).items;
  const nextAdmin = baseAdmin.filter((p) => p.id !== cleanId);
  const adminHasMore = adminPageCache?.hasMore ?? false;
  adminPageCache = {
    data: nextAdmin,
    fetchedAt: now,
    hasMore: adminHasMore,
    nextCursor: adminPageCache?.nextCursor ?? null,
  };
  savePropertyEnvelopeToStorage(ADMIN_PROPERTIES_STORAGE_KEY, {
    cachedAt: now,
    hasMore: adminHasMore,
    items: nextAdmin,
  });

  const basePublished =
    publishedPageCache?.data ??
    loadPropertyEnvelopeFromStorage(PUBLISHED_PROPERTIES_STORAGE_KEY).items;
  const nextPublished = basePublished.filter((p) => p.id !== cleanId);
  const pubHasMore = publishedPageCache?.hasMore ?? false;
  publishedPageCache = {
    data: nextPublished,
    fetchedAt: now,
    hasMore: pubHasMore,
    nextCursor: publishedPageCache?.nextCursor ?? null,
  };
  savePropertyEnvelopeToStorage(PUBLISHED_PROPERTIES_STORAGE_KEY, {
    cachedAt: now,
    hasMore: pubHasMore,
    items: nextPublished,
  });

  emitToPropertyByIdSubscribers(cleanId, null);
  emitPropertyCacheUpdate({ type: 'delete', propertyId: cleanId });
}

let seoRevalidateTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSeoPropertyId: string | undefined;

function notifyServerSeoRevalidation(propertyId?: string): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  pendingSeoPropertyId = propertyId;
  if (seoRevalidateTimer) {
    clearTimeout(seoRevalidateTimer);
  }
  seoRevalidateTimer = setTimeout(() => {
    const targetId = pendingSeoPropertyId;
    seoRevalidateTimer = null;
    pendingSeoPropertyId = undefined;
    void fetch('/api/seo/revalidate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(targetId ? { propertyId: targetId } : {}),
    }).catch(() => {
      // Non-blocking best-effort SEO cache & XML sitemap refresh
    });
  }, 1200);
}

export function invalidateListingCaches(propertyId?: string, revalidateSeo = false): void {
  if (publishedPageCache) {
    publishedPageCache.fetchedAt = 0;
  }
  if (adminPageCache) {
    adminPageCache.fetchedAt = 0;
  }
  stampStorageEnvelopeStale(PUBLISHED_PROPERTIES_STORAGE_KEY);
  stampStorageEnvelopeStale(ADMIN_PROPERTIES_STORAGE_KEY);

  if (propertyId) {
    const cleanId = sanitizeId(propertyId);
    propertyByIdCache.delete(cleanId);
    propertyByIdInFlight.delete(cleanId);
    propertyMediaCache.delete(`${cleanId}::admin`);
    propertyMediaCache.delete(`${cleanId}::public`);
    propertyMediaInFlight.delete(`${cleanId}::admin`);
    propertyMediaInFlight.delete(`${cleanId}::public`);
    propertyUnitsCache.delete(`${cleanId}::admin`);
    propertyUnitsCache.delete(`${cleanId}::public`);
    propertyUnitsInFlight.delete(`${cleanId}::admin`);
    propertyUnitsInFlight.delete(`${cleanId}::public`);
  }

  emitPropertyCacheUpdate({ type: 'invalidate', propertyId });
  if (revalidateSeo) {
    notifyServerSeoRevalidation(propertyId ? sanitizeId(propertyId) : undefined);
  }
}

function invalidatePropertyCache(propertyId: string, revalidateSeo = false): void {
  invalidateListingCaches(propertyId, revalidateSeo);
}

function invalidatePropertyUnitsCache(propertyId: string): void {
  const cleanId = sanitizeId(propertyId);
  propertyUnitsCache.delete(`${cleanId}::admin`);
  propertyUnitsCache.delete(`${cleanId}::public`);
  propertyUnitsInFlight.delete(`${cleanId}::admin`);
  propertyUnitsInFlight.delete(`${cleanId}::public`);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return cleaned || `prop-${Date.now()}`;
}

function getSellerSlug(sellerType: UnitSellerCategory): string {
  switch (sellerType) {
    case 'Landlord Unit':
      return 'landlord';
    case 'Investor Unit':
      return 'investor';
    case 'Resale':
      return 'resale';
    default:
      return '';
  }
}

const PRICING_COMPONENT_KEYS_SVC: PricingComponentKey[] = [
  'floorRise',
  'facing',
  'amenities',
  'carParking',
  'corner',
  'view',
  'clubhouse',
  'infra',
  'gst',
  'registration',
  'corpus',
  'maintenance',
  'legal',
];

function sanitizeComponentOverride(raw: unknown): PriceComponentOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const mode: CostComponentInclusionMode | null =
    r.mode === 'charge' || r.mode === 'included' || r.mode === 'excluded'
      ? r.mode
      : null;
  if (!mode) return undefined;

  const out: PriceComponentOverride = { mode };
  if (mode === 'charge') {
    const unit: CostComponentPricingUnit =
      r.unit === 'per_area'
        ? 'per_area'
        : r.unit === 'percent_of_base'
          ? 'percent_of_base'
          : 'fixed';
    out.unit = unit;
    if (r.amount !== undefined && Number.isFinite(Number(r.amount))) {
      out.amount = Math.max(0, Math.round(Number(r.amount) * 100) / 100);
    }
    if (
      r.thresholdFloor !== undefined &&
      Number.isFinite(Number(r.thresholdFloor)) &&
      Number(r.thresholdFloor) >= 0
    ) {
      out.thresholdFloor = Math.min(200, Math.round(Number(r.thresholdFloor)));
    }
  }
  if (typeof r.note === 'string' && r.note.trim()) {
    out.note = r.note.trim().slice(0, 120);
  }
  return out;
}

function sanitizePricingProfile(raw: unknown): PlanComponentPricingProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: PlanComponentPricingProfile = {};
  let hasAny = false;

  if (
    r.baseRatePerSqFt !== undefined &&
    Number.isFinite(Number(r.baseRatePerSqFt)) &&
    Number(r.baseRatePerSqFt) > 0
  ) {
    out.baseRatePerSqFt = Math.min(1000000, Math.round(Number(r.baseRatePerSqFt)));
    hasAny = true;
  }
  if (
    r.totalPackagePrice !== undefined &&
    Number.isFinite(Number(r.totalPackagePrice)) &&
    Number(r.totalPackagePrice) > 0
  ) {
    out.totalPackagePrice = Math.round(Number(r.totalPackagePrice));
    hasAny = true;
  }
  if (
    r.gstPct !== undefined &&
    Number.isFinite(Number(r.gstPct)) &&
    Number(r.gstPct) >= 0
  ) {
    out.gstPct = Math.min(30, Math.round(Number(r.gstPct) * 100) / 100);
    hasAny = true;
  }

  for (const key of PRICING_COMPONENT_KEYS_SVC) {
    const comp = sanitizeComponentOverride(r[key]);
    if (comp) {
      out[key] = comp;
      hasAny = true;
    }
  }

  return hasAny ? out : undefined;
}

function sanitizePlanPricingMap(
  raw: unknown
): Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> = {};
  let count = 0;

  for (const plan of PAYMENT_PLAN_OPTIONS) {
    const profile = sanitizePricingProfile(r[plan]);
    if (profile) {
      out[plan] = profile;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function sanitizeUnitPricingMatrix(raw: unknown): UnitPricingMatrix | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const defaultPricing = sanitizePricingProfile(r.defaultPricing);
  const byPlan = sanitizePlanPricingMap(r.byPlan);
  if (!defaultPricing && !byPlan) return undefined;
  return {
    ...(defaultPricing ? { defaultPricing } : {}),
    ...(byPlan ? { byPlan } : {}),
  };
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const trimmed = typeof val === 'string' ? val.trim() : '';
  const resolved = trimmed.length > 0 ? trimmed : fallback.trim();
  return resolved.slice(0, maxLen);
}

export function sanitizeMicrositeConfig(raw: unknown): ProjectMicrositeConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (r.enabled !== true) return undefined;

  const theme: ProjectMicrositeTheme =
    r.theme === 'travertine_forest' || r.theme === 'ivory_slate'
      ? r.theme
      : 'obsidian_gold';

  const headline = typeof r.headline === 'string' && r.headline.trim()
    ? r.headline.trim().slice(0, 140)
    : undefined;
  const subheadline = typeof r.subheadline === 'string' && r.subheadline.trim()
    ? r.subheadline.trim().slice(0, 300)
    : undefined;
  const ctaLabel = typeof r.ctaLabel === 'string' && r.ctaLabel.trim()
    ? r.ctaLabel.trim().slice(0, 40)
    : undefined;

  const highlights = Array.isArray(r.highlights)
    ? r.highlights
        .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        .slice(0, 6)
        .map((h) => h.trim().slice(0, 80))
    : undefined;

  return {
    enabled: true,
    theme,
    ...(headline ? { headline } : {}),
    ...(subheadline ? { subheadline } : {}),
    ...(ctaLabel ? { ctaLabel } : {}),
    ...(typeof r.showGroupBuy === 'boolean' ? { showGroupBuy: r.showGroupBuy } : {}),
    ...(typeof r.showMortgageSection === 'boolean'
      ? { showMortgageSection: r.showMortgageSection }
      : {}),
    ...(highlights && highlights.length > 0 ? { highlights } : {}),
  };
}

export function sanitizeProjectAiKnowledgeConfig(
  raw: unknown
): ProjectAiKnowledgeConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const enabled = typeof r.enabled === 'boolean' ? r.enabled : true;
  const welcomeNote =
    typeof r.welcomeNote === 'string' && r.welcomeNote.trim()
      ? r.welcomeNote.trim().slice(0, 400)
      : undefined;
  const customKnowledge =
    typeof r.customKnowledge === 'string' && r.customKnowledge.trim()
      ? r.customKnowledge.trim().slice(0, 6000)
      : undefined;
  const suggestedPrompts = Array.isArray(r.suggestedPrompts)
    ? r.suggestedPrompts
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .slice(0, 4)
        .map((p) => p.trim().slice(0, 140))
    : undefined;

  if (
    enabled === true &&
    !welcomeNote &&
    !customKnowledge &&
    (!suggestedPrompts || suggestedPrompts.length === 0)
  ) {
    return undefined;
  }

  return {
    enabled,
    ...(welcomeNote ? { welcomeNote } : {}),
    ...(customKnowledge ? { customKnowledge } : {}),
    ...(suggestedPrompts && suggestedPrompts.length > 0 ? { suggestedPrompts } : {}),
  };
}

export function sanitizeProjectSeoConfig(
  raw: unknown
): ProjectSeoConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const normalizeSlug = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    return val
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/^\/?(projects|site)\//i, '')
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 128);
  };
  const canonicalSlug = normalizeSlug(r.canonicalSlug);
  const previousSlugs = Array.isArray(r.previousSlugs)
    ? Array.from(
        new Set(
          r.previousSlugs
            .map((entry) => normalizeSlug(entry))
            .filter(Boolean)
        )
      ).slice(0, 15)
    : [];
  if (!canonicalSlug && previousSlugs.length === 0) {
    return undefined;
  }
  return {
    ...(canonicalSlug ? { canonicalSlug } : {}),
    ...(previousSlugs.length > 0 ? { previousSlugs } : {}),
  };
}

function sanitizePropertyPayload(
  input: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>,
  uid: string,
  existingCreatedBy?: string,
  existingCreatedAt?: unknown
): Record<string, unknown> {
  const minPrice = Math.max(0, Number(input.minPrice) || 0);
  const maxPrice = Math.max(minPrice, Number(input.maxPrice) || minPrice);
  const minAreaSqFt = Math.max(0, Number(input.minAreaSqFt) || 0);
  const maxAreaSqFt = Math.max(minAreaSqFt, Number(input.maxAreaSqFt) || minAreaSqFt);

  const bhkOptions = (input.bhkOptions || [])
    .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
    .slice(0, FIELD_LIMITS.BHK_OPTIONS_MAX)
    .map((b) => b.trim().slice(0, 40));

  const categorizedAmenities = sanitizeCategorizedAmenities(input.categorizedAmenities);
  const flatInputAmenities = (input.amenities || [])
    .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
    .slice(0, FIELD_LIMITS.AMENITIES_MAX)
    .map((a) => a.trim().slice(0, 80));
  const amenities = categorizedAmenities
    ? mergeCategorizedIntoFlatAmenities(categorizedAmenities, flatInputAmenities)
    : flatInputAmenities;
  const specifications = sanitizeSpecificationsList(input.specifications);

  const paymentPlans = sanitizePaymentPlansList(input.paymentPlans);

  const clampBox = (box?: {
    xMin?: number;
    yMin?: number;
    xMax?: number;
    yMax?: number;
  }) => {
    if (!box || typeof box !== 'object') return undefined;
    const xMin = Math.max(0, Math.min(990, Math.round(Number(box.xMin) || 0)));
    const yMin = Math.max(0, Math.min(990, Math.round(Number(box.yMin) || 0)));
    const xMax = Math.max(xMin + 8, Math.min(1000, Math.round(Number(box.xMax) || 0)));
    const yMax = Math.max(yMin + 8, Math.min(1000, Math.round(Number(box.yMax) || 0)));
    if (xMax <= xMin || yMax <= yMin) return undefined;
    return { xMin, yMin, xMax, yMax };
  };

  const sanitizeTowersList = (rawTowers?: PropertyRecord['towers']) =>
    (rawTowers || []).slice(0, FIELD_LIMITS.TOWERS_MAX).map((t) => {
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
      const cleanPhaseName =
        typeof t.phaseName === 'string' && t.phaseName.trim()
          ? t.phaseName.trim().slice(0, 60)
          : undefined;
      const cleanReraId =
        typeof t.reraId === 'string' && t.reraId.trim()
          ? t.reraId.trim().slice(0, FIELD_LIMITS.RERA_MAX)
          : undefined;
      const layoutBounds = clampBox(t.layoutBounds);
      const layoutHotspots = Array.isArray(t.layoutHotspots)
        ? t.layoutHotspots
            .slice(0, 24)
            .map((h, hIdx) => {
              const box = clampBox(h);
              if (!box) return null;
              return {
                id: sanitizeId(h.id || `hs-${hIdx + 1}`),
                unitSeriesNumber: clampString(h.unitSeriesNumber, 24, `${hIdx + 1}`),
                towerName: clampString(h.towerName || t.name, 80, 'Tower'),
                ...(h.areaSqFt && Number(h.areaSqFt) > 0
                  ? { areaSqFt: Math.round(Number(h.areaSqFt)) }
                  : {}),
                ...(h.bhk?.trim() ? { bhk: clampString(h.bhk, 30) } : {}),
                ...(h.facing?.trim() ? { facing: clampString(h.facing, 30) } : {}),
                ...(h.configId?.trim() ? { configId: sanitizeId(h.configId) } : {}),
                ...(h.configLabel?.trim()
                  ? { configLabel: clampString(h.configLabel, 80) }
                  : {}),
                ...box,
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
        : undefined;

      return {
        name: clampString(t.name, 80, 'Tower'),
        ...(cleanPhaseName ? { phaseName: cleanPhaseName } : {}),
        ...(cleanReraId ? { reraId: cleanReraId } : {}),
        floors: Math.max(1, Number(t.floors) || 1),
        unitsPerFloor: Math.max(1, Number(t.unitsPerFloor) || 1),
        ...(t.liftsPerFloor !== undefined &&
        Number.isFinite(Number(t.liftsPerFloor)) &&
        Number(t.liftsPerFloor) >= 0
          ? { liftsPerFloor: Math.round(Number(t.liftsPerFloor)) }
          : {}),
        status: clampString(t.status, 60, 'Planned'),
        completionDate: clampString(t.completionDate, 60, 'TBD'),
        highlights: clampString(t.highlights, 200, ''),
        ...(cleanBaseRate ? { baseRatePerSqFt: cleanBaseRate } : {}),
        ...(Object.keys(planBaseRates).length > 0 ? { planBaseRates } : {}),
        ...(layoutBounds ? { layoutBounds } : {}),
        ...(layoutHotspots && layoutHotspots.length > 0 ? { layoutHotspots } : {}),
      };
    });

  const towers = sanitizeTowersList(input.towers);

  let remainingInlineConfigImgBudget = 420000;
  const takeBoundedConfigImage = (url?: string): string | undefined => {
    if (!url || url.length > FIELD_LIMITS.COVER_IMAGE_MAX) return undefined;
    if (!url.startsWith('data:')) return url;
    if (remainingInlineConfigImgBudget - url.length < 0) return undefined;
    remainingInlineConfigImgBudget -= url.length;
    return url;
  };

  const sanitizeRoomBounds = (raw: unknown): NormalizedLayoutBox | undefined => {
    if (!raw || typeof raw !== 'object') return undefined;
    const b = raw as Record<string, unknown>;
    const xMin = Math.max(0, Math.min(999, Math.round(Number(b.xMin))));
    const yMin = Math.max(0, Math.min(999, Math.round(Number(b.yMin))));
    const xMax = Math.max(xMin + 10, Math.min(1000, Math.round(Number(b.xMax))));
    const yMax = Math.max(yMin + 10, Math.min(1000, Math.round(Number(b.yMax))));
    if (
      !Number.isFinite(xMin) ||
      !Number.isFinite(yMin) ||
      !Number.isFinite(xMax) ||
      !Number.isFinite(yMax)
    ) {
      return undefined;
    }
    return { xMin, yMin, xMax, yMax };
  };

  const sanitizeWallSide = (val: unknown) =>
    val === 'top' || val === 'right' || val === 'bottom' || val === 'left' || val === 'none'
      ? val
      : undefined;

  const sanitizeCarpetRooms = (rooms?: FlatConfig['carpetAreaRooms']) => {
    if (!Array.isArray(rooms) || rooms.length === 0) return undefined;
    const cleaned = rooms
      .slice(0, 25)
      .map((r) => {
        const bounds = sanitizeRoomBounds(r.bounds);
        const doorSide = sanitizeWallSide(r.doorSide);
        const windowSide = sanitizeWallSide(r.windowSide);
        return {
          room: clampString(r.room, 60, 'Room'),
          dimensions: clampString(r.dimensions, 40, ''),
          areaSqFt: Math.max(0, Math.round(Number(r.areaSqFt) || 0)),
          ...(bounds ? { bounds } : {}),
          ...(doorSide ? { doorSide } : {}),
          ...(windowSide ? { windowSide } : {}),
          ...(r.isMainEntrance ? { isMainEntrance: true } : {}),
        };
      })
      .filter((r) => r.areaSqFt > 0);
    return cleaned.length > 0 ? cleaned : undefined;
  };

  const validCarpetSource = (src?: string): CarpetAreaSource | undefined =>
    src === 'floor_plan_dimensions' || src === 'brochure_stated' || src === 'estimated'
      ? src
      : undefined;

  const sanitizeFloorPlanLayoutAnalysis = (
    raw?: unknown
  ): FloorPlanLayoutAnalysis | undefined => {
    if (!raw || typeof raw !== 'object') return undefined;
    const r = raw as Record<string, unknown>;
    const summary = typeof r.summary === 'string' ? r.summary.trim().slice(0, 900) : '';
    const validCategories: FloorPlanAnalysisCategory[] = [
      'Space Efficiency',
      'Natural Light & Ventilation',
      'Zoning & Privacy',
      'Vastu & Orientation',
      'Circulation & Dead Space',
      'Balcony & Utility',
      'Dimensions & Furniture Fit',
      'Plot & Road Geometry',
    ];
    const normalizeCat = (cat: unknown): FloorPlanAnalysisCategory => {
      const s = typeof cat === 'string' ? cat.trim() : '';
      return validCategories.find((c) => c === s) || 'Space Efficiency';
    };
    const normalizePoints = (arr: unknown): FloorPlanAnalysisPoint[] => {
      if (!Array.isArray(arr)) return [];
      return arr
        .slice(0, 8)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const pt = item as Record<string, unknown>;
          const title = typeof pt.title === 'string' ? pt.title.trim().slice(0, 120) : '';
          const detail = typeof pt.detail === 'string' ? pt.detail.trim().slice(0, 500) : '';
          if (!title || !detail) return null;
          return {
            title,
            detail,
            category: normalizeCat(pt.category),
          };
        })
        .filter((x): x is FloorPlanAnalysisPoint => x !== null);
    };

    const strengths = normalizePoints(r.strengths);
    const limitations = normalizePoints(r.limitations);
    if (!summary || (strengths.length === 0 && limitations.length === 0)) {
      return undefined;
    }

    const practicalTips = Array.isArray(r.practicalTips)
      ? r.practicalTips
          .map((t) => (typeof t === 'string' ? t.trim().slice(0, 360) : ''))
          .filter(Boolean)
          .slice(0, 5)
      : [];

    return {
      summary,
      idealBuyerFit:
        typeof r.idealBuyerFit === 'string'
          ? r.idealBuyerFit.trim().slice(0, 420)
          : '',
      efficiencyVerdict:
        typeof r.efficiencyVerdict === 'string'
          ? r.efficiencyVerdict.trim().slice(0, 420)
          : '',
      strengths,
      limitations,
      practicalTips,
      vastuAndOrientationNote:
        typeof r.vastuAndOrientationNote === 'string'
          ? r.vastuAndOrientationNote.trim().slice(0, 600)
          : '',
      analysisMode:
        r.analysisMode === 'vision_and_specs' ? 'vision_and_specs' : 'specs_only',
      analyzedAt:
        typeof r.analyzedAt === 'string' && r.analyzedAt.trim()
          ? r.analyzedAt.trim().slice(0, 40)
          : new Date().toISOString(),
    };
  };

  const flatConfigs = (input.flatConfigs || [])
    .slice(0, FIELD_LIMITS.FLAT_CONFIGS_MAX)
    .map((f, idx) => {
      const floorPlanUrl = takeBoundedConfigImage(f.floorPlanUrl);
      const groundFloorPlanUrl = takeBoundedConfigImage(f.groundFloorPlanUrl);
      const firstFloorPlanUrl = takeBoundedConfigImage(f.firstFloorPlanUrl);
      const secondFloorPlanUrl = takeBoundedConfigImage(f.secondFloorPlanUrl);
      const carpetAreaRooms = sanitizeCarpetRooms(f.carpetAreaRooms);
      const carpetAreaSource = validCarpetSource(f.carpetAreaSource);
      const layoutAnalysis = sanitizeFloorPlanLayoutAnalysis(f.layoutAnalysis);
      const validAvailability =
        f.availabilityStatus === 'available' ||
        f.availabilityStatus === 'limited' ||
        f.availabilityStatus === 'sold_out' ||
        f.availabilityStatus === 'auto'
          ? f.availabilityStatus
          : undefined;
      return {
        id: sanitizeId(f.id || `unit-${idx + 1}`),
        label: clampString(f.label, FIELD_LIMITS.FLAT_LABEL_MAX, `Unit ${idx + 1}`),
        bhk: clampString(f.bhk, 30, '2 BHK'),
        carpetAreaSqFt: Math.max(0, Number(f.carpetAreaSqFt) || 0),
        superBuiltUpSqFt: Math.max(0, Number(f.superBuiltUpSqFt) || 0),
        facing: clampString(f.facing, 40, 'East'),
        bathrooms: Math.max(0, Number(f.bathrooms) || 0),
        balconies: Math.max(0, Number(f.balconies) || 0),
        basePrice: Math.max(0, Number(f.basePrice) || 0),
        allInclusivePrice: Math.max(0, Number(f.allInclusivePrice) || 0),
        priceFormatted: clampString(f.priceFormatted, 50, 'On Request'),
        ...(validAvailability && validAvailability !== 'auto'
          ? { availabilityStatus: validAvailability }
          : {}),
        ...(floorPlanUrl ? { floorPlanUrl } : {}),
        ...(f.floorPlanGroup?.trim()
          ? { floorPlanGroup: clampString(f.floorPlanGroup, 80) }
          : {}),
        ...(f.unitSeries?.trim() ? { unitSeries: clampString(f.unitSeries, 80) } : {}),
        ...(f.villaType?.trim() ? { villaType: clampString(f.villaType, 30) } : {}),
        ...(typeof f.hasMaidRoom === 'boolean' ? { hasMaidRoom: f.hasMaidRoom } : {}),
        ...(typeof f.hasHomeTheater === 'boolean'
          ? { hasHomeTheater: f.hasHomeTheater }
          : {}),
        ...(groundFloorPlanUrl ? { groundFloorPlanUrl } : {}),
        ...(firstFloorPlanUrl ? { firstFloorPlanUrl } : {}),
        ...(secondFloorPlanUrl ? { secondFloorPlanUrl } : {}),
        ...(f.plotSizeSqYards !== undefined &&
        Number.isFinite(Number(f.plotSizeSqYards)) &&
        Number(f.plotSizeSqYards) > 0
          ? { plotSizeSqYards: Math.round(Number(f.plotSizeSqYards)) }
          : {}),
        ...(typeof f.isCornerUnit === 'boolean' ? { isCornerUnit: f.isCornerUnit } : {}),
        ...(f.roadWidthFt !== undefined &&
        Number.isFinite(Number(f.roadWidthFt)) &&
        Number(f.roadWidthFt) > 0
          ? { roadWidthFt: Math.round(Number(f.roadWidthFt)) }
          : {}),
        ...(carpetAreaRooms ? { carpetAreaRooms } : {}),
        ...(carpetAreaSource ? { carpetAreaSource } : {}),
        ...(layoutAnalysis ? { layoutAnalysis } : {}),
      };
    });

  const locationHighlights = (input.locationHighlights || [])
    .slice(0, FIELD_LIMITS.LOCATION_HIGHLIGHTS_MAX)
    .map((h) => ({
      category: clampString(h.category, 40, 'Landmark'),
      name: clampString(h.name, 100, 'Nearby Landmark'),
      distance: clampString(h.distance, 40, ''),
      travelTime: clampString(h.travelTime, 40, ''),
    }));

  const builderPlanPricing = sanitizePlanPricingMap(input.costSheet?.builderPlanPricing);
  const amenitiesFee = clampString(input.costSheet?.amenitiesFee, 120, '');
  const infraFee = clampString(input.costSheet?.infraFee, 120, '');
  const microsite = sanitizeMicrositeConfig(input.microsite ?? input.costSheet?.microsite);
  const aiKnowledge = sanitizeProjectAiKnowledgeConfig(
    input.aiKnowledge ?? input.costSheet?.aiKnowledge
  );
  const seo = sanitizeProjectSeoConfig(input.seo ?? input.costSheet?.seo);

  const costSheet: Record<string, unknown> = {
    baseRatePerSqFt: clampString(input.costSheet?.baseRatePerSqFt, 80, 'On Request'),
    floorRiseCharge: clampString(input.costSheet?.floorRiseCharge, 120, 'As applicable'),
    plcNotes: clampString(input.costSheet?.plcNotes, 160, 'Standard'),
    carParkingFee: clampString(input.costSheet?.carParkingFee, 120, 'Included / Optional'),
    clubhouseFee: clampString(input.costSheet?.clubhouseFee, 120, 'Included'),
    ...(amenitiesFee ? { amenitiesFee } : {}),
    ...(infraFee ? { infraFee } : {}),
    gstNotes: clampString(input.costSheet?.gstNotes, 120, 'As per prevailing norms'),
    stampDutyNotes: clampString(input.costSheet?.stampDutyNotes, 120, 'At actuals'),
    otherCharges: clampString(input.costSheet?.otherCharges, 200, 'None'),
    paymentSchedule: (input.costSheet?.paymentSchedule || []).slice(0, 15).map((p) => ({
      milestone: clampString(p.milestone, 100, 'Milestone'),
      percentage: clampString(p.percentage, 30, '10%'),
      notes: clampString(p.notes, 160, ''),
    })),
    ...(builderPlanPricing ? { builderPlanPricing } : {}),
    ...(microsite ? { microsite } : {}),
    ...(aiKnowledge ? { aiKnowledge } : {}),
    ...(seo ? { seo } : {}),
  };

  const coverImage =
    input.coverImage && input.coverImage.length <= FIELD_LIMITS.COVER_IMAGE_MAX
      ? input.coverImage
      : '/src/assets/images/elevation_skyline_residences_1795283065022.jpg';

  const lat = Math.min(90, Math.max(-90, Number(input.lat) || 17.3924));
  const lng = Math.min(180, Math.max(-180, Number(input.lng) || 78.3324));

  const rawTitle = clampString(input.title, FIELD_LIMITS.TITLE_MAX, 'Untitled Development');
  const safeTitle = rawTitle.length >= 2 ? rawTitle : `${rawTitle} Project`.trim().slice(0, FIELD_LIMITS.TITLE_MAX);
  const rawAddress = clampString(input.address, FIELD_LIMITS.ADDRESS_MAX, 'Project Address');
  const safeAddress = rawAddress.length >= 2 ? rawAddress : `${rawAddress} Site`.trim().slice(0, FIELD_LIMITS.ADDRESS_MAX);

  const validPropertyType = VALID_PROPERTY_TYPES.includes(input.propertyType)
    ? input.propertyType
    : 'Apartment';
  const validPossessionStatus =
    input.possessionStatus === 'Ready to Move' ||
    input.possessionStatus === 'Under Construction' ||
    input.possessionStatus === 'New Launch'
      ? input.possessionStatus
      : 'Under Construction';
  const validPublishStatus: PublishStatus =
    input.publishStatus === 'published' ||
    input.publishStatus === 'draft' ||
    input.publishStatus === 'sold_out'
      ? input.publishStatus
      : 'draft';

  const payload: Record<string, unknown> = {
    id: sanitizeId(input.id),
    title: safeTitle,
    developer: clampString(input.developer, FIELD_LIMITS.DEVELOPER_MAX, 'Developer'),
    propertyType: validPropertyType,
    possessionStatus: validPossessionStatus,
    publishStatus: validPublishStatus,
    address: safeAddress,
    locality: clampString(input.locality, FIELD_LIMITS.LOCALITY_MAX, 'Unspecified'),
    city: clampString(input.city, FIELD_LIMITS.CITY_MAX, 'Hyderabad'),
    lat,
    lng,
    currency: clampString(input.currency, FIELD_LIMITS.CURRENCY_MAX, 'INR'),
    minPrice,
    maxPrice,
    priceDisplay: clampString(input.priceDisplay, FIELD_LIMITS.PRICE_DISPLAY_MAX, 'Price on Request'),
    minAreaSqFt,
    maxAreaSqFt,
    totalUnits: Math.max(0, Math.round(Number(input.totalUnits) || 0)),
    totalTowers: Math.max(0, Math.round(Number(input.totalTowers) || 0)),
    coverImage,
    bhkOptions,
    towers,
    flatConfigs,
    costSheet,
    locationHighlights,
    amenities,
    createdBy: existingCreatedBy || uid,
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.reraId?.trim()) {
    payload.reraId = clampString(input.reraId, FIELD_LIMITS.RERA_MAX);
  }
  if (input.description?.trim()) {
    payload.description = clampString(input.description, FIELD_LIMITS.DESCRIPTION_MAX);
  }
  if (input.landExtent?.trim()) {
    payload.landExtent = clampString(input.landExtent, FIELD_LIMITS.LAND_EXTENT_MAX);
  }
  if (Array.isArray(input.roadWidthsFt) && input.roadWidthsFt.length > 0) {
    const cleanRoads = Array.from(
      new Set(
        input.roadWidthsFt
          .map((n) => Math.round(Number(n)))
          .filter((n) => Number.isFinite(n) && n > 0 && n <= 300)
      )
    )
      .sort((a, b) => a - b)
      .slice(0, FIELD_LIMITS.ROAD_WIDTHS_MAX);
    if (cleanRoads.length > 0) {
      payload.roadWidthsFt = cleanRoads;
    }
  }
  if (typeof input.hasClubhouse === 'boolean') {
    payload.hasClubhouse = input.hasClubhouse;
  }
  if (input.isGroupBuyEnabled === true) {
    payload.isGroupBuyEnabled = true;
    if (input.groupBuyMaxSavings?.trim()) {
      payload.groupBuyMaxSavings = clampString(input.groupBuyMaxSavings, 40);
    }
  }
  if (input.googleMapsUrl?.trim()) {
    payload.googleMapsUrl = clampString(
      input.googleMapsUrl,
      FIELD_LIMITS.GOOGLE_MAPS_URL_MAX
    );
  }
  if (input.virtualTourUrl?.trim()) {
    payload.virtualTourUrl = clampString(
      input.virtualTourUrl,
      FIELD_LIMITS.VIRTUAL_TOUR_URL_MAX
    );
  }
  if (input.walkthroughVideoUrl?.trim()) {
    payload.walkthroughVideoUrl = clampString(
      input.walkthroughVideoUrl,
      FIELD_LIMITS.WALKTHROUGH_VIDEO_URL_MAX
    );
  }
  if (paymentPlans.length > 0) {
    payload.paymentPlans = paymentPlans;
  }
  if (categorizedAmenities) {
    payload.categorizedAmenities = categorizedAmenities;
  }
  if (specifications) {
    payload.specifications = specifications;
  }
  if (Array.isArray(input.approvedBanks) && input.approvedBanks.length > 0) {
    const cleanBanks = Array.from(
      new Set(
        input.approvedBanks
          .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          .map((b) => b.trim().slice(0, 60))
      )
    ).slice(0, FIELD_LIMITS.APPROVED_BANKS_MAX);
    if (cleanBanks.length > 0) {
      payload.approvedBanks = cleanBanks;
    }
  }
  if (input.builderAbout?.trim()) {
    payload.builderAbout = clampString(
      input.builderAbout,
      FIELD_LIMITS.BUILDER_ABOUT_MAX
    );
  }
  if (
    input.builderExperienceYears !== undefined &&
    Number.isFinite(Number(input.builderExperienceYears)) &&
    Number(input.builderExperienceYears) > 0
  ) {
    payload.builderExperienceYears = Math.min(
      150,
      Math.max(1, Math.round(Number(input.builderExperienceYears)))
    );
  }
  if (Array.isArray(input.builderLocations) && input.builderLocations.length > 0) {
    const cleanLocations = Array.from(
      new Set(
        input.builderLocations
          .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
          .map((l) => l.trim().slice(0, 60))
      )
    ).slice(0, FIELD_LIMITS.BUILDER_LOCATIONS_MAX);
    if (cleanLocations.length > 0) {
      payload.builderLocations = cleanLocations;
    }
  }
  if (Array.isArray(input.pros) && input.pros.length > 0) {
    const cleanPros = input.pros
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, FIELD_LIMITS.PROS_CONS_MAX)
      .map((item) => item.trim().slice(0, FIELD_LIMITS.PRO_CON_ITEM_MAX));
    if (cleanPros.length > 0) {
      payload.pros = cleanPros;
    }
  }
  if (Array.isArray(input.cons) && input.cons.length > 0) {
    const cleanCons = input.cons
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, FIELD_LIMITS.PROS_CONS_MAX)
      .map((item) => item.trim().slice(0, FIELD_LIMITS.PRO_CON_ITEM_MAX));
    if (cleanCons.length > 0) {
      payload.cons = cleanCons;
    }
  }
  if (Array.isArray(input.faqs) && input.faqs.length > 0) {
    const cleanFaqs: PropertyFaqItem[] = input.faqs
      .filter(
        (item): item is PropertyFaqItem =>
          Boolean(item) &&
          typeof item.question === 'string' &&
          item.question.trim().length > 0 &&
          typeof item.answer === 'string' &&
          item.answer.trim().length > 0
      )
      .slice(0, FIELD_LIMITS.FAQS_MAX)
      .map((item, idx) => ({
        id: sanitizeId(item.id || `faq-${idx + 1}`),
        question: clampString(item.question, FIELD_LIMITS.FAQ_QUESTION_MAX, 'Question'),
        answer: clampString(item.answer, FIELD_LIMITS.FAQ_ANSWER_MAX, ''),
        ...(item.source === 'admin' ||
        item.source === 'override' ||
        item.source === 'custom'
          ? { source: item.source }
          : {}),
      }));
    if (cleanFaqs.length > 0) {
      payload.faqs = cleanFaqs;
    }
  }
  if (input.brochureFileName?.trim()) {
    payload.brochureFileName = clampString(input.brochureFileName, FIELD_LIMITS.FILE_NAME_MAX);
  }
  if (input.costSheetFileName?.trim()) {
    payload.costSheetFileName = clampString(input.costSheetFileName, FIELD_LIMITS.FILE_NAME_MAX);
  }

  return payload;
}

function normalizeCoord(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num === 0) return fallback;
  return Math.min(max, Math.max(min, num));
}

function normalizePropertyDoc(id: string, raw: PropertyRecord): PropertyRecord {
  const normalizedPlans = sanitizePaymentPlansList(raw.paymentPlans);
  const categorizedAmenities = sanitizeCategorizedAmenities(raw.categorizedAmenities);
  const specifications = sanitizeSpecificationsList(raw.specifications);
  const microsite = sanitizeMicrositeConfig(raw.microsite ?? raw.costSheet?.microsite);
  const aiKnowledge = sanitizeProjectAiKnowledgeConfig(
    raw.aiKnowledge ?? raw.costSheet?.aiKnowledge
  );
  const seo = sanitizeProjectSeoConfig(raw.seo ?? raw.costSheet?.seo);
  return {
    ...raw,
    id,
    lat: normalizeCoord(raw.lat, 17.3924, -90, 90),
    lng: normalizeCoord(raw.lng, 78.3324, -180, 180),
    ...(normalizedPlans.length > 0 ? { paymentPlans: normalizedPlans } : {}),
    ...(categorizedAmenities ? { categorizedAmenities } : {}),
    ...(specifications ? { specifications } : {}),
    ...(microsite ? { microsite } : {}),
    ...(aiKnowledge ? { aiKnowledge } : {}),
    ...(seo ? { seo } : {}),
  };
}

const propertyByIdListeners = new Map<string, Set<(property: PropertyRecord | null) => void>>();

function emitToPropertyByIdSubscribers(
  propertyId: string,
  property: PropertyRecord | null
): void {
  const listeners = propertyByIdListeners.get(propertyId);
  if (!listeners) return;
  listeners.forEach((cb) => cb(property));
}

export async function fetchPublishedPropertiesPage(options?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData, DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<PropertyPageResult> {
  const pageSize = Math.max(1, Math.min(50, options?.pageSize ?? PROPERTIES_PAGE_SIZE));
  const cursor = options?.cursor ?? null;
  const forceRefresh = Boolean(options?.forceRefresh);
  const path = 'properties';
  const now = Date.now();

  if (!cursor && !forceRefresh) {
    if (
      publishedPageCache &&
      publishedPageCache.fetchedAt > 0 &&
      now - publishedPageCache.fetchedAt < READ_CACHE_TTL_MS
    ) {
      return {
        items: publishedPageCache.data,
        nextCursor: publishedPageCache.nextCursor,
        hasMore: publishedPageCache.hasMore,
        fromCache: true,
        cachedAt: publishedPageCache.fetchedAt,
        error: null,
      };
    }

    const stored = loadPropertyEnvelopeFromStorage(PUBLISHED_PROPERTIES_STORAGE_KEY);
    if (
      stored.items.length > 0 &&
      stored.cachedAt > 0 &&
      now - stored.cachedAt < READ_CACHE_TTL_MS
    ) {
      publishedPageCache = {
        data: stored.items,
        fetchedAt: stored.cachedAt,
        hasMore: stored.hasMore,
        nextCursor: null,
      };
      seedPropertyByIdCacheFromList(stored.items, stored.cachedAt);
      return {
        items: stored.items,
        nextCursor: null,
        hasMore: stored.hasMore,
        fromCache: true,
        cachedAt: stored.cachedAt,
        error: null,
      };
    }

    if (now < firestoreQuotaCooldownUntil && lastQuotaUiError) {
      const cached = getCachedPublishedProperties();
      return {
        items: cached,
        nextCursor: null,
        hasMore: false,
        fromCache: true,
        error: lastQuotaUiError,
      };
    }

    if (publishedPageInFlight) {
      return publishedPageInFlight;
    }
  }

  const runFetch = async (): Promise<PropertyPageResult> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const offlineErr = classifyFirestoreError(
          new Error('Client is offline.'),
          OperationType.LIST,
          path
        );
        const cached = cursor ? [] : getCachedPublishedProperties();
        return {
          items: cached,
          nextCursor: cursor,
          hasMore: Boolean(cursor),
          fromCache: true,
          error: offlineErr,
        };
      }

      const constraints = [
        where('publishStatus', '==', 'published'),
        limit(pageSize),
        ...(cursor ? [startAfter(cursor)] : []),
      ];
      const q = query(collection(db, path), ...constraints);
      const snap = await getDocs(q);

      const items = snap.docs.map((d) =>
        normalizePropertyDoc(d.id, d.data() as PropertyRecord)
      );

      // Avoid treating an empty cold local persistence snapshot while offline as authoritative empty DB
      if (!cursor && items.length === 0 && snap.metadata.fromCache) {
        const stored = getCachedPublishedProperties();
        if (stored.length > 0) {
          return {
            items: stored,
            nextCursor: null,
            hasMore: false,
            fromCache: true,
            error: classifyFirestoreError(
              new Error('Client is offline or using stale offline cache.'),
              OperationType.LIST,
              path
            ),
          };
        }
      }

      firestoreQuotaCooldownUntil = 0;
      lastQuotaUiError = null;
      const fetchedAt = Date.now();
      const nextCursor =
        snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null;
      const hasMore = snap.docs.length === pageSize;

      if (!cursor) {
        publishedPageCache = {
          data: items,
          fetchedAt,
          hasMore,
          nextCursor,
        };
        savePropertyEnvelopeToStorage(PUBLISHED_PROPERTIES_STORAGE_KEY, {
          cachedAt: fetchedAt,
          hasMore,
          items,
        });
      } else {
        const existing = publishedPageCache?.data ?? [];
        const existingIds = new Set(existing.map((p) => p.id));
        const merged = [...existing, ...items.filter((p) => !existingIds.has(p.id))];
        publishedPageCache = {
          data: merged,
          fetchedAt,
          hasMore,
          nextCursor,
        };
        savePropertyEnvelopeToStorage(PUBLISHED_PROPERTIES_STORAGE_KEY, {
          cachedAt: fetchedAt,
          hasMore,
          items: merged,
        });
      }

      seedPropertyByIdCacheFromList(items, fetchedAt);
      items.forEach((item) => emitToPropertyByIdSubscribers(item.id, item));

      return {
        items,
        nextCursor,
        hasMore,
        fromCache: snap.metadata.fromCache,
        cachedAt: fetchedAt,
        error: null,
      };
    } catch (error) {
      const uiError = classifyFirestoreError(error, OperationType.LIST, path);
      if (uiError.kind === 'quota-exceeded') {
        firestoreQuotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
        lastQuotaUiError = uiError;
      }
      console.warn('Firestore published properties read error:', uiError.message);
      const cached = cursor ? [] : getCachedPublishedProperties();
      return {
        items: cached,
        nextCursor: cursor,
        hasMore: Boolean(cursor),
        fromCache: cached.length > 0,
        error: uiError,
      };
    } finally {
      if (!cursor) {
        publishedPageInFlight = null;
      }
    }
  };

  if (!cursor) {
    publishedPageInFlight = runFetch();
    return publishedPageInFlight;
  }
  return runFetch();
}

export async function fetchAdminPropertiesPage(options?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData, DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<PropertyPageResult> {
  const pageSize = Math.max(1, Math.min(50, options?.pageSize ?? PROPERTIES_PAGE_SIZE));
  const cursor = options?.cursor ?? null;
  const forceRefresh = Boolean(options?.forceRefresh);
  const path = 'properties';
  const now = Date.now();

  if (!cursor && !forceRefresh) {
    if (
      adminPageCache &&
      adminPageCache.fetchedAt > 0 &&
      now - adminPageCache.fetchedAt < READ_CACHE_TTL_MS
    ) {
      return {
        items: adminPageCache.data,
        nextCursor: adminPageCache.nextCursor,
        hasMore: adminPageCache.hasMore,
        fromCache: true,
        cachedAt: adminPageCache.fetchedAt,
        error: null,
      };
    }

    const stored = loadPropertyEnvelopeFromStorage(ADMIN_PROPERTIES_STORAGE_KEY);
    if (
      stored.items.length > 0 &&
      stored.cachedAt > 0 &&
      now - stored.cachedAt < READ_CACHE_TTL_MS
    ) {
      adminPageCache = {
        data: stored.items,
        fetchedAt: stored.cachedAt,
        hasMore: stored.hasMore,
        nextCursor: null,
      };
      seedPropertyByIdCacheFromList(stored.items, stored.cachedAt);
      return {
        items: stored.items,
        nextCursor: null,
        hasMore: stored.hasMore,
        fromCache: true,
        cachedAt: stored.cachedAt,
        error: null,
      };
    }

    if (now < firestoreQuotaCooldownUntil && lastQuotaUiError) {
      const cached = getCachedAdminProperties();
      return {
        items: cached,
        nextCursor: null,
        hasMore: false,
        fromCache: true,
        error: lastQuotaUiError,
      };
    }

    if (adminPageInFlight) {
      return adminPageInFlight;
    }
  }

  const runFetch = async (): Promise<PropertyPageResult> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const offlineErr = classifyFirestoreError(
          new Error('Client is offline.'),
          OperationType.LIST,
          path
        );
        const cached = cursor ? [] : getCachedAdminProperties();
        return {
          items: cached,
          nextCursor: cursor,
          hasMore: Boolean(cursor),
          fromCache: true,
          error: offlineErr,
        };
      }

      const q = query(
        collection(db, path),
        orderBy(documentId()),
        limit(pageSize),
        ...(cursor ? [startAfter(cursor)] : [])
      );
      const snap = await getDocs(q);
      const items = snap.docs.map((d) =>
        normalizePropertyDoc(d.id, d.data() as PropertyRecord)
      );

      if (!cursor && items.length === 0 && snap.metadata.fromCache) {
        const stored = getCachedAdminProperties();
        if (stored.length > 0) {
          return {
            items: stored,
            nextCursor: null,
            hasMore: false,
            fromCache: true,
            error: classifyFirestoreError(
              new Error('Client is offline or using stale offline cache.'),
              OperationType.LIST,
              path
            ),
          };
        }
      }

      firestoreQuotaCooldownUntil = 0;
      lastQuotaUiError = null;
      const fetchedAt = Date.now();
      const nextCursor =
        snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null;
      const hasMore = snap.docs.length === pageSize;

      const mergedAdmin = !cursor
        ? items
        : (() => {
            const existing = adminPageCache?.data ?? [];
            const existingIds = new Set(existing.map((p) => p.id));
            return [...existing, ...items.filter((p) => !existingIds.has(p.id))];
          })();

      adminPageCache = {
        data: mergedAdmin,
        fetchedAt,
        hasMore,
        nextCursor,
      };
      savePropertyEnvelopeToStorage(ADMIN_PROPERTIES_STORAGE_KEY, {
        cachedAt: fetchedAt,
        hasMore,
        items: mergedAdmin,
      });

      const publishedSubset = mergedAdmin.filter(
        (p) => p.publishStatus === 'published'
      );
      if (publishedSubset.length > 0 || !hasMore) {
        publishedPageCache = {
          data: publishedSubset,
          fetchedAt,
          hasMore,
          nextCursor: null,
        };
        savePropertyEnvelopeToStorage(PUBLISHED_PROPERTIES_STORAGE_KEY, {
          cachedAt: fetchedAt,
          hasMore,
          items: publishedSubset,
        });
      }

      seedPropertyByIdCacheFromList(items, fetchedAt);
      items.forEach((item) => emitToPropertyByIdSubscribers(item.id, item));

      return {
        items,
        nextCursor,
        hasMore,
        fromCache: snap.metadata.fromCache,
        cachedAt: fetchedAt,
        error: null,
      };
    } catch (error) {
      const uiError = classifyFirestoreError(error, OperationType.LIST, path);
      if (uiError.kind === 'quota-exceeded') {
        firestoreQuotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
        lastQuotaUiError = uiError;
      }
      console.warn('Firestore admin properties read error:', uiError.message);
      const cached = cursor ? [] : getCachedAdminProperties();
      return {
        items: cached,
        nextCursor: cursor,
        hasMore: Boolean(cursor),
        fromCache: cached.length > 0,
        error: uiError,
      };
    } finally {
      if (!cursor) {
        adminPageInFlight = null;
      }
    }
  };

  if (!cursor) {
    adminPageInFlight = runFetch();
    return adminPageInFlight;
  }
  return runFetch();
}

export async function fetchPropertyMedia(
  propertyId: string,
  isAdmin: boolean,
  options?: { forceRefresh?: boolean }
): Promise<PropertyMediaItem[]> {
  const cleanPropertyId = sanitizeId(propertyId);
  const path = `properties/${cleanPropertyId}/media`;
  const cacheKey = `${cleanPropertyId}::${isAdmin ? 'admin' : 'public'}`;
  const cached = propertyMediaCache.get(cacheKey);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  const existingPromise = propertyMediaInFlight.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const request = (async (): Promise<PropertyMediaItem[]> => {
    try {
      const ref = collection(db, 'properties', cleanPropertyId, 'media');
      const q = isAdmin ? ref : query(ref, where('publishStatus', '==', 'published'));
      const snap = await getDocs(q);
      const items = snap.docs
        .map((d) => ({ ...(d.data() as PropertyMediaItem), id: d.id }))
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      propertyMediaCache.set(cacheKey, { data: items, fetchedAt: Date.now() });
      return items;
    } catch (error) {
      if (isQuotaError(error)) {
        firestoreQuotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
        lastQuotaUiError = classifyFirestoreError(error, OperationType.LIST, path);
      }
      if (cached && cached.data.length > 0) {
        console.warn('Firestore media read failed — returning previously cached media.', error);
        return cached.data;
      }
      if (isQuotaError(error) || isOfflineOrUnavailableError(error)) {
        throw new Error(
          formatFirestoreErrorMessage(
            error,
            'Unable to load property media from Firestore.'
          )
        );
      }
      handleFirestoreError(error, OperationType.LIST, path);
    } finally {
      propertyMediaInFlight.delete(cacheKey);
    }
  })();

  propertyMediaInFlight.set(cacheKey, request);
  return request;
}

const VALID_PROPERTY_TYPES: PropertyType[] = [
  'Apartment',
  'Villa',
  'Penthouse',
  'Plot',
  'Mixed-Use',
];

function sanitizeOptionalPaymentPlans(
  raw: unknown
): PaymentPlanOption[] | undefined {
  const cleaned = sanitizePaymentPlansList(raw);
  return cleaned.length > 0 ? cleaned : undefined;
}

function mapPropertyUnitDoc(
  d: QueryDocumentSnapshot<DocumentData, DocumentData>,
  cleanPropertyId: string
): Partial<PropertyUnitItem> {
  const data = d.data() as Record<string, unknown>;
  const status: UnitAvailabilityStatus =
    data.status === 'sold'
      ? 'sold'
      : data.status === 'reserved'
        ? 'reserved'
        : 'available';

  const unitCategory = VALID_PROPERTY_TYPES.includes(data.unitCategory as PropertyType)
    ? (data.unitCategory as PropertyType)
    : undefined;
  const sellerType = (UNIT_SELLER_CATEGORIES as readonly string[]).includes(
    String(data.sellerType || '')
  )
    ? (data.sellerType as UnitSellerCategory)
    : undefined;
  const ownerName =
    typeof data.ownerName === 'string' && data.ownerName.trim()
      ? data.ownerName.trim()
      : undefined;
  const paymentPlans = sanitizeOptionalPaymentPlans(data.paymentPlans);
  const pricingMatrix = sanitizeUnitPricingMatrix(data.pricingMatrix);

  return {
    id: d.id,
    propertyId: cleanPropertyId,
    publishStatus: (data.publishStatus as PublishStatus) || 'published',
    unitNumber:
      typeof data.unitNumber === 'string' ? data.unitNumber : d.id,
    blockName:
      typeof data.blockName === 'string' ? data.blockName : 'Tower',
    floorNumber: Math.max(0, Number(data.floorNumber) || 0),
    status,
    ...(unitCategory ? { unitCategory } : {}),
    ...(sellerType ? { sellerType } : {}),
    ...(ownerName ? { ownerName } : {}),
    ...(paymentPlans ? { paymentPlans } : {}),
    ...(typeof data.configId === 'string' && data.configId ? { configId: data.configId } : {}),
    ...(typeof data.configLabel === 'string' && data.configLabel ? { configLabel: data.configLabel } : {}),
    ...(typeof data.bhk === 'string' && data.bhk ? { bhk: data.bhk } : {}),
    ...(typeof data.areaSqFt === 'number' && Number.isFinite(data.areaSqFt)
      ? { areaSqFt: Math.max(0, data.areaSqFt) }
      : {}),
    ...(typeof data.plotSizeSqYards === 'number' && Number.isFinite(data.plotSizeSqYards)
      ? { plotSizeSqYards: Math.max(0, data.plotSizeSqYards) }
      : {}),
    ...(typeof data.facing === 'string' && data.facing ? { facing: data.facing } : {}),
    ...(typeof data.price === 'number' && Number.isFinite(data.price)
      ? { price: Math.max(0, data.price) }
      : {}),
    ...(typeof data.priceFormatted === 'string' && data.priceFormatted
      ? { priceFormatted: data.priceFormatted }
      : {}),
    ...(typeof data.notes === 'string' && data.notes ? { notes: data.notes } : {}),
    ...(pricingMatrix ? { pricingMatrix } : {}),
    isPersisted: true,
    createdBy:
      typeof data.createdBy === 'string' ? data.createdBy : undefined,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function fetchPropertyById(
  propertyId: string,
  options?: { forceRefresh?: boolean }
): Promise<PropertyRecord | null> {
  const cleanPropertyId = sanitizeId(propertyId);
  const path = `properties/${cleanPropertyId}`;
  const cached = propertyByIdCache.get(cleanPropertyId);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  if (!options?.forceRefresh) {
    const cachedFromList =
      getCachedAdminProperties().find((p) => p.id === cleanPropertyId) ??
      getCachedPublishedProperties().find((p) => p.id === cleanPropertyId) ??
      null;
    if (cachedFromList) {
      propertyByIdCache.set(cleanPropertyId, { data: cachedFromList, fetchedAt: Date.now() });
      return cachedFromList;
    }
  }

  if (!options?.forceRefresh && Date.now() < firestoreQuotaCooldownUntil) {
    if (cached?.data) return cached.data;
    if (lastQuotaUiError) {
      throw new Error(lastQuotaUiError.message);
    }
  }

  const existingPromise = propertyByIdInFlight.get(cleanPropertyId);
  if (existingPromise) {
    return existingPromise;
  }

  const request = (async (): Promise<PropertyRecord | null> => {
    try {
      const snap = await getDoc(doc(db, 'properties', cleanPropertyId));
      const record = snap.exists()
        ? normalizePropertyDoc(snap.id, snap.data() as PropertyRecord)
        : null;
      propertyByIdCache.set(cleanPropertyId, { data: record, fetchedAt: Date.now() });
      return record;
    } catch (error) {
      if (isQuotaError(error)) {
        firestoreQuotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
        lastQuotaUiError = classifyFirestoreError(error, OperationType.GET, path);
      }
      if (cached?.data) {
        return cached.data;
      }
      if (isQuotaError(error) || isOfflineOrUnavailableError(error)) {
        throw new Error(
          formatFirestoreErrorMessage(
            error,
            'Unable to load property from Firestore.'
          )
        );
      }
      handleFirestoreError(error, OperationType.GET, path);
    } finally {
      propertyByIdInFlight.delete(cleanPropertyId);
    }
  })();

  propertyByIdInFlight.set(cleanPropertyId, request);
  return request;
}

export function subscribePropertyById(
  propertyId: string,
  callback: (property: PropertyRecord | null) => void
): () => void {
  const cleanPropertyId = sanitizeId(propertyId);
  let set = propertyByIdListeners.get(cleanPropertyId);
  if (!set) {
    set = new Set();
    propertyByIdListeners.set(cleanPropertyId, set);
  }
  set.add(callback);

  // Use cached/shared collection listener data instead of opening a duplicate per-document onSnapshot listener
  const cached = propertyByIdCache.get(cleanPropertyId);
  if (cached?.data) {
    callback(cached.data);
  } else {
    void fetchPropertyById(cleanPropertyId).then((record) => {
      if (propertyByIdListeners.get(cleanPropertyId)?.has(callback)) {
        callback(record);
      }
    }).catch(() => {
      // Handled inside fetchPropertyById
    });
  }

  return () => {
    const currentSet = propertyByIdListeners.get(cleanPropertyId);
    if (!currentSet) return;
    currentSet.delete(callback);
    if (currentSet.size === 0) {
      propertyByIdListeners.delete(cleanPropertyId);
    }
  };
}

export async function fetchPropertyUnits(
  propertyId: string,
  isAdmin: boolean,
  options?: { forceRefresh?: boolean }
): Promise<Partial<PropertyUnitItem>[]> {
  const cleanPropertyId = sanitizeId(propertyId);
  const path = `properties/${cleanPropertyId}/units`;
  const cacheKey = `${cleanPropertyId}::${isAdmin ? 'admin' : 'public'}`;
  const cached = propertyUnitsCache.get(cacheKey);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  const existingPromise = propertyUnitsInFlight.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const request = (async (): Promise<Partial<PropertyUnitItem>[]> => {
    try {
      const ref = collection(db, 'properties', cleanPropertyId, 'units');
      const q = isAdmin ? ref : query(ref, where('publishStatus', '==', 'published'));
      const snap = await getDocs(q);
      const units = snap.docs.map((d) => mapPropertyUnitDoc(d, cleanPropertyId));
      propertyUnitsCache.set(cacheKey, { data: units, fetchedAt: Date.now() });
      return units;
    } catch (error) {
      if (isQuotaError(error) || isOfflineOrUnavailableError(error)) {
        console.warn('Firestore units read bypassed (quota/offline) — returning cached/empty units.');
        return cached?.data ?? [];
      }
      handleFirestoreError(error, OperationType.LIST, path);
    } finally {
      propertyUnitsInFlight.delete(cacheKey);
    }
  })();

  propertyUnitsInFlight.set(cacheKey, request);
  return request;
}

export function subscribePropertyUnits(
  propertyId: string,
  isAdmin: boolean,
  callback: (units: Partial<PropertyUnitItem>[]) => void
): () => void {
  const cleanPropertyId = sanitizeId(propertyId);
  const cacheKey = `${cleanPropertyId}::${isAdmin ? 'admin' : 'public'}`;
  let active = true;

  const cached = propertyUnitsCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS) {
    callback(cached.data);
  } else {
    void fetchPropertyUnits(cleanPropertyId, isAdmin)
      .then((units) => {
        if (active) callback(units);
      })
      .catch(() => {
        if (active) callback(propertyUnitsCache.get(cacheKey)?.data ?? []);
      });
  }

  const unsubCache = subscribePropertyCacheUpdates((event) => {
    if (!active) return;
    if (event.type === 'invalidate' && event.propertyId === cleanPropertyId) {
      void fetchPropertyUnits(cleanPropertyId, isAdmin, { forceRefresh: true })
        .then((units) => {
          if (active) callback(units);
        })
        .catch(() => {
          // Keep existing cached units on transient error
        });
    }
  });

  return () => {
    active = false;
    unsubCache();
  };
}

export async function syncCostSheetUnitsBatch(params: {
  propertyId: string;
  publishStatus: PublishStatus;
  units: PropertyUnitItem[];
  uid: string;
}): Promise<number> {
  if (!params.uid || params.units.length === 0) return 0;
  const cleanPropertyId = sanitizeId(params.propertyId);
  const path = `properties/${cleanPropertyId}/units`;

  try {
    const propSnap = await getDoc(doc(db, 'properties', cleanPropertyId));
    if (!propSnap.exists()) {
      return 0;
    }

    const existingSnap = await getDocs(
      collection(db, 'properties', cleanPropertyId, 'units')
    );
    const existingStatusById = new Map<string, string>();
    existingSnap.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      existingStatusById.set(d.id, String(data.status || ''));
    });

    const candidates = params.units.slice(0, 40);
    const batch = writeBatch(db);
    let writeCount = 0;

    candidates.forEach((unit) => {
      const cleanUnitId = sanitizeId(unit.id);
      const existingStatus = existingStatusById.get(cleanUnitId);
      if (existingStatus && existingStatus === unit.status) {
        return;
      }

      const unitRef = doc(db, 'properties', cleanPropertyId, 'units', cleanUnitId);
      const cleanUnitNumber = clampString(
        unit.unitNumber,
        FIELD_LIMITS.UNIT_NUMBER_MAX,
        cleanUnitId
      );
      const cleanBlockName = clampString(
        unit.blockName,
        FIELD_LIMITS.UNIT_BLOCK_MAX,
        'Block'
      );
      const cleanFloor = Math.min(200, Math.max(0, Math.round(unit.floorNumber || 0)));

      if (existingStatus !== undefined) {
        batch.update(unitRef, {
          publishStatus: params.publishStatus,
          unitNumber: cleanUnitNumber,
          blockName: cleanBlockName,
          floorNumber: cleanFloor,
          status: unit.status,
          updatedAt: serverTimestamp(),
        });
        writeCount += 1;
      } else {
        const unitDoc: Record<string, unknown> = {
          id: cleanUnitId,
          propertyId: cleanPropertyId,
          publishStatus: params.publishStatus,
          unitNumber: cleanUnitNumber,
          blockName: cleanBlockName,
          floorNumber: cleanFloor,
          status: unit.status,
          createdBy: params.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (unit.unitCategory && VALID_PROPERTY_TYPES.includes(unit.unitCategory)) {
          unitDoc.unitCategory = unit.unitCategory;
        }
        if (
          unit.sellerType &&
          (UNIT_SELLER_CATEGORIES as readonly string[]).includes(unit.sellerType)
        ) {
          unitDoc.sellerType = unit.sellerType;
        }
        const cleanPlans = sanitizeOptionalPaymentPlans(unit.paymentPlans);
        if (cleanPlans) {
          unitDoc.paymentPlans = cleanPlans;
        }
        if (unit.configId) {
          unitDoc.configId = clampString(unit.configId, FIELD_LIMITS.ID_MAX);
        }
        if (unit.configLabel) {
          unitDoc.configLabel = clampString(unit.configLabel, FIELD_LIMITS.FLAT_LABEL_MAX);
        }
        if (unit.bhk) {
          unitDoc.bhk = clampString(unit.bhk, 40);
        }
        if (Number.isFinite(unit.areaSqFt) && unit.areaSqFt >= 0) {
          unitDoc.areaSqFt = Math.min(1000000, Math.round(unit.areaSqFt));
        }
        if (
          unit.plotSizeSqYards !== undefined &&
          Number.isFinite(unit.plotSizeSqYards) &&
          unit.plotSizeSqYards >= 0
        ) {
          unitDoc.plotSizeSqYards = Math.min(100000, Math.round(unit.plotSizeSqYards));
        }
        if (unit.facing) {
          unitDoc.facing = clampString(unit.facing, 40);
        }
        if (Number.isFinite(unit.price) && unit.price >= 0) {
          unitDoc.price = Math.round(unit.price);
        }
        if (unit.priceFormatted) {
          unitDoc.priceFormatted = clampString(unit.priceFormatted, 50);
        }
        batch.set(unitRef, unitDoc);
        writeCount += 1;
      }
    });

    if (writeCount === 0) return 0;
    await batch.commit();
    invalidatePropertyUnitsCache(cleanPropertyId);
    return writeCount;
  } catch (error) {
    if (isQuotaError(error) || isOfflineOrUnavailableError(error)) {
      console.warn('Firestore cost-sheet unit sync skipped (quota/offline).');
      return 0;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertPropertyUnitStatus(params: {
  propertyId: string;
  publishStatus: PublishStatus;
  unit: PropertyUnitItem;
  status: UnitAvailabilityStatus;
  uid: string;
}): Promise<void> {
  const cleanPropertyId = sanitizeId(params.propertyId);
  const cleanUnitId = sanitizeId(params.unit.id);
  const path = `properties/${cleanPropertyId}/units/${cleanUnitId}`;
  const unitRef = doc(db, 'properties', cleanPropertyId, 'units', cleanUnitId);

  try {
    const existingSnap = await getDoc(unitRef);
    const cleanUnitNumber = clampString(
      params.unit.unitNumber,
      FIELD_LIMITS.UNIT_NUMBER_MAX,
      cleanUnitId
    );
    const cleanBlockName = clampString(
      params.unit.blockName,
      FIELD_LIMITS.UNIT_BLOCK_MAX,
      'Block'
    );
    const cleanFloor = Math.min(200, Math.max(0, Math.round(params.unit.floorNumber || 0)));

    if (existingSnap.exists()) {
      await updateDoc(unitRef, {
        publishStatus: params.publishStatus,
        unitNumber: cleanUnitNumber,
        blockName: cleanBlockName,
        floorNumber: cleanFloor,
        status: params.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      const unitDoc: Record<string, unknown> = {
        id: cleanUnitId,
        propertyId: cleanPropertyId,
        publishStatus: params.publishStatus,
        unitNumber: cleanUnitNumber,
        blockName: cleanBlockName,
        floorNumber: cleanFloor,
        status: params.status,
        createdBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.unit.unitCategory && VALID_PROPERTY_TYPES.includes(params.unit.unitCategory)) {
        unitDoc.unitCategory = params.unit.unitCategory;
      }
      if (
        params.unit.sellerType &&
        (UNIT_SELLER_CATEGORIES as readonly string[]).includes(params.unit.sellerType)
      ) {
        unitDoc.sellerType = params.unit.sellerType;
      }
      if (params.unit.ownerName && params.unit.ownerName.trim()) {
        unitDoc.ownerName = clampString(
          params.unit.ownerName,
          FIELD_LIMITS.OWNER_NAME_MAX
        );
      }
      const cleanPlans = sanitizeOptionalPaymentPlans(params.unit.paymentPlans);
      if (cleanPlans) {
        unitDoc.paymentPlans = cleanPlans;
      }
      if (params.unit.configId) {
        unitDoc.configId = clampString(params.unit.configId, FIELD_LIMITS.ID_MAX);
      }
      if (params.unit.configLabel) {
        unitDoc.configLabel = clampString(params.unit.configLabel, FIELD_LIMITS.FLAT_LABEL_MAX);
      }
      if (params.unit.bhk) {
        unitDoc.bhk = clampString(params.unit.bhk, 40);
      }
      if (Number.isFinite(params.unit.areaSqFt) && params.unit.areaSqFt >= 0) {
        unitDoc.areaSqFt = Math.min(1000000, Math.round(params.unit.areaSqFt));
      }
      if (
        params.unit.plotSizeSqYards !== undefined &&
        Number.isFinite(params.unit.plotSizeSqYards) &&
        params.unit.plotSizeSqYards >= 0
      ) {
        unitDoc.plotSizeSqYards = Math.min(100000, Math.round(params.unit.plotSizeSqYards));
      }
      if (params.unit.facing) {
        unitDoc.facing = clampString(params.unit.facing, 40);
      }
      if (Number.isFinite(params.unit.price) && params.unit.price >= 0) {
        unitDoc.price = Math.round(params.unit.price);
      }
      if (params.unit.priceFormatted) {
        unitDoc.priceFormatted = clampString(params.unit.priceFormatted, 50);
      }
      await setDoc(unitRef, unitDoc);
    }
    invalidatePropertyUnitsCache(cleanPropertyId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface UpsertPropertyUnitInput {
  propertyId: string;
  publishStatus: PublishStatus;
  unitId?: string;
  unitNumber: string;
  blockName: string;
  floorNumber: number;
  status: UnitAvailabilityStatus;
  unitCategory: PropertyType;
  sellerType: UnitSellerCategory;
  ownerName?: string;
  paymentPlans: PaymentPlanOption[];
  configId?: string;
  configLabel: string;
  bhk: string;
  areaSqFt: number;
  plotSizeSqYards?: number;
  facing: string;
  price: number;
  priceFormatted: string;
  notes?: string;
  pricingMatrix?: UnitPricingMatrix;
  uid: string;
}

export async function upsertPropertyUnitDetails(
  params: UpsertPropertyUnitInput
): Promise<string> {
  const cleanPropertyId = sanitizeId(params.propertyId);
  const cleanUnitNumber = clampString(
    params.unitNumber,
    FIELD_LIMITS.UNIT_NUMBER_MAX,
    `UNIT-${Date.now()}`
  );
  const sellerType: UnitSellerCategory = (
    UNIT_SELLER_CATEGORIES as readonly string[]
  ).includes(params.sellerType)
    ? params.sellerType
    : 'Builder Unit';
  const sellerSlug = getSellerSlug(sellerType);
  const cleanUnitId = sanitizeId(
    params.unitId ||
      `${cleanPropertyId}-${cleanUnitNumber}${sellerSlug ? `-${sellerSlug}` : ''}-${Date.now().toString(36)}`
  );
  const path = `properties/${cleanPropertyId}/units/${cleanUnitId}`;
  const unitRef = doc(db, 'properties', cleanPropertyId, 'units', cleanUnitId);

  const unitCategory: PropertyType = VALID_PROPERTY_TYPES.includes(params.unitCategory)
    ? params.unitCategory
    : 'Apartment';
  const cleanPlans = sanitizePaymentPlansList(params.paymentPlans, ['Flexible']);
  const cleanBlockName = clampString(
    params.blockName,
    FIELD_LIMITS.UNIT_BLOCK_MAX,
    'Tower A'
  );
  const cleanFloor = Math.min(200, Math.max(0, Math.round(Number(params.floorNumber) || 0)));
  const cleanArea = Math.min(1000000, Math.max(0, Math.round(Number(params.areaSqFt) || 0)));
  const cleanPlotYds =
    params.plotSizeSqYards !== undefined &&
    Number.isFinite(Number(params.plotSizeSqYards)) &&
    Number(params.plotSizeSqYards) > 0
      ? Math.min(100000, Math.round(Number(params.plotSizeSqYards)))
      : 0;
  const cleanPrice = Math.max(0, Math.round(Number(params.price) || 0));
  const cleanPricingMatrix = sanitizeUnitPricingMatrix(params.pricingMatrix);
  const cleanOwnerName =
    typeof params.ownerName === 'string' && params.ownerName.trim()
      ? params.ownerName.trim().slice(0, FIELD_LIMITS.OWNER_NAME_MAX)
      : '';

  const mutableFields: Record<string, unknown> = {
    publishStatus: params.publishStatus,
    unitNumber: cleanUnitNumber,
    blockName: cleanBlockName,
    floorNumber: cleanFloor,
    status: params.status,
    unitCategory,
    sellerType,
    paymentPlans: cleanPlans,
    configId: clampString(
      params.configId || sanitizeId(params.configLabel || cleanUnitId),
      FIELD_LIMITS.ID_MAX
    ),
    configLabel: clampString(
      params.configLabel || params.bhk || cleanUnitNumber,
      FIELD_LIMITS.FLAT_LABEL_MAX
    ),
    bhk: clampString(params.bhk || unitCategory, 40),
    areaSqFt: cleanArea,
    plotSizeSqYards: cleanPlotYds,
    facing: clampString(params.facing || 'East', 40),
    price: cleanPrice,
    priceFormatted: clampString(params.priceFormatted || 'On Request', 50),
    notes: clampString(params.notes || '', FIELD_LIMITS.UNIT_NOTES_MAX),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(unitRef);
    if (existingSnap.exists()) {
      const updatePayload: Record<string, unknown> = { ...mutableFields };
      if (cleanOwnerName) {
        updatePayload.ownerName = cleanOwnerName;
      } else if (existingSnap.data()?.ownerName !== undefined) {
        updatePayload.ownerName = deleteField();
      }
      if (cleanPricingMatrix) {
        updatePayload.pricingMatrix = cleanPricingMatrix;
      } else if (existingSnap.data()?.pricingMatrix !== undefined) {
        updatePayload.pricingMatrix = deleteField();
      }
      await updateDoc(unitRef, updatePayload);
    } else {
      await setDoc(unitRef, {
        id: cleanUnitId,
        propertyId: cleanPropertyId,
        ...mutableFields,
        ...(cleanOwnerName ? { ownerName: cleanOwnerName } : {}),
        ...(cleanPricingMatrix ? { pricingMatrix: cleanPricingMatrix } : {}),
        createdBy: params.uid,
        createdAt: serverTimestamp(),
      });
    }
    invalidatePropertyUnitsCache(cleanPropertyId);
    return cleanUnitId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePropertyUnit(
  propertyId: string,
  unitId: string
): Promise<void> {
  const cleanPropertyId = sanitizeId(propertyId);
  const cleanUnitId = sanitizeId(unitId);
  const path = `properties/${cleanPropertyId}/units/${cleanUnitId}`;
  try {
    await deleteDoc(doc(db, 'properties', cleanPropertyId, 'units', cleanUnitId));
    invalidatePropertyUnitsCache(cleanPropertyId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveExtractedUnitsBatch(params: {
  propertyId: string;
  publishStatus: PublishStatus;
  units: Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>>;
  uid: string;
}): Promise<number> {
  if (!params.uid || params.units.length === 0) return 0;
  const cleanPropertyId = sanitizeId(params.propertyId);
  const path = `properties/${cleanPropertyId}/units`;

  try {
    const existingSnap = await getDocs(
      collection(db, 'properties', cleanPropertyId, 'units')
    );
    const existingById = new Set<string>();
    const existingIdByBlockAndNumber = new Map<string, string>();
    const existingIdByUnitNumber = new Map<string, string>();
    const ambiguousUnitNumbers = new Set<string>();
    existingSnap.docs.forEach((d) => {
      existingById.add(d.id);
      const data = d.data() as Record<string, unknown>;
      const uNum = typeof data.unitNumber === 'string' ? data.unitNumber.trim().toLowerCase() : '';
      const bName = typeof data.blockName === 'string' ? data.blockName.trim().toLowerCase() : '';
      const sType: UnitSellerCategory = (
        UNIT_SELLER_CATEGORIES as readonly string[]
      ).includes(String(data.sellerType || ''))
        ? (data.sellerType as UnitSellerCategory)
        : 'Builder Unit';
      if (uNum) {
        if (bName) {
          existingIdByBlockAndNumber.set(`${bName}::${uNum}::${sType}`, d.id);
        }
        const unitSellerKey = `${uNum}::${sType}`;
        if (existingIdByUnitNumber.has(unitSellerKey)) {
          ambiguousUnitNumbers.add(unitSellerKey);
        } else {
          existingIdByUnitNumber.set(unitSellerKey, d.id);
        }
      }
    });

    const capped = params.units.slice(0, 350);
    let savedCount = 0;

    for (let offset = 0; offset < capped.length; offset += 350) {
      const slice = capped.slice(offset, offset + 350);
      const batch = writeBatch(db);

      slice.forEach((unit, idx) => {
        const cleanUnitNumber = clampString(
          unit.unitNumber,
          FIELD_LIMITS.UNIT_NUMBER_MAX,
          `UNIT-${offset + idx + 1}`
        );
        const rawBlockKey = clampString(
          unit.blockName,
          FIELD_LIMITS.UNIT_BLOCK_MAX,
          'Tower A'
        ).toLowerCase();
        const sellerType: UnitSellerCategory = (
          UNIT_SELLER_CATEGORIES as readonly string[]
        ).includes(String(unit.sellerType || ''))
          ? (unit.sellerType as UnitSellerCategory)
          : 'Builder Unit';
        const sellerSlug = getSellerSlug(sellerType);
        const uNumLower = cleanUnitNumber.toLowerCase();
        const unitSellerKey = `${uNumLower}::${sellerType}`;
        const matchedExistingId =
          (unit.id && existingById.has(sanitizeId(unit.id)) ? sanitizeId(unit.id) : undefined) ||
          existingIdByBlockAndNumber.get(`${rawBlockKey}::${uNumLower}::${sellerType}`) ||
          (!ambiguousUnitNumbers.has(unitSellerKey)
            ? existingIdByUnitNumber.get(unitSellerKey)
            : undefined);
        const cleanUnitId =
          matchedExistingId ||
          sanitizeId(
            unit.id ||
              `${cleanPropertyId}-${rawBlockKey}-${cleanUnitNumber}${sellerSlug ? `-${sellerSlug}` : ''}`
          );
        const unitRef = doc(db, 'properties', cleanPropertyId, 'units', cleanUnitId);

        const unitCategory: PropertyType = VALID_PROPERTY_TYPES.includes(
          unit.unitCategory as PropertyType
        )
          ? (unit.unitCategory as PropertyType)
          : 'Apartment';
        const cleanPlans = sanitizePaymentPlansList(unit.paymentPlans, ['Flexible']);
        const cleanBlockName = clampString(
          unit.blockName,
          FIELD_LIMITS.UNIT_BLOCK_MAX,
          'Tower A'
        );
        const cleanFloor = Math.min(
          200,
          Math.max(0, Math.round(Number(unit.floorNumber) || 0))
        );
        const cleanArea = Math.min(
          1000000,
          Math.max(0, Math.round(Number(unit.areaSqFt) || 0))
        );
        const cleanPlotYds =
          unit.plotSizeSqYards !== undefined &&
          Number.isFinite(Number(unit.plotSizeSqYards)) &&
          Number(unit.plotSizeSqYards) > 0
            ? Math.min(100000, Math.round(Number(unit.plotSizeSqYards)))
            : 0;
        const cleanPrice = Math.max(0, Math.round(Number(unit.price) || 0));
        const status: UnitAvailabilityStatus =
          unit.status === 'sold'
            ? 'sold'
            : unit.status === 'reserved'
              ? 'reserved'
              : 'available';
        const cleanPricingMatrix = sanitizeUnitPricingMatrix(unit.pricingMatrix);
        const cleanOwnerName =
          typeof unit.ownerName === 'string' && unit.ownerName.trim()
            ? unit.ownerName.trim().slice(0, FIELD_LIMITS.OWNER_NAME_MAX)
            : '';

        const mutableFields: Record<string, unknown> = {
          publishStatus: params.publishStatus,
          unitNumber: cleanUnitNumber,
          blockName: cleanBlockName,
          floorNumber: cleanFloor,
          status,
          unitCategory,
          sellerType,
          ...(cleanOwnerName ? { ownerName: cleanOwnerName } : {}),
          paymentPlans: cleanPlans,
          configId: clampString(
            unit.configId || sanitizeId(unit.configLabel || cleanUnitId),
            FIELD_LIMITS.ID_MAX
          ),
          configLabel: clampString(
            unit.configLabel || unit.bhk || cleanUnitNumber,
            FIELD_LIMITS.FLAT_LABEL_MAX
          ),
          bhk: clampString(unit.bhk || unitCategory, 40),
          areaSqFt: cleanArea,
          plotSizeSqYards: cleanPlotYds,
          facing: clampString(unit.facing || 'East', 40),
          price: cleanPrice,
          priceFormatted: clampString(unit.priceFormatted || 'On Request', 50),
          notes: clampString(unit.notes || '', FIELD_LIMITS.UNIT_NOTES_MAX),
          ...(cleanPricingMatrix ? { pricingMatrix: cleanPricingMatrix } : {}),
          updatedAt: serverTimestamp(),
        };

        if (existingById.has(cleanUnitId)) {
          batch.update(unitRef, mutableFields);
        } else {
          existingById.add(cleanUnitId);
          existingIdByBlockAndNumber.set(
            `${rawBlockKey}::${uNumLower}::${sellerType}`,
            cleanUnitId
          );
          existingIdByUnitNumber.set(unitSellerKey, cleanUnitId);
          batch.set(unitRef, {
            id: cleanUnitId,
            propertyId: cleanPropertyId,
            ...mutableFields,
            createdBy: params.uid,
            createdAt: serverTimestamp(),
          });
        }
        savedCount += 1;
      });

      await batch.commit();
    }

    invalidatePropertyUnitsCache(cleanPropertyId);
    return savedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function formatCompactRangePrice(amount: number, currency = 'INR'): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Price on Request';
  if (currency === 'INR') {
    if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
    if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(1)} L`;
    return `₹${Math.round(amount).toLocaleString('en-IN')}`;
  }
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : `${currency} `;
  if (amount >= 1_000_000) return `${sym}${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `${sym}${Math.round(amount / 1_000)}K`;
  return `${sym}${Math.round(amount).toLocaleString('en-US')}`;
}

export async function updatePropertyInventorySummary(params: {
  property: PropertyRecord;
  importedUnits: Array<Pick<PropertyUnitItem, 'price' | 'areaSqFt' | 'bhk' | 'paymentPlans'>>;
  importedPaymentPlans: PaymentPlanOption[];
  updatePriceRange?: boolean;
  updatePaymentPlans?: boolean;
}): Promise<{
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
  paymentPlans: PaymentPlanOption[];
}> {
  const {
    property,
    importedUnits,
    importedPaymentPlans,
    updatePriceRange = true,
    updatePaymentPlans = true,
  } = params;
  const cleanPropertyId = sanitizeId(property.id);
  const path = `properties/${cleanPropertyId}`;
  const currency = property.currency || 'INR';
  const minThreshold = currency === 'INR' ? 500_000 : 25_000;
  const maxThreshold = currency === 'INR' ? 5_000_000_000 : 500_000_000;

  const isPlausible = (p: number) =>
    Number.isFinite(p) && p >= minThreshold && p <= maxThreshold;

  const importedPrices = importedUnits
    .map((u) => Math.round(Number(u.price) || 0))
    .filter(isPlausible);

  let nextMinPrice = isPlausible(property.minPrice) ? property.minPrice : 0;
  let nextMaxPrice = isPlausible(property.maxPrice) ? property.maxPrice : 0;
  if (nextMaxPrice < nextMinPrice) nextMaxPrice = nextMinPrice;

  if (updatePriceRange && importedPrices.length > 0) {
    const impMin = Math.min(...importedPrices);
    const impMax = Math.max(...importedPrices);
    if (nextMinPrice <= 0) {
      nextMinPrice = impMin;
      nextMaxPrice = impMax;
    } else {
      nextMinPrice = Math.min(nextMinPrice, impMin);
      nextMaxPrice = Math.max(nextMaxPrice, impMax);
    }
  }

  let nextPriceDisplay = property.priceDisplay || 'Price on Request';
  if (nextMinPrice > 0) {
    const loText = formatCompactRangePrice(nextMinPrice, currency);
    const hiText = formatCompactRangePrice(nextMaxPrice, currency);
    nextPriceDisplay = clampString(
      nextMinPrice === nextMaxPrice || loText === hiText ? loText : `${loText} – ${hiText}`,
      80,
      'Price on Request'
    );
  }

  const maxAllowedArea = property.propertyType === 'Plot' ? 250_000 : 60_000;
  const importedAreas = importedUnits
    .map((u) => Math.round(Number(u.areaSqFt) || 0))
    .filter((a) => a >= 200 && a <= maxAllowedArea);

  let nextMinArea = property.minAreaSqFt > 0 && property.minAreaSqFt <= maxAllowedArea ? property.minAreaSqFt : 0;
  let nextMaxArea = property.maxAreaSqFt >= nextMinArea && property.maxAreaSqFt <= maxAllowedArea ? property.maxAreaSqFt : nextMinArea;
  if (importedAreas.length > 0) {
    const aMin = Math.min(...importedAreas);
    const aMax = Math.max(...importedAreas);
    nextMinArea = nextMinArea > 0 ? Math.min(nextMinArea, aMin) : aMin;
    nextMaxArea = Math.max(nextMaxArea, aMax, nextMinArea);
  }

  const nextBhkOptions = Array.from(
    new Set([
      ...(property.bhkOptions || []).map((b) => String(b).trim()).filter(Boolean),
      ...importedUnits.map((u) => String(u.bhk || '').trim()).filter(Boolean),
    ])
  ).slice(0, FIELD_LIMITS.BHK_OPTIONS_MAX);

  const existingPlans = sanitizePaymentPlansList(property.paymentPlans);
  const nextPlans: PaymentPlanOption[] = updatePaymentPlans
    ? sanitizePaymentPlansList(
        [
          ...existingPlans,
          ...importedPaymentPlans,
          ...importedUnits.flatMap((u) => u.paymentPlans || []),
        ],
        existingPlans.length > 0 ? existingPlans : ['Flexible']
      )
    : existingPlans.length > 0
      ? existingPlans
      : ['Flexible'];

  try {
    await updateDoc(doc(db, 'properties', cleanPropertyId), {
      minPrice: nextMinPrice,
      maxPrice: Math.max(nextMinPrice, nextMaxPrice),
      priceDisplay: nextPriceDisplay,
      minAreaSqFt: nextMinArea,
      maxAreaSqFt: Math.max(nextMinArea, nextMaxArea),
      bhkOptions: nextBhkOptions,
      paymentPlans: nextPlans,
      updatedAt: serverTimestamp(),
    });
    invalidatePropertyCache(cleanPropertyId, true);
    return {
      minPrice: nextMinPrice,
      maxPrice: Math.max(nextMinPrice, nextMaxPrice),
      priceDisplay: nextPriceDisplay,
      paymentPlans: nextPlans,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function savePropertyWithMedia(
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>,
  mediaItems: Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>[],
  uid: string,
  existingRecord?: PropertyRecord
): Promise<string> {
  const propertyId = sanitizeId(property.id);
  const path = `properties/${propertyId}`;

  try {
    // Separate property metadata from image binaries: upload inline images to Firebase Storage
    // and store compact HTTPS download URLs inside Firestore.
    const uploadedAssets = await uploadPropertyAssetsToStorage({
      propertyId,
      coverImage: property.coverImage,
      flatConfigs: (property.flatConfigs || []).slice(0, FIELD_LIMITS.FLAT_CONFIGS_MAX),
      mediaItems: mediaItems.slice(0, 24),
    });

    const resolvedCoverImage = uploadedAssets.coverImage;
    const resolvedFlatConfigs = uploadedAssets.flatConfigs;
    const resolvedMediaItems = uploadedAssets.mediaItems;

    const batch = writeBatch(db);
    const propRef = doc(db, 'properties', propertyId);
    const hasValidExistingMeta =
      Boolean(existingRecord?.createdBy) &&
      Boolean(existingRecord?.createdAt) &&
      typeof (existingRecord?.createdAt as { toMillis?: unknown })?.toMillis === 'function';

    let livePropExists = Boolean(existingRecord);
    let resolvedCreatedBy = existingRecord?.createdBy;
    let resolvedCreatedAt = existingRecord?.createdAt;

    if (!hasValidExistingMeta) {
      const livePropSnap = await getDoc(propRef);
      livePropExists = livePropSnap.exists();
      const livePropData = livePropSnap.exists()
        ? (livePropSnap.data() as Record<string, unknown>)
        : undefined;
      resolvedCreatedBy = livePropSnap.exists()
        ? typeof livePropData?.createdBy === 'string' && livePropData.createdBy
          ? livePropData.createdBy
          : existingRecord?.createdBy
        : undefined;
      resolvedCreatedAt = livePropSnap.exists()
        ? (livePropData?.createdAt ?? existingRecord?.createdAt)
        : undefined;
    }

    const sanitizedProp = sanitizePropertyPayload(
      {
        ...property,
        id: propertyId,
        coverImage: resolvedCoverImage,
        flatConfigs: resolvedFlatConfigs,
      },
      uid,
      resolvedCreatedBy,
      resolvedCreatedAt
    );

    batch.set(propRef, sanitizedProp);

    const nextMediaEntries = resolvedMediaItems
      .filter((item) => Boolean(item.imageUrl) && item.imageUrl.length <= FIELD_LIMITS.MEDIA_IMAGE_MAX)
      .map((item, idx) => ({
        item,
        idx,
        mediaId: sanitizeId(item.id || `media-${idx + 1}`),
      }));

    // Deduplicate mediaIds so a single batch never writes twice to the same media ref
    const uniqueNextMedia = new Map<string, (typeof nextMediaEntries)[number]>();
    for (const entry of nextMediaEntries) {
      let candidateId = entry.mediaId;
      let suffix = 2;
      while (uniqueNextMedia.has(candidateId)) {
        candidateId = sanitizeId(`${entry.mediaId}-${suffix}`);
        suffix += 1;
      }
      uniqueNextMedia.set(candidateId, { ...entry, mediaId: candidateId });
    }

    const existingMediaById = new Map<string, QueryDocumentSnapshot<DocumentData, DocumentData>>();
    if (livePropExists) {
      const existingMediaSnap = await getDocs(collection(db, 'properties', propertyId, 'media'));
      existingMediaSnap.docs.forEach((mDoc) => {
        existingMediaById.set(mDoc.id, mDoc);
        if (!uniqueNextMedia.has(mDoc.id)) {
          batch.delete(mDoc.ref);
        }
      });
    }

    const resolvedPublishStatus = sanitizedProp.publishStatus as PublishStatus;

    uniqueNextMedia.forEach(({ item, idx, mediaId }) => {
      const mediaRef = doc(db, 'properties', propertyId, 'media', mediaId);
      const cleanCategory =
        item.category === 'elevation' ||
        item.category === 'layout' ||
        item.category === 'floor_plan'
          ? item.category
          : 'elevation';
      const cleanTitle = clampString(item.title, FIELD_LIMITS.MEDIA_TITLE_MAX, `Media ${idx + 1}`);
      const cleanConfigLabel = item.flatConfigLabel?.trim()
        ? clampString(item.flatConfigLabel, FIELD_LIMITS.FLAT_LABEL_MAX)
        : '';
      const cleanFloorLevel = item.floorLevel?.trim()
        ? clampString(item.floorLevel, FIELD_LIMITS.FLOOR_LEVEL_MAX)
        : '';

      if (existingMediaById.has(mediaId)) {
        batch.update(mediaRef, {
          publishStatus: resolvedPublishStatus,
          category: cleanCategory,
          title: cleanTitle,
          flatConfigLabel: cleanConfigLabel || deleteField(),
          floorLevel: cleanFloorLevel || deleteField(),
          imageUrl: item.imageUrl,
          sortOrder: idx,
        });
      } else {
        const mediaDoc: Record<string, unknown> = {
          propertyId,
          publishStatus: resolvedPublishStatus,
          category: cleanCategory,
          title: cleanTitle,
          imageUrl: item.imageUrl,
          sortOrder: idx,
          createdBy: uid,
          createdAt: serverTimestamp(),
        };
        if (cleanConfigLabel) {
          mediaDoc.flatConfigLabel = cleanConfigLabel;
        }
        if (cleanFloorLevel) {
          mediaDoc.floorLevel = cleanFloorLevel;
        }
        batch.set(mediaRef, mediaDoc);
      }
    });

    await batch.commit();
    upsertPropertyInLocalCaches({
      ...property,
      id: propertyId,
      publishStatus: resolvedPublishStatus,
      coverImage: resolvedCoverImage,
      flatConfigs: resolvedFlatConfigs,
      createdBy: resolvedCreatedBy || uid,
      createdAt: resolvedCreatedAt,
      updatedAt: Date.now(),
    });
    invalidateListingCaches(propertyId, true);
    return propertyId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updatePropertyPublishStatus(
  propertyId: string,
  publishStatus: PublishStatus
): Promise<void> {
  const path = `properties/${propertyId}`;
  try {
    const batch = writeBatch(db);
    const propRef = doc(db, 'properties', propertyId);
    batch.update(propRef, { publishStatus, updatedAt: serverTimestamp() });

    const mediaSnap = await getDocs(collection(db, 'properties', propertyId, 'media'));
    mediaSnap.docs.forEach((mDoc) => {
      batch.update(mDoc.ref, { publishStatus });
    });

    const unitsSnap = await getDocs(collection(db, 'properties', propertyId, 'units'));
    unitsSnap.docs.forEach((uDoc) => {
      batch.update(uDoc.ref, { publishStatus, updatedAt: serverTimestamp() });
    });

    await batch.commit();
    const cachedExisting =
      propertyByIdCache.get(propertyId)?.data ??
      getCachedAdminProperties().find((p) => p.id === propertyId);
    if (cachedExisting) {
      upsertPropertyInLocalCaches({ ...cachedExisting, publishStatus, updatedAt: Date.now() });
    }
    invalidateListingCaches(propertyId, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyReraId(
  propertyId: string,
  reraId: string
): Promise<void> {
  const path = `properties/${propertyId}`;
  const clean = reraId.trim().slice(0, FIELD_LIMITS.RERA_MAX);
  try {
    await updateDoc(doc(db, 'properties', propertyId), {
      reraId: clean ? clean : deleteField(),
      updatedAt: serverTimestamp(),
    });
    const cachedExisting =
      propertyByIdCache.get(propertyId)?.data ??
      getCachedAdminProperties().find((p) => p.id === propertyId);
    if (cachedExisting) {
      upsertPropertyInLocalCaches({ ...cachedExisting, reraId: clean || '', updatedAt: Date.now() });
    }
    invalidateListingCaches(propertyId, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyMicrositeConfig(
  propertyId: string,
  config: ProjectMicrositeConfig | null
): Promise<void> {
  const cleanId = sanitizeId(propertyId);
  const path = `properties/${cleanId}`;
  const cleanConfig = config ? sanitizeMicrositeConfig(config) : undefined;
  try {
    await updateDoc(doc(db, 'properties', cleanId), {
      'costSheet.microsite': cleanConfig ? cleanConfig : deleteField(),
      updatedAt: serverTimestamp(),
    });
    const cachedExisting =
      propertyByIdCache.get(cleanId)?.data ??
      getCachedAdminProperties().find((p) => p.id === cleanId);
    if (cachedExisting) {
      upsertPropertyInLocalCaches({
        ...cachedExisting,
        microsite: cleanConfig,
        costSheet: {
          ...cachedExisting.costSheet,
          microsite: cleanConfig,
        },
        updatedAt: Date.now(),
      });
    }
    invalidateListingCaches(cleanId, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyCoverImage(params: {
  propertyId: string;
  coverImage: string;
  publishStatus?: PublishStatus;
  uid?: string;
  addToMediaTitle?: string;
  addToMediaSectionTag?: string;
}): Promise<string> {
  const cleanPropertyId = sanitizeId(params.propertyId);
  const path = `properties/${cleanPropertyId}`;
  try {
    const resolvedCover = isDataImageUrl(params.coverImage)
      ? await uploadImageDataUrlToStorage({
          propertyId: cleanPropertyId,
          folder: 'cover',
          nameHint: params.addToMediaTitle || 'cover-elevation',
          dataUrl: params.coverImage,
          maxDimension: 1800,
        })
      : params.coverImage;

    if (!resolvedCover || resolvedCover.length > FIELD_LIMITS.COVER_IMAGE_MAX) {
      throw new Error('Cover image URL is empty or exceeds Firestore field limit.');
    }

    await updateDoc(doc(db, 'properties', cleanPropertyId), {
      coverImage: resolvedCover,
      updatedAt: serverTimestamp(),
    });

    if (params.addToMediaTitle && params.uid) {
      const mediaId = sanitizeId(`cover-${Date.now()}`);
      const mediaRef = doc(db, 'properties', cleanPropertyId, 'media', mediaId);
      const validPublishStatus: PublishStatus =
        params.publishStatus === 'published' ||
        params.publishStatus === 'draft' ||
        params.publishStatus === 'sold_out'
          ? params.publishStatus
          : 'published';
      const mediaDoc: Record<string, unknown> = {
        propertyId: cleanPropertyId,
        publishStatus: validPublishStatus,
        category: 'elevation',
        title: clampString(params.addToMediaTitle, FIELD_LIMITS.MEDIA_TITLE_MAX, 'Cover Elevation'),
        imageUrl: resolvedCover,
        sortOrder: 0,
        createdBy: params.uid,
        createdAt: serverTimestamp(),
      };
      if (params.addToMediaSectionTag?.trim()) {
        mediaDoc.floorLevel = clampString(
          params.addToMediaSectionTag,
          FIELD_LIMITS.FLOOR_LEVEL_MAX
        );
      }
      await setDoc(mediaRef, mediaDoc);
    }

    const cachedExisting =
      propertyByIdCache.get(cleanPropertyId)?.data ??
      getCachedAdminProperties().find((p) => p.id === cleanPropertyId);
    if (cachedExisting) {
      upsertPropertyInLocalCaches({
        ...cachedExisting,
        coverImage: resolvedCover,
        updatedAt: Date.now(),
      });
    }
    invalidateListingCaches(cleanPropertyId, true);
    return resolvedCover;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyFlatConfigs(
  propertyId: string,
  flatConfigs: FlatConfig[]
): Promise<void> {
  const cleanPropertyId = sanitizeId(propertyId);
  const path = `properties/${cleanPropertyId}`;
  try {
    const planFields = [
      'floorPlanUrl',
      'groundFloorPlanUrl',
      'firstFloorPlanUrl',
      'secondFloorPlanUrl',
    ] as const;
    const rawConfigs = flatConfigs.slice(0, FIELD_LIMITS.FLAT_CONFIGS_MAX);
    const uploadedConfigs = (
      await uploadPropertyAssetsToStorage({
        propertyId: cleanPropertyId,
        flatConfigs: rawConfigs,
      })
    ).flatConfigs;

    const sanitizedConfigs = uploadedConfigs.map((f, idx) => {
      const fittedUrls: Partial<Record<(typeof planFields)[number], string>> = {};
      for (const field of planFields) {
        const val = f[field];
        if (typeof val === 'string' && val && val.length <= FIELD_LIMITS.COVER_IMAGE_MAX) {
          fittedUrls[field] = val;
        }
      }

      const rooms = Array.isArray(f.carpetAreaRooms)
        ? f.carpetAreaRooms
            .slice(0, 25)
            .map((r) => {
              const b = r.bounds;
              const hasBounds =
                b &&
                Number.isFinite(Number(b.xMin)) &&
                Number.isFinite(Number(b.yMin)) &&
                Number.isFinite(Number(b.xMax)) &&
                Number.isFinite(Number(b.yMax)) &&
                Number(b.xMax) > Number(b.xMin) &&
                Number(b.yMax) > Number(b.yMin);
              return {
                room: clampString(r.room, 60, 'Room'),
                dimensions: clampString(r.dimensions, 40, ''),
                areaSqFt: Math.max(0, Math.round(Number(r.areaSqFt) || 0)),
                ...(hasBounds
                  ? {
                      bounds: {
                        xMin: Math.max(0, Math.min(990, Math.round(Number(b.xMin)))),
                        yMin: Math.max(0, Math.min(990, Math.round(Number(b.yMin)))),
                        xMax: Math.max(10, Math.min(1000, Math.round(Number(b.xMax)))),
                        yMax: Math.max(10, Math.min(1000, Math.round(Number(b.yMax)))),
                      },
                    }
                  : {}),
              };
            })
            .filter((r) => r.areaSqFt > 0)
        : undefined;
      const source =
        f.carpetAreaSource === 'floor_plan_dimensions' ||
        f.carpetAreaSource === 'brochure_stated' ||
        f.carpetAreaSource === 'estimated'
          ? f.carpetAreaSource
          : undefined;

      return {
        id: sanitizeId(f.id || `unit-${idx + 1}`),
        label: clampString(f.label, FIELD_LIMITS.FLAT_LABEL_MAX, `Unit ${idx + 1}`),
        bhk: clampString(f.bhk, 30, '2 BHK'),
        carpetAreaSqFt: Math.max(0, Math.round(Number(f.carpetAreaSqFt) || 0)),
        superBuiltUpSqFt: Math.max(0, Math.round(Number(f.superBuiltUpSqFt) || 0)),
        facing: clampString(f.facing, 40, 'East'),
        bathrooms: Math.max(0, Number(f.bathrooms) || 0),
        balconies: Math.max(0, Number(f.balconies) || 0),
        basePrice: Math.max(0, Number(f.basePrice) || 0),
        allInclusivePrice: Math.max(0, Number(f.allInclusivePrice) || 0),
        priceFormatted: clampString(f.priceFormatted, 50, 'On Request'),
        ...(fittedUrls.floorPlanUrl ? { floorPlanUrl: fittedUrls.floorPlanUrl } : {}),
        ...(f.floorPlanGroup?.trim()
          ? { floorPlanGroup: clampString(f.floorPlanGroup, 80) }
          : {}),
        ...(f.unitSeries?.trim() ? { unitSeries: clampString(f.unitSeries, 80) } : {}),
        ...(f.villaType?.trim() ? { villaType: clampString(f.villaType, 30) } : {}),
        ...(typeof f.hasMaidRoom === 'boolean' ? { hasMaidRoom: f.hasMaidRoom } : {}),
        ...(typeof f.hasHomeTheater === 'boolean'
          ? { hasHomeTheater: f.hasHomeTheater }
          : {}),
        ...(fittedUrls.groundFloorPlanUrl
          ? { groundFloorPlanUrl: fittedUrls.groundFloorPlanUrl }
          : {}),
        ...(fittedUrls.firstFloorPlanUrl
          ? { firstFloorPlanUrl: fittedUrls.firstFloorPlanUrl }
          : {}),
        ...(fittedUrls.secondFloorPlanUrl
          ? { secondFloorPlanUrl: fittedUrls.secondFloorPlanUrl }
          : {}),
        ...(f.plotSizeSqYards !== undefined &&
        Number.isFinite(Number(f.plotSizeSqYards)) &&
        Number(f.plotSizeSqYards) > 0
          ? { plotSizeSqYards: Math.round(Number(f.plotSizeSqYards)) }
          : {}),
        ...(typeof f.isCornerUnit === 'boolean' ? { isCornerUnit: f.isCornerUnit } : {}),
        ...(f.roadWidthFt !== undefined &&
        Number.isFinite(Number(f.roadWidthFt)) &&
        Number(f.roadWidthFt) > 0
          ? { roadWidthFt: Math.round(Number(f.roadWidthFt)) }
          : {}),
        ...(rooms && rooms.length > 0 ? { carpetAreaRooms: rooms } : {}),
        ...(source ? { carpetAreaSource: source } : {}),
        ...(f.layoutAnalysis && f.layoutAnalysis.summary
          ? {
              layoutAnalysis: {
                summary: String(f.layoutAnalysis.summary || '').trim().slice(0, 900),
                idealBuyerFit: String(f.layoutAnalysis.idealBuyerFit || '').trim().slice(0, 420),
                efficiencyVerdict: String(f.layoutAnalysis.efficiencyVerdict || '').trim().slice(0, 420),
                strengths: Array.isArray(f.layoutAnalysis.strengths)
                  ? f.layoutAnalysis.strengths.slice(0, 8).map((p) => ({
                      title: String(p.title || '').trim().slice(0, 120),
                      detail: String(p.detail || '').trim().slice(0, 500),
                      category: p.category || 'Space Efficiency',
                    }))
                  : [],
                limitations: Array.isArray(f.layoutAnalysis.limitations)
                  ? f.layoutAnalysis.limitations.slice(0, 8).map((p) => ({
                      title: String(p.title || '').trim().slice(0, 120),
                      detail: String(p.detail || '').trim().slice(0, 500),
                      category: p.category || 'Space Efficiency',
                    }))
                  : [],
                practicalTips: Array.isArray(f.layoutAnalysis.practicalTips)
                  ? f.layoutAnalysis.practicalTips
                      .map((t) => String(t || '').trim().slice(0, 360))
                      .filter(Boolean)
                      .slice(0, 5)
                  : [],
                vastuAndOrientationNote: String(f.layoutAnalysis.vastuAndOrientationNote || '')
                  .trim()
                  .slice(0, 600),
                analysisMode:
                  f.layoutAnalysis.analysisMode === 'vision_and_specs'
                    ? ('vision_and_specs' as const)
                    : ('specs_only' as const),
                analyzedAt:
                  typeof f.layoutAnalysis.analyzedAt === 'string'
                    ? f.layoutAnalysis.analyzedAt.slice(0, 40)
                    : new Date().toISOString(),
              },
            }
          : {}),
      };
    });

    await updateDoc(doc(db, 'properties', cleanPropertyId), {
      flatConfigs: sanitizedConfigs,
      updatedAt: serverTimestamp(),
    });
    const cachedExisting =
      propertyByIdCache.get(cleanPropertyId)?.data ??
      getCachedAdminProperties().find((p) => p.id === cleanPropertyId);
    if (cachedExisting) {
      upsertPropertyInLocalCaches({
        ...cachedExisting,
        flatConfigs: sanitizedConfigs,
        updatedAt: Date.now(),
      });
    }
    invalidateListingCaches(cleanPropertyId, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyTowers(
  propertyId: string,
  towers: PropertyRecord['towers']
): Promise<void> {
  const cleanPropertyId = sanitizeId(propertyId);
  const path = `properties/${cleanPropertyId}`;
  try {
    const clampedTowers = (towers || []).slice(0, FIELD_LIMITS.TOWERS_MAX).map((t) => {
      const clampBox = (box?: {
        xMin?: number;
        yMin?: number;
        xMax?: number;
        yMax?: number;
      }) => {
        if (!box || typeof box !== 'object') return undefined;
        const xMin = Math.max(0, Math.min(990, Math.round(Number(box.xMin) || 0)));
        const yMin = Math.max(0, Math.min(990, Math.round(Number(box.yMin) || 0)));
        const xMax = Math.max(xMin + 8, Math.min(1000, Math.round(Number(box.xMax) || 0)));
        const yMax = Math.max(yMin + 8, Math.min(1000, Math.round(Number(box.yMax) || 0)));
        if (xMax <= xMin || yMax <= yMin) return undefined;
        return { xMin, yMin, xMax, yMax };
      };
      const layoutBounds = clampBox(t.layoutBounds);
      const layoutHotspots = Array.isArray(t.layoutHotspots)
        ? t.layoutHotspots
            .slice(0, 24)
            .map((h, hIdx) => {
              const box = clampBox(h);
              if (!box) return null;
              return {
                id: sanitizeId(h.id || `hs-${hIdx + 1}`),
                unitSeriesNumber: clampString(h.unitSeriesNumber, 24, `${hIdx + 1}`),
                towerName: clampString(h.towerName || t.name, 80, 'Tower'),
                ...(h.areaSqFt && Number(h.areaSqFt) > 0
                  ? { areaSqFt: Math.round(Number(h.areaSqFt)) }
                  : {}),
                ...(h.bhk?.trim() ? { bhk: clampString(h.bhk, 30) } : {}),
                ...(h.facing?.trim() ? { facing: clampString(h.facing, 30) } : {}),
                ...(h.configId?.trim() ? { configId: sanitizeId(h.configId) } : {}),
                ...(h.configLabel?.trim()
                  ? { configLabel: clampString(h.configLabel, 80) }
                  : {}),
                ...box,
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
        : undefined;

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
        name: clampString(t.name, 80, 'Tower'),
        ...(t.phaseName?.trim() ? { phaseName: t.phaseName.trim().slice(0, 60) } : {}),
        ...(t.reraId?.trim() ? { reraId: t.reraId.trim().slice(0, FIELD_LIMITS.RERA_MAX) } : {}),
        floors: Math.max(1, Number(t.floors) || 1),
        unitsPerFloor: Math.max(1, Number(t.unitsPerFloor) || 1),
        ...(t.liftsPerFloor !== undefined &&
        Number.isFinite(Number(t.liftsPerFloor)) &&
        Number(t.liftsPerFloor) >= 0
          ? { liftsPerFloor: Math.round(Number(t.liftsPerFloor)) }
          : {}),
        status: clampString(t.status, 60, 'Planned'),
        completionDate: clampString(t.completionDate, 60, 'TBD'),
        highlights: clampString(t.highlights, 200, ''),
        ...(cleanBaseRate ? { baseRatePerSqFt: cleanBaseRate } : {}),
        ...(Object.keys(planBaseRates).length > 0 ? { planBaseRates } : {}),
        ...(layoutBounds ? { layoutBounds } : {}),
        ...(layoutHotspots && layoutHotspots.length > 0 ? { layoutHotspots } : {}),
      };
    });

    await updateDoc(doc(db, 'properties', cleanPropertyId), {
      towers: clampedTowers,
      updatedAt: serverTimestamp(),
    });
    const cachedExisting =
      propertyByIdCache.get(cleanPropertyId)?.data ??
      getCachedAdminProperties().find((p) => p.id === cleanPropertyId);
    if (cachedExisting) {
      upsertPropertyInLocalCaches({
        ...cachedExisting,
        towers: clampedTowers,
        updatedAt: Date.now(),
      });
    }
    invalidateListingCaches(cleanPropertyId, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePropertyWithMedia(propertyId: string): Promise<void> {
  const path = `properties/${propertyId}`;
  try {
    const [mediaSnap, unitsSnap] = await Promise.all([
      getDocs(collection(db, 'properties', propertyId, 'media')),
      getDocs(collection(db, 'properties', propertyId, 'units')),
    ]);
    const batch = writeBatch(db);
    mediaSnap.docs.forEach((mDoc) => batch.delete(mDoc.ref));
    unitsSnap.docs.forEach((uDoc) => batch.delete(uDoc.ref));
    batch.delete(doc(db, 'properties', propertyId));
    await batch.commit();
    removePropertyFromLocalCaches(sanitizeId(propertyId));
    invalidateListingCaches(propertyId, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedSamplePortfolio(uid: string): Promise<number> {
  let count = 0;
  for (const seed of SAMPLE_PORTFOLIO_SEEDS) {
    await savePropertyWithMedia(seed.property, seed.media, uid);
    count += 1;
  }
  return count;
}

export function subscribeSavedProperties(
  uid: string,
  callback: (savedIds: string[]) => void
): () => void {
  const path = `users/${uid}/saved`;
  return onSnapshot(
    collection(db, 'users', uid, 'saved'),
    (snapshot) => {
      callback(snapshot.docs.map((d) => d.id));
    },
    (error) => {
      if (isQuotaError(error)) {
        console.warn('Firestore Quota Exceeded — returning empty saved list fallback.');
        callback([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function toggleSaveProperty(
  uid: string,
  property: PropertyRecord,
  currentlySaved: boolean
): Promise<void> {
  const path = `users/${uid}/saved/${property.id}`;
  const ref = doc(db, 'users', uid, 'saved', property.id);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
    } else {
      const payload: SavedPropertyRecord = {
        propertyId: property.id,
        title: clampString(property.title, FIELD_LIMITS.TITLE_MAX, 'Saved Property'),
        savedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
    }
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — toggle save bypassed gracefully.');
      return;
    }
    handleFirestoreError(error, currentlySaved ? OperationType.DELETE : OperationType.CREATE, path);
  }
}

export async function submitInquiry(params: {
  propertyId: string;
  propertyTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  phone: string;
  preferredConfig?: string;
  message?: string;
}): Promise<void> {
  const inquiryId = `inq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `inquiries/${inquiryId}`;
  try {
    const payload: Record<string, unknown> = {
      propertyId: sanitizeId(params.propertyId),
      propertyTitle: clampString(params.propertyTitle, FIELD_LIMITS.TITLE_MAX, 'Property'),
      userId: params.userId,
      userName: clampString(params.userName, FIELD_LIMITS.USER_NAME_MAX, 'Buyer'),
      userEmail: clampString(params.userEmail, FIELD_LIMITS.EMAIL_MAX),
      phone: clampString(params.phone, FIELD_LIMITS.PHONE_MAX),
      status: 'new',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.preferredConfig?.trim()) {
      payload.preferredConfig = clampString(params.preferredConfig, FIELD_LIMITS.FLAT_LABEL_MAX);
    }
    if (params.message?.trim()) {
      payload.message = clampString(params.message, FIELD_LIMITS.MESSAGE_MAX);
    }
    await setDoc(doc(db, 'inquiries', inquiryId), payload);
    trackVisitorInquiryConversion();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeInquiries(
  uid: string,
  isAdmin: boolean,
  callback: (inquiries: InquiryRecord[]) => void,
  onError?: (error: FirestoreUiError) => void
): () => void {
  const path = 'inquiries';
  const ref = collection(db, path);
  const q = isAdmin
    ? query(ref, limit(50))
    : query(ref, where('userId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      callback(
        snapshot.docs.map((d) => ({
          ...(d.data() as InquiryRecord),
          id: d.id,
        }))
      );
    },
    (error) => {
      const uiError = classifyFirestoreError(error, OperationType.LIST, path);
      console.warn('Firestore inquiries subscription error:', uiError.message);
      if (onError) {
        onError(uiError);
        return;
      }
      if (uiError.kind === 'quota-exceeded' || uiError.kind === 'offline') {
        callback([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateInquiryStatus(
  inquiryId: string,
  status: InquiryStatus
): Promise<void> {
  const path = `inquiries/${inquiryId}`;
  try {
    await updateDoc(doc(db, 'inquiries', inquiryId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeRecentSearches(
  uid: string,
  callback: (items: RecentSearchRecord[]) => void
): () => void {
  const path = `users/${uid}/recentSearches`;
  const q = query(
    collection(db, 'users', uid, 'recentSearches'),
    orderBy('searchedAt', 'desc'),
    limit(MAX_RECENT_SEARCHES)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: RecentSearchRecord[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const ts = data.searchedAt as { toMillis?: () => number } | null | undefined;
        const filters = normalizeSearchFilters(
          (data.filters || {}) as SearchFilterState
        );
        return {
          id: d.id,
          signature: typeof data.signature === 'string' ? data.signature : '',
          label:
            typeof data.label === 'string'
              ? data.label
              : formatRecentSearchSummary(filters).label,
          resultCount: Math.max(0, Number(data.resultCount) || 0),
          filters,
          searchedAtMs:
            typeof ts?.toMillis === 'function' ? ts.toMillis() : Date.now(),
        };
      });
      callback(items);
    },
    (error) => {
      if (isQuotaError(error)) {
        console.warn('Firestore Quota Exceeded — returning empty recent searches fallback.');
        callback([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveRecentSearch(
  uid: string,
  filters: SearchFilterState,
  resultCount: number
): Promise<void> {
  const normalized = normalizeSearchFilters(filters);
  if (!hasMeaningfulFilters(normalized)) return;

  const signature = buildSearchSignature(normalized);
  const searchId = buildSearchId(signature);
  const { label } = formatRecentSearchSummary(normalized);
  const path = `users/${uid}/recentSearches/${searchId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'recentSearches', searchId), {
      id: searchId,
      signature,
      label: label.slice(0, 180),
      resultCount: Math.max(0, Math.round(resultCount)),
      filters: normalized,
      searchedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — save recent search bypassed.');
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRecentSearch(
  uid: string,
  searchId: string
): Promise<void> {
  const path = `users/${uid}/recentSearches/${searchId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'recentSearches', searchId));
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — delete recent search bypassed.');
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearRecentSearches(uid: string): Promise<void> {
  const path = `users/${uid}/recentSearches`;
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'recentSearches'));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — clear recent searches bypassed.');
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePriceAlerts(
  uid: string,
  callback: (alerts: PriceAlertRecord[]) => void
): () => void {
  const path = `users/${uid}/priceAlerts`;
  const q = query(
    collection(db, 'users', uid, 'priceAlerts'),
    orderBy('createdAt', 'desc'),
    limit(MAX_PRICE_ALERTS)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PriceAlertRecord[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const createdTs = data.createdAt as { toMillis?: () => number } | null | undefined;
        const updatedTs = data.updatedAt as { toMillis?: () => number } | null | undefined;
        const filters = normalizeSearchFilters(
          (data.filters || {}) as SearchFilterState
        );
        return {
          id: d.id,
          name: clampString(data.name, FIELD_LIMITS.TITLE_MAX, 'Price Alert'),
          active: typeof data.active === 'boolean' ? data.active : true,
          targetMaxPrice:
            data.targetMaxPrice !== null &&
            data.targetMaxPrice !== undefined &&
            Number.isFinite(Number(data.targetMaxPrice))
              ? Number(data.targetMaxPrice)
              : null,
          targetMaxRatePerSqFt:
            data.targetMaxRatePerSqFt !== null &&
            data.targetMaxRatePerSqFt !== undefined &&
            Number.isFinite(Number(data.targetMaxRatePerSqFt))
              ? Number(data.targetMaxRatePerSqFt)
              : null,
          filters,
          knownMatchingIds: Array.isArray(data.knownMatchingIds)
            ? data.knownMatchingIds
                .filter((id): id is string => typeof id === 'string')
                .slice(-100)
            : [],
          createdAtMs:
            typeof createdTs?.toMillis === 'function'
              ? createdTs.toMillis()
              : Date.now(),
          updatedAtMs:
            typeof updatedTs?.toMillis === 'function'
              ? updatedTs.toMillis()
              : Date.now(),
        };
      });
      callback(items);
    },
    (error) => {
      if (isQuotaError(error)) {
        console.warn('Firestore Quota Exceeded — returning empty price alerts fallback.');
        callback([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createPriceAlert(
  uid: string,
  params: {
    name: string;
    targetMaxPrice: number | null;
    targetMaxRatePerSqFt: number | null;
    filters: SearchFilterState;
    knownMatchingIds: string[];
  }
): Promise<string> {
  const alertId = `pa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/priceAlerts/${alertId}`;
  const normalizedFilters = normalizeSearchFilters({
    ...params.filters,
    maxPrice: params.targetMaxPrice ?? params.filters.maxPrice,
  });

  const cleanTargetPrice =
    params.targetMaxPrice !== null && Number.isFinite(params.targetMaxPrice)
      ? Math.max(0, Math.round(params.targetMaxPrice))
      : null;
  const cleanTargetRate =
    params.targetMaxRatePerSqFt !== null &&
    Number.isFinite(params.targetMaxRatePerSqFt)
      ? Math.max(0, Math.round(params.targetMaxRatePerSqFt))
      : null;

  try {
    await setDoc(doc(db, 'users', uid, 'priceAlerts', alertId), {
      id: alertId,
      name: clampString(params.name, FIELD_LIMITS.TITLE_MAX, 'Custom Price Alert'),
      active: true,
      targetMaxPrice: cleanTargetPrice,
      targetMaxRatePerSqFt: cleanTargetRate,
      filters: normalizedFilters,
      knownMatchingIds: params.knownMatchingIds
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
        .slice(-100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return alertId;
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — create price alert bypassed.');
      return alertId;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePriceAlert(
  uid: string,
  alertId: string,
  patch: Partial<
    Pick<
      PriceAlertRecord,
      | 'name'
      | 'active'
      | 'targetMaxPrice'
      | 'targetMaxRatePerSqFt'
      | 'filters'
      | 'knownMatchingIds'
    >
  >
): Promise<void> {
  const path = `users/${uid}/priceAlerts/${alertId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.name !== undefined) {
    payload.name = clampString(patch.name, FIELD_LIMITS.TITLE_MAX, 'Price Alert');
  }
  if (patch.active !== undefined) {
    payload.active = Boolean(patch.active);
  }
  if (patch.targetMaxPrice !== undefined) {
    payload.targetMaxPrice =
      patch.targetMaxPrice !== null && Number.isFinite(patch.targetMaxPrice)
        ? Math.max(0, Math.round(patch.targetMaxPrice))
        : null;
  }
  if (patch.targetMaxRatePerSqFt !== undefined) {
    payload.targetMaxRatePerSqFt =
      patch.targetMaxRatePerSqFt !== null &&
      Number.isFinite(patch.targetMaxRatePerSqFt)
        ? Math.max(0, Math.round(patch.targetMaxRatePerSqFt))
        : null;
  }
  if (patch.filters !== undefined) {
    payload.filters = normalizeSearchFilters(patch.filters);
  }
  if (patch.knownMatchingIds !== undefined) {
    payload.knownMatchingIds = patch.knownMatchingIds
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
      .slice(-100);
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'priceAlerts', alertId), payload);
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — update price alert bypassed.');
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePriceAlert(
  uid: string,
  alertId: string
): Promise<void> {
  const path = `users/${uid}/priceAlerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'priceAlerts', alertId));
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn('Firestore Quota Exceeded — delete price alert bypassed.');
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
