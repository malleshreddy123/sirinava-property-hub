import crypto from 'crypto';
import type express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  QueryDocumentSnapshot,
  QuerySnapshot,
  startAfter,
  where,
} from 'firebase/firestore/lite';
import type {
  PaymentPlanOption,
  PlanComponentPricingProfile,
  PropertyMediaItem,
  PropertyRecord,
  PropertyUnitItem,
  UnitPricingMatrix,
  UnitSellerCategory,
} from '../src/types/property';
import {
  PAYMENT_PLAN_OPTIONS,
  sanitizePaymentPlansList,
  UNIT_SELLER_CATEGORIES,
} from '../src/types/property';
import { applyCostSheetAvailabilityOverrides } from '../src/utils/costSheetAvailability';
import { getSanitizedPropertyMetrics } from '../src/utils/propertyMetrics';
import { buildPropertyUnitInventory } from '../src/utils/unitInventory';

interface AppletFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

const FIRESTORE_FALLBACK_CONFIG: AppletFirebaseConfig = {
  projectId: 'gen-lang-client-0236489294',
  appId: '1:75587824234:web:e274e2bb01ef21934e7813',
  apiKey: 'AIzaSyAYPps8teZJcfN9xqGz_-K5T1exHKyX1mc',
  authDomain: 'gen-lang-client-0236489294.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-8b43bad9-c928-4f4b-bb9e-07c1215521d8',
  storageBucket: 'gen-lang-client-0236489294.firebasestorage.app',
  messagingSenderId: '75587824234',
  measurementId: '',
  oAuthClientId: '75587824234-5i7g37ot37u2m68udnbfi69141n9tnaj.apps.googleusercontent.com',
  recaptchaSiteKey: '',
};

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const CRM_APP_NAME = 'crm-feed-server';
const SERVER_PAGE_SIZE = 20;
const SERVER_MAX_PAGES = 50;
const SERVER_PROPERTIES_CACHE_TTL_MS = 10 * 60 * 1000;
const SERVER_QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

let cachedDbPromise: Promise<ReturnType<typeof getFirestore>> | null = null;
let publishedListCache: { expiresAt: number; items: PropertyRecord[] } | null = null;
let publishedListInFlight: Promise<PropertyRecord[]> | null = null;
let lastKnownPublishedProperties: PropertyRecord[] = [];
let serverQuotaCooldownUntil = 0;

const publishedByIdCache = new Map<
  string,
  { expiresAt: number; property: PropertyRecord | null }
>();

export function isServerQuotaError(err: unknown): boolean {
  const rawCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    rawCode.includes('resource-exhausted') ||
    rawCode.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('429')
  );
}

export function invalidateServerPropertiesCache(propertyId?: string): void {
  publishedListCache = null;
  publishedListInFlight = null;
  serverQuotaCooldownUntil = 0;
  if (propertyId && propertyId.trim()) {
    const cleanId = propertyId.trim();
    publishedByIdCache.delete(cleanId);
    lastKnownPublishedProperties = lastKnownPublishedProperties.filter(
      (item) => item.id !== cleanId
    );
  } else {
    publishedByIdCache.clear();
    lastKnownPublishedProperties = [];
  }
}

export function getCachedPublishedPropertiesIfWarm(): PropertyRecord[] | null {
  const now = Date.now();
  if (publishedListCache && publishedListCache.expiresAt > now) {
    return publishedListCache.items;
  }
  if (lastKnownPublishedProperties.length > 0) {
    return lastKnownPublishedProperties;
  }
  return null;
}

export function getCachedPublishedPropertyIfWarm(
  propertyId: string
): PropertyRecord | null {
  if (!VALID_ID_RE.test(propertyId)) return null;
  const now = Date.now();
  const byId = publishedByIdCache.get(propertyId);
  if (byId && byId.expiresAt > now && byId.property) {
    return byId.property;
  }
  if (publishedListCache && publishedListCache.expiresAt > now) {
    return publishedListCache.items.find((p) => p.id === propertyId) ?? null;
  }
  return lastKnownPublishedProperties.find((p) => p.id === propertyId) ?? null;
}

async function getServerFirestoreDb() {
  if (!cachedDbPromise) {
    cachedDbPromise = (async () => {
      const __filename = fileURLToPath(import.meta.url);
      const rootDir = path.resolve(path.dirname(__filename), '..');
      let activeConfig: AppletFirebaseConfig = FIRESTORE_FALLBACK_CONFIG;
      try {
        const raw = await fs.readFile(
          path.join(rootDir, 'firebase-applet-config.json'),
          'utf8'
        );
        const parsed = JSON.parse(raw) as Partial<AppletFirebaseConfig>;
        if (parsed && parsed.firestoreDatabaseId && parsed.projectId && parsed.apiKey) {
          activeConfig = parsed as AppletFirebaseConfig;
        }
      } catch {
        activeConfig = FIRESTORE_FALLBACK_CONFIG;
      }

      const primaryConfig = activeConfig.firestoreDatabaseId
        ? activeConfig
        : FIRESTORE_FALLBACK_CONFIG;
      const primaryDatabaseId =
        primaryConfig.firestoreDatabaseId ||
        'ai-studio-8b43bad9-c928-4f4b-bb9e-07c1215521d8';

      const existing = getApps().some((a) => a.name === CRM_APP_NAME);
      const app = existing
        ? getApp(CRM_APP_NAME)
        : initializeApp(primaryConfig, CRM_APP_NAME);
      return getFirestore(app, primaryDatabaseId);
    })().catch((err) => {
      cachedDbPromise = null;
      throw err;
    });
  }
  return cachedDbPromise;
}

function getConfiguredFeedToken(): string {
  return (process.env.CRM_FEED_TOKEN || '').trim();
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const hashProvided = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashExpected = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashProvided, hashExpected);
}

function verifyCrmFeedAuth(req: express.Request): {
  authorized: boolean;
  tokenRequired: boolean;
} {
  const expected = getConfiguredFeedToken();
  if (!expected) {
    return { authorized: true, tokenRequired: false };
  }

  const authHeader = req.get('authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided =
    (bearerMatch?.[1] || '').trim() ||
    (req.get('x-api-key') || '').trim() ||
    (typeof req.query.token === 'string' ? req.query.token.trim() : '');

  if (!provided) {
    return { authorized: false, tokenRequired: true };
  }
  return {
    authorized: timingSafeTokenMatch(provided, expected),
    tokenRequired: true,
  };
}

function applyFeedResponseHeaders(
  res: express.Response,
  tokenRequired: boolean,
  contentType: string
) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (tokenRequired) {
    res.setHeader('Cache-Control', 'no-store');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
}

export function resolveRequestBaseUrl(req: express.Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/\s]+/i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl;
  }
  const forwardedProto = (req.get('x-forwarded-proto') || '').split(',')[0].trim();
  const proto = forwardedProto === 'https' || forwardedProto === 'http'
    ? forwardedProto
    : req.protocol || 'http';
  const forwardedHost = (req.get('x-forwarded-host') || '').split(',')[0].trim();
  const host = forwardedHost || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export function toIsoTimestamp(val: unknown): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  if (typeof val === 'object') {
    const maybe = val as {
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof maybe.toDate === 'function') {
      try {
        return maybe.toDate().toISOString();
      } catch {
        return undefined;
      }
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      const ms =
        maybe.seconds * 1000 + Math.round((Number(maybe.nanoseconds) || 0) / 1e6);
      return new Date(ms).toISOString();
    }
  }
  return undefined;
}

