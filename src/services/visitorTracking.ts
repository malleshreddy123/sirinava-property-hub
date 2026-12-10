import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  FIELD_LIMITS,
  PropertyRecord,
  VisitorDeviceType,
  VisitorNavigationStep,
  VisitorProjectEngagement,
  VisitorRoleType,
  VisitorSessionRecord,
} from '../types/property';

const VISITOR_ID_STORAGE_KEY = 'sirinava_visitor_id_v1';
const SESSION_STATE_STORAGE_KEY = 'sirinava_visitor_session_v1';
const IDLE_CUTOFF_MS = 60_000;
const PERIODIC_FLUSH_MS = 60_000;
const INITIAL_START_DELAY_MS = 3_000;
let visitorQuotaCooldownUntil = 0;

const BOT_UA_RE =
  /bot|crawler|spider|slurp|googlebot|bingbot|yandex|baiduspider|facebookexternalhit|whatsapp|slackbot|linkedinbot|twitterbot|discordbot|headlesschrome/i;

function isAutomatedCrawler(): boolean {
  if (typeof navigator === 'undefined') return true;
  if (navigator.webdriver) return true;
  const ua = navigator.userAgent || '';
  return BOT_UA_RE.test(ua);
}

function generateCompactToken(prefix: string, byteLen = 10): string {
  const bytes = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) return fallback;
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

function getLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function detectDeviceType(): VisitorDeviceType {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/ipad|tablet|playbook|silk/i.test(ua)) return 'tablet';
  if (/mobi|android|iphone|ipod/i.test(ua)) return 'mobile';
  if (window.innerWidth <= 767) return 'mobile';
  if (window.innerWidth <= 1024 && 'ontouchstart' in window) return 'tablet';
  return 'desktop';
}

function detectBrowserName(): string {
  if (typeof navigator === 'undefined') return 'Other';
  const ua = navigator.userAgent || '';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return 'Opera';
  if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'Safari';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  return 'Other';
}

function resolveReferrerHost(): string {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 'direct';
  const raw = (document.referrer || '').trim();
  if (!raw) return 'direct';
  try {
    const parsed = new URL(raw);
    if (parsed.hostname === window.location.hostname) return 'internal';
    return clampStr(parsed.hostname.replace(/^www\./i, ''), 160, 'direct');
  } catch {
    return 'direct';
  }
}

function resolveUtmSummary(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const parts: string[] = [];
  const src = params.get('utm_source')?.trim();
  const med = params.get('utm_medium')?.trim();
  const cmp = params.get('utm_campaign')?.trim();
  if (src) parts.push(src);
  if (med) parts.push(med);
  if (cmp) parts.push(cmp);
  return clampStr(parts.join(' / '), 120, '');
}

function getOrCreateVisitorIdentity(): {
  visitorId: string;
  isReturningVisitor: boolean;
} {
  if (typeof window === 'undefined') {
    return { visitorId: generateCompactToken('vis', 8), isReturningVisitor: false };
  }
  try {
    const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && FIELD_LIMITS.ID_REGEX.test(existing) && existing.length <= 128) {
      return { visitorId: existing, isReturningVisitor: true };
    }
    const created = generateCompactToken('vis', 8);
    window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    return { visitorId: created, isReturningVisitor: false };
  } catch {
    return { visitorId: generateCompactToken('vis', 8), isReturningVisitor: false };
  }
}

interface StoredSessionStub {
  sessionId: string;
  sessionToken: string;
  startedAtMs: number;
  createdInFirestore: boolean;
  createdUserId: string | null;
  totalActiveSeconds?: number;
  pageViewCount?: number;
  projectViewCount?: number;
  searchCount?: number;
  inquirySubmittedCount?: number;
  projectViews?: VisitorProjectEngagement[];
  navigationTrail?: VisitorNavigationStep[];
  searchQueries?: string[];
}

