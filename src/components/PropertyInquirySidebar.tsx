import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  PhoneCall,
  Search,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { submitInquiry } from '../services/propertyService';
import { PropertyRecord } from '../types/property';

type TourBookingTab = 'site_visit' | 'online_presentation';
type CabPickupOption = 'ola' | 'not_required';
type OnlinePlatformOption = 'google_meet' | 'teams' | 'zoom';

interface CountryDialOption {
  code: string;
  country: string;
  flag: string;
}

const COUNTRY_DIAL_OPTIONS: CountryDialOption[] = [
  { code: '+91', country: 'India', flag: '🇮🇳' },
  { code: '+971', country: 'UAE', flag: '🇦🇪' },
  { code: '+1', country: 'USA', flag: '🇺🇸' },
  { code: '+44', country: 'UK', flag: '🇬🇧' },
  { code: '+65', country: 'Singapore', flag: '🇸🇬' },
];

function getDefaultScheduleValue(): string {
  const d = new Date();
  if (d.getHours() >= 16) {
    d.setDate(d.getDate() + 1);
  }
  d.setHours(16, 30, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatReadableSchedule(isoLocal: string): string {
  if (!isoLocal) return 'Select Date & Time';
  const parsed = new Date(isoLocal);
  if (Number.isNaN(parsed.getTime())) return isoLocal;
  return parsed.toLocaleString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

const OlaBrandMark: React.FC = () => (
  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="12" cy="12" r="9" fill="#111827" />
      <circle cx="12" cy="12" r="4.5" fill="#D9F99D" />
    </svg>
    <span className="text-[11px] font-extrabold tracking-tight text-slate-950">
      OLA
    </span>
  </span>
);

const GoogleMeetMark: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <path d="M14 8.5V15.5L19 19V5L14 8.5Z" fill="#00832D" />
    <path
      d="M4 7.5C4 6.67 4.67 6 5.5 6H12.5C13.33 6 14 6.67 14 7.5V16.5C14 17.33 13.33 18 12.5 18H5.5C4.67 18 4 17.33 4 16.5V7.5Z"
      fill="#00AC47"
    />
    <path d="M4 11V16.5C4 17.33 4.67 18 5.5 18H10V11H4Z" fill="#2684FC" />
    <path d="M4 7.5C4 6.67 4.67 6 5.5 6H10V11H4V7.5Z" fill="#FFBA00" />
  </svg>
);

const TeamsMark: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <circle cx="17.5" cy="7.5" r="2.2" fill="#5059C9" />
    <rect x="13" y="10.5" width="7" height="7" rx="1.8" fill="#5059C9" />
    <rect x="4" y="6.5" width="10.5" height="11" rx="2" fill="#4B53BC" />
    <path
      d="M7.2 10H11.3V11.3H9.95V15H8.55V11.3H7.2V10Z"
      fill="#FFFFFF"
    />
  </svg>
);

const ZoomMark: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <circle cx="12" cy="12" r="9.5" fill="#0B5CFF" />
    <rect x="6.5" y="9" width="7.2" height="6" rx="1.2" fill="#FFFFFF" />
    <path d="M14.5 10.6L17.8 8.7V15.3L14.5 13.4V10.6Z" fill="#FFFFFF" />
  </svg>
);

interface PropertyInquirySidebarProps {
  property: PropertyRecord;
  allProperties?: PropertyRecord[];
  preferredConfig: string;
  onPreferredConfigChange: (configLabel: string) => void;
  message: string;
  onMessageChange: (nextMessage: string) => void;
  phoneInputRef: React.RefObject<HTMLInputElement | null>;
  unitSelectionEpoch: number;
  layout?: 'sidebar' | 'inline' | 'column';
}

