import React, { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { PropertyRecord } from '../types/property';
import { getCanonicalLocalityPath } from '../data/localityGuides';
import {
  buildPortalDirectoryLinks,
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
} from '../data/portalTaxonomy';
import { getCanonicalProjectPath } from '../utils/seoMeta';
import {
  EDITORIAL_ARTICLES,
  getCanonicalArticlePath,
  getCanonicalInsightsPath,
} from '../data/editorialContent';

interface PortalDirectoryFooterProps {
  properties: PropertyRecord[];
  variant?: 'full' | 'compact';
  onOpenCity: (citySlug: string) => void;
  onOpenLocality: (localitySlug: string) => void;
  onOpenCategory: (typeSlug: string, citySlug?: string | null) => void;
  onOpenDeveloper: (developerSlug: string) => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onOpenInsights?: () => void;
  onOpenArticle?: (slug: string) => void;
}

export const PortalDirectoryFooter: React.FC<PortalDirectoryFooterProps> = ({
  properties,
  variant = 'full',
  onOpenCity,
  onOpenLocality,
  onOpenCategory,
  onOpenDeveloper,
  onSelectProperty,
  onOpenInsights,
  onOpenArticle,
}) => {
  const links = useMemo(() => buildPortalDirectoryLinks(properties), [properties]);
  const primaryCitySlug = links.cities[0]?.slug || 'hyderabad';

  if (variant === 'compact') {
    return (
      <nav
        aria-label="Portal Discovery Directory"
        className="mt-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <span className="font-display font-semibold text-slate-900">
            Browse by City, Locality &amp; Type
          </span>
          <a
            href={getCanonicalCityPath(primaryCitySlug)}
            onClick={(e) => {
              e.preventDefault();
              onOpenCity(primaryCitySlug);
            }}
            className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
          >
            <span>{links.cities[0]?.name || 'Hyderabad'} Hub</span>
            <ArrowRight className="w-3 h-3" />
          </a>
        </div>

        <div className="space-y-2 text-[11px] text-slate-600 leading-relaxed">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-slate-800">Localities:</span>
            {links.localities.slice(0, 8).map((loc) => (
              <a
                key={loc.slug}
                href={getCanonicalLocalityPath(loc.slug)}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenLocality(loc.slug);
                }}
                className="hover:text-teal-800 hover:underline whitespace-nowrap"
              >
                {loc.name}
              </a>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-slate-800">Types:</span>
            {links.categories.map((cat) => (
              <a
                key={cat.slug}
                href={getCanonicalCategoryPath(cat.slug, primaryCitySlug)}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenCategory(cat.slug, primaryCitySlug);
                }}
                className="hover:text-teal-800 hover:underline whitespace-nowrap"
              >
                {cat.label}
              </a>
            ))}
          </div>

          {links.developers.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-slate-800">Developers:</span>
              {links.developers.slice(0, 6).map((dev) => (
                <a
                  key={dev.slug}
                  href={getCanonicalDeveloperPath(dev.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenDeveloper(dev.slug);
                  }}
                  className="hover:text-teal-800 hover:underline whitespace-nowrap"
                >
                  {dev.name}
                </a>
              ))}
            </div>
          )}

          {links.newLaunches.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-slate-800">Projects:</span>
              {links.newLaunches.slice(0, 4).map((prop) => (
                <a
                  key={prop.id}
                  href={getCanonicalProjectPath(prop.id)}
                  onClick={(e) => {
                    e.preventDefault();
                    onSelectProperty(prop);
                  }}
                  className="hover:text-teal-800 hover:underline truncate max-w-[160px]"
                >
                  {prop.title}
                </a>
              ))}
            </div>
          )}
          {onOpenArticle && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-slate-800">Guides:</span>
              {EDITORIAL_ARTICLES.slice(0, 3).map((art) => (
                <a
                  key={art.slug}
                  href={getCanonicalArticlePath(art.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenArticle(art.slug);
                  }}
                  className="hover:text-teal-800 hover:underline truncate max-w-[180px]"
                >
                  {art.targetKeyword}
                </a>
              ))}
            </div>
          )}
        </div>
      </nav>
    );
  }

  return (
    <footer
      aria-label="Real Estate Directory & Internal Links"
      className="bg-white border-t border-slate-200 mt-10"
    >
      <div className="max-w-[1440px] mx-auto px-6 py-10 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">
              Explore Properties by City, Locality, Type &amp; Developer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Structured discovery paths connecting every verified development across neighborhoods, property categories, and builders.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {links.cities.map((city) => (
              <a
                key={city.slug}
                href={getCanonicalCityPath(city.slug)}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenCity(city.slug);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>{city.name} Hub</span>
                <ArrowRight className="w-3 h-3" />
              </a>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
          {/* Column 1: Localities */}
          <div>
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Popular Localities
            </h3>
            <ul className="space-y-2 text-xs text-slate-700">
              {links.localities.map((loc) => (
                <li key={loc.slug}>
                  <a
                    href={getCanonicalLocalityPath(loc.slug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLocality(loc.slug);
                    }}
                    className="hover:text-teal-800 hover:underline flex items-center justify-between gap-2"
                  >
                    <span>{loc.name}</span>
                    {loc.projectCount > 0 && (
                      <span className="font-mono-nums text-slate-400">
                        {loc.projectCount}
                      </span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 2: Property Categories */}
          <div>
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Property Categories
            </h3>
            <ul className="space-y-2 text-xs text-slate-700">
              {links.categories.map((cat) => (
                <li key={cat.slug}>
                  <a
                    href={getCanonicalCategoryPath(cat.slug, primaryCitySlug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenCategory(cat.slug, primaryCitySlug);
                    }}
                    className="hover:text-teal-800 hover:underline flex items-center justify-between gap-2"
                  >
                    <span>{cat.label}</span>
                    {cat.projectCount > 0 && (
                      <span className="font-mono-nums text-slate-400">
                        {cat.projectCount}
                      </span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Verified Developers */}
          <div>
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Developers &amp; Builders
            </h3>
            {links.developers.length === 0 ? (
              <p className="text-xs text-slate-400">
                Developer portfolios populate as projects are published.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-700">
                {links.developers.map((dev) => (
                  <li key={dev.slug}>
                    <a
                      href={getCanonicalDeveloperPath(dev.slug)}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenDeveloper(dev.slug);
                      }}
                      className="hover:text-teal-800 hover:underline flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{dev.name}</span>
                      <span className="font-mono-nums text-slate-400 shrink-0">
                        {dev.projectCount}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Column 4: Newly Launched & Featured Developments */}
          <div>
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Newly Launched &amp; Featured
            </h3>
            {links.newLaunches.length === 0 ? (
              <p className="text-xs text-slate-400">
                Published project pages appear here automatically.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-700">
                {links.newLaunches.map((prop) => (
                  <li key={prop.id}>
                    <a
                      href={getCanonicalProjectPath(prop.id)}
                      onClick={(e) => {
                        e.preventDefault();
                        onSelectProperty(prop);
                      }}
                      className="hover:text-teal-800 hover:underline block truncate"
                    >
                      {prop.title} · {prop.locality}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {(onOpenInsights || onOpenArticle) && (
          <div className="border-t border-slate-100 pt-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500">
                Hyderabad Buyer Research, Legal Checklists &amp; Corridor Comparisons
              </h3>
              {onOpenInsights && (
                <a
                  href={getCanonicalInsightsPath()}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenInsights();
                  }}
                  className="text-xs font-semibold text-teal-800 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>All Editorial Guides ({EDITORIAL_ARTICLES.length})</span>
                  <ArrowRight className="w-3 h-3" />
                </a>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-700">
              {EDITORIAL_ARTICLES.slice(0, 4).map((art) => (
                <a
                  key={art.slug}
                  href={getCanonicalArticlePath(art.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenArticle?.(art.slug);
                  }}
                  className="hover:text-teal-800 hover:underline truncate"
                >
                  {art.pillarLabel}: {art.title}
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </footer>
  );
};
