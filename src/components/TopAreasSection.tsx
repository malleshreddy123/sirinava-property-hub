import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Building2, Compass, MapPin } from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  TopAreaSummary,
  buildTopAreasForCity,
  extractTopAreasCities,
  formatCityDisplayLabel,
  normalizeCityKey,
} from '../utils/topAreas';
import {
  CURATED_LOCALITY_GUIDES,
  findCuratedGuideByLocality,
  getProjectsForLocalityGuide,
  slugifyLocality,
} from '../data/localityGuides';
import { getCanonicalLocalityPath } from '../utils/seoMeta';

interface TopAreasSectionProps {
  properties: PropertyRecord[];
  activeCityFilter?: string;
  onExploreArea: (params: {
    city: string;
    locality: string;
    centerCoords: { lat: number; lng: number } | null;
  }) => void;
  onOpenLocalityGuide?: (localitySlug: string) => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onViewAllCityProperties?: (city: string) => void;
  variant?: 'standalone' | 'embedded';
}

interface AreaCoverMediaProps {
  src: string;
  alt: string;
  locality: string;
}

const AreaCoverMedia: React.FC<AreaCoverMediaProps> = ({ src, alt, locality }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (hasError || !src) {
    return (
      <div
        aria-label={alt}
        className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-teal-950 flex items-center justify-center"
      >
        <div className="flex flex-col items-center gap-2 text-slate-400">
          <Building2 className="w-10 h-10 opacity-60 text-teal-400" />
          <span className="text-xs font-semibold tracking-wide uppercase opacity-75 text-slate-300">
            {locality}
          </span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
    />
  );
};

export const TopAreasSection: React.FC<TopAreasSectionProps> = ({
  properties,
  activeCityFilter = 'all',
  onExploreArea,
  onOpenLocalityGuide,
  onSelectProperty,
  onViewAllCityProperties,
  variant = 'standalone',
}) => {
  const availableCities = useMemo(
    () => extractTopAreasCities(properties),
    [properties]
  );

  const [selectedCity, setSelectedCity] = useState<string>(() => {
    if (activeCityFilter && activeCityFilter !== 'all') {
      return formatCityDisplayLabel(activeCityFilter);
    }
    return availableCities[0] || 'all';
  });

  // Sync when parent city filter changes explicitly (or when cities finish loading)
  useEffect(() => {
    if (activeCityFilter && activeCityFilter !== 'all') {
      const matched = availableCities.find(
        (c: string) => normalizeCityKey(c) === normalizeCityKey(activeCityFilter)
      );
      if (matched) {
        setSelectedCity(matched);
        return;
      }
    }
    if (selectedCity !== 'all' && availableCities.length > 0) {
      const exists = availableCities.some(
        (c: string) => normalizeCityKey(c) === normalizeCityKey(selectedCity)
      );
      if (!exists) {
        setSelectedCity(availableCities[0]);
      }
    } else if (selectedCity === 'all' && activeCityFilter === 'all' && availableCities.length > 0) {
      setSelectedCity(availableCities[0]);
    }
  }, [activeCityFilter, availableCities]);

  const areas: TopAreaSummary[] = useMemo(
    () => buildTopAreasForCity(properties, selectedCity),
    [properties, selectedCity]
  );

  const cityHeading =
    selectedCity === 'all' ? 'All Growth Cities' : selectedCity;

  const isEmbedded = variant === 'embedded';

  return (
    <section
      aria-label={`Top Areas of ${cityHeading}`}
      className={`${
        isEmbedded
          ? 'bg-white rounded-2xl border border-slate-200/90 px-5 sm:px-8 py-8 sm:py-10 shadow-xs text-slate-900'
          : 'w-full bg-[#F8F9FA] border-b border-slate-200/80 px-6 py-10 sm:py-14 text-slate-900'
      }`}
    >
      <div className={isEmbedded ? 'w-full' : 'max-w-[1440px] mx-auto'}>
        {/* Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-950 leading-[1.1] [text-wrap:balance]">
              Top Areas of{' '}
              <span className="text-teal-700">{cityHeading}</span>
            </h2>
            <p className="text-sm sm:text-[15px] text-slate-600 mt-2.5 leading-relaxed">
              High-growth corridors hand-picked from verified developments &amp; RERA intelligence.
            </p>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              <strong className="font-semibold text-slate-900">Direct Developer Inventory</strong>
              <span aria-hidden="true"> · </span>
              100% Free Selection, Zero Brokerage.
            </p>
          </div>

          {/* City Switcher & View All Action */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {availableCities.length > 0 && (
              <div
                className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200/80 rounded-xl overflow-x-auto max-w-full"
                role="tablist"
                aria-label="Select city for Top Areas"
              >
                {availableCities.map((city: string) => {
                  const isActive =
                    selectedCity !== 'all' &&
                    normalizeCityKey(selectedCity) === normalizeCityKey(city);
                  return (
                    <button
                      key={city}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setSelectedCity(city)}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                      }`}
                    >
                      {city}
                    </button>
                  );
                })}
                {availableCities.length > 1 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedCity === 'all'}
                    onClick={() => setSelectedCity('all')}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedCity === 'all'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                    }`}
                  >
                    All Cities
                  </button>
                )}
              </div>
            )}

            {onViewAllCityProperties && (
              <button
                type="button"
                onClick={() => onViewAllCityProperties(selectedCity)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-900 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <span>
                  View All {selectedCity === 'all' ? 'Listings' : selectedCity}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-teal-700" />
              </button>
            )}
          </div>
        </div>

        {/* Corridor Cards Grid */}
        {areas.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xs">
            <Compass className="w-8 h-8 text-slate-400 mx-auto mb-3" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              No Corridors Published Yet
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Publish properties in Admin Studio to automatically generate Top Area corridor cards for each city.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {areas.map((area) => {
              const matchedGuide = findCuratedGuideByLocality(area.locality, area.city);
              const guideSlug = matchedGuide?.slug || slugifyLocality(area.locality);
              const handleCardAction = () => {
                if (onOpenLocalityGuide && guideSlug) {
                  onOpenLocalityGuide(guideSlug);
                  return;
                }
                onExploreArea({
                  city: area.city,
                  locality: area.locality,
                  centerCoords: area.centerCoords,
                });
              };
              return (
              <article
                key={area.id}
                onClick={handleCardAction}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardAction();
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`Read locality guide for ${area.locality} in ${area.city} (${area.projectCount} ${area.projectCount === 1 ? 'project' : 'projects'})`}
                className="group relative min-h-[290px] sm:min-h-[310px] rounded-2xl overflow-hidden border border-slate-200/90 hover:border-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 bg-slate-950 cursor-pointer transition-all shadow-xs hover:shadow-md flex flex-col justify-between"
              >
                {/* Background Corridor Photography + Measured Contrast Scrim */}
                <AreaCoverMedia
                  src={area.coverImage}
                  alt={`${area.locality}, ${area.city} residential corridor`}
                  locality={area.locality}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/60 to-black/25 group-hover:via-slate-950/50 transition-colors duration-300"
                />

                {/* Top Row: Optional City indicator (in All Cities view) + Circular Project Count Badge */}
                <div className="relative z-10 flex items-start justify-between gap-3 p-5">
                  <div>
                    {selectedCity === 'all' && (
                      <span className="text-[11px] font-medium text-slate-200/90 tracking-wide">
                        {area.city}
                      </span>
                    )}
                  </div>
                  <div
                    title={`${area.projectCount} ${area.projectCount === 1 ? 'development' : 'developments'} in ${area.locality}`}
                    className="w-10 h-10 rounded-full bg-teal-700 group-hover:bg-teal-600 text-white font-mono-nums text-xs font-bold flex items-center justify-center shadow-md transition-colors shrink-0"
                  >
                    {area.projectCount}
                  </div>
                </div>

                {/* Bottom Overlay Content */}
                <div className="relative z-10 p-5 sm:p-6 pt-12 flex flex-col justify-end">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.07em] uppercase text-teal-300 mb-1.5">
                    <MapPin className="w-3.5 h-3.5 text-teal-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{area.corridorKicker}</span>
                  </div>

                  <h3 className="font-display text-2xl sm:text-[26px] font-bold text-white tracking-tight leading-tight mb-2">
                    {area.locality}
                  </h3>

                  <p className="text-xs sm:text-[13px] text-slate-200/90 leading-relaxed line-clamp-2 mb-4">
                    {area.featuredProjects.map((proj: PropertyRecord, idx: number) => (
                      <React.Fragment key={proj.id}>
                        {idx > 0 && (
                          <span aria-hidden="true" className="text-slate-400">
                            {' · '}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProperty(proj);
                          }}
                          className="text-left text-slate-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:underline transition-colors"
                        >
                          {proj.title}
                        </button>
                      </React.Fragment>
                    ))}
                    {area.remainingCount > 0 && (
                      <span className="text-teal-300 font-medium ml-1.5 whitespace-nowrap">
                        +{area.remainingCount} more
                      </span>
                    )}
                  </p>

                  <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-white/15">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] uppercase text-teal-300 group-hover:text-teal-200 whitespace-nowrap shrink-0">
                      <span>{onOpenLocalityGuide ? 'Read Guide' : 'Explore'}</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1"
                        aria-hidden="true"
                      />
                    </span>

                    {(area.startingPriceDisplay || area.avgRateDisplay) && (
                      <span className="font-mono-nums text-[11px] text-slate-300 truncate">
                        {[area.startingPriceDisplay, area.avgRateDisplay]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        )}

        {/* Dedicated Locality Guides Directory (SEO-Friendly Detailed Guides) */}
        {onOpenLocalityGuide && (
          <div className="mt-10 pt-8 border-t border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
              <div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-950 tracking-tight">
                  Detailed Locality Guides
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">
                  In-depth pricing bands, school &amp; transit commute matrices, due-diligence checklists, and live inventory for top corridors.
                </p>
              </div>
              <span className="text-xs font-mono-nums text-slate-500 shrink-0">
                {CURATED_LOCALITY_GUIDES.length} Curated Guides
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {CURATED_LOCALITY_GUIDES.map((guide) => {
                const count = getProjectsForLocalityGuide(guide, properties).length;
                return (
                  <a
                    key={guide.slug}
                    href={getCanonicalLocalityPath(guide.slug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLocalityGuide(guide.slug);
                    }}
                    className="group rounded-xl border border-slate-200 hover:border-teal-600 bg-white hover:bg-teal-50/25 p-4 flex flex-col justify-between gap-2.5 transition-all shadow-2xs hover:shadow-xs"
                  >
                    <div>
                      <p className="text-[11px] font-semibold text-teal-700 truncate">
                        {guide.locality} · {guide.marketSnapshot.pricePerSqFtBand.split(' ')[0]}
                      </p>
                      <h4 className="font-display text-sm font-semibold text-slate-900 group-hover:text-teal-800 mt-1 leading-snug transition-colors">
                        {guide.targetKeyword}
                      </h4>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                      <span className="font-mono-nums">
                        {count > 0
                          ? `${count} ${count === 1 ? 'Project' : 'Projects'}`
                          : 'Area Guide'}
                      </span>
                      <ArrowRight className="w-3 h-3 text-teal-700 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
