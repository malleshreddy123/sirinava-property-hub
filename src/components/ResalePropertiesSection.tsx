import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  MapPin,
  Phone,
  Search,
  X,
} from 'lucide-react';
import {
  PropertyMediaItem,
  PropertyRecord,
  PropertyUnitItem,
} from '../types/property';
import { classifyDisplaySectionForMedia } from '../utils/brochureSections';

interface ResalePropertiesSectionProps {
  property: PropertyRecord;
  resaleUnits: PropertyUnitItem[];
  peerResaleListings?: PropertyRecord[];
  propertyMedia?: PropertyMediaItem[];
  onCallUnit?: (unit: PropertyUnitItem) => void;
  onSelectUnit?: (unit: PropertyUnitItem) => void;
  onViewUnitFloorPlan?: (unit: PropertyUnitItem) => void;
  onSelectPeerProperty?: (property: PropertyRecord) => void;
  onCallPeerProperty?: (property: PropertyRecord) => void;
  isDarkTheme?: boolean;
  className?: string;
}

interface NormalizedResaleItem {
  id: string;
  source: 'unit' | 'peer';
  unit?: PropertyUnitItem;
  peerProperty?: PropertyRecord;
  price: number;
  priceLabel: string;
  byLine: string;
  postedLabel: string;
  postedTimestampMs: number;
  optionKey: string;
  specSummary: string;
  unitHeading: string;
  thumbnailUrl?: string;
}

function parseTimestampMs(raw: unknown): number {
  if (!raw) return 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof raw === 'object') {
    const obj = raw as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const ms = obj.toDate().getTime();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    const secs =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
          ? obj._seconds
          : null;
    if (secs !== null && Number.isFinite(secs) && secs > 0) {
      return secs * 1000;
    }
  }
  return 0;
}

function getDayOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatPostedOnLabel(timestampMs: number): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) {
    return 'Posted recently';
  }
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return 'Posted recently';
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const itemDayStart = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.round((todayStart - itemDayStart) / 86_400_000);

  if (diffDays === 0) return 'Posted on Today';
  if (diffDays === 1) return 'Posted on Yesterday';

  const dayStr = getDayOrdinal(date.getDate());
  const monthStr = SHORT_MONTHS[date.getMonth()] || 'Jan';
  return `Posted on ${dayStr} ${monthStr}, ${date.getFullYear()}`;
}

function formatResaleCardPrice(
  amount: number,
  formatted?: string,
  currency = 'INR'
): string {
  if (Number.isFinite(amount) && amount > 0) {
    if (currency === 'INR') {
      if (amount >= 10_000_000) {
        const cr = Number((amount / 10_000_000).toFixed(2));
        return `₹ ${cr} Cr`;
      }
      if (amount >= 100_000) {
        const lac = Number((amount / 100_000).toFixed(2));
        return `₹ ${lac} L`;
      }
      return `₹ ${Math.round(amount).toLocaleString('en-IN')}`;
    }
    const symbol =
      currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : `${currency} `;
    if (amount >= 1_000_000) {
      return `${symbol} ${Number((amount / 1_000_000).toFixed(2))}M`;
    }
    if (amount >= 1_000) {
      return `${symbol} ${Math.round(amount / 1_000)}K`;
    }
    return `${symbol} ${Math.round(amount).toLocaleString('en-US')}`;
  }

  const clean = (formatted || '').trim();
  if (!clean || /on request/i.test(clean)) return 'Price on Request';
  return clean.replace(/^₹\s*/, '₹ ').replace(/\.00(\s*(?:Cr|L)\b)/i, '$1');
}

function deriveOptionKey(
  bhk?: string,
  configLabel?: string,
  unitCategory?: string,
  plotSizeSqYards?: number
): string {
  const bhkText = (bhk || '').trim();
  const bhkMatch = bhkText.match(/(\d+(?:\.\d+)?)\s*BHK/i);
  if (bhkMatch) return `${bhkMatch[1]} BHK`;

  const cfgMatch = (configLabel || '').match(/(\d+(?:\.\d+)?)\s*BHK/i);
  if (cfgMatch) return `${cfgMatch[1]} BHK`;

  if (plotSizeSqYards && plotSizeSqYards > 0) {
    return `${Math.round(plotSizeSqYards)} Sq.Yds`;
  }
  if (bhkText) return bhkText;
  if (unitCategory && unitCategory.trim()) return unitCategory.trim();
  return 'Other';
}

