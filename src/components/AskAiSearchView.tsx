import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  GitCompareArrows,
  History,
  Loader2,
  MessageSquarePlus,
  PhoneCall,
  RefreshCw,
  SendHorizontal,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { CURATED_LOCALITY_GUIDES } from '../data/localityGuides';
import { submitInquiry } from '../services/propertyService';
import {
  extractPaymentPlansFromText,
  PropertyRecord,
  sanitizePaymentPlansList,
} from '../types/property';
import { scoreFuzzyQueryAgainstText } from '../utils/fuzzySearch';
import { parseProjectDatabaseQuery } from '../utils/hybridSearch';
import { getSanitizedPropertyMetrics } from '../utils/propertyMetrics';

export interface AskAiPreferences {
  city: string;
  intent: 'both' | 'investment' | 'self_use';
  maxBudget: number | null;
  propertyType: string;
  bhk: string[];
}

export interface AskAiAnswerPoint {
  label: string;
  value: string;
}

export interface AskAiRecommendationItem {
  propertyId: string;
  title: string;
  priceRange: string;
  whyItStandsOut: string;
  details: string;
  povLabel: string;
  povText: string;
}

export interface AskAiStructuredReply {
  greeting: string;
  intro: string;
  answerPoints?: AskAiAnswerPoint[];
  sectionHeading: string;
  recommendations: AskAiRecommendationItem[];
  outro: string;
  followUpPrompts: string[];
}

export interface AskAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  structured?: AskAiStructuredReply;
  createdAtMs: number;
}

export interface AskAiChatSession {
  id: string;
  title: string;
  updatedAtMs: number;
  messages: AskAiMessage[];
  preferences: AskAiPreferences;
}

interface AskAiSearchViewProps {
  properties: PropertyRecord[];
  availableCities: string[];
  initialQuery?: string;
  initialCity?: string;
  compareIds?: string[];
  maxCompare?: number;
  onToggleCompare?: (property: PropertyRecord) => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onBack: () => void;
  onConsumeInitialQuery?: () => void;
}

const ASK_AI_SESSIONS_STORAGE_KEY = 'sirinava_ask_ai_sessions_v1';
const ASK_AI_LEADS_STORAGE_KEY = 'sirinava_ask_ai_advisor_calls_v1';

const DEFAULT_PREFERENCES: AskAiPreferences = {
  city: 'all',
  intent: 'both',
  maxBudget: null,
  propertyType: 'all',
  bhk: [],
};

const STARTER_PROMPTS = [
  'Best projects in Kokapet around ₹1.5 Cr for investment',
  'Compare ₹/sq.ft., rental yield & top schools in Kokapet vs Tellapur',
  'RERA IDs, floor rise charges & 20:80 or No Pre-EMI plans with SBI approval',
  'Ready to move villas or 300+ Sq.Yd plots with 60ft wide road',
];

const BUDGET_CHOICES: Array<{ label: string; value: number | null }> = [
  { label: 'Any Budget', value: null },
  { label: 'Up to ₹1 Cr', value: 10_000_000 },
  { label: 'Up to ₹1.5 Cr', value: 15_000_000 },
  { label: 'Up to ₹2 Cr', value: 20_000_000 },
  { label: 'Up to ₹3 Cr', value: 30_000_000 },
  { label: 'Up to ₹5 Cr', value: 50_000_000 },
];

const BHK_OPTIONS = ['2 BHK', '3 BHK', '4 BHK', '5+ BHK'];

function loadSavedSessions(): AskAiChatSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ASK_AI_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AskAiChatSession[]).slice(0, 15) : [];
  } catch {
    return [];
  }
}

function saveSessionsToStorage(sessions: AskAiChatSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      ASK_AI_SESSIONS_STORAGE_KEY,
      JSON.stringify(sessions.slice(0, 15))
    );
  } catch {
    // Ignore storage quota errors
  }
}

const askAiClientCache = new Map<
  string,
  { expiresAt: number; data: AskAiStructuredReply }
>();

function formatInrCompact(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Price on request';
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  }
  if (amount >= 100_000) {
    return `₹${(amount / 100_000).toFixed(1).replace(/\.?0+$/, '')} L`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function summarizeAssistantReplyForHistory(reply: AskAiStructuredReply): string {
  const pointLines = (reply.answerPoints || [])
    .slice(0, 5)
    .map((pt) => `${pt.label}: ${pt.value}`)
    .join('\n');
  const recLines = reply.recommendations
    .slice(0, 5)
    .map(
      (r, idx) =>
        `${idx + 1}. ${r.title} (${r.priceRange}) — ${r.details}`
    )
    .join('\n');
  return [reply.intro, pointLines, reply.sectionHeading, recLines, reply.outro]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1800);
}

function buildPortalSummary(properties: PropertyRecord[]): string {
  if (properties.length === 0) return '';
  const cityCounts = new Map<string, number>();
  const typeCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = 0;

  for (const p of properties) {
    if (p.city) cityCounts.set(p.city, (cityCounts.get(p.city) || 0) + 1);
    if (p.propertyType) {
      typeCounts.set(p.propertyType, (typeCounts.get(p.propertyType) || 0) + 1);
    }
    if (p.possessionStatus) {
      statusCounts.set(
        p.possessionStatus,
        (statusCounts.get(p.possessionStatus) || 0) + 1
      );
    }
    const m = getSanitizedPropertyMetrics(p);
    if (m.minPrice > 0 && m.minPrice < minPrice) minPrice = m.minPrice;
    if (m.maxPrice > maxPrice) maxPrice = m.maxPrice;
  }

  const cities = Array.from(cityCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([c, n]) => `${c}(${n})`)
    .join(', ');
  const types = Array.from(typeCounts.entries())
    .map(([t, n]) => `${t}(${n})`)
    .join(', ');
  const statuses = Array.from(statusCounts.entries())
    .map(([s, n]) => `${s}(${n})`)
    .join(', ');
  const band =
    Number.isFinite(minPrice) && maxPrice > 0
      ? `${formatInrCompact(minPrice)}–${formatInrCompact(maxPrice)}`
      : '';

  return [
    `Total verified projects: ${properties.length}`,
    cities ? `Cities: ${cities}` : '',
    types ? `Types: ${types}` : '',
    statuses ? `Status: ${statuses}` : '',
    band ? `Overall price span: ${band}` : '',
  ]
    .filter(Boolean)
    .join(' | ')
    .slice(0, 850);
}

