import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Newspaper,
  RefreshCw,
} from 'lucide-react';
import {
  fetchRealEstateNews,
  NEWS_IMAGE_BY_KEY,
  readCachedNews,
} from '../services/newsService';
import { NewsTopicFilter, RealEstateNewsItem } from '../types/news';

interface RealEstateNewsColumnProps {
  initialTopic?: NewsTopicFilter;
  onOpenFullNews: (topic: NewsTopicFilter) => void;
  className?: string;
}

const COMPACT_TOPICS: Array<{ value: NewsTopicFilter; label: string }> = [
  { value: 'hyderabad', label: 'Hyderabad' },
  { value: 'all', label: 'All' },
  { value: 'bangalore', label: 'Bangalore' },
  { value: 'rera', label: 'RERA' },
];

const EditorialThumbnail: React.FC<{
  item: RealEstateNewsItem;
  className?: string;
}> = ({ item, className = 'h-40 w-full' }) => {
  const [failed, setFailed] = useState(false);
  const src = NEWS_IMAGE_BY_KEY[item.imageKey] || NEWS_IMAGE_BY_KEY.skyline;

  if (failed) {
    return (
      <div
        className={`${className} rounded-lg bg-gradient-to-br from-slate-100 via-stone-100 to-teal-50 border border-slate-200 flex flex-col items-center justify-center p-4 text-center`}
      >
        <Building2 className="w-6 h-6 text-teal-700 mb-1.5" />
        <p className="text-xs font-medium text-slate-700 line-clamp-2">
          {item.category}
        </p>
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

export const RealEstateNewsColumn: React.FC<RealEstateNewsColumnProps> = ({
  initialTopic = 'hyderabad',
  onOpenFullNews,
  className = '',
}) => {
  const [topic, setTopic] = useState<NewsTopicFilter>(initialTopic);
  const [items, setItems] = useState<RealEstateNewsItem[]>(
    () => readCachedNews(initialTopic)?.items || []
  );
  const [loading, setLoading] = useState<boolean>(
    () => !readCachedNews(initialTopic)
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTopic(initialTopic);
  }, [initialTopic]);

  const loadTopic = useCallback(
    async (targetTopic: NewsTopicFilter, forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = readCachedNews(targetTopic);
        if (cached) {
          setItems(cached.items);
          setLoading(false);
          setError(null);
          return;
        }
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchRealEstateNews(targetTopic, forceRefresh);
        setItems(res.items);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load real estate articles right now.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadTopic(topic, false);
  }, [topic, loadTopic]);

  const leadStory = items[0] || null;
  const briefStories = items.slice(1, 6);

  return (
    <aside
      aria-label="News and Articles"
      className={`bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col ${className}`}
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-4 border-b border-slate-200 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
              Market Dispatch
            </p>
            <h2 className="font-display text-lg font-bold text-slate-950 leading-snug mt-0.5 [text-wrap:balance]">
              News and Articles
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Read what&apos;s happening in Real Estate
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTopic(topic, true)}
            aria-label="Refresh real estate news"
            title="Refresh latest headlines"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Interactive Filter Control */}
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          role="tablist"
          aria-label="Filter news column by topic"
        >
          {COMPACT_TOPICS.map((opt) => {
            const active = topic === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTopic(opt.value)}
                className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="p-5 flex-1">
        {loading && items.length === 0 ? (
          <div className="space-y-4">
            <div className="h-40 rounded-lg bg-slate-100 animate-pulse" />
            <div className="space-y-2">
              <div className="h-3.5 w-3/4 rounded bg-slate-100 animate-pulse" />
              <div className="h-3.5 w-full rounded bg-slate-100 animate-pulse" />
            </div>
            {[1, 2, 3].map((row) => (
              <div key={row} className="pt-3 border-t border-slate-100 space-y-1.5">
                <div className="h-3 w-1/3 rounded bg-slate-100 animate-pulse" />
                <div className="h-3.5 w-full rounded bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
        ) : error && items.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <Newspaper className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-600 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void loadTopic(topic, true)}
              className="px-3.5 py-1.5 text-xs font-medium text-teal-800 bg-slate-50 border border-slate-200 hover:border-teal-700 rounded-lg transition-colors"
            >
              Retry Feed
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <Newspaper className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-600">
              No recent articles available for this topic.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {leadStory && (
              <a
                href={leadStory.link}
                target="_blank"
                rel="noopener noreferrer"
                className="group block space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-lg"
              >
                <EditorialThumbnail item={leadStory} className="h-40 w-full" />
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                  <span className="font-semibold text-teal-800">
                    {leadStory.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[140px]">
                    {leadStory.sourceName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{leadStory.publishedLabel}</span>
                </div>
                <h3 className="font-display text-sm font-semibold text-slate-950 leading-snug group-hover:text-teal-800 transition-colors">
                  {leadStory.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                  {leadStory.summary}
                </p>
              </a>
            )}

            {briefStories.length > 0 && (
              <div className="divide-y divide-slate-100 border-t border-slate-200">
                {briefStories.map((item, idx) => (
                  <a
                    key={item.id}
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group py-3 flex items-start gap-2.5 hover:bg-slate-50/70 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <span className="font-mono-nums text-[11px] font-semibold text-slate-400 pt-0.5 shrink-0">
                      {String(idx + 2).padStart(2, '0')}.
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                        <span className="font-medium text-slate-700">
                          {item.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[125px]">
                          {item.sourceName}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-900 leading-snug group-hover:text-teal-800 transition-colors line-clamp-2">
                        {item.title}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="tabular-nums">{item.publishedLabel}</span>
                        <span className="inline-flex items-center gap-0.5 text-teal-700 font-medium opacity-80 group-hover:opacity-100">
                          Read
                          <ArrowUpRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer CTA */}
      <div className="px-5 py-3.5 bg-slate-50/80 border-t border-slate-200 flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500 tabular-nums">
          {items.length > 0 ? `${items.length} curated dispatches` : 'Live industry feed'}
        </span>
        <button
          type="button"
          onClick={() => onOpenFullNews(topic)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950 whitespace-nowrap shrink-0"
        >
          All News &amp; Articles
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </aside>
  );
};
