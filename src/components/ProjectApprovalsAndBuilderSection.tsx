import React, { useMemo } from 'react';
import {
  ArrowUpRight,
  Building2,
  Calculator,
  Landmark,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';

export const DEFAULT_APPROVED_BANKS: string[] = [
  'ICICI Bank',
  'SBI',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'HDFC Bank',
];

export const COMMON_HOME_LOAN_BANKS: string[] = [
  'ICICI Bank',
  'SBI',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'HDFC Bank',
  'Citibank',
  'Bank of Baroda',
  'LIC Housing Finance',
  'Punjab National Bank',
  'IDFC FIRST Bank',
];

interface BankVisualSpec {
  id: string;
  displayName: string;
  subtitle?: string;
  accentColor: string;
  renderMark: () => React.ReactNode;
}

function resolveBankVisual(rawName: string): BankVisualSpec {
  const normalized = rawName.trim().toLowerCase();

  if (normalized.includes('icici')) {
    return {
      id: 'icici',
      displayName: 'ICICI Bank',
      accentColor: '#B02A30',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx="14" cy="14" r="12" fill="#F37021" />
            <circle cx="14" cy="8.5" r="2.1" fill="#FFFFFF" />
            <path
              d="M12.2 12.2H15.8V20.5H12.2V12.2Z"
              fill="#FFFFFF"
            />
          </svg>
          <span className="font-display text-sm font-bold italic tracking-tight text-[#8B1D24]">
            ICICI Bank
          </span>
        </div>
      ),
    };
  }

  if (normalized === 'sbi' || normalized.includes('state bank')) {
    return {
      id: 'sbi',
      displayName: 'SBI',
      accentColor: '#0B5394',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx="14" cy="14" r="11.5" fill="#00A1E0" />
            <circle cx="14" cy="12" r="3" fill="#FFFFFF" />
            <rect x="13" y="14.5" width="2" height="9.5" fill="#FFFFFF" />
          </svg>
          <span className="font-display text-base font-extrabold tracking-tight text-[#1A2B6D]">
            SBI
          </span>
        </div>
      ),
    };
  }

  if (normalized.includes('axis')) {
    return {
      id: 'axis',
      displayName: 'Axis Bank',
      accentColor: '#97144D',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="24" height="22" viewBox="0 0 28 24" fill="none" aria-hidden="true">
            <path d="M14 2L25 22H18.5L14 13.5L9.5 22H3L14 2Z" fill="#97144D" />
          </svg>
          <span className="font-display text-xs font-extrabold tracking-wide text-[#97144D] uppercase">
            Axis Bank
          </span>
        </div>
      ),
    };
  }

  if (normalized.includes('kotak')) {
    return {
      id: 'kotak',
      displayName: 'Kotak Mahindra Bank',
      accentColor: '#ED1C24',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="26" height="20" viewBox="0 0 32 24" fill="none" aria-hidden="true">
            <circle cx="10.5" cy="12" r="6.5" stroke="#003874" strokeWidth="3.2" />
            <circle cx="21.5" cy="12" r="6.5" stroke="#ED1C24" strokeWidth="3.2" />
            <circle cx="10.5" cy="12" r="2.2" fill="#ED1C24" />
            <circle cx="21.5" cy="12" r="2.2" fill="#003874" />
          </svg>
          <div className="leading-none text-left">
            <span className="block font-display text-xs font-extrabold text-[#ED1C24]">
              kotak
            </span>
            <span className="block text-[8.5px] font-medium text-slate-600 mt-0.5">
              Kotak Mahindra Bank
            </span>
          </div>
        </div>
      ),
    };
  }

  if (normalized.includes('hdfc')) {
    return {
      id: 'hdfc',
      displayName: 'HDFC Bank',
      accentColor: '#004C8F',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="20" height="20" fill="#ED232A" />
            <rect x="6.5" y="6.5" width="11" height="11" fill="#FFFFFF" />
            <rect x="9" y="9" width="6" height="6" fill="#004C8F" />
          </svg>
          <span className="font-display text-xs font-extrabold tracking-tight text-[#004C8F]">
            HDFC BANK
          </span>
        </div>
      ),
    };
  }

  if (normalized.includes('citi')) {
    return {
      id: 'citi',
      displayName: 'Citibank',
      accentColor: '#003B70',
      renderMark: () => (
        <div className="flex items-center gap-1.5">
          <svg width="28" height="20" viewBox="0 0 36 24" fill="none" aria-hidden="true">
            <path
              d="M6 10.5C11 4.5 23 4.5 28 10.5"
              stroke="#E1251B"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <text
              x="4"
              y="20"
              fill="#003B70"
              fontSize="13"
              fontWeight="800"
              fontFamily="sans-serif"
            >
              citi
            </text>
          </svg>
          <span className="font-display text-xs font-bold text-[#003B70]">
            bank
          </span>
        </div>
      ),
    };
  }

  if (normalized.includes('baroda') || normalized === 'bob') {
    return {
      id: 'bob',
      displayName: 'Bank of Baroda',
      accentColor: '#F26522',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="20" height="20" rx="4" fill="#F26522" />
            <path
              d="M7 7H14C15.8 7 17 8.1 17 9.6C17 10.7 16.3 11.5 15.2 11.8C16.5 12.1 17.4 13 17.4 14.3C17.4 16 16.1 17 14 17H7V7Z"
              fill="#FFFFFF"
            />
          </svg>
          <span className="font-display text-[11px] font-bold text-[#C84B11] leading-tight text-left">
            Bank of Baroda
          </span>
        </div>
      ),
    };
  }

  if (normalized.includes('lic')) {
    return {
      id: 'lic',
      displayName: 'LIC Housing Finance',
      accentColor: '#003C71',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="10" fill="#003C71" />
            <path d="M12 5L16.5 17H7.5L12 5Z" fill="#FDB913" />
          </svg>
          <span className="font-display text-[11px] font-bold text-[#003C71] leading-tight text-left">
            LIC HFL
          </span>
        </div>
      ),
    };
  }

  if (normalized.includes('pnb') || normalized.includes('punjab')) {
    return {
      id: 'pnb',
      displayName: 'Punjab National Bank',
      accentColor: '#A20A3A',
      renderMark: () => (
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-md bg-[#A20A3A] text-amber-300 font-display text-[10px] font-extrabold flex items-center justify-center shrink-0">
            pnb
          </span>
          <span className="font-display text-[11px] font-bold text-[#7A072B] truncate">
            PNB Housing
          </span>
        </div>
      ),
    };
  }

  const initials = rawName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return {
    id: normalized.replace(/[^a-z0-9]+/g, '-') || 'bank',
    displayName: rawName.trim(),
    accentColor: '#0F766E',
    renderMark: () => (
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-6 h-6 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-display text-[10px] font-bold flex items-center justify-center shrink-0">
          {initials || 'BK'}
        </span>
        <span className="font-display text-xs font-semibold text-slate-900 truncate">
          {rawName.trim()}
        </span>
      </div>
    ),
  };
}

