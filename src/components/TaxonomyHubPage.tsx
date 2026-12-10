import React, { useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronRight,
  Compass,
  HardHat,
  Layers,
  MapPin,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import { getCanonicalLocalityPath } from '../data/localityGuides';
import {
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  PROPERTY_CATEGORIES,
  ResolvedTaxonomyHub,
} from '../data/portalTaxonomy';
import { getCanonicalProjectPath } from '../utils/seoMeta';
import { PropertyCard } from './PropertyCard';

interface TaxonomyHubPageProps {
  hub: ResolvedTaxonomyHub;
  allProperties: PropertyRecord[];
  savedIds: string[];
  compareIds: string[];
  maxCompare: number;
  onNavigateHome: () => void;
  onOpenCity: (citySlug: string) => void;
  onOpenLocality: (localitySlug: string) => void;
  onOpenCategory: (typeSlug: string, citySlug?: string | null) => void;
  onOpenDeveloper: (developerSlug: string) => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onOpenWebsite: (property: PropertyRecord) => void;
  onToggleSave: (property: PropertyRecord) => void;
  onToggleCompare: (property: PropertyRecord) => void;
}

export const TaxonomyHubPage: React.FC<TaxonomyHubPageProps> = ({
  hub,
  savedIds,
  compareIds,
  maxCompare,
  onNavigateHome,
  onOpenCity,
  onOpenLocality,
  onOpenCategory,
  onOpenDeveloper,
  onSelectProperty,
  onOpenWebsite,
  onToggleSave,
  onToggleCompare,
}) => {
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [hub]);

  const projects =
    hub.kind === 'developer' ? hub.developer.projects : hub.projects;

  return (
    <article className="min-h-screen bg-[#F8F9FA] text-slate-900 pb-16">
      {/* Editorial Hub Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 py-8 sm:py-10">
          {/* Hierarchical Breadcrumb */}
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-5"
          >
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateHome();
              }}
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-teal-800 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Portal Home</span>
            </a>

            {hub.kind === 'category' && hub.cityName && hub.citySlug && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <a
                  href={getCanonicalCityPath(hub.citySlug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenCity(hub.citySlug!);
                  }}
                  className="hover:text-teal-800 transition-colors"
                >
                  {hub.cityName}
                </a>
              </>
            )}

            {hub.kind === 'developer' && hub.developer.cities[0] && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <a
                  href={getCanonicalCityPath(hub.developer.cities[0])}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenCity(hub.developer.cities[0]);
                  }}
                  className="hover:text-teal-800 transition-colors"
                >
                  {hub.developer.cities[0]}
                </a>
              </>
            )}

            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="font-semibold text-teal-800">
              {hub.kind === 'city'
                ? hub.cityName
                : hub.kind === 'category'
                  ? hub.cityName
                    ? `${hub.category.label} in ${hub.cityName}`
                    : hub.category.label
                  : hub.developer.name}
            </span>
          </nav>

          {/* Main Hub Title + Metrics */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-8">
              <p className="text-xs font-semibold text-teal-800 uppercase tracking-wider mb-2">
                {hub.kind === 'city'
                  ? 'City Real Estate Hub · Verified Inventory & Guides'
                  : hub.kind === 'category'
                    ? 'Property Category Directory'
                    : 'Verified Builder Portfolio'}
              </p>

              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                {hub.kind === 'city'
                  ? `Real Estate & Verified Projects in ${hub.cityName}`
                  : hub.kind === 'category'
                    ? hub.cityName
                      ? `${hub.category.label} in ${hub.cityName}`
                      : hub.category.headline
                    : `${hub.developer.name} — Projects & Floor Plans`}
              </h1>

              <p className="text-[15px] text-slate-600 mt-3 leading-relaxed max-w-2xl">
                {hub.kind === 'city'
                  ? `Explore ${hub.cityName} through dedicated locality guides, property categories, and RERA-verified developer portfolios—every project discoverable by neighborhood, typology, or builder.`
                  : hub.kind === 'category'
                    ? hub.category.intro
                    : `Browse ${hub.developer.projectCount} verified residential ${hub.developer.projectCount === 1 ? 'development' : 'developments'} by ${hub.developer.name} across ${hub.developer.localities.join(', ') || hub.developer.cities.join(', ')}.`}
              </p>
            </div>

            <div className="lg:col-span-4 grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Live Projects</p>
                <p className="font-mono-nums text-xl font-bold text-slate-950 mt-0.5">
                  {projects.length}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">
                  {hub.kind === 'city'
                    ? 'Locality Guides'
                    : hub.kind === 'category'
                      ? 'Avg Rate'
                      : 'Starting Price'}
                </p>
                <p className="font-mono-nums text-sm sm:text-base font-bold text-teal-800 mt-1 truncate">
                  {hub.kind === 'city'
                    ? `${hub.localities.length} Corridors`
                    : hub.kind === 'category'
                      ? hub.avgRateDisplay || hub.startingPriceDisplay || 'Market Verified'
                      : hub.developer.startingPriceDisplay || hub.developer.avgRateDisplay || 'On Request'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-[1440px] mx-auto px-6 pt-10 space-y-10">
        {/* CITY HUB: 3-Pillar Architecture Directory (Localities · Property Types · Developers) */}
        {hub.kind === 'city' && (
          <section
            aria-label={`${hub.cityName} Discovery Pillars`}
            className="grid grid-cols-1 lg:grid-cols-3 gap-6"
          >
            {/* Pillar 1: Localities */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-800 mb-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>01. Neighborhoods &amp; Guides</span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-950">
                  Localities in {hub.cityName}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Detailed market guides, ₹/sq.ft. bands, and corridor inventory.
                </p>

                <ul className="mt-4 divide-y divide-slate-100">
                  {hub.localities.slice(0, 10).map((loc) => (
                    <li key={loc.slug} className="py-2.5">
                      <a
                        href={getCanonicalLocalityPath(loc.slug)}
                        onClick={(e) => {
                          e.preventDefault();
                          onOpenLocality(loc.slug);
                        }}
                        className="group flex items-center justify-between gap-2 text-sm font-medium text-slate-800 hover:text-teal-800 transition-colors"
                      >
                        <span className="truncate">{loc.name}</span>
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono-nums text-slate-500 group-hover:text-teal-700 shrink-0">
                          {loc.projectCount > 0 ? `${loc.projectCount} projects` : 'Guide'}
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Pillar 2: Property Types */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-800 mb-1">
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>02. Property Categories</span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-950">
                  Property Types in {hub.cityName}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Browse verified residences grouped by architectural format.
                </p>

                <ul className="mt-4 divide-y divide-slate-100">
                  {hub.categories.map(({ category, projectCount }) => (
                    <li key={category.slug} className="py-2.5">
                      <a
                        href={getCanonicalCategoryPath(category.slug, hub.slug)}
                        onClick={(e) => {
                          e.preventDefault();
                          onOpenCategory(category.slug, hub.slug);
                        }}
                        className="group flex items-center justify-between gap-2 text-sm font-medium text-slate-800 hover:text-teal-800 transition-colors"
                      >
                        <span className="truncate">{category.label}</span>
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono-nums text-slate-500 group-hover:text-teal-700 shrink-0">
                          {projectCount > 0 ? `${projectCount} live` : 'Explore'}
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Pillar 3: Developers */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-800 mb-1">
                  <HardHat className="w-3.5 h-3.5 shrink-0" />
                  <span>03. Trusted Builders</span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-950">
                  Developers in {hub.cityName}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Explore RERA portfolios directly by builder track record.
                </p>

                {hub.developers.length === 0 ? (
                  <p className="text-sm text-slate-500 mt-6">
                    Builder portfolios appear automatically as developments are published.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-slate-100">
                    {hub.developers.slice(0, 10).map((dev) => (
                      <li key={dev.slug} className="py-2.5">
                        <a
                          href={getCanonicalDeveloperPath(dev.slug)}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenDeveloper(dev.slug);
                          }}
                          className="group flex items-center justify-between gap-2 text-sm font-medium text-slate-800 hover:text-teal-800 transition-colors"
                        >
                          <span className="truncate">{dev.name}</span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono-nums text-slate-500 group-hover:text-teal-700 shrink-0">
                            {dev.projectCount}{' '}
                            {dev.projectCount === 1 ? 'project' : 'projects'}
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        )}

        {/* CATEGORY HUB: Category Highlights + Cross-Links to Localities & Developers */}
        {hub.kind === 'category' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-950">
                What Defines This Category
              </h2>
              <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
                {hub.category.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-teal-700 font-bold mt-0.5" aria-hidden="true">
                      •
                    </span>
                    <span>{h}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-4 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-500 mb-2.5">
                  Switch Property Category
                </p>
                <div className="flex flex-wrap gap-2">
                  {PROPERTY_CATEGORIES.map((cat) => (
                    <a
                      key={cat.slug}
                      href={getCanonicalCategoryPath(cat.slug, hub.citySlug)}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenCategory(cat.slug, hub.citySlug);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        cat.slug === hub.category.slug
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800'
                      }`}
                    >
                      {cat.label}
                    </a>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-950 mb-3">
                  Localities with {hub.category.label}
                </h3>
                {hub.matchingLocalities.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No matching localities published in this category yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {hub.matchingLocalities.map((loc) => (
                      <li key={loc.slug}>
                        <a
                          href={getCanonicalLocalityPath(loc.slug)}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenLocality(loc.slug);
                          }}
                          className="flex items-center justify-between text-sm text-slate-700 hover:text-teal-800 transition-colors"
                        >
                          <span>{loc.name}</span>
                          <span className="font-mono-nums text-xs text-slate-500">
                            {loc.count} {loc.count === 1 ? 'project' : 'projects'}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="font-display text-sm font-bold text-slate-950 mb-3">
                  Builders Offering {hub.category.label}
                </h3>
                {hub.matchingDevelopers.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No active builders listed in this slice yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {hub.matchingDevelopers.map((dev) => (
                      <li key={dev.slug}>
                        <a
                          href={getCanonicalDeveloperPath(dev.slug)}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenDeveloper(dev.slug);
                          }}
                          className="flex items-center justify-between text-sm text-slate-700 hover:text-teal-800 transition-colors"
                        >
                          <span className="truncate pr-2">{dev.name}</span>
                          <span className="font-mono-nums text-xs text-slate-500 shrink-0">
                            {dev.projectCount}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        )}

        {/* DEVELOPER HUB: Localities & Categories Covered */}
        {hub.kind === 'developer' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 mb-3">
                Corridors &amp; Localities by {hub.developer.name}
              </h2>
              <div className="flex flex-wrap gap-2">
                {hub.matchingLocalities.map((loc) => (
                  <a
                    key={loc.slug}
                    href={getCanonicalLocalityPath(loc.slug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLocality(loc.slug);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors"
                  >
                    <Compass className="w-3.5 h-3.5 text-teal-700" />
                    <span>{loc.name}</span>
                    <span className="font-mono-nums text-slate-500">({loc.count})</span>
                  </a>
                ))}
              </div>
            </div>

            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 mb-3">
                Property Types Delivered
              </h2>
              <div className="flex flex-wrap gap-2">
                {hub.matchingCategories.map(({ category, count }) => (
                  <a
                    key={category.slug}
                    href={getCanonicalCategoryPath(category.slug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenCategory(category.slug, null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors"
                  >
                    <Building2 className="w-3.5 h-3.5 text-teal-700" />
                    <span>{category.label}</span>
                    <span className="font-mono-nums text-slate-500">({count})</span>
                  </a>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Projects Grid — All paths converge onto Individual Project Pages */}
        <section aria-labelledby="hub-projects-heading" className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2
                id="hub-projects-heading"
                className="font-display text-2xl font-bold text-slate-950 tracking-tight"
              >
                {hub.kind === 'city'
                  ? `Verified Developments in ${hub.cityName}`
                  : hub.kind === 'category'
                    ? `${hub.category.label}${hub.cityName ? ` in ${hub.cityName}` : ''}`
                    : `Projects by ${hub.developer.name}`}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Click any project to open verified floor plans, interactive master layouts, live units &amp; cost sheets.
              </p>
            </div>
            <span className="font-mono-nums text-xs text-slate-600 shrink-0">
              {projects.length} {projects.length === 1 ? 'Listing' : 'Listings'}
            </span>
          </div>

          {projects.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-display text-base font-semibold text-slate-950">
                No Published Developments Match This Slice Yet
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                As builders onboard new projects into the database, they appear here automatically. Explore our City Hub or Locality Guides in the meantime.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {projects.map((prop) => (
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
          )}

          {/* Direct indexable text links for search crawlers */}
          {projects.length > 0 && (
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">Direct Project Links:</span>
              {projects.map((prop) => (
                <a
                  key={prop.id}
                  href={getCanonicalProjectPath(prop.id)}
                  onClick={(e) => {
                    e.preventDefault();
                    onSelectProperty(prop);
                  }}
                  className="hover:text-teal-800 hover:underline transition-colors"
                >
                  {prop.title}
                </a>
              ))}
            </div>
          )}
        </section>
      </div>
    </article>
  );
};