function normalizeCoord(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num === 0) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizePricingMatrix(raw: unknown): UnitPricingMatrix | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: UnitPricingMatrix = {};
  if (r.defaultPricing && typeof r.defaultPricing === 'object') {
    out.defaultPricing = r.defaultPricing as PlanComponentPricingProfile;
  }
  if (r.byPlan && typeof r.byPlan === 'object') {
    const byPlan: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> = {};
    let hasPlan = false;
    for (const plan of PAYMENT_PLAN_OPTIONS) {
      const p = (r.byPlan as Record<string, unknown>)[plan];
      if (p && typeof p === 'object') {
        byPlan[plan] = p as PlanComponentPricingProfile;
        hasPlan = true;
      }
    }
    if (hasPlan) {
      out.byPlan = byPlan;
    }
  }
  return out.defaultPricing || out.byPlan ? out : undefined;
}

function mapServerPropertyDoc(id: string, raw: Record<string, unknown>): PropertyRecord {
  const prop = raw as unknown as PropertyRecord;
  const normalizedPlans = sanitizePaymentPlansList(prop.paymentPlans);
  return {
    ...prop,
    id,
    lat: normalizeCoord(prop.lat, 17.3924, -90, 90),
    lng: normalizeCoord(prop.lng, 78.3324, -180, 180),
    ...(normalizedPlans.length > 0 ? { paymentPlans: normalizedPlans } : {}),
  };
}

function mapServerUnitDoc(
  id: string,
  data: Record<string, unknown>,
  propertyId: string
): Partial<PropertyUnitItem> {
  const pricingMatrix = sanitizePricingMatrix(data.pricingMatrix);
  const paymentPlans = Array.isArray(data.paymentPlans)
    ? sanitizePaymentPlansList(data.paymentPlans)
    : undefined;
  const sellerType: UnitSellerCategory | undefined =
    data.sellerType === 'Builder Unit' ||
    data.sellerType === 'Investor Unit' ||
    data.sellerType === 'Landlord Unit' ||
    data.sellerType === 'Resale'
      ? data.sellerType
      : undefined;

  return {
    id,
    propertyId: typeof data.propertyId === 'string' ? data.propertyId : propertyId,
    publishStatus:
      data.publishStatus === 'draft' || data.publishStatus === 'sold_out'
        ? data.publishStatus
        : 'published',
    unitNumber: typeof data.unitNumber === 'string' ? data.unitNumber : id,
    blockName: typeof data.blockName === 'string' ? data.blockName : 'Tower A',
    floorNumber: typeof data.floorNumber === 'number' ? data.floorNumber : 0,
    status:
      data.status === 'available' || data.status === 'reserved' || data.status === 'sold'
        ? data.status
        : 'available',
    unitCategory:
      typeof data.unitCategory === 'string'
        ? (data.unitCategory as PropertyUnitItem['unitCategory'])
        : undefined,
    ...(sellerType ? { sellerType } : {}),
    ...(typeof data.ownerName === 'string' && data.ownerName.trim()
      ? { ownerName: data.ownerName.trim() }
      : {}),
    ...(paymentPlans && paymentPlans.length > 0 ? { paymentPlans } : {}),
    configId: typeof data.configId === 'string' ? data.configId : undefined,
    configLabel: typeof data.configLabel === 'string' ? data.configLabel : undefined,
    bhk: typeof data.bhk === 'string' ? data.bhk : undefined,
    areaSqFt: typeof data.areaSqFt === 'number' ? data.areaSqFt : undefined,
    plotSizeSqYards:
      typeof data.plotSizeSqYards === 'number' ? data.plotSizeSqYards : undefined,
    facing: typeof data.facing === 'string' ? data.facing : undefined,
    price: typeof data.price === 'number' ? data.price : undefined,
    priceFormatted:
      typeof data.priceFormatted === 'string' ? data.priceFormatted : undefined,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    ...(pricingMatrix ? { pricingMatrix } : {}),
    isPersisted: true,
    updatedAt: data.updatedAt,
  };
}

export async function fetchPublishedProperties(options?: {
  forceRefresh?: boolean;
  fallbackToStaleOnError?: boolean;
}): Promise<PropertyRecord[]> {
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);
  const allowStale = options?.fallbackToStaleOnError ?? true;

  if (!forceRefresh && publishedListCache && publishedListCache.expiresAt > now) {
    return publishedListCache.items;
  }

  if (!forceRefresh && now < serverQuotaCooldownUntil) {
    if (allowStale && lastKnownPublishedProperties.length > 0) {
      return lastKnownPublishedProperties;
    }
    throw new Error(
      'Firestore daily read quota exceeded (server cooldown active). Cached records are unavailable until quota resets.'
    );
  }

  if (!forceRefresh && publishedListInFlight) {
    return publishedListInFlight;
  }

  const runFetch = (async () => {
    const db = await getServerFirestoreDb();
    const collected: PropertyRecord[] = [];
    let cursor: QueryDocumentSnapshot | null = null;

    for (let page = 0; page < SERVER_MAX_PAGES; page++) {
      const snap: QuerySnapshot = await getDocs(
        cursor
          ? query(
              collection(db, 'properties'),
              where('publishStatus', '==', 'published'),
              limit(SERVER_PAGE_SIZE),
              startAfter(cursor)
            )
          : query(
              collection(db, 'properties'),
              where('publishStatus', '==', 'published'),
              limit(SERVER_PAGE_SIZE)
            )
      );
      for (const d of snap.docs) {
        collected.push(mapServerPropertyDoc(d.id, d.data() as Record<string, unknown>));
      }
      if (snap.docs.length < SERVER_PAGE_SIZE) {
        break;
      }
      cursor = snap.docs[snap.docs.length - 1];
    }

    const doneAt = Date.now();
    serverQuotaCooldownUntil = 0;
    lastKnownPublishedProperties = collected;
    publishedListCache = {
      expiresAt: doneAt + SERVER_PROPERTIES_CACHE_TTL_MS,
      items: collected,
    };
    for (const item of collected) {
      publishedByIdCache.set(item.id, {
        expiresAt: doneAt + SERVER_PROPERTIES_CACHE_TTL_MS,
        property: item,
      });
    }
    return collected;
  })();

  publishedListInFlight = runFetch;
  try {
    return await runFetch;
  } catch (err) {
    if (isServerQuotaError(err)) {
      serverQuotaCooldownUntil = Date.now() + SERVER_QUOTA_COOLDOWN_MS;
      if (allowStale && lastKnownPublishedProperties.length > 0) {
        return lastKnownPublishedProperties;
      }
    }
    throw err;
  } finally {
    if (publishedListInFlight === runFetch) {
      publishedListInFlight = null;
    }
  }
}