function selectCorridorGuides(query: string, prefCity: string): string[] {
  const scored = CURATED_LOCALITY_GUIDES.map((g) => {
    const hay = `${g.locality} ${g.city} ${g.corridorKicker} ${g.marketSnapshot.primaryTypologies} ${g.socialInfrastructure.schools.join(' ')} ${g.connectivityNodes.map((n) => n.hub).join(' ')}`;
    let score = scoreFuzzyQueryAgainstText(query, hay) * 40;
    if (
      prefCity !== 'all' &&
      g.city.toLowerCase() === prefCity.trim().toLowerCase()
    ) {
      score += 12;
    }
    if (g.isFeaturedSeoGuide) score += 2;
    return { g, score };
  });

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 7).map(({ g }) => {
    const schools = g.socialInfrastructure.schools.slice(0, 2).join(', ');
    const hubs = g.connectivityNodes
      .slice(0, 2)
      .map((n) => `${n.hub} (${n.driveTime})`)
      .join(', ');
    return `${g.locality} (${g.city}) | Rate: ${g.marketSnapshot.pricePerSqFtBand} | Ticket: ${g.marketSnapshot.ticketSizeBand} | Yield: ${g.marketSnapshot.rentalYieldRange} | Schools: ${schools} | Connectivity: ${hubs}`.slice(
      0,
      320
    );
  });
}

