import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  GraduationCap,
  HeartPulse,
  MapPin,
  Navigation,
  ShieldCheck,
  Sparkles,
  TrainFront,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  CURATED_LOCALITY_GUIDES,
  findCuratedGuideBySlug,
  getCanonicalLocalityPath,
  getProjectsForLocalityGuide,
  LocalityGuide,
  slugifyLocality,
} from '../data/localityGuides';
import { getCanonicalCityPath } from '../data/portalTaxonomy';
import { formatCurrencyPerSqFt, getPropertyRatePerSqFt, getSanitizedPropertyMetrics } from '../utils/propertyMetrics';
import { PropertyCard } from './PropertyCard';

interface LocalityGuidePageProps {
  guide: LocalityGuide;
  allProperties: PropertyRecord[];
  savedIds: string[];
  compareIds: string[];
  maxCompare: number;
  onBackToAreas: () => void;
  onOpenCity?: (citySlug: string) => void;
  onOpenLocalitySlug: (slug: string) => void;
  onExploreOnMap: (params: {
    city: string;
    locality: string;
    centerCoords: { lat: number; lng: number } | null;
  }) => void;
  onAskAiSearch: (suggestedQuery: string) => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onOpenWebsite: (property: PropertyRecord) => void;
  onToggleSave: (property: PropertyRecord) => void;
  onToggleCompare: (property: PropertyRecord) => void;
}

