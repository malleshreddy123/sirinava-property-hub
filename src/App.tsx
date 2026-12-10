import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  Building2,
  ChevronRight,
  Compass,
  GitCompareArrows,
  Loader2,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HybridMatchPanel } from './components/HybridMatchPanel';
import { IdealHomeAiSearchCard } from './components/IdealHomeAiSearchCard';
import { LocalityGuidePage } from './components/LocalityGuidePage';
import { MarketTrendsView, TrendsSubView } from './components/MarketTrendsView';
import { AppSection, Navbar } from './components/Navbar';
import { PortalDirectoryFooter } from './components/PortalDirectoryFooter';
import { TaxonomyHubPage } from './components/TaxonomyHubPage';
import { PriceAlertModal } from './components/PriceAlertModal';
import { PriceAlertsView } from './components/PriceAlertsView';
import { PropertyCard } from './components/PropertyCard';
import { PropertyChatbotWidget } from './components/PropertyChatbotWidget';
import { PropertyComparisonModal } from './components/PropertyComparisonModal';
import { PropertyDetailModal } from './components/PropertyDetailModal';
import { ProjectMicrositeView } from './components/ProjectMicrositeView';
import { PropertyMapView } from './components/PropertyMapView';
import { RealEstateNewsView } from './components/RealEstateNewsView';
import { InsightsHubView } from './components/InsightsHubView';
import { ReraQrScannerModal } from './components/ReraQrScannerModal';
import { ExplorerViewMode, SearchFilterBar } from './components/SearchFilterBar';
import { SimilarPropertiesSection } from './components/SimilarPropertiesSection';
import { SplitPropertyListCard } from './components/SplitPropertyListCard';
import { TopAreasSection } from './components/TopAreasSection';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { MarketingStudioContainer } from './components/MarketingStudio/MarketingStudioContainer';
import {
  clearRecentSearches,
  createPriceAlert,
  deletePriceAlert,
  deleteRecentSearch,
  fetchPropertyById,
  fetchPublishedPropertiesPage,
  FirestoreUiError,
  formatFirestoreErrorMessage,
  PROPERTIES_PAGE_SIZE,
  saveRecentSearch,
  subscribePriceAlerts,
  subscribePropertyCacheUpdates,
  subscribeRecentSearches,
  subscribeSavedProperties,
  toggleSaveProperty,
  updatePriceAlert,
} from './services/propertyService';
import {
  HybridMatchedUnit,
  HybridSearchResult,
  PaymentPlanOption,
  PriceAlertNotification,
  PriceAlertRecord,
  PropertyRecord,
  RecentSearchRecord,
  SearchFilterState,
  UnitSellerCategory,
} from './types/property';
import {
  buildActiveSearchUnitCriteria,
  loadMatchingUnitsForProject,
  runHybridPropertyAndUnitSearch,
} from './utils/hybridSearch';
import {
  createGuestPriceAlert,
  deleteGuestPriceAlert,
  evaluatePriceAlerts,
  loadGuestPriceAlerts,
  updateGuestPriceAlert,
} from './utils/priceAlerts';
import {
  ALL_PROPERTIES_FILTERS,
  filterAndSortProperties,
  INITIAL_FILTERS,
} from './utils/propertyFilters';
import { getSanitizedPropertyMetrics } from './utils/propertyMetrics';
import {
  clearGuestRecentSearches,
  deleteGuestRecentSearch,
  formatRecentSearchSummary,
  hasMeaningfulFilters,
  loadGuestRecentSearches,
  normalizeSearchFilters,
  saveGuestRecentSearch,
} from './utils/recentSearches';
import {
  clearNavigationHistory,
  computeSimilarProperties,
  loadNavigationHistory,
  recordNavigationHistory,
} from './utils/similarPropertyEngine';
import {
  applyArticleSeo,
  applyLocalitySeo,
  applyPortalHomeSeo,
  applyProjectSeo,
  applyTaxonomySeo,
  getCanonicalArticlePath,
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  getCanonicalInsightsPath,
  getCanonicalLocalityPath,
  getCanonicalMicrositePath,
  getCanonicalProjectPath,
  getCanonicalTaxonomyPath,
  parseSeoRoute,
} from './utils/seoManager';
import {
  getProjectsForLocalityGuide,
  resolveLocalityGuide,
  slugifyLocality,
} from './data/localityGuides';
import {
  resolveEditorialArticleBySlug,
} from './data/editorialContent';
import {
  resolveCategoryHub,
  resolveCityHub,
  resolveDeveloperHub,
  slugifyEntity,
} from './data/portalTaxonomy';
import {
  initVisitorTracking,
  setVisitorTrackingIdentity,
  trackVisitorNavigation,
  trackVisitorSearch,
} from './services/visitorTracking';

