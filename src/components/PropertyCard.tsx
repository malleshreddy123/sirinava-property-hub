import React, { useState } from 'react';
import {
  Bookmark,
  Building2,
  Calendar,
  Check,
  ChevronRight,
  GitCompareArrows,
  Globe,
  MapPin,
  Maximize2,
  MessageCircle,
} from 'lucide-react';
import { PropertyRecord, sanitizePaymentPlansList } from '../types/property';
import {
  buildProjectWhatsAppUrl,
  formatPropertyPossessionMonthYear,
  formatPropertyScaleParts,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { useCleanElevationImage } from '../hooks/useCleanElevationImage';
import { getCanonicalProjectPath } from '../utils/seoManager';
import { buildDescriptivePropertyImageAlt } from '../utils/seoMeta';
import { PropertyConfigMatrix } from './PropertyConfigMatrix';

interface PropertyCardProps {
  property: PropertyRecord;
  isSaved: boolean;
  isSelectedForCompare?: boolean;
  compareDisabled?: boolean;
  isHighlighted?: boolean;
  matchReason?: string;
  onToggleSave: (property: PropertyRecord) => void;
  onToggleCompare?: (property: PropertyRecord) => void;
  onSelect: (property: PropertyRecord) => void;
  onOpenWebsite?: (property: PropertyRecord) => void;
  onHover?: (propertyId: string | null) => void;
}

export const PropertyCard: React.FC<PropertyCardProps> = ({
  property,
  isSaved,
  isSelectedForCompare = false,
  compareDisabled = false,
  isHighlighted = false,
  matchReason,
  onToggleSave,
  onToggleCompare,
  onSelect,
  onOpenWebsite,
  onHover,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanCoverImage = useCleanElevationImage(property.coverImage, {
    targetAspect: 16 / 10,
  });
  const scaleParts = formatPropertyScaleParts(property);
  const possessionMonthYear = formatPropertyPossessionMonthYear(property);
  const whatsappUrl = buildProjectWhatsAppUrl(property);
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

  return (
    <article
      onMouseEnter={() => onHover?.(property.id)}
      onMouseLeave={() => onHover?.(null)}
      className={`group bg-white rounded-xl border transition-all duration-150 overflow-hidden flex flex-col ${
        isSelectedForCompare
          ? 'border-teal-700 ring-2 ring-teal-700/15 shadow-sm'
          : isHighlighted
            ? 'border-teal-700 shadow-md -translate-y-0.5'
            : 'border-slate-200 hover:border-slate-300 hover:shadow-sm hover:-translate-y-0.5'
      }`}
    >
      {/* Elevation Photo Slot — clicking navigates to full property details */}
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
        className="relative aspect-[16/10] bg-slate-100 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700"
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
              className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-slate-950/20 via-slate-950/5 to-transparent"
            />
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 p-4 text-center">
            <Building2 className="w-8 h-8 mb-2 text-slate-400" />
            <span className="text-xs font-medium text-slate-600">{property.title}</span>
          </div>
        )}

        <div className="absolute top-3 left-3 right-14 flex items-center gap-1.5">
          {onToggleCompare && (
            <button
              type="button"
              disabled={compareDisabled && !isSelectedForCompare}
              aria-pressed={isSelectedForCompare}
              aria-label={
                isSelectedForCompare
                  ? `Remove ${property.title} from comparison`
                  : `Select ${property.title} to compare`
              }
              onClick={(e) => {
                e.stopPropagation();
                onToggleCompare(property);
              }}
              className={`h-9 px-2.5 sm:px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                isSelectedForCompare
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-white/95 border-slate-200 text-slate-800 hover:border-teal-700 hover:text-teal-800 disabled:opacity-50 disabled:cursor-not-allowed'
              }`}
            >
              {isSelectedForCompare ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  Selected
                </>
              ) : (
                <>
                  <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
                  Compare
                </>
              )}
            </button>
          )}

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Contact on WhatsApp about ${property.title}`}
            title={`Start WhatsApp conversation for ${property.title}`}
            onClick={(e) => e.stopPropagation()}
            className="h-9 px-2.5 sm:px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span>WhatsApp</span>
          </a>
        </div>

        <button
          type="button"
          aria-label={isSaved ? 'Remove from saved' : 'Save property'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(property);
          }}
          className={`absolute top-3 right-3 w-9 h-9 rounded-lg flex items-center justify-center transition-colors border ${
            isSaved
              ? 'bg-teal-700 border-teal-700 text-white'
              : 'bg-white/95 border-slate-200 text-slate-700 hover:text-teal-700'
          }`}
        >
          <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>

      {/* Card Body */}
      <div
        onClick={() => onSelect(property)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(property);
          }
        }}
        className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700"
      >
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-1">
              <span className="truncate">
                {property.propertyType} · {property.possessionStatus}
              </span>
              <span className="font-mono-nums text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0">
                {displayMetrics.priceDisplay}
              </span>
            </div>

            <h3 className="font-display text-base font-semibold text-slate-950 leading-snug truncate group-hover:text-teal-800 transition-colors">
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
          </div>

          {/* Two-Column Metadata Grid */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 items-center pt-2.5 border-t border-slate-100">
            <div className="min-w-0 space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-slate-800 font-medium min-w-0">
                <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <span className="truncate">{property.developer}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-600 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {property.locality}, {property.city}
                </span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-end space-y-1.5">
              <span className="inline-flex items-center gap-1 font-mono-nums text-xs font-medium text-slate-800 whitespace-nowrap">
                <Maximize2 className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
                {areaRangeText}
              </span>

              <span className="inline-flex items-center gap-1 font-mono-nums text-[11px] font-semibold text-emerald-800 bg-emerald-50/80 border border-emerald-200 rounded-md px-2 py-0.5 whitespace-nowrap">
                <Calendar className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                {possessionMonthYear || property.possessionStatus}
              </span>
            </div>
          </div>

          {/* Scrollable Configuration, Availability, Size & Price Matrix */}
          <PropertyConfigMatrix property={property} />
        </div>

        <div className="pt-2.5 border-t border-slate-100 space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[11px] text-slate-500 truncate">
              {scaleParts.length > 0 ? `${scaleParts.join(' · ')} · ` : ''}
              Plans: {sanitizePaymentPlansList(property.paymentPlans, ['Flexible']).join(' · ')}
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {property.microsite?.enabled && onOpenWebsite && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenWebsite(property);
                  }}
                  title={`Open dedicated ${property.title} website`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition-colors whitespace-nowrap"
                >
                  <Globe className="w-3 h-3 text-amber-700" />
                  Website
                </button>
              )}
              <span className="inline-flex items-center gap-0.5 text-teal-700 font-medium shrink-0">
                Inspect
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>

          {matchReason && (
            <p
              title={matchReason}
              className="text-[11px] font-medium text-teal-800 truncate"
            >
              {matchReason}
            </p>
          )}
        </div>
      </div>
    </article>
  );
};