function getDeveloperMonogram(developer: string): string {
  const words = developer
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'DE';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

interface ProjectApprovalsAndBuilderSectionProps {
  property: PropertyRecord;
  allProperties?: PropertyRecord[];
  onOpenMortgageTab?: () => void;
  onSelectPeerProperty?: (property: PropertyRecord) => void;
}

export const ProjectApprovalsAndBuilderSection: React.FC<
  ProjectApprovalsAndBuilderSectionProps
> = ({
  property,
  allProperties = [],
  onOpenMortgageTab,
  onSelectPeerProperty,
}) => {
  const hasExplicitBanks =
    Array.isArray(property.approvedBanks) && property.approvedBanks.length > 0;

  const approvedBanks = useMemo(() => {
    if (hasExplicitBanks) {
      return property.approvedBanks!;
    }
    return DEFAULT_APPROVED_BANKS;
  }, [hasExplicitBanks, property.approvedBanks]);

  // Gather all properties by the same developer to derive live locations & peer links
  const developerPortfolio = useMemo(() => {
    const devKey = property.developer.trim().toLowerCase();
    const pool = allProperties.length > 0 ? allProperties : [property];
    return pool.filter((p) => p.developer.trim().toLowerCase() === devKey);
  }, [allProperties, property]);

  const developerLocations = useMemo(() => {
    const locationSet = new Set<string>();
    if (Array.isArray(property.builderLocations)) {
      property.builderLocations.forEach((loc) => {
        const clean = loc.trim();
        if (clean) locationSet.add(clean);
      });
    }
    developerPortfolio.forEach((p) => {
      if (p.city?.trim()) locationSet.add(p.city.trim());
    });
    if (property.city?.trim()) {
      locationSet.add(property.city.trim());
    }
    return Array.from(locationSet);
  }, [property.builderLocations, property.city, developerPortfolio]);

  const siblingProjects = useMemo(
    () => developerPortfolio.filter((p) => p.id !== property.id),
    [developerPortfolio, property.id]
  );

  const experienceDisplay = useMemo(() => {
    if (
      property.builderExperienceYears &&
      property.builderExperienceYears > 0
    ) {
      return `${property.builderExperienceYears} ${
        property.builderExperienceYears === 1 ? 'year' : 'years'
      }`;
    }
    return '10+ years';
  }, [property.builderExperienceYears]);

  const builderSummaryText = useMemo(() => {
    if (property.builderAbout?.trim()) {
      return property.builderAbout.trim();
    }
    const assetTypes = Array.from(
      new Set(developerPortfolio.map((p) => p.propertyType))
    );
    const assetPhrase =
      assetTypes.length > 0
        ? assetTypes.join(', ').toLowerCase()
        : property.propertyType.toLowerCase();
    const cityPhrase =
      developerLocations.length > 1
        ? developerLocations.join(', ')
        : property.city;

    return `${property.developer} delivers RERA-compliant ${assetPhrase} developments across ${cityPhrase}, combining architectural planning, transparent milestone schedules, and bank-approved home loan frameworks. ${
      property.title
    } in ${property.locality} reflects their focus on long-term livability, clear title documentation, and structured construction execution.`;
  }, [
    property.builderAbout,
    property.developer,
    property.propertyType,
    property.city,
    property.title,
    property.locality,
    developerPortfolio,
    developerLocations,
  ]);

  const monogram = useMemo(
    () => getDeveloperMonogram(property.developer),
    [property.developer]
  );

  return (
    <div className="space-y-6 pt-4 border-t border-slate-100">
      {/* 1. Project Approved By (Bank Loan Approvals) */}
      <section className="rounded-xl border border-slate-200 overflow-hidden bg-white">
        <div className="px-4 py-3 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-950">
              Project Approved By
            </h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-slate-500">
              {hasExplicitBanks
                ? 'APF Approved Home Loan Partners'
                : 'Standard RERA-Linked Home Loan Partners'}
            </span>
            {onOpenMortgageTab && (
              <button
                type="button"
                onClick={onOpenMortgageTab}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                <Calculator className="w-3.5 h-3.5" />
                Calculate EMI
              </button>
            )}
          </div>
        </div>

        <div className="p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {approvedBanks.map((bankName) => {
              const spec = resolveBankVisual(bankName);
              return (
                <button
                  key={bankName}
                  type="button"
                  onClick={onOpenMortgageTab}
                  title={`Estimate home loan EMI with ${spec.displayName}`}
                  className="h-16 px-3 rounded-xl border border-slate-200 bg-white hover:border-teal-700 hover:bg-slate-50/60 transition-colors flex items-center justify-center text-center"
                >
                  {spec.renderMark()}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Builder Profile & About Builder Section */}
      <section className="rounded-xl border border-slate-200 overflow-hidden bg-white">
        <div className="px-4 py-3 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-950">
              Builder Profile · About {property.developer}
            </h3>
          </div>
          {property.reraId && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              RERA Registered Promoter
            </span>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            {/* Left Builder Profile Column: Identity & Experience */}
            <div className="sm:col-span-4 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Builder Profile
              </p>
              <p className="text-xs font-semibold text-slate-900">
                {property.developer}
              </p>
              <div className="h-20 px-4 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-slate-950 text-white font-display text-xs font-bold flex items-center justify-center shrink-0 tracking-wider">
                  {monogram}
                </div>
                <span className="font-display text-xs font-bold uppercase tracking-[0.12em] text-slate-800 line-clamp-2 text-left">
                  {property.developer}
                </span>
              </div>
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600">Experience</span>
                <span className="font-mono-nums font-bold text-teal-800">
                  {experienceDisplay}
                </span>
              </div>
            </div>

            {/* Right Locations & Portfolio Footprint */}
            <div className="sm:col-span-8 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    Operating Locations
                  </p>
                  <p className="text-xs font-semibold text-slate-900 mt-1">
                    {developerLocations.join(' · ')}
                  </p>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-[11px] font-medium text-slate-500">
                    Portfolio Footprint
                  </p>
                  <p className="font-mono-nums text-xs font-semibold text-slate-900 mt-1">
                    {developerPortfolio.length}{' '}
                    {developerPortfolio.length === 1
                      ? 'Active Project'
                      : 'Active Projects'}{' '}
                    · {property.propertyType}
                  </p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {builderSummaryText}
              </p>
            </div>
          </div>

          {siblingProjects.length > 0 && onSelectPeerProperty && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Other Developments by {property.developer}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {siblingProjects.slice(0, 4).map((peer) => (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={() => onSelectPeerProperty(peer)}
                    className="text-left p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {peer.title}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {peer.locality}, {peer.city} · {peer.priceDisplay}
                      </p>
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