function loadSessionStub(): StoredSessionStub | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionStub>;
    if (
      typeof parsed.sessionId === 'string' &&
      FIELD_LIMITS.ID_REGEX.test(parsed.sessionId) &&
      typeof parsed.sessionToken === 'string' &&
      FIELD_LIMITS.ID_REGEX.test(parsed.sessionToken) &&
      parsed.sessionToken.length >= 8 &&
      typeof parsed.startedAtMs === 'number'
    ) {
      return {
        sessionId: parsed.sessionId,
        sessionToken: parsed.sessionToken,
        startedAtMs: parsed.startedAtMs,
        createdInFirestore: Boolean(parsed.createdInFirestore),
        createdUserId:
          typeof parsed.createdUserId === 'string' ? parsed.createdUserId : null,
        totalActiveSeconds:
          typeof parsed.totalActiveSeconds === 'number' ? parsed.totalActiveSeconds : 0,
        pageViewCount:
          typeof parsed.pageViewCount === 'number' ? parsed.pageViewCount : 0,
        projectViewCount:
          typeof parsed.projectViewCount === 'number' ? parsed.projectViewCount : 0,
        searchCount: typeof parsed.searchCount === 'number' ? parsed.searchCount : 0,
        inquirySubmittedCount:
          typeof parsed.inquirySubmittedCount === 'number'
            ? parsed.inquirySubmittedCount
            : 0,
        projectViews: Array.isArray(parsed.projectViews) ? parsed.projectViews : [],
        navigationTrail: Array.isArray(parsed.navigationTrail)
          ? parsed.navigationTrail
          : [],
        searchQueries: Array.isArray(parsed.searchQueries) ? parsed.searchQueries : [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveSessionStub(stub: StoredSessionStub): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_STATE_STORAGE_KEY, JSON.stringify(stub));
  } catch {
    // Ignore restricted sessionStorage contexts
  }
}

interface TrackerRuntimeState {
  initialized: boolean;
  disabled: boolean;
  sessionId: string;
  visitorId: string;
  sessionToken: string;
  createdInFirestore: boolean;
  createdUserId: string | null;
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
  lastInteractionMs: number;
  totalActiveSeconds: number;
  pageViewCount: number;
  projectViewCount: number;
  searchCount: number;
  inquirySubmittedCount: number;
  projectViews: VisitorProjectEngagement[];
  navigationTrail: VisitorNavigationStep[];
  searchQueries: string[];
  activeStepIndex: number | null;
  activeProjectId: string | null;
  dirty: boolean;
  writeChain: Promise<void>;
  tickTimer: number | null;
  flushTimer: number | null;
  startDelayTimer: number | null;
}

const runtime: TrackerRuntimeState = {
  initialized: false,
  disabled: false,
  sessionId: '',
  visitorId: '',
  sessionToken: '',
  createdInFirestore: false,
  createdUserId: null,
  userId: null,
  userName: null,
  userEmail: null,
  viewerRole: 'guest',
  isReturningVisitor: false,
  landingPath: '/',
  currentPath: '/',
  referrer: 'direct',
  utmSource: '',
  deviceType: 'desktop',
  browser: 'Chrome',
  screenSummary: '',
  dateKey: '',
  startedAtMs: 0,
  lastActiveAtMs: 0,
  lastInteractionMs: 0,
  totalActiveSeconds: 0,
  pageViewCount: 0,
  projectViewCount: 0,
  searchCount: 0,
  inquirySubmittedCount: 0,
  projectViews: [],
  navigationTrail: [],
  searchQueries: [],
  activeStepIndex: null,
  activeProjectId: null,
  dirty: false,
  writeChain: Promise.resolve(),
  tickTimer: null,
  flushTimer: null,
  startDelayTimer: null,
};

function sanitizeStep(step: VisitorNavigationStep): VisitorNavigationStep {
  return {
    stepIndex: Math.max(1, Math.round(step.stepIndex)),
    path: clampStr(step.path, 200, '/'),
    label: clampStr(step.label, 140, 'Portal Page'),
    section: clampStr(step.section, 60, 'explore'),
    propertyId: clampStr(step.propertyId, 128, ''),
    propertyTitle: clampStr(step.propertyTitle, 140, ''),
    enteredAtMs: step.enteredAtMs,
    dwellSeconds: Math.min(86400, Math.max(0, Math.round(step.dwellSeconds))),
  };
}

function sanitizeProjectView(item: VisitorProjectEngagement): VisitorProjectEngagement {
  return {
    propertyId: clampStr(item.propertyId, 128, 'unknown'),
    propertyTitle: clampStr(item.propertyTitle, 140, 'Project'),
    locality: clampStr(item.locality, 100, ''),
    city: clampStr(item.city, 80, ''),
    viewMode: item.viewMode,
    views: Math.max(1, Math.round(item.views)),
    dwellSeconds: Math.min(86400, Math.max(0, Math.round(item.dwellSeconds))),
    tabsVisited: item.tabsVisited.slice(0, 8).map((t) => clampStr(t, 40)).filter(Boolean),
    firstViewedAtMs: item.firstViewedAtMs,
    lastViewedAtMs: item.lastViewedAtMs,
  };
}

