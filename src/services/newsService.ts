import {
  NewsEditorialImageKey,
  NewsTopicFilter,
  RealEstateNewsResponse,
} from '../types/news';
import { parseApiJsonResponse } from '../utils/apiResponse';

const NEWS_SESSION_PREFIX = 'sirinava_real_estate_news_v1:';
const CLIENT_NEWS_TTL_MS = 10 * 60 * 1000;

const memoryCache = new Map<
  NewsTopicFilter,
  { expiresAt: number; payload: RealEstateNewsResponse }
>();
const inFlightRequests = new Map<NewsTopicFilter, Promise<RealEstateNewsResponse>>();

export const NEWS_TOPIC_OPTIONS: Array<{ value: NewsTopicFilter; label: string }> = [
  { value: 'hyderabad', label: 'Hyderabad' },
  { value: 'all', label: 'All News' },
  { value: 'bangalore', label: 'Bangalore' },
  { value: 'rera', label: 'RERA & Policy' },
  { value: 'infrastructure', label: 'Infra & Metro' },
  { value: 'luxury', label: 'Luxury Housing' },
];

export const NEWS_IMAGE_BY_KEY: Record<NewsEditorialImageKey, string> = {
  skyline: '/src/assets/images/news_lead_skyline_1795689822904.jpg',
  metro: '/src/assets/images/news_metro_infra_1795689823372.jpg',
  villa: '/src/assets/images/news_villa_courtyard_1795689823163.jpg',
  rera: '/src/assets/images/news_blueprint_rera_1795689823534.jpg',
};

export function readCachedNews(
  topic: NewsTopicFilter
): RealEstateNewsResponse | null {
  const mem = memoryCache.get(topic);
  if (mem && mem.expiresAt > Date.now()) {
    return mem.payload;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${NEWS_SESSION_PREFIX}${topic}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      expiresAt?: number;
      payload?: RealEstateNewsResponse;
    };
    if (!parsed?.payload || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(`${NEWS_SESSION_PREFIX}${topic}`);
      return null;
    }
    memoryCache.set(topic, { expiresAt: parsed.expiresAt, payload: parsed.payload });
    return parsed.payload;
  } catch {
    return null;
  }
}

function writeCachedNews(topic: NewsTopicFilter, payload: RealEstateNewsResponse) {
  const expiresAt = Date.now() + CLIENT_NEWS_TTL_MS;
  memoryCache.set(topic, { expiresAt, payload });
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${NEWS_SESSION_PREFIX}${topic}`,
      JSON.stringify({ expiresAt, payload })
    );
  } catch {
    // Ignore storage limits
  }
}

export async function fetchRealEstateNews(
  topic: NewsTopicFilter = 'hyderabad',
  forceRefresh = false
): Promise<RealEstateNewsResponse> {
  if (!forceRefresh) {
    const cached = readCachedNews(topic);
    if (cached) return cached;
    const inFlight = inFlightRequests.get(topic);
    if (inFlight) return inFlight;
  }

  const req = (async () => {
    const params = new URLSearchParams({ topic });
    if (forceRefresh) params.set('refresh', '1');
    const resp = await fetch(`/api/real-estate-news?${params.toString()}`);
    const payload = await parseApiJsonResponse<
      RealEstateNewsResponse & { error?: string }
    >(resp, 'Unable to load real estate news.');

    const normalized: RealEstateNewsResponse = {
      topic,
      fetchedAt: payload.fetchedAt || new Date().toISOString(),
      items: Array.isArray(payload.items) ? payload.items : [],
    };
    if (normalized.items.length > 0) {
      writeCachedNews(topic, normalized);
    }
    return normalized;
  })();

  inFlightRequests.set(topic, req);
  try {
    return await req;
  } finally {
    if (inFlightRequests.get(topic) === req) {
      inFlightRequests.delete(topic);
    }
  }
}