function deriveSellerByLine(ownerName?: string, notes?: string): string {
  const cleanOwner = (ownerName || '').trim();
  if (cleanOwner) {
    if (/^(dealer|broker|agent|realtor|channel\s*partner)$/i.test(cleanOwner)) {
      return 'By Dealer';
    }
    if (/^(owner|landlord|self)$/i.test(cleanOwner)) {
      return 'By Owner';
    }
    return `By ${cleanOwner}`;
  }

  if (notes && /\b(dealer|broker|agent|realtor|channel\s*partner)\b/i.test(notes)) {
    return 'By Dealer';
  }
  return 'By Owner';
}

function extractImageUrlFromNotes(notes?: string): string | undefined {
  if (!notes) return undefined;
  const match = notes.match(
    /https?:\/\/[^\s"'<>]+?\.(?:jpg|jpeg|png|webp|avif)(?:\?[^\s"'<>]*)?/i
  );
  return match?.[0];
}

const BuildingIllustrationThumb: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg
    viewBox="0 0 96 74"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect width="96" height="74" fill="#EEF2F6" />
    {/* Subtle ground shadow */}
    <ellipse cx="48" cy="60.5" rx="28" ry="2.2" fill="#DCE3EC" />

    {/* Center apartment tower */}
    <rect x="33" y="18" width="28" height="42" rx="1.5" fill="#BFC9D6" />
    <rect x="37" y="13" width="20" height="5" rx="1" fill="#CDD6E2" />
    <rect x="42" y="10" width="10" height="3" rx="0.8" fill="#D8E0EA" />

    {/* Window grid on tower */}
    <g fill="#F8FAFC" opacity="0.9">
      <rect x="37" y="23" width="3.5" height="4" rx="0.4" />
      <rect x="45.2" y="23" width="3.5" height="4" rx="0.4" />
      <rect x="53.5" y="23" width="3.5" height="4" rx="0.4" />

      <rect x="37" y="30" width="3.5" height="4" rx="0.4" />
      <rect x="45.2" y="30" width="3.5" height="4" rx="0.4" />
      <rect x="53.5" y="30" width="3.5" height="4" rx="0.4" />

      <rect x="37" y="37" width="3.5" height="4" rx="0.4" />
      <rect x="45.2" y="37" width="3.5" height="4" rx="0.4" />
      <rect x="53.5" y="37" width="3.5" height="4" rx="0.4" />

      <rect x="37" y="44" width="3.5" height="4" rx="0.4" />
      <rect x="45.2" y="44" width="3.5" height="4" rx="0.4" />
      <rect x="53.5" y="44" width="3.5" height="4" rx="0.4" />
    </g>

    {/* Entrance lobby cutout */}
    <rect x="44" y="52" width="6" height="8" rx="0.6" fill="#94A3B8" />

    {/* Left green tree */}
    <rect x="27" y="51" width="2" height="9" rx="0.6" fill="#64748B" />
    <circle cx="28" cy="48" r="6.2" fill="#4ADE80" />
    <circle cx="25.5" cy="49.5" r="4" fill="#22C55E" opacity="0.85" />

    {/* Right green tree */}
    <rect x="65" y="52.5" width="2" height="7.5" rx="0.6" fill="#64748B" />
    <circle cx="66" cy="50" r="5" fill="#4ADE80" />
    <circle cx="68" cy="51.2" r="3.4" fill="#22C55E" opacity="0.85" />
  </svg>
);

const ResaleCardThumbnail: React.FC<{
  thumbnailUrl?: string;
  alt: string;
}> = ({ thumbnailUrl, alt }) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (!thumbnailUrl || imgFailed) {
    return <BuildingIllustrationThumb className="w-full h-full" />;
  }

  return (
    <img
      src={thumbnailUrl}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className="w-full h-full object-cover"
    />
  );
};

