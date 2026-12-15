import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import divyaAvatar from '../assets/images/chatbot_advisor_divya_1795971938998.jpg';
import { useAuth } from '../contexts/AuthContext';
import { submitInquiry } from '../services/propertyService';
import {
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PropertyRecord,
  PropertyType,
  SearchFilterState,
  sanitizePaymentPlansList,
} from '../types/property';
import { ALL_PROPERTIES_FILTERS, filterAndSortProperties } from '../utils/propertyFilters';
import {
  buildMultiProjectWhatsAppUrl,
  formatPropertyPossessionMonthYear,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';

interface PropertyChatbotWidgetProps {
  properties: PropertyRecord[];
  activeCity: string;
  hasBottomTray?: boolean;
  defaultOpen?: boolean;
  onApplyFilters: (nextFilters: SearchFilterState) => void;
  onSelectProperty: (property: PropertyRecord) => void;
}

type ChatStep =
  | 'intent'
  | 'propertyType'
  | 'locality'
  | 'budget'
  | 'paymentPlan'
  | 'matches'
  | 'leadForm'
  | 'completed';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
}

interface BudgetOption {
  label: string;
  minPrice: number | null;
  maxPrice: number | null;
}

const BUDGET_OPTIONS: BudgetOption[] = [
  { label: 'Under ₹1 Cr', minPrice: null, maxPrice: 10_000_000 },
  { label: '₹1 - 2 Cr', minPrice: 10_000_000, maxPrice: 20_000_000 },
  { label: '₹2 - 3 Cr', minPrice: 20_000_000, maxPrice: 30_000_000 },
  { label: '₹3 - 5 Cr', minPrice: 30_000_000, maxPrice: 50_000_000 },
  { label: '₹5 Cr+', minPrice: 50_000_000, maxPrice: null },
  { label: 'Not sure yet', minPrice: null, maxPrice: null },
];

const PROPERTY_TYPE_CHOICES: Array<{
  label: string;
  emoji: string;
  value: PropertyType;
}> = [
  { label: 'Apartments', emoji: '🏢', value: 'Apartment' },
  { label: 'Villas', emoji: '🏡', value: 'Villa' },
  { label: 'Plots', emoji: '📐', value: 'Plot' },
];

const STEP_NUMBER_MAP: Record<ChatStep, number | null> = {
  intent: null,
  propertyType: 1,
  locality: 2,
  budget: 3,
  paymentPlan: 4,
  matches: null,
  leadForm: null,
  completed: null,
};

const TOTAL_STEPS = 4;
const CHAT_LEADS_STORAGE_KEY = 'sirinava_chatbot_callback_leads_v1';

