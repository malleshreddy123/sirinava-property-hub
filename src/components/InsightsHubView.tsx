import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Compass,
  GitCompareArrows,
  MapPin,
  Newspaper,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  CONTENT_PILLARS,
  ContentPillarId,
  EDITORIAL_ARTICLES,
  EditorialArticle,
  getCanonicalArticlePath,
  getCanonicalInsightsPath,
  getRelatedEditorialArticles,
  matchLiveProjectsForArticle,
} from '../data/editorialContent';
import { getCanonicalLocalityPath } from '../data/localityGuides';
import { getCanonicalCategoryPath } from '../data/portalTaxonomy';
import { fuzzyMatchesQuery } from '../utils/fuzzySearch';
import { getCanonicalProjectPath } from '../utils/seoMeta';
import { getSanitizedPropertyMetrics } from '../utils/propertyMetrics';

interface InsightsHubViewProps {
  properties: PropertyRecord[];
  activeArticle: EditorialArticle | null;
  onOpenArticle: (slug: string) => void;
  onCloseArticle: () => void;
  onSelectProperty: (property: PropertyRecord) => void;
  onOpenLocality: (localitySlug: string) => void;
  onOpenCategory: (typeSlug: string, citySlug?: string | null) => void;
  onOpenTrends: () => void;
  onOpenNewsWire: () => void;
  onExploreProperties: () => void;
  onCompareProperties: (propertyIds: string[]) => void;
}

const EditorialFigure: React.FC<{
  src: string;
  alt: string;
  categoryLabel: string;
  className?: string;
}> = ({ src, alt, categoryLabel, className = 'h-56 w-full' }) => {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`${className} rounded-xl bg-gradient-to-br from-slate-100 via-stone-100 to-teal-50 border border-slate-200 flex flex-col items-center justify-center p-6 text-center`}
      >
        <Building2 className="w-8 h-8 text-teal-700 mb-2" />
        <p className="text-xs font-medium text-slate-700">{categoryLabel}</p>
      </div>
    );
  }

  return (
    <div className={`${className} overflow-hidden rounded-xl bg-slate-100 border border-slate-200/80`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
      />
    </div>
  );
};

