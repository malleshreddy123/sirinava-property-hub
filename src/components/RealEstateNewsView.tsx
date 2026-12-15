import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  Compass,
  Newspaper,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  fetchRealEstateNews,
  NEWS_IMAGE_BY_KEY,
  NEWS_TOPIC_OPTIONS,
  readCachedNews,
} from '../services/newsService';
import { NewsTopicFilter, RealEstateNewsItem } from '../types/news';
import { fuzzyMatchesQuery } from '../utils/fuzzySearch';

interface RealEstateNewsViewProps {
  initialTopic?: NewsTopicFilter;
  onExploreCity: (city: string) => void;
  onExploreProperties: () => void;
}

const ArticleFigure: React.FC<{
  item: RealEstateNewsItem;
  className?: string;
}> = ({ item, className = 'h-52 w-full' }) => {
  const [failed, setFailed] = useState(false);
  const src = NEWS_IMAGE_BY_KEY[item.imageKey] || NEWS_IMAGE_BY_KEY.skyline;

  if (failed) {
    return (
      <div
        className={`${className} rounded-lg bg-gradient-to-br from-slate-100 via-stone-100 to-teal-50 border border-slate-200 flex flex-col items-center justify-center p-6 text-center`}
      >
        <Building2 className="w-8 h-8 text-teal-700 mb-2" />
        <p className="text-xs font-medium text-slate-700">{item.category}</p>
      </div>
    );
  }

  return (
    <div className={`${className} overflow-hidden rounded-lg bg-slate-100`}>
      <img
        src={src}
        alt={item.title}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
      />
    </div>
  );
};