export const ResalePropertiesSection: React.FC<ResalePropertiesSectionProps> = ({
  property,
  resaleUnits,
  peerResaleListings = [],
  propertyMedia = [],
  onCallUnit,
  onSelectUnit,
  onViewUnitFloorPlan,
  onSelectPeerProperty,
  onCallPeerProperty,
  isDarkTheme = false,
  className = '',
}) => {
  const [selectedOption, setSelectedOption] = useState<string>('ALL');
  const [showAllModal, setShowAllModal] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const carouselRef = useRef<HTMLDivElement | null>(null);

  // Reset filter when navigating between projects
  useEffect(() => {
    setSelectedOption('ALL');
    setShowAllModal(false);
    setModalSearch('');
  }, [property.id]);

  // Index interior/unit-specific photos from property media if explicitly labeled
  const interiorMediaByConfig = useMemo(() => {
    const map = new Map<string, string>();
    const interiorPhotos: string[] = [];

    for (const m of propertyMedia) {
      if (!m.imageUrl || m.category !== 'elevation') continue;
      const section = classifyDisplaySectionForMedia(m, property.propertyType);
      if (m.flatConfigLabel) {
        const key = m.flatConfigLabel.toLowerCase().trim();
        if (!map.has(key)) map.set(key, m.imageUrl);
      }
      if (section === 'model_flat_interior') {
        interiorPhotos.push(m.imageUrl);
      }
    }
    return { map, interiorPhotos };
  }, [propertyMedia, property.propertyType]);

  const allItems: NormalizedResaleItem[] = useMemo(() => {
    const items: NormalizedResaleItem[] = [];
    const seenIds = new Set<string>();
    const currency = property.currency || 'INR';

    const activeUnits = resaleUnits.filter(
      (u) => u.sellerType === 'Resale' && u.status !== 'sold'
    );

    activeUnits.forEach((unit, idx) => {
      if (seenIds.has(unit.id)) return;
      seenIds.add(unit.id);

      const tsMs =
        parseTimestampMs(unit.updatedAt) || parseTimestampMs(unit.createdAt);
      const optionKey = deriveOptionKey(
        unit.bhk,
        unit.configLabel,
        unit.unitCategory,
        unit.plotSizeSqYards
      );
      const areaLabel =
        unit.plotSizeSqYards && unit.plotSizeSqYards > 0
          ? `${unit.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds`
          : unit.areaSqFt > 0
            ? `${unit.areaSqFt.toLocaleString('en-IN')} sq.ft.`
            : '';

      const notesImg = extractImageUrlFromNotes(unit.notes);
      const cfgKey = (unit.configLabel || '').toLowerCase().trim();
      const bhkKey = (unit.bhk || '').toLowerCase().trim();
      const matchedCfgImg =
        interiorMediaByConfig.map.get(cfgKey) ||
        interiorMediaByConfig.map.get(bhkKey);

      const floorLabel =
        unit.floorNumber > 0 ? `Floor ${unit.floorNumber}` : '';
      const specParts = [
        optionKey,
        areaLabel,
        unit.blockName,
        floorLabel,
        unit.facing ? `${unit.facing} Facing` : '',
      ].filter(Boolean);

      items.push({
        id: `unit-${unit.id}`,
        source: 'unit',
        unit,
        price: unit.price,
        priceLabel: formatResaleCardPrice(
          unit.price,
          unit.priceFormatted,
          currency
        ),
        byLine: deriveSellerByLine(unit.ownerName, unit.notes),
        postedLabel: formatPostedOnLabel(tsMs),
        postedTimestampMs: tsMs || idx,
        optionKey,
        specSummary: specParts.join(' · '),
        unitHeading: unit.unitNumber
          ? `${unit.unitNumber}${unit.blockName ? ` · ${unit.blockName}` : ''}`
          : optionKey,
        thumbnailUrl: notesImg || matchedCfgImg,
      });
    });

    peerResaleListings.forEach((peer, idx) => {
      if (seenIds.has(peer.id)) return;
      seenIds.add(peer.id);

      const tsMs =
        parseTimestampMs(peer.updatedAt) || parseTimestampMs(peer.createdAt);
      const peerBhk = peer.bhkOptions?.[0] || peer.flatConfigs?.[0]?.bhk || '';
      const optionKey = deriveOptionKey(
        peerBhk,
        peer.flatConfigs?.[0]?.label,
        peer.propertyType,
        peer.flatConfigs?.[0]?.plotSizeSqYards
      );
      const priceVal = peer.minPrice || peer.flatConfigs?.[0]?.allInclusivePrice || 0;
      const areaLabel =
        peer.minAreaSqFt > 0
          ? `${peer.minAreaSqFt.toLocaleString('en-IN')} sq.ft.`
          : '';
      const sellerHint =
        peer.developer &&
        peer.developer.trim().toLowerCase() !== property.developer.trim().toLowerCase()
          ? peer.developer
          : /\b(dealer|broker|agent)\b/i.test(peer.description || '')
            ? 'Dealer'
            : 'Owner';

      items.push({
        id: `peer-${peer.id}`,
        source: 'peer',
        peerProperty: peer,
        price: priceVal,
        priceLabel: formatResaleCardPrice(
          priceVal,
          peer.priceDisplay,
          peer.currency || currency
        ),
        byLine: deriveSellerByLine(sellerHint, peer.description),
        postedLabel: formatPostedOnLabel(tsMs),
        postedTimestampMs: tsMs || idx,
        optionKey,
        specSummary: [optionKey, areaLabel, peer.locality].filter(Boolean).join(' · '),
        unitHeading: peer.title,
        thumbnailUrl: peer.coverImage || undefined,
      });
    });

    // Sort newest first, keeping deterministic stability
    return items.sort((a, b) => b.postedTimestampMs - a.postedTimestampMs);
  }, [
    resaleUnits,
    peerResaleListings,
    property.currency,
    property.developer,
    interiorMediaByConfig,
  ]);

  const availableOptions = useMemo(() => {
    const unique = Array.from(
      new Set(allItems.map((item) => item.optionKey).filter(Boolean))
    );
    return unique.sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [allItems]);

  const filteredCarouselItems = useMemo(() => {
    if (selectedOption === 'ALL') return allItems;
    return allItems.filter((item) => item.optionKey === selectedOption);
  }, [allItems, selectedOption]);

  const modalFilteredItems = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    return filteredCarouselItems.filter((item) => {
      if (!q) return true;
      return `${item.unitHeading} ${item.priceLabel} ${item.byLine} ${item.specSummary} ${
        item.unit?.notes || ''
      }`
        .toLowerCase()
        .includes(q);
    });
  }, [filteredCarouselItems, modalSearch]);

  const updateScrollButtons = useCallback(() => {
    const el = carouselRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 12);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 12);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = carouselRef.current;
    if (!el) return;
    const handleResize = () => updateScrollButtons();
    window.addEventListener('resize', handleResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleResize);
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      ro?.disconnect();
    };
  }, [filteredCarouselItems.length, updateScrollButtons]);

  if (allItems.length === 0) {
    return null;
  }

  const scrollCarousel = (direction: 'left' | 'right') => {
    const el = carouselRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'right' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  const handleCardInspect = (item: NormalizedResaleItem) => {
    if (item.source === 'unit' && item.unit) {
      if (onSelectUnit) {
        onSelectUnit(item.unit);
      } else if (onCallUnit) {
        onCallUnit(item.unit);
      } else {
        setShowAllModal(true);
      }
      return;
    }
    if (item.source === 'peer' && item.peerProperty) {
      if (onSelectPeerProperty) {
        onSelectPeerProperty(item.peerProperty);
      } else if (onCallPeerProperty) {
        onCallPeerProperty(item.peerProperty);
      }
    }
  };

  const handleCardPhoneClick = (
    e: React.MouseEvent,
    item: NormalizedResaleItem
  ) => {
    e.stopPropagation();
    if (item.source === 'unit' && item.unit) {
      if (onCallUnit) {
        onCallUnit(item.unit);
      } else if (onSelectUnit) {
        onSelectUnit(item.unit);
      } else {
        setShowAllModal(true);
      }
      return;
    }
    if (item.source === 'peer' && item.peerProperty) {
      if (onCallPeerProperty) {
        onCallPeerProperty(item.peerProperty);
      } else if (onSelectPeerProperty) {
        onSelectPeerProperty(item.peerProperty);
      }
    }
  };

  const headingColor = isDarkTheme ? 'text-[#F5F2EB]' : 'text-[#091E42]';
  const mutedColor = isDarkTheme ? 'text-[#A6A095]' : 'text-slate-500';
  const selectColor = isDarkTheme
    ? 'text-[#F5F2EB] bg-transparent'
    : 'text-[#091E42] bg-transparent';
  const linkColor = isDarkTheme
    ? 'text-sky-400 hover:text-sky-300'
    : 'text-[#0071BC] hover:text-[#005B99]';

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Header Row matching reference marketplace layout */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <h2
            className={`font-display text-lg sm:text-[20px] font-bold tracking-tight leading-snug ${headingColor}`}
          >
            Resale Properties in this project
          </h2>
          <div className="flex items-center gap-1.5 text-xs sm:text-sm">
            <span className={mutedColor}>Showing for</span>
            <div className="relative inline-flex items-center">
              <select
                aria-label="Filter resale properties by configuration"
                value={selectedOption}
                onChange={(e) => setSelectedOption(e.target.value)}
                className={`appearance-none pr-5 pl-0.5 py-0.5 text-xs sm:text-sm font-bold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071BC] rounded ${selectColor}`}
              >
                <option value="ALL" className="text-slate-900 bg-white">
                  All Options
                </option>
                {availableOptions.map((opt) => (
                  <option key={opt} value={opt} className="text-slate-900 bg-white">
                    {opt}
                  </option>
                ))}
              </select>
              <ChevronDown
                className={`w-4 h-4 pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 ${headingColor}`}
              />
            </div>
          </div>
        </div>

        <div className="sm:text-right shrink-0 space-y-0.5">
          <button
            type="button"
            onClick={() => setShowAllModal(true)}
            className={`inline-flex items-center gap-1.5 text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071BC] rounded ${linkColor}`}
          >
            <span>
              View all {filteredCarouselItems.length}{' '}
              {filteredCarouselItems.length === 1 ? 'Property' : 'Properties'}
            </span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </button>
          <p className={`text-xs sm:text-sm ${mutedColor}`}>
            in {property.title} for Resale
          </p>
        </div>
      </div>

      {/* Horizontal Carousel Row */}
      <div className="relative">
        <div
          ref={carouselRef}
          onScroll={updateScrollButtons}
          className="flex items-stretch gap-4 overflow-x-auto pb-1.5 scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {filteredCarouselItems.map((item) => (
            <article
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={() => handleCardInspect(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCardInspect(item);
                }
              }}
              aria-label={`${item.priceLabel}, ${item.byLine}, ${item.postedLabel}, ${item.specSummary}`}
              title={`${item.unitHeading}${item.specSummary ? ` · ${item.specSummary}` : ''}`}
              className="group w-[300px] sm:w-[344px] shrink-0 bg-white border border-slate-200 hover:border-[#0071BC]/65 rounded-lg p-3.5 flex items-center gap-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071BC]"
            >
              <div className="w-[88px] h-[68px] rounded-md overflow-hidden shrink-0 bg-[#EEF2F6]">
                <ResaleCardThumbnail
                  thumbnailUrl={item.thumbnailUrl}
                  alt={`${property.title} ${item.unitHeading} resale`}
                />
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-mono-nums text-[15px] sm:text-base font-bold text-[#091E42] leading-snug truncate">
                  {item.priceLabel}
                </p>
                <p className="text-[13px] text-slate-500 leading-snug truncate">
                  {item.byLine}
                </p>
                <p className="text-[13px] text-slate-500 leading-snug truncate">
                  {item.postedLabel}
                </p>
              </div>

              <button
                type="button"
                onClick={(e) => handleCardPhoneClick(e, item)}
                aria-label={`Contact seller for ${item.unitHeading} (${item.priceLabel})`}
                title={`Call / Enquire about ${item.unitHeading}`}
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0071BC] hover:bg-sky-50 text-[#0071BC] flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071BC]"
              >
                <Phone className="w-4 h-4 fill-[#0071BC]" />
              </button>
            </article>
          ))}
        </div>

        {/* Left floating scroll arrow */}
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollCarousel('left')}
            aria-label="Scroll resale properties left"
            className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-white border border-slate-200 text-[#091E42] hover:border-[#0071BC] hover:text-[#0071BC] shadow-md absolute left-1.5 top-1/2 -translate-y-1/2 z-10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071BC]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}

        {/* Right circular blue floating scroll arrow matching screenshot */}
        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollCarousel('right')}
            aria-label="Scroll resale properties right"
            className="flex items-center justify-center w-11 h-11 rounded-full bg-[#0071BC] hover:bg-[#005B99] text-white shadow-lg absolute right-1.5 top-1/2 -translate-y-1/2 z-10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0071BC]"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* View All Resale Properties Modal */}
      {showAllModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`All resale properties in ${property.title}`}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
          onClick={() => setShowAllModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[88vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold text-[#091E42]">
                  All Resale Properties in {property.title}
                </h3>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-[#0071BC] shrink-0" />
                  <span>
                    {property.locality}, {property.city} · {modalFilteredItems.length}{' '}
                    {modalFilteredItems.length === 1 ? 'listing' : 'listings'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllModal(false)}
                aria-label="Close all resale properties dialog"
                className="w-9 h-9 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter bar inside modal */}
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Search by unit number, BHK, tower, dealer or owner..."
                  className="w-full h-9 pl-9 pr-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0071BC]"
                />
              </div>
              <select
                aria-label="Filter all resale listings by option"
                value={selectedOption}
                onChange={(e) => setSelectedOption(e.target.value)}
                className="h-9 px-3 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-[#091E42] focus:outline-none focus:border-[#0071BC]"
              >
                <option value="ALL">All Options ({allItems.length})</option>
                {availableOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            {/* Grid of all resale items */}
            <div className="flex-1 overflow-y-auto p-5">
              {modalFilteredItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No resale units match your current filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {modalFilteredItems.map((item) => (
                    <div
                      key={`modal-${item.id}`}
                      className="bg-white border border-slate-200 hover:border-[#0071BC]/60 rounded-xl p-3.5 flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-[88px] h-[68px] rounded-md overflow-hidden shrink-0 bg-[#EEF2F6]">
                          <ResaleCardThumbnail
                            thumbnailUrl={item.thumbnailUrl}
                            alt={`${property.title} ${item.unitHeading} resale`}
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-mono-nums text-base font-bold text-[#091E42] truncate">
                              {item.priceLabel}
                            </p>
                            <span className="text-[11px] font-semibold text-slate-700 truncate">
                              {item.unitHeading}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 truncate">
                            {item.specSummary}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {item.byLine} · {item.postedLabel}
                          </p>
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {item.source === 'unit' &&
                            item.unit &&
                            onViewUnitFloorPlan && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowAllModal(false);
                                  onViewUnitFloorPlan(item.unit!);
                                }}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:border-[#0071BC] text-[11px] font-medium text-slate-700 hover:text-[#0071BC] inline-flex items-center gap-1 transition-colors"
                              >
                                <Layers className="w-3.5 h-3.5" />
                                Floor Plan
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => {
                              setShowAllModal(false);
                              handleCardInspect(item);
                            }}
                            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:border-[#0071BC] text-[11px] font-medium text-slate-700 hover:text-[#0071BC] inline-flex items-center gap-1 transition-colors"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            {item.source === 'unit' ? 'Cost Sheet' : 'Inspect'}
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            setShowAllModal(false);
                            handleCardPhoneClick(e, item);
                          }}
                          className="h-8 px-3 rounded-lg bg-[#0071BC] hover:bg-[#005B99] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5 fill-white" />
                          Contact Seller
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