export const InsightsHubView: React.FC<InsightsHubViewProps> = ({
  properties,
  activeArticle,
  onOpenArticle,
  onCloseArticle,
  onSelectProperty,
  onOpenLocality,
  onOpenCategory,
  onOpenTrends,
  onOpenNewsWire,
  onExploreProperties,
  onCompareProperties,
}) => {
  const [selectedPillar, setSelectedPillar] = useState<'all' | ContentPillarId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim();
    return EDITORIAL_ARTICLES.filter((article) => {
      if (selectedPillar !== 'all' && article.pillar !== selectedPillar) {
        return false;
      }
      if (!q) return true;
      return fuzzyMatchesQuery(
        q,
        `${article.title} ${article.subtitle} ${article.pillarLabel} ${article.targetKeyword} ${article.city}`
      );
    });
  }, [selectedPillar, searchQuery]);

  const countsByPillar = useMemo(() => {
    const counts: Record<ContentPillarId, number> = {
      project_research: 0,
      locality_guides: 0,
      market_intelligence: 0,
      buyer_education: 0,
      comparisons: 0,
    };
    EDITORIAL_ARTICLES.forEach((a) => {
      counts[a.pillar] += 1;
    });
    return counts;
  }, []);

  const handleCopyShareLink = (slug: string) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${getCanonicalArticlePath(slug)}`;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(url).then(() => {
        setCopiedSlug(slug);
        window.setTimeout(() => {
          setCopiedSlug((prev) => (prev === slug ? null : prev));
        }, 2400);
      });
    }
  };

  if (activeArticle) {
    const relatedArticles = getRelatedEditorialArticles(activeArticle, 3);
    const matchedProjects = matchLiveProjectsForArticle(activeArticle, properties, 4);
    const comparablePairIds =
      matchedProjects.length >= 2
        ? matchedProjects.slice(0, 3).map((p) => p.id)
        : properties.slice(0, 3).map((p) => p.id);

    return (
      <div className="bg-[#F8F9FA] min-h-full">
        {/* Article Masthead & Breadcrumb */}
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <nav aria-label="Breadcrumb" className="text-xs text-slate-500">
                <ol className="flex flex-wrap items-center gap-1.5">
                  <li>
                    <a
                      href="/"
                      onClick={(e) => {
                        e.preventDefault();
                        onExploreProperties();
                      }}
                      className="hover:text-teal-800 hover:underline"
                    >
                      Home
                    </a>
                  </li>
                  <li aria-hidden="true">/</li>
                  <li>
                    <a
                      href={getCanonicalInsightsPath()}
                      onClick={(e) => {
                        e.preventDefault();
                        onCloseArticle();
                      }}
                      className="hover:text-teal-800 hover:underline"
                    >
                      Insights &amp; Guides
                    </a>
                  </li>
                  <li aria-hidden="true">/</li>
                  <li className="text-teal-800 font-medium">{activeArticle.pillarLabel}</li>
                  <li aria-hidden="true">/</li>
                  <li className="text-slate-800 truncate max-w-[260px] sm:max-w-md">
                    {activeArticle.title}
                  </li>
                </ol>
              </nav>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyShareLink(activeArticle.slug)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  {copiedSlug === activeArticle.slug ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                      Link Copied
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5" />
                      Share Guide
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onCloseArticle}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  All Insights
                </button>
              </div>
            </div>

            <div className="max-w-4xl space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <span className="font-semibold uppercase tracking-wider text-teal-800">
                  {activeArticle.pillarLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeArticle.city}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activeArticle.readTimeMinutes} min read</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Updated {activeArticle.publishedLabel}</span>
              </div>

              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-950 leading-tight [text-wrap:balance]">
                {activeArticle.title}
              </h1>

              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-3xl">
                {activeArticle.subtitle}
              </p>

              <p className="text-xs text-slate-500 pt-1">
                By <span className="font-semibold text-slate-800">{activeArticle.authorName}</span>
                {' · '}
                {activeArticle.authorRole}
              </p>
            </div>
          </div>
        </section>

        {/* Main Asymmetric 8 + 4 Long-Form Reader */}
        <div className="max-w-[1440px] mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <article className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-8">
            <figure className="space-y-2">
              <EditorialFigure
                src={activeArticle.coverImage}
                alt={activeArticle.coverImageAlt}
                categoryLabel={activeArticle.pillarLabel}
                className="h-64 sm:h-96 w-full"
              />
              <figcaption className="text-xs text-slate-500">
                {activeArticle.coverImageAlt}
              </figcaption>
            </figure>

            {/* Long-form prose sections constrained to comfortable reading measure */}
            <div className="space-y-8 max-w-2xl">
              {activeArticle.sections.map((section) => (
                <section key={section.heading} className="space-y-4">
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 leading-snug [text-wrap:balance]">
                    {section.heading}
                  </h2>

                  {section.paragraphs.map((para, idx) => (
                    <p key={idx} className="text-[15px] text-slate-700 leading-relaxed">
                      {para}
                    </p>
                  ))}

                  {section.calloutMetric && (
                    <div className="bg-[#F8F9FA] border border-slate-200 rounded-xl p-4 sm:p-5 space-y-1">
                      <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                        {section.calloutMetric.label}
                      </p>
                      <p className="font-display font-mono-nums text-2xl font-bold text-teal-800">
                        {section.calloutMetric.value}
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {section.calloutMetric.note}
                      </p>
                    </div>
                  )}

                  {section.bullets && section.bullets.length > 0 && (
                    <ul className="space-y-2.5 pt-1">
                      {section.bullets.map((bullet, bIdx) => (
                        <li
                          key={bIdx}
                          className="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-1" />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>

            {/* Structured Comparison / Benchmark Table */}
            {activeArticle.comparisonTable && (
              <section className="pt-2 space-y-3">
                <h2 className="font-display text-xl font-bold text-slate-950">
                  {activeArticle.comparisonTable.caption}
                </h2>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        {activeArticle.comparisonTable.columns.map((col) => (
                          <th
                            key={col}
                            scope="col"
                            className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeArticle.comparisonTable.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50/60">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`px-4 py-3 font-mono-nums ${
                                cIdx === 0
                                  ? 'font-semibold text-slate-900'
                                  : 'text-slate-700'
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* FAQs */}
            {activeArticle.faqs.length > 0 && (
              <section className="pt-4 border-t border-slate-200 space-y-4 max-w-2xl">
                <h2 className="font-display text-xl font-bold text-slate-950">
                  Buyer Questions &amp; Clarifications
                </h2>
                <dl className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-[#F8F9FA]">
                  {activeArticle.faqs.map((faq) => (
                    <div key={faq.question} className="p-4 sm:p-5 space-y-1.5">
                      <dt className="text-sm font-semibold text-slate-950">
                        {faq.question}
                      </dt>
                      <dd className="text-sm text-slate-600 leading-relaxed">
                        {faq.answer}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </article>

          {/* Right Sticky Context Rail */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-20">
            {/* Key Takeaways */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-slate-950 border-b border-slate-100 pb-2.5">
                <BookOpen className="w-4 h-4 text-teal-700 shrink-0" />
                <h3 className="font-display text-base font-bold">
                  Key Takeaways
                </h3>
              </div>
              <ul className="space-y-2.5">
                {activeArticle.keyTakeaways.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed"
                  >
                    <span className="font-mono-nums font-semibold text-teal-800 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Live Projects Matched from Inventory */}
            {matchedProjects.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
                    <h3 className="font-display text-base font-bold text-slate-950">
                      Verified Projects Referenced
                    </h3>
                  </div>
                  <span className="text-xs font-mono-nums text-slate-500">
                    {matchedProjects.length} live
                  </span>
                </div>

                <div className="divide-y divide-slate-100">
                  {matchedProjects.map((prop) => {
                    const metrics = getSanitizedPropertyMetrics(prop);
                    return (
                      <a
                        key={prop.id}
                        href={getCanonicalProjectPath(prop.id)}
                        onClick={(e) => {
                          e.preventDefault();
                          onSelectProperty(prop);
                        }}
                        className="group py-3 flex items-start justify-between gap-3 hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-slate-950 group-hover:text-teal-800 truncate">
                            {prop.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {prop.locality}, {prop.city}
                            {prop.reraId ? ` · RERA ${prop.reraId}` : ''}
                          </p>
                          <p className="text-xs font-mono-nums font-semibold text-teal-800">
                            {metrics.priceDisplay}
                          </p>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-800 shrink-0 mt-1" />
                      </a>
                    );
                  })}
                </div>

                {comparablePairIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => onCompareProperties(comparablePairIds)}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                  >
                    <GitCompareArrows className="w-3.5 h-3.5" />
                    Compare Projects Side-by-Side
                  </button>
                )}
              </div>
            )}

            {/* Linked Localities & Property Categories */}
            {((activeArticle.linkedLocalitySlugs && activeArticle.linkedLocalitySlugs.length > 0) ||
              (activeArticle.linkedCategorySlugs && activeArticle.linkedCategorySlugs.length > 0)) && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
                  <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Explore Corridors &amp; Formats
                  </h3>
                </div>
                <div className="space-y-2 text-xs">
                  {activeArticle.linkedLocalitySlugs?.map((slug) => (
                    <a
                      key={slug}
                      href={getCanonicalLocalityPath(slug)}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenLocality(slug);
                      }}
                      className="flex items-center justify-between py-1.5 text-slate-700 hover:text-teal-800 hover:underline capitalize"
                    >
                      <span>{slug.replace(/-/g, ' ')} Locality Guide</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    </a>
                  ))}
                  {activeArticle.linkedCategorySlugs?.map((catSlug) => (
                    <a
                      key={catSlug}
                      href={getCanonicalCategoryPath(catSlug, 'hyderabad')}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenCategory(catSlug, 'hyderabad');
                      }}
                      className="flex items-center justify-between py-1.5 text-slate-700 hover:text-teal-800 hover:underline capitalize"
                    >
                      <span>{catSlug.replace(/-/g, ' ')} in Hyderabad</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Related Editorial Articles */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="font-display text-base font-bold text-slate-950">
                  Related Reading
                </h3>
                <button
                  type="button"
                  onClick={onOpenTrends}
                  className="text-xs font-medium text-teal-800 hover:underline whitespace-nowrap"
                >
                  Market Trends →
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {relatedArticles.map((rel) => (
                  <a
                    key={rel.slug}
                    href={getCanonicalArticlePath(rel.slug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenArticle(rel.slug);
                    }}
                    className="group py-3 block space-y-1 hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <p className="text-[11px] font-medium text-teal-800">
                      {rel.pillarLabel} · {rel.readTimeMinutes} min read
                    </p>
                    <p className="text-xs font-semibold text-slate-950 group-hover:text-teal-800 leading-snug">
                      {rel.title}
                    </p>
                  </a>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  const leadArticle =
    filteredArticles.find((a) => a.featuredOnHub) || filteredArticles[0] || null;
  const secondaryArticles = filteredArticles
    .filter((a) => !leadArticle || a.slug !== leadArticle.slug)
    .slice(0, 4);
  const archiveArticles = filteredArticles.filter(
    (a) =>
      (!leadArticle || a.slug !== leadArticle.slug) &&
      !secondaryArticles.some((s) => s.slug === a.slug)
  );

  return (
    <div className="space-y-6">
      {/* 5-Pillar Editorial Strategy Directory */}
      <section
        aria-label="Content Publishing Strategy Pillars"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        {CONTENT_PILLARS.map((pillar) => {
          const active = selectedPillar === pillar.id;
          return (
            <button
              key={pillar.id}
              type="button"
              onClick={() =>
                setSelectedPillar((prev) => (prev === pillar.id ? 'all' : pillar.id))
              }
              className={`text-left p-4 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${
                active
                  ? 'bg-slate-950 border-slate-950 text-white'
                  : 'bg-white border-slate-200 hover:border-teal-700 text-slate-900'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      active ? 'text-teal-300' : 'text-teal-800'
                    }`}
                  >
                    {pillar.label}
                  </span>
                  <span
                    className={`font-mono-nums text-xs ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {countsByPillar[pillar.id]}
                  </span>
                </div>
                <p
                  className={`text-[11px] leading-relaxed ${
                    active ? 'text-slate-200' : 'text-slate-600'
                  }`}
                >
                  {pillar.exampleFocus}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Filter Bar & Cross-Section Links */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          role="tablist"
          aria-label="Editorial guide categories"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedPillar === 'all'}
            onClick={() => setSelectedPillar('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              selectedPillar === 'all'
                ? 'bg-white text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            All Pillars ({EDITORIAL_ARTICLES.length})
          </button>
          {CONTENT_PILLARS.map((pillar) => {
            const active = selectedPillar === pillar.id;
            return (
              <button
                key={pillar.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedPillar(pillar.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {pillar.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              autoComplete="off"
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search RERA, Kokapet, cost sheet..."
              className="w-full h-9 pl-8 pr-7 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-700"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear insights search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenNewsWire}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Newspaper className="w-3.5 h-3.5 text-teal-700" />
            Live Press Wire
          </button>
        </div>
      </div>

      {filteredArticles.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto space-y-3">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="font-display text-lg font-semibold text-slate-950">
            No Editorial Guides Match Your Filter
          </h2>
          <p className="text-xs text-slate-600">
            Reset the category filter or clear your search term to view all Hyderabad research reports.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedPillar('all');
              setSearchQuery('');
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
          >
            Show All Editorial Guides
          </button>
        </div>
      ) : (
        /* 3-Tier Editorial Broadsheet Archive + Live Property Research Rail */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {/* Tier 1: Lead Editorial Feature */}
            {leadArticle && (
              <article className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
                <a
                  href={getCanonicalArticlePath(leadArticle.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenArticle(leadArticle.slug);
                  }}
                  className="group block space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-lg"
                >
                  <EditorialFigure
                    src={leadArticle.coverImage}
                    alt={leadArticle.coverImageAlt}
                    categoryLabel={leadArticle.pillarLabel}
                    className="h-60 sm:h-80 w-full"
                  />
                  <div className="space-y-2.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-semibold text-teal-800">
                        {leadArticle.pillarLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{leadArticle.targetKeyword}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{leadArticle.readTimeMinutes} min read</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{leadArticle.publishedLabel}</span>
                    </div>

                    <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 leading-snug [text-wrap:balance] group-hover:text-teal-800 transition-colors">
                      {leadArticle.title}
                    </h2>

                    <p className="text-sm text-slate-600 leading-relaxed">
                      {leadArticle.subtitle}
                    </p>

                    <span className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-teal-800 group-hover:text-teal-950">
                      Read Complete Guide
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </a>
              </article>
            )}

            {/* Tier 2: Secondary Research Grid */}
            {secondaryArticles.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {secondaryArticles.map((article) => (
                  <article
                    key={article.slug}
                    className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col"
                  >
                    <a
                      href={getCanonicalArticlePath(article.slug)}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenArticle(article.slug);
                      }}
                      className="group flex-1 flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-lg"
                    >
                      <div className="space-y-3">
                        <EditorialFigure
                          src={article.coverImage}
                          alt={article.coverImageAlt}
                          categoryLabel={article.pillarLabel}
                          className="h-44 w-full"
                        />
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-teal-800">
                            {article.pillarLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{article.city}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{article.readTimeMinutes} min read</span>
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-950 leading-snug group-hover:text-teal-800 transition-colors [text-wrap:balance]">
                          {article.title}
                        </h3>
                        <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                          {article.subtitle}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span className="text-slate-400 tabular-nums">
                          {article.publishedLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-teal-800 group-hover:text-teal-950">
                          Read Guide
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </a>
                  </article>
                ))}
              </div>
            )}

            {/* Tier 3: Remaining Editorial Archive Index */}
            {archiveArticles.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="font-display text-base font-semibold text-slate-950">
                    Further Research &amp; Buyer Handbooks
                  </h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {archiveArticles.length} guides
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {archiveArticles.map((article) => (
                    <a
                      key={article.slug}
                      href={getCanonicalArticlePath(article.slug)}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenArticle(article.slug);
                      }}
                      className="group py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50/70 -mx-2 px-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          <span className="font-semibold text-teal-800">
                            {article.pillarLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{article.readTimeMinutes} min read</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{article.publishedLabel}</span>
                        </div>
                        <p className="font-display text-sm font-semibold text-slate-950 group-hover:text-teal-800 transition-colors">
                          {article.title}
                        </p>
                        <p className="text-xs text-slate-600 line-clamp-1">
                          {article.subtitle}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-800 shrink-0 mt-1" />
                    </a>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Editorial Directory & Action Rail */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-20">
            {/* Quick-Read Directory Index */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Hyderabad Knowledge Index
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Curated briefs across all 5 research pillars
                  </p>
                </div>
                <span className="text-xs font-mono-nums text-slate-500">
                  {EDITORIAL_ARTICLES.length} total
                </span>
              </div>

              <div className="px-5 divide-y divide-slate-100">
                {EDITORIAL_ARTICLES.map((article, idx) => (
                  <a
                    key={article.slug}
                    href={getCanonicalArticlePath(article.slug)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenArticle(article.slug);
                    }}
                    className="group py-3 flex items-start gap-3 hover:bg-slate-50/70 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <span className="font-mono-nums text-xs font-semibold text-slate-400 pt-0.5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[11px] font-medium text-teal-800">
                        {article.pillarLabel} · {article.readTimeMinutes}m
                      </p>
                      <p className="text-xs font-semibold text-slate-900 leading-snug group-hover:text-teal-800 transition-colors">
                        {article.title}
                      </p>
                    </div>
                  </a>
                ))}
              </div>
            </div>

            {/* Interactive Market Tools Shortcut */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-slate-950">
                <Compass className="w-4 h-4 text-teal-700 shrink-0" />
                <h3 className="font-display text-sm font-semibold">
                  Apply Research to Live Projects
                </h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Move seamlessly from editorial research into live TS-RERA cost sheets, neighbourhood benchmarks, and side-by-side comparisons.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenTrends}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-teal-700" />
                  Price Trends
                </button>
                {properties.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => onCompareProperties(properties.slice(0, 3).map((p) => p.id))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <GitCompareArrows className="w-3.5 h-3.5 text-teal-700" />
                    Compare Top Projects
                  </button>
                )}
                <button
                  type="button"
                  onClick={onExploreProperties}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Explore Listings
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