function scorePropertiesForQuery(
  properties: PropertyRecord[],
  query: string,
  prefs: AskAiPreferences
): Array<{ prop: PropertyRecord; score: number }> {
  const parsed = parseProjectDatabaseQuery(query, properties);
  const queryLower = query.toLowerCase();
  const queryPlans = extractPaymentPlansFromText(query);
  const wantsRent = /\b(rent|rental|lease|monthly\s*rent|tenant)\b/i.test(queryLower);
  const wantsResale = /\b(resale|secondary|ready\s*resale)\b/i.test(queryLower);
  const wantsGroupBuy = /\b(group\s*buy|wholesale|bulk\s*deal|discount)\b/i.test(queryLower);

  const scored = properties.map((prop) => {
    const hay = [
      prop.title,
      prop.developer,
      prop.locality,
      prop.address,
      prop.city,
      prop.propertyType,
      prop.possessionStatus,
      prop.reraId || '',
      prop.listingType || '',
      prop.landExtent || '',
      prop.description || '',
      prop.builderAbout || '',
      prop.aiKnowledge?.customKnowledge || '',
      ...(prop.bhkOptions || []),
      ...(prop.amenities || []),
      ...(prop.approvedBanks || []),
      ...(prop.paymentPlans || []),
      ...(prop.pros || []),
      ...(prop.cons || []),
      ...(prop.specifications || []).map((s) => `${s.category} ${s.details}`),
      ...(prop.faqs || []).map((f) => `${f.question} ${f.answer}`),
      ...(prop.locationHighlights || []).map((h) => `${h.category} ${h.name}`),
      ...(prop.flatConfigs || []).map(
        (c) => `${c.label} ${c.bhk} ${c.facing} ${c.unitSeries || ''}`
      ),
      prop.costSheet?.baseRatePerSqFt || '',
      prop.costSheet?.floorRiseCharge || '',
      prop.costSheet?.gstNotes || '',
    ].join(' ');

    let score = 0;
    const fuzzyQueryScore = scoreFuzzyQueryAgainstText(query, hay);
    score += fuzzyQueryScore * 50;

    for (const loc of parsed.filters.localities || []) {
      if (
        scoreFuzzyQueryAgainstText(loc, `${prop.locality} ${prop.address} ${prop.title}`) >
        0
      ) {
        score += 32;
      }
    }

    const effectiveCity =
      prefs.city !== 'all'
        ? prefs.city
        : parsed.filters.city !== 'all'
          ? parsed.filters.city
          : 'all';
    if (
      effectiveCity !== 'all' &&
      (prop.city || '').trim().toLowerCase() === effectiveCity.trim().toLowerCase()
    ) {
      score += 22;
    }

    const effectiveType =
      prefs.propertyType !== 'all'
        ? prefs.propertyType
        : parsed.filters.propertyType !== 'all'
          ? parsed.filters.propertyType
          : 'all';
    if (effectiveType !== 'all' && prop.propertyType === effectiveType) {
      score += 20;
    }

    if (prefs.bhk.length > 0) {
      const propBhks = (prop.bhkOptions || []).map((b) => b.toLowerCase());
      if (prefs.bhk.some((b) => propBhks.some((pb) => pb.includes(b.toLowerCase())))) {
        score += 14;
      }
    }

    if (queryPlans.length > 0) {
      const propPlans = sanitizePaymentPlansList(prop.paymentPlans);
      if (queryPlans.some((qp) => propPlans.includes(qp))) {
        score += 24;
      }
    }

    if (wantsRent && prop.listingType === 'rental') score += 28;
    if (wantsResale && prop.listingType === 'resale') score += 26;
    if (wantsGroupBuy && prop.isGroupBuyEnabled) score += 24;

    const metrics = getSanitizedPropertyMetrics(prop);
    const maxBudget = prefs.maxBudget || parsed.filters.maxPrice;
    if (maxBudget && metrics.minPrice > 0 && metrics.minPrice <= maxBudget * 1.15) {
      score += 15;
    }

    if (prop.possessionStatus === 'New Launch') score += 3;
    if (prop.possessionStatus === 'Ready to Move') score += 2;
    return { prop, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function buildQuickLocalMatches(
  properties: PropertyRecord[],
  query: string,
  prefs: AskAiPreferences
): PropertyRecord[] {
  const scored = scorePropertiesForQuery(properties, query, prefs);
  const meaningful = scored.filter((item) => item.score >= 8);
  return (meaningful.length > 0 ? meaningful : scored)
    .slice(0, 4)
    .map((item) => item.prop);
}

function selectPrioritizedCatalog(
  properties: PropertyRecord[],
  query: string,
  prefs: AskAiPreferences
) {
  const scored = scorePropertiesForQuery(properties, query, prefs);

  return scored.slice(0, 40).map(({ prop }, idx) => {
    const metrics = getSanitizedPropertyMetrics(prop);
    const completionDates = Array.from(
      new Set((prop.towers || []).map((t) => t.completionDate).filter(Boolean))
    ).join(', ');

    const rentalSource = prop.rentalDetails || prop.costSheet?.rentalDetails;
    const rentalSummary =
      prop.listingType === 'rental' || rentalSource?.monthlyRent
        ? [
            rentalSource?.monthlyRent
              ? `Rent ${formatInrCompact(rentalSource.monthlyRent)}/mo`
              : '',
            rentalSource?.securityDeposit
              ? `Deposit ${formatInrCompact(rentalSource.securityDeposit)}`
              : '',
            rentalSource?.furnishedStatus || '',
            rentalSource?.availableFrom ? `From ${rentalSource.availableFrom}` : '',
          ]
            .filter(Boolean)
            .join(', ')
        : '';

    const includeDeepDossier = idx < 10;
    const cs = prop.costSheet;
    const costSheetSummary = includeDeepDossier && cs
      ? [
          cs.baseRatePerSqFt ? `Base:${cs.baseRatePerSqFt}` : '',
          cs.floorRiseCharge ? `FloorRise:${cs.floorRiseCharge}` : '',
          cs.carParkingFee ? `Parking:${cs.carParkingFee}` : '',
          cs.clubhouseFee ? `Club:${cs.clubhouseFee}` : '',
          cs.gstNotes ? `GST:${cs.gstNotes}` : '',
          cs.stampDutyNotes ? `Reg:${cs.stampDutyNotes}` : '',
          (cs.paymentSchedule || []).length > 0
            ? `Milestones:${cs.paymentSchedule
                .slice(0, 3)
                .map((m) => `${m.milestone}(${m.percentage})`)
                .join(';')}`
            : '',
        ]
          .filter(Boolean)
          .join(' | ')
          .slice(0, 280)
      : '';

    const specsSummary = includeDeepDossier
      ? (prop.specifications || [])
          .slice(0, 4)
          .map((s) => `${s.category}:${s.details}`)
          .join('; ')
          .slice(0, 200)
      : '';

    const prosConsSummary = includeDeepDossier
      ? [
          prop.pros && prop.pros.length > 0
            ? `Pros:${prop.pros.slice(0, 2).join('; ')}`
            : '',
          prop.cons && prop.cons.length > 0
            ? `Cons:${prop.cons.slice(0, 2).join('; ')}`
            : '',
        ]
          .filter(Boolean)
          .join(' | ')
          .slice(0, 220)
      : '';

    const faqsSummary = includeDeepDossier
      ? (prop.faqs || [])
          .slice(0, 2)
          .map((f) => `Q:${f.question} A:${f.answer}`)
          .join(' | ')
          .slice(0, 260)
      : '';

    const builderSummary = includeDeepDossier
      ? [
          prop.builderExperienceYears ? `${prop.builderExperienceYears}yrs exp` : '',
          prop.builderAbout || '',
        ]
          .filter(Boolean)
          .join(' — ')
          .slice(0, 160)
      : '';

    return {
      id: prop.id,
      title: prop.title,
      developer: prop.developer,
      city: prop.city,
      locality: prop.locality,
      propertyType: prop.propertyType,
      possessionStatus: prop.possessionStatus,
      completionDate: completionDates,
      reraId: prop.reraId || '',
      listingType: prop.listingType || prop.costSheet?.listingType || 'new_development',
      minPrice: metrics.minPrice,
      maxPrice: metrics.maxPrice,
      priceDisplay: metrics.priceDisplay,
      minAreaSqFt: metrics.minAreaSqFt,
      maxAreaSqFt: metrics.maxAreaSqFt,
      totalUnits: prop.totalUnits || 0,
      totalTowers: prop.totalTowers || (prop.towers ? prop.towers.length : 0),
      landExtent: prop.landExtent || '',
      roadWidthsFt: (prop.roadWidthsFt || []).slice(0, 4),
      hasClubhouse: Boolean(prop.hasClubhouse),
      isGroupBuyEnabled: Boolean(prop.isGroupBuyEnabled),
      groupBuyMaxSavings: prop.groupBuyMaxSavings || '',
      bhkOptions: prop.bhkOptions || [],
      paymentPlans: sanitizePaymentPlansList(prop.paymentPlans),
      amenities: (prop.amenities || []).slice(0, 8),
      approvedBanks: (prop.approvedBanks || []).slice(0, 8),
      description: includeDeepDossier ? (prop.description || '').slice(0, 160) : '',
      costSheetSummary,
      specsSummary,
      prosConsSummary,
      faqsSummary,
      builderSummary,
      rentalSummary,
      highlights: (prop.locationHighlights || []).slice(0, 5),
      configs: (prop.flatConfigs || []).slice(0, 5).map((c) => ({
        label: c.label,
        bhk: c.bhk,
        areaSqFt: c.superBuiltUpSqFt || c.carpetAreaSqFt || 0,
        price: c.allInclusivePrice || c.basePrice || 0,
        facing: c.facing || '',
        plotSizeSqYards: c.plotSizeSqYards || 0,
      })),
    };
  });
}

export const AskAiSearchView: React.FC<AskAiSearchViewProps> = ({
  properties,
  availableCities,
  initialQuery = '',
  initialCity = 'all',
  compareIds = [],
  maxCompare = 4,
  onToggleCompare,
  onSelectProperty,
  onBack,
  onConsumeInitialQuery,
}) => {
  const { user, profile, signInWithGoogle } = useAuth();
  const [sessions, setSessions] = useState<AskAiChatSession[]>(() => loadSavedSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => `ask-${Date.now()}`);
  const [messages, setMessages] = useState<AskAiMessage[]>([]);
  const [preferences, setPreferences] = useState<AskAiPreferences>({
    ...DEFAULT_PREFERENCES,
    city: initialCity || 'all',
  });
  const [draftQuery, setDraftQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [quickMatches, setQuickMatches] = useState<PropertyRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuery, setLastFailedQuery] = useState<string | null>(null);

  const [showHistoryMenu, setShowHistoryMenu] = useState(false);
  const [showPrefsMenu, setShowPrefsMenu] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Advisor Free Call Scheduling Modal
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [advisorName, setAdvisorName] = useState('');
  const [advisorPhone, setAdvisorPhone] = useState('');
  const [advisorSlot, setAdvisorSlot] = useState('Today, within 30 minutes');
  const [advisorProjectId, setAdvisorProjectId] = useState('');
  const [advisorNotes, setAdvisorNotes] = useState('');
  const [schedulingCall, setSchedulingCall] = useState(false);
  const [scheduleSuccess, setScheduleSuccess] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const headerMenusRef = useRef<HTMLDivElement | null>(null);
  const initialQueryTriggeredRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const portalSummary = useMemo(
    () => buildPortalSummary(properties),
    [properties]
  );

  const propertyById = useMemo(
    () => new Map(properties.map((p) => [p.id, p])),
    [properties]
  );

  const displayName = useMemo(() => {
    const raw = profile?.displayName || user?.displayName || '';
    return raw.trim();
  }, [profile?.displayName, user?.displayName]);

  useEffect(() => {
    if (displayName && !advisorName) {
      setAdvisorName(displayName);
    }
  }, [displayName, advisorName]);

  const activePrefsCount = useMemo(() => {
    let count = 0;
    if (preferences.city !== 'all') count += 1;
    if (preferences.intent !== 'both') count += 1;
    if (preferences.maxBudget !== null) count += 1;
    if (preferences.propertyType !== 'all') count += 1;
    if (preferences.bhk.length > 0) count += 1;
    return count;
  }, [preferences]);

  const latestRecommendedIds = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const recs = messages[i]?.structured?.recommendations;
      if (recs && recs.length > 0) {
        return recs.map((r) => r.propertyId);
      }
    }
    return [];
  }, [messages]);

  useEffect(() => {
    if (!showHistoryMenu && !showPrefsMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        headerMenusRef.current &&
        !headerMenusRef.current.contains(e.target as Node)
      ) {
        setShowHistoryMenu(false);
        setShowPrefsMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowHistoryMenu(false);
        setShowPrefsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showHistoryMenu, showPrefsMenu]);

  const persistSession = useCallback(
    (nextMessages: AskAiMessage[], nextPrefs: AskAiPreferences) => {
      if (nextMessages.length === 0) return;
      const firstUserMsg = nextMessages.find((m) => m.role === 'user')?.text || 'Ask AI Search';
      const nextSession: AskAiChatSession = {
        id: activeSessionId,
        title: firstUserMsg.slice(0, 72),
        updatedAtMs: Date.now(),
        messages: nextMessages.slice(-20),
        preferences: nextPrefs,
      };
      setSessions((prev) => {
        const updated = [nextSession, ...prev.filter((s) => s.id !== activeSessionId)].slice(
          0,
          15
        );
        saveSessionsToStorage(updated);
        return updated;
      });
    },
    [activeSessionId]
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    bottomAnchorRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, []);

  const handleScrollCheck = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 140);
  }, []);

  useEffect(() => {
    handleScrollCheck();
  }, [messages, loading, handleScrollCheck]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const sendAskAiQuery = useCallback(
    async (rawText: string, overridePrefs?: AskAiPreferences) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      if (properties.length === 0) {
        setError('Property listings are still loading or empty. Please wait a moment and retry.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const prefsToUse = overridePrefs || preferences;
      const userMsg: AskAiMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: cleaned,
        createdAtMs: Date.now(),
      };

      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.role,
        text:
          m.role === 'assistant' && m.structured
            ? summarizeAssistantReplyForHistory(m.structured)
            : m.text,
      }));

      const nextMessagesWithUser = [...messages, userMsg];
      const instantMatches = buildQuickLocalMatches(properties, cleaned, prefsToUse);

      setMessages(nextMessagesWithUser);
      setDraftQuery('');
      setError(null);
      setLastFailedQuery(null);
      setQuickMatches(instantMatches);
      setLoading(true);

      window.setTimeout(() => scrollToBottom('smooth'), 30);

      const cacheKey = `${cleaned.toLowerCase()}::${displayName.toLowerCase()}::${JSON.stringify(
        prefsToUse
      )}::${historyPayload.map((h) => h.text.slice(0, 60)).join('|')}::${properties.length}`;

      const cached = askAiClientCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        const assistantMsg: AskAiMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: summarizeAssistantReplyForHistory(cached.data),
          structured: cached.data,
          createdAtMs: Date.now(),
        };
        const completedMessages = [...nextMessagesWithUser, assistantMsg];
        setMessages(completedMessages);
        persistSession(completedMessages, prefsToUse);
        setQuickMatches([]);
        setLoading(false);
        window.setTimeout(() => scrollToBottom('smooth'), 30);
        return;
      }

      try {
        const catalog = selectPrioritizedCatalog(properties, cleaned, prefsToUse);
        const corridorGuides = selectCorridorGuides(cleaned, prefsToUse.city);
        const resp = await fetch('/api/ask-ai-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query: cleaned,
            history: historyPayload,
            userName: displayName,
            portalSummary,
            corridorGuides,
            preferences: {
              city: prefsToUse.city,
              intent:
                prefsToUse.intent === 'investment'
                  ? 'Investment'
                  : prefsToUse.intent === 'self_use'
                    ? 'Home Buyer (Self-Use)'
                    : undefined,
              maxBudget: prefsToUse.maxBudget,
              propertyType: prefsToUse.propertyType,
              bhk: prefsToUse.bhk,
            },
            catalog,
          }),
        });

        let payload: { data?: AskAiStructuredReply; error?: string } = {};
        try {
          payload = (await resp.json()) as { data?: AskAiStructuredReply; error?: string };
        } catch {
          payload = {};
        }

        if (!resp.ok || !payload.data) {
          throw new Error(
            payload.error || `Ask AI could not complete this search (${resp.status}).`
          );
        }

        if (askAiClientCache.size >= 60) {
          const oldest = askAiClientCache.keys().next().value;
          if (oldest) askAiClientCache.delete(oldest);
        }
        askAiClientCache.set(cacheKey, {
          expiresAt: Date.now() + 90_000,
          data: payload.data,
        });

        const assistantMsg: AskAiMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: summarizeAssistantReplyForHistory(payload.data),
          structured: payload.data,
          createdAtMs: Date.now(),
        };

        const completedMessages = [...nextMessagesWithUser, assistantMsg];
        setMessages(completedMessages);
        persistSession(completedMessages, prefsToUse);
        window.setTimeout(() => scrollToBottom('smooth'), 40);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setLastFailedQuery(cleaned);
        setError(
          err instanceof Error ? err.message : 'Unable to reach Ask AI right now.'
        );
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
          setQuickMatches([]);
        }
      }
    },
    [
      properties,
      preferences,
      messages,
      displayName,
      portalSummary,
      persistSession,
      scrollToBottom,
    ]
  );

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (
      trimmed &&
      properties.length > 0 &&
      initialQueryTriggeredRef.current !== trimmed
    ) {
      initialQueryTriggeredRef.current = trimmed;
      void sendAskAiQuery(trimmed);
      onConsumeInitialQuery?.();
    }
  }, [initialQuery, properties.length, sendAskAiQuery, onConsumeInitialQuery]);

  const handleStartNewChat = () => {
    abortControllerRef.current?.abort();
    setLoading(false);
    setQuickMatches([]);
    setActiveSessionId(`ask-${Date.now()}`);
    setMessages([]);
    setError(null);
    setLastFailedQuery(null);
    setShowHistoryMenu(false);
    inputRef.current?.focus();
  };

  const handleLoadSession = (session: AskAiChatSession) => {
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setPreferences(session.preferences || DEFAULT_PREFERENCES);
    setError(null);
    setLastFailedQuery(null);
    setShowHistoryMenu(false);
    window.setTimeout(() => scrollToBottom('auto'), 40);
  };

  const handleDeleteSession = (sessionId: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      saveSessionsToStorage(next);
      return next;
    });
    if (sessionId === activeSessionId) {
      handleStartNewChat();
    }
  };

  const handleOpenScheduleModal = () => {
    const defaultPropId =
      latestRecommendedIds[0] || properties[0]?.id || '';
    const lastUserQuery = [...messages].reverse().find((m) => m.role === 'user')?.text || '';
    setAdvisorProjectId(defaultPropId);
    setAdvisorNotes(
      lastUserQuery
        ? `Ask AI query: "${lastUserQuery}" · Callback slot: ${advisorSlot}`
        : `Free advisory call request · Preferred slot: ${advisorSlot}`
    );
    setScheduleSuccess(null);
    setScheduleError(null);
    setShowScheduleModal(true);
  };

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = advisorName.trim();
    const digits = advisorPhone.replace(/\D/g, '');
    if (trimmedName.length < 2) {
      setScheduleError('Please enter your full name.');
      return;
    }
    if (digits.length < 10) {
      setScheduleError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setSchedulingCall(true);
    setScheduleError(null);

    const targetProp =
      propertyById.get(advisorProjectId) || properties[0] || null;
    const summaryText = `Advisor Call Request (${advisorSlot})${
      advisorNotes.trim() ? ` — ${advisorNotes.trim()}` : ''
    }`;

    try {
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem(ASK_AI_LEADS_STORAGE_KEY);
        const existing: unknown[] = raw ? (JSON.parse(raw) as unknown[]) : [];
        existing.unshift({
          id: `call-${Date.now()}`,
          name: trimmedName,
          phone: digits,
          slot: advisorSlot,
          propertyId: targetProp?.id || null,
          notes: summaryText,
          createdAt: new Date().toISOString(),
        });
        window.localStorage.setItem(
          ASK_AI_LEADS_STORAGE_KEY,
          JSON.stringify(existing.slice(0, 20))
        );
      }

      if (user?.uid && user.emailVerified && targetProp) {
        await submitInquiry({
          propertyId: targetProp.id,
          propertyTitle: targetProp.title,
          userId: user.uid,
          userName: trimmedName,
          userEmail: user.email || 'callback@sirinava.in',
          phone: digits,
          preferredConfig:
            preferences.bhk.length > 0 ? preferences.bhk.join(', ') : undefined,
          message: summaryText,
        });
      }

      setScheduleSuccess(
        `Free advisor callback scheduled for ${trimmedName} (${advisorSlot}).`
      );
    } catch (err) {
      setScheduleError(
        err instanceof Error ? err.message : 'Unable to save callback request.'
      );
    } finally {
      setSchedulingCall(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[45] flex flex-col bg-[#F7F8FA] text-slate-900">
      {/* Top Header Bar */}
      <header className="bg-white border-b border-slate-200/90 shrink-0 z-30">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-[68px] flex items-center justify-between gap-4 relative">
          {/* Left: Back Navigation */}
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 -ml-2 rounded-lg text-sm font-semibold text-teal-700 hover:text-teal-900 hover:bg-teal-50/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back</span>
          </button>

          {/* Center: Ask AI Title + Advisor Callback CTA */}
          <div className="flex flex-col items-center justify-center min-w-0 text-center">
            <div className="inline-flex items-center gap-1.5">
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-950">
                Ask AI
              </h1>
              <Sparkles className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
            </div>
            <p className="text-xs sm:text-[13px] text-slate-600 truncate max-w-full">
              <span className="font-medium text-slate-700">Talk to an advisor:</span>{' '}
              <button
                type="button"
                onClick={handleOpenScheduleModal}
                className="underline font-semibold text-teal-700 hover:text-teal-900 cursor-pointer transition-colors"
              >
                Schedule a free call
              </button>
            </p>
          </div>

          {/* Right: History & Preferences Controls */}
          <div ref={headerMenusRef} className="flex items-center gap-1.5 shrink-0 relative">
            <button
              type="button"
              onClick={() => {
                setShowHistoryMenu((v) => !v);
                setShowPrefsMenu(false);
              }}
              aria-expanded={showHistoryMenu}
              aria-label="Conversation history"
              title="Conversation history & new chat"
              className={`w-10 h-10 rounded-xl inline-flex items-center justify-center border transition-colors cursor-pointer ${
                showHistoryMenu
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-transparent hover:border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-950'
              }`}
            >
              <History className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPrefsMenu((v) => !v);
                setShowHistoryMenu(false);
              }}
              aria-expanded={showPrefsMenu}
              aria-label="Search preferences"
              title="Search preferences (City, Buyer Goal, Budget)"
              className={`relative w-10 h-10 rounded-xl inline-flex items-center justify-center border transition-colors cursor-pointer ${
                showPrefsMenu || activePrefsCount > 0
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-transparent hover:border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-950'
              }`}
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" />
              {activePrefsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                  {activePrefsCount}
                </span>
              )}
            </button>

            {/* Conversation History Popover */}
            {showHistoryMenu && (
              <div
                role="dialog"
                aria-label="Ask AI Conversation History"
                className="absolute right-0 top-12 w-[320px] sm:w-[360px] bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden z-40"
              >
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-slate-950">
                    Search Sessions
                  </span>
                  <button
                    type="button"
                    onClick={handleStartNewChat}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white transition-colors cursor-pointer"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    New Chat
                  </button>
                </div>

                {sessions.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <History className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-medium text-slate-700">
                      No saved Ask AI conversations yet
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Your searches and follow-ups appear here automatically.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                    {sessions.map((session) => {
                      const isActive = session.id === activeSessionId;
                      return (
                        <li
                          key={session.id}
                          className={`flex items-center gap-1 transition-colors ${
                            isActive ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadSession(session)}
                            className="flex-1 min-w-0 px-4 py-3 text-left cursor-pointer"
                          >
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {session.title}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                              {Math.ceil(session.messages.length / 2)}{' '}
                              {Math.ceil(session.messages.length / 2) === 1
                                ? 'turn'
                                : 'turns'}{' '}
                              ·{' '}
                              {new Date(session.updatedAtMs).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                              })}
                            </p>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete session ${session.title}`}
                            onClick={() => handleDeleteSession(session.id)}
                            className="p-2 mr-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Search Preferences Popover */}
            {showPrefsMenu && (
              <div
                role="dialog"
                aria-label="Ask AI Search Preferences"
                className="absolute right-0 top-12 w-[320px] sm:w-[370px] bg-white border border-slate-200 rounded-2xl shadow-xl p-4 space-y-4 z-40"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <span className="font-display text-sm font-semibold text-slate-950">
                    Search Preferences
                  </span>
                  {activePrefsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreferences(DEFAULT_PREFERENCES)}
                      className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {/* Buyer Goal */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">
                    Goal
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                    {[
                      { id: 'both', label: 'Balanced' },
                      { id: 'investment', label: 'Investment' },
                      { id: 'self_use', label: 'Home Buyer' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setPreferences((p) => ({
                            ...p,
                            intent: opt.id as AskAiPreferences['intent'],
                          }))
                        }
                        className={`px-2 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                          preferences.intent === opt.id
                            ? 'bg-white text-teal-900 font-semibold shadow-2xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* City */}
                {availableCities.length > 0 && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="ask-ai-city-pref"
                      className="block text-xs font-medium text-slate-600"
                    >
                      City
                    </label>
                    <select
                      id="ask-ai-city-pref"
                      value={preferences.city}
                      onChange={(e) =>
                        setPreferences((p) => ({ ...p, city: e.target.value }))
                      }
                      className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700 cursor-pointer"
                    >
                      <option value="all">All Cities</option>
                      {availableCities.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Max Budget */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">
                    Budget Ceiling
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {BUDGET_CHOICES.map((b) => {
                      const active = preferences.maxBudget === b.value;
                      return (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() =>
                            setPreferences((p) => ({ ...p, maxBudget: b.value }))
                          }
                          className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {b.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Property Type & BHK */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">
                    Property Type &amp; BHK
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {['all', 'Apartment', 'Villa', 'Penthouse', 'Plot'].map((t) => {
                      const active = preferences.propertyType === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() =>
                            setPreferences((p) => ({ ...p, propertyType: t }))
                          }
                          className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {t === 'all' ? 'Any Type' : t}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {BHK_OPTIONS.map((bhk) => {
                      const active = preferences.bhk.includes(bhk);
                      return (
                        <button
                          key={bhk}
                          type="button"
                          onClick={() =>
                            setPreferences((p) => ({
                              ...p,
                              bhk: active
                                ? p.bhk.filter((item) => item !== bhk)
                                : [...p.bhk, bhk],
                            }))
                          }
                          className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {bhk}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Scrollable Conversational Workspace */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScrollCheck}
        className="relative flex-1 overflow-y-auto px-4 sm:px-6 py-6"
      >
        <div className="max-w-[960px] mx-auto space-y-5 pb-12">
          {messages.length === 0 && !loading && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs space-y-5">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-teal-800">
                  <Sparkles className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    {displayName
                      ? `Hey ${displayName.split(/\s+/)[0]}!`
                      : 'Hey there!'}
                  </span>
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 tracking-tight [text-wrap:balance]">
                  Ask anything about projects, cost sheets, RERA, banks, or corridors
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                  Search everything in the Sirinava portal — verified prices, floor-rise &amp; payment plans, RERA IDs, approved banks, locality ₹/sq.ft. benchmarks, rentals, resale, and tailored shortlists.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendAskAiQuery(prompt)}
                    className="group text-left p-4 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-teal-50/60 hover:border-teal-700 transition-colors cursor-pointer flex items-start justify-between gap-3"
                  >
                    <span className="text-[13px] font-medium text-slate-800 group-hover:text-teal-950 leading-snug">
                      {prompt}
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 shrink-0 mt-0.5 transition-colors" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[75%] bg-teal-700 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm font-medium leading-relaxed shadow-2xs">
                    {msg.text}
                  </div>
                </div>
              );
            }

            const structured = msg.structured;
            if (!structured) {
              return (
                <div
                  key={msg.id}
                  className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs text-[15px] text-slate-800 whitespace-pre-line leading-relaxed"
                >
                  {msg.text}
                </div>
              );
            }

            return (
              <article
                key={msg.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-2xs space-y-5"
              >
                {structured.greeting && (
                  <p className="text-[15px] font-medium text-slate-900 inline-flex items-center gap-1.5">
                    <span>{structured.greeting}</span>
                    <Sparkles className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                  </p>
                )}

                <p className="text-[15px] text-slate-800 leading-relaxed">
                  {structured.intro}
                </p>

                {structured.answerPoints && structured.answerPoints.length > 0 && (
                  <ul className="list-[circle] pl-6 space-y-2 text-[14.5px] text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 sm:p-5">
                    {structured.answerPoints.map((pt, idx) => (
                      <li key={`${pt.label}-${idx}`}>
                        <strong className="font-semibold text-slate-950">
                          {pt.label}:
                        </strong>{' '}
                        {pt.value}
                      </li>
                    ))}
                  </ul>
                )}

                {structured.sectionHeading && (
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-950 tracking-tight pt-1">
                    {structured.sectionHeading}
                  </h2>
                )}

                {structured.recommendations.length > 0 && (
                  <ol className="space-y-5">
                    {structured.recommendations.map((rec, index) => {
                      const matchedProp = propertyById.get(rec.propertyId);
                      const isCompared = matchedProp
                        ? compareIds.includes(matchedProp.id)
                        : false;
                      const compareDisabled =
                        compareIds.length >= maxCompare && !isCompared;

                      return (
                        <li key={rec.propertyId} className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {matchedProp ? (
                              <button
                                type="button"
                                onClick={() => onSelectProperty(matchedProp)}
                                className="group font-display text-base font-bold text-slate-950 hover:text-teal-800 inline-flex items-center gap-1.5 text-left transition-colors cursor-pointer"
                              >
                                <span className="tabular-nums">{index + 1}.</span>
                                <span className="underline decoration-slate-300 group-hover:decoration-teal-700 underline-offset-4">
                                  {rec.title}
                                </span>
                                <ArrowUpRight className="w-4 h-4 text-teal-700 opacity-75 group-hover:opacity-100 shrink-0 transition-opacity" />
                              </button>
                            ) : (
                              <h3 className="font-display text-base font-bold text-slate-950">
                                <span className="tabular-nums">{index + 1}.</span> {rec.title}
                              </h3>
                            )}

                            {matchedProp && (
                              <div className="flex items-center gap-2 shrink-0">
                                {onToggleCompare && (
                                  <button
                                    type="button"
                                    disabled={compareDisabled}
                                    onClick={() => onToggleCompare(matchedProp)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                      isCompared
                                        ? 'bg-teal-700 border-teal-700 text-white'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-900'
                                    }`}
                                  >
                                    <GitCompareArrows className="w-3 h-3" />
                                    {isCompared ? 'Compared' : 'Compare'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onSelectProperty(matchedProp)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 transition-colors cursor-pointer"
                                >
                                  View Project
                                </button>
                              </div>
                            )}
                          </div>

                          <ul className="list-[circle] pl-7 space-y-1.5 text-[14.5px] text-slate-800 leading-relaxed">
                            <li>
                              <strong className="font-semibold text-slate-950">
                                Price Range:
                              </strong>{' '}
                              <span className="tabular-nums">{rec.priceRange}</span>
                            </li>
                            <li>
                              <strong className="font-semibold text-slate-950">
                                Why it stands out:
                              </strong>{' '}
                              {rec.whyItStandsOut}
                            </li>
                            <li>
                              <strong className="font-semibold text-slate-950">
                                Details:
                              </strong>{' '}
                              {rec.details}
                            </li>
                            <li>
                              <strong className="font-semibold text-slate-950">
                                {rec.povLabel}:
                              </strong>{' '}
                              {rec.povText}
                            </li>
                          </ul>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {structured.outro && (
                  <p className="text-sm text-slate-600 leading-relaxed pt-3 border-t border-slate-100">
                    {structured.outro}
                  </p>
                )}

                {structured.followUpPrompts.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-500 mr-0.5">
                      Ask next:
                    </span>
                    {structured.followUpPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={loading}
                        onClick={() => void sendAskAiQuery(prompt)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-teal-50 hover:border-teal-700 text-xs font-medium text-slate-700 hover:text-teal-900 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}

          {loading && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 shadow-2xs space-y-4">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-teal-800">
                <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                <span>
                  {quickMatches.length > 0
                    ? `Matched ${quickMatches.length} portal ${quickMatches.length === 1 ? 'project' : 'projects'} instantly — summarizing details...`
                    : 'Searching verified portal data...'}
                </span>
              </div>

              {quickMatches.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {quickMatches.map((prop) => {
                    const m = getSanitizedPropertyMetrics(prop);
                    return (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() => onSelectProperty(prop)}
                        className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/60 hover:border-teal-700 hover:bg-teal-50/50 text-left transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-950 group-hover:text-teal-900 truncate">
                            {prop.title}
                          </p>
                          <p className="text-[11px] text-slate-600 truncate mt-0.5">
                            {prop.locality}, {prop.city} · {m.priceDisplay || formatInrCompact(m.minPrice)}
                          </p>
                        </div>
                        <ArrowUpRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2 pt-0.5 animate-pulse">
                <div className="h-3 bg-slate-100 rounded w-3/4" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <p className="text-xs sm:text-sm text-red-900 break-words">{error}</p>
              </div>
              {lastFailedQuery && (
                <button
                  type="button"
                  onClick={() => void sendAskAiQuery(lastFailedQuery)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-200 hover:bg-red-100 text-xs font-semibold text-red-900 transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              )}
            </div>
          )}

          <div ref={bottomAnchorRef} />
        </div>
      </div>

      {/* Floating Scroll-to-Bottom Button */}
      {showScrollBottom && (
        <div className="relative z-20 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            aria-label="Scroll to latest message"
            className="pointer-events-auto -mt-14 mb-2 w-10 h-10 rounded-full bg-white border border-slate-200 shadow-md hover:bg-slate-50 hover:border-teal-700 text-slate-700 hover:text-teal-800 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Bottom Sticky Composer */}
      <footer className="bg-white border-t border-slate-200/90 px-4 sm:px-6 pt-3 pb-2.5 shrink-0 z-20">
        <div className="max-w-[960px] mx-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendAskAiQuery(draftQuery);
            }}
            className="flex items-center gap-2.5"
          >
            <div className="flex-1 flex items-center h-12 rounded-xl border border-slate-300 bg-white focus-within:border-teal-700 focus-within:ring-2 focus-within:ring-teal-700/10 px-4 transition-all">
              <input
                ref={inputRef}
                type="text"
                value={draftQuery}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                autoComplete="off"
                onChange={(e) => setDraftQuery(e.target.value)}
                placeholder="Ask anything"
                aria-label="Ask AI about properties"
                className="w-full h-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!draftQuery.trim()}
              aria-label="Send query"
              className="w-11 h-11 rounded-xl inline-flex items-center justify-center text-teal-700 hover:text-white hover:bg-teal-700 disabled:text-slate-300 disabled:hover:bg-transparent transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <SendHorizontal className="w-5 h-5" />
              )}
            </button>
          </form>
          <p className="text-[11.5px] text-slate-500 text-center mt-1.5">
            AI can make mistakes. Please double-check.
          </p>
        </div>
      </footer>

      {/* Schedule Free Advisor Call Modal */}
      {showScheduleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Schedule a free call with an advisor"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-teal-700 shrink-0" />
                <h2 className="font-display text-base font-bold text-slate-950">
                  Schedule a Free Advisor Call
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                aria-label="Close callback scheduler"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {scheduleSuccess ? (
              <div className="p-6 text-center space-y-4">
                <CheckCircle2 className="w-10 h-10 text-teal-700 mx-auto" />
                <div className="space-y-1">
                  <p className="font-display text-base font-semibold text-slate-950">
                    Call Request Confirmed
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {scheduleSuccess}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="px-5 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white transition-colors cursor-pointer"
                >
                  Back to Ask AI
                </button>
              </div>
            ) : (
              <form onSubmit={handleScheduleSubmit} className="p-5 space-y-3.5">
                {!user && (
                  <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 flex items-center justify-between gap-2 text-xs">
                    <span className="text-teal-900">
                      Sign in with Google to sync callbacks to your profile.
                    </span>
                    <button
                      type="button"
                      onClick={() => void signInWithGoogle()}
                      className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Sign In
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={advisorName}
                    onChange={(e) => setAdvisorName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={advisorPhone}
                    onChange={(e) => setAdvisorPhone(e.target.value)}
                    placeholder="e.g. 98480 12345"
                    className="w-full h-10 px-3 text-sm font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Time Slot
                  </label>
                  <div className="relative">
                    <CalendarClock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={advisorSlot}
                      onChange={(e) => setAdvisorSlot(e.target.value)}
                      className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700 cursor-pointer"
                    >
                      <option value="Today, within 30 minutes">
                        Today, within 30 minutes
                      </option>
                      <option value="Today, 4:00 PM – 7:00 PM">
                        Today, 4:00 PM – 7:00 PM
                      </option>
                      <option value="Tomorrow, 10:00 AM – 1:00 PM">
                        Tomorrow, 10:00 AM – 1:00 PM
                      </option>
                      <option value="Weekend Site Visit Planning">
                        Weekend Site Visit Planning
                      </option>
                    </select>
                  </div>
                </div>

                {properties.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Primary Project of Interest
                    </label>
                    <select
                      value={advisorProjectId}
                      onChange={(e) => setAdvisorProjectId(e.target.value)}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700 cursor-pointer"
                    >
                      {properties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.locality})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Requirements / Notes
                  </label>
                  <textarea
                    rows={2}
                    value={advisorNotes}
                    onChange={(e) => setAdvisorNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700 resize-none"
                  />
                </div>

                {scheduleError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {scheduleError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowScheduleModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={schedulingCall}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 rounded-lg transition-colors cursor-pointer"
                  >
                    {schedulingCall && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Confirm Callback
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