export async function fetchPublishedPropertyById(
  propertyId: string,
  options?: { fallbackToStaleOnError?: boolean }
): Promise<PropertyRecord | null> {
  if (!VALID_ID_RE.test(propertyId)) return null;
  const now = Date.now();
  const allowStale = options?.fallbackToStaleOnError ?? true;

  const cached = publishedByIdCache.get(propertyId);
  if (cached && cached.expiresAt > now) {
    return cached.property;
  }

  if (publishedListCache && publishedListCache.expiresAt > now) {
    const fromList = publishedListCache.items.find((p) => p.id === propertyId) ?? null;
    publishedByIdCache.set(propertyId, {
      expiresAt: now + SERVER_PROPERTIES_CACHE_TTL_MS,
      property: fromList,
    });
    return fromList;
  }

  if (now < serverQuotaCooldownUntil) {
    const stale = lastKnownPublishedProperties.find((p) => p.id === propertyId) ?? null;
    if (allowStale && stale) return stale;
    throw new Error(
      'Firestore daily read quota exceeded (server cooldown active).'
    );
  }

  try {
    const db = await getServerFirestoreDb();
    const snap = await getDoc(doc(db, 'properties', propertyId));
    if (!snap.exists()) {
      publishedByIdCache.set(propertyId, {
        expiresAt: Date.now() + SERVER_PROPERTIES_CACHE_TTL_MS,
        property: null,
      });
      return null;
    }
    const data = snap.data() as Record<string, unknown>;
    const mapped =
      data.publishStatus === 'published' ? mapServerPropertyDoc(snap.id, data) : null;
    publishedByIdCache.set(propertyId, {
      expiresAt: Date.now() + SERVER_PROPERTIES_CACHE_TTL_MS,
      property: mapped,
    });
    return mapped;
  } catch (err) {
    if (isServerQuotaError(err)) {
      serverQuotaCooldownUntil = Date.now() + SERVER_QUOTA_COOLDOWN_MS;
      const stale = lastKnownPublishedProperties.find((p) => p.id === propertyId) ?? null;
      if (allowStale && stale) return stale;
    }
    throw err;
  }
}

async function fetchPublishedUnitsForProperty(
  propertyId: string
): Promise<Partial<PropertyUnitItem>[]> {
  const db = await getServerFirestoreDb();
  const q = query(
    collection(db, 'properties', propertyId, 'units'),
    where('publishStatus', '==', 'published')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) =>
    mapServerUnitDoc(d.id, d.data() as Record<string, unknown>, propertyId)
  );
}

async function fetchPublishedMediaForProperty(
  propertyId: string
): Promise<PropertyMediaItem[]> {
  const db = await getServerFirestoreDb();
  const q = query(
    collection(db, 'properties', propertyId, 'media'),
    where('publishStatus', '==', 'published')
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ ...(d.data() as PropertyMediaItem), id: d.id }))
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
}

function isSafeExternalOrLocalAssetUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    /^https?:\/\//i.test(trimmed) ||
    (trimmed.startsWith('/assets/') && !trimmed.includes('..'))
  );
}

function resolveFeedImageUrl(
  rawUrl: string | undefined,
  fallbackPath: string,
  baseUrl: string,
  includeInlineData: boolean
): string {
  if (!rawUrl || !rawUrl.trim()) return '';
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/assets/') && !trimmed.includes('..')) {
    return `${baseUrl}${trimmed}`;
  }
  if (trimmed.startsWith('data:image/')) {
    return includeInlineData ? trimmed : `${baseUrl}${fallbackPath}`;
  }
  return '';
}

export interface CrmFeedUnitPayload {
  id: string;
  projectId: string;
  projectTitle: string;
  unitNumber: string;
  phaseName?: string;
  blockName: string;
  floorNumber: number;
  status: string;
  unitCategory?: string;
  sellerType: UnitSellerCategory;
  ownerName?: string;
  bhk: string;
  configId: string;
  configLabel: string;
  areaSqFt: number;
  plotSizeSqYards?: number;
  facing: string;
  isCornerUnit?: boolean;
  price: number;
  priceFormatted: string;
  paymentPlans: PaymentPlanOption[];
  pricingMatrix?: UnitPricingMatrix;
  notes?: string;
  isPersisted: boolean;
}

export interface CrmFeedProjectPayload {
  id: string;
  title: string;
  developer: string;
  propertyType: string;
  possessionStatus: string;
  publishStatus: string;
  reraId: string;
  description: string;
  portalUrl: string;
  coverImageUrl: string;
  location: {
    address: string;
    locality: string;
    city: string;
    lat: number;
    lng: number;
    googleMapsUrl?: string;
    highlights: PropertyRecord['locationHighlights'];
  };
  pricing: {
    currency: string;
    minPrice: number;
    maxPrice: number;
    priceDisplay: string;
    minAreaSqFt: number;
    maxAreaSqFt: number;
  };
  specs: {
    totalUnits: number;
    totalTowers: number;
    landExtent?: string;
    roadWidthsFt?: number[];
    hasClubhouse?: boolean;
    bhkOptions: string[];
  };
  towers: PropertyRecord['towers'];
  flatConfigs: PropertyRecord['flatConfigs'];
  costSheet: PropertyRecord['costSheet'];
  paymentPlans: PaymentPlanOption[];
  approvedBanks: string[];
  amenities: string[];
  developerProfile: {
    about?: string;
    experienceYears?: number;
    locations?: string[];
  };
  pros: string[];
  cons: string[];
  faqs: Array<{ id: string; question: string; answer: string }>;
  inventorySummary: {
    totalCount: number;
    availableCount: number;
    reservedCount: number;
    soldCount: number;
    availabilityPct: number;
    minAvailablePrice: number | null;
    minAvailablePriceFormatted: string;
    persistedOverrideCount: number;
    sellerCounts: Record<UnitSellerCategory, number>;
    blocks: Array<{
      blockName: string;
      phaseName?: string;
      total: number;
      available: number;
      reserved: number;
      sold: number;
    }>;
  };
  units?: CrmFeedUnitPayload[];
  media?: Array<{
    id: string;
    category: string;
    title: string;
    flatConfigLabel?: string;
    floorLevel?: string;
    imageUrl: string;
    sortOrder: number;
  }>;
  updatedAt?: string;
  createdAt?: string;
}