export const RealEstateNewsView: React.FC<RealEstateNewsViewProps> = ({
  initialTopic = 'hyderabad',
  onExploreCity,
  onExploreProperties,
}) => {
  const [topic, setTopic] = useState<NewsTopicFilter>(initialTopic);
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<RealEstateNewsItem[]>(
    () => readCachedNews(initialTopic)?.items || []
  );
  const [fetchedAt, setFetchedAt] = useState<string>(
    () => readCachedNews(initialTopic)?.fetchedAt || ''
  );
  const [loading, setLoading] = useState<boolean>(
    () => !readCachedNews(initialTopic)
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTopic(initialTopic);
  }, [initialTopic]);

  const loadNews = useCallback(
    async (targetTopic: NewsTopicFilter, forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = readCachedNews(targetTopic);
        if (cached) {
          setItems(cached.items);
          setFetchedAt(cached.fetchedAt);
          setLoading(false);
          setError(null);
          return;
        }
      }

      setLoading(true);
      setError(null);
      try {
        const result = await fetchRealEstateNews(targetTopic, forceRefresh);
        setItems(result.items);
        setFetchedAt(result.fetchedAt);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load real estate news right now.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadNews(topic, false);
  }, [topic, loadNews]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return items;
    return items.filter((item) =>
      fuzzyMatchesQuery(
        q,
        `${item.title} ${item.sourceName} ${item.category} ${item.summary}`
      )
    );
  }, [items, searchQuery]);

  const leadArticle = filteredItems[0] || null;
  const secondaryFeatures = filteredItems.slice(1, 5);
  const moreStories = filteredItems.slice(5, 9);
  const headlinesColumn = filteredItems.slice(0, 12);

  const formattedUpdatedTime = useMemo(() => {
    if (!fetchedAt) return '';
    const dt = new Date(fetchedAt);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [fetchedAt]);

  return (
    <div className="space-y-6">
      {/* Topic Filter & Headline Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          role="tablist"
          aria-label="News topic categories"
        >
          {NEWS_TOPIC_OPTIONS.map((opt) => {
            const active = topic === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTopic(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {opt.label}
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
              placeholder="Filter headlines or publications..."
              className="w-full h-9 pl-8 pr-7 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-700"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear news search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void loadNews(topic, true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="h-72 rounded-lg bg-slate-100 animate-pulse" />
            <div className="h-6 w-3/4 rounded bg-slate-100 animate-pulse" />
            <div className="h-4 w-full rounded bg-slate-100 animate-pulse" />
          </div>
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            {[1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="space-y-1.5 pb-3 border-b border-slate-100">
                <div className="h-3 w-1/3 rounded bg-slate-100 animate-pulse" />
                <div className="h-4 w-full rounded bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      ) : error && items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto space-y-3">
          <Newspaper className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="font-display text-base font-semibold text-slate-950">
            Unable to Load Real Estate Dispatch
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={() => void loadNews(topic, true)}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
          >
            Retry News Feed
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto space-y-3">
          <Newspaper className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="font-display text-base font-semibold text-slate-950">
            No Matching Articles Found
          </h2>
          <p className="text-xs text-slate-600">
            Clear your keyword filter or switch topics to view the latest headlines.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setTopic('all');
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
          >
            Reset News Filters
          </button>
        </div>
      ) : (
        /* 3-Tier Editorial Broadsheet Layout: 8-Col Feature Canvas + 4-Col News Digest Column */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Features Canvas */}
          <div className="lg:col-span-8 space-y-6">
            {leadArticle && (
              <article className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
                <a
                  href={leadArticle.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group block space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-lg"
                >
                  <ArticleFigure
                    item={leadArticle}
                    className="h-60 sm:h-80 w-full"
                  />
                  <div className="space-y-2.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-semibold text-teal-800">
                        {leadArticle.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">
                        {leadArticle.sourceName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {leadArticle.publishedLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{leadArticle.readTimeLabel}</span>
                    </div>

                    <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 leading-snug [text-wrap:balance] group-hover:text-teal-800 transition-colors">
                      {leadArticle.title}
                    </h2>

                    <p className="text-sm text-slate-600 leading-relaxed">
                      {leadArticle.summary}
                    </p>

                    <span className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-teal-800 group-hover:text-teal-950">
                      Read Full Article on {leadArticle.sourceName}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </a>
              </article>
            )}

            {secondaryFeatures.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {secondaryFeatures.map((item) => (
                  <article
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col"
                  >
                    <a
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex-1 flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-lg"
                    >
                      <div className="space-y-3">
                        <ArticleFigure item={item} className="h-44 w-full" />
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-teal-800">
                            {item.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[140px]">
                            {item.sourceName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {item.publishedLabel}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-950 leading-snug group-hover:text-teal-800 transition-colors">
                          {item.title}
                        </h3>
                        <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                          {item.summary}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span className="text-slate-400">{item.readTimeLabel}</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-teal-800 group-hover:text-teal-950">
                          Read Article
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </a>
                  </article>
                ))}
              </div>
            )}

            {moreStories.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="font-display text-base font-semibold text-slate-950">
                    Further Industry Reading
                  </h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {moreStories.length} reports
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {moreStories.map((item) => (
                    <a
                      key={item.id}
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50/70 -mx-2 px-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          <span className="font-semibold text-teal-800">
                            {item.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{item.sourceName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{item.publishedLabel}</span>
                        </div>
                        <p className="font-display text-sm font-semibold text-slate-950 group-hover:text-teal-800 transition-colors">
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-600 line-clamp-1">
                          {item.summary}
                        </p>
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-teal-800 shrink-0 mt-1" />
                    </a>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Editorial Headlines & City Watch Column */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-20">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Latest Headlines Column
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {formattedUpdatedTime
                      ? `Updated at ${formattedUpdatedTime}`
                      : 'Curated real estate press wire'}
                  </p>
                </div>
                <span className="text-xs font-mono-nums text-slate-500">
                  {headlinesColumn.length} stories
                </span>
              </div>

              <div className="px-5 divide-y divide-slate-100">
                {headlinesColumn.map((item, idx) => (
                  <a
                    key={item.id}
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group py-3.5 flex items-start gap-3 hover:bg-slate-50/70 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <span className="font-mono-nums text-xs font-semibold text-slate-400 pt-0.5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                        <span className="font-medium text-teal-800">
                          {item.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[130px]">
                          {item.sourceName}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900 leading-snug group-hover:text-teal-800 transition-colors">
                        {item.title}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="tabular-nums">{item.publishedLabel}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-800" />
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            </div>

            {/* Companion Explorer Shortcut Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-slate-950">
                <Compass className="w-4 h-4 text-teal-700 shrink-0" />
                <h3 className="font-display text-sm font-semibold">
                  Explore Live Developments
                </h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Compare verified RERA-registered projects, floor plans, and unit cost sheets in the markets covered above.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onExploreCity('Hyderabad')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Hyderabad Projects
                </button>
                <button
                  type="button"
                  onClick={() => onExploreCity('Bangalore')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Bangalore Projects
                </button>
                <button
                  type="button"
                  onClick={onExploreProperties}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  All Properties
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
