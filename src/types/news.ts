export type NewsTopicFilter =
  | 'all'
  | 'bangalore'
  | 'hyderabad'
  | 'rera'
  | 'infrastructure'
  | 'luxury';

export type NewsEditorialImageKey = 'skyline' | 'metro' | 'villa' | 'rera';

export interface RealEstateNewsItem {
  id: string;
  title: string;
  summary: string;
  link: string;
  sourceName: string;
  sourceUrl: string;
  publishedAtIso: string;
  publishedLabel: string;
  category: string;
  imageKey: NewsEditorialImageKey;
  readTimeLabel: string;
}

export interface RealEstateNewsResponse {
  topic: NewsTopicFilter;
  fetchedAt: string;
  items: RealEstateNewsItem[];
}