const SirinavaWorkspace: React.FC = () => {
  const { user, profile, authReady, isAdmin, authError, clearAuthError, signInWithGoogle } = useAuth();
  const [activeSection, setActiveSection] = useState<AppSection>(() => {
    if (typeof window === 'undefined') return 'explore';
    const parsed = parseSeoRoute(window.location.pathname, window.location.search);
    if (
      parsed.sectionKey === 'areas' ||
      parsed.sectionKey === 'trends' ||
      parsed.sectionKey === 'insights' ||
      parsed.sectionKey === 'news' ||
      parsed.sectionKey === 'alerts' ||
      parsed.sectionKey === 'saved'
    ) {
      return parsed.sectionKey;
    }
    return 'explore';
  });
  const [trendsSubView, setTrendsSubView] = useState<TrendsSubView>('overview');
  const [viewMode, setViewMode] = useState<ExplorerViewMode>('split');
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [loadingProps, setLoadingProps] = useState(true);
  const [loadingMoreProps, setLoadingMoreProps] = useState(false);
  const [hasMoreProps, setHasMoreProps] = useState(false);
  const [propsCursor, setPropsCursor] = useState<QueryDocumentSnapshot<DocumentData, DocumentData> | null>(null);
  const [propsError, setPropsError] = useState<FirestoreUiError | null>(null);
  const [usingCachedProps, setUsingCachedProps] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [deepLinkError, setDeepLinkError] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [recentSearches, setRecentSearches] = useState<RecentSearchRecord[]>(() =>
    loadGuestRecentSearches()
  );
  const [priceAlerts, setPriceAlerts] = useState<PriceAlertRecord[]>(() =>
    loadGuestPriceAlerts()
  );
  const [alertsLoaded, setAlertsLoaded] = useState(false);
  const [isCreateAlertOpen, setIsCreateAlertOpen] = useState(false);
  const [liveToastNotification, setLiveToastNotification] =
    useState<PriceAlertNotification | null>(null);
  const [filters, setFilters] = useState<SearchFilterState>(INITIAL_FILTERS);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() =>
    loadNavigationHistory()
  );
  const [highlightedPropertyId, setHighlightedPropertyId] = useState<string | null>(null);
  const [selectedProperty, setSelectedProperty] = useState<PropertyRecord | null>(null);
  const [micrositeProperty, setMicrositeProperty] = useState<PropertyRecord | null>(null);
  const [activeLocalitySlug, setActiveLocalitySlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseSeoRoute(window.location.pathname, window.location.search);
    return parsed.mode === 'locality' ? parsed.localitySlug : null;
  });
  const [activeTaxonomyTarget, setActiveTaxonomyTarget] = useState<
    | { kind: 'city'; citySlug: string }
    | { kind: 'category'; typeSlug: string; citySlug: string | null }
    | { kind: 'developer'; developerSlug: string }
    | null
  >(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseSeoRoute(window.location.pathname, window.location.search);
    if (parsed.mode === 'city' && parsed.citySlug) {
      return { kind: 'city', citySlug: parsed.citySlug };
    }
    if (parsed.mode === 'category' && parsed.typeSlug) {
      return { kind: 'category', typeSlug: parsed.typeSlug, citySlug: parsed.citySlug };
    }
    if (parsed.mode === 'developer' && parsed.developerSlug) {
      return { kind: 'developer', developerSlug: parsed.developerSlug };
    }
    return null;
  });
  const [activeArticleSlug, setActiveArticleSlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseSeoRoute(window.location.pathname, window.location.search);
    return parsed.mode === 'article' ? parsed.articleSlug || null : null;
  });
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [qrScannerState, setQrScannerState] = useState<{
    open: boolean;
    initialReraId?: string;
    initialCityHint?: string;
  } | null>(null);
  const [mapJumpTarget, setMapJumpTarget] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [mapFocusTarget, setMapFocusTarget] = useState<{
    propertyId: string;
    lat: number;
    lng: number;
    ts: number;
  } | null>(null);
  const [searchAsIMove, setSearchAsIMove] = useState(true);
  const [mapBoundsIds, setMapBoundsIds] = useState<string[] | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [hybridSearchResult, setHybridSearchResult] =
    useState<HybridSearchResult | null>(null);
  const [hybridSearchLoading, setHybridSearchLoading] = useState(false);
  const [hybridSearchError, setHybridSearchError] = useState<string | null>(null);
  const hybridSearchRequestSeqRef = useRef(0);
  const [propertyInitialFocus, setPropertyInitialFocus] = useState<{
    tab?: 'units' | 'elevations';
    unitId?: string;
    sellerType?: UnitSellerCategory;
    paymentPlan?: PaymentPlanOption;
  } | null>(null);

  const MAX_COMPARE = 4;

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    return initVisitorTracking();
  }, []);

  useEffect(() => {
    if (!authReady) return;
    setVisitorTrackingIdentity({
      uid: user?.uid || null,
      displayName: profile?.displayName || user?.displayName || null,
      email: user?.email || null,
      isAdmin,
    });
  }, [authReady, user, profile, isAdmin]);

  const loadPublishedProperties = useCallback(async (forceRefresh = false) => {
    setLoadingProps(true);
    try {
      const result = await fetchPublishedPropertiesPage({
        pageSize: PROPERTIES_PAGE_SIZE,
        forceRefresh,
      });
      setProperties(result.items);
      setPropsCursor(result.nextCursor);
      setHasMoreProps(result.hasMore);
      setUsingCachedProps(result.fromCache);
      setPropsError(result.error ?? null);
    } catch (err) {
      setPropsError({
        kind: 'unknown',
        code: 'firestore-error',
        message: formatFirestoreErrorMessage(err, 'Unable to load published properties.'),
        rawMessage: err instanceof Error ? err.message : String(err),
        operation: 'list' as never,
        path: 'properties',
      });
    } finally {
      setLoadingProps(false);
    }
  }, []);

  const handleLoadMoreProperties = useCallback(async () => {
    if (loadingMoreProps || !hasMoreProps || !propsCursor) return;
    setLoadingMoreProps(true);
    try {
      const result = await fetchPublishedPropertiesPage({
        pageSize: PROPERTIES_PAGE_SIZE,
        cursor: propsCursor,
        forceRefresh: true,
      });
      if (result.items.length > 0) {
        setProperties((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...result.items.filter((p) => !seen.has(p.id))];
        });
      }
      setPropsCursor(result.nextCursor);
      setHasMoreProps(result.hasMore);
      setPropsError(result.error ?? null);
    } finally {
      setLoadingMoreProps(false);
    }
  }, [loadingMoreProps, hasMoreProps, propsCursor]);

  useEffect(() => {
    void loadPublishedProperties(false);
  }, [loadPublishedProperties]);

  useEffect(() => {
    const unsubCache = subscribePropertyCacheUpdates((event) => {
      if (event.type === 'upsert') {
        const prop = event.property;
        setProperties((prev) => {
          const filtered = prev.filter((p) => p.id !== prop.id);
          return prop.publishStatus === 'published' ? [prop, ...filtered] : filtered;
        });
        setSelectedProperty((prev) =>
          prev && prev.id === prop.id ? prop : prev
        );
        setMicrositeProperty((prev) =>
          prev && prev.id === prop.id ? prop : prev
        );
      } else if (event.type === 'delete') {
        setProperties((prev) => prev.filter((p) => p.id !== event.propertyId));
      }
    });
    return () => unsubCache();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOffline(false);
      setPropsError((prev) => {
        if (prev?.kind === 'offline') {
          void loadPublishedProperties(true);
          return null;
        }
        return prev;
      });
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadPublishedProperties]);

  useEffect(() => {
    if (!user) {
      setSavedIds([]);
      return;
    }
    const unsub = subscribeSavedProperties(user.uid, setSavedIds);
    return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || !profile) {
      setRecentSearches(loadGuestRecentSearches());
      return;
    }
    const unsub = subscribeRecentSearches(user.uid, setRecentSearches);
    return () => unsub();
  }, [authReady, user, profile]);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || !profile) {
      setPriceAlerts(loadGuestPriceAlerts());
      setAlertsLoaded(true);
      return;
    }
    setAlertsLoaded(false);
    const unsub = subscribePriceAlerts(user.uid, (items) => {
      setPriceAlerts(items);
      setAlertsLoaded(true);
    });
    return () => unsub();
  }, [authReady, user, profile]);

  const openPropertyPage = useCallback((prop: PropertyRecord) => {
    setIsCompareOpen(false);
    setMicrositeProperty(null);
    setPropertyInitialFocus(null);
    setRecentlyViewedIds(recordNavigationHistory(prop.id));
    setSelectedProperty(prop);
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalProjectPath(prop.id);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({ propertyId: prop.id }, '', targetPath);
      }
    }
  }, []);

  const openMicrositePage = useCallback((prop: PropertyRecord) => {
    setIsCompareOpen(false);
    setSelectedProperty(null);
    setPropertyInitialFocus(null);
    setRecentlyViewedIds(recordNavigationHistory(prop.id));
    setMicrositeProperty(prop);
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalMicrositePath(prop.id);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({ sitePropertyId: prop.id }, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const closeMicrositePage = useCallback(() => {
    setMicrositeProperty(null);
    if (typeof window !== 'undefined') {
      const parsed = parseSeoRoute(window.location.pathname, window.location.search);
      if (parsed.mode === 'microsite') {
        window.history.pushState({}, '', '/');
      }
    }
  }, []);

  const openMatchedUnitInPropertyPage = useCallback((match: HybridMatchedUnit) => {
    setIsCompareOpen(false);
    setMicrositeProperty(null);
    setRecentlyViewedIds(recordNavigationHistory(match.property.id));
    setPropertyInitialFocus({
      tab: 'units',
      unitId: match.unit.id,
      sellerType: match.unit.sellerType,
      paymentPlan: match.unit.paymentPlans?.[0],
    });
    setSelectedProperty(match.property);
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalProjectPath(match.property.id);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(
          { propertyId: match.property.id },
          '',
          targetPath
        );
      }
    }
  }, []);

  const handleClearNavigationHistory = useCallback(() => {
    setRecentlyViewedIds(clearNavigationHistory());
  }, []);

  const openCityHub = useCallback((citySlug: string) => {
    const clean = slugifyEntity(citySlug);
    if (!clean) return;
    setIsCompareOpen(false);
    setSelectedProperty(null);
    setMicrositeProperty(null);
    setPropertyInitialFocus(null);
    setActiveLocalitySlug(null);
    setActiveSection('explore');
    setActiveTaxonomyTarget({ kind: 'city', citySlug: clean });
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalCityPath(clean);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({ taxonomyKind: 'city', citySlug: clean }, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const openCategoryHub = useCallback((typeSlug: string, citySlug?: string | null) => {
    const cleanType = slugifyEntity(typeSlug);
    if (!cleanType) return;
    const cleanCity = citySlug ? slugifyEntity(citySlug) : null;
    setIsCompareOpen(false);
    setSelectedProperty(null);
    setMicrositeProperty(null);
    setPropertyInitialFocus(null);
    setActiveLocalitySlug(null);
    setActiveSection('explore');
    setActiveTaxonomyTarget({ kind: 'category', typeSlug: cleanType, citySlug: cleanCity });
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalCategoryPath(cleanType, cleanCity);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(
          { taxonomyKind: 'category', typeSlug: cleanType, citySlug: cleanCity },
          '',
          targetPath
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const openDeveloperHub = useCallback((developerSlug: string) => {
    const cleanDev = slugifyEntity(developerSlug);
    if (!cleanDev) return;
    setIsCompareOpen(false);
    setSelectedProperty(null);
    setMicrositeProperty(null);
    setPropertyInitialFocus(null);
    setActiveLocalitySlug(null);
    setActiveSection('explore');
    setActiveTaxonomyTarget({ kind: 'developer', developerSlug: cleanDev });
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalDeveloperPath(cleanDev);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(
          { taxonomyKind: 'developer', developerSlug: cleanDev },
          '',
          targetPath
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const closeTaxonomyHub = useCallback(() => {
    setActiveTaxonomyTarget(null);
    if (typeof window !== 'undefined') {
      const parsed = parseSeoRoute(window.location.pathname, window.location.search);
      if (
        parsed.mode === 'city' ||
        parsed.mode === 'category' ||
        parsed.mode === 'developer'
      ) {
        window.history.pushState({}, '', '/');
      }
    }
  }, []);

  const openLocalityGuide = useCallback((slug: string) => {
    const cleanSlug = slugifyLocality(slug);
    if (!cleanSlug) return;
    setIsCompareOpen(false);
    setSelectedProperty(null);
    setMicrositeProperty(null);
    setPropertyInitialFocus(null);
    setActiveTaxonomyTarget(null);
    setActiveSection('areas');
    setViewMode('areas');
    setActiveLocalitySlug(cleanSlug);
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalLocalityPath(cleanSlug);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({ localitySlug: cleanSlug }, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const closeLocalityGuide = useCallback(() => {
    setActiveLocalitySlug(null);
    if (typeof window !== 'undefined') {
      const parsed = parseSeoRoute(window.location.pathname, window.location.search);
      if (parsed.mode === 'locality') {
        window.history.pushState({}, '', '/');
      }
    }
  }, []);

  const openInsightArticle = useCallback((slug: string) => {
    const resolved = resolveEditorialArticleBySlug(slug);
    if (!resolved) return;
    setIsCompareOpen(false);
    setSelectedProperty(null);
    setMicrositeProperty(null);
    setPropertyInitialFocus(null);
    setActiveLocalitySlug(null);
    setActiveTaxonomyTarget(null);
    setActiveSection('insights');
    setActiveArticleSlug(resolved.slug);
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalArticlePath(resolved.slug);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({ articleSlug: resolved.slug }, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const closeInsightArticle = useCallback(() => {
    setActiveArticleSlug(null);
    if (typeof window !== 'undefined') {
      const targetPath = getCanonicalInsightsPath();
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState({ section: 'insights' }, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const closePropertyPage = useCallback(() => {
    setSelectedProperty(null);
    setPropertyInitialFocus(null);
    if (typeof window !== 'undefined') {
      const parsed = parseSeoRoute(window.location.pathname, window.location.search);
      if (parsed.mode === 'project') {
        const restorePath = activeLocalitySlug
          ? getCanonicalLocalityPath(activeLocalitySlug)
          : activeTaxonomyTarget
            ? activeTaxonomyTarget.kind === 'city'
              ? getCanonicalCityPath(activeTaxonomyTarget.citySlug)
              : activeTaxonomyTarget.kind === 'category'
                ? getCanonicalCategoryPath(
                    activeTaxonomyTarget.typeSlug,
                    activeTaxonomyTarget.citySlug
                  )
                : getCanonicalDeveloperPath(activeTaxonomyTarget.developerSlug)
            : '/';
        window.history.pushState({}, '', restorePath);
      }
    }
  }, [activeLocalitySlug, activeTaxonomyTarget]);

  useEffect(() => {
    if (loadingProps || typeof window === 'undefined') {
      return;
    }
    const parsed = parseSeoRoute(window.location.pathname, window.location.search);
    if (parsed.mode === 'city' && parsed.citySlug) {
      setActiveTaxonomyTarget({ kind: 'city', citySlug: parsed.citySlug });
      setActiveLocalitySlug(null);
      return;
    }
    if (parsed.mode === 'category' && parsed.typeSlug) {
      setActiveTaxonomyTarget({
        kind: 'category',
        typeSlug: parsed.typeSlug,
        citySlug: parsed.citySlug,
      });
      setActiveLocalitySlug(null);
      return;
    }
    if (parsed.mode === 'developer' && parsed.developerSlug) {
      setActiveTaxonomyTarget({
        kind: 'developer',
        developerSlug: parsed.developerSlug,
      });
      setActiveLocalitySlug(null);
      return;
    }
    if (parsed.mode === 'article' && parsed.articleSlug) {
      if (activeArticleSlug !== parsed.articleSlug) {
        setActiveArticleSlug(parsed.articleSlug);
      }
      setActiveTaxonomyTarget(null);
      setActiveLocalitySlug(null);
      setActiveSection('insights');
      return;
    }
    if (parsed.mode === 'locality' && parsed.localitySlug) {
      if (activeLocalitySlug !== parsed.localitySlug) {
        setActiveLocalitySlug(parsed.localitySlug);
      }
      setActiveTaxonomyTarget(null);
      setActiveArticleSlug(null);
      setActiveSection('areas');
      setViewMode('areas');
      return;
    }

    if (parsed.mode === 'microsite' && parsed.propertyId) {
      const siteId = parsed.propertyId;
      if (!micrositeProperty || micrositeProperty.id !== siteId) {
        const matched = properties.find((p) => p.id === siteId);
        if (matched && (matched.microsite?.enabled || isAdmin)) {
          setRecentlyViewedIds(recordNavigationHistory(matched.id));
          setMicrositeProperty(matched);
          setSelectedProperty(null);
        } else if (!matched) {
          void fetchPropertyById(siteId)
            .then((fetched) => {
              if (fetched && (fetched.microsite?.enabled || isAdmin)) {
                setRecentlyViewedIds(recordNavigationHistory(fetched.id));
                setMicrositeProperty(fetched);
                setSelectedProperty(null);
                setDeepLinkError(null);
              }
            })
            .catch((err) => {
              setDeepLinkError(
                formatFirestoreErrorMessage(
                  err,
                  `Unable to load microsite "${siteId}" from Firestore.`
                )
              );
            });
        }
      }
      return;
    }

    if (parsed.mode === 'project' && parsed.propertyId) {
      const propId = parsed.propertyId;
      if (!selectedProperty || selectedProperty.id !== propId) {
        const matched = properties.find((p) => p.id === propId);
        if (matched) {
          setRecentlyViewedIds(recordNavigationHistory(matched.id));
          setSelectedProperty(matched);
          setDeepLinkError(null);
        } else {
          void fetchPropertyById(propId)
            .then((fetched) => {
              if (fetched) {
                setRecentlyViewedIds(recordNavigationHistory(fetched.id));
                setSelectedProperty(fetched);
                setDeepLinkError(null);
              }
            })
            .catch((err) => {
              setDeepLinkError(
                formatFirestoreErrorMessage(
                  err,
                  `Unable to load property "${propId}" from Firestore.`
                )
              );
            });
        }
      }
    }
  }, [loadingProps, properties, selectedProperty, micrositeProperty, activeLocalitySlug, isAdmin]);

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseSeoRoute(window.location.pathname, window.location.search);
      if (parsed.mode === 'city' && parsed.citySlug) {
        setActiveTaxonomyTarget({ kind: 'city', citySlug: parsed.citySlug });
        setActiveLocalitySlug(null);
        setMicrositeProperty(null);
        setSelectedProperty(null);
        return;
      }
      if (parsed.mode === 'category' && parsed.typeSlug) {
        setActiveTaxonomyTarget({
          kind: 'category',
          typeSlug: parsed.typeSlug,
          citySlug: parsed.citySlug,
        });
        setActiveLocalitySlug(null);
        setMicrositeProperty(null);
        setSelectedProperty(null);
        return;
      }
      if (parsed.mode === 'developer' && parsed.developerSlug) {
        setActiveTaxonomyTarget({
          kind: 'developer',
          developerSlug: parsed.developerSlug,
        });
        setActiveLocalitySlug(null);
        setMicrositeProperty(null);
        setSelectedProperty(null);
        return;
      }
      setActiveTaxonomyTarget(null);
      if (parsed.mode === 'article' && parsed.articleSlug) {
        setActiveArticleSlug(parsed.articleSlug);
        setActiveLocalitySlug(null);
        setMicrositeProperty(null);
        setSelectedProperty(null);
        setActiveSection('insights');
        return;
      }
      setActiveArticleSlug(null);
      if (parsed.mode === 'locality' && parsed.localitySlug) {
        setActiveLocalitySlug(parsed.localitySlug);
        setMicrositeProperty(null);
        setSelectedProperty(null);
        setActiveSection('areas');
        setViewMode('areas');
        return;
      }
      setActiveLocalitySlug(null);
      if (parsed.mode === 'microsite' && parsed.propertyId) {
        const matchedSite = properties.find((p) => p.id === parsed.propertyId) || null;
        setMicrositeProperty(matchedSite);
        setSelectedProperty(null);
        return;
      }
      setMicrositeProperty(null);
      if (parsed.mode === 'project' && parsed.propertyId) {
        const matched = properties.find((p) => p.id === parsed.propertyId) || null;
        setSelectedProperty(matched);
        return;
      }
      setSelectedProperty(null);
      if (
        parsed.sectionKey === 'areas' ||
        parsed.sectionKey === 'trends' ||
        parsed.sectionKey === 'insights' ||
        parsed.sectionKey === 'news' ||
        parsed.sectionKey === 'alerts' ||
        parsed.sectionKey === 'saved'
      ) {
        setActiveSection(parsed.sectionKey);
      } else {
        setActiveSection('explore');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [properties]);

  const handleNavigate = (section: AppSection) => {
    closePropertyPage();
    closeMicrositePage();
    closeLocalityGuide();
    closeTaxonomyHub();
    setActiveArticleSlug(null);
    setActiveSection(section);
    if (typeof window !== 'undefined') {
      const targetPath =
        section === 'insights'
          ? getCanonicalInsightsPath()
          : section === 'trends' || section === 'news' || section === 'areas'
            ? `/${section}`
            : section === 'explore'
              ? '/'
              : null;
      if (targetPath && window.location.pathname !== targetPath) {
        window.history.pushState({ section }, '', targetPath);
      }
    }
    if (section === 'map') {
      setViewMode('map');
    } else if (section === 'areas') {
      setViewMode('areas');
    } else if (section === 'explore' && (viewMode === 'map' || viewMode === 'areas')) {
      setViewMode('split');
    }
  };

  const handleToggleSave = async (property: PropertyRecord) => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    const isCurrentlySaved = savedIds.includes(property.id);
    await toggleSaveProperty(user.uid, property, isCurrentlySaved);
  };

  const compareProperties = useMemo(
    () => properties.filter((p) => compareIds.includes(p.id)),
    [properties, compareIds]
  );

  const handleToggleCompare = (property: PropertyRecord) => {
    setCompareIds((prev) => {
      if (prev.includes(property.id)) {
        const next = prev.filter((id) => id !== property.id);
        if (next.length < 2) setIsCompareOpen(false);
        return next;
      }
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, property.id];
    });
  };

  const handleRemoveCompare = (propertyId: string) => {
    setCompareIds((prev) => {
      const next = prev.filter((id) => id !== propertyId);
      if (next.length < 2) setIsCompareOpen(false);
      return next;
    });
  };

  const availableCities = useMemo(() => {
    const cityMap = new Map<string, string>([['hyderabad', 'Hyderabad']]);
    properties.forEach((p) => {
      const trimmed = p.city?.trim();
      if (trimmed && !cityMap.has(trimmed.toLowerCase())) {
        cityMap.set(trimmed.toLowerCase(), trimmed);
      }
    });
    return Array.from(cityMap.values()).sort((a, b) => {
      if (a.toLowerCase() === 'hyderabad') return -1;
      if (b.toLowerCase() === 'hyderabad') return 1;
      return a.localeCompare(b);
    });
  }, [properties]);

  const baseList = useMemo(
    () =>
      activeSection === 'saved'
        ? properties.filter((p) => savedIds.includes(p.id))
        : properties,
    [properties, savedIds, activeSection]
  );

  const filteredProperties = useMemo(() => {
    if (hybridSearchResult) {
      const propMap = new Map(baseList.map((p) => [p.id, p]));
      const orderedMatched = hybridSearchResult.matchedPropertyIds
        .map((id) => propMap.get(id))
        .filter((p): p is PropertyRecord => Boolean(p));

      // Keep AI + Firestore unit ranking order, while honoring explicit dropdown/checkbox filters (except raw NL query text)
      const structuralOnly = filterAndSortProperties(orderedMatched, {
        ...filters,
        query: '',
        minPrice: null,
        maxPrice: null,
        minArea: null,
        maxArea: null,
        sortBy: 'recommended',
      });
      const structuralSet = new Set(structuralOnly.map((p) => p.id));
      return orderedMatched.filter((p) => structuralSet.has(p.id));
    }
    return filterAndSortProperties(baseList, filters);
  }, [baseList, filters, hybridSearchResult]);

  const activeSearchUnitCriteria = useMemo(
    () => buildActiveSearchUnitCriteria(filters, hybridSearchResult),
    [filters, hybridSearchResult]
  );

  const handleClearHybridSearch = useCallback(() => {
    hybridSearchRequestSeqRef.current += 1;
    setHybridSearchResult(null);
    setHybridSearchError(null);
    setHybridSearchLoading(false);
  }, []);

  const handleRunHybridSearch = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return;

      const requestId = ++hybridSearchRequestSeqRef.current;
      setHybridSearchLoading(true);
      setHybridSearchError(null);
      setMapBoundsIds(null);
      setMapJumpTarget(null);
      if (activeSection === 'areas') {
        setActiveSection('explore');
      }
      if (viewMode === 'areas') {
        setViewMode('split');
      }
      trackVisitorSearch(trimmed);

      try {
        const result = await runHybridPropertyAndUnitSearch({
          query: trimmed,
          properties: baseList,
          activeCity: filters.city,
        });
        if (requestId !== hybridSearchRequestSeqRef.current) return;
        setHybridSearchResult(result);

        suppressAutoRecordRef.current = true;
        const nextFilters: SearchFilterState = normalizeSearchFilters({
          query: trimmed,
          city: result.parsed.filters.city,
          propertyType: result.parsed.filters.propertyType,
          possessionStatus: result.parsed.filters.possessionStatus,
          paymentPlans: result.parsed.filters.paymentPlans,
          paymentPlan: 'all',
          bhk: result.parsed.filters.bhk,
          minPrice: result.parsed.filters.minPrice,
          maxPrice: result.parsed.filters.maxPrice,
          minArea: result.parsed.filters.minArea,
          maxArea: result.parsed.filters.maxArea,
          sortBy: result.parsed.filters.sortBy,
        });
        setFilters(nextFilters);
      } catch (err) {
        const isAbort =
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError');
        if (isAbort || requestId !== hybridSearchRequestSeqRef.current) return;
        setHybridSearchResult(null);
        setHybridSearchError(
          err instanceof Error
            ? err.message
            : 'Unable to run AI Search right now.'
        );
      } finally {
        if (requestId === hybridSearchRequestSeqRef.current) {
          setHybridSearchLoading(false);
        }
      }
    },
    [baseList, filters.city, activeSection, viewMode]
  );

  const handleSelectHybridProjectForUnits = useCallback(
    async (property: PropertyRecord) => {
      if (!hybridSearchResult) return;
      setHighlightedPropertyId(property.id);

      if (
        Object.prototype.hasOwnProperty.call(
          hybridSearchResult.loadedUnitsByPropertyId,
          property.id
        )
      ) {
        setHybridSearchResult((prev) =>
          prev
            ? {
                ...prev,
                selectedProjectId: property.id,
                loadingProjectUnitsId: null,
                matchedUnits: prev.loadedUnitsByPropertyId[property.id] || [],
              }
            : null
        );
        return;
      }

      const searchStamp = hybridSearchResult.executedAtMs;
      const parsedSnapshot = hybridSearchResult.parsed;
      setHybridSearchResult((prev) =>
        prev
          ? {
              ...prev,
              selectedProjectId: property.id,
              loadingProjectUnitsId: property.id,
            }
          : null
      );

      try {
        const loaded = await loadMatchingUnitsForProject({
          property,
          parsed: parsedSnapshot,
          isAdmin,
        });
        setHybridSearchResult((prev) => {
          if (!prev || prev.executedAtMs !== searchStamp) return prev;
          return {
            ...prev,
            loadingProjectUnitsId:
              prev.loadingProjectUnitsId === property.id
                ? null
                : prev.loadingProjectUnitsId,
            loadedUnitsByPropertyId: {
              ...prev.loadedUnitsByPropertyId,
              [property.id]: loaded.matchedUnits,
            },
            matchedUnitCountsByPropertyId: {
              ...prev.matchedUnitCountsByPropertyId,
              [property.id]: loaded.matchedUnits.length,
            },
            matchedUnits:
              prev.selectedProjectId === property.id
                ? loaded.matchedUnits
                : prev.matchedUnits,
            scannedUnitsTotal: prev.scannedUnitsTotal + loaded.scannedUnitsTotal,
          };
        });
      } catch {
        setHybridSearchResult((prev) =>
          prev && prev.executedAtMs === searchStamp
            ? {
                ...prev,
                loadingProjectUnitsId:
                  prev.loadingProjectUnitsId === property.id
                    ? null
                    : prev.loadingProjectUnitsId,
              }
            : prev
        );
      }
    },
    [hybridSearchResult, isAdmin]
  );

  const suppressAutoRecordRef = useRef(true);
  const autoRecordTimerRef = useRef<number | null>(null);
  const searchContextRef = useRef({
    baseList,
    properties,
    loadingProps,
    user,
    profile,
    activeSection,
  });
  searchContextRef.current = {
    baseList,
    properties,
    loadingProps,
    user,
    profile,
    activeSection,
  };

  const persistSearchSnapshot = useCallback(
    (targetFilters: SearchFilterState) => {
      const ctx = searchContextRef.current;
      const normalized = normalizeSearchFilters(targetFilters);
      if (!hasMeaningfulFilters(normalized) || ctx.loadingProps) return;
      const count = filterAndSortProperties(ctx.baseList, normalized).length;
      const summary = formatRecentSearchSummary(normalized);
      if (summary?.label) {
        trackVisitorSearch(summary.label);
      }

      if (ctx.user && ctx.user.emailVerified && ctx.profile) {
        void saveRecentSearch(ctx.user.uid, normalized, count);
      } else {
        setRecentSearches(saveGuestRecentSearch(normalized, count));
      }
    },
    []
  );

  useEffect(() => {
    if (autoRecordTimerRef.current !== null) {
      window.clearTimeout(autoRecordTimerRef.current);
      autoRecordTimerRef.current = null;
    }

    if (suppressAutoRecordRef.current) {
      suppressAutoRecordRef.current = false;
      return;
    }

    const ctx = searchContextRef.current;
    if (
      ctx.activeSection === 'admin' ||
      ctx.loadingProps ||
      !hasMeaningfulFilters(filters)
    ) {
      return;
    }

    autoRecordTimerRef.current = window.setTimeout(() => {
      persistSearchSnapshot(filters);
    }, 900);

    return () => {
      if (autoRecordTimerRef.current !== null) {
        window.clearTimeout(autoRecordTimerRef.current);
        autoRecordTimerRef.current = null;
      }
    };
  }, [filters, persistSearchSnapshot]);

  const handleCommitSearch = useCallback(
    (targetFilters: SearchFilterState) => {
      if (autoRecordTimerRef.current !== null) {
        window.clearTimeout(autoRecordTimerRef.current);
        autoRecordTimerRef.current = null;
      }
      persistSearchSnapshot(targetFilters);
    },
    [persistSearchSnapshot]
  );

  const handleApplyRecentSearch = useCallback((entry: RecentSearchRecord) => {
    if (autoRecordTimerRef.current !== null) {
      window.clearTimeout(autoRecordTimerRef.current);
      autoRecordTimerRef.current = null;
    }
    const ctx = searchContextRef.current;
    suppressAutoRecordRef.current = true;
    const restored = normalizeSearchFilters(entry.filters);
    setFilters(restored);
    setMapJumpTarget(null);
    if (ctx.activeSection === 'saved') {
      setActiveSection('explore');
    }
    const baseForExplore =
      ctx.activeSection === 'saved' ? ctx.properties : ctx.baseList;
    const count = filterAndSortProperties(baseForExplore, restored).length;
    if (ctx.user && ctx.user.emailVerified && ctx.profile) {
      void saveRecentSearch(ctx.user.uid, restored, count);
    } else {
      setRecentSearches(saveGuestRecentSearch(restored, count));
    }
  }, []);

  const handleDeleteRecentSearch = useCallback(
    (searchId: string) => {
      if (user && user.emailVerified && profile) {
        void deleteRecentSearch(user.uid, searchId);
      } else {
        setRecentSearches(deleteGuestRecentSearch(searchId));
      }
    },
    [user, profile]
  );

  const handleClearRecentSearches = useCallback(() => {
    if (user && user.emailVerified && profile) {
      void clearRecentSearches(user.uid);
    } else {
      setRecentSearches(clearGuestRecentSearches());
    }
  }, [user, profile]);

  const {
    unreadNotifications,
    matchedPropertiesByAlertId,
    unreadCountsByAlertId,
  } = useMemo(
    () => evaluatePriceAlerts(properties, priceAlerts),
    [properties, priceAlerts]
  );

  const alertsHydratedRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (loadingProps || !alertsLoaded) return;

    if (!alertsHydratedRef.current) {
      alertsHydratedRef.current = true;
      seenNotifIdsRef.current = new Set(unreadNotifications.map((n) => n.id));
      return;
    }

    const newlyArrived = unreadNotifications.filter(
      (n) => !seenNotifIdsRef.current.has(n.id)
    );
    unreadNotifications.forEach((n) => seenNotifIdsRef.current.add(n.id));

    if (newlyArrived.length > 0) {
      const latest = newlyArrived[0];
      setLiveToastNotification(latest);
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        try {
          new window.Notification(`New match: ${latest.property.title}`, {
            body: `${latest.property.locality}, ${latest.property.city} · ${getSanitizedPropertyMetrics(latest.property).priceDisplay} (${latest.alertName})`,
          });
        } catch {
          // Ignore Notification constructor errors in restricted contexts
        }
      }
    }
  }, [loadingProps, alertsLoaded, unreadNotifications]);

  const handleCreatePriceAlert = useCallback(
    async (params: {
      name: string;
      targetMaxPrice: number | null;
      targetMaxRatePerSqFt: number | null;
      filters: SearchFilterState;
      knownMatchingIds: string[];
    }) => {
      if (user && user.emailVerified && profile) {
        await createPriceAlert(user.uid, params);
      } else {
        setPriceAlerts(createGuestPriceAlert(params));
      }
    },
    [user, profile]
  );

  const handleToggleAlertActive = useCallback(
    (alert: PriceAlertRecord) => {
      if (user && user.emailVerified && profile) {
        void updatePriceAlert(user.uid, alert.id, { active: !alert.active });
      } else {
        setPriceAlerts(
          updateGuestPriceAlert(alert.id, { active: !alert.active })
        );
      }
    },
    [user, profile]
  );

  const handleDeletePriceAlert = useCallback(
    (alertId: string) => {
      if (user && user.emailVerified && profile) {
        void deletePriceAlert(user.uid, alertId);
      } else {
        setPriceAlerts(deleteGuestPriceAlert(alertId));
      }
    },
    [user, profile]
  );

  const acknowledgeNotification = useCallback(
    (notification: PriceAlertNotification) => {
      const targetAlert = priceAlerts.find((a) => a.id === notification.alertId);
      if (!targetAlert) return;
      const merged = Array.from(
        new Set([...targetAlert.knownMatchingIds, notification.property.id])
      ).slice(-100);

      if (user && user.emailVerified && profile) {
        void updatePriceAlert(user.uid, targetAlert.id, {
          knownMatchingIds: merged,
        });
      } else {
        setPriceAlerts(
          updateGuestPriceAlert(targetAlert.id, { knownMatchingIds: merged })
        );
      }
    },
    [priceAlerts, user, profile]
  );

  const handleInspectAlertMatch = useCallback(
    (notification: PriceAlertNotification) => {
      acknowledgeNotification(notification);
      setLiveToastNotification((prev) =>
        prev?.id === notification.id ? null : prev
      );
      openPropertyPage(notification.property);
    },
    [acknowledgeNotification, openPropertyPage]
  );

  const handleMarkAllAlertsRead = useCallback(() => {
    priceAlerts.forEach((alert) => {
      const currentMatches = matchedPropertiesByAlertId[alert.id] || [];
      if (currentMatches.length === 0) return;
      const merged = Array.from(
        new Set([
          ...alert.knownMatchingIds,
          ...currentMatches.map((p) => p.id),
        ])
      ).slice(-100);
      if (merged.length === alert.knownMatchingIds.length) return;
      if (user && user.emailVerified && profile) {
        void updatePriceAlert(user.uid, alert.id, {
          knownMatchingIds: merged,
        });
      } else {
        setPriceAlerts(
          updateGuestPriceAlert(alert.id, { knownMatchingIds: merged })
        );
      }
    });
    setLiveToastNotification(null);
  }, [priceAlerts, matchedPropertiesByAlertId, user, profile]);

  const handleApplyAlertFilters = useCallback((alert: PriceAlertRecord) => {
    suppressAutoRecordRef.current = true;
    const restored = normalizeSearchFilters({
      ...alert.filters,
      maxPrice: alert.targetMaxPrice ?? alert.filters.maxPrice,
    });
    setFilters(restored);
    setMapJumpTarget(null);
    setActiveSection('explore');
  }, []);

  const handleExploreMarketSlice = useCallback(
    (params: {
      city?: string;
      locality?: string;
      propertyType?: string;
      minPrice?: number | null;
      maxPrice?: number | null;
    }) => {
      suppressAutoRecordRef.current = true;
      setFilters(
        normalizeSearchFilters({
          ...ALL_PROPERTIES_FILTERS,
          city: params.city || 'all',
          query: params.locality || '',
          propertyType: params.propertyType || 'all',
          minPrice: params.minPrice ?? null,
          maxPrice: params.maxPrice ?? null,
        })
      );
      setMapJumpTarget(null);
      setActiveSection('explore');
      if (viewMode === 'map') {
        setViewMode('split');
      }
    },
    [viewMode]
  );

  const handleExploreArea = useCallback(
    (params: {
      city: string;
      locality: string;
      centerCoords: { lat: number; lng: number } | null;
    }) => {
      closeLocalityGuide();
      suppressAutoRecordRef.current = true;
      handleClearHybridSearch();
      setFilters(
        normalizeSearchFilters({
          ...ALL_PROPERTIES_FILTERS,
          city: params.city || 'all',
          query: params.locality || '',
        })
      );
      setMapBoundsIds(null);
      setMapJumpTarget(
        params.centerCoords
          ? {
              lat: params.centerCoords.lat,
              lng: params.centerCoords.lng,
              label: params.locality,
            }
          : null
      );
      setActiveSection('explore');
      if (viewMode === 'areas' || viewMode === 'map') {
        setViewMode('split');
      }
    },
    [closeLocalityGuide, handleClearHybridSearch, viewMode]
  );

  const effectiveViewMode: ExplorerViewMode =
    activeSection === 'map'
      ? 'map'
      : activeSection === 'areas'
        ? 'areas'
        : viewMode;

  const [lastNonMapView, setLastNonMapView] =
    useState<Exclude<ExplorerViewMode, 'map'>>('split');
  const [mapKokapetOnly, setMapKokapetOnly] = useState(false);

  useEffect(() => {
    if (viewMode !== 'map') {
      setLastNonMapView(viewMode);
    }
  }, [viewMode]);

  useEffect(() => {
    setMapBoundsIds(null);
  }, [effectiveViewMode]);

  useEffect(() => {
    if (filters.query.trim().toLowerCase() !== 'kokapet') {
      setMapKokapetOnly(false);
    }
  }, [filters.query]);

  const splitVisibleProperties = useMemo(() => {
    if (!mapBoundsIds) return filteredProperties;
    const allowed = new Set(mapBoundsIds);
    return filteredProperties.filter((p) => allowed.has(p.id));
  }, [filteredProperties, mapBoundsIds]);

  const handleToggleFloatingMapView = useCallback(() => {
    if (effectiveViewMode === 'map') {
      setViewMode(lastNonMapView);
      if (activeSection === 'map') {
        setActiveSection('explore');
      }
    } else {
      setLastNonMapView(viewMode === 'grid' ? 'grid' : 'split');
      setViewMode('map');
    }
  }, [effectiveViewMode, lastNonMapView, activeSection, viewMode]);

  const hyderabadCount = useMemo(
    () =>
      baseList.filter(
        (p) => (p.city || '').trim().toLowerCase() === 'hyderabad'
      ).length,
    [baseList]
  );

  const cityWithoutQueryProperties = useMemo(() => {
    if (!filters.query.trim() || hybridSearchResult) return filteredProperties;
    return filterAndSortProperties(baseList, { ...filters, query: '' });
  }, [baseList, filters, filteredProperties, hybridSearchResult]);

  const isDefaultKokapetNarrowed =
    !hybridSearchResult &&
    filters.query.trim().toLowerCase() === 'kokapet' &&
    cityWithoutQueryProperties.length > filteredProperties.length;

  const isMapShowingBroadCity =
    effectiveViewMode === 'map' &&
    isDefaultKokapetNarrowed &&
    !mapKokapetOnly;

  const mapViewProperties = isMapShowingBroadCity
    ? cityWithoutQueryProperties
    : filteredProperties;

  const hasAnyBehaviorSignal =
    recentlyViewedIds.length > 0 ||
    savedIds.length > 0 ||
    compareIds.length > 0 ||
    recentSearches.length > 0 ||
    hasMeaningfulFilters(filters);

  const gridSimilarFeed = useMemo(() => {
    const canExcludeShown = filteredProperties.length < properties.length;
    if (!canExcludeShown && !hasAnyBehaviorSignal) {
      return {
        items: [],
        basisSummary: '',
        activeSignals: [],
      };
    }
    return computeSimilarProperties({
      allProperties: properties,
      filters,
      recentSearches,
      recentlyViewedIds,
      savedIds,
      compareIds,
      excludeIds: canExcludeShown
        ? filteredProperties.map((p) => p.id)
        : recentlyViewedIds.slice(0, 1),
      limit: canExcludeShown ? 6 : 3,
    });
  }, [
    properties,
    filters,
    recentSearches,
    recentlyViewedIds,
    savedIds,
    compareIds,
    filteredProperties,
    hasAnyBehaviorSignal,
  ]);

  const splitSimilarFeed = useMemo(() => {
    const canExcludeShown = splitVisibleProperties.length < properties.length;
    if (!canExcludeShown && !hasAnyBehaviorSignal) {
      return {
        items: [],
        basisSummary: '',
        activeSignals: [],
      };
    }
    return computeSimilarProperties({
      allProperties: properties,
      filters,
      recentSearches,
      recentlyViewedIds,
      savedIds,
      compareIds,
      excludeIds: canExcludeShown
        ? splitVisibleProperties.map((p) => p.id)
        : recentlyViewedIds.slice(0, 1),
      limit: canExcludeShown ? 5 : 3,
    });
  }, [
    properties,
    filters,
    recentSearches,
    recentlyViewedIds,
    savedIds,
    compareIds,
    splitVisibleProperties,
    hasAnyBehaviorSignal,
  ]);

  const activeLocalityGuide = useMemo(
    () =>
      activeLocalitySlug
        ? resolveLocalityGuide(activeLocalitySlug, properties)
        : null,
    [activeLocalitySlug, properties]
  );

  const activeTaxonomyHub = useMemo(() => {
    if (!activeTaxonomyTarget) return null;
    if (activeTaxonomyTarget.kind === 'city') {
      return resolveCityHub(activeTaxonomyTarget.citySlug, properties);
    }
    if (activeTaxonomyTarget.kind === 'category') {
      return resolveCategoryHub(
        activeTaxonomyTarget.typeSlug,
        properties,
        activeTaxonomyTarget.citySlug
      );
    }
    return resolveDeveloperHub(activeTaxonomyTarget.developerSlug, properties);
  }, [activeTaxonomyTarget, properties]);

  const activeEditorialArticle = useMemo(
    () =>
      activeSection === 'insights' && activeArticleSlug
        ? resolveEditorialArticleBySlug(activeArticleSlug)
        : null,
    [activeSection, activeArticleSlug]
  );

  const isExplorerActive =
    activeSection === 'explore' ||
    activeSection === 'areas' ||
    activeSection === 'map' ||
    activeSection === 'saved';
  const isFullViewportExplorer =
    isExplorerActive &&
    !activeLocalityGuide &&
    !activeTaxonomyHub &&
    (effectiveViewMode === 'map' || effectiveViewMode === 'split') &&
    !loadingProps &&
    (properties.length > 0 || effectiveViewMode === 'map');

  const liveMicrositeProperty = useMemo(
    () =>
      micrositeProperty
        ? properties.find((p) => p.id === micrositeProperty.id) || micrositeProperty
        : null,
    [micrositeProperty, properties]
  );

  const hasActiveFilterParams = useMemo(
    () => hasMeaningfulFilters(filters),
    [filters]
  );

  useEffect(() => {
    if (liveMicrositeProperty) {
      applyProjectSeo(liveMicrositeProperty, 'microsite');
    } else if (selectedProperty) {
      applyProjectSeo(selectedProperty, 'project');
    } else if (activeTaxonomyHub) {
      applyTaxonomySeo(activeTaxonomyHub, {
        hasActiveFilters: hasActiveFilterParams,
      });
    } else if (activeLocalityGuide) {
      applyLocalitySeo(
        activeLocalityGuide,
        getProjectsForLocalityGuide(activeLocalityGuide, properties),
        { hasActiveFilters: hasActiveFilterParams }
      );
    } else if (activeEditorialArticle) {
      applyArticleSeo(activeEditorialArticle);
    } else {
      applyPortalHomeSeo(activeSection, {
        hasActiveFilters: hasActiveFilterParams,
      });
    }
  }, [
    liveMicrositeProperty,
    selectedProperty,
    activeTaxonomyHub,
    activeLocalityGuide,
    activeEditorialArticle,
    properties,
    activeSection,
    hasActiveFilterParams,
  ]);

  useEffect(() => {
    if (typeof window !== 'undefined' && loadingProps) {
      const route = parseSeoRoute(window.location.pathname, window.location.search);
      if (
        route.mode !== 'home' &&
        !selectedProperty &&
        !liveMicrositeProperty &&
        !activeLocalityGuide &&
        !activeTaxonomyHub
      ) {
        return;
      }
    }

    if (liveMicrositeProperty) {
      trackVisitorNavigation({
        path: getCanonicalMicrositePath(liveMicrositeProperty.id),
        label: `${liveMicrositeProperty.title} · Standalone Website`,
        section: 'project_microsite',
        property: liveMicrositeProperty,
        viewMode: 'microsite',
      });
      return;
    }

    if (selectedProperty) {
      trackVisitorNavigation({
        path: getCanonicalProjectPath(selectedProperty.id),
        label: `${selectedProperty.title} · Project Detail`,
        section: 'project_detail',
        property: selectedProperty,
        viewMode: 'portal',
      });
      return;
    }

    if (activeTaxonomyHub) {
      const hubPath = getCanonicalTaxonomyPath(activeTaxonomyHub);
      const hubLabel =
        activeTaxonomyHub.kind === 'city'
          ? `${activeTaxonomyHub.cityName} Hub`
          : activeTaxonomyHub.kind === 'category'
            ? `${activeTaxonomyHub.category.label}${activeTaxonomyHub.cityName ? ` in ${activeTaxonomyHub.cityName}` : ''}`
            : `${activeTaxonomyHub.developer.name} Projects`;
      trackVisitorNavigation({
        path: hubPath,
        label: hubLabel,
        section: `${activeTaxonomyHub.kind}_hub`,
      });
      return;
    }

    if (activeLocalityGuide) {
      trackVisitorNavigation({
        path: getCanonicalLocalityPath(activeLocalityGuide.slug),
        label: `${activeLocalityGuide.targetKeyword} · Locality Guide`,
        section: 'locality_guide',
      });
      return;
    }

    if (activeEditorialArticle) {
      trackVisitorNavigation({
        path: getCanonicalArticlePath(activeEditorialArticle.slug),
        label: `${activeEditorialArticle.title} · Insights Guide`,
        section: 'editorial_article',
      });
      return;
    }

    const sectionMeta: Record<AppSection, { path: string; label: string }> = {
      explore: {
        path: '/',
        label:
          effectiveViewMode === 'map'
            ? 'Portal Explorer (Map)'
            : effectiveViewMode === 'areas'
              ? 'Top Areas & Corridors'
              : effectiveViewMode === 'grid'
                ? 'Portal Explorer (Grid)'
                : 'Portal Explorer (Split)',
      },
      areas: { path: '/#areas', label: 'Top Areas & Corridors' },
      map: { path: '/#map', label: 'Interactive Map View' },
      trends: { path: '/#trends', label: 'Market Trends & Intelligence' },
      insights: { path: '/insights', label: 'Insights, Research & Buyer Guides' },
      news: { path: '/#news', label: 'Real Estate News & Dispatch' },
      alerts: { path: '/#alerts', label: 'Price Alerts & Watchlist' },
      saved: { path: '/#saved', label: 'Saved Properties' },
      marketing: { path: '/#marketing', label: 'Marketing Studio' },
      admin: { path: '/#admin', label: 'Admin Studio' },
    };

    const meta = sectionMeta[activeSection] || { path: '/', label: 'Portal Home' };
    trackVisitorNavigation({
      path: meta.path,
      label: meta.label,
      section: activeSection,
    });
  }, [
    liveMicrositeProperty,
    selectedProperty,
    activeTaxonomyHub,
    activeLocalityGuide,
    activeEditorialArticle,
    activeSection,
    effectiveViewMode,
    loadingProps,
  ]);

  if (liveMicrositeProperty) {
    return (
      <ProjectMicrositeView
        property={liveMicrositeProperty}
        allProperties={properties}
        onExit={closeMicrositePage}
        onOpenPortalDetails={() => openPropertyPage(liveMicrositeProperty)}
        onSelectPeerProperty={openPropertyPage}
        onOpenCity={openCityHub}
        onOpenLocality={openLocalityGuide}
        onOpenCategory={openCategoryHub}
        onOpenDeveloper={openDeveloperHub}
        allowThemePreview={isAdmin}
      />
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#F8F9FA] text-slate-900 ${
        isFullViewportExplorer && !selectedProperty
          ? 'lg:h-screen lg:overflow-hidden'
          : ''
      }`}
    >
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Navbar
        activeSection={activeSection}
        onNavigate={handleNavigate}
        savedCount={savedIds.length}
        alertUnreadCount={unreadNotifications.length}
      />

      {authError && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2.5 text-xs text-red-800 flex flex-wrap items-center justify-between gap-2">
          <span>{authError}</span>
          <div className="flex items-center gap-3">
            {typeof window !== 'undefined' &&
              (authError.includes('internal-error') ||
                authError.includes('new tab')) && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-red-900"
                >
                  Open App in New Tab
                </a>
              )}
            <button
              type="button"
              onClick={clearAuthError}
              className="underline font-medium"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {(isOffline || propsError || deepLinkError) && activeSection !== 'admin' && (
        <div
          role="alert"
          className={`border-b px-6 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3 ${
            isOffline || propsError?.kind === 'offline'
              ? 'bg-slate-900 border-slate-800 text-slate-100'
              : propsError?.kind === 'quota-exceeded'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
            {isOffline || propsError?.kind === 'offline' ? (
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            )}
            <div className="min-w-0">
              <span className="font-semibold">
                {isOffline || propsError?.kind === 'offline'
                  ? 'Offline Mode: '
                  : propsError?.kind === 'quota-exceeded'
                    ? 'Firestore Quota Exceeded: '
                    : propsError?.kind === 'permission-denied'
                      ? 'Firestore Access Denied: '
                      : 'Firestore Error: '}
              </span>
              <span className="break-words">
                {deepLinkError ||
                  propsError?.message ||
                  'Your browser appears to be offline. Live Firestore sync is paused.'}
              </span>
              {usingCachedProps && properties.length > 0 && (
                <span className="ml-2 inline-block px-1.5 py-0.5 text-[10px] font-medium rounded bg-black/10">
                  Showing {properties.length} cached{' '}
                  {properties.length === 1 ? 'property' : 'properties'}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {propsError?.upgradeUrl && isAdmin && (
              <a
                href={propsError.upgradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 text-[11px] font-semibold bg-amber-900 text-white hover:bg-amber-950 rounded transition-colors"
              >
                Upgrade Firebase Plan
              </a>
            )}
            <button
              type="button"
              disabled={loadingProps}
              onClick={() => {
                setDeepLinkError(null);
                void loadPublishedProperties(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white text-slate-900 border border-slate-300 hover:bg-slate-100 rounded transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loadingProps ? 'animate-spin' : ''}`} />
              Retry
            </button>
          </div>
        </div>
      )}

      {selectedProperty ? (
        <main className="flex-1 flex flex-col">
          <PropertyDetailModal
            property={selectedProperty}
            allProperties={properties}
            isSaved={savedIds.includes(selectedProperty.id)}
            onToggleSave={(p) => void handleToggleSave(p)}
            onSelectPeerProperty={openPropertyPage}
            onOpenQrScanner={(reraId) =>
              setQrScannerState({
                open: true,
                initialReraId: reraId,
                initialCityHint: selectedProperty.city,
              })
            }
            initialTab={propertyInitialFocus?.tab}
            initialUnitFocus={
              propertyInitialFocus
                ? {
                    unitId: propertyInitialFocus.unitId,
                    sellerType: propertyInitialFocus.sellerType,
                    paymentPlan: propertyInitialFocus.paymentPlan,
                  }
                : undefined
            }
            activeSearchUnitCriteria={activeSearchUnitCriteria}
            activeFilters={filters}
            recentSearches={recentSearches}
            recentlyViewedIds={recentlyViewedIds}
            savedIds={savedIds}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
            onOpenMicrosite={openMicrositePage}
            onOpenCity={openCityHub}
            onOpenLocality={openLocalityGuide}
            onOpenCategory={openCategoryHub}
            onOpenDeveloper={openDeveloperHub}
            onClose={closePropertyPage}
          />
        </main>
      ) : activeSection === 'marketing' ? (
        <main className="flex-1 flex flex-col">
          <MarketingStudioContainer properties={properties} />
        </main>
      ) : activeSection === 'admin' ? (
        <main className="flex-1">
          <AdminDashboard
            onBackToExplore={() => handleNavigate('explore')}
            onOpenMicrosite={openMicrositePage}
          />
        </main>
      ) : activeSection === 'alerts' ? (
        <main className="flex-1">
          <section className="bg-white border-b border-slate-200">
            <div className="max-w-[1440px] mx-auto px-6 py-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500 mb-1">
                  Automated Watchlist · Price Thresholds & Saved Filter Rules
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                  Price Alerts & Notifications
                </h1>
              </div>
            </div>
          </section>

          <div className="max-w-[1440px] w-full mx-auto px-6 py-6">
            <PriceAlertsView
              alerts={priceAlerts}
              unreadNotifications={unreadNotifications}
              matchedPropertiesByAlertId={matchedPropertiesByAlertId}
              unreadCountsByAlertId={unreadCountsByAlertId}
              onOpenCreateAlert={() => setIsCreateAlertOpen(true)}
              onApplyAlertFilters={handleApplyAlertFilters}
              onToggleAlertActive={handleToggleAlertActive}
              onDeleteAlert={handleDeletePriceAlert}
              onInspectMatch={handleInspectAlertMatch}
              onDismissNotification={acknowledgeNotification}
              onMarkAllRead={handleMarkAllAlertsRead}
            />
          </div>
        </main>
      ) : activeSection === 'trends' ? (
        <main className="flex-1">
          <section className="bg-white border-b border-slate-200">
            <div className="max-w-[1440px] mx-auto px-6 py-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500 mb-1">
                  {trendsSubView === 'intelligence'
                    ? 'Granular Property Intelligence · PriceIQ Audits, RERA Filings, Corridor Supply & Unit Trace'
                    : 'City Market Intelligence · Ticket Price Distribution & Sq.Ft. Rate Benchmarks'}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                  {trendsSubView === 'intelligence'
                    ? 'Granular Property Intelligence'
                    : 'Market Trends Dashboard'}
                </h1>
              </div>

              <button
                type="button"
                onClick={() => handleNavigate('explore')}
                className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors self-start md:self-auto whitespace-nowrap shrink-0"
              >
                Browse Property Explorer
              </button>
            </div>
          </section>

          <div className="max-w-[1440px] w-full mx-auto px-6 py-6">
            <MarketTrendsView
              properties={properties}
              loading={loadingProps}
              activeSubView={trendsSubView}
              onSubViewChange={setTrendsSubView}
              onSelectProperty={openPropertyPage}
              onExploreMarketSlice={handleExploreMarketSlice}
              onOpenLocalityGuide={openLocalityGuide}
              onNavigateToAdmin={() => handleNavigate('admin')}
            />
          </div>
        </main>
      ) : activeSection === 'insights' ? (
        <main className="flex-1">
          {!activeEditorialArticle && (
            <section className="bg-white border-b border-slate-200">
              <div className="max-w-[1440px] mx-auto px-6 py-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 mb-1">
                    Editorial Publishing Hub · Project Research, Locality Guides, Market Intelligence, Buyer Education &amp; Comparisons
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                    Hyderabad Real Estate Insights &amp; Buyer Guides
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Independent corridor intelligence, TS-RERA legal checklists, cost sheet audits, and neighborhood comparisons
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleNavigate('explore')}
                  className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors self-start md:self-auto whitespace-nowrap shrink-0"
                >
                  Browse Property Explorer
                </button>
              </div>
            </section>
          )}

          <div className={activeEditorialArticle ? '' : 'max-w-[1440px] w-full mx-auto px-6 py-6'}>
            <InsightsHubView
              properties={properties}
              activeArticle={activeEditorialArticle}
              onOpenArticle={openInsightArticle}
              onCloseArticle={closeInsightArticle}
              onSelectProperty={openPropertyPage}
              onOpenLocality={openLocalityGuide}
              onOpenCategory={openCategoryHub}
              onOpenTrends={() => handleNavigate('trends')}
              onOpenNewsWire={() => handleNavigate('news')}
              onExploreProperties={() => handleNavigate('explore')}
              onCompareProperties={(ids) => {
                const valid = ids.slice(0, MAX_COMPARE);
                if (valid.length >= 2) {
                  setCompareIds(valid);
                  setIsCompareOpen(true);
                }
              }}
            />
          </div>

          <PortalDirectoryFooter
            properties={properties}
            variant="full"
            onOpenCity={openCityHub}
            onOpenLocality={openLocalityGuide}
            onOpenCategory={openCategoryHub}
            onOpenDeveloper={openDeveloperHub}
            onSelectProperty={openPropertyPage}
            onOpenInsights={() => handleNavigate('insights')}
            onOpenArticle={openInsightArticle}
          />
        </main>
      ) : activeSection === 'news' ? (
        <main className="flex-1">
          <section className="bg-white border-b border-slate-200">
            <div className="max-w-[1440px] mx-auto px-6 py-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500 mb-1">
                  Real Estate Dispatch · Market Policy, Infrastructure &amp; City Developments
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                  News and Articles
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Read what&apos;s happening in Real Estate
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
                <button
                  type="button"
                  onClick={() => handleNavigate('insights')}
                  className="px-4 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Buyer Guides &amp; Research
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('explore')}
                  className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Browse Property Explorer
                </button>
              </div>
            </div>
          </section>

          <div className="max-w-[1440px] w-full mx-auto px-6 py-6">
            <RealEstateNewsView
              initialTopic={
                filters.city.toLowerCase().includes('bangalore') ||
                filters.city.toLowerCase().includes('bengaluru')
                  ? 'bangalore'
                  : 'hyderabad'
              }
              onExploreCity={(city) => {
                handleExploreMarketSlice({ city });
              }}
              onExploreProperties={() => handleNavigate('explore')}
            />
          </div>
        </main>
      ) : activeTaxonomyHub ? (
        <main className="flex-1">
          <TaxonomyHubPage
            hub={activeTaxonomyHub}
            allProperties={properties}
            savedIds={savedIds}
            compareIds={compareIds}
            maxCompare={MAX_COMPARE}
            onNavigateHome={() => handleNavigate('explore')}
            onOpenCity={openCityHub}
            onOpenLocality={openLocalityGuide}
            onOpenCategory={openCategoryHub}
            onOpenDeveloper={openDeveloperHub}
            onSelectProperty={openPropertyPage}
            onOpenWebsite={openMicrositePage}
            onToggleSave={(p) => void handleToggleSave(p)}
            onToggleCompare={handleToggleCompare}
          />
        </main>
      ) : activeLocalityGuide ? (
        <main className="flex-1">
          <LocalityGuidePage
            guide={activeLocalityGuide}
            allProperties={properties}
            savedIds={savedIds}
            compareIds={compareIds}
            maxCompare={MAX_COMPARE}
            onBackToAreas={() => {
              closeLocalityGuide();
              setActiveSection('areas');
              setViewMode('areas');
            }}
            onOpenCity={openCityHub}
            onOpenLocalitySlug={openLocalityGuide}
            onExploreOnMap={handleExploreArea}
            onAskAiSearch={(suggestedQuery) => {
              closeLocalityGuide();
              void handleRunHybridSearch(suggestedQuery);
            }}
            onSelectProperty={openPropertyPage}
            onOpenWebsite={openMicrositePage}
            onToggleSave={(p) => void handleToggleSave(p)}
            onToggleCompare={handleToggleCompare}
          />
        </main>
      ) : (
        <main
          className={`flex-1 flex flex-col ${
            isFullViewportExplorer ? 'lg:min-h-0 lg:overflow-hidden' : ''
          }`}
        >
          {/* Editorial Intro Header (collapsed in Split & Map modes for maximum workspace height) */}
          {!isFullViewportExplorer && (
            <section className="bg-white border-b border-slate-200">
              <div className="max-w-[1440px] mx-auto px-6 py-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 mb-1">
                    {activeSection === 'saved'
                      ? 'Personal Portfolio · Shortlisted Residences'
                      : 'Verified Residential Developments · Segregated Brochures & Cost Sheets'}
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                    {activeSection === 'saved'
                      ? 'Saved Developments'
                      : 'Architectural Property Explorer'}
                  </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSection('areas');
                      setViewMode('areas');
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      effectiveViewMode === 'areas'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'text-slate-800 bg-white border-slate-200 hover:border-teal-700 hover:text-teal-800'
                    }`}
                  >
                    <Compass className="w-4 h-4 text-[#E07A48]" />
                    Top Areas
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTrendsSubView('intelligence');
                      handleNavigate('trends');
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <BarChart3 className="w-4 h-4 text-teal-700" />
                    Granular Intelligence
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleNavigate('admin')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Open Admin Studio
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          <SearchFilterBar
            filters={filters}
            onChange={(next) => {
              setFilters(next);
              setMapBoundsIds(null);
            }}
            onReset={() => {
              suppressAutoRecordRef.current = true;
              setFilters(ALL_PROPERTIES_FILTERS);
              setHybridSearchResult(null);
              setHybridSearchError(null);
              setHybridSearchLoading(false);
              setMapJumpTarget(null);
              setMapFocusTarget(null);
              setMapBoundsIds(null);
            }}
            viewMode={effectiveViewMode}
            onViewModeChange={(mode) => {
              setViewMode(mode);
              if (mode === 'areas') {
                setActiveSection('areas');
              } else if ((activeSection === 'map' || activeSection === 'areas') && mode !== 'map') {
                setActiveSection('explore');
              }
            }}
            availableCities={availableCities}
            properties={baseList}
            resultCount={filteredProperties.length}
            onPlaceJump={(target) => {
              setMapJumpTarget(target);
              if (effectiveViewMode === 'grid') {
                setViewMode('split');
              }
            }}
            onSelectProject={openPropertyPage}
            recentSearches={recentSearches}
            onApplyRecentSearch={(entry) => {
              handleClearHybridSearch();
              handleApplyRecentSearch(entry);
            }}
            onDeleteRecentSearch={handleDeleteRecentSearch}
            onClearRecentSearches={handleClearRecentSearches}
            onCommitSearch={handleCommitSearch}
            onOpenCreateAlert={() => setIsCreateAlertOpen(true)}
            onRunHybridSearch={(q) => void handleRunHybridSearch(q)}
            hybridSearchLoading={hybridSearchLoading}
            isHybridMatchActive={Boolean(hybridSearchResult)}
            onClearHybridSearch={handleClearHybridSearch}
            compact={isFullViewportExplorer}
          />

          <HybridMatchPanel
            result={hybridSearchResult}
            matchedProperties={filteredProperties}
            loading={hybridSearchLoading}
            error={hybridSearchError}
            onSelectProjectForUnits={(prop) =>
              void handleSelectHybridProjectForUnits(prop)
            }
            onInspectProject={openPropertyPage}
            onSelectMatchedUnit={openMatchedUnitInPropertyPage}
            onClear={() => {
              handleClearHybridSearch();
              suppressAutoRecordRef.current = true;
              setFilters(ALL_PROPERTIES_FILTERS);
            }}
            onRunSuggestedPrompt={(prompt) => void handleRunHybridSearch(prompt)}
            compact={isFullViewportExplorer}
          />

          {/* Content Viewport: Top Areas / List Grid / Full-Bleed Split / Full-Screen Map */}
          <div
            className={
              isFullViewportExplorer
                ? 'w-full flex-1 flex flex-col lg:min-h-0 lg:overflow-hidden'
                : effectiveViewMode === 'areas'
                  ? 'w-full flex-1 flex flex-col'
                  : 'max-w-[1440px] w-full mx-auto px-6 py-6 flex-1'
            }
          >
            {loadingProps ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse"
                  />
                ))}
              </div>
            ) : effectiveViewMode === 'map' ? (
              <div className="relative w-full flex-1 h-[calc(100vh-184px)] min-h-[520px] lg:h-full lg:min-h-0">
                <PropertyMapView
                  properties={mapViewProperties}
                  highlightedPropertyId={highlightedPropertyId}
                  selectedPropertyId={null}
                  jumpTarget={mapJumpTarget}
                  focusTarget={mapFocusTarget}
                  onSelectProperty={openPropertyPage}
                  onHoverProperty={setHighlightedPropertyId}
                  searchAsIMove={searchAsIMove}
                  onSearchAsIMoveChange={setSearchAsIMove}
                  onBoundsPropertiesChange={setMapBoundsIds}
                  className="w-full h-full min-h-[520px]"
                  fullBleed
                />
                {isDefaultKokapetNarrowed && mapViewProperties.length > 0 && (
                  <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2.5 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-full shadow-lg px-3.5 py-1.5 max-w-[calc(100%-2rem)]">
                    <span className="text-xs text-slate-700 whitespace-nowrap">
                      {isMapShowingBroadCity
                        ? `Showing all ${cityWithoutQueryProperties.length} ${filters.city !== 'all' ? filters.city : ''} properties`
                        : `Filtered to Kokapet (${filteredProperties.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMapKokapetOnly((prev) => !prev)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-full transition-colors whitespace-nowrap"
                    >
                      {isMapShowingBroadCity
                        ? `Only Kokapet (${filteredProperties.length})`
                        : `Show all ${cityWithoutQueryProperties.length}`}
                    </button>
                  </div>
                )}
                {mapViewProperties.length === 0 && (
                  <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 w-[calc(100%-2rem)] max-w-lg bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">
                        {activeSection === 'saved'
                          ? 'No saved properties match these filters'
                          : properties.length === 0 && (propsError || isOffline)
                            ? propsError?.kind === 'quota-exceeded'
                              ? 'Firestore daily quota exceeded'
                              : isOffline || propsError?.kind === 'offline'
                                ? 'You appear to be offline'
                                : 'Unable to load properties from Firestore'
                            : properties.length === 0
                              ? 'No properties published yet'
                              : `No properties match ${
                                  filters.query.trim()
                                    ? `"${filters.query.trim()}"`
                                    : filters.city !== 'all'
                                      ? filters.city
                                      : 'current filters'
                                }`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {properties.length === 0 && propsError
                          ? propsError.message
                          : 'Centered on Kokapet, Hyderabad · Adjust filters or view all listings.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {properties.length === 0 && (propsError || isOffline) && (
                        <button
                          type="button"
                          onClick={() => void loadPublishedProperties(true)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Retry
                        </button>
                      )}
                      {filters.query.trim() && hyderabadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            suppressAutoRecordRef.current = true;
                            setFilters({ ...ALL_PROPERTIES_FILTERS, city: 'Hyderabad' });
                            handleClearHybridSearch();
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
                        >
                          All Hyderabad ({hyderabadCount})
                        </button>
                      )}
                      {properties.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            suppressAutoRecordRef.current = true;
                            setFilters(ALL_PROPERTIES_FILTERS);
                            handleClearHybridSearch();
                            if (activeSection === 'saved') setActiveSection('explore');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                        >
                          {activeSection === 'saved'
                            ? 'Browse All'
                            : `Show All (${baseList.length})`}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : properties.length === 0 && (propsError || isOffline) ? (
              <div className="bg-white border border-amber-200 rounded-xl p-10 text-center max-w-xl mx-auto my-8">
                {isOffline || propsError?.kind === 'offline' ? (
                  <WifiOff className="w-9 h-9 text-amber-600 mx-auto mb-3" />
                ) : (
                  <AlertTriangle className="w-9 h-9 text-amber-600 mx-auto mb-3" />
                )}
                <h2 className="font-display text-lg font-semibold text-slate-950 mb-1.5">
                  {isOffline || propsError?.kind === 'offline'
                    ? 'You Are Offline'
                    : propsError?.kind === 'quota-exceeded'
                      ? 'Firestore Daily Quota Exceeded'
                      : propsError?.kind === 'permission-denied'
                        ? 'Firestore Permission Denied'
                        : 'Unable to Load Property Listings'}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed mb-4 break-words">
                  {propsError?.message ||
                    'Your device is currently offline and no cached properties are available locally.'}
                </p>
                {propsError?.code && (
                  <p className="text-[11px] font-mono text-slate-500 mb-5">
                    Error code: {propsError.code}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={loadingProps}
                    onClick={() => void loadPublishedProperties(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingProps ? 'animate-spin' : ''}`} />
                    Retry Loading Properties
                  </button>
                  {propsError?.upgradeUrl && isAdmin && (
                    <a
                      href={propsError.upgradeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 text-xs font-semibold text-amber-950 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-lg transition-colors"
                    >
                      Upgrade Firebase Quota
                    </a>
                  )}
                </div>
              </div>
            ) : properties.length === 0 || (effectiveViewMode === 'grid' && filteredProperties.length === 0) ? (
              <div className="space-y-8">
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto my-8">
                  <Building2 className="w-9 h-9 text-slate-300 mx-auto mb-3" />
                  <h2 className="font-display text-lg font-semibold text-slate-950 mb-1.5">
                    {activeSection === 'saved'
                      ? 'No Saved Properties Yet'
                      : properties.length === 0
                        ? 'No Properties Published Yet'
                        : 'No Matching Properties Found'}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed mb-6">
                    {activeSection === 'saved'
                      ? 'Bookmark properties while browsing the grid or map view to build your shortlist.'
                      : properties.length === 0
                        ? 'An administrator can upload property brochures and cost sheets in Admin Studio to publish live developments.'
                        : 'Adjust your budget, area, BHK configuration, or location filters to view more developments.'}
                  </p>
                  {properties.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => handleNavigate('admin')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                    >
                      Go to Admin Studio
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {filters.query.trim() && hyderabadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            suppressAutoRecordRef.current = true;
                            setFilters({ ...ALL_PROPERTIES_FILTERS, city: 'Hyderabad' });
                            handleClearHybridSearch();
                          }}
                          className="px-4 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors"
                        >
                          Show All Hyderabad ({hyderabadCount})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          suppressAutoRecordRef.current = true;
                          setFilters(ALL_PROPERTIES_FILTERS);
                          handleClearHybridSearch();
                          if (activeSection === 'saved') setActiveSection('explore');
                        }}
                        className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                      >
                        {activeSection === 'saved' ? 'Browse All Properties' : 'Reset Filters'}
                      </button>
                    </div>
                  )}
                </div>

                {properties.length > 0 && gridSimilarFeed.items.length > 0 && (
                  <SimilarPropertiesSection
                    feed={gridSimilarFeed}
                    variant="grid"
                    title={
                      activeSection === 'saved'
                        ? 'Recommended Properties Based on Your Activity & Filters'
                        : 'Closest Matching Alternatives for Your Criteria'
                    }
                    savedIds={savedIds}
                    compareIds={compareIds}
                    maxCompare={MAX_COMPARE}
                    hasNavigationHistory={recentlyViewedIds.length > 0}
                    onSelectProperty={openPropertyPage}
                    onToggleSave={(p) => void handleToggleSave(p)}
                    onToggleCompare={handleToggleCompare}
                    onHoverProperty={setHighlightedPropertyId}
                    onClearNavigationHistory={handleClearNavigationHistory}
                  />
                )}
              </div>
            ) : effectiveViewMode === 'areas' ? (
              <div className="w-full flex-1 flex flex-col">
                <TopAreasSection
                  properties={properties}
                  activeCityFilter={filters.city}
                  variant="standalone"
                  onExploreArea={handleExploreArea}
                  onOpenLocalityGuide={openLocalityGuide}
                  onSelectProperty={openPropertyPage}
                  onViewAllCityProperties={(city) => {
                    suppressAutoRecordRef.current = true;
                    handleClearHybridSearch();
                    setFilters({
                      ...ALL_PROPERTIES_FILTERS,
                      city: city || 'all',
                    });
                    setMapJumpTarget(null);
                    setActiveSection('explore');
                    setViewMode('split');
                  }}
                />
                <div className="max-w-[1440px] w-full mx-auto px-6 py-8">
                  <IdealHomeAiSearchCard
                    initialQuery={filters.query}
                    loading={hybridSearchLoading}
                    onSearch={(q) => void handleRunHybridSearch(q)}
                  />
                </div>
                <PortalDirectoryFooter
                  properties={properties}
                  variant="full"
                  onOpenCity={openCityHub}
                  onOpenLocality={openLocalityGuide}
                  onOpenCategory={openCategoryHub}
                  onOpenDeveloper={openDeveloperHub}
                  onSelectProperty={openPropertyPage}
                  onOpenInsights={() => handleNavigate('insights')}
                  onOpenArticle={openInsightArticle}
                />
              </div>
            ) : effectiveViewMode === 'grid' ? (
              <div className="space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredProperties.map((prop) => (
                    <PropertyCard
                      key={prop.id}
                      property={prop}
                      isSaved={savedIds.includes(prop.id)}
                      isSelectedForCompare={compareIds.includes(prop.id)}
                      compareDisabled={compareIds.length >= MAX_COMPARE}
                      isHighlighted={highlightedPropertyId === prop.id}
                      matchReason={hybridSearchResult?.propertyReasonsById[prop.id]}
                      onToggleSave={(p) => void handleToggleSave(p)}
                      onToggleCompare={handleToggleCompare}
                      onSelect={openPropertyPage}
                      onOpenWebsite={openMicrositePage}
                      onHover={setHighlightedPropertyId}
                    />
                  ))}
                </div>

                {hasMoreProps && activeSection !== 'saved' && (
                  <div className="flex flex-col items-center gap-2 pt-2">
                    <button
                      type="button"
                      disabled={loadingMoreProps}
                      onClick={() => void handleLoadMoreProperties()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-teal-900 bg-white border border-slate-300 hover:border-teal-700 hover:bg-teal-50 rounded-lg transition-colors disabled:opacity-50 shadow-xs"
                    >
                      {loadingMoreProps && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {loadingMoreProps
                        ? 'Loading Next 20 Properties...'
                        : `Load More Properties (Showing ${properties.length})`}
                    </button>
                  </div>
                )}

                {activeSection !== 'saved' && properties.length > 0 && (
                  <TopAreasSection
                    properties={properties}
                    activeCityFilter={filters.city}
                    variant="embedded"
                    onExploreArea={handleExploreArea}
                    onOpenLocalityGuide={openLocalityGuide}
                    onSelectProperty={openPropertyPage}
                    onViewAllCityProperties={(city) => {
                      suppressAutoRecordRef.current = true;
                      handleClearHybridSearch();
                      setFilters({
                        ...ALL_PROPERTIES_FILTERS,
                        city: city || 'all',
                      });
                      setMapJumpTarget(null);
                    }}
                  />
                )}

                {gridSimilarFeed.items.length > 0 && (
                  <SimilarPropertiesSection
                    feed={gridSimilarFeed}
                    variant="grid"
                    title={
                      activeSection === 'saved'
                        ? 'Similar Properties to Your Shortlist & Criteria'
                        : 'Similar Properties Matched to Your Navigation & Filters'
                    }
                    savedIds={savedIds}
                    compareIds={compareIds}
                    maxCompare={MAX_COMPARE}
                    hasNavigationHistory={recentlyViewedIds.length > 0}
                    onSelectProperty={openPropertyPage}
                    onToggleSave={(p) => void handleToggleSave(p)}
                    onToggleCompare={handleToggleCompare}
                    onHoverProperty={setHighlightedPropertyId}
                    onClearNavigationHistory={handleClearNavigationHistory}
                  />
                )}

                <PortalDirectoryFooter
                  properties={properties}
                  variant="full"
                  onOpenCity={openCityHub}
                  onOpenLocality={openLocalityGuide}
                  onOpenCategory={openCategoryHub}
                  onOpenDeveloper={openDeveloperHub}
                  onSelectProperty={openPropertyPage}
                  onOpenInsights={() => handleNavigate('insights')}
                  onOpenArticle={openInsightArticle}
                />
              </div>
            ) : (
              /* Full-Viewport Split Workspace: Compact Scrollable Left List + Fixed Interactive Map */
              <div className="w-full flex-1 flex flex-col lg:flex-row lg:min-h-0 lg:h-full lg:overflow-hidden">
                {/* Left Sidebar List — strictly scrollable only here */}
                <aside className="w-full max-h-[52vh] lg:max-h-none lg:w-[440px] xl:w-[480px] shrink-0 bg-[#F8F9FA] border-r border-slate-200 flex flex-col min-h-0 lg:h-full lg:overflow-hidden">
                  <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                    <p className="text-xs text-slate-600 tabular-nums">
                      <span className="font-semibold text-slate-950">
                        {splitVisibleProperties.length}
                      </span>{' '}
                      {splitVisibleProperties.length === 1 ? 'project' : 'projects'} in this area
                      {splitVisibleProperties.length !== filteredProperties.length && (
                        <span> of {filteredProperties.length} matching</span>
                      )}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSection('areas');
                          setViewMode('areas');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
                      >
                        <Compass className="w-3.5 h-3.5 text-[#E07A48]" />
                        Top Areas
                      </button>
                      {mapJumpTarget && (
                        <button
                          type="button"
                          onClick={() => setMapJumpTarget(null)}
                          className="text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          Clear jump
                        </button>
                      )}
                      {mapBoundsIds &&
                        splitVisibleProperties.length < filteredProperties.length && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchAsIMove(false);
                              setMapBoundsIds(null);
                            }}
                            className="text-xs font-medium text-teal-700 hover:text-teal-900"
                          >
                            Show all
                          </button>
                        )}
                    </div>
                  </div>

                  {filters.query.trim() &&
                    !hybridSearchResult &&
                    cityWithoutQueryProperties.length > filteredProperties.length && (
                      <div className="px-4 py-2 bg-teal-50/70 border-b border-teal-100 flex items-center justify-between gap-2 shrink-0">
                        <span className="text-[11px] text-teal-950 truncate">
                          Location: <strong className="font-semibold">{filters.query.trim()}</strong> ({filteredProperties.length} of {cityWithoutQueryProperties.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            suppressAutoRecordRef.current = true;
                            setFilters({ ...filters, query: '' });
                            setMapBoundsIds(null);
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-teal-800 bg-white border border-teal-200 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Show all {cityWithoutQueryProperties.length}
                        </button>
                      </div>
                    )}

                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2.5">
                    {filteredProperties.length === 0 ? (
                      <div className="bg-white border border-slate-200 rounded-xl p-6 text-center my-4">
                        <Building2 className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-900">
                          {activeSection === 'saved'
                            ? 'No Saved Properties Match'
                            : 'No Matching Properties Found'}
                        </p>
                        <p className="text-xs text-slate-500 mt-1 mb-4">
                          {filters.query.trim() || filters.city !== 'all'
                            ? `No published projects matched ${[filters.query.trim(), filters.city !== 'all' ? filters.city : ''].filter(Boolean).join(', ')}.`
                            : 'Adjust your budget, area, BHK, or location filters to view developments.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {filters.query.trim() && hyderabadCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                suppressAutoRecordRef.current = true;
                                setFilters({ ...ALL_PROPERTIES_FILTERS, city: 'Hyderabad' });
                                handleClearHybridSearch();
                              }}
                              className="px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors"
                            >
                              Show All Hyderabad ({hyderabadCount})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              suppressAutoRecordRef.current = true;
                              setFilters(ALL_PROPERTIES_FILTERS);
                              handleClearHybridSearch();
                              if (activeSection === 'saved') setActiveSection('explore');
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                          >
                            {activeSection === 'saved'
                              ? 'Browse All Properties'
                              : `Show All Properties (${baseList.length})`}
                          </button>
                        </div>
                      </div>
                    ) : splitVisibleProperties.length === 0 ? (
                      <div className="bg-white border border-slate-200 rounded-xl p-6 text-center my-4">
                        <MapPin className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-900">
                          No projects in the current map viewport
                        </p>
                        <p className="text-xs text-slate-500 mt-1 mb-3">
                          Zoom out, pan the map, or view all matching projects across the city.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchAsIMove(false);
                            setMapBoundsIds(null);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                        >
                          Show All {filteredProperties.length} Matching
                        </button>
                      </div>
                    ) : (
                      splitVisibleProperties.map((prop) => (
                        <SplitPropertyListCard
                          key={prop.id}
                          property={prop}
                          isSaved={savedIds.includes(prop.id)}
                          isSelectedForCompare={compareIds.includes(prop.id)}
                          compareDisabled={compareIds.length >= MAX_COMPARE}
                          isHighlighted={highlightedPropertyId === prop.id}
                          matchReason={hybridSearchResult?.propertyReasonsById[prop.id]}
                          onToggleSave={(p) => void handleToggleSave(p)}
                          onToggleCompare={handleToggleCompare}
                          onSelect={openPropertyPage}
                          onOpenWebsite={openMicrositePage}
                          onFocusOnMap={(p) => {
                            setHighlightedPropertyId(p.id);
                            setMapFocusTarget({
                              propertyId: p.id,
                              lat: p.lat,
                              lng: p.lng,
                              ts: Date.now(),
                            });
                          }}
                          onHover={setHighlightedPropertyId}
                        />
                      ))
                    )}

                    {hasMoreProps && activeSection !== 'saved' && (
                      <div className="pt-2 pb-1 flex justify-center">
                        <button
                          type="button"
                          disabled={loadingMoreProps}
                          onClick={() => void handleLoadMoreProperties()}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-teal-900 bg-white border border-slate-300 hover:border-teal-700 hover:bg-teal-50 rounded-lg transition-colors disabled:opacity-50"
                        >
                          {loadingMoreProps && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          {loadingMoreProps
                            ? 'Loading next 20...'
                            : `Load More Properties (${properties.length} loaded)`}
                        </button>
                      </div>
                    )}

                    {splitSimilarFeed.items.length > 0 && (
                      <SimilarPropertiesSection
                        feed={splitSimilarFeed}
                        variant="sidebar"
                        title={
                          filteredProperties.length === 0
                            ? 'Closest Matching Alternatives'
                            : 'Similar Based on Filters & Activity'
                        }
                        savedIds={savedIds}
                        compareIds={compareIds}
                        maxCompare={MAX_COMPARE}
                        hasNavigationHistory={recentlyViewedIds.length > 0}
                        onSelectProperty={openPropertyPage}
                        onToggleSave={(p) => void handleToggleSave(p)}
                        onToggleCompare={handleToggleCompare}
                        onFocusOnMap={(p) => {
                          setHighlightedPropertyId(p.id);
                          setMapFocusTarget({
                            propertyId: p.id,
                            lat: p.lat,
                            lng: p.lng,
                            ts: Date.now(),
                          });
                        }}
                        onHoverProperty={setHighlightedPropertyId}
                        onClearNavigationHistory={handleClearNavigationHistory}
                      />
                    )}

                    <PortalDirectoryFooter
                      properties={properties}
                      variant="compact"
                      onOpenCity={openCityHub}
                      onOpenLocality={openLocalityGuide}
                      onOpenCategory={openCategoryHub}
                      onOpenDeveloper={openDeveloperHub}
                      onSelectProperty={openPropertyPage}
                      onOpenInsights={() => handleNavigate('insights')}
                      onOpenArticle={openInsightArticle}
                    />
                  </div>
                </aside>

                {/* Right Map Canvas — locked in viewport, no page scrolling */}
                <div className="relative flex-1 min-w-0 h-[460px] min-h-[420px] lg:h-full lg:min-h-0 lg:overflow-hidden">
                  <PropertyMapView
                    properties={filteredProperties}
                    highlightedPropertyId={highlightedPropertyId}
                    selectedPropertyId={null}
                    jumpTarget={mapJumpTarget}
                    focusTarget={mapFocusTarget}
                    onSelectProperty={openPropertyPage}
                    onHoverProperty={setHighlightedPropertyId}
                    searchAsIMove={searchAsIMove}
                    onSearchAsIMoveChange={setSearchAsIMove}
                    onBoundsPropertiesChange={setMapBoundsIds}
                    className="w-full h-full min-h-[480px]"
                    fullBleed
                  />
                  {filters.query.trim() &&
                    !hybridSearchResult &&
                    cityWithoutQueryProperties.length > filteredProperties.length && (
                      <button
                        type="button"
                        onClick={() => {
                          suppressAutoRecordRef.current = true;
                          setFilters({ ...filters, query: '' });
                          setMapBoundsIds(null);
                        }}
                        className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 text-xs font-semibold text-teal-900 bg-white/95 hover:bg-teal-50 border border-teal-200 rounded-full shadow-md transition-colors whitespace-nowrap"
                      >
                        Show all {cityWithoutQueryProperties.length} {filters.city !== 'all' ? filters.city : ''} properties on map
                      </button>
                    )}
                </div>
              </div>
            )}
          </div>
        </main>
      )}

      {!selectedProperty && compareProperties.length > 0 && activeSection !== 'admin' && (
        <div
          className="sticky bottom-0 z-30 shrink-0 bg-white/95 backdrop-blur-sm border-t border-slate-200 shadow-[0_-4px_20px_-4px_rgba(15,23,42,0.08)]"
          role="region"
          aria-label="Property comparison selection tray"
        >
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-x-auto">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 whitespace-nowrap shrink-0">
                <GitCompareArrows className="w-4 h-4 text-teal-700 shrink-0" />
                <span className="font-mono-nums">
                  {compareProperties.length}/{MAX_COMPARE}
                </span>
                <span className="hidden sm:inline">selected</span>
              </span>

              <div className="flex items-center gap-1.5 min-w-0">
                {compareProperties.map((prop) => (
                  <span
                    key={prop.id}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-800 max-w-[170px] shrink-0"
                  >
                    <span className="truncate">{prop.title}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCompare(prop.id)}
                      aria-label={`Remove ${prop.title} from comparison`}
                      className="w-5 h-5 rounded flex items-center justify-center text-slate-500 hover:text-slate-950 hover:bg-slate-200 shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCompareIds([]);
                  setIsCompareOpen(false);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={compareProperties.length < 2}
                onClick={() => setIsCompareOpen(true)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {compareProperties.length < 2
                  ? 'Select 1 more'
                  : 'Compare Side-by-Side'}
              </button>
            </div>
          </div>
        </div>
      )}

      {!selectedProperty &&
        isExplorerActive &&
        effectiveViewMode === 'grid' &&
        !loadingProps && (
          <button
            type="button"
            onClick={handleToggleFloatingMapView}
            aria-label="Switch to full-screen Map View"
            className={`fixed z-30 inline-flex items-center gap-2 h-11 px-4 text-xs font-semibold rounded-xl shadow-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
              compareProperties.length > 0 ? 'bottom-20' : 'bottom-6'
            } right-24 sm:right-28 bg-slate-950 text-white border border-slate-800 hover:bg-teal-800`}
          >
            <MapIcon className="w-4 h-4 text-teal-400 shrink-0" />
            <span>Map View</span>
          </button>
        )}

      {liveToastNotification && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 sm:right-6 z-40 w-[calc(100vw-2rem)] max-w-sm bg-white border border-teal-700 rounded-xl shadow-lg p-4 flex items-start gap-3 ${
            isExplorerActive && compareProperties.length > 0
              ? 'bottom-36'
              : isExplorerActive
                ? 'bottom-20'
                : 'bottom-16'
          }`}
        >
          <BellRing className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-teal-800 truncate">
              Price Alert Match · {liveToastNotification.alertName}
            </p>
            <p className="font-display text-sm font-semibold text-slate-950 truncate mt-0.5">
              {liveToastNotification.property.title}
            </p>
            <p className="text-xs text-slate-600 truncate mt-0.5 tabular-nums">
              {liveToastNotification.property.locality} ·{' '}
              {getSanitizedPropertyMetrics(liveToastNotification.property).priceDisplay}
            </p>
            <div className="flex items-center gap-3 mt-2.5">
              <button
                type="button"
                onClick={() => handleInspectAlertMatch(liveToastNotification)}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-0.5"
              >
                Inspect Property
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLiveToastNotification(null);
                  setActiveSection('alerts');
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                All Alerts ({unreadNotifications.length})
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setLiveToastNotification(null)}
            className="p-1 rounded text-slate-400 hover:text-slate-700 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isCreateAlertOpen && (
        <PriceAlertModal
          filters={filters}
          properties={properties}
          onSave={handleCreatePriceAlert}
          onClose={() => setIsCreateAlertOpen(false)}
        />
      )}

      {isCompareOpen && compareProperties.length >= 2 && (
        <PropertyComparisonModal
          properties={compareProperties}
          onRemoveProperty={handleRemoveCompare}
          onInspectProperty={openPropertyPage}
          onClose={() => setIsCompareOpen(false)}
        />
      )}

      {qrScannerState?.open && (
        <ReraQrScannerModal
          properties={properties}
          initialReraId={qrScannerState.initialReraId}
          initialCityHint={qrScannerState.initialCityHint}
          onOpenPropertyPage={openPropertyPage}
          onClose={() => setQrScannerState(null)}
        />
      )}

      {activeSection !== 'admin' &&
        activeSection !== 'marketing' &&
        !selectedProperty &&
        !micrositeProperty && (
          <PropertyChatbotWidget
            properties={properties}
            activeCity={filters.city}
            hasBottomTray={isExplorerActive && compareProperties.length > 0}
            defaultOpen={false}
            onApplyFilters={(nextFilters) => {
              setSelectedProperty(null);
              setPropertyInitialFocus(null);
              setFilters(normalizeSearchFilters(nextFilters));
              setMapJumpTarget(null);
              setActiveSection('explore');
            }}
            onSelectProperty={openPropertyPage}
          />
        )}

      {(!isFullViewportExplorer || selectedProperty) && (
        <footer className="border-t border-slate-200 bg-white mt-auto shrink-0">
          <div className="max-w-[1440px] mx-auto px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <span>Sirinava Estates · Building Your Future On Solid Surface</span>
            <span>
              Interactive mapping powered by Google Maps Platform
            </span>
          </div>
        </footer>
      )}
    </div>
  );
};

export default function App() {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <ErrorBoundary>
      <AuthProvider>
        <APIProvider
          apiKey={mapsApiKey}
          libraries={['places', 'marker', 'geometry']}
          language="en"
          region="IN"
        >
          <SirinavaWorkspace />
        </APIProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
