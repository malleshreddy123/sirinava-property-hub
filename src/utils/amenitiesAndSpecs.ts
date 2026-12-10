import {
  AmenityCategoryKey,
  CategorizedAmenities,
  FIELD_LIMITS,
  PropertyRecord,
  PropertySpecificationItem,
} from '../types/property';

export interface AmenityCategoryMeta {
  key: AmenityCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const AMENITY_CATEGORY_META: AmenityCategoryMeta[] = [
  {
    key: 'outdoor',
    label: 'Outdoor Amenities',
    shortLabel: 'Outdoor',
    description: 'Podium courts, pools, parks, tracks & open-air recreation',
  },
  {
    key: 'indoorClubhouse',
    label: 'Indoor / Clubhouse Amenities',
    shortLabel: 'Indoor / Clubhouse',
    description: 'Clubhouse facilities, indoor sports, lounges & community halls',
  },
  {
    key: 'rooftop',
    label: 'Rooftop Amenities',
    shortLabel: 'Rooftop',
    description: 'Terrace & sky-level decks, sky bridges & rooftop leisure',
  },
  {
    key: 'stilt',
    label: 'Stilt Amenities',
    shortLabel: 'Stilt',
    description: 'Open stilt-level activity zones, seating & utility lounges',
  },
  {
    key: 'wellness',
    label: 'Wellness Amenities',
    shortLabel: 'Wellness',
    description: 'Fitness studios, spa, yoga, meditation & rejuvenation spaces',
  },
];

export const AMENITY_CATEGORY_KEYS: AmenityCategoryKey[] = [
  'outdoor',
  'indoorClubhouse',
  'rooftop',
  'stilt',
  'wellness',
];

export function classifyAmenityCategory(amenity: string): AmenityCategoryKey {
  const n = amenity.trim().toLowerCase();

  // Check explicit level qualifiers first (Rooftop & Stilt are location-specific)
  if (
    /\b(roof\s*top|rooftop|sky\s*(?:deck|lounge|bridge|walk|cinema|cafe|garden|pool|bar|observation|observatory|yoga|club|deck)|terrace\s*(?:pool|lounge|garden|party|jogging|yoga|deck|cinema)|star\s*gazing|stargazing)\b/i.test(
      n
    )
  ) {
    return 'rooftop';
  }

  if (
    /\b(stilt|elation\s*station|open\s*stilt|stilt\s*level|stilt\s*floor|under\s*stilt)\b/i.test(
      n
    )
  ) {
    return 'stilt';
  }

  // Wellness (gym, yoga, spa, sauna, steam, jacuzzi, reflexology, salon, herbal/meditation)
  if (
    /\b(gym|gymnasium|fitness|crossfit|workout|yoga|meditation|spa|sauna|steam|jacuzzi|salon|massage|wellness|aerobics|zumba|pilates|reflexology|acupressure|hydrotherapy|herbal|prana|zen\s*garden)\b/i.test(
      n
    )
  ) {
    return 'wellness';
  }

  // Indoor / Clubhouse
  if (
    /\b(club\s*house|clubhouse|indoor|squash|badminton|shuttle\s*court|table\s*tennis|billiard|snooker|pool\s*table|carrom|chess|foosball|banquet|multipurpose\s*hall|party\s*hall|mini\s*theat|preview\s*theat|cinema|co[-\s]?work|cowork|business\s*cent|conference|library|reading|creche|daycare|day\s*care|cafeteria|cafe|bistro|super\s*market|supermarket|grocery|convenience|pharmacy|clinic|guest\s*suite|guest\s*room|hobby\s*room|tuition|music\s*room|dance\s*studio|waiting\s*lounge|concierge|lobby|arcade|bowling|golf\s*simulator)\b/i.test(
      n
    )
  ) {
    return 'indoorClubhouse';
  }

  return 'outdoor';
}

function dedupeStrings(items: unknown[], maxItems: number, maxLen = 80): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().replace(/\s+/g, ' ').slice(0, maxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeCategorizedAmenities(
  raw: unknown
): CategorizedAmenities | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: CategorizedAmenities = {};
  let total = 0;

  for (const key of AMENITY_CATEGORY_KEYS) {
    const bucket = Array.isArray(r[key])
      ? dedupeStrings(r[key] as unknown[], FIELD_LIMITS.CATEGORIZED_AMENITY_BUCKET_MAX)
      : [];
    if (bucket.length > 0) {
      out[key] = bucket;
      total += bucket.length;
    }
  }

  return total > 0 ? out : undefined;
}

export function mergeCategorizedIntoFlatAmenities(
  categorized?: CategorizedAmenities,
  flatList?: unknown[]
): string[] {
  const combined: unknown[] = [];
  if (categorized) {
    for (const key of AMENITY_CATEGORY_KEYS) {
      const list = categorized[key];
      if (Array.isArray(list)) {
        combined.push(...list);
      }
    }
  }
  if (Array.isArray(flatList)) {
    combined.push(...flatList);
  }
  return dedupeStrings(combined, FIELD_LIMITS.AMENITIES_MAX);
}

export interface AmenityCategoryGroup {
  meta: AmenityCategoryMeta;
  items: string[];
}

export function resolveCategorizedAmenities(
  property: Pick<PropertyRecord, 'amenities' | 'categorizedAmenities'>
): AmenityCategoryGroup[] {
  const buckets: Record<AmenityCategoryKey, string[]> = {
    outdoor: [],
    indoorClubhouse: [],
    rooftop: [],
    stilt: [],
    wellness: [],
  };
  const seen = new Set<string>();

  const pushUnique = (key: AmenityCategoryKey, val: string) => {
    const clean = val.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    buckets[key].push(clean);
  };

  if (property.categorizedAmenities) {
    for (const key of AMENITY_CATEGORY_KEYS) {
      const list = property.categorizedAmenities[key];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (typeof item === 'string') {
            pushUnique(key, item);
          }
        }
      }
    }
  }

  for (const flat of property.amenities || []) {
    if (typeof flat !== 'string') continue;
    const clean = flat.trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    if (seen.has(clean.toLowerCase())) continue;
    const inferred = classifyAmenityCategory(clean);
    pushUnique(inferred, clean);
  }

  return AMENITY_CATEGORY_META.map((meta) => ({
    meta,
    items: buckets[meta.key],
  })).filter((group) => group.items.length > 0);
}

export function sanitizeSpecificationsList(
  raw: unknown
): PropertySpecificationItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: PropertySpecificationItem[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const category =
      typeof rec.category === 'string'
        ? rec.category.trim().replace(/\s+/g, ' ').slice(0, FIELD_LIMITS.SPEC_CATEGORY_MAX)
        : '';
    const details =
      typeof rec.details === 'string'
        ? rec.details.trim().replace(/\s+/g, ' ').slice(0, FIELD_LIMITS.SPEC_DETAILS_MAX)
        : '';
    if (!category || !details) continue;
    const dedupeKey = `${category.toLowerCase()}::${details.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({ category, details });
    if (out.length >= FIELD_LIMITS.SPECIFICATIONS_MAX) break;
  }

  return out.length > 0 ? out : undefined;
}
