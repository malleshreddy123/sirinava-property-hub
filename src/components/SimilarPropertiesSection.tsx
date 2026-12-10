import React, { useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Building2,
  Check,
  Compass,
  GitCompareArrows,
  LocateFixed,
  MessageCircle,
  RotateCcw,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import { SimilarPropertyFeed } from '../utils/similarPropertyEngine';
import {
  buildProjectWhatsAppUrl,
  formatCurrencyPerSqFt,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { useCleanElevationImage } from '../hooks/useCleanElevationImage';
import {
  buildDescriptivePropertyImageAlt,
  getCanonicalProjectPath,
} from '../utils/seoMeta';

interface SimilarPropertiesSectionProps {
  feed: SimilarPropertyFeed;
  variant: 'grid' | 'sidebar' | 'detail';
  title?: string;
  savedIds?: string[];
  compareIds?: string[];
  maxCompare?: number;
  hasNavigationHistory?: boolean;
  onSelectProperty: (property: PropertyRecord) => void;
  onToggleSave?: (property: PropertyRecord) => void;
  onToggleCompare?: (property: PropertyRecord) => void;
  onFocusOnMap?: (property: PropertyRecord) => void;
  onHoverProperty?: (propertyId: string | null) => void;
  onClearNavigationHistory?: () => void;
}

const SimilarThumb: React.FC<{
  property: PropertyRecord;
  className?: string;
}> = ({ property, className = 'aspect-[16/10] w-full' }) => {
  const [failed, setFailed] = useState(false);
  const cleanCover = useCleanElevationImage(property.coverImage, {
    targetAspect: 16 / 10,
  });

  if (failed || !cleanCover) {
    return (
      <div
        className={`${className} bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center text-slate-400 p-3 text-center`}
      >
        <Building2 className="w-6 h-6 mb-1" />
        <span className="text-[11px] font-medium text-slate-600 line-clamp-1">
          {property.title}
        </span>
      </div>
    );
  }

  return (
    <img
      src={cleanCover}
      alt={buildDescriptivePropertyImageAlt(property, 'elevation')}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover object-[center_35%]`}
    />
  );
};

export const SimilarPropertiesSection: React.FC<SimilarPropertiesSectionProps> = ({
  feed,
  variant,
  title,
  savedIds = [],
  compareIds = [],
  maxCompare = 4,
  hasNavigationHistory = false,
  onSelectProperty,
  onToggleSave,
  onToggleCompare,
  onFocusOnMap,
  onHoverProperty,
  onClearNavigationHistory,
}) => {
  if (!feed.items || feed.items.length === 0) {
    return null;
  }

  const heading =
    title ||
    (variant === 'sidebar'
      ? 'Similar Properties for You'
      : variant === 'detail'
        ? 'Similar Matching Properties'
        : 'Similar Properties Matched to Your Activity & Filters');

  if (variant === 'sidebar') {
    return (
      <section
        aria-label="Similar matching properties"
        className="mt-3 pt-3 border-t border-slate-200 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2 px-1">
          <div className="min-w-0">
            <h3 className="font-display text-xs font-semibold text-slate-950 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="truncate">{heading}</span>
            </h3>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              {feed.basisSummary}
            </p>
          </div>
          {hasNavigationHistory && onClearNavigationHistory && (
            <button
              type="button"
              onClick={onClearNavigationHistory}
              title="Reset viewed property history"
              className="text-[11px] font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Reset history
            </button>
          )}
        </div>

        <div className="space-y-2">
          {feed.items.map(({ property, reasons, distanceKm }) => {
            const metrics = getSanitizedPropertyMetrics(property);
            const isSaved = savedIds.includes(property.id);
            const isCompared = compareIds.includes(property.id);

            return (
              <article
                key={`sim-side-${property.id}`}
                onMouseEnter={() => onHoverProperty?.(property.id)}
                onMouseLeave={() => onHoverProperty?.(null)}
                className="bg-white border border-slate-200 hover:border-teal-700 rounded-xl overflow-hidden transition-colors"
              >
                <div className="p-2.5 flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onSelectProperty(property)}
                    className="w-24 aspect-[16/10] rounded-lg overflow-hidden bg-slate-100 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                  >
                    <SimilarThumb property={property} className="w-full h-full" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={getCanonicalProjectPath(property.id)}
                        onClick={(e) => {
                          e.preventDefault();
                          onSelectProperty(property);
                        }}
                        className="text-left text-xs font-semibold text-slate-950 hover:text-teal-800 truncate hover:underline"
                      >
                        {property.title}
                      </a>
                      <span className="font-mono-nums text-xs font-bold text-teal-800 whitespace-nowrap shrink-0">
                        {metrics.priceDisplay}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {property.locality}, {property.city}
                      {distanceKm !== null && distanceKm <= 25
                        ? ` · ${distanceKm.toFixed(1)} km`
                        : ''}
                    </p>

                    <p className="text-[11px] text-teal-900 font-medium truncate mt-1">
                      {reasons.join(' · ')}
                    </p>
                  </div>
                </div>

                <div className="px-2.5 py-1.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {onFocusOnMap && (
                      <button
                        type="button"
                        onClick={() => onFocusOnMap(property)}
                        className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-teal-800 hover:bg-white rounded border border-transparent hover:border-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <LocateFixed className="w-3 h-3" />
                        Map
                      </button>
                    )}
                    {onToggleCompare && (
                      <button
                        type="button"
                        disabled={compareIds.length >= maxCompare && !isCompared}
                        onClick={() => onToggleCompare(property)}
                        className={`px-2 py-1 text-[11px] font-medium rounded border inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                          isCompared
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'text-slate-700 bg-white border-slate-200 hover:border-teal-700 disabled:opacity-50'
                        }`}
                      >
                        {isCompared ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <GitCompareArrows className="w-3 h-3" />
                        )}
                        {isCompared ? 'Added' : 'Compare'}
                      </button>
                    )}
                    {onToggleSave && (
                      <button
                        type="button"
                        onClick={() => onToggleSave(property)}
                        aria-label={isSaved ? 'Remove from saved' : 'Save property'}
                        className={`p-1 rounded border ${
                          isSaved
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:text-teal-700'
                        }`}
                      >
                        <Bookmark className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectProperty(property)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-800 hover:text-teal-950 whitespace-nowrap shrink-0"
                  >
                    Inspect
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Similar matching properties"
      className={
        variant === 'detail'
          ? 'pt-5 border-t border-slate-200 space-y-3'
          : 'mt-8 pt-6 border-t border-slate-200 space-y-4'
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-950 tracking-tight">
              {heading}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{feed.basisSummary}</p>
        </div>

        {hasNavigationHistory && onClearNavigationHistory && (
          <button
            type="button"
            onClick={onClearNavigationHistory}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear Viewed History
          </button>
        )}
      </div>

      <div
        className={
          variant === 'detail'
            ? 'grid grid-cols-1 md:grid-cols-3 gap-3.5'
            : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
        }
      >
        {feed.items.map(({ property, reasons, distanceKm }) => {
          const metrics = getSanitizedPropertyMetrics(property);
          const rateSummary = getPropertyRatePerSqFt(property);
          const effectiveRate =
            rateSummary.minRate > 0 ? rateSummary.minRate : rateSummary.avgRate;
          const isSaved = savedIds.includes(property.id);
          const isCompared = compareIds.includes(property.id);
          const whatsappUrl = buildProjectWhatsAppUrl(property);

          return (
            <article
              key={`sim-${variant}-${property.id}`}
              onMouseEnter={() => onHoverProperty?.(property.id)}
              onMouseLeave={() => onHoverProperty?.(null)}
              className="group bg-white border border-slate-200 hover:border-teal-700 rounded-xl overflow-hidden flex flex-col transition-colors"
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelectProperty(property)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectProperty(property);
                  }
                }}
                aria-label={`Inspect similar property ${property.title}`}
                className="relative aspect-[16/10] bg-slate-100 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700"
              >
                <SimilarThumb
                  property={property}
                  className="w-full h-full transition-transform duration-300 group-hover:scale-[1.02]"
                />
                {onToggleSave && (
                  <button
                    type="button"
                    aria-label={isSaved ? 'Remove from saved' : 'Save property'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSave(property);
                    }}
                    className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-lg flex items-center justify-center border transition-colors ${
                      isSaved
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-white/95 border-slate-200 text-slate-700 hover:text-teal-700'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-500 truncate">
                    {property.locality}, {property.city}
                    {distanceKm !== null && distanceKm <= 30
                      ? ` · ${distanceKm.toFixed(1)} km away`
                      : ''}
                  </p>

                  <div className="flex items-start justify-between gap-2">
                    <a
                      href={getCanonicalProjectPath(property.id)}
                      onClick={(e) => {
                        e.preventDefault();
                        onSelectProperty(property);
                      }}
                      className="text-left font-display text-sm font-semibold text-slate-950 hover:text-teal-800 line-clamp-1 hover:underline"
                    >
                      {property.title}
                    </a>
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-xs">
                    <span className="font-mono-nums font-bold text-slate-950">
                      {metrics.priceDisplay}
                    </span>
                    {effectiveRate > 0 && (
                      <span className="font-mono-nums text-[11px] text-slate-500">
                        {formatCurrencyPerSqFt(effectiveRate, property.currency)}
                      </span>
                    )}
                    {metrics.minAreaSqFt > 0 && (
                      <span className="font-mono-nums text-[11px] text-slate-500">
                        {metrics.minAreaSqFt === metrics.maxAreaSqFt
                          ? `${metrics.minAreaSqFt.toLocaleString()} sq.ft.`
                          : `${metrics.minAreaSqFt.toLocaleString()}–${metrics.maxAreaSqFt.toLocaleString()} sq.ft.`}
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] font-medium text-teal-800 pt-1 line-clamp-1">
                    {reasons.join(' · ')}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {onToggleCompare && (
                      <button
                        type="button"
                        disabled={compareIds.length >= maxCompare && !isCompared}
                        onClick={() => onToggleCompare(property)}
                        className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                          isCompared
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-teal-700 disabled:opacity-50'
                        }`}
                      >
                        {isCompared ? (
                          <>
                            <Check className="w-3 h-3" />
                            Selected
                          </>
                        ) : (
                          <>
                            <GitCompareArrows className="w-3 h-3" />
                            Compare
                          </>
                        )}
                      </button>
                    )}

                    {variant !== 'detail' && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="w-3 h-3" />
                        WhatsApp
                      </a>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectProperty(property)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950 whitespace-nowrap shrink-0"
                  >
                    Inspect
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