export const PropertyChatbotWidget: React.FC<PropertyChatbotWidgetProps> = ({
  properties,
  activeCity,
  hasBottomTray = false,
  defaultOpen = false,
  onApplyFilters,
  onSelectProperty,
}) => {
  const { user, profile } = useAuth();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [step, setStep] = useState<ChatStep>('intent');
  const [intent, setIntent] = useState<'buy' | 'invest' | null>(null);
  const [selectedCity, setSelectedCity] = useState<string>('Hyderabad');
  const [propertyType, setPropertyType] = useState<PropertyType | 'all'>('all');
  const [locality, setLocality] = useState<string>('Any');
  const [budget, setBudget] = useState<BudgetOption | null>(null);
  const [selectedPaymentPlan, setSelectedPaymentPlan] = useState<
    PaymentPlanOption | 'any' | null
  >(null);
  const [showOtherLocalities, setShowOtherLocalities] = useState(false);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [selectionWarning, setSelectionWarning] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const resolvedBrowseCity = useMemo(() => {
    if (activeCity && activeCity !== 'all') return activeCity;
    const hyderabad = properties.find(
      (p) => (p.city || '').trim().toLowerCase() === 'hyderabad'
    );
    if (hyderabad) return hyderabad.city;
    return properties[0]?.city || 'Hyderabad';
  }, [activeCity, properties]);

  useEffect(() => {
    if (step === 'intent') {
      setSelectedCity(resolvedBrowseCity);
    }
  }, [resolvedBrowseCity, step]);

  useEffect(() => {
    if (profile?.displayName && !name.trim()) {
      setName(profile.displayName);
    }
    if ((profile?.email || user?.email) && !email.trim()) {
      setEmail(profile?.email || user?.email || '');
    }
  }, [profile, user, name, email]);

  const localityOptions = useMemo(() => {
    const cityFiltered = properties.filter(
      (p) =>
        selectedCity === 'all' ||
        (p.city || '').trim().toLowerCase() === selectedCity.trim().toLowerCase()
    );
    const pool =
      propertyType !== 'all'
        ? cityFiltered.filter((p) => p.propertyType === propertyType)
        : cityFiltered;
    const source = pool.length > 0 ? pool : cityFiltered.length > 0 ? cityFiltered : properties;

    const counts = new Map<string, number>();
    source.forEach((p) => {
      const loc = (p.locality || '').trim();
      if (!loc) return;
      counts.set(loc, (counts.get(loc) || 0) + 1);
    });

    const sorted = Array.from(counts.keys()).sort((a, b) => {
      const diff = (counts.get(b) || 0) - (counts.get(a) || 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    return {
      primary: sorted.slice(0, 4),
      secondary: sorted.slice(4),
    };
  }, [properties, selectedCity, propertyType]);

  const paymentPlanCounts = useMemo(() => {
    const prePlanMatches = filterAndSortProperties(properties, {
      ...ALL_PROPERTIES_FILTERS,
      city: selectedCity || 'all',
      propertyType,
      query: locality && locality !== 'Any' ? locality : '',
      minPrice: budget?.minPrice ?? null,
      maxPrice: budget?.maxPrice ?? null,
    });
    const source = prePlanMatches.length > 0 ? prePlanMatches : properties;
    const counts = new Map<PaymentPlanOption, number>();
    PAYMENT_PLAN_OPTIONS.forEach((plan) => counts.set(plan, 0));
    source.forEach((p) => {
      const plans = sanitizePaymentPlansList(p.paymentPlans, ['Flexible']);
      plans.forEach((plan) => counts.set(plan, (counts.get(plan) || 0) + 1));
    });
    return counts;
  }, [properties, selectedCity, propertyType, locality, budget]);

  const derivedSearchFilters = useMemo<SearchFilterState>(() => {
    return {
      ...ALL_PROPERTIES_FILTERS,
      city: selectedCity || 'all',
      propertyType,
      paymentPlans:
        selectedPaymentPlan && selectedPaymentPlan !== 'any'
          ? [selectedPaymentPlan]
          : [],
      query: locality && locality !== 'Any' ? locality : '',
      minPrice: budget?.minPrice ?? null,
      maxPrice: budget?.maxPrice ?? null,
      sortBy: 'recommended',
    };
  }, [selectedCity, propertyType, locality, budget, selectedPaymentPlan]);

  const { matchedProperties, isExactMatchSet } = useMemo(() => {
    const strict = filterAndSortProperties(properties, derivedSearchFilters);
    if (strict.length > 0) {
      return { matchedProperties: strict, isExactMatchSet: true };
    }

    // Relax timeline/payment plan first, then locality/budget if exact set has 0 projects
    const relaxedPlanTimeline = filterAndSortProperties(properties, {
      ...ALL_PROPERTIES_FILTERS,
      city: selectedCity || 'all',
      propertyType,
      query: locality && locality !== 'Any' ? locality : '',
      minPrice: budget?.minPrice ?? null,
      maxPrice: budget?.maxPrice ?? null,
      sortBy: 'recommended',
    });
    if (relaxedPlanTimeline.length > 0) {
      return { matchedProperties: relaxedPlanTimeline, isExactMatchSet: false };
    }

    const relaxedCityType = filterAndSortProperties(properties, {
      ...ALL_PROPERTIES_FILTERS,
      city: selectedCity || 'all',
      propertyType,
      sortBy: 'recommended',
    });
    if (relaxedCityType.length > 0) {
      return { matchedProperties: relaxedCityType, isExactMatchSet: false };
    }

    return {
      matchedProperties: filterAndSortProperties(properties, {
        ...ALL_PROPERTIES_FILTERS,
        city: selectedCity || 'all',
        sortBy: 'recommended',
      }),
      isExactMatchSet: false,
    };
  }, [properties, derivedSearchFilters, selectedCity, propertyType, locality, budget]);

  const selectedProperties = useMemo(() => {
    const idSet = new Set(selectedProjectIds);
    return matchedProperties.filter((p) => idSet.has(p.id));
  }, [matchedProperties, selectedProjectIds]);

  const allSelected =
    matchedProperties.length > 0 &&
    selectedProjectIds.length === matchedProperties.length;

  const paymentPlanLabel =
    selectedPaymentPlan === 'any' || !selectedPaymentPlan
      ? 'Not sure yet'
      : selectedPaymentPlan;

  const messages = useMemo<ChatMessage[]>(() => {
    const list: ChatMessage[] = [
      {
        id: 'bot-welcome-1',
        sender: 'bot',
        text: "Hi, I'm Divya from Sirinava Estates. 👋 I help people find the right home, and I can get you the right details in under a minute.",
      },
      {
        id: 'bot-welcome-2',
        sender: 'bot',
        text: 'Are you looking to buy a home, or to invest?',
      },
    ];

    if (intent) {
      list.push({
        id: 'user-intent',
        sender: 'user',
        text: intent === 'buy' ? "I'm looking to buy a home" : "I'm looking to invest",
      });
      list.push({
        id: 'bot-type',
        sender: 'bot',
        text: `You're browsing ${selectedCity}. What kind of property are you after?`,
      });
    }

    if (step !== 'intent' && step !== 'propertyType') {
      const choice = PROPERTY_TYPE_CHOICES.find((c) => c.value === propertyType);
      list.push({
        id: 'user-type',
        sender: 'user',
        text: choice ? `${choice.emoji} ${choice.label}` : 'All Property Types',
      });
      list.push({
        id: 'bot-locality',
        sender: 'bot',
        text: 'Which locality do you prefer?',
      });
    }

    if (
      step === 'budget' ||
      step === 'paymentPlan' ||
      step === 'matches' ||
      step === 'leadForm' ||
      step === 'completed'
    ) {
      list.push({
        id: 'user-locality',
        sender: 'user',
        text: locality === 'Any' ? 'Any Locality' : locality,
      });
      list.push({
        id: 'bot-budget',
        sender: 'bot',
        text: 'What budget are you looking at?',
      });
    }

    if (
      step === 'paymentPlan' ||
      step === 'matches' ||
      step === 'leadForm' ||
      step === 'completed'
    ) {
      list.push({
        id: 'user-budget',
        sender: 'user',
        text: budget?.label || 'Not sure yet',
      });
      list.push({
        id: 'bot-payment-plan',
        sender: 'bot',
        text: 'Which payment plan works best for you?',
      });
    }

    if (step === 'matches' || step === 'leadForm' || step === 'completed') {
      list.push({
        id: 'user-payment-plan',
        sender: 'user',
        text:
          selectedPaymentPlan === 'any' || !selectedPaymentPlan
            ? 'Any Payment Plan'
            : selectedPaymentPlan,
      });
      list.push({
        id: 'bot-matches-summary',
        sender: 'bot',
        text:
          matchedProperties.length > 0
            ? isExactMatchSet
              ? `I found ${matchedProperties.length} matching ${matchedProperties.length === 1 ? 'project' : 'projects'} based on your selections. Pick a few or select all below to request a callback or message directly on WhatsApp:`
              : `No single project matched every filter at once, so here ${matchedProperties.length === 1 ? 'is the closest project' : `are ${matchedProperties.length} closest matching projects`} in ${selectedCity}. Pick your favorites below:`
            : `We couldn't find an exact match right now, but share your details below and our property expert will curate off-market options for you.`,
      });
    }

    if (step === 'leadForm' || step === 'completed') {
      if (selectedProperties.length > 0) {
        list.push({
          id: 'user-selected-projects',
          sender: 'user',
          text:
            selectedProperties.length === 1
              ? `Interested in ${selectedProperties[0].title}`
              : `Selected ${selectedProperties.length} projects (${selectedProperties
                  .slice(0, 2)
                  .map((p) => p.title)
                  .join(', ')}${selectedProperties.length > 2 ? ` +${selectedProperties.length - 2} more` : ''})`,
        });
      }
      list.push({
        id: 'bot-lead-prompt',
        sender: 'bot',
        text: "Perfect, that helps a lot. Share your name and number, and I'll have our property expert call you back with unit availability and cost sheets:",
      });
    }

    if (step === 'completed') {
      list.push({
        id: 'user-submitted',
        sender: 'user',
        text: `${name.trim()} · ${phone.trim()}`,
      });
      list.push({
        id: 'bot-confirmed',
        sender: 'bot',
        text: `Thank you, ${name.trim()}! Our advisor will call you back shortly regarding your selected ${selectedProperties.length === 1 ? 'project' : 'projects'}.`,
      });
    }

    return list;
  }, [
    intent,
    selectedCity,
    step,
    propertyType,
    locality,
    budget,
    selectedPaymentPlan,
    matchedProperties.length,
    isExactMatchSet,
    selectedProperties,
    name,
    phone,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, messages.length, step, showOtherLocalities]);

  const toggleProjectSelection = (projectId: string) => {
    setSelectionWarning(null);
    setSelectedProjectIds((prev) =>
      prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId]
    );
  };

  const handleToggleSelectAll = () => {
    setSelectionWarning(null);
    if (allSelected) {
      setSelectedProjectIds([]);
    } else {
      setSelectedProjectIds(matchedProperties.map((p) => p.id));
    }
  };

  const handleAdvanceFromPaymentPlan = (chosenPlan: PaymentPlanOption | 'any') => {
    setSelectedPaymentPlan(chosenPlan);
    setSelectionWarning(null);

    // Pre-compute matching IDs synchronously for smooth UX when only 1 match exists
    const nextStrict = filterAndSortProperties(properties, {
      ...ALL_PROPERTIES_FILTERS,
      city: selectedCity || 'all',
      propertyType,
      paymentPlans: chosenPlan !== 'any' ? [chosenPlan] : [],
      query: locality && locality !== 'Any' ? locality : '',
      minPrice: budget?.minPrice ?? null,
      maxPrice: budget?.maxPrice ?? null,
      sortBy: 'recommended',
    });

    if (nextStrict.length === 1) {
      setSelectedProjectIds([nextStrict[0].id]);
    } else {
      setSelectedProjectIds([]);
    }

    if (nextStrict.length === 0 && properties.length === 0) {
      setStep('leadForm');
    } else {
      setStep('matches');
    }
  };

  const handleBack = () => {
    setFormError(null);
    setSelectionWarning(null);
    setShowOtherLocalities(false);
    if (step === 'propertyType') {
      setIntent(null);
      setStep('intent');
    } else if (step === 'locality') {
      setPropertyType('all');
      setStep('propertyType');
    } else if (step === 'budget') {
      setLocality('Any');
      setStep('locality');
    } else if (step === 'paymentPlan') {
      setBudget(null);
      setStep('budget');
    } else if (step === 'matches') {
      setSelectedPaymentPlan(null);
      setSelectedProjectIds([]);
      setStep('paymentPlan');
    } else if (step === 'leadForm') {
      if (matchedProperties.length > 0) {
        setStep('matches');
      } else {
        setSelectedPaymentPlan(null);
        setStep('paymentPlan');
      }
    }
  };

  const handleReset = () => {
    setStep('intent');
    setIntent(null);
    setSelectedCity(resolvedBrowseCity);
    setPropertyType('all');
    setLocality('Any');
    setBudget(null);
    setSelectedPaymentPlan(null);
    setShowOtherLocalities(false);
    setSelectedProjectIds([]);
    setSelectionWarning(null);
    setFormError(null);
    setSubmittedAt(null);
  };

  const handleProceedToContactForm = () => {
    if (matchedProperties.length > 0 && selectedProperties.length === 0) {
      setSelectionWarning('Please select at least 1 project or tap Select all.');
      return;
    }
    setSelectionWarning(null);
    setStep('leadForm');
  };

  const handleSubmitCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const digits = phone.replace(/[^\d]/g, '');
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setFormError('Please enter your name.');
      return;
    }
    if (digits.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Please enter a valid email address or leave it blank.');
      return;
    }

    setSubmitting(true);
    const chosenProjects =
      selectedProperties.length > 0
        ? selectedProperties
        : matchedProperties.slice(0, 3);

    const summaryText = [
      `Chatbot Lead (${intent === 'invest' ? 'Investment' : 'Home Buyer'})`,
      `City: ${selectedCity}`,
      `Type: ${propertyType === 'all' ? 'Any' : propertyType}`,
      `Locality: ${locality}`,
      `Budget: ${budget?.label || 'Not sure yet'}`,
      `Payment Plan: ${paymentPlanLabel}`,
      chosenProjects.length > 0
        ? `Selected Projects: ${chosenProjects.map((p) => p.title).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join(' | ');

    try {
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem(CHAT_LEADS_STORAGE_KEY);
        const existing: unknown[] = raw ? (JSON.parse(raw) as unknown[]) : [];
        existing.unshift({
          id: `lead-${Date.now()}`,
          name: trimmedName,
          phone: digits,
          email: trimmedEmail || null,
          projectIds: chosenProjects.map((p) => p.id),
          summary: summaryText,
          createdAt: new Date().toISOString(),
        });
        window.localStorage.setItem(
          CHAT_LEADS_STORAGE_KEY,
          JSON.stringify(existing.slice(0, 20))
        );
      }

      if (user?.uid && user.emailVerified && chosenProjects.length > 0) {
        await Promise.all(
          chosenProjects.slice(0, 10).map((targetProp) =>
            submitInquiry({
              propertyId: targetProp.id,
              propertyTitle: targetProp.title,
              userId: user.uid,
              userName: trimmedName,
              userEmail: trimmedEmail || user.email || 'callback@sirinava.in',
              phone: digits,
              preferredConfig: propertyType === 'all' ? undefined : propertyType,
              message: summaryText,
            })
          )
        );
      }

      setSubmittedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      setStep('completed');
    } catch {
      setSubmittedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      setStep('completed');
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappProjectsForUrl =
    selectedProperties.length > 0 ? selectedProperties : matchedProperties.slice(0, 5);

  const whatsappFollowupUrl = useMemo(
    () =>
      buildMultiProjectWhatsAppUrl({
        selectedProperties: whatsappProjectsForUrl,
        intent,
        city: selectedCity,
        propertyType,
        locality,
        budgetLabel: budget?.label || 'Flexible',
        paymentPlanLabel:
          selectedPaymentPlan === 'any' || !selectedPaymentPlan
            ? 'Flexible'
            : selectedPaymentPlan,
        buyerName: name,
        buyerPhone: phone,
      }),
    [
      whatsappProjectsForUrl,
      intent,
      selectedCity,
      propertyType,
      locality,
      budget,
      selectedPaymentPlan,
      name,
      phone,
    ]
  );

  const currentStepNumber = STEP_NUMBER_MAP[step];
  const launcherBottomClass = hasBottomTray ? 'bottom-20' : 'bottom-6';
  const panelBottomClass = hasBottomTray ? 'bottom-36' : 'bottom-24';

  const renderBotAvatar = (sizeClass: string) =>
    !avatarFailed ? (
      <img
        src={divyaAvatar}
        alt="Divya property assistant"
        onError={() => setAvatarFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 bg-slate-200`}
      />
    ) : (
      <span
        className={`${sizeClass} rounded-full bg-teal-700 text-white font-semibold text-xs inline-flex items-center justify-center shrink-0`}
      >
        D
      </span>
    );

  const displayProjectCards =
    selectedProperties.length > 0 ? selectedProperties : matchedProperties.slice(0, 3);

  return (
    <>
      {/* Open Chatbot Card */}
      {isOpen && (
        <section
          role="dialog"
          aria-label="Sirinava Estates Virtual Property Assistant"
          className={`fixed right-4 sm:right-6 ${panelBottomClass} z-50 w-[calc(100vw-2rem)] sm:w-[404px] max-h-[min(640px,calc(100vh-9.5rem))] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden`}
        >
          {/* Brand Teal Header */}
          <header className="bg-teal-900 text-white px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                {renderBotAvatar('w-10 h-10 border border-white/25')}
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-teal-900"
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  Divya{' '}
                  <span className="font-normal text-slate-300">
                    · Sirinava Estates
                  </span>
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  Virtual property assistant · Online
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {step !== 'intent' && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Restart conversation"
                  aria-label="Restart chat"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white inline-flex items-center justify-center transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close chat assistant"
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Scrollable Message Thread */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#F8FAFC] px-4 py-4 space-y-3">
            {messages.map((msg) =>
              msg.sender === 'bot' ? (
                <div key={msg.id} className="flex items-end gap-2 max-w-[92%]">
                  {renderBotAvatar('w-7 h-7 border border-slate-200')}
                  <div className="bg-white border border-slate-200/80 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    {msg.text}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex justify-end">
                  <div className="bg-teal-700 text-white rounded-2xl rounded-br-md px-4 py-2 text-[13px] font-medium max-w-[84%] shadow-xs">
                    {msg.text}
                  </div>
                </div>
              )
            )}

            {/* Completed Stage Selected/Matched Project Cards */}
            {step === 'completed' && displayProjectCards.length > 0 && (
              <div className="pl-9 space-y-2 pt-1">
                {displayProjectCards.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => {
                      onSelectProperty(prop);
                      setIsOpen(false);
                    }}
                    className="w-full text-left bg-white border border-slate-200 hover:border-teal-700 rounded-xl p-2.5 flex items-center gap-2.5 transition-colors shadow-xs group"
                  >
                    {prop.coverImage ? (
                      <img
                        src={prop.coverImage}
                        alt={prop.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover shrink-0 bg-slate-100"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 text-slate-400">
                        <Building2 className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-950 truncate group-hover:text-teal-800">
                        {prop.title}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {prop.locality} · {prop.possessionStatus}
                      </p>
                      <p className="font-mono-nums text-[11px] font-semibold text-teal-800 truncate">
                        {getSanitizedPropertyMetrics(prop).priceDisplay}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 shrink-0" />
                  </button>
                ))}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Interactive Step Controls / Matching Multi-Select / Lead Form */}
          <div className="bg-white border-t border-slate-200 px-4 py-3.5 shrink-0 max-h-[65%] overflow-y-auto">
            {/* Step Header */}
            {(currentStepNumber !== null ||
              step === 'matches' ||
              step === 'leadForm') && (
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="shrink-0">
                  {step !== 'propertyType' && (
                    <button
                      type="button"
                      onClick={handleBack}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-950"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>
                  )}
                </div>

                {currentStepNumber !== null ? (
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    {Array.from({ length: TOTAL_STEPS }, (_, idx) => idx + 1).map(
                      (dot) => (
                        <span
                          key={dot}
                          className={`w-1.5 h-1.5 rounded-full transition-colors ${
                            dot <= currentStepNumber ? 'bg-teal-700' : 'bg-slate-200'
                          }`}
                        />
                      )
                    )}
                  </div>
                ) : step === 'matches' ? (
                  <span className="text-[11px] font-medium text-slate-600 tabular-nums">
                    {selectedProperties.length} of {matchedProperties.length} selected
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-teal-800 tabular-nums">
                    {selectedProperties.length > 0
                      ? `${selectedProperties.length} ${selectedProperties.length === 1 ? 'project' : 'projects'} selected`
                      : `${matchedProperties.length} matched`}
                  </span>
                )}

                <div className="shrink-0 text-right">
                  {currentStepNumber !== null ? (
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      Step {currentStepNumber} of {TOTAL_STEPS}
                    </span>
                  ) : step === 'matches' && matchedProperties.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleToggleSelectAll}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-900"
                    >
                      {allSelected ? 'Clear all' : `Select all (${matchedProperties.length})`}
                    </button>
                  ) : (
                    <span className="w-12 inline-block" />
                  )}
                </div>
              </div>
            )}

            {/* Step 0: Buy vs Invest */}
            {step === 'intent' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIntent('buy');
                    setStep('propertyType');
                  }}
                  className="px-4 py-2 rounded-full border border-slate-300 bg-white hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span aria-hidden="true">🏠</span>
                  Buy a home
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIntent('invest');
                    setStep('propertyType');
                  }}
                  className="px-4 py-2 rounded-full border border-slate-300 bg-white hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span aria-hidden="true">📈</span>
                  Invest
                </button>
              </div>
            )}

            {/* Step 1: Property Type */}
            {step === 'propertyType' && (
              <div className="flex flex-wrap items-center gap-2">
                {PROPERTY_TYPE_CHOICES.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setPropertyType(opt.value);
                      setStep('locality');
                    }}
                    className="px-3.5 py-2 rounded-full border border-slate-300 bg-white hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <span aria-hidden="true">{opt.emoji}</span>
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Step 2: Locality */}
            {step === 'locality' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {localityOptions.primary.map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => {
                        setLocality(loc);
                        setShowOtherLocalities(false);
                        setStep('budget');
                      }}
                      className="px-3.5 py-2 rounded-full border border-slate-300 bg-white hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap"
                    >
                      {loc}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      if (localityOptions.secondary.length === 0) {
                        setLocality('Any');
                        setStep('budget');
                      } else {
                        setShowOtherLocalities((prev) => !prev);
                      }
                    }}
                    className="px-4 py-2 rounded-full border border-dashed border-slate-400 bg-white hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <span>Other...</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        showOtherLocalities ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>

                {showOtherLocalities && (
                  <div className="pt-1 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {localityOptions.secondary.map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => {
                          setLocality(loc);
                          setShowOtherLocalities(false);
                          setStep('budget');
                        }}
                        className="px-3 py-1.5 rounded-full border border-slate-300 bg-slate-50 hover:bg-white hover:border-teal-700 hover:text-teal-900 text-[11px] font-medium text-slate-800 transition-colors"
                      >
                        {loc}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setLocality('Any');
                        setShowOtherLocalities(false);
                        setStep('budget');
                      }}
                      className="px-3 py-1.5 rounded-full border border-slate-300 bg-white hover:border-teal-700 text-[11px] font-semibold text-teal-800 transition-colors"
                    >
                      Any Locality
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Budget */}
            {step === 'budget' && (
              <div className="flex flex-wrap items-center gap-2">
                {BUDGET_OPTIONS.map((opt) => {
                  const isMuted = opt.label === 'Not sure yet';
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        setBudget(opt);
                        setStep('paymentPlan');
                      }}
                      className={`px-3.5 py-2 rounded-full border text-xs font-semibold transition-colors whitespace-nowrap ${
                        isMuted
                          ? 'border-slate-400 text-slate-600 hover:border-slate-600 hover:text-slate-900 bg-white'
                          : 'border-slate-300 text-slate-800 hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 bg-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Step 4: Payment Plan (popped up right after Budget) */}
            {step === 'paymentPlan' && (
              <div className="flex flex-wrap items-center gap-2">
                {PAYMENT_PLAN_OPTIONS.map((plan) => {
                  const count = paymentPlanCounts.get(plan) || 0;
                  return (
                    <button
                      key={plan}
                      type="button"
                      onClick={() => handleAdvanceFromPaymentPlan(plan)}
                      className="px-3.5 py-2 rounded-full border border-slate-300 bg-white hover:border-teal-700 hover:bg-teal-50/70 hover:text-teal-900 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <span>{plan}</span>
                      {count > 0 && (
                        <span className="text-[10.5px] font-medium text-slate-500 tabular-nums">
                          ({count})
                        </span>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleAdvanceFromPaymentPlan('any')}
                  className="px-3.5 py-2 rounded-full border border-slate-400 text-slate-600 hover:border-slate-600 hover:text-slate-900 bg-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Not sure yet
                </button>
              </div>
            )}

            {/* Matching Properties Multi-Select + Direct WhatsApp / Contact Form */}
            {step === 'matches' && (
              <div className="space-y-3">
                <div className="max-h-52 overflow-y-auto overscroll-contain space-y-2 pr-0.5">
                  {matchedProperties.map((prop) => {
                    const isChecked = selectedProjectIds.includes(prop.id);
                    const possessionLabel = formatPropertyPossessionMonthYear(prop);
                    const plans = sanitizePaymentPlansList(prop.paymentPlans, ['Flexible']);
                    return (
                      <div
                        key={prop.id}
                        onClick={() => toggleProjectSelection(prop.id)}
                        role="checkbox"
                        aria-checked={isChecked}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleProjectSelection(prop.id);
                          }
                        }}
                        className={`w-full rounded-xl border p-2.5 flex items-start gap-2.5 cursor-pointer transition-colors ${
                          isChecked
                            ? 'border-teal-700 bg-teal-50/40 ring-1 ring-teal-700/20'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            isChecked
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3" />}
                        </span>

                        {prop.coverImage ? (
                          <img
                            src={prop.coverImage}
                            alt={prop.title}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-lg object-cover shrink-0 bg-slate-100"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 text-slate-400">
                            <Building2 className="w-4 h-4" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-950 truncate">
                              {prop.title}
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectProperty(prop);
                                setIsOpen(false);
                              }}
                              className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 shrink-0"
                            >
                              View
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {prop.locality} · {prop.possessionStatus}
                          </p>
                          <p className="font-mono-nums text-[11px] text-slate-800 truncate mt-0.5">
                            <span className="font-semibold">
                              {getSanitizedPropertyMetrics(prop).priceDisplay}
                            </span>
                            {possessionLabel ? ` · Possession: ${possessionLabel}` : ''}
                          </p>
                          <p className="text-[10.5px] text-slate-500 truncate">
                            Plans: {plans.join(' · ')}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {selectionWarning && (
                  <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    {selectionWarning}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleProceedToContactForm}
                    className="h-9 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shadow-xs"
                  >
                    {selectedProperties.length > 0
                      ? `Contact Details (${selectedProperties.length})`
                      : 'Contact Details'}
                  </button>

                  <a
                    href={whatsappFollowupUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Start WhatsApp conversation for selected projects"
                    className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      WhatsApp
                      {selectedProperties.length > 0
                        ? ` (${selectedProperties.length})`
                        : ''}
                    </span>
                  </a>
                </div>
              </div>
            )}

            {/* Step 7: Lead Capture Form */}
            {step === 'leadForm' && (
              <form onSubmit={(e) => void handleSubmitCallback(e)} className="space-y-2.5">
                <div className="bg-amber-50 border border-amber-200/90 rounded-xl px-3 py-2 text-[11.5px] font-medium text-amber-900 text-center">
                  🎁 I&apos;ll include exclusive pricing and zero-brokerage help. Takes 20 seconds.
                </div>

                {selectedProperties.length > 0 && (
                  <p className="text-[11px] text-slate-600 truncate">
                    Selected:{' '}
                    <span className="font-semibold text-slate-900">
                      {selectedProperties.map((p) => p.title).join(', ')}
                    </span>
                  </p>
                )}

                <div>
                  <label
                    htmlFor="chatbot-lead-name"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    Your name
                  </label>
                  <input
                    id="chatbot-lead-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-teal-700 focus:ring-1 focus:ring-teal-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="chatbot-lead-phone"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    Mobile number
                  </label>
                  <input
                    id="chatbot-lead-phone"
                    type="tel"
                    required
                    inputMode="numeric"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-teal-700 focus:ring-1 focus:ring-teal-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="chatbot-lead-email"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    Email <span className="font-normal text-slate-500">(optional)</span>
                  </label>
                  <input
                    id="chatbot-lead-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-teal-700 focus:ring-1 focus:ring-teal-700"
                  />
                </div>

                {formError && (
                  <p className="text-[11px] font-medium text-red-600">{formError}</p>
                )}

                <p className="text-[11px] leading-snug text-slate-500">
                  By submitting, you agree to be contacted by our team regarding your property search.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-10 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors shadow-xs"
                  >
                    {submitting ? 'Submitting request...' : 'Yes, call me back'}
                  </button>

                  <a
                    href={whatsappFollowupUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </form>
            )}

            {/* Post-Submission Actions */}
            {step === 'completed' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="truncate">
                    Callback request received{submittedAt ? ` at ${submittedAt}` : ''}.
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onApplyFilters(derivedSearchFilters);
                      setIsOpen(false);
                    }}
                    className="h-9 px-3 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-xs font-semibold transition-colors whitespace-nowrap shadow-xs"
                  >
                    Apply to Explorer
                  </button>

                  <a
                    href={whatsappFollowupUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <span>WhatsApp</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>

                <button
                  type="button"
                  onClick={handleReset}
                  className="w-full text-center text-[11px] font-medium text-slate-500 hover:text-slate-800 py-0.5"
                >
                  Start another guided search
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Floating Bottom-Right Launcher Button */}
      <div className={`fixed right-4 sm:right-6 ${launcherBottomClass} z-50`}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Close Live Chat assistant' : 'Open Live Chat assistant'}
          className="relative group focus-visible:outline-none"
        >
          <span className="absolute -top-2.5 -left-7 bg-white border border-slate-200 shadow-sm rounded-full px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 inline-flex items-center gap-1 whitespace-nowrap">
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-emerald-500"
            />
            Live Chat
          </span>

          <span className="w-14 h-14 rounded-full bg-teal-700 hover:bg-teal-800 text-white shadow-xl border-2 border-white flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
            {isOpen ? (
              <X className="w-6 h-6" />
            ) : (
              <MessageCircle className="w-6 h-6 fill-white text-white" />
            )}
          </span>
        </button>
      </div>
    </>
  );
};