export const PropertyInquirySidebar: React.FC<PropertyInquirySidebarProps> = ({
  property,
  allProperties = [],
  preferredConfig,
  onPreferredConfigChange,
  message,
  onMessageChange,
  phoneInputRef,
  unitSelectionEpoch,
  layout = 'sidebar',
}) => {
  const { user, signInWithGoogle } = useAuth();

  // Shared phone + dial code state across instant callback & tour booking
  const [dialCode, setDialCode] = useState<string>('+91');
  const [phone, setPhone] = useState<string>('');

  // Instant Callback ("Call Me Instantly") state
  const [callbackSubmitting, setCallbackSubmitting] = useState(false);
  const [callbackSent, setCallbackSent] = useState(false);
  const [callbackError, setCallbackError] = useState<string | null>(null);

  // Tour Booking ("Book Free Site Visit" / "Online Presentation") state
  const [bookingTab, setBookingTab] = useState<TourBookingTab>('site_visit');
  const [selectedProjects, setSelectedProjects] = useState<
    { id: string; title: string; locality: string; city: string }[]
  >([
    {
      id: property.id,
      title: property.title,
      locality: property.locality,
      city: property.city,
    },
  ]);
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [scheduledDateTime, setScheduledDateTime] = useState<string>(() =>
    getDefaultScheduleValue()
  );
  const [cabOption, setCabOption] = useState<CabPickupOption>('not_required');
  const [onlinePlatform, setOnlinePlatform] =
    useState<OnlinePlatformOption>('google_meet');

  const [confirmStep, setConfirmStep] = useState(false);
  const [tourSubmitting, setTourSubmitting] = useState(false);
  const [tourSubmitted, setTourSubmitted] = useState<{
    mode: TourBookingTab;
    scheduleText: string;
    projectsCount: number;
  } | null>(null);
  const [tourError, setTourError] = useState<string | null>(null);

  // Reset per property navigation
  useEffect(() => {
    setSelectedProjects([
      {
        id: property.id,
        title: property.title,
        locality: property.locality,
        city: property.city,
      },
    ]);
    setProjectSearchQuery('');
    setConfirmStep(false);
    setTourSubmitted(null);
    setTourError(null);
    setCallbackSent(false);
    setCallbackError(null);
  }, [property.id, property.title, property.locality, property.city]);

  // Open confirmation & notes panel automatically when user clicks a specific unit in Units tab
  useEffect(() => {
    if (unitSelectionEpoch > 0) {
      setConfirmStep(true);
      setTourSubmitted(null);
      setTourError(null);
    }
  }, [unitSelectionEpoch]);

  // Close project search dropdown on outside click
  useEffect(() => {
    if (!searchFocused) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [searchFocused]);

  const searchableProjects = useMemo(() => {
    const pool =
      allProperties.length > 0 ? allProperties : [property];
    const selectedIds = new Set(selectedProjects.map((p) => p.id));
    const q = projectSearchQuery.trim().toLowerCase();

    return pool
      .filter((p) => !selectedIds.has(p.id))
      .filter((p) => {
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          p.locality.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q) ||
          p.developer.toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [allProperties, property, selectedProjects, projectSearchQuery]);

  const handleAddProject = (cand: PropertyRecord) => {
    if (selectedProjects.length >= 3) return;
    setSelectedProjects((prev) => {
      if (prev.some((p) => p.id === cand.id)) return prev;
      return [
        ...prev,
        {
          id: cand.id,
          title: cand.title,
          locality: cand.locality,
          city: cand.city,
        },
      ];
    });
    setProjectSearchQuery('');
    setSearchFocused(false);
  };

  const handleRemoveProject = (projectId: string) => {
    setSelectedProjects((prev) => prev.filter((p) => p.id !== projectId));
  };

  const normalizedPhone = useMemo(() => {
    const cleaned = phone.trim();
    if (!cleaned) return '';
    if (cleaned.startsWith('+')) return cleaned;
    return `${dialCode} ${cleaned}`;
  }, [dialCode, phone]);

  const phoneDigitsCount = phone.replace(/\D/g, '').length;

  const handleInstantCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    setCallbackError(null);

    if (!user) {
      await signInWithGoogle();
      return;
    }

    if (phoneDigitsCount < 6) {
      setCallbackError('Enter a valid phone number (at least 6 digits).');
      phoneInputRef.current?.focus();
      return;
    }

    setCallbackSubmitting(true);
    try {
      const projectTitles =
        selectedProjects.length > 0
          ? selectedProjects.map((p) => p.title).join(', ')
          : property.title;
      await submitInquiry({
        propertyId: property.id,
        propertyTitle: property.title,
        userId: user.uid,
        userName: user.displayName || user.email || 'Prospective Buyer',
        userEmail: user.email || '',
        phone: normalizedPhone,
        preferredConfig,
        message: `[Instant Callback Request] Executive call requested for ${projectTitles}${preferredConfig ? ` · Config: ${preferredConfig}` : ''}.`,
      });
      setCallbackSent(true);
    } catch (err) {
      setCallbackError(
        err instanceof Error ? err.message : 'Unable to request instant callback.'
      );
    } finally {
      setCallbackSubmitting(false);
    }
  };

  const handleBookingAction = async (e: React.FormEvent) => {
    e.preventDefault();
    setTourError(null);

    if (selectedProjects.length === 0) {
      setTourError('Select at least 1 project for your visit or presentation.');
      return;
    }

    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }

    if (!user) {
      await signInWithGoogle();
      return;
    }

    if (phoneDigitsCount < 6) {
      setTourError('Please enter a valid contact phone number.');
      return;
    }

    setTourSubmitting(true);
    try {
      const readableSchedule = formatReadableSchedule(scheduledDateTime);
      const projectNames = selectedProjects.map((p) => p.title).join(', ');
      const modePrefix =
        bookingTab === 'site_visit'
          ? `[Free Site Visit] Scheduled: ${readableSchedule} | Pickup: ${
              cabOption === 'ola' ? 'Free Ola Pick Up & Drop' : 'Not Required'
            }`
          : `[Online Presentation] Scheduled: ${readableSchedule} | Platform: ${
              onlinePlatform === 'google_meet'
                ? 'Google Meet'
                : onlinePlatform === 'teams'
                  ? 'Microsoft Teams'
                  : 'Zoom'
            }`;

      const noteSegment = message.trim()
        ? ` | Notes: ${message.trim()}`
        : '';
      const composedMessage = `${modePrefix} | Projects (${selectedProjects.length}): ${projectNames}${noteSegment}`;

      await submitInquiry({
        propertyId: property.id,
        propertyTitle: property.title,
        userId: user.uid,
        userName: user.displayName || user.email || 'Prospective Buyer',
        userEmail: user.email || '',
        phone: normalizedPhone,
        preferredConfig,
        message: composedMessage,
      });

      setTourSubmitted({
        mode: bookingTab,
        scheduleText: readableSchedule,
        projectsCount: selectedProjects.length,
      });
    } catch (err) {
      setTourError(
        err instanceof Error ? err.message : 'Unable to confirm booking.'
      );
    } finally {
      setTourSubmitting(false);
    }
  };

  const selectedDialOption =
    COUNTRY_DIAL_OPTIONS.find((c) => c.code === dialCode) ||
    COUNTRY_DIAL_OPTIONS[0];

  return (
    <aside
      className={
        layout === 'inline'
          ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
          : layout === 'column'
            ? 'space-y-4'
            : 'lg:col-span-4 space-y-4 lg:sticky lg:top-[120px]'
      }
    >
      {/* Card 1: Call Me Instantly */}
      <section
        className={`rounded-xl bg-gradient-to-br from-slate-900 via-teal-800 to-emerald-700 text-white p-5 border border-teal-800/40 ${
          layout === 'inline' ? 'lg:col-span-5' : ''
        }`}
      >
        <div className="space-y-1 mb-4">
          <h3 className="font-display text-lg font-bold tracking-tight text-white">
            Call Me Instantly
          </h3>
          <p className="text-xs text-teal-50/90">
            Hang Tight! Our Executive will call you right away
          </p>
        </div>

        {callbackSent ? (
          <div className="p-3.5 rounded-xl bg-white/15 border border-white/25 text-xs space-y-2">
            <div className="flex items-center gap-2 font-semibold text-white">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              Callback Request Logged
            </div>
            <p className="text-teal-50/90 leading-relaxed">
              Our portfolio executive has received your callback request on{' '}
              <span className="font-mono-nums font-semibold text-white">
                {normalizedPhone}
              </span>
              .
            </p>
            <button
              type="button"
              onClick={() => setCallbackSent(false)}
              className="text-xs font-semibold text-white underline underline-offset-2 hover:text-teal-100"
            >
              Update phone or call again
            </button>
          </div>
        ) : (
          <form onSubmit={handleInstantCallback} className="space-y-3">
            <div className="flex items-center rounded-full border border-white/45 bg-white/10 focus-within:border-white focus-within:bg-white/15 transition-colors px-3 h-11">
              <div className="relative flex items-center shrink-0 pr-2 mr-2 border-r border-white/25">
                <span className="text-sm mr-1" aria-hidden="true">
                  {selectedDialOption.flag}
                </span>
                <select
                  aria-label="Country dial code"
                  value={dialCode}
                  onChange={(e) => setDialCode(e.target.value)}
                  className="bg-transparent text-xs font-mono-nums font-medium text-white focus:outline-none appearance-none pr-4 cursor-pointer"
                >
                  {COUNTRY_DIAL_OPTIONS.map((opt) => (
                    <option
                      key={opt.code}
                      value={opt.code}
                      className="text-slate-900 bg-white"
                    >
                      {opt.code}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3 h-3 text-white/80 pointer-events-none absolute right-0" />
              </div>

              <input
                ref={phoneInputRef}
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (callbackError) setCallbackError(null);
                  if (tourError) setTourError(null);
                }}
                placeholder="Phone Number"
                aria-label="Phone Number"
                className="w-full bg-transparent text-xs sm:text-sm font-mono-nums text-white placeholder:text-teal-100/75 focus:outline-none"
              />
            </div>

            {callbackError && (
              <p className="text-[11px] text-amber-100 bg-slate-950/35 border border-amber-300/40 rounded-lg px-3 py-1.5">
                {callbackError}
              </p>
            )}

            <button
              type="submit"
              disabled={callbackSubmitting}
              className="w-full h-10 px-4 rounded-full bg-white hover:bg-teal-50 disabled:opacity-70 text-teal-800 text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
              {!user
                ? 'Sign In & Call Me Now'
                : callbackSubmitting
                  ? 'Connecting Executive...'
                  : 'Call me now'}
            </button>
          </form>
        )}
      </section>

      {/* Card 2: Request Unit Cost Sheet & Tour (Book Free Site Visit / Online Presentation) */}
      <section
        className={`bg-white border border-slate-200 rounded-xl overflow-hidden ${
          layout === 'inline' ? 'lg:col-span-7' : ''
        }`}
      >
        {/* Segmented Tab Strip */}
        <div
          role="tablist"
          aria-label="Tour and presentation options"
          className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/60"
        >
          <button
            type="button"
            role="tab"
            aria-selected={bookingTab === 'site_visit'}
            onClick={() => {
              setBookingTab('site_visit');
              setTourSubmitted(null);
              setTourError(null);
            }}
            className={`py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              bookingTab === 'site_visit'
                ? 'border-teal-700 text-slate-950 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Book Free Site Visit
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={bookingTab === 'online_presentation'}
            onClick={() => {
              setBookingTab('online_presentation');
              setTourSubmitted(null);
              setTourError(null);
            }}
            className={`py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              bookingTab === 'online_presentation'
                ? 'border-teal-700 text-slate-950 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Online Presentation
          </button>
        </div>

        <div className="p-5">
          {tourSubmitted ? (
            <div className="p-4 rounded-xl bg-teal-50/60 border border-teal-200 text-xs text-slate-700 space-y-2.5">
              <div className="flex items-center gap-2 text-teal-800 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {tourSubmitted.mode === 'site_visit'
                  ? 'Free Site Visit Confirmed'
                  : 'Online Presentation Scheduled'}
              </div>
              <p className="leading-relaxed">
                Booked for{' '}
                <strong className="font-mono-nums text-slate-950">
                  {tourSubmitted.scheduleText}
                </strong>{' '}
                covering{' '}
                <strong className="text-slate-950">
                  {tourSubmitted.projectsCount}{' '}
                  {tourSubmitted.projectsCount === 1 ? 'project' : 'projects'}
                </strong>
                . Our desk will share your unit cost sheet and confirmation on{' '}
                <span className="font-mono-nums font-medium text-slate-900">
                  {normalizedPhone}
                </span>
                .
              </p>
              <button
                type="button"
                onClick={() => {
                  setTourSubmitted(null);
                  setConfirmStep(false);
                }}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900 underline underline-offset-2"
              >
                Schedule another visit or presentation
              </button>
            </div>
          ) : (
            <form onSubmit={handleBookingAction} className="space-y-4">
              {/* Multi-Project Search Selector */}
              <div ref={searchBoxRef} className="relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-500">
                    Search projects
                  </label>
                  <span className="text-[11px] font-mono-nums text-slate-400">
                    {selectedProjects.length}/3 selected
                  </span>
                </div>

                <div className="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-100/80 border border-slate-200 focus-within:border-teal-700 focus-within:bg-white transition-colors flex flex-wrap items-center gap-1.5">
                  {selectedProjects.map((proj) => (
                    <span
                      key={proj.id}
                      className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-gradient-to-r from-slate-900 to-teal-800 text-white text-[11px] font-medium max-w-[180px]"
                    >
                      <span className="truncate">{proj.title}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveProject(proj.id)}
                        aria-label={`Remove ${proj.title}`}
                        className="p-0.5 rounded hover:bg-white/20 transition-colors shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}

                  <div className="flex-1 min-w-[95px] flex items-center gap-1.5">
                    <input
                      type="text"
                      value={projectSearchQuery}
                      onFocus={() => setSearchFocused(true)}
                      onChange={(e) => {
                        setProjectSearchQuery(e.target.value);
                        setSearchFocused(true);
                      }}
                      disabled={selectedProjects.length >= 3}
                      placeholder={
                        selectedProjects.length >= 3
                          ? 'Max 3 projects'
                          : 'Add more'
                      }
                      aria-label="Add more projects to tour"
                      className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-500 focus:outline-none py-1 disabled:cursor-not-allowed"
                    />
                    <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </div>
                </div>

                {searchFocused &&
                  selectedProjects.length < 3 &&
                  searchableProjects.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {searchableProjects.map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => handleAddProject(cand)}
                          className="w-full text-left px-3 py-2.5 hover:bg-teal-50/70 transition-colors flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {cand.title}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {cand.locality}, {cand.city}
                            </p>
                          </div>
                          <span className="text-[11px] font-mono-nums font-medium text-teal-800 whitespace-nowrap shrink-0">
                            {cand.priceDisplay}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
              </div>

              {/* Date & Time Picker */}
              <div>
                <label className="sr-only" htmlFor="tour-datetime-input">
                  Preferred Date and Time
                </label>
                <div className="h-11 px-3 rounded-xl bg-slate-100/80 border border-slate-200 focus-within:border-teal-700 focus-within:bg-white transition-colors flex items-center gap-2.5">
                  <Calendar className="w-4 h-4 text-slate-700 shrink-0" />
                  <input
                    id="tour-datetime-input"
                    type="datetime-local"
                    value={scheduledDateTime}
                    onChange={(e) => setScheduledDateTime(e.target.value)}
                    className="w-full bg-transparent text-xs font-mono-nums text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              {/* Preferred Configuration & Unit Cost Sheet Selector */}
              {property.flatConfigs.length > 0 && (
                <div>
                  <label
                    htmlFor="sidebar-preferred-config"
                    className="block text-[11px] font-medium text-slate-500 mb-1"
                  >
                    Unit Configuration &amp; Cost Sheet
                  </label>
                  <select
                    id="sidebar-preferred-config"
                    value={preferredConfig}
                    onChange={(e) => onPreferredConfigChange(e.target.value)}
                    className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-700 focus:bg-white"
                  >
                    {property.flatConfigs.map((cfg) => (
                      <option key={cfg.id} value={cfg.label}>
                        {cfg.label} ({cfg.priceFormatted})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Mode-Specific Radio Controls + Highlights */}
              {bookingTab === 'site_visit' ? (
                <div className="space-y-3.5 pt-1">
                  <div
                    role="radiogroup"
                    aria-label="Site visit pickup option"
                    className="flex flex-wrap items-center gap-5"
                  >
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-800">
                      <input
                        type="radio"
                        name="cab-pickup-option"
                        checked={cabOption === 'ola'}
                        onChange={() => setCabOption('ola')}
                        className="w-4 h-4 accent-teal-700 cursor-pointer"
                      />
                      <OlaBrandMark />
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700">
                      <input
                        type="radio"
                        name="cab-pickup-option"
                        checked={cabOption === 'not_required'}
                        onChange={() => setCabOption('not_required')}
                        className="w-4 h-4 accent-teal-700 cursor-pointer"
                      />
                      <span>Not Required</span>
                    </label>
                  </div>

                  <ul className="space-y-1.5 text-xs text-slate-700 pl-4 list-disc marker:text-teal-700">
                    <li>Free Pick Up &amp; Drop — Book Personal Cab</li>
                    <li>
                      Visit Your Selected{' '}
                      <span className="font-mono-nums font-semibold text-slate-900">
                        {selectedProjects.length || 1}
                      </span>{' '}
                      {selectedProjects.length === 1 ? 'Project' : 'Projects'} in One Tour
                    </li>
                    <li>Just Visit &amp; Decide Later</li>
                  </ul>
                </div>
              ) : (
                <div className="space-y-3.5 pt-1">
                  <div
                    role="radiogroup"
                    aria-label="Online presentation video platform"
                    className="grid grid-cols-3 gap-2"
                  >
                    <label
                      className={`flex items-center gap-1.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                        onlinePlatform === 'google_meet'
                          ? 'border-teal-700 bg-teal-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="online-platform-option"
                        checked={onlinePlatform === 'google_meet'}
                        onChange={() => setOnlinePlatform('google_meet')}
                        className="w-3.5 h-3.5 accent-teal-700 shrink-0"
                      />
                      <div className="flex flex-col items-center flex-1 min-w-0">
                        <GoogleMeetMark />
                        <span className="text-[10px] font-medium text-slate-700 truncate mt-0.5">
                          Google Meet
                        </span>
                      </div>
                    </label>

                    <label
                      className={`flex items-center gap-1.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                        onlinePlatform === 'teams'
                          ? 'border-teal-700 bg-teal-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="online-platform-option"
                        checked={onlinePlatform === 'teams'}
                        onChange={() => setOnlinePlatform('teams')}
                        className="w-3.5 h-3.5 accent-teal-700 shrink-0"
                      />
                      <div className="flex flex-col items-center flex-1 min-w-0">
                        <TeamsMark />
                        <span className="text-[10px] font-medium text-slate-700 truncate mt-0.5">
                          Teams
                        </span>
                      </div>
                    </label>

                    <label
                      className={`flex items-center gap-1.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                        onlinePlatform === 'zoom'
                          ? 'border-teal-700 bg-teal-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="online-platform-option"
                        checked={onlinePlatform === 'zoom'}
                        onChange={() => setOnlinePlatform('zoom')}
                        className="w-3.5 h-3.5 accent-teal-700 shrink-0"
                      />
                      <div className="flex flex-col items-center flex-1 min-w-0">
                        <ZoomMark />
                        <span className="text-[10px] font-medium text-slate-700 truncate mt-0.5">
                          Zoom
                        </span>
                      </div>
                    </label>
                  </div>

                  <ul className="space-y-1.5 text-xs text-slate-700 pl-4 list-disc marker:text-teal-700">
                    <li>Directly from Builder Salesperson</li>
                    <li>Latest Offer &amp; Payment Schemes</li>
                    <li>Live Sample Flat Tour</li>
                  </ul>
                </div>
              )}

              {/* Step 2 Contact Confirmation & Unit Notes */}
              {(confirmStep || message.trim().length > 0) && (
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="booking-phone-confirm"
                        className="text-[11px] font-medium text-slate-600"
                      >
                        Confirm Contact Phone
                      </label>
                      {confirmStep && (
                        <button
                          type="button"
                          onClick={() => setConfirmStep(false)}
                          className="text-[11px] text-slate-500 hover:text-slate-900 underline"
                        >
                          Edit options
                        </button>
                      )}
                    </div>
                    <div className="flex items-center h-9 rounded-lg border border-slate-200 bg-slate-50 focus-within:bg-white focus-within:border-teal-700 px-2.5 gap-2">
                      <span className="text-xs font-mono-nums text-slate-500 shrink-0">
                        {dialCode}
                      </span>
                      <input
                        id="booking-phone-confirm"
                        type="tel"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          if (tourError) setTourError(null);
                        }}
                        placeholder="98765 43210"
                        className="w-full bg-transparent text-xs font-mono-nums text-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="booking-notes-input"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Unit Cost Sheet / Floor Preference (Optional)
                    </label>
                    <textarea
                      id="booking-notes-input"
                      rows={2}
                      value={message}
                      onChange={(e) => onMessageChange(e.target.value)}
                      placeholder="Requesting unit cost sheet & higher floor East-facing options..."
                      className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-teal-700 resize-none"
                    />
                  </div>
                </div>
              )}

              {tourError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {tourError}
                </p>
              )}

              <button
                type="submit"
                disabled={tourSubmitting}
                className="w-full h-11 px-4 rounded-full text-xs sm:text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-60 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {confirmStep && bookingTab === 'online_presentation' && (
                  <Video className="w-4 h-4 shrink-0" />
                )}
                {!confirmStep
                  ? 'Continue Booking'
                  : !user
                    ? 'Sign In with Google to Confirm'
                    : tourSubmitting
                      ? 'Confirming Booking...'
                      : bookingTab === 'site_visit'
                        ? 'Confirm Free Site Visit'
                        : 'Confirm Online Presentation'}
              </button>
            </form>
          )}

          {/* Document provenance summary */}
          {(property.brochureFileName || property.costSheetFileName) && (
            <div className="mt-5 pt-4 border-t border-slate-200 text-[11px] text-slate-500 space-y-1">
              <p className="font-medium text-slate-700">Verified Source Documents</p>
              {property.brochureFileName && (
                <p className="truncate">Brochure: {property.brochureFileName}</p>
              )}
              {property.costSheetFileName && (
                <p className="truncate">Cost Sheet: {property.costSheetFileName}</p>
              )}
            </div>
          )}
        </div>
      </section>
    </aside>
  );
};