export const LocalityGuidePage: React.FC<LocalityGuidePageProps> = ({
  guide,
  allProperties,
  savedIds,
  compareIds,
  maxCompare,
  onBackToAreas,
  onOpenCity,
  onOpenLocalitySlug,
  onExploreOnMap,
  onAskAiSearch,
  onSelectProperty,
  onOpenWebsite,
  onToggleSave,
  onToggleCompare,
}) => {
  const [heroImgError, setHeroImgError] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  useEffect(() => {
    setHeroImgError(false);
    setOpenFaqIdx(0);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [guide.slug]);

  const liveProjects = useMemo(
    () => getProjectsForLocalityGuide(guide, allProperties),
    [guide, allProperties]
  );

  // Also compute live DB pricing stats if projects exist in this corridor
  const liveDbStats = useMemo(() => {
    if (liveProjects.length === 0) return null;
    let minPrice = Infinity;
    let rateSum = 0;
    let rateCount = 0;
    const currency = liveProjects[0]?.currency || 'INR';

    for (const prop of liveProjects) {
      const m = getSanitizedPropertyMetrics(prop);
      if (m.minPrice > 0 && m.minPrice < minPrice) {
        minPrice = m.minPrice;
      }
      const r = getPropertyRatePerSqFt(prop);
      if (r.avgRate > 0) {
        rateSum += r.avgRate;
        rateCount += 1;
      }
    }

    const avgRateText =
      rateCount > 0
        ? `Live DB Avg ${formatCurrencyPerSqFt(Math.round(rateSum / rateCount), currency)}`
        : null;
    const startingText =
      Number.isFinite(minPrice) && minPrice > 0
        ? `From ₹${(minPrice / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`
        : null;

    return { avgRateText, startingText };
  }, [liveProjects]);

  const heroImageUrl = useMemo(() => {
    const liveCover = liveProjects.find(
      (p) => p.coverImage && !p.coverImage.includes('unsplash') && !p.coverImage.includes('picsum')
    )?.coverImage;
    return liveCover || guide.coverImage;
  }, [liveProjects, guide.coverImage]);

  const nearbyGuides = useMemo(() => {
    const items: LocalityGuide[] = [];
    for (const slug of guide.nearbySlugs) {
      const found = findCuratedGuideBySlug(slug);
      if (found && found.slug !== guide.slug) {
        items.push(found);
      }
    }
    return items;
  }, [guide]);

  // Closest fallback city properties when a curated sub-corridor currently has 0 exact DB matches
  const fallbackCityProjects = useMemo(() => {
    if (liveProjects.length > 0) return [];
    const targetCity = guide.city.toLowerCase();
    return allProperties
      .filter((p) => (p.city || '').trim().toLowerCase() === targetCity)
      .slice(0, 3);
  }, [liveProjects.length, allProperties, guide.city]);

  return (
    <article className="min-h-screen bg-[#F8F9FA] text-slate-900 pb-16">
      {/* Editorial Hero Section */}
      <header className="relative bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950/70 text-white overflow-hidden border-b border-teal-950/50">
        {!heroImgError && heroImageUrl ? (
          <img
            src={heroImageUrl}
            alt={`${guide.headline}, ${guide.city} residential micro-market`}
            referrerPolicy="no-referrer"
            onError={() => setHeroImgError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent"
        />

        <div className="relative z-10 max-w-[1440px] mx-auto px-6 py-8 sm:py-12">
          {/* Breadcrumb & Back Action */}
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center justify-between gap-4 mb-6 text-xs text-slate-300"
          >
            <ol className="flex items-center gap-2 min-w-0">
              <li>
                <button
                  type="button"
                  onClick={onBackToAreas}
                  className="inline-flex items-center gap-1.5 text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-teal-400" />
                  <span>All Locality Guides</span>
                </button>
              </li>
              <li aria-hidden="true" className="text-slate-600">
                <ChevronRight className="w-3.5 h-3.5" />
              </li>
              <li>
                <a
                  href={getCanonicalCityPath(guide.city)}
                  onClick={(e) => {
                    if (onOpenCity) {
                      e.preventDefault();
                      onOpenCity(slugifyLocality(guide.city));
                    }
                  }}
                  className="text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                >
                  {guide.city}
                </a>
              </li>
              <li aria-hidden="true" className="text-slate-600">
                <ChevronRight className="w-3.5 h-3.5" />
              </li>
              <li className="text-white font-medium truncate">{guide.locality}</li>
            </ol>

            <span className="text-[11px] font-medium text-slate-400 hidden sm:inline">
              Neighborhood Guide · Verified RERA Intelligence
            </span>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-8">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.08em] uppercase text-teal-300 mb-3">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{guide.corridorKicker}</span>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-tight leading-[1.1] text-white [text-wrap:balance] max-w-3xl">
                {guide.headline}
              </h1>

              <p className="text-[15px] sm:text-base text-slate-200/90 mt-4 leading-relaxed max-w-2xl">
                {guide.subheadline}
              </p>
            </div>

            <div className="lg:col-span-4 flex flex-wrap lg:flex-col lg:items-end gap-3">
              <button
                type="button"
                onClick={() =>
                  onExploreOnMap({
                    city: guide.city,
                    locality: guide.locality,
                    centerCoords: guide.centerCoords,
                  })
                }
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-sm"
              >
                <Compass className="w-4 h-4 shrink-0" />
                <span>Explore {guide.locality} on Interactive Map</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onAskAiSearch(
                    `${guide.targetKeyword} under 2.5 crore with good schools nearby`
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                <span>Run AI Search in {guide.locality}</span>
              </button>
            </div>
          </div>

          {/* Full-Width Key Benchmark Strip Below Hero Split */}
          <div className="mt-8 pt-6 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-5">
            <div>
              <p className="text-[11px] font-medium text-slate-400">Price Per Sq.Ft.</p>
              <p className="font-mono-nums text-base sm:text-lg font-semibold text-white mt-1">
                {guide.marketSnapshot.pricePerSqFtBand}
              </p>
              {liveDbStats?.avgRateText && (
                <p className="text-[11px] text-teal-300 font-mono-nums mt-0.5">
                  {liveDbStats.avgRateText}
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-400">Typical Ticket Range</p>
              <p className="font-mono-nums text-base sm:text-lg font-semibold text-white mt-1">
                {guide.marketSnapshot.ticketSizeBand}
              </p>
              {liveDbStats?.startingText && (
                <p className="text-[11px] text-slate-300 font-mono-nums mt-0.5">
                  Live Listings {liveDbStats.startingText}
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-400">Primary Configurations</p>
              <p className="text-sm sm:text-base font-semibold text-white mt-1">
                {guide.marketSnapshot.primaryTypologies}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Rental Yield: {guide.marketSnapshot.rentalYieldRange}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-400">Verified Live Inventory</p>
              <p className="font-mono-nums text-base sm:text-lg font-semibold text-white mt-1">
                {liveProjects.length}{' '}
                {liveProjects.length === 1 ? 'Published Project' : 'Published Projects'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {guide.marketSnapshot.supplyOutlook}
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="max-w-[1440px] mx-auto px-6 pt-10 space-y-12">
        {/* Section 01: Corridor Overview, Buyer Profiles & Due Diligence */}
        <section aria-labelledby="overview-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div>
              <p className="text-xs font-medium text-teal-800">
                01. Corridor Overview &amp; Urban Fabric
              </p>
              <h2
                id="overview-heading"
                className="font-display text-2xl font-bold text-slate-950 tracking-tight mt-1"
              >
                Why Homebuyers Target {guide.locality}, {guide.city}
              </h2>
            </div>

            <div className="space-y-4 text-[15px] text-slate-700 leading-[1.7] max-w-[72ch]">
              {guide.overviewParagraphs.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </div>

            {/* Due Diligence Notes */}
            <div className="pt-5 border-t border-slate-200">
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-slate-950">
                  Buyer Due-Diligence Checklist for {guide.locality}
                </h3>
              </div>
              <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
                {guide.dueDiligenceChecklist.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="w-4 h-4 text-teal-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Right Column: Who Should Buy Here */}
          <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div>
              <p className="text-xs font-medium text-teal-800">Buyer Fit Matrix</p>
              <h2 className="font-display text-xl font-bold text-slate-950 tracking-tight mt-1">
                Who {guide.locality} Fits Best
              </h2>

              <div className="mt-5 divide-y divide-slate-200">
                {guide.idealFor.map((persona, idx) => (
                  <div key={idx} className="py-4 first:pt-0 last:pb-0">
                    <h3 className="font-display text-sm font-semibold text-slate-950">
                      {persona.profile}
                    </h3>
                    <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                      {persona.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-5 border-t border-slate-200 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-900 block">
                  Zero-Brokerage Comparison
                </span>
                Check exact RERA numbers &amp; floor-rise cost sheets below.
              </div>
              <a
                href="#verified-projects"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>See Projects</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </aside>
        </section>

        {/* Configuration & Budget Matrix */}
        {guide.configurationMatrix.length > 0 && (
          <section
            aria-labelledby="config-matrix-heading"
            className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div>
                <p className="text-xs font-medium text-teal-800">
                  02. Unit Configurations &amp; Budget Bands
                </p>
                <h2
                  id="config-matrix-heading"
                  className="font-display text-2xl font-bold text-slate-950 tracking-tight mt-1"
                >
                  Typical Layouts &amp; Pricing in {guide.locality}
                </h2>
              </div>
              <span className="text-xs text-slate-500 font-mono-nums">
                Indicative 2026 Market Ranges
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 pr-4">Configuration</th>
                    <th className="py-3 px-4">Typical Built-Up Area</th>
                    <th className="py-3 px-4">Indicative Budget Band</th>
                    <th className="py-3 pl-4">Best Suited For</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {guide.configurationMatrix.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 pr-4 font-display font-semibold text-slate-950 whitespace-nowrap">
                        {row.config}
                      </td>
                      <td className="py-3.5 px-4 font-mono-nums text-slate-700 whitespace-nowrap">
                        {row.areaRange}
                      </td>
                      <td className="py-3.5 px-4 font-mono-nums font-semibold text-teal-800 whitespace-nowrap">
                        {row.indicativeBudget}
                      </td>
                      <td className="py-3.5 pl-4 text-slate-600">{row.buyerFit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Section 03: Commute Matrix & Social Infrastructure */}
        <section
          aria-labelledby="connectivity-heading"
          className="grid grid-cols-1 lg:grid-cols-12 gap-8"
        >
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-800 mb-1">
              <TrainFront className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>03. Connectivity &amp; Transit Matrix</span>
            </div>
            <h2
              id="connectivity-heading"
              className="font-display text-xl font-bold text-slate-950 tracking-tight"
            >
              Commute Times from {guide.locality}
            </h2>

            <div className="mt-5 divide-y divide-slate-200">
              {guide.connectivityNodes.map((node, idx) => (
                <div
                  key={idx}
                  className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4"
                >
                  <div>
                    <p className="font-medium text-sm text-slate-950">{node.hub}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{node.routeNote}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono-nums text-sm font-semibold text-slate-950">
                      {node.driveTime}
                    </p>
                    <p className="font-mono-nums text-xs text-slate-500 mt-0.5">
                      {node.distance}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div>
              <p className="text-xs font-medium text-teal-800">Daily Ecosystem</p>
              <h2 className="font-display text-xl font-bold text-slate-950 tracking-tight mt-1">
                Schools, Hospitals &amp; Lifestyle Hubs
              </h2>
            </div>

            <div className="space-y-5">
              <div>
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-2">
                  <GraduationCap className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  <span>International &amp; CBSE Schools</span>
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {guide.socialInfrastructure.schools.join(' · ')}
                </p>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-2">
                  <HeartPulse className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  <span>Tertiary Healthcare</span>
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {guide.socialInfrastructure.hospitals.join(' · ')}
                </p>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-2">
                  <Navigation className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  <span>Employment Hubs, Malls &amp; Recreation</span>
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {guide.socialInfrastructure.lifestyleAndWork.join(' · ')}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 04: Live Verified Projects in Locality */}
        <section id="verified-projects" aria-labelledby="projects-heading" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-medium text-teal-800">
                04. Verified Portal Inventory
              </p>
              <h2
                id="projects-heading"
                className="font-display text-2xl font-bold text-slate-950 tracking-tight mt-1"
              >
                {liveProjects.length > 0
                  ? `${guide.targetKeyword} (${liveProjects.length} Verified)`
                  : `Verified Developments Near ${guide.locality}`}
              </h2>
            </div>

            <button
              type="button"
              onClick={() =>
                onExploreOnMap({
                  city: guide.city,
                  locality: guide.locality,
                  centerCoords: guide.centerCoords,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3.5 h-3.5 text-teal-700" />
              <span>Filter Full Explorer to {guide.locality}</span>
            </button>
          </div>

          {liveProjects.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {liveProjects.map((prop) => (
                <PropertyCard
                  key={prop.id}
                  property={prop}
                  isSaved={savedIds.includes(prop.id)}
                  isSelectedForCompare={compareIds.includes(prop.id)}
                  compareDisabled={compareIds.length >= maxCompare}
                  isHighlighted={false}
                  onToggleSave={onToggleSave}
                  onToggleCompare={onToggleCompare}
                  onSelect={onSelectProperty}
                  onOpenWebsite={onOpenWebsite}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2 text-slate-900 font-display font-semibold text-base">
                    <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>
                      No published listings tagged specifically to {guide.locality} in the live catalog yet
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    New RERA projects in {guide.locality} are being onboarded into the portal. Explore neighboring {guide.city} developments below or launch AI Search to match nearby corridors.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onAskAiSearch(guide.targetKeyword)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Find Nearest Match with AI</span>
                </button>
              </div>

              {fallbackCityProjects.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-600">
                    Active {guide.city} Projects in Adjacent Growth Corridors
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {fallbackCityProjects.map((prop) => (
                      <PropertyCard
                        key={prop.id}
                        property={prop}
                        isSaved={savedIds.includes(prop.id)}
                        isSelectedForCompare={compareIds.includes(prop.id)}
                        compareDisabled={compareIds.length >= maxCompare}
                        isHighlighted={false}
                        onToggleSave={onToggleSave}
                        onToggleCompare={onToggleCompare}
                        onSelect={onSelectProperty}
                        onOpenWebsite={onOpenWebsite}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 05: FAQs (Synced with Schema.org FAQPage JSON-LD) */}
        <section
          aria-labelledby="faq-heading"
          className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
        >
          <p className="text-xs font-medium text-teal-800">
            05. Buyer Questions &amp; Answers
          </p>
          <h2
            id="faq-heading"
            className="font-display text-2xl font-bold text-slate-950 tracking-tight mt-1 mb-6"
          >
            Frequently Asked Questions About {guide.locality}
          </h2>

          <div className="divide-y divide-slate-200">
            {guide.faqs.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={idx} className="py-4 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left font-display font-semibold text-sm sm:text-base text-slate-950 hover:text-teal-800 transition-colors"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-teal-700' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="text-sm text-slate-600 mt-2.5 leading-relaxed max-w-3xl">
                      {faq.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Internal SEO Cross-Links: Neighboring & All Featured Locality Guides */}
        <section aria-labelledby="nearby-guides-heading" className="space-y-5">
          <div>
            <p className="text-xs font-medium text-teal-800">Explore More Corridors</p>
            <h2
              id="nearby-guides-heading"
              className="font-display text-xl font-bold text-slate-950 tracking-tight mt-1"
            >
              {nearbyGuides.length > 0
                ? `Adjacent & Related ${guide.city} Locality Guides`
                : 'Featured Hyderabad Locality Guides'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(nearbyGuides.length > 0 ? nearbyGuides : CURATED_LOCALITY_GUIDES.slice(0, 4)).map(
              (other) => (
                <a
                  key={other.slug}
                  href={getCanonicalLocalityPath(other.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLocalitySlug(other.slug);
                  }}
                  className="group bg-white border border-slate-200 hover:border-teal-700 rounded-xl p-5 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">
                      {other.city} · {other.marketSnapshot.pricePerSqFtBand}
                    </p>
                    <h3 className="font-display text-base font-bold text-slate-950 group-hover:text-teal-800 mt-1 transition-colors">
                      {other.targetKeyword}
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                    <span>Read Guide</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </a>
              )
            )}
          </div>

          {/* Complete 10-Corridor SEO Directory Strip */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">All Featured Guides:</span>
            {CURATED_LOCALITY_GUIDES.map((g) => (
              <a
                key={g.slug}
                href={getCanonicalLocalityPath(g.slug)}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenLocalitySlug(g.slug);
                }}
                className={`hover:text-teal-800 hover:underline transition-colors whitespace-nowrap ${
                  g.slug === guide.slug ? 'font-semibold text-teal-800 underline' : ''
                }`}
              >
                {g.locality}
              </a>
            ))}
          </div>
        </section>
      </div>
    </article>
  );
};
