import React, { useState } from 'react';
import {
  Bookmark,
  Building2,
  Calendar,
  Check,
  GitCompareArrows,
  Globe,
  LocateFixed,
  MapPin,
  Maximize2,
  MessageCircle,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  buildProjectWhatsAppUrl,
  formatCurrencyPerSqFt,
  formatPropertyPossessionMonthYear,
  formatPropertyScaleParts,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { useCleanElevationImage } from '../hooks/useCleanElevationImage';
import { getCanonicalProjectPath } from '../utils/seoManager';
import { buildDescriptivePropertyImageAlt } from '../utils/seoMeta';
import { PropertyConfigMatrix } from './PropertyConfigMatrix';

interface SplitPropertyListCardProps {
  property: PropertyRecord;
  isSaved: boolean;
  isSelectedForCompare?: boolean;
  compareDisabled?: boolean;
  isHighlighted?: boolean;
  matchReason?: string;
  onToggleSave: (property: PropertyRecord) => void;
  onToggleCompare?: (property: PropertyRecord) => void;
  onSelect: (property: PropertyRecord) => void;
  onFocusOnMap?: (property: PropertyRecord) => void;
  onOpenWebsite?: (property: PropertyRecord) => void;
  onHover?: (propertyId: string | null) => void;
}

export const SplitPropertyListCard: React.FC<SplitPropertyListCardProps> = ({
  property,
  isSaved,
  isSelectedForCompare = false,
  compareDisabled = false,
  isHighlighted = false,
  matchReason,
  onToggleSave,
  onToggleCompare,
  onSelect,
  onFocusOnMap,
  onOpenWebsite,
  onHover,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanCoverImage = useCleanElevationImage(property.coverImage, {
    targetAspect: 16 / 10,
  });

  const rateSummary = getPropertyRatePerSqFt(property);
  const primaryRate =
    Number.isFinite(rateSummary.minRate) && rateSummary.minRate > 0
      ? rateSummary.minRate
      : rateSummary.avgRate;

  const statusTextClass =
    property.possessionStatus === 'New Launch'
      ? 'text-indigo-700'
      : property.possessionStatus === 'Ready to Move'
        ? 'text-emerald-800'
        : 'text-amber-800';

  const displayMetrics = getSanitizedPropertyMetrics(property);

  const areaRangeText =
    property.propertyType === 'Plot'
      ? (() => {
          const sqYds = (property.flatConfigs || [])
            .map((c) => Number(c.plotSizeSqYards))
            .filter((n) => Number.isFinite(n) && n > 0);
          if (sqYds.length > 0) {
            const minYd = Math.min(...sqYds);
            const maxYd = Math.max(...sqYds);
            return minYd === maxYd
              ? `${minYd.toLocaleString('en-IN')} Sq.Yds`
              : `${minYd.toLocaleString('en-IN')} – ${maxYd.toLocaleString('en-IN')} Sq.Yds`;
          }
          const minYd = Math.round(displayMetrics.minAreaSqFt / 9);
          const maxYd = Math.round(displayMetrics.maxAreaSqFt / 9);
          return minYd > 0
            ? `${minYd.toLocaleString('en-IN')} – ${maxYd.toLocaleString('en-IN')} Sq.Yds`
            : displayMetrics.minAreaSqFt > 0
              ? `${displayMetrics.minAreaSqFt.toLocaleString('en-IN')} – ${displayMetrics.maxAreaSqFt.toLocaleString('en-IN')} sq.ft.`
              : 'Size on Request';
        })()
      : displayMetrics.minAreaSqFt > 0
        ? displayMetrics.minAreaSqFt === displayMetrics.maxAreaSqFt
          ? `${displayMetrics.minAreaSqFt.toLocaleString('en-IN')} sq.ft.`
          : `${displayMetrics.minAreaSqFt.toLocaleString('en-IN')} – ${displayMetrics.maxAreaSqFt.toLocaleString('en-IN')} sq.ft.`
        : 'Size on Request';

  const scaleParts = formatPropertyScaleParts(property);
  const possessionMonthYear = formatPropertyPossessionMonthYear(property);
  const whatsappUrl = buildProjectWhatsAppUrl(property);

  return (
    <article
      onMouseEnter={() => onHover?.(property.id)}
      onMouseLeave={() => onHover?.(null)}
      className={`group bg-white rounded-2xl border transition-all duration-150 overflow-hidden flex flex-col ${
        isSelectedForCompare
          ? 'border-teal-700 ring-2 ring-teal-700/15 shadow-sm'
          : isHighlighted
            ? 'border-teal-700 shadow-md bg-teal-50/10'
            : 'border-slate-200/90 hover:border-slate-300 hover:shadow-sm'
      }`}
    >
      {/* Full 16:10 Architectural Elevation Header */}
      <div
        onClick={() => onSelect(property)}
        role="button"
        tabIndex={0}
        aria-label={`View full details for ${property.title}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(property);
          }
        }}
        className="relative aspect-[16/10] w-full bg-slate-100 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700"
      >
        {!imgFailed && cleanCoverImage ? (
          <>
            <img
              src={cleanCoverImage}
              alt={buildDescriptivePropertyImageAlt(property, 'elevation')}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-[center_35%] transition-transform duration-300 group-hover:scale-[1.02]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-slate-950/25 via-slate-950/5 to-transparent"
            />
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400 p-4 text-center">
            <Building2 className="w-7 h-7 mb-1.5" />
            <span className="text-xs font-medium text-slate-500 line-clamp-2">
              {property.title}
            </span>
          </div>
        )}

        <button
          type="button"
          aria-label={isSaved ? 'Remove from saved' : 'Save property'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(property);
          }}
          className={`absolute top-3 right-3 w-8 h-8 rounded-xl flex items-center justify-center transition-colors border backdrop-blur-xs ${
            isSaved
              ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
              : 'bg-white/95 border-slate-200/90 text-slate-700 hover:text-teal-700'
          }`}
        >
          <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>

      {/* Project Details & Unclipped Action Bar */}
      <div className="p-4 flex-1 min-w-0 flex flex-col justify-between gap-3">
        <div
          onClick={() => onSelect(property)}
          role="button"
          tabIndex={0}
          aria-label={`Open ${property.title} project details`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(property);
            }
          }}
          className="cursor-pointer min-w-0 rounded-md space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
        >
          <div>
            {/* Quiet unboxed kicker + rate/sq.ft. */}
            <div className="flex items-center justify-between gap-2 text-xs leading-tight">
              <div className="flex items-center gap-1.5 min-w-0 text-slate-500">
                <span className="truncate font-medium">{property.propertyType}</span>
                <span aria-hidden="true" className="text-slate-300 shrink-0">
                  ·
                </span>
                <span className={`font-semibold whitespace-nowrap shrink-0 ${statusTextClass}`}>
                  {property.possessionStatus}
                </span>
              </div>
              {primaryRate > 0 && Number.isFinite(primaryRate) && (
                <span className="font-mono-nums text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                  {formatCurrencyPerSqFt(primaryRate, property.currency)}
                </span>
              )}
            </div>

            {/* Dedicated Focal Title */}
            <h3 className="font-display text-[17px] font-semibold text-slate-950 leading-snug truncate mt-1 group-hover:text-teal-800 transition-colors">
              <a
                href={getCanonicalProjectPath(property.id)}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelect(property);
                  }
                }}
                className="hover:underline focus-visible:outline-none"
              >
                {property.title}
              </a>
            </h3>

            {/* Price & Area Highlight Row */}
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span className="font-mono-nums text-[15px] font-bold text-teal-900 whitespace-nowrap">
                {displayMetrics.priceDisplay}
              </span>
              <span className="inline-flex items-center gap-1 font-mono-nums text-[11px] font-medium text-slate-600 whitespace-nowrap shrink-0">
                <Maximize2 className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                {areaRangeText}
              </span>
            </div>
          </div>

          {/* Two-Column Unboxed Metadata Grid */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 items-center pt-2.5 border-t border-slate-100">
            <div className="min-w-0 space-y-1 text-xs">
              <div className="flex items-center gap-1.5 text-slate-800 font-medium min-w-0">
                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{property.developer}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-600 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {property.locality}, {property.city}
                </span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-end justify-center text-right">
              <span className="text-[11px] text-slate-400 leading-tight">
                Possession
              </span>
              <span className="inline-flex items-center gap-1 font-mono-nums text-xs font-semibold text-emerald-800 whitespace-nowrap mt-0.5">
                <Calendar className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                {possessionMonthYear || property.possessionStatus}
              </span>
            </div>
          </div>

          {/* Compact Scrollable Configuration Matrix */}
          <PropertyConfigMatrix property={property} compact />

          {(scaleParts.length > 0 || matchReason) && (
            <div className="space-y-0.5">
              {scaleParts.length > 0 && (
                <p className="font-mono-nums text-[11px] text-slate-500 truncate">
                  {scaleParts.join(' · ')}
                </p>
              )}
              {matchReason && (
                <p
                  title={matchReason}
                  className="text-xs font-medium text-teal-800 truncate"
                >
                  {matchReason}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Clean Action Strip: Locate, Compare, WhatsApp */}
        <div className="flex items-center gap-2 pt-2.5 border-t border-slate-100">
          {onFocusOnMap && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusOnMap(property);
              }}
              title="Locate project on map"
              aria-label={`Locate ${property.title} on map`}
              className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-teal-700 text-slate-600 hover:text-teal-700 inline-flex items-center justify-center transition-colors shrink-0"
            >
              <LocateFixed className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleCompare && (
            <button
              type="button"
              disabled={compareDisabled && !isSelectedForCompare}
              aria-pressed={isSelectedForCompare}
              onClick={(e) => {
                e.stopPropagation();
                onToggleCompare(property);
              }}
              className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                isSelectedForCompare
                  ? 'bg-teal-50 border-teal-700 text-teal-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50'
              }`}
            >
              {isSelectedForCompare ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  Compared
                </>
              ) : (
                <>
                  <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
                  Compare
                </>
              )}
            </button>
          )}

          {property.microsite?.enabled && onOpenWebsite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenWebsite(property);
              }}
              title={`Open dedicated ${property.title} website`}
              className="h-9 px-2.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>Site</span>
            </button>
          )}

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Contact on WhatsApp about ${property.title}`}
            title={`Start WhatsApp conversation for ${property.title}`}
            onClick={(e) => e.stopPropagation()}
            className="ml-auto h-9 px-3.5 rounded-xl border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>
    </article>
  );
};