function persistRuntimeNow(): void {
  if (!runtime.initialized || runtime.disabled || !runtime.dirty) return;
  if (!runtime.sessionId || !runtime.visitorId || !runtime.sessionToken) return;
  if (Date.now() < visitorQuotaCooldownUntil) return;

  // Ensure auth UID matches Firestore current user before sending write
  const liveUid = auth.currentUser?.uid || null;
  if (runtime.createdInFirestore && runtime.createdUserId && !liveUid) {
    // Signed-out mid-session: rotate cleanly to a fresh guest session so immutable userId check stays valid
    const now = Date.now();
    runtime.sessionId = generateCompactToken('sess', 10);
    runtime.sessionToken = generateCompactToken('tok', 12);
    runtime.createdInFirestore = false;
    runtime.createdUserId = null;
    runtime.userId = null;
    runtime.userName = null;
    runtime.userEmail = null;
    runtime.viewerRole = 'guest';
    runtime.startedAtMs = now;
    runtime.lastActiveAtMs = now;
    runtime.totalActiveSeconds = 0;
    runtime.navigationTrail = runtime.navigationTrail.slice(-5);
    runtime.projectViews = runtime.projectViews.slice(-5);
    saveSessionStub({
      sessionId: runtime.sessionId,
      sessionToken: runtime.sessionToken,
      startedAtMs: runtime.startedAtMs,
      createdInFirestore: false,
      createdUserId: null,
    });
  }

  const effectiveUserId = liveUid && runtime.userId === liveUid ? liveUid : null;
  const effectiveViewerRole: VisitorRoleType = effectiveUserId
    ? runtime.viewerRole === 'admin'
      ? 'admin'
      : 'user'
    : 'guest';

  const boundedProjects = runtime.projectViews
    .slice(0, FIELD_LIMITS.VISITOR_PROJECT_VIEWS_MAX)
    .map(sanitizeProjectView);
  const boundedTrail = runtime.navigationTrail
    .slice(-FIELD_LIMITS.VISITOR_NAV_TRAIL_MAX)
    .map(sanitizeStep);
  const boundedSearches = runtime.searchQueries
    .slice(0, FIELD_LIMITS.VISITOR_SEARCH_QUERIES_MAX)
    .map((q) => clampStr(q, 120))
    .filter(Boolean);

  const snapshotPayload = {
    sessionId: runtime.sessionId,
    visitorId: runtime.visitorId,
    sessionToken: runtime.sessionToken,
    userId: effectiveUserId,
    userName: effectiveUserId ? clampStr(runtime.userName, 100) || null : null,
    userEmail: effectiveUserId ? clampStr(runtime.userEmail, 160) || null : null,
    viewerRole: effectiveViewerRole,
    isReturningVisitor: runtime.isReturningVisitor,
    landingPath: clampStr(runtime.landingPath, 200, '/'),
    currentPath: clampStr(runtime.currentPath, 200, '/'),
    referrer: clampStr(runtime.referrer, 160, 'direct'),
    utmSource: clampStr(runtime.utmSource, 120, ''),
    deviceType: runtime.deviceType,
    browser: clampStr(runtime.browser, 40, 'Other'),
    screenSummary: clampStr(runtime.screenSummary, 30, ''),
    dateKey: runtime.dateKey || getLocalDateKey(Date.now()),
    startedAtMs: runtime.startedAtMs,
    lastActiveAtMs: Math.max(runtime.startedAtMs, runtime.lastActiveAtMs),
    totalActiveSeconds: Math.min(86400, Math.max(0, Math.round(runtime.totalActiveSeconds))),
    pageViewCount: Math.min(1000, Math.max(0, runtime.pageViewCount)),
    projectViewCount: Math.min(1000, Math.max(0, runtime.projectViewCount)),
    searchCount: Math.min(500, Math.max(0, runtime.searchCount)),
    inquirySubmittedCount: Math.min(100, Math.max(0, runtime.inquirySubmittedCount)),
    projectViews: boundedProjects,
    navigationTrail: boundedTrail,
    searchQueries: boundedSearches,
  };

  runtime.dirty = false;
  const sessionRef = doc(db, 'visitorSessions', snapshotPayload.sessionId);

  runtime.writeChain = runtime.writeChain
    .then(async () => {
      if (!runtime.createdInFirestore) {
        await setDoc(sessionRef, {
          ...snapshotPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        runtime.createdInFirestore = true;
        runtime.createdUserId = effectiveUserId;
        saveSessionStub({
          sessionId: runtime.sessionId,
          sessionToken: runtime.sessionToken,
          startedAtMs: runtime.startedAtMs,
          createdInFirestore: true,
          createdUserId: effectiveUserId,
          totalActiveSeconds: snapshotPayload.totalActiveSeconds,
          pageViewCount: snapshotPayload.pageViewCount,
          projectViewCount: snapshotPayload.projectViewCount,
          searchCount: snapshotPayload.searchCount,
          inquirySubmittedCount: snapshotPayload.inquirySubmittedCount,
          projectViews: snapshotPayload.projectViews,
          navigationTrail: snapshotPayload.navigationTrail,
          searchQueries: snapshotPayload.searchQueries,
        });
      } else {
        try {
          await updateDoc(sessionRef, {
            userId: snapshotPayload.userId,
            userName: snapshotPayload.userName,
            userEmail: snapshotPayload.userEmail,
            viewerRole: snapshotPayload.viewerRole,
            currentPath: snapshotPayload.currentPath,
            lastActiveAtMs: snapshotPayload.lastActiveAtMs,
            totalActiveSeconds: snapshotPayload.totalActiveSeconds,
            pageViewCount: snapshotPayload.pageViewCount,
            projectViewCount: snapshotPayload.projectViewCount,
            searchCount: snapshotPayload.searchCount,
            inquirySubmittedCount: snapshotPayload.inquirySubmittedCount,
            projectViews: snapshotPayload.projectViews,
            navigationTrail: snapshotPayload.navigationTrail,
            searchQueries: snapshotPayload.searchQueries,
            updatedAt: serverTimestamp(),
          });
          if (!runtime.createdUserId && effectiveUserId) {
            runtime.createdUserId = effectiveUserId;
          }
          saveSessionStub({
            sessionId: runtime.sessionId,
            sessionToken: runtime.sessionToken,
            startedAtMs: runtime.startedAtMs,
            createdInFirestore: true,
            createdUserId: runtime.createdUserId,
            totalActiveSeconds: snapshotPayload.totalActiveSeconds,
            pageViewCount: snapshotPayload.pageViewCount,
            projectViewCount: snapshotPayload.projectViewCount,
            searchCount: snapshotPayload.searchCount,
            inquirySubmittedCount: snapshotPayload.inquirySubmittedCount,
            projectViews: snapshotPayload.projectViews,
            navigationTrail: snapshotPayload.navigationTrail,
            searchQueries: snapshotPayload.searchQueries,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
          if (msg.includes('not-found') || msg.includes('no document to update')) {
            await setDoc(sessionRef, {
              ...snapshotPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            runtime.createdInFirestore = true;
            runtime.createdUserId = effectiveUserId;
          } else {
            throw err;
          }
        }
      }
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      if (lower.includes('quota') || lower.includes('resource-exhausted') || lower.includes('exhausted')) {
        visitorQuotaCooldownUntil = Date.now() + 10 * 60_000;
      }
      // Analytics tracking must never crash the user's browsing experience
      console.warn('[visitorTracking] sync skipped:', msg);
    });
}

function markUserInteraction() {
  runtime.lastInteractionMs = Date.now();
}

export function initVisitorTracking(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  if (isAutomatedCrawler()) {
    runtime.disabled = true;
    return () => {};
  }
  if (runtime.initialized) {
    return () => {};
  }

  const now = Date.now();
  const { visitorId, isReturningVisitor } = getOrCreateVisitorIdentity();
  const existingStub = loadSessionStub();

  runtime.initialized = true;
  runtime.disabled = false;
  runtime.visitorId = visitorId;
  runtime.isReturningVisitor = isReturningVisitor;

  if (existingStub && now - existingStub.startedAtMs < 4 * 60 * 60 * 1000) {
    runtime.sessionId = existingStub.sessionId;
    runtime.sessionToken = existingStub.sessionToken;
    runtime.startedAtMs = existingStub.startedAtMs;
    runtime.createdInFirestore = existingStub.createdInFirestore;
    runtime.createdUserId = existingStub.createdUserId;
    runtime.totalActiveSeconds = existingStub.totalActiveSeconds || 0;
    runtime.pageViewCount = existingStub.pageViewCount || 0;
    runtime.projectViewCount = existingStub.projectViewCount || 0;
    runtime.searchCount = existingStub.searchCount || 0;
    runtime.inquirySubmittedCount = existingStub.inquirySubmittedCount || 0;
    runtime.projectViews = existingStub.projectViews || [];
    runtime.navigationTrail = existingStub.navigationTrail || [];
    runtime.searchQueries = existingStub.searchQueries || [];
  } else {
    runtime.sessionId = generateCompactToken('sess', 10);
    runtime.sessionToken = generateCompactToken('tok', 12);
    runtime.startedAtMs = now;
    runtime.createdInFirestore = false;
    runtime.createdUserId = null;
    saveSessionStub({
      sessionId: runtime.sessionId,
      sessionToken: runtime.sessionToken,
      startedAtMs: runtime.startedAtMs,
      createdInFirestore: false,
      createdUserId: null,
    });
  }

  runtime.landingPath = clampStr(
    `${window.location.pathname}${window.location.search}`,
    200,
    '/'
  );
  runtime.currentPath = runtime.landingPath;
  runtime.referrer = resolveReferrerHost();
  runtime.utmSource = resolveUtmSummary();
  runtime.deviceType = detectDeviceType();
  runtime.browser = detectBrowserName();
  runtime.screenSummary = `${window.innerWidth}x${window.innerHeight}`;
  runtime.dateKey = getLocalDateKey(runtime.startedAtMs);
  runtime.lastActiveAtMs = now;
  runtime.lastInteractionMs = now;
  runtime.dirty = true;

  const onInteraction = () => markUserInteraction();
  window.addEventListener('pointerdown', onInteraction, { passive: true });
  window.addEventListener('keydown', onInteraction, { passive: true });
  window.addEventListener('scroll', onInteraction, { passive: true });

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      persistRuntimeNow();
    } else {
      markUserInteraction();
    }
  };
  const onPageHide = () => {
    persistRuntimeNow();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);

  runtime.tickTimer = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const tickNow = Date.now();
    if (tickNow - runtime.lastInteractionMs > IDLE_CUTOFF_MS) return;

    runtime.totalActiveSeconds += 1;
    runtime.lastActiveAtMs = tickNow;
    runtime.dirty = true;

    if (runtime.activeStepIndex !== null) {
      const step = runtime.navigationTrail.find(
        (s) => s.stepIndex === runtime.activeStepIndex
      );
      if (step) {
        step.dwellSeconds += 1;
      }
    }

    if (runtime.activeProjectId) {
      const proj = runtime.projectViews.find(
        (p) => p.propertyId === runtime.activeProjectId
      );
      if (proj) {
        proj.dwellSeconds += 1;
        proj.lastViewedAtMs = tickNow;
      }
    }
  }, 1000);

  runtime.startDelayTimer = window.setTimeout(() => {
    persistRuntimeNow();
  }, INITIAL_START_DELAY_MS);

  runtime.flushTimer = window.setInterval(() => {
    if (runtime.dirty) {
      persistRuntimeNow();
    }
  }, PERIODIC_FLUSH_MS);

  return () => {
    window.removeEventListener('pointerdown', onInteraction);
    window.removeEventListener('keydown', onInteraction);
    window.removeEventListener('scroll', onInteraction);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    if (runtime.tickTimer !== null) window.clearInterval(runtime.tickTimer);
    if (runtime.flushTimer !== null) window.clearInterval(runtime.flushTimer);
    if (runtime.startDelayTimer !== null) window.clearTimeout(runtime.startDelayTimer);
    persistRuntimeNow();
    runtime.initialized = false;
  };
}

export function setVisitorTrackingIdentity(params: {
  uid: string | null;
  displayName?: string | null;
  email?: string | null;
  isAdmin?: boolean;
}): void {
  if (!runtime.initialized || runtime.disabled) return;
  const nextUid = params.uid && FIELD_LIMITS.ID_REGEX.test(params.uid) ? params.uid : null;
  const nextRole: VisitorRoleType = nextUid
    ? params.isAdmin
      ? 'admin'
      : 'user'
    : 'guest';
  const nextName = nextUid ? clampStr(params.displayName, 100) || null : null;
  const nextEmail = nextUid ? clampStr(params.email, 160) || null : null;

  if (
    runtime.userId === nextUid &&
    runtime.viewerRole === nextRole &&
    runtime.userEmail === nextEmail
  ) {
    return;
  }

  runtime.userId = nextUid;
  runtime.viewerRole = nextRole;
  runtime.userName = nextName;
  runtime.userEmail = nextEmail;
  runtime.dirty = true;
}

export function trackVisitorNavigation(params: {
  path: string;
  label: string;
  section: string;
  property?: PropertyRecord | null;
  viewMode?: 'portal' | 'microsite';
}): void {
  if (!runtime.initialized || runtime.disabled) return;

  const now = Date.now();
  const cleanPath = clampStr(params.path, 200, '/');
  const cleanLabel = clampStr(params.label, 140, 'Portal');
  const cleanSection = clampStr(params.section, 60, 'explore');
  const property = params.property || null;
  const propId = property ? clampStr(property.id, 128, '') : '';
  const propTitle = property ? clampStr(property.title, 140, '') : '';

  const lastStep = runtime.navigationTrail[runtime.navigationTrail.length - 1];
  const isDuplicateSameStep =
    lastStep &&
    lastStep.path === cleanPath &&
    lastStep.section === cleanSection &&
    lastStep.propertyId === propId &&
    now - lastStep.enteredAtMs < 2000;

  runtime.currentPath = cleanPath;
  runtime.lastActiveAtMs = now;
  runtime.lastInteractionMs = now;

  if (!isDuplicateSameStep) {
    const nextIndex = (lastStep?.stepIndex || 0) + 1;
    runtime.navigationTrail.push({
      stepIndex: nextIndex,
      path: cleanPath,
      label: cleanLabel,
      section: cleanSection,
      propertyId: propId,
      propertyTitle: propTitle,
      enteredAtMs: now,
      dwellSeconds: 0,
    });
    if (runtime.navigationTrail.length > FIELD_LIMITS.VISITOR_NAV_TRAIL_MAX) {
      runtime.navigationTrail = runtime.navigationTrail.slice(
        -FIELD_LIMITS.VISITOR_NAV_TRAIL_MAX
      );
    }
    runtime.activeStepIndex = nextIndex;
    runtime.pageViewCount += 1;
  }

  if (property && propId) {
    runtime.activeProjectId = propId;
    const mode = params.viewMode || 'portal';
    let entry = runtime.projectViews.find((p) => p.propertyId === propId);
    if (!entry) {
      if (runtime.projectViews.length < FIELD_LIMITS.VISITOR_PROJECT_VIEWS_MAX) {
        entry = {
          propertyId: propId,
          propertyTitle: propTitle,
          locality: clampStr(property.locality, 100, ''),
          city: clampStr(property.city, 80, ''),
          viewMode: mode,
          views: 1,
          dwellSeconds: 0,
          tabsVisited: [],
          firstViewedAtMs: now,
          lastViewedAtMs: now,
        };
        runtime.projectViews.push(entry);
        runtime.projectViewCount += 1;
      }
    } else if (!isDuplicateSameStep) {
      entry.views += 1;
      entry.lastViewedAtMs = now;
      if (entry.viewMode !== mode) {
        entry.viewMode = 'both';
      }
      runtime.projectViewCount += 1;
    }
  } else {
    runtime.activeProjectId = null;
  }

  runtime.dirty = true;
  if (runtime.createdInFirestore) {
    persistRuntimeNow();
  }
}

export function trackVisitorProjectTab(propertyId: string, tabName: string): void {
  if (!runtime.initialized || runtime.disabled || !propertyId || !tabName) return;
  const entry = runtime.projectViews.find((p) => p.propertyId === propertyId);
  if (!entry) return;
  const cleanTab = clampStr(tabName, 40);
  if (!cleanTab || entry.tabsVisited.includes(cleanTab)) return;
  if (entry.tabsVisited.length < 8) {
    entry.tabsVisited.push(cleanTab);
    entry.lastViewedAtMs = Date.now();
    runtime.lastInteractionMs = Date.now();
    runtime.dirty = true;
  }
}

export function trackVisitorSearch(searchSummary: string): void {
  if (!runtime.initialized || runtime.disabled) return;
  const clean = clampStr(searchSummary, 120);
  if (!clean) return;
  runtime.searchCount += 1;
  runtime.lastInteractionMs = Date.now();
  const withoutDup = runtime.searchQueries.filter(
    (q) => q.toLowerCase() !== clean.toLowerCase()
  );
  runtime.searchQueries = [clean, ...withoutDup].slice(
    0,
    FIELD_LIMITS.VISITOR_SEARCH_QUERIES_MAX
  );
  runtime.dirty = true;
}

export function trackVisitorInquiryConversion(): void {
  if (!runtime.initialized || runtime.disabled) return;
  runtime.inquirySubmittedCount += 1;
  runtime.lastInteractionMs = Date.now();
  runtime.dirty = true;
  persistRuntimeNow();
}

function mapVisitorSessionDoc(data: Record<string, unknown>, id: string): VisitorSessionRecord {
  const rawProjects = Array.isArray(data.projectViews)
    ? (data.projectViews as VisitorProjectEngagement[])
    : [];
  const rawTrail = Array.isArray(data.navigationTrail)
    ? (data.navigationTrail as VisitorNavigationStep[])
    : [];
  const rawSearches = Array.isArray(data.searchQueries)
    ? (data.searchQueries as string[])
    : [];

  return {
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : id,
    visitorId: typeof data.visitorId === 'string' ? data.visitorId : 'unknown',
    sessionToken: typeof data.sessionToken === 'string' ? data.sessionToken : '',
    userId: typeof data.userId === 'string' ? data.userId : null,
    userName: typeof data.userName === 'string' ? data.userName : null,
    userEmail: typeof data.userEmail === 'string' ? data.userEmail : null,
    viewerRole:
      data.viewerRole === 'admin' || data.viewerRole === 'user'
        ? data.viewerRole
        : 'guest',
    isReturningVisitor: Boolean(data.isReturningVisitor),
    landingPath: typeof data.landingPath === 'string' ? data.landingPath : '/',
    currentPath: typeof data.currentPath === 'string' ? data.currentPath : '/',
    referrer: typeof data.referrer === 'string' ? data.referrer : 'direct',
    utmSource: typeof data.utmSource === 'string' ? data.utmSource : '',
    deviceType:
      data.deviceType === 'mobile' || data.deviceType === 'tablet'
        ? data.deviceType
        : 'desktop',
    browser: typeof data.browser === 'string' ? data.browser : 'Other',
    screenSummary: typeof data.screenSummary === 'string' ? data.screenSummary : '',
    dateKey: typeof data.dateKey === 'string' ? data.dateKey : '',
    startedAtMs: typeof data.startedAtMs === 'number' ? data.startedAtMs : 0,
    lastActiveAtMs: typeof data.lastActiveAtMs === 'number' ? data.lastActiveAtMs : 0,
    totalActiveSeconds:
      typeof data.totalActiveSeconds === 'number' ? data.totalActiveSeconds : 0,
    pageViewCount: typeof data.pageViewCount === 'number' ? data.pageViewCount : 0,
    projectViewCount:
      typeof data.projectViewCount === 'number' ? data.projectViewCount : 0,
    searchCount: typeof data.searchCount === 'number' ? data.searchCount : 0,
    inquirySubmittedCount:
      typeof data.inquirySubmittedCount === 'number' ? data.inquirySubmittedCount : 0,
    projectViews: rawProjects,
    navigationTrail: rawTrail,
    searchQueries: rawSearches,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function fetchVisitorSessionsAdmin(
  maxSessions = 250
): Promise<VisitorSessionRecord[]> {
  try {
    const q = query(
      collection(db, 'visitorSessions'),
      orderBy('lastActiveAtMs', 'desc'),
      limit(maxSessions)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      mapVisitorSessionDoc(d.data() as Record<string, unknown>, d.id)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'visitorSessions');
  }
}

export function subscribeVisitorSessionsAdmin(
  onChange: (sessions: VisitorSessionRecord[]) => void,
  onError?: (err: Error) => void,
  maxSessions = 150
): () => void {
  const q = query(
    collection(db, 'visitorSessions'),
    orderBy('lastActiveAtMs', 'desc'),
    limit(maxSessions)
  );
  return onSnapshot(
    q,
    (snap) => {
      onChange(
        snap.docs.map((d) =>
          mapVisitorSessionDoc(d.data() as Record<string, unknown>, d.id)
        )
      );
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'visitorSessions');
      }
    }
  );
}