async function buildCrmFeedProjectPayload(params: {
  property: PropertyRecord;
  baseUrl: string;
  includeUnits: boolean;
  includeMedia: boolean;
  includeMediaData: boolean;
  unitScope: 'all' | 'persisted';
  sellerTypeFilter?: UnitSellerCategory;
  unitStatusFilter?: string;
}): Promise<CrmFeedProjectPayload> {
  const {
    property,
    baseUrl,
    includeUnits,
    includeMedia,
    includeMediaData,
    unitScope,
    sellerTypeFilter,
    unitStatusFilter,
  } = params;

  const [persistedUnits, mediaItems] = await Promise.all([
    fetchPublishedUnitsForProperty(property.id),
    includeMedia ? fetchPublishedMediaForProperty(property.id) : Promise.resolve([]),
  ]);

  const rawInventory = buildPropertyUnitInventory(property, persistedUnits);
  const resolvedInventory = applyCostSheetAvailabilityOverrides(
    rawInventory.units,
    property
  );

  const phaseByTower = new Map<string, string>();
  for (const t of property.towers || []) {
    if (t.name && t.phaseName) {
      phaseByTower.set(t.name.trim().toLowerCase(), t.phaseName.trim());
    }
  }

  const sanitizedMetrics = getSanitizedPropertyMetrics(property);

  const sellerCounts: Record<UnitSellerCategory, number> = {
    'Builder Unit': 0,
    'Investor Unit': 0,
    'Landlord Unit': 0,
    Resale: 0,
  };
  let avail = 0;
  let resv = 0;
  let sold = 0;
  let minAvail: number | null = null;
  const blockAgg = new Map<
    string,
    { total: number; available: number; reserved: number; sold: number }
  >();

  const mappedUnits: CrmFeedUnitPayload[] = [];
  for (const u of resolvedInventory.units) {
    const seller: UnitSellerCategory = u.sellerType || 'Builder Unit';
    sellerCounts[seller] += 1;
    if (u.status === 'available') {
      avail += 1;
      if (u.price > 0 && (minAvail === null || u.price < minAvail)) {
        minAvail = u.price;
      }
    } else if (u.status === 'reserved') {
      resv += 1;
    } else {
      sold += 1;
    }

    const blk = blockAgg.get(u.blockName) || {
      total: 0,
      available: 0,
      reserved: 0,
      sold: 0,
    };
    blk.total += 1;
    blk[u.status] += 1;
    blockAgg.set(u.blockName, blk);

    if (!includeUnits) continue;
    if (unitScope === 'persisted' && !u.isPersisted) continue;
    if (sellerTypeFilter && seller !== sellerTypeFilter) continue;
    if (unitStatusFilter && u.status !== unitStatusFilter) continue;

    mappedUnits.push({
      id: u.id,
      projectId: property.id,
      projectTitle: property.title,
      unitNumber: u.unitNumber,
      ...(phaseByTower.get((u.blockName || '').trim().toLowerCase())
        ? { phaseName: phaseByTower.get((u.blockName || '').trim().toLowerCase()) }
        : {}),
      blockName: u.blockName,
      floorNumber: u.floorNumber,
      status: u.status,
      ...(u.unitCategory ? { unitCategory: u.unitCategory } : {}),
      sellerType: seller,
      ...(u.ownerName ? { ownerName: u.ownerName } : {}),
      bhk: u.bhk,
      configId: u.configId,
      configLabel: u.configLabel,
      areaSqFt: u.areaSqFt,
      ...(u.plotSizeSqYards ? { plotSizeSqYards: u.plotSizeSqYards } : {}),
      facing: u.facing,
      ...(u.isCornerUnit ? { isCornerUnit: true } : {}),
      price: u.price,
      priceFormatted: u.priceFormatted,
      paymentPlans: sanitizePaymentPlansList(
        u.paymentPlans,
        sanitizePaymentPlansList(property.paymentPlans, ['Flexible'])
      ),
      ...(u.pricingMatrix ? { pricingMatrix: u.pricingMatrix } : {}),
      ...(u.notes ? { notes: u.notes } : {}),
      isPersisted: Boolean(u.isPersisted),
    });
  }

  const totalCount = resolvedInventory.units.length;
  const coverImageUrl = resolveFeedImageUrl(
    property.coverImage,
    `/api/feed/projects/${encodeURIComponent(property.id)}/cover`,
    baseUrl,
    includeMediaData
  );

  return {
    id: property.id,
    title: property.title,
    developer: property.developer,
    propertyType: property.propertyType,
    possessionStatus: property.possessionStatus,
    publishStatus: property.publishStatus,
    reraId: property.reraId || '',
    description: property.description || '',
    portalUrl: `${baseUrl}/projects/${encodeURIComponent(property.id)}`,
    coverImageUrl,
    location: {
      address: property.address,
      locality: property.locality,
      city: property.city,
      lat: property.lat,
      lng: property.lng,
      ...(property.googleMapsUrl ? { googleMapsUrl: property.googleMapsUrl } : {}),
      highlights: property.locationHighlights || [],
    },
    pricing: {
      currency: property.currency || 'INR',
      minPrice: sanitizedMetrics.minPrice,
      maxPrice: sanitizedMetrics.maxPrice,
      priceDisplay: sanitizedMetrics.priceDisplay,
      minAreaSqFt: sanitizedMetrics.minAreaSqFt,
      maxAreaSqFt: sanitizedMetrics.maxAreaSqFt,
    },
    specs: {
      totalUnits: property.totalUnits,
      totalTowers: property.totalTowers,
      ...(property.landExtent ? { landExtent: property.landExtent } : {}),
      ...(property.roadWidthsFt && property.roadWidthsFt.length > 0
        ? { roadWidthsFt: property.roadWidthsFt }
        : {}),
      ...(property.hasClubhouse !== undefined
        ? { hasClubhouse: property.hasClubhouse }
        : {}),
      bhkOptions: property.bhkOptions || [],
    },
    towers: property.towers || [],
    flatConfigs: property.flatConfigs || [],
    costSheet: property.costSheet,
    paymentPlans: sanitizePaymentPlansList(property.paymentPlans, ['Flexible']),
    approvedBanks: property.approvedBanks || [],
    amenities: property.amenities || [],
    developerProfile: {
      ...(property.builderAbout ? { about: property.builderAbout } : {}),
      ...(property.builderExperienceYears
        ? { experienceYears: property.builderExperienceYears }
        : {}),
      ...(property.builderLocations && property.builderLocations.length > 0
        ? { locations: property.builderLocations }
        : {}),
    },
    pros: property.pros || [],
    cons: property.cons || [],
    faqs: (property.faqs || []).map((f) => ({
      id: f.id,
      question: f.question,
      answer: f.answer,
    })),
    inventorySummary: {
      totalCount,
      availableCount: avail,
      reservedCount: resv,
      soldCount: sold,
      availabilityPct: totalCount > 0 ? Math.round((avail / totalCount) * 100) : 0,
      minAvailablePrice: minAvail,
      minAvailablePriceFormatted:
        minAvail && minAvail > 0
          ? sanitizedMetrics.priceDisplay.split(/[–-]/)[0].trim()
          : 'On Request',
      persistedOverrideCount: rawInventory.persistedOverrideCount,
      sellerCounts,
      blocks: Array.from(blockAgg.entries()).map(([blockName, counts]) => ({
        blockName,
        ...(phaseByTower.get(blockName.trim().toLowerCase())
          ? { phaseName: phaseByTower.get(blockName.trim().toLowerCase()) }
          : {}),
        ...counts,
      })),
    },
    ...(includeUnits ? { units: mappedUnits } : {}),
    ...(includeMedia
      ? {
          media: mediaItems.map((m, idx) => {
            const mediaId = m.id || `media-${idx + 1}`;
            return {
              id: mediaId,
              category: m.category,
              title: m.title,
              ...(m.flatConfigLabel ? { flatConfigLabel: m.flatConfigLabel } : {}),
              ...(m.floorLevel ? { floorLevel: m.floorLevel } : {}),
              imageUrl: resolveFeedImageUrl(
                m.imageUrl,
                `/api/feed/projects/${encodeURIComponent(property.id)}/media/${encodeURIComponent(mediaId)}`,
                baseUrl,
                includeMediaData
              ),
              sortOrder: m.sortOrder,
            };
          }),
        }
      : {}),
    ...(toIsoTimestamp(property.updatedAt)
      ? { updatedAt: toIsoTimestamp(property.updatedAt) }
      : {}),
    ...(toIsoTimestamp(property.createdAt)
      ? { createdAt: toIsoTimestamp(property.createdAt) }
      : {}),
  };
}

