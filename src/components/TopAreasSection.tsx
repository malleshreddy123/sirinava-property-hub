import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Building2, Compass, MapPin } from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  buildTopAreasForCity,
  extractTopAreasCities,
  formatCityDisplayLabel,
  normalizeCityKey,
  TopAreaSummary,
} from '../utils/topAreas';
import {
  CURATED_LOCALITY_GUIDES,
  findCuratedGuideByLocality,
  getCanonicalLocalityPath,
  getProjectsForLocalityGuide,
  slugifyLocality,
} from '../data/localityGuides';

interface TopAreasSectionProps {
  properties: PropertyRecord[];
  activeCityFilter?: string;
  onExploreArea: (params: {
    city: string;
    locality: string;
    centerCoords: { lat: number; lng: number } | null;
  }) => void;
  onOpenLocalityGuide?: (slug: string) => void;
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
        className="absolute inset-0 bg-gradient-to-br from-[#1C2331] via-[#131822] to-[#0B0D11] flex items-center justify-center"
      >
        <div className="flex flex-col items-center gap-2 text-slate-600">
          <Building2 className="w-10 h-10 opacity-40" />
          <span className="text-xs font-medium tracking-wide uppercase opacity-50">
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
        (c) => normalizeCityKey(c) === normalizeCityKey(activeCityFilter)
      );
      if (matched) {
        setSelectedCity(matched);
        return;
      }
    }
    if (selectedCity !== 'all' && availableCities.length > 0) {
      const exists = availableCities.some(
        (c) => normalizeCityKey(c) === normalizeCityKey(selectedCity)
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
      className={`bg-[#0B0D11] text-white ${
        isEmbedded
          ? 'rounded-2xl border border-slate-800/90 px-5 sm:px-8 py-8 sm:py-10 shadow-sm'
          : 'w-full border-y border-slate-900 px-6 py-10 sm:py-14'
      }`}
    >
      <div className={isEmbedded ? 'w-full' : 'max-w-[1440px] mx-auto'}>
        {/* Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight leading-[1.1] [text-wrap:balance]">
              Top Areas of{' '}
              <span className="text-[#E07A48]">{cityHeading}</span>
            </h2>
            <p className="text-sm sm:text-[15px] text-slate-300 mt-3 leading-relaxed">
              High-growth corridors hand-picked from verified developments &amp; RERA intelligence.
            </p>
            <p className="text-sm text-slate-400 mt-0.5">
              <strong className="font-semibold text-white">Direct Developer Inventory</strong>
              <span aria-hidden="true"> · </span>
              100% Free Selection, Zero Brokerage.
            </p>
          </div>

          {/* City Switcher & View All Action */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {availableCities.length > 0 && (
              <div
                className="flex items-center gap-1 p-1 bg-white/[0.06] border border-white/10 rounded-xl overflow-x-auto max-w-full"
                role="tablist"
                aria-label="Select city for Top Areas"
              >
                {availableCities.map((city) => {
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
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#C45D27] text-white shadow-sm'
                          : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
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
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      selectedCity === 'all'
                        ? 'bg-[#C45D27] text-white shadow-sm'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-200 border border-white/15 hover:border-[#E07A48] hover:text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                <span>
                  View All {selectedCity === 'all' ? 'Listings' : selectedCity}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#E07A48]" />
              </button>
            )}
          </div>
        </div>

        {/* Corridor Cards Grid */}
        {areas.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#12161E] p-10 text-center">
            <Compass className="w-8 h-8 text-slate-500 mx-auto mb-3" />
            <h3 className="font-display text-base font-semibold text-white">
              No Corridors Published Yet
            </h3>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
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
                className="group relative min-h-[290px] sm:min-h-[310px] rounded-2xl overflow-hidden border border-white/10 hover:border-[#E07A48]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E07A48] bg-[#131720] cursor-pointer transition-colors flex flex-col justify-between"
              >
                {/* Background Corridor Photography + Measured Contrast Scrim */}
                <AreaCoverMedia
                  src={area.coverImage}
                  alt={`${area.locality}, ${area.city} residential corridor`}
                  locality={area.locality}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#07090C] via-[#07090C]/65 to-black/25 group-hover:via-[#07090C]/55 transition-colors duration-300"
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
                    className="w-11 h-11 rounded-full bg-[#C45D27] group-hover:bg-[#E07A48] text-white font-mono-nums text-sm font-bold flex items-center justify-center shadow-lg transition-colors shrink-0"
                  >
                    {area.projectCount}
                  </div>
                </div>

                {/* Bottom Overlay Content */}
                <div className="relative z-10 p-5 sm:p-6 pt-12 flex flex-col justify-end">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.07em] uppercase text-[#E07A48] mb-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{area.corridorKicker}</span>
                  </div>

                  <h3 className="font-display text-2xl sm:text-[26px] font-bold text-white tracking-tight leading-tight mb-2">
                    {area.locality}
                  </h3>

                  <p className="text-xs sm:text-[13px] text-slate-200/90 leading-relaxed line-clamp-2 mb-4">
                    {area.featuredProjects.map((proj, idx) => (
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
                      <span className="text-[#E07A48] font-medium ml-1.5 whitespace-nowrap">
                        +{area.remainingCount} more
                      </span>
                    )}
                  </p>

                  <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-white/10">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.1em] uppercase text-[#E07A48] whitespace-nowrap shrink-0">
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
          <div className="mt-10 pt-8 border-t border-white/10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
              <div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Detailed Locality Guides
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  In-depth pricing bands, school &amp; transit commute matrices, due-diligence checklists, and live inventory for top corridors.
                </p>
              </div>
              <span className="text-xs font-mono-nums text-slate-400 shrink-0">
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
                    className="group rounded-xl border border-white/10 hover:border-[#E07A48]/80 bg-[#12161E] hover:bg-[#171C26] p-4 flex flex-col justify-between gap-2.5 transition-colors"
                  >
                    <div>
                      <p className="text-[11px] font-medium text-[#E07A48] truncate">
                        {guide.locality} · {guide.marketSnapshot.pricePerSqFtBand.split(' ')[0]}
                      </p>
                      <h4 className="font-display text-sm font-semibold text-white group-hover:text-[#E07A48] mt-1 leading-snug transition-colors">
                        {guide.targetKeyword}
                      </h4>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-white/5">
                      <span className="font-mono-nums">
                        {count > 0
                          ? `${count} ${count === 1 ? 'Project' : 'Projects'}`
                          : 'Area Guide'}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#E07A48] transition-transform group-hover:translate-x-0.5" />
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