function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  str = str.replace(/\r?\n/g, ' | ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildProjectsCsv(projects: CrmFeedProjectPayload[]): string {
  const headers = [
    'Project ID',
    'Title',
    'Developer',
    'Property Type',
    'Possession Status',
    'RERA ID',
    'Locality',
    'City',
    'Address',
    'Latitude',
    'Longitude',
    'Currency',
    'Min Price',
    'Max Price',
    'Price Display',
    'Min Area SqFt',
    'Max Area SqFt',
    'Total Units',
    'Total Towers',
    'Land Extent',
    'BHK Options',
    'Phases & Towers',
    'Base Rate',
    'Floor Rise',
    'Facing / PLC',
    'Car Parking',
    'Clubhouse',
    'Amenities Fee',
    'Infra Fee',
    'GST Notes',
    'Stamp Duty Notes',
    'Other Charges',
    'Payment Plans',
    'Approved Banks',
    'Amenities',
    'Available Units',
    'Reserved Units',
    'Sold Units',
    'Builder Units',
    'Landlord Units',
    'Investor Units',
    'Resale Units',
    'Pros',
    'Cons',
    'FAQ Count',
    'Cover Image URL',
    'Portal URL',
    'Updated At',
  ];

  const rows = projects.map((p) => {
    const towerSummary = p.towers
      .map(
        (t) =>
          `${t.phaseName ? `${t.phaseName}: ` : ''}${t.name}${
            t.baseRatePerSqFt ? ` (${t.baseRatePerSqFt}/sqft)` : ''
          }${t.completionDate ? ` [${t.completionDate}]` : ''}`
      )
      .join('; ');
    return [
      p.id,
      p.title,
      p.developer,
      p.propertyType,
      p.possessionStatus,
      p.reraId,
      p.location.locality,
      p.location.city,
      p.location.address,
      p.location.lat,
      p.location.lng,
      p.pricing.currency,
      p.pricing.minPrice,
      p.pricing.maxPrice,
      p.pricing.priceDisplay,
      p.pricing.minAreaSqFt,
      p.pricing.maxAreaSqFt,
      p.specs.totalUnits,
      p.specs.totalTowers,
      p.specs.landExtent || '',
      p.specs.bhkOptions.join('; '),
      towerSummary,
      p.costSheet?.baseRatePerSqFt || '',
      p.costSheet?.floorRiseCharge || '',
      p.costSheet?.plcNotes || '',
      p.costSheet?.carParkingFee || '',
      p.costSheet?.clubhouseFee || '',
      p.costSheet?.amenitiesFee || '',
      p.costSheet?.infraFee || '',
      p.costSheet?.gstNotes || '',
      p.costSheet?.stampDutyNotes || '',
      p.costSheet?.otherCharges || '',
      p.paymentPlans.join('; '),
      p.approvedBanks.join('; '),
      p.amenities.join('; '),
      p.inventorySummary.availableCount,
      p.inventorySummary.reservedCount,
      p.inventorySummary.soldCount,
      p.inventorySummary.sellerCounts['Builder Unit'],
      p.inventorySummary.sellerCounts['Landlord Unit'],
      p.inventorySummary.sellerCounts['Investor Unit'],
      p.inventorySummary.sellerCounts.Resale,
      p.pros.join('; '),
      p.cons.join('; '),
      p.faqs.length,
      p.coverImageUrl,
      p.portalUrl,
      p.updatedAt || '',
    ].map(escapeCsvCell);
  });

  return [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join(
    '\r\n'
  );
}

function buildUnitsCsv(projects: CrmFeedProjectPayload[]): string {
  const headers = [
    'Unit ID',
    'Project ID',
    'Project Title',
    'Unit Number',
    'Phase',
    'Tower / Block',
    'Floor',
    'Status',
    'Seller Category',
    'Owner Name',
    'Unit Category',
    'BHK',
    'Config Label',
    'Area SqFt',
    'Plot Size SqYds',
    'Facing',
    'Corner Unit',
    'Price',
    'Price Formatted',
    'Payment Plans',
    'Custom Rate / SqFt',
    'Notes',
  ];

  const rows: string[] = [];
  for (const p of projects) {
    for (const u of p.units || []) {
      rows.push(
        [
          u.id,
          u.projectId,
          u.projectTitle,
          u.unitNumber,
          u.phaseName || '',
          u.blockName,
          u.floorNumber,
          u.status,
          u.sellerType,
          u.ownerName || '',
          u.unitCategory || p.propertyType,
          u.bhk,
          u.configLabel,
          u.areaSqFt,
          u.plotSizeSqYards || '',
          u.facing,
          u.isCornerUnit ? 'Yes' : 'No',
          u.price,
          u.priceFormatted,
          u.paymentPlans.join('; '),
          u.pricingMatrix?.defaultPricing?.baseRatePerSqFt || '',
          u.notes || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

function escapeXml(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlTag(name: string, value: unknown): string {
  const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `<${safeName}>${escapeXml(value)}</${safeName}>`;
}

function buildProjectsXml(
  projects: CrmFeedProjectPayload[],
  generatedAt: string
): string {
  const projectXmlBlocks = projects.map((p) => {
    const towersXml = p.towers
      .map(
        (t) =>
          `      <tower>${xmlTag('name', t.name)}${xmlTag('phaseName', t.phaseName || '')}${xmlTag('reraId', t.reraId || '')}${xmlTag('floors', t.floors)}${xmlTag('unitsPerFloor', t.unitsPerFloor)}${xmlTag('status', t.status)}${xmlTag('completionDate', t.completionDate)}${xmlTag('baseRatePerSqFt', t.baseRatePerSqFt || '')}</tower>`
      )
      .join('\n');

    const configsXml = p.flatConfigs
      .map(
        (c) =>
          `      <configuration>${xmlTag('id', c.id)}${xmlTag('label', c.label)}${xmlTag('bhk', c.bhk)}${xmlTag('superBuiltUpSqFt', c.superBuiltUpSqFt)}${xmlTag('carpetAreaSqFt', c.carpetAreaSqFt)}${xmlTag('basePrice', c.basePrice)}${xmlTag('allInclusivePrice', c.allInclusivePrice)}${xmlTag('priceFormatted', c.priceFormatted)}${xmlTag('facing', c.facing)}</configuration>`
      )
      .join('\n');

    const faqsXml = p.faqs
      .map(
        (f) =>
          `      <faq>${xmlTag('question', f.question)}${xmlTag('answer', f.answer)}</faq>`
      )
      .join('\n');

    const unitsXml = (p.units || [])
      .map(
        (u) =>
          `      <unit>${xmlTag('id', u.id)}${xmlTag('unitNumber', u.unitNumber)}${xmlTag('phaseName', u.phaseName || '')}${xmlTag('blockName', u.blockName)}${xmlTag('floorNumber', u.floorNumber)}${xmlTag('status', u.status)}${xmlTag('sellerType', u.sellerType)}${xmlTag('ownerName', u.ownerName || '')}${xmlTag('bhk', u.bhk)}${xmlTag('areaSqFt', u.areaSqFt)}${xmlTag('facing', u.facing)}${xmlTag('price', u.price)}${xmlTag('priceFormatted', u.priceFormatted)}${xmlTag('paymentPlans', u.paymentPlans.join(', '))}</unit>`
      )
      .join('\n');

    return [
      '  <project>',
      `    ${xmlTag('id', p.id)}`,
      `    ${xmlTag('title', p.title)}`,
      `    ${xmlTag('developer', p.developer)}`,
      `    ${xmlTag('propertyType', p.propertyType)}`,
      `    ${xmlTag('possessionStatus', p.possessionStatus)}`,
      `    ${xmlTag('reraId', p.reraId)}`,
      `    ${xmlTag('description', p.description)}`,
      `    ${xmlTag('portalUrl', p.portalUrl)}`,
      `    ${xmlTag('coverImageUrl', p.coverImageUrl)}`,
      `    <location>${xmlTag('address', p.location.address)}${xmlTag('locality', p.location.locality)}${xmlTag('city', p.location.city)}${xmlTag('lat', p.location.lat)}${xmlTag('lng', p.location.lng)}</location>`,
      `    <pricing>${xmlTag('currency', p.pricing.currency)}${xmlTag('minPrice', p.pricing.minPrice)}${xmlTag('maxPrice', p.pricing.maxPrice)}${xmlTag('priceDisplay', p.pricing.priceDisplay)}${xmlTag('minAreaSqFt', p.pricing.minAreaSqFt)}${xmlTag('maxAreaSqFt', p.pricing.maxAreaSqFt)}</pricing>`,
      `    <inventorySummary>${xmlTag('totalCount', p.inventorySummary.totalCount)}${xmlTag('availableCount', p.inventorySummary.availableCount)}${xmlTag('reservedCount', p.inventorySummary.reservedCount)}${xmlTag('soldCount', p.inventorySummary.soldCount)}</inventorySummary>`,
      `    <costSheet>${xmlTag('baseRatePerSqFt', p.costSheet?.baseRatePerSqFt || '')}${xmlTag('floorRiseCharge', p.costSheet?.floorRiseCharge || '')}${xmlTag('plcNotes', p.costSheet?.plcNotes || '')}${xmlTag('carParkingFee', p.costSheet?.carParkingFee || '')}${xmlTag('clubhouseFee', p.costSheet?.clubhouseFee || '')}${xmlTag('amenitiesFee', p.costSheet?.amenitiesFee || '')}${xmlTag('infraFee', p.costSheet?.infraFee || '')}${xmlTag('gstNotes', p.costSheet?.gstNotes || '')}${xmlTag('stampDutyNotes', p.costSheet?.stampDutyNotes || '')}${xmlTag('otherCharges', p.costSheet?.otherCharges || '')}</costSheet>`,
      `    <paymentPlans>${p.paymentPlans.map((pl) => xmlTag('plan', pl)).join('')}</paymentPlans>`,
      `    <amenities>${p.amenities.map((a) => xmlTag('amenity', a)).join('')}</amenities>`,
      `    <pros>${p.pros.map((pr) => xmlTag('item', pr)).join('')}</pros>`,
      `    <cons>${p.cons.map((co) => xmlTag('item', co)).join('')}</cons>`,
      `    <faqs>\n${faqsXml}\n    </faqs>`,
      `    <towers>\n${towersXml}\n    </towers>`,
      `    <flatConfigs>\n${configsXml}\n    </flatConfigs>`,
      ...(p.units ? [`    <units>\n${unitsXml}\n    </units>`] : []),
      `    ${xmlTag('updatedAt', p.updatedAt || '')}`,
      '  </project>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<crmProjectsFeed schemaVersion="1.0" source="Sirinava Estates" generatedAt="${escapeXml(generatedAt)}" totalProjects="${projects.length}">`,
    ...projectXmlBlocks,
    '</crmProjectsFeed>',
  ].join('\n');
}

export function sendSafeFeedImage(
  rawUrl: string | undefined,
  req: express.Request,
  res: express.Response,
  tokenRequired: boolean
) {
  if (!rawUrl || !rawUrl.trim()) {
    return res.status(404).json({ error: 'Image not available.' });
  }
  const trimmed = rawUrl.trim();

  // Serve safe raster data URLs directly as image bytes (blocks SVG/HTML XSS)
  const dataMatch = trimmed.match(
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i
  );
  if (dataMatch) {
    const ext = dataMatch[1].toLowerCase() === 'jpg' ? 'jpeg' : dataMatch[1].toLowerCase();
    const buf = Buffer.from(dataMatch[2], 'base64');
    applyFeedResponseHeaders(res, tokenRequired, `image/${ext}`);
    return res.send(buf);
  }

  if (isSafeExternalOrLocalAssetUrl(trimmed)) {
    const target = trimmed.startsWith('/')
      ? `${resolveRequestBaseUrl(req)}${trimmed}`
      : trimmed;
    return res.redirect(302, target);
  }

  return res.status(404).json({ error: 'Unsupported or unsafe image source.' });
}

function parseSellerFilter(raw: unknown): UnitSellerCategory | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return (UNIT_SELLER_CATEGORIES as readonly string[]).includes(trimmed)
    ? (trimmed as UnitSellerCategory)
    : undefined;
}

export function registerCrmFeedRoutes(app: express.Express) {
  // Feed capability & configuration status (never leaks token value)
  app.get('/api/feed/status', (req, res) => {
    const baseUrl = resolveRequestBaseUrl(req);
    const tokenRequired = Boolean(getConfiguredFeedToken());
    return res.json({
      tokenRequired,
      baseUrl,
      endpoints: {
        projectsJson: `${baseUrl}/api/feed/projects.json`,
        projectsSummaryJson: `${baseUrl}/api/feed/projects.json?include=summary`,
        projectsCsv: `${baseUrl}/api/feed/projects.csv`,
        projectsXml: `${baseUrl}/api/feed/projects.xml`,
        unitsJson: `${baseUrl}/api/feed/units.json`,
        unitsCsv: `${baseUrl}/api/feed/units.csv`,
      },
    });
  });

  // Master projects feed handler (/api/feed/projects, .json, .csv, .xml)
  const handleProjectsFeed = async (
    req: express.Request,
    res: express.Response,
    forcedFormat?: 'json' | 'csv' | 'xml'
  ) => {
    const auth = verifyCrmFeedAuth(req);
    if (!auth.authorized) {
      return res.status(401).json({
        error:
          'Unauthorized CRM feed request. Provide a valid token via Authorization: Bearer <token>, X-API-Key, or ?token=.',
      });
    }

    try {
      const formatParam = String(req.query.format || '').toLowerCase();
      const format: 'json' | 'csv' | 'xml' =
        forcedFormat ||
        (formatParam === 'csv' || formatParam === 'xml' ? formatParam : 'json');

      const includeRaw = String(req.query.include || 'full').toLowerCase();
      const includeParts = new Set(
        includeRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      const isSummaryOnly = includeParts.has('summary');
      const includeUnits =
        !isSummaryOnly &&
        (includeParts.has('full') || includeParts.has('units') || format === 'json');
      const includeMedia =
        !isSummaryOnly &&
        (includeParts.has('full') || includeParts.has('media'));
      const includeMediaData = req.query.includeMediaData === '1';
      const unitScope: 'all' | 'persisted' =
        String(req.query.unitScope || '').toLowerCase() === 'persisted'
          ? 'persisted'
          : 'all';

      const cityFilter = String(req.query.city || '').trim().toLowerCase();
      const typeFilter = String(req.query.propertyType || '').trim().toLowerCase();
      const possessionFilter = String(req.query.possessionStatus || '')
        .trim()
        .toLowerCase();
      const projectIdFilter = String(req.query.projectId || '').trim();
      const sellerTypeFilter = parseSellerFilter(req.query.sellerType);
      const unitStatusFilter = String(req.query.status || '').trim().toLowerCase();

      const updatedSinceRaw = String(req.query.updatedSince || '').trim();
      const updatedSinceMs = updatedSinceRaw ? Date.parse(updatedSinceRaw) : NaN;

      let properties = await fetchPublishedProperties();

      if (projectIdFilter) {
        properties = properties.filter((p) => p.id === projectIdFilter);
      }
      if (cityFilter) {
        properties = properties.filter(
          (p) => (p.city || '').trim().toLowerCase() === cityFilter
        );
      }
      if (typeFilter) {
        properties = properties.filter(
          (p) => (p.propertyType || '').trim().toLowerCase() === typeFilter
        );
      }
      if (possessionFilter) {
        properties = properties.filter(
          (p) => (p.possessionStatus || '').trim().toLowerCase() === possessionFilter
        );
      }
      if (Number.isFinite(updatedSinceMs)) {
        properties = properties.filter((p) => {
          const iso = toIsoTimestamp(p.updatedAt);
          if (!iso) return true;
          return Date.parse(iso) >= updatedSinceMs;
        });
      }

      properties.sort((a, b) => a.title.localeCompare(b.title));

      const baseUrl = resolveRequestBaseUrl(req);
      const payloads = await Promise.all(
        properties.map((property) =>
          buildCrmFeedProjectPayload({
            property,
            baseUrl,
            includeUnits,
            includeMedia,
            includeMediaData,
            unitScope,
            sellerTypeFilter,
            unitStatusFilter:
              unitStatusFilter === 'available' ||
              unitStatusFilter === 'reserved' ||
              unitStatusFilter === 'sold'
                ? unitStatusFilter
                : undefined,
          })
        )
      );

      const generatedAt = new Date().toISOString();

      if (format === 'csv') {
        applyFeedResponseHeaders(
          res,
          auth.tokenRequired,
          'text/csv; charset=utf-8'
        );
        res.setHeader(
          'Content-Disposition',
          'inline; filename="sirinava-projects-feed.csv"'
        );
        return res.send(buildProjectsCsv(payloads));
      }

      if (format === 'xml') {
        applyFeedResponseHeaders(
          res,
          auth.tokenRequired,
          'application/xml; charset=utf-8'
        );
        return res.send(buildProjectsXml(payloads, generatedAt));
      }

      applyFeedResponseHeaders(
        res,
        auth.tokenRequired,
        'application/json; charset=utf-8'
      );
      return res.json({
        schemaVersion: '1.0',
        source: 'Sirinava Estates',
        generatedAt,
        totalProjects: payloads.length,
        projects: payloads,
      });
    } catch (err) {
      console.error('[/api/feed/projects] error:', err);
      const isQuota = isServerQuotaError(err);
      return res.status(isQuota ? 503 : 500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to generate CRM projects feed.',
        kind: isQuota ? 'quota-exceeded' : 'firestore-error',
      });
    }
  };

  app.get('/api/feed/projects', (req, res) => void handleProjectsFeed(req, res));
  app.get('/api/feed/projects.json', (req, res) =>
    void handleProjectsFeed(req, res, 'json')
  );
  app.get('/api/feed/projects.csv', (req, res) =>
    void handleProjectsFeed(req, res, 'csv')
  );
  app.get('/api/feed/projects.xml', (req, res) =>
    void handleProjectsFeed(req, res, 'xml')
  );

  // Unit-level inventory feed (/api/feed/units, .json, .csv)
  const handleUnitsFeed = async (
    req: express.Request,
    res: express.Response,
    forcedFormat?: 'json' | 'csv'
  ) => {
    const auth = verifyCrmFeedAuth(req);
    if (!auth.authorized) {
      return res.status(401).json({
        error:
          'Unauthorized CRM feed request. Provide a valid token via Authorization: Bearer <token>, X-API-Key, or ?token=.',
      });
    }

    try {
      const formatParam = String(req.query.format || '').toLowerCase();
      const format: 'json' | 'csv' =
        forcedFormat || (formatParam === 'csv' ? 'csv' : 'json');

      const projectIdFilter = String(req.query.projectId || '').trim();
      const cityFilter = String(req.query.city || '').trim().toLowerCase();
      const sellerTypeFilter = parseSellerFilter(req.query.sellerType);
      const unitStatusFilter = String(req.query.status || '').trim().toLowerCase();
      const unitScope: 'all' | 'persisted' =
        String(req.query.unitScope || '').toLowerCase() === 'persisted'
          ? 'persisted'
          : 'all';

      let properties = await fetchPublishedProperties();
      if (projectIdFilter) {
        properties = properties.filter((p) => p.id === projectIdFilter);
      }
      if (cityFilter) {
        properties = properties.filter(
          (p) => (p.city || '').trim().toLowerCase() === cityFilter
        );
      }

      const baseUrl = resolveRequestBaseUrl(req);
      const payloads = await Promise.all(
        properties.map((property) =>
          buildCrmFeedProjectPayload({
            property,
            baseUrl,
            includeUnits: true,
            includeMedia: false,
            includeMediaData: false,
            unitScope,
            sellerTypeFilter,
            unitStatusFilter:
              unitStatusFilter === 'available' ||
              unitStatusFilter === 'reserved' ||
              unitStatusFilter === 'sold'
                ? unitStatusFilter
                : undefined,
          })
        )
      );

      if (format === 'csv') {
        applyFeedResponseHeaders(
          res,
          auth.tokenRequired,
          'text/csv; charset=utf-8'
        );
        res.setHeader(
          'Content-Disposition',
          'inline; filename="sirinava-units-feed.csv"'
        );
        return res.send(buildUnitsCsv(payloads));
      }

      const units = payloads.flatMap((p) => p.units || []);
      applyFeedResponseHeaders(
        res,
        auth.tokenRequired,
        'application/json; charset=utf-8'
      );
      return res.json({
        schemaVersion: '1.0',
        source: 'Sirinava Estates',
        generatedAt: new Date().toISOString(),
        totalUnits: units.length,
        units,
      });
    } catch (err) {
      console.error('[/api/feed/units] error:', err);
      const isQuota = isServerQuotaError(err);
      return res.status(isQuota ? 503 : 500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to generate CRM units feed.',
        kind: isQuota ? 'quota-exceeded' : 'firestore-error',
      });
    }
  };

  app.get('/api/feed/units', (req, res) => void handleUnitsFeed(req, res));
  app.get('/api/feed/units.json', (req, res) =>
    void handleUnitsFeed(req, res, 'json')
  );
  app.get('/api/feed/units.csv', (req, res) =>
    void handleUnitsFeed(req, res, 'csv')
  );

  // Project cover image proxy endpoint for clean CRM image URLs
  app.get('/api/feed/projects/:projectId/cover', async (req, res) => {
    const auth = verifyCrmFeedAuth(req);
    if (!auth.authorized) {
      return res.status(401).json({ error: 'Unauthorized CRM feed request.' });
    }
    const rawId = String(req.params.projectId || '').trim();
    if (!VALID_ID_RE.test(rawId)) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }
    try {
      const property = await fetchPublishedPropertyById(rawId);
      if (!property) {
        return res.status(404).json({ error: 'Published project not found.' });
      }
      return sendSafeFeedImage(property.coverImage, req, res, auth.tokenRequired);
    } catch (err) {
      console.error('[/api/feed/projects/:id/cover] error:', err);
      return res.status(500).json({ error: 'Failed to load cover image.' });
    }
  });

  // Project gallery/floor-plan media proxy endpoint
  app.get('/api/feed/projects/:projectId/media/:mediaId', async (req, res) => {
    const auth = verifyCrmFeedAuth(req);
    if (!auth.authorized) {
      return res.status(401).json({ error: 'Unauthorized CRM feed request.' });
    }
    const rawProjectId = String(req.params.projectId || '').trim();
    const rawMediaId = String(req.params.mediaId || '').trim();
    if (!VALID_ID_RE.test(rawProjectId) || !VALID_ID_RE.test(rawMediaId)) {
      return res.status(400).json({ error: 'Invalid project or media ID.' });
    }
    try {
      const property = await fetchPublishedPropertyById(rawProjectId);
      if (!property) {
        return res.status(404).json({ error: 'Published project not found.' });
      }
      const db = await getServerFirestoreDb();
      const mediaSnap = await getDoc(
        doc(db, 'properties', rawProjectId, 'media', rawMediaId)
      );
      if (!mediaSnap.exists()) {
        return res.status(404).json({ error: 'Media item not found.' });
      }
      const data = mediaSnap.data() as Record<string, unknown>;
      if (data.publishStatus !== 'published') {
        return res.status(404).json({ error: 'Media item not published.' });
      }
      return sendSafeFeedImage(
        typeof data.imageUrl === 'string' ? data.imageUrl : '',
        req,
        res,
        auth.tokenRequired
      );
    } catch (err) {
      console.error('[/api/feed/projects/:id/media/:mediaId] error:', err);
      return res.status(500).json({ error: 'Failed to load media image.' });
    }
  });

  // Single-project detail endpoint (/api/feed/projects/:projectId or .json)
  app.get('/api/feed/projects/:projectId', async (req, res) => {
    const auth = verifyCrmFeedAuth(req);
    if (!auth.authorized) {
      return res.status(401).json({
        error:
          'Unauthorized CRM feed request. Provide a valid token via Authorization: Bearer <token>, X-API-Key, or ?token=.',
      });
    }
    const rawId = String(req.params.projectId || '')
      .trim()
      .replace(/\.json$/i, '');
    if (!VALID_ID_RE.test(rawId)) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }
    try {
      const property = await fetchPublishedPropertyById(rawId);
      if (!property) {
        return res.status(404).json({ error: 'Published project not found.' });
      }
      const baseUrl = resolveRequestBaseUrl(req);
      const payload = await buildCrmFeedProjectPayload({
        property,
        baseUrl,
        includeUnits: req.query.include !== 'summary',
        includeMedia: req.query.include !== 'summary',
        includeMediaData: req.query.includeMediaData === '1',
        unitScope:
          String(req.query.unitScope || '').toLowerCase() === 'persisted'
            ? 'persisted'
            : 'all',
        sellerTypeFilter: parseSellerFilter(req.query.sellerType),
      });

      applyFeedResponseHeaders(
        res,
        auth.tokenRequired,
        'application/json; charset=utf-8'
      );
      return res.json({
        schemaVersion: '1.0',
        source: 'Sirinava Estates',
        generatedAt: new Date().toISOString(),
        project: payload,
      });
    } catch (err) {
      console.error('[/api/feed/projects/:projectId] error:', err);
      const isQuota = isServerQuotaError(err);
      return res.status(isQuota ? 503 : 500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to fetch project CRM payload.',
        kind: isQuota ? 'quota-exceeded' : 'firestore-error',
      });
    }
  });
}
