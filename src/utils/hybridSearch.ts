import { fetchPropertyUnits } from '../services/propertyService';
import {
  ActiveSearchUnitCriteria,
  FlatConfig,
  HybridMatchedUnit,
  HybridSearchParsedQuery,
  HybridSearchResult,
  PaymentPlanOption,
  PropertyRecord,
  PropertyUnitItem,
  SearchFilterState,
  sanitizePaymentPlansList,
} from '../types/property';
import { buildPropertyUnitInventory } from './unitInventory';
import {
  getSanitizedPropertyMetrics,
  isPlausibleUnitPrice,
} from './propertyMetrics';
import {
  findBestFuzzyCatalogMatch,
  scoreFuzzyTokenInText,
  tokenizeSearchWords,
} from './fuzzySearch';

const NATURAL_LANGUAGE_CUE_RE =
  /\b(bhk|under|below|above|between|around|upto|budget|cr|crore|lakh|lakhs|sq\.?\s*(?:ft|yd|yds|yards)|sft|facing|east|west|north|south|landlord|land\s*owner|investor|resale|builder|otp|50:50|20:80|10:80:10|pre-?emi|monthly|ready|villa|villas|plot|plots|penthouse|near|metro|orr|kokapet|neopolis|narsingi|tellapur|gachibowli|clubhouse|home\s*theat(?:er|re)|maid|corner|floor|road|bank|sbi|hdfc|icici|with|without|in)\b/i;

export function looksLikeNaturalLanguageQuery(rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed || trimmed.length < 3) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return true;
  return NATURAL_LANGUAGE_CUE_RE.test(trimmed);
}

const CITY_ALIASES: Record<string, string[]> = {
  bengaluru: ['bengaluru', 'bangalore'],
  bangalore: ['bengaluru', 'bangalore'],
  gurugram: ['gurugram', 'gurgaon'],
  gurgaon: ['gurugram', 'gurgaon'],
  hyderabad: ['hyderabad', 'hyd', 'secunderabad'],
};

const LOCALITY_ALIAS_GROUPS: string[][] = [
  ['orr', 'outer ring road', 'nehru outer ring road'],
  ['kokapet', 'neopolis'],
  ['financial district', 'nanakramguda'],
  ['hitec city', 'hitech city', 'madhapur'],
  ['narsingi', 'puppalaguda'],
];

function normalizeCityValue(city: string): string {
  return city.trim().toLowerCase();
}

function citiesMatch(propCity: string, wantedCity: string): boolean {
  if (!wantedCity || wantedCity === 'all') return true;
  const a = normalizeCityValue(propCity || '');
  const b = normalizeCityValue(wantedCity);
  if (a === b) return true;
  const aliases = CITY_ALIASES[b];
  if (aliases) return aliases.includes(a);
  return false;
}

function normalizeFacingToken(value?: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/facing/g, '')
    .replace(/[^a-z]/g, '');
}

function facingMatches(unitFacingRaw: string | undefined, wantedFacingRaw: string): boolean {
  const wanted = normalizeFacingToken(wantedFacingRaw);
  if (!wanted) return true;
  const actual = normalizeFacingToken(unitFacingRaw);
  if (!actual) return false;
  if (wanted.length >= 6) {
    return actual === wanted;
  }
  return actual.includes(wanted);
}

function bhkStringMatches(hayRaw: string, wantedBhk: string[]): boolean {
  if (wantedBhk.length === 0) return true;
  const hay = hayRaw.toLowerCase();
  return wantedBhk.some((wanted) => {
    if (wanted === '5+ BHK') {
      return /[5-9]\s*bhk/i.test(hay);
    }
    return hay.includes(wanted.toLowerCase());
  });
}

function localityTokensForSearch(token: string): string[] {
  const clean = token.trim().toLowerCase();
  if (!clean) return [];
  for (const group of LOCALITY_ALIAS_GROUPS) {
    if (group.some((alias) => clean.includes(alias) || alias.includes(clean))) {
      return Array.from(new Set([clean, ...group]));
    }
  }
  return [clean];
}

function propertyMatchesLocality(prop: PropertyRecord, localities: string[]): boolean {
  if (localities.length === 0) return true;
  const haystack = [
    prop.locality,
    prop.address,
    prop.title,
    ...(prop.locationHighlights || []).map((h) => `${h.category} ${h.name}`),
  ]
    .join(' ')
    .toLowerCase();

  return localities.some((loc) =>
    localityTokensForSearch(loc).some((variant) => haystack.includes(variant))
  );
}

function propertyMatchesDeveloper(prop: PropertyRecord, developers: string[]): boolean {
  if (developers.length === 0) return true;
  const hay = `${prop.developer || ''} ${prop.title || ''}`.toLowerCase();
  return developers.some((dev) => {
    const clean = dev.trim().toLowerCase();
    return clean.length >= 2 && hay.includes(clean);
  });
}

function propertyTextHaystack(prop: PropertyRecord): string {
  return [
    prop.title,
    prop.developer,
    prop.locality,
    prop.city,
    prop.address,
    prop.reraId || '',
    prop.description || '',
    prop.landExtent || '',
    ...(prop.amenities || []),
    ...(prop.approvedBanks || []),
    ...(prop.locationHighlights || []).map((l) => `${l.category} ${l.name}`),
    ...(prop.flatConfigs || []).map((c) => `${c.label} ${c.villaType || ''} ${c.facing}`),
  ]
    .join(' ')
    .toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const QUERY_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'for',
  'in',
  'at',
  'on',
  'of',
  'to',
  'by',
  'with',
  'without',
  'near',
  'around',
  'approx',
  'approximately',
  'under',
  'below',
  'within',
  'max',
  'upto',
  'less',
  'than',
  'above',
  'over',
  'min',
  'starting',
  'from',
  'more',
  'between',
  'find',
  'show',
  'search',
  'get',
  'give',
  'looking',
  'want',
  'need',
  'me',
  'only',
  'any',
  'all',
  'best',
  'good',
  'top',
  'nice',
  'great',
  'luxury',
  'premium',
  'spacious',
  'cheapest',
  'affordable',
  'budget',
  'latest',
  'newest',
  'price',
  'cost',
  'worth',
  'area',
  'size',
  'wide',
  'road',
  'unit',
  'units',
  'project',
  'projects',
  'property',
  'properties',
  'residence',
  'residences',
  'flat',
  'flats',
  'apartment',
  'apartments',
  'villa',
  'villas',
  'plot',
  'plots',
  'open',
  'penthouse',
  'penthouses',
  'home',
  'homes',
  'house',
  'houses',
  'duplex',
  'triplex',
  'mixed',
  'use',
  'bhk',
  'ready',
  'move',
  'rtm',
  'new',
  'launch',
  'ongoing',
  'construction',
  'facing',
  'east',
  'west',
  'north',
  'south',
  'northeast',
  'northwest',
  'southeast',
  'southwest',
  'landlord',
  'land',
  'owner',
  'landowner',
  'investor',
  'resale',
  'builder',
  'developer',
  'direct',
  'available',
  'floor',
  'floors',
  'ground',
  'low',
  'lower',
  'mid',
  'middle',
  'high',
  'higher',
  'upper',
  'corner',
  'plan',
  'plans',
  'scheme',
  'otp',
  'pre',
  'emi',
  'monthly',
  'flexible',
  'clubhouse',
  'club',
  'theater',
  'theatre',
  'media',
  'room',
  'maid',
  'servant',
  'staff',
  'bank',
  'banks',
  'approved',
  'loan',
  'sq',
  'sqft',
  'sft',
  'sqyd',
  'sqyds',
  'yd',
  'yds',
  'yard',
  'yards',
  'ft',
  'feet',
  'cr',
  'crore',
  'crores',
  'l',
  'lac',
  'lacs',
  'lakh',
  'lakhs',
  'rs',
  'inr',
  'high',
  'to',
  'low',
]);

const KNOWN_BANK_TOKENS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bsbi\b|\bstate\s+bank\b/i, label: 'SBI' },
  { pattern: /\bhdfc\b/i, label: 'HDFC' },
  { pattern: /\bicici\b/i, label: 'ICICI' },
  { pattern: /\baxis\b/i, label: 'Axis' },
  { pattern: /\bkotak\b/i, label: 'Kotak' },
  { pattern: /\blic\b/i, label: 'LIC' },
  { pattern: /\bpnb\b|\bpunjab\s+national\b/i, label: 'PNB' },
  { pattern: /\bbank\s+of\s+baroda\b|\bbob\b/i, label: 'Bank of Baroda' },
  { pattern: /\bcanara\b/i, label: 'Canara Bank' },
  { pattern: /\bunion\s+bank\b/i, label: 'Union Bank' },
  { pattern: /\bidfc\b/i, label: 'IDFC' },
];

function formatInrCompact(amount: number): string {
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  }
  return `₹${Math.round(amount / 100_000)} L`;
}

/**
 * Purely in-database natural-language parser.
 * Translates natural-language buyer queries strictly against the local project catalog
 * without calling any external AI/web search API.
 */
function parseProjectDatabaseQueryInternal(
  rawQuery: string,
  properties: PropertyRecord[]
): { parsed: HybridSearchParsedQuery; residualTokens: string[] } {
  const q = rawQuery.trim();
  const qLower = q.toLowerCase();
  let working = ` ${q} `;

  const stripPattern = (re: RegExp) => {
    working = working.replace(re, ' ');
  };

  // 1. Detect City from catalog cities & known city aliases
  const catalogCities = Array.from(
    new Set(properties.map((p) => (p.city || '').trim()).filter(Boolean))
  );
  let matchedCity = 'all';
  for (const city of catalogCities) {
    const cLower = city.toLowerCase();
    const aliases = CITY_ALIASES[cLower] || [cLower];
    for (const alias of aliases) {
      const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'i');
      if (re.test(q)) {
        matchedCity = city;
        stripPattern(new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'gi'));
        break;
      }
    }
    if (matchedCity !== 'all') break;
  }
  if (matchedCity === 'all') {
    for (const [alias, variants] of Object.entries(CITY_ALIASES)) {
      if (new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'i').test(q)) {
        const hitCity = catalogCities.find((c) =>
          variants.includes(c.toLowerCase())
        );
        if (hitCity) {
          matchedCity = hitCity;
          stripPattern(new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'gi'));
          break;
        }
      }
    }
  }
  if (matchedCity === 'all') {
    const cityCandidates = Array.from(
      new Set([...catalogCities, ...Object.keys(CITY_ALIASES)])
    );
    for (const tok of tokenizeSearchWords(working)) {
      if (tok.length < 5 || QUERY_STOPWORDS.has(tok) || /\d/.test(tok)) continue;
      const fuzzyCity = findBestFuzzyCatalogMatch(tok, cityCandidates, 0.72);
      if (fuzzyCity) {
        const lowerHit = fuzzyCity.value.toLowerCase();
        const variants = CITY_ALIASES[lowerHit] || [lowerHit];
        const hitCity = catalogCities.find(
          (c) => c.toLowerCase() === lowerHit || variants.includes(c.toLowerCase())
        );
        if (hitCity) {
          matchedCity = hitCity;
          stripPattern(new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'gi'));
          break;
        }
      }
    }
  }

  // 2. Detect Localities from catalog localities & highlights + micro-market corridors
  const localities: string[] = [];
  const catalogLocalities = Array.from(
    new Set(properties.map((p) => (p.locality || '').trim()).filter((l) => l.length >= 3))
  ).sort((a, b) => b.length - a.length);

  for (const loc of catalogLocalities) {
    const locRe = new RegExp(`\\b${escapeRegExp(loc)}\\b`, 'i');
    if (
      locRe.test(q) &&
      !localities.some((existing) => existing.toLowerCase() === loc.toLowerCase())
    ) {
      localities.push(loc);
      stripPattern(new RegExp(`\\b${escapeRegExp(loc)}\\b`, 'gi'));
    }
  }

  const corridorAliases: Array<[RegExp, string]> = [
    [/\b(?:orr|outer\s+ring\s+road)\b/gi, 'ORR'],
    [/\bfinancial\s+district\b/gi, 'Financial District'],
    [/\bneopolis\b/gi, 'Neopolis'],
    [/\bkokapet\b/gi, 'Kokapet'],
    [/\bnarsingi\b/gi, 'Narsingi'],
    [/\btellapur\b/gi, 'Tellapur'],
    [/\bgachibowli\b/gi, 'Gachibowli'],
    [/\bnanakramguda\b/gi, 'Nanakramguda'],
    [/\bhi[-\s]?tech?\s+city\b/gi, 'Hitec City'],
  ];
  for (const [re, label] of corridorAliases) {
    if (re.test(q)) {
      if (!localities.some((l) => l.toLowerCase() === label.toLowerCase())) {
        localities.push(label);
      }
      stripPattern(re);
    }
  }

  // Fuzzy fallback for misspelled localities (e.g. "lokaapet", "kokapat", "kokap")
  if (localities.length === 0) {
    const localityCandidates = Array.from(
      new Set([
        ...catalogLocalities,
        'Kokapet',
        'Neopolis',
        'Narsingi',
        'Tellapur',
        'Gachibowli',
        'Nanakramguda',
        'Financial District',
        'Hitec City',
      ])
    );
    for (const tok of tokenizeSearchWords(working)) {
      if (tok.length < 4 || QUERY_STOPWORDS.has(tok) || /\d/.test(tok)) continue;
      const fuzzyLoc = findBestFuzzyCatalogMatch(tok, localityCandidates, 0.58);
      if (fuzzyLoc) {
        if (
          !localities.some(
            (existing) => existing.toLowerCase() === fuzzyLoc.value.toLowerCase()
          )
        ) {
          localities.push(fuzzyLoc.value);
        }
        stripPattern(new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'gi'));
      }
    }
  }

  // 3. Detect Developers from catalog
  const developers: string[] = [];
  const catalogDevelopers = Array.from(
    new Set(properties.map((p) => (p.developer || '').trim()).filter((d) => d.length >= 3))
  ).sort((a, b) => b.length - a.length);

  for (const dev of catalogDevelopers) {
    const devRe = new RegExp(`\\b${escapeRegExp(dev)}\\b`, 'i');
    const firstWord = dev.split(/\s+/)[0] || '';
    const firstWordRe =
      firstWord.length >= 5 ? new RegExp(`\\b${escapeRegExp(firstWord)}\\b`, 'i') : null;
    if (
      (devRe.test(q) || (firstWordRe && firstWordRe.test(q))) &&
      !developers.some((existing) => existing.toLowerCase() === dev.toLowerCase())
    ) {
      developers.push(dev);
      stripPattern(new RegExp(`\\b${escapeRegExp(dev)}\\b`, 'gi'));
      if (firstWordRe) {
        stripPattern(new RegExp(`\\b${escapeRegExp(firstWord)}\\b`, 'gi'));
      }
    }
  }

  if (developers.length === 0 && catalogDevelopers.length > 0) {
    for (const tok of tokenizeSearchWords(working)) {
      if (tok.length < 5 || QUERY_STOPWORDS.has(tok) || /\d/.test(tok)) continue;
      const fuzzyDev = findBestFuzzyCatalogMatch(tok, catalogDevelopers, 0.7);
      if (fuzzyDev) {
        if (
          !developers.some(
            (existing) => existing.toLowerCase() === fuzzyDev.value.toLowerCase()
          )
        ) {
          developers.push(fuzzyDev.value);
        }
        stripPattern(new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'gi'));
      }
    }
  }

  // 4. Property Type & Possession Status
  let propertyType = 'all';
  if (/\bpenthouses?\b/i.test(q)) {
    propertyType = 'Penthouse';
    stripPattern(/\bpenthouses?\b/gi);
  } else if (/\b(?:open\s+plots?|villa\s+plots?|plotted|plots?)\b/i.test(q)) {
    propertyType = 'Plot';
    stripPattern(/\b(?:open\s+plots?|villa\s+plots?|plotted|plots?)\b/gi);
  } else if (/\b(?:villas?|triplex|duplex|row\s*houses?)\b/i.test(q)) {
    propertyType = 'Villa';
    stripPattern(/\b(?:villas?|triplex|duplex|row\s*houses?)\b/gi);
  } else if (/\b(?:apartments?|flats?|high[-\s]?rise)\b/i.test(q)) {
    propertyType = 'Apartment';
    stripPattern(/\b(?:apartments?|flats?|high[-\s]?rise)\b/gi);
  } else if (/\bmixed[-\s]?use\b/i.test(q)) {
    propertyType = 'Mixed-Use';
    stripPattern(/\bmixed[-\s]?use\b/gi);
  }

  let possessionStatus = 'all';
  if (/\b(?:ready\s+to\s+move|ready|rtm|immediate\s+possession)\b/i.test(q)) {
    possessionStatus = 'Ready to Move';
    stripPattern(/\b(?:ready\s+to\s+move|ready|rtm|immediate\s+possession)\b/gi);
  } else if (/\b(?:new\s+launch|pre[-\s]?launch|upcoming)\b/i.test(q)) {
    possessionStatus = 'New Launch';
    stripPattern(/\b(?:new\s+launch|pre[-\s]?launch|upcoming)\b/gi);
  } else if (/\b(?:under\s+construction|ongoing)\b/i.test(q)) {
    possessionStatus = 'Under Construction';
    stripPattern(/\b(?:under\s+construction|ongoing)\b/gi);
  }

  // 5. BHK Extraction
  const bhk: string[] = [];
  const bhkRe = /\b([1-9])\s*\+?\s*bhk\b/gi;
  for (const m of q.matchAll(bhkRe)) {
    const num = Number(m[1]);
    const token = num >= 5 ? '5+ BHK' : `${num} BHK`;
    if (!bhk.includes(token)) bhk.push(token);
  }
  stripPattern(bhkRe);

  // 6. Budgets (INR)
  const toInr = (numStr: string, unitStr: string): number => {
    const num = Number(numStr);
    if (!Number.isFinite(num) || num <= 0) return 0;
    const u = unitStr.toLowerCase();
    if (u.startsWith('c')) return Math.round(num * 10_000_000);
    if (u.startsWith('l')) return Math.round(num * 100_000);
    return Math.round(num);
  };

  let minPrice: number | null = null;
  let maxPrice: number | null = null;

  const rangePriceRe =
    /(?:between\s+)?(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)?\s*(?:-|to|and)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)\b/i;
  const rangeMatch = q.match(rangePriceRe);
  if (rangeMatch) {
    const unitEnd = rangeMatch[4];
    const unitStart = rangeMatch[2] || unitEnd;
    const minV = toInr(rangeMatch[1], unitStart);
    const maxV = toInr(rangeMatch[3], unitEnd);
    if (minV > 0 && maxV >= minV) {
      minPrice = minV;
      maxPrice = maxV;
      stripPattern(new RegExp(escapeRegExp(rangeMatch[0]), 'gi'));
    }
  }

  const underPriceRe =
    /\b(?:under|below|within|max|upto|up\s+to|less\s+than)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)\b/i;
  const underMatch = q.match(underPriceRe);
  if (underMatch && maxPrice === null) {
    const val = toInr(underMatch[1], underMatch[2]);
    if (val > 0) {
      maxPrice = val;
      stripPattern(new RegExp(escapeRegExp(underMatch[0]), 'gi'));
    }
  }

  const abovePriceRe =
    /\b(?:above|over|min|starting(?:\s+from)?|from|more\s+than)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)\b/i;
  const aboveMatch = q.match(abovePriceRe);
  if (aboveMatch && minPrice === null) {
    const val = toInr(aboveMatch[1], aboveMatch[2]);
    if (val > 0) {
      minPrice = val;
      stripPattern(new RegExp(escapeRegExp(aboveMatch[0]), 'gi'));
    }
  }

  const aroundPriceRe =
    /\b(?:around|approx(?:imately)?)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)\b/i;
  const aroundMatch = q.match(aroundPriceRe);
  if (aroundMatch && minPrice === null && maxPrice === null) {
    const val = toInr(aroundMatch[1], aroundMatch[2]);
    if (val > 0) {
      minPrice = Math.round(val * 0.8);
      maxPrice = Math.round(val * 1.2);
      stripPattern(new RegExp(escapeRegExp(aroundMatch[0]), 'gi'));
    }
  }

  if (minPrice === null && maxPrice === null) {
    const bareBudgetRe =
      /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|lakh|lakhs|lac|lacs)\b/i;
    const bareMatch = q.match(bareBudgetRe);
    if (bareMatch) {
      const val = toInr(bareMatch[1], bareMatch[2]);
      if (val > 0) {
        if (/\+/.test(q.slice(bareMatch.index || 0, (bareMatch.index || 0) + bareMatch[0].length + 2))) {
          minPrice = val;
        } else {
          maxPrice = val;
        }
        stripPattern(new RegExp(escapeRegExp(bareMatch[0]), 'gi'));
      }
    }
  }

  // 7. Areas (Sq.Ft & Plot Sq.Yds)
  let minArea: number | null = null;
  let maxArea: number | null = null;
  let minPlotSqYards: number | null = null;

  const sqYdRe = /(\d+(?:\.\d+)?)\s*\+?\s*(?:sq\.?\s*(?:yd|yds|yards?))\b/gi;
  const sqYdMatch = q.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:sq\.?\s*(?:yd|yds|yards?))\b/i);
  if (sqYdMatch) {
    const yds = Math.round(Number(sqYdMatch[1]));
    if (yds > 0) {
      minPlotSqYards = yds;
      minArea = yds * 9;
      stripPattern(sqYdRe);
    }
  }

  const areaRangeRe =
    /(\d{3,5})\s*(?:-|to)\s*(\d{3,5})\s*(?:sq\.?\s*ft|sqft|sft)\b/i;
  const areaRangeMatch = q.match(areaRangeRe);
  if (areaRangeMatch) {
    const minA = Number(areaRangeMatch[1]);
    const maxA = Number(areaRangeMatch[2]);
    if (minA > 0 && maxA >= minA) {
      minArea = minA;
      maxArea = maxA;
      stripPattern(new RegExp(escapeRegExp(areaRangeMatch[0]), 'gi'));
    }
  }

  const underAreaRe =
    /\b(?:under|below|max|upto)\s*(\d{3,5})\s*(?:sq\.?\s*ft|sqft|sft)\b/i;
  const underAreaMatch = q.match(underAreaRe);
  if (underAreaMatch && maxArea === null) {
    maxArea = Number(underAreaMatch[1]);
    stripPattern(new RegExp(escapeRegExp(underAreaMatch[0]), 'gi'));
  }

  const minAreaRe =
    /(?:\b(?:above|over|min|minimum)\s*)?(\d{3,5})\s*\+?\s*(?:sq\.?\s*ft|sqft|sft)\b/i;
  const minAreaMatch = q.match(minAreaRe);
  if (minAreaMatch && minArea === null && maxArea === null) {
    minArea = Number(minAreaMatch[1]);
    stripPattern(new RegExp(escapeRegExp(minAreaMatch[0]), 'gi'));
  }

  // 8. Road Width
  let roadWidthMinFt: number | null = null;
  const roadRe = /(\d{2,3})\s*(?:ft|feet)\s*(?:wide\s*)?road\b/i;
  const roadMatch = q.match(roadRe);
  if (roadMatch) {
    const rw = Number(roadMatch[1]);
    if (rw >= 20 && rw <= 200) {
      roadWidthMinFt = rw;
      stripPattern(/\d{2,3}\s*(?:ft|feet)\s*(?:wide\s*)?road\b/gi);
    }
  }

  // 9. Payment Plans
  const paymentPlans: PaymentPlanOption[] = [];
  const planRegexes: Array<[RegExp, PaymentPlanOption]> = [
    [/\botp\b/gi, 'OTP'],
    [/\b50\s*:\s*50\b/gi, '50:50'],
    [/\b20\s*:\s*80\b/gi, '20:80'],
    [/\b10\s*:\s*80\s*:\s*10\b/gi, '10:80:10'],
    [/\bno\s*pre[-\s]?emi\b/gi, 'No Pre-EMI'],
    [/\b1\s*%\s*monthly\b/gi, '1% Monthly'],
    [/\bflexible(?:\s+payment)?(?:\s+plan)?\b/gi, 'Flexible'],
  ];
  for (const [re, plan] of planRegexes) {
    if (re.test(q) && !paymentPlans.includes(plan)) {
      paymentPlans.push(plan);
      stripPattern(re);
    }
  }

  // 10. Facing, Seller Type, Floor Preference & Boolean Features
  let facing = '';
  const compoundFacingMatch = q.match(
    /\b(north[-\s]?east|north[-\s]?west|south[-\s]?east|south[-\s]?west)\b/i
  );
  if (compoundFacingMatch) {
    facing = compoundFacingMatch[1]
      .replace(/\s+/g, '-')
      .replace(/(^|-)([a-z])/g, (_, sep, ch) => `${sep}${ch.toUpperCase()}`);
    stripPattern(/\b(?:north[-\s]?east|north[-\s]?west|south[-\s]?east|south[-\s]?west)(?:\s+facing)?\b/gi);
  } else {
    const simpleFacingMatch = q.match(/\b(east|west|north|south)\s*(?:facing)?\b/i);
    if (simpleFacingMatch && (/\bfacing\b/i.test(q) || /\b(?:unit|flat|villa|plot)\b/i.test(q))) {
      facing =
        simpleFacingMatch[1].charAt(0).toUpperCase() +
        simpleFacingMatch[1].slice(1).toLowerCase();
      stripPattern(/\b(?:east|west|north|south)\s*(?:facing)?\b/gi);
    }
  }

  let sellerType: HybridSearchParsedQuery['unitPreferences']['sellerType'] = 'all';
  if (/\b(?:land\s*lord|land\s*owner|landowner)(?:\s+units?)?\b/i.test(q)) {
    sellerType = 'Landlord Unit';
    stripPattern(/\b(?:land\s*lord|land\s*owner|landowner)(?:\s+units?)?\b/gi);
  } else if (/\binvestor(?:\s+units?)?\b/i.test(q)) {
    sellerType = 'Investor Unit';
    stripPattern(/\binvestor(?:\s+units?)?\b/gi);
  } else if (/\bresale(?:\s+units?)?\b/i.test(q)) {
    sellerType = 'Resale';
    stripPattern(/\bresale(?:\s+units?)?\b/gi);
  } else if (/\b(?:builder|developer)\s+units?\b/i.test(q)) {
    sellerType = 'Builder Unit';
    stripPattern(/\b(?:builder|developer)\s+units?\b/gi);
  }

  let floorPreference: HybridSearchParsedQuery['unitPreferences']['floorPreference'] = 'any';
  if (/\bground\s+floor\b/i.test(q)) {
    floorPreference = 'ground';
    stripPattern(/\bground\s+floor\b/gi);
  } else if (/\b(?:low|lower)\s+floors?\b/i.test(q)) {
    floorPreference = 'low';
    stripPattern(/\b(?:low|lower)\s+floors?\b/gi);
  } else if (/\b(?:mid|middle)\s+floors?\b/i.test(q)) {
    floorPreference = 'mid';
    stripPattern(/\b(?:mid|middle)\s+floors?\b/gi);
  } else if (/\b(?:high|higher|top|upper)\s+floors?\b/i.test(q)) {
    floorPreference = 'high';
    stripPattern(/\b(?:high|higher|top|upper)\s+floors?\b/gi);
  }

  const cornerUnitOnly = /\bcorner\b/i.test(q);
  if (cornerUnitOnly) stripPattern(/\bcorner(?:\s+(?:unit|flat|villa|plot))?\b/gi);

  const requireClubhouse = /\bclub\s*house\b/i.test(q);
  if (requireClubhouse) stripPattern(/\bclub\s*house\b/gi);

  const requireHomeTheater = /\b(?:home\s*theat(?:er|re)|mini\s*theat(?:er|re)|media\s*room)\b/i.test(q);
  if (requireHomeTheater) {
    stripPattern(/\b(?:home\s*theat(?:er|re)|mini\s*theat(?:er|re)|media\s*room)\b/gi);
  }

  const requireMaidRoom = /\b(?:maid|servant|staff)\s*room\b/i.test(q);
  if (requireMaidRoom) stripPattern(/\b(?:maid|servant|staff)\s*room\b/gi);

  // 11. Required Banks (matched against catalog banks + common Indian home loan lenders)
  const requiredBanks: string[] = [];
  const catalogBanks = Array.from(
    new Set(
      properties.flatMap((p) => p.approvedBanks || []).map((b) => b.trim()).filter(Boolean)
    )
  );
  for (const bank of catalogBanks) {
    if (new RegExp(`\\b${escapeRegExp(bank)}\\b`, 'i').test(q)) {
      if (!requiredBanks.includes(bank)) requiredBanks.push(bank);
      stripPattern(new RegExp(`\\b${escapeRegExp(bank)}\\b`, 'gi'));
    }
  }
  for (const bankDef of KNOWN_BANK_TOKENS) {
    if (bankDef.pattern.test(q)) {
      if (
        !requiredBanks.some(
          (b) => b.toLowerCase() === bankDef.label.toLowerCase()
        )
      ) {
        requiredBanks.push(bankDef.label);
      }
      stripPattern(bankDef.pattern);
    }
  }

  // 12. Sort Intent
  let sortBy: HybridSearchParsedQuery['filters']['sortBy'] = 'recommended';
  if (/\b(?:cheapest|lowest\s+price|low\s+to\s+high|budget\s+friendly)\b/i.test(q)) {
    sortBy = 'price_asc';
  } else if (/\b(?:most\s+expensive|highest\s+price|high\s+to\s+low)\b/i.test(q)) {
    sortBy = 'price_desc';
  } else if (/\b(?:largest|biggest|max\s+area)\b/i.test(q)) {
    sortBy = 'area_desc';
  } else if (/\b(?:newest|latest)\b/i.test(q)) {
    sortBy = 'newest';
  }

  // 13. Infer City uniquely if user named catalog localities belonging to one city
  if (matchedCity === 'all' && localities.length > 0) {
    const matchingCities = Array.from(
      new Set(
        properties
          .filter((p) => propertyMatchesLocality(p, localities))
          .map((p) => p.city)
          .filter(Boolean)
      )
    );
    if (matchingCities.length === 1) {
      matchedCity = matchingCities[0];
    }
  }

  // 14. Extract remaining meaningful database keywords (e.g. project name, RERA ID, metro, pool, gym)
  const residualTokens = Array.from(
    new Set(
      working
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !QUERY_STOPWORDS.has(t))
    )
  ).slice(0, 8);

  // Also preserve explicit catalog feature tokens for scoring & display
  const semanticKeywords = Array.from(
    new Set([
      ...residualTokens,
      ...localities,
      ...developers,
      ...(requireClubhouse ? ['clubhouse'] : []),
      ...(requireHomeTheater ? ['home theater'] : []),
      ...(requireMaidRoom ? ['maid room'] : []),
      ...requiredBanks,
    ])
  ).slice(0, 12);

  // 15. Build concise factual interpretation & summaryTokens
  const summaryTokens: string[] = [];
  if (matchedCity !== 'all') summaryTokens.push(matchedCity);
  for (const loc of localities.slice(0, 2)) {
    if (!summaryTokens.includes(loc)) summaryTokens.push(loc);
  }
  for (const dev of developers.slice(0, 1)) summaryTokens.push(dev);
  if (bhk.length > 0) summaryTokens.push(bhk.join(' / '));
  if (propertyType !== 'all') summaryTokens.push(propertyType);
  if (possessionStatus !== 'all') summaryTokens.push(possessionStatus);
  if (facing) summaryTokens.push(`${facing} Facing`);
  if (sellerType !== 'all') summaryTokens.push(sellerType);
  if (paymentPlans.length > 0) summaryTokens.push(paymentPlans.join(', '));
  if (minPrice !== null && maxPrice !== null) {
    summaryTokens.push(`${formatInrCompact(minPrice)} – ${formatInrCompact(maxPrice)}`);
  } else if (maxPrice !== null) {
    summaryTokens.push(`Under ${formatInrCompact(maxPrice)}`);
  } else if (minPrice !== null) {
    summaryTokens.push(`${formatInrCompact(minPrice)}+`);
  }
  if (minPlotSqYards !== null) {
    summaryTokens.push(`${minPlotSqYards}+ Sq.Yds`);
  } else if (minArea !== null) {
    summaryTokens.push(`${minArea.toLocaleString()}+ sq.ft.`);
  }
  if (roadWidthMinFt !== null) summaryTokens.push(`${roadWidthMinFt}ft+ Road`);
  if (requireClubhouse) summaryTokens.push('Clubhouse');
  if (requireHomeTheater) summaryTokens.push('Home Theater');
  if (requireMaidRoom) summaryTokens.push('Maid Room');
  if (cornerUnitOnly) summaryTokens.push('Corner');
  if (requiredBanks.length > 0) summaryTokens.push(requiredBanks.join(', '));
  for (const kw of residualTokens.slice(0, 2)) {
    const label = kw.charAt(0).toUpperCase() + kw.slice(1);
    if (!summaryTokens.some((t) => t.toLowerCase() === label.toLowerCase())) {
      summaryTokens.push(label);
    }
  }

  const interpretation =
    summaryTokens.length > 0
      ? `In-database match for ${summaryTokens.slice(0, 6).join(' · ')}`
      : `In-database project search for "${q}"`;

  const onlyAvailable = !/\b(?:sold|archived|all\s+units)\b/i.test(qLower);

  const parsed: HybridSearchParsedQuery = {
    interpretation,
    summaryTokens: summaryTokens.slice(0, 6),
    filters: {
      city: matchedCity,
      localities,
      developers,
      propertyType,
      possessionStatus,
      bhk,
      paymentPlans,
      minPrice,
      maxPrice,
      minArea,
      maxArea,
      sortBy,
    },
    unitPreferences: {
      facing,
      sellerType,
      floorPreference,
      onlyAvailable,
      cornerUnitOnly,
      roadWidthMinFt,
      requireClubhouse,
      requireHomeTheater,
      requireMaidRoom,
      requiredBanks,
      minPlotSqYards,
    },
    semanticKeywords,
    rankedProperties: [],
  };

  return { parsed, residualTokens };
}

export function parseProjectDatabaseQuery(
  rawQuery: string,
  properties: PropertyRecord[]
): HybridSearchParsedQuery {
  return parseProjectDatabaseQueryInternal(rawQuery, properties).parsed;
}

function configMatchesQuery(
  cfg: FlatConfig,
  prop: PropertyRecord,
  parsed: HybridSearchParsedQuery
): boolean {
  const { filters, unitPreferences } = parsed;

  if (
    filters.bhk.length > 0 &&
    !bhkStringMatches(`${cfg.bhk || ''} ${cfg.label || ''}`, filters.bhk)
  ) {
    return false;
  }

  const sm = getSanitizedPropertyMetrics(prop);
  const rawCfgPrice = cfg.allInclusivePrice || cfg.basePrice || 0;
  const cfgPrice = isPlausibleUnitPrice(rawCfgPrice, prop.currency || 'INR')
    ? rawCfgPrice
    : 0;
  if (filters.minPrice !== null) {
    const effectiveMin = cfgPrice > 0 ? cfgPrice : sm.maxPrice;
    if (effectiveMin <= 0 || effectiveMin < filters.minPrice) return false;
  }
  if (filters.maxPrice !== null) {
    const effectiveMax = cfgPrice > 0 ? cfgPrice : sm.minPrice;
    if (effectiveMax <= 0 || effectiveMax > filters.maxPrice) return false;
  }

  if (filters.minArea !== null) {
    const cfgArea =
      cfg.superBuiltUpSqFt > 0
        ? cfg.superBuiltUpSqFt
        : (cfg.plotSizeSqYards || 0) * 9;
    if (cfgArea > 0 && cfgArea < filters.minArea) return false;
    if (cfgArea <= 0 && sm.maxAreaSqFt > 0 && sm.maxAreaSqFt < filters.minArea) {
      return false;
    }
  }

  if (filters.maxArea !== null) {
    const cfgArea =
      cfg.superBuiltUpSqFt > 0
        ? cfg.superBuiltUpSqFt
        : (cfg.plotSizeSqYards || 0) * 9;
    if (cfgArea > 0 && cfgArea > filters.maxArea) return false;
  }

  if (unitPreferences.minPlotSqYards && unitPreferences.minPlotSqYards > 0) {
    const plotYds =
      cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
        ? cfg.plotSizeSqYards
        : Math.round((cfg.superBuiltUpSqFt || 0) / 9);
    if (plotYds > 0 && plotYds < unitPreferences.minPlotSqYards) return false;
  }

  if (unitPreferences.roadWidthMinFt !== null && (cfg.roadWidthFt || 0) > 0) {
    if ((cfg.roadWidthFt || 0) < unitPreferences.roadWidthMinFt) return false;
  }

  if (unitPreferences.facing && cfg.facing) {
    if (!facingMatches(cfg.facing, unitPreferences.facing)) return false;
  }

  if (unitPreferences.requireHomeTheater && prop.flatConfigs.some((c) => c.hasHomeTheater)) {
    if (!cfg.hasHomeTheater) return false;
  }

  if (unitPreferences.requireMaidRoom && prop.flatConfigs.some((c) => c.hasMaidRoom)) {
    if (!cfg.hasMaidRoom) return false;
  }

  return true;
}

function evaluateProjectAgainstHybridQuery(
  prop: PropertyRecord,
  parsed: HybridSearchParsedQuery,
  residualTokens: string[]
): { matched: boolean; score: number; matchingConfigCount: number; reasons: string[] } {
  const { filters, unitPreferences, semanticKeywords } = parsed;
  const hay = propertyTextHaystack(prop);

  // 1. City
  if (!citiesMatch(prop.city, filters.city)) {
    return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
  }

  // 2. Localities
  if (!propertyMatchesLocality(prop, filters.localities || [])) {
    return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
  }

  // 3. Developers
  if (!propertyMatchesDeveloper(prop, filters.developers || [])) {
    return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
  }

  // 4. Residual in-database text tokens (e.g. project name, RERA ID, metro, pool, gym)
  if (residualTokens.length > 0) {
    const allTokensHit = residualTokens.every(
      (tok) => scoreFuzzyTokenInText(tok, hay) > 0
    );
    if (!allTokensHit) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 5. Property Type
  if (filters.propertyType !== 'all') {
    if (filters.propertyType === 'Penthouse') {
      const hasPenthouse =
        prop.propertyType === 'Penthouse' ||
        /\bpenthouse\b/i.test(hay);
      if (!hasPenthouse) {
        return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
      }
    } else if (prop.propertyType !== filters.propertyType) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 6. Possession Status
  if (
    filters.possessionStatus !== 'all' &&
    prop.possessionStatus !== filters.possessionStatus
  ) {
    return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
  }

  // 7. Payment Plans
  const wantedPlans = sanitizePaymentPlansList(filters.paymentPlans);
  if (wantedPlans.length > 0) {
    const propPlans = sanitizePaymentPlansList(prop.paymentPlans, ['Flexible']);
    if (!wantedPlans.some((p) => propPlans.includes(p))) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 8. Clubhouse
  if (unitPreferences.requireClubhouse) {
    const hasClub = Boolean(prop.hasClubhouse) || /\bclub\s*house\b/i.test(hay);
    if (!hasClub) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 9. Home Theater
  if (unitPreferences.requireHomeTheater) {
    const hasTheater =
      (prop.flatConfigs || []).some((c) => c.hasHomeTheater) ||
      /\bhome\s*theat(?:er|re)|mini\s*theat(?:er|re)|media\s*room\b/i.test(hay);
    if (!hasTheater) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 10. Maid Room
  if (unitPreferences.requireMaidRoom) {
    const hasMaid =
      (prop.flatConfigs || []).some((c) => c.hasMaidRoom) ||
      /\bmaid\b|\bservant\b|\bstaff\s*room\b/i.test(hay);
    if (!hasMaid) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 11. Approved Banks
  if ((unitPreferences.requiredBanks || []).length > 0) {
    const bankHay = `${(prop.approvedBanks || []).join(' ')} ${prop.description || ''}`.toLowerCase();
    const hasBank = unitPreferences.requiredBanks!.some((b) =>
      bankHay.includes(b.trim().toLowerCase())
    );
    if (!hasBank) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 12. Road Width
  if (unitPreferences.roadWidthMinFt !== null) {
    const minRoad = unitPreferences.roadWidthMinFt;
    const explicitRoadHit =
      (prop.roadWidthsFt || []).some((w) => w >= minRoad) ||
      (prop.flatConfigs || []).some((c) => (c.roadWidthFt || 0) >= minRoad);
    const textRoadNumbers = Array.from(
      hay.matchAll(/(\d{2,3})\s*(?:ft|feet)\b/gi)
    ).map((m) => Number(m[1]));
    const textRoadHit = textRoadNumbers.some((w) => w >= minRoad);
    if (!explicitRoadHit && !textRoadHit) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // 13. Joint Configuration / Range Fit (BHK + Price + Area + Facing + Plot Sq.Yds)
  const configs = prop.flatConfigs || [];
  let matchingConfigs: FlatConfig[] = [];
  if (configs.length > 0) {
    matchingConfigs = configs.filter((c) => configMatchesQuery(c, prop, parsed));
    if (matchingConfigs.length === 0) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  } else {
    if (
      filters.bhk.length > 0 &&
      !bhkStringMatches(prop.bhkOptions.join(' '), filters.bhk)
    ) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
    const sm = getSanitizedPropertyMetrics(prop);
    if (filters.minPrice !== null && sm.maxPrice < filters.minPrice) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
    if (
      filters.maxPrice !== null &&
      (sm.minPrice <= 0 || sm.minPrice > filters.maxPrice)
    ) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
    if (filters.minArea !== null && sm.maxAreaSqFt < filters.minArea) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
    if (
      filters.maxArea !== null &&
      (sm.minAreaSqFt <= 0 || sm.minAreaSqFt > filters.maxArea)
    ) {
      return { matched: false, score: 0, matchingConfigCount: 0, reasons: [] };
    }
  }

  // Passed all hard constraints — compute relevance score & factual reasons
  let score = 50;
  const reasons: string[] = [];

  if (matchingConfigs.length > 0) {
    score += Math.min(24, matchingConfigs.length * 6);
    if (filters.bhk.length > 0) {
      const bhkSummary = Array.from(
        new Set(matchingConfigs.map((c) => c.bhk).filter(Boolean))
      ).slice(0, 2);
      if (bhkSummary.length > 0) {
        reasons.push(bhkSummary.join(' / '));
      }
    }
  }

  if ((filters.localities || []).length > 0 && prop.locality) {
    score += 12;
    reasons.push(prop.locality);
  }

  if (wantedPlans.length > 0) {
    reasons.push(`${wantedPlans[0]} Plan`);
  }

  if (unitPreferences.facing) {
    const hasFacingConfig = matchingConfigs.some((c) =>
      facingMatches(c.facing, unitPreferences.facing)
    );
    if (hasFacingConfig) {
      score += 10;
      reasons.push(`${unitPreferences.facing} Facing`);
    }
  }

  if (unitPreferences.requireHomeTheater) reasons.push('Home Theater');
  if (unitPreferences.requireClubhouse) reasons.push('Clubhouse');
  if (unitPreferences.roadWidthMinFt !== null) {
    reasons.push(`${unitPreferences.roadWidthMinFt}ft+ Road`);
  }
  if (residualTokens.length > 0) {
    score += Math.min(25, residualTokens.length * 10);
  }

  let semanticHits = 0;
  for (const kw of semanticKeywords) {
    const cleanKw = kw.trim().toLowerCase();
    if (cleanKw.length >= 2 && hay.includes(cleanKw)) {
      semanticHits += 1;
    }
  }
  score += Math.min(18, semanticHits * 5);

  if (prop.possessionStatus === 'Ready to Move') score += 4;
  if (prop.reraId) score += 3;

  return {
    matched: true,
    score,
    matchingConfigCount: matchingConfigs.length,
    reasons: Array.from(new Set(reasons)).slice(0, 4),
  };
}

function unitMatchesFloorPreference(
  unit: PropertyUnitItem,
  pref: HybridSearchParsedQuery['unitPreferences']['floorPreference']
): boolean {
  if (pref === 'any') return true;
  const f = unit.floorNumber || 0;
  if (pref === 'ground') return f <= 1;
  if (pref === 'low') return f >= 1 && f <= 4;
  if (pref === 'mid') return f >= 4 && f <= 11;
  if (pref === 'high') return f >= 10;
  return true;
}

export function evaluateUnitAgainstHybridQuery(
  property: PropertyRecord,
  unit: PropertyUnitItem,
  parsed: HybridSearchParsedQuery
): { matched: boolean; score: number; reasons: string[] } {
  const { filters, unitPreferences, semanticKeywords } = parsed;

  if (unitPreferences.onlyAvailable && unit.status === 'sold') {
    return { matched: false, score: 0, reasons: [] };
  }

  if (
    unitPreferences.sellerType !== 'all' &&
    unit.sellerType !== unitPreferences.sellerType
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (
    filters.bhk.length > 0 &&
    !bhkStringMatches(`${unit.bhk || ''} ${unit.configLabel || ''}`, filters.bhk)
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (
    filters.minPrice !== null &&
    unit.price > 0 &&
    unit.price < filters.minPrice
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (
    filters.maxPrice !== null &&
    (unit.price <= 0 || unit.price > filters.maxPrice)
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (
    filters.minArea !== null &&
    unit.areaSqFt > 0 &&
    unit.areaSqFt < filters.minArea
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (
    filters.maxArea !== null &&
    unit.areaSqFt > 0 &&
    unit.areaSqFt > filters.maxArea
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (unitPreferences.minPlotSqYards && unitPreferences.minPlotSqYards > 0) {
    const plotYds =
      unit.plotSizeSqYards && unit.plotSizeSqYards > 0
        ? unit.plotSizeSqYards
        : Math.round((unit.areaSqFt || 0) / 9);
    if (plotYds > 0 && plotYds < unitPreferences.minPlotSqYards) {
      return { matched: false, score: 0, reasons: [] };
    }
  }

  const wantedPlans: PaymentPlanOption[] = sanitizePaymentPlansList(
    filters.paymentPlans
  );
  const unitPlans = sanitizePaymentPlansList(
    unit.paymentPlans && unit.paymentPlans.length > 0
      ? unit.paymentPlans
      : property.paymentPlans,
    ['Flexible']
  );
  if (
    wantedPlans.length > 0 &&
    !wantedPlans.some((p) => unitPlans.includes(p))
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (unitPreferences.facing) {
    if (!facingMatches(unit.facing, unitPreferences.facing)) {
      return { matched: false, score: 0, reasons: [] };
    }
  }

  if (
    unitPreferences.cornerUnitOnly &&
    !unit.isCornerUnit &&
    !/\bcorner\b/i.test(`${unit.configLabel || ''} ${unit.notes || ''}`)
  ) {
    return { matched: false, score: 0, reasons: [] };
  }

  if (!unitMatchesFloorPreference(unit, unitPreferences.floorPreference)) {
    return { matched: false, score: 0, reasons: [] };
  }

  // Unit passed all hard buyer constraints — score quality & factual reasons
  let score = 40;
  const reasons: string[] = [];

  if (unit.status === 'available') {
    score += 20;
  } else if (unit.status === 'reserved') {
    score += 5;
    reasons.push('Reserved');
  }

  if (unit.isPersisted) {
    score += 14;
  }

  if (unitPreferences.sellerType !== 'all' && unit.sellerType) {
    score += 18;
    reasons.push(unit.sellerType);
  } else if (unit.sellerType && unit.sellerType !== 'Builder Unit') {
    reasons.push(unit.sellerType);
  }

  if (wantedPlans.length > 0) {
    const hitPlan = wantedPlans.find((p) => unitPlans.includes(p));
    if (hitPlan) {
      score += 12;
      reasons.push(`${hitPlan} Plan`);
    }
  } else if (unitPlans[0]) {
    reasons.push(unitPlans[0]);
  }

  if (unitPreferences.facing && unit.facing) {
    score += 10;
    reasons.push(`${unit.facing} Facing`);
  } else if (unit.facing) {
    reasons.push(unit.facing);
  }

  if (unitPreferences.floorPreference !== 'any' && unit.floorNumber > 0) {
    score += 8;
    reasons.push(`Floor ${unit.floorNumber}`);
  }

  if (unit.isCornerUnit) {
    score += 6;
    reasons.push('Corner');
  }

  const propText = `${propertyTextHaystack(property)} ${unit.notes || ''} ${unit.configLabel || ''}`.toLowerCase();
  let semanticHits = 0;
  for (const kw of semanticKeywords) {
    const cleanKw = kw.trim().toLowerCase();
    if (cleanKw.length >= 2 && propText.includes(cleanKw)) {
      semanticHits += 1;
    }
  }
  score += Math.min(18, semanticHits * 6);

  return {
    matched: true,
    score,
    reasons: Array.from(new Set(reasons)).slice(0, 4),
  };
}

const VALID_PROPERTY_TYPES = new Set([
  'all',
  'Apartment',
  'Villa',
  'Penthouse',
  'Plot',
  'Mixed-Use',
]);

const VALID_POSSESSION_STATUSES = new Set([
  'all',
  'Ready to Move',
  'Under Construction',
  'New Launch',
]);

const VALID_BHK_OPTIONS = new Set(['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5+ BHK']);

const VALID_SELLER_TYPES = new Set([
  'all',
  'Builder Unit',
  'Landlord Unit',
  'Investor Unit',
  'Resale Unit',
]);

const VALID_FLOOR_PREFS = new Set(['any', 'ground', 'low', 'mid', 'high']);

const VALID_SORT_BY = new Set([
  'recommended',
  'newest',
  'price_asc',
  'price_desc',
  'area_desc',
]);

interface ServerAiPropertySearchResponse {
  data?: {
    interpretation?: string;
    summaryTokens?: string[];
    city?: string;
    propertyType?: string;
    possessionStatus?: string;
    bhk?: string[];
    minPrice?: number | null;
    maxPrice?: number | null;
    minArea?: number | null;
    maxArea?: number | null;
    paymentPlans?: string[];
    localities?: string[];
    developers?: string[];
    facing?: string;
    sellerType?: string;
    floorPreference?: string;
    cornerUnitOnly?: boolean;
    onlyAvailable?: boolean;
    roadWidthMinFt?: number | null;
    minPlotSqYards?: number | null;
    requiredBanks?: string[];
    sortBy?: string;
    semanticKeywords?: string[];
    matchedProperties?: Array<{
      propertyId: string;
      matchScore: number;
      matchReason: string;
    }>;
    databaseNote?: string;
  };
  error?: string;
}

const aiSearchClientCache = new Map<string, { expiresAt: number; result: HybridSearchResult }>();
let activeSearchAbortController: AbortController | null = null;

const SEMANTIC_AI_CUE_RE =
  /\b(minute|minutes|min|mins|hour|hours|hr|hrs|km|kms|commute|travel|drive|walk|walking|school|schools|college|hospital|hospitals|clinic|office|offices|it\s+hub|it\s+park|tech\s+park|airport|metro\s+station|good|best|top|quiet|peaceful|luxury|premium|family|kids|invest|investment|appreciation|roi|compare|vs|similar|suggest|recommend|explain|why|within\s+\d+\s*(?:m|min|km)|near\s+(?:any|good|top))\b/i;

function needsSemanticAiSearch(rawQuery: string, activeCity?: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return false;
  if (SEMANTIC_AI_CUE_RE.test(trimmed)) return true;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount > 7) return true;
  if (activeCity && activeCity !== 'all' && wordCount > 5) return true;
  return false;
}

/**
 * Stage 1 (Instant Local Fast-Path + Grounded Gemini Database Retrieval):
 * Resolves straightforward locality, city, project, developer, and unit-filter queries
 * instantaneously (<2ms) locally, and uses POST /api/ai-property-search
 * (gemini-3.5-flash-lite with ThinkingLevel.MINIMAL + 90s cache) for semantic/commute queries.
 */
export async function runHybridPropertyAndUnitSearch(params: {
  query: string;
  properties: PropertyRecord[];
  activeCity?: string;
}): Promise<HybridSearchResult> {
  const { query, properties, activeCity } = params;
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    throw new Error('Describe what you are looking for to search our property database.');
  }
  if (properties.length === 0) {
    throw new Error('No published properties are currently loaded in the database.');
  }

  const catalogSignature = properties
    .slice(0, 60)
    .map((p) => `${p.id}:${p.minPrice || 0}`)
    .join('|');
  const cacheKey = `${trimmedQuery.toLowerCase()}::${(activeCity || 'all').toLowerCase()}::${catalogSignature}`;
  const cached = aiSearchClientCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.result,
      executedAtMs: Date.now(),
    };
  }

  // Extract instant deterministic unit-level constraints (<1ms) so Stage 2 unit filtering stays granular
  const { parsed: localParsed, residualTokens } = parseProjectDatabaseQueryInternal(
    trimmedQuery,
    properties
  );

  // Instant deterministic fast-path for direct locality/city/title/developer/filter queries (e.g. "kokapet")
  if (!needsSemanticAiSearch(trimmedQuery, activeCity)) {
    const cityScopedLocalParsed: HybridSearchParsedQuery =
      localParsed.filters.city === 'all' && activeCity && activeCity !== 'all'
        ? {
            ...localParsed,
            filters: { ...localParsed.filters, city: activeCity },
          }
        : localParsed;

    const scoredMatches = properties
      .map((prop) => {
        const evalRes = evaluateProjectAgainstHybridQuery(
          prop,
          cityScopedLocalParsed,
          residualTokens
        );
        return { prop, evalRes };
      })
      .filter((item) => item.evalRes.matched);

    if (scoredMatches.length > 0) {
      const sortBy = cityScopedLocalParsed.filters.sortBy;
      scoredMatches.sort((a, b) => {
        if (sortBy === 'price_asc') {
          return (
            (getSanitizedPropertyMetrics(a.prop).minPrice || Number.MAX_SAFE_INTEGER) -
            (getSanitizedPropertyMetrics(b.prop).minPrice || Number.MAX_SAFE_INTEGER)
          );
        }
        if (sortBy === 'price_desc') {
          return (
            (getSanitizedPropertyMetrics(b.prop).maxPrice || 0) -
            (getSanitizedPropertyMetrics(a.prop).maxPrice || 0)
          );
        }
        if (sortBy === 'area_desc') {
          return (
            (getSanitizedPropertyMetrics(b.prop).maxAreaSqFt || 0) -
            (getSanitizedPropertyMetrics(a.prop).maxAreaSqFt || 0)
          );
        }
        if (b.evalRes.score !== a.evalRes.score) {
          return b.evalRes.score - a.evalRes.score;
        }
        return (a.prop.title || '').localeCompare(b.prop.title || '');
      });

      const matchedPropertyIds = scoredMatches.map((m) => m.prop.id);
      const propertyReasonsById: Record<string, string> = {};
      const matchedUnitCountsByPropertyId: Record<string, number> = {};

      for (const item of scoredMatches) {
        if (item.evalRes.reasons.length > 0) {
          propertyReasonsById[item.prop.id] = item.evalRes.reasons.join(' · ');
        } else if (item.prop.locality) {
          propertyReasonsById[item.prop.id] = `${item.prop.locality}, ${item.prop.city}`;
        }
        if (item.evalRes.matchingConfigCount > 0) {
          matchedUnitCountsByPropertyId[item.prop.id] = item.evalRes.matchingConfigCount;
        }
      }

      cityScopedLocalParsed.rankedProperties = matchedPropertyIds.slice(0, 15).map((id) => ({
        propertyId: id,
        reason: propertyReasonsById[id] || '',
      }));

      const fastResult: HybridSearchResult = {
        rawQuery: trimmedQuery,
        parsed: cityScopedLocalParsed,
        matchedPropertyIds,
        propertyReasonsById,
        matchedUnitCountsByPropertyId,
        loadedUnitsByPropertyId: {},
        selectedProjectId: null,
        loadingProjectUnitsId: null,
        matchedUnits: [],
        scannedUnitsTotal: 0,
        executedAtMs: Date.now(),
      };

      if (aiSearchClientCache.size >= 40) {
        const oldest = aiSearchClientCache.keys().next().value;
        if (oldest) aiSearchClientCache.delete(oldest);
      }
      aiSearchClientCache.set(cacheKey, {
        expiresAt: Date.now() + 90_000,
        result: fastResult,
      });

      return fastResult;
    }
  }

  // Build ultra-lean catalog payload (cuts HTTP & token overhead by ~75%)
  const catalog = properties.slice(0, 60).map((prop) => {
    const metrics = getSanitizedPropertyMetrics(prop);
    const completionDates = Array.from(
      new Set((prop.towers || []).map((t) => t.completionDate).filter(Boolean))
    ).join(', ');

    return {
      id: prop.id,
      title: prop.title,
      developer: prop.developer,
      city: prop.city,
      locality: prop.locality,
      propertyType: prop.propertyType,
      possessionStatus: prop.possessionStatus,
      completionDate: completionDates,
      minPrice: metrics.minPrice,
      maxPrice: metrics.maxPrice,
      priceDisplay: metrics.priceDisplay,
      minAreaSqFt: metrics.minAreaSqFt,
      maxAreaSqFt: metrics.maxAreaSqFt,
      bhkOptions: prop.bhkOptions || [],
      paymentPlans: sanitizePaymentPlansList(prop.paymentPlans),
      amenities: (prop.amenities || []).slice(0, 10),
      isGroupBuyEnabled: Boolean(prop.isGroupBuyEnabled),
      highlights: (prop.locationHighlights || []).slice(0, 6),
      configs: (prop.flatConfigs || []).slice(0, 6).map((c) => ({
        label: c.label,
        bhk: c.bhk,
        areaSqFt: c.superBuiltUpSqFt || c.carpetAreaSqFt || 0,
        price: c.allInclusivePrice || c.basePrice || 0,
        facing: c.facing || '',
      })),
    };
  });

  if (activeSearchAbortController) {
    activeSearchAbortController.abort();
  }
  const controller = new AbortController();
  activeSearchAbortController = controller;

  const resp = await fetch('/api/ai-property-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: controller.signal,
    body: JSON.stringify({
      query: trimmedQuery,
      activeCity: activeCity || 'all',
      catalog,
    }),
  });

  if (activeSearchAbortController === controller) {
    activeSearchAbortController = null;
  }

  let payload: ServerAiPropertySearchResponse = {};
  try {
    payload = (await resp.json()) as ServerAiPropertySearchResponse;
  } catch {
    payload = {};
  }

  if (!resp.ok || !payload.data) {
    throw new Error(
      payload.error || `AI database search failed (${resp.status}). Please retry.`
    );
  }

  const aiData = payload.data;

  // Preserve valid city if it actually appears in our database, otherwise 'all'
  const rawCity = (aiData.city || 'all').trim();
  const resolvedCity =
    rawCity !== 'all' && properties.some((p) => citiesMatch(p.city || '', rawCity))
      ? rawCity
      : 'all';

  const resolvedType = VALID_PROPERTY_TYPES.has(aiData.propertyType || 'all')
    ? (aiData.propertyType as HybridSearchParsedQuery['filters']['propertyType'])
    : 'all';

  const resolvedPossession = VALID_POSSESSION_STATUSES.has(
    aiData.possessionStatus || 'all'
  )
    ? (aiData.possessionStatus as HybridSearchParsedQuery['filters']['possessionStatus'])
    : 'all';

  const resolvedBhk = (aiData.bhk || []).filter((b) => VALID_BHK_OPTIONS.has(b));
  const resolvedPaymentPlans = sanitizePaymentPlansList(aiData.paymentPlans);
  const resolvedSeller = VALID_SELLER_TYPES.has(aiData.sellerType || 'all')
    ? (aiData.sellerType as HybridSearchParsedQuery['unitPreferences']['sellerType'])
    : localParsed.unitPreferences.sellerType;
  const resolvedFloor = localParsed.unitPreferences.floorPreference;
  const resolvedSort = VALID_SORT_BY.has(aiData.sortBy || 'recommended')
    ? (aiData.sortBy as HybridSearchParsedQuery['filters']['sortBy'])
    : 'recommended';

  const parsed: HybridSearchParsedQuery = {
    interpretation:
      aiData.interpretation || `Database matches for "${trimmedQuery}"`,
    summaryTokens: Array.isArray(aiData.summaryTokens) ? aiData.summaryTokens : [],
    filters: {
      city: resolvedCity,
      propertyType: resolvedType,
      possessionStatus: resolvedPossession,
      paymentPlans: resolvedPaymentPlans,
      bhk: resolvedBhk,
      minPrice: aiData.minPrice && aiData.minPrice > 0 ? aiData.minPrice : localParsed.filters.minPrice,
      maxPrice: aiData.maxPrice && aiData.maxPrice > 0 ? aiData.maxPrice : localParsed.filters.maxPrice,
      minArea: localParsed.filters.minArea,
      maxArea: localParsed.filters.maxArea,
      localities: Array.isArray(aiData.localities) ? aiData.localities : localParsed.filters.localities,
      developers: localParsed.filters.developers,
      sortBy: resolvedSort,
    },
    unitPreferences: {
      ...localParsed.unitPreferences,
      facing: aiData.facing || localParsed.unitPreferences.facing,
      sellerType: resolvedSeller,
      floorPreference: resolvedFloor,
    },
    semanticKeywords: localParsed.semanticKeywords,
    rankedProperties: [],
  };

  const propById = new Map(properties.map((p) => [p.id, p]));
  const matchedPropertyIds: string[] = [];
  const propertyReasonsById: Record<string, string> = {};
  const matchedUnitCountsByPropertyId: Record<string, number> = {};

  for (const match of aiData.matchedProperties || []) {
    const prop = propById.get(match.propertyId);
    if (!prop || matchedPropertyIds.includes(prop.id)) continue;

    matchedPropertyIds.push(prop.id);
    if (match.matchReason) {
      propertyReasonsById[prop.id] = match.matchReason;
    }

    const matchingConfigs = (prop.flatConfigs || []).filter((c) =>
      configMatchesQuery(c, prop, parsed)
    );
    if (matchingConfigs.length > 0) {
      matchedUnitCountsByPropertyId[prop.id] = matchingConfigs.length;
    }
  }

  parsed.rankedProperties = matchedPropertyIds.slice(0, 15).map((id) => ({
    propertyId: id,
    reason: propertyReasonsById[id] || '',
  }));

  const finalResult: HybridSearchResult = {
    rawQuery: trimmedQuery,
    parsed,
    matchedPropertyIds,
    propertyReasonsById,
    matchedUnitCountsByPropertyId,
    loadedUnitsByPropertyId: {},
    selectedProjectId: null,
    loadingProjectUnitsId: null,
    matchedUnits: [],
    scannedUnitsTotal: 0,
    executedAtMs: Date.now(),
    databaseNote: aiData.databaseNote,
  };

  if (aiSearchClientCache.size >= 40) {
    const oldest = aiSearchClientCache.keys().next().value;
    if (oldest) aiSearchClientCache.delete(oldest);
  }
  aiSearchClientCache.set(cacheKey, {
    expiresAt: Date.now() + 90_000,
    result: finalResult,
  });

  return finalResult;
}

/**
 * Stage 2 (Lazy On-Selection Unit Loading):
 * Fetches and filters live units ONLY for the single project selected by the user.
 */
export async function loadMatchingUnitsForProject(params: {
  property: PropertyRecord;
  parsed: HybridSearchParsedQuery;
  isAdmin: boolean;
}): Promise<{ matchedUnits: HybridMatchedUnit[]; scannedUnitsTotal: number }> {
  const { property, parsed, isAdmin } = params;
  const persistedUnits = await fetchPropertyUnits(property.id, isAdmin);
  const inventory = buildPropertyUnitInventory(property, persistedUnits);

  const matchedUnits: HybridMatchedUnit[] = [];
  for (const unit of inventory.units) {
    const evalRes = evaluateUnitAgainstHybridQuery(property, unit, parsed);
    if (evalRes.matched) {
      matchedUnits.push({
        property,
        unit,
        matchScore: evalRes.score,
        matchReasons: evalRes.reasons,
      });
    }
  }

  matchedUnits.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (Boolean(b.unit.isPersisted) !== Boolean(a.unit.isPersisted)) {
      return b.unit.isPersisted ? 1 : -1;
    }
    return (a.unit.price || 0) - (b.unit.price || 0);
  });

  return {
    matchedUnits: matchedUnits.slice(0, 36),
    scannedUnitsTotal: inventory.units.length,
  };
}

/**
 * Builds unified unit-level matching criteria from either active AI Search or standard Search Filters,
 * so opening any project automatically narrows its Units tab to matching units.
 */
export function buildActiveSearchUnitCriteria(
  filters: SearchFilterState,
  hybridResult: HybridSearchResult | null
): ActiveSearchUnitCriteria | null {
  if (hybridResult) {
    const pf = hybridResult.parsed.filters;
    const up = hybridResult.parsed.unitPreferences;
    const hasUnitConstraint =
      pf.bhk.length > 0 ||
      pf.paymentPlans.length > 0 ||
      pf.minPrice !== null ||
      pf.maxPrice !== null ||
      pf.minArea !== null ||
      pf.maxArea !== null ||
      Boolean(up.facing) ||
      up.sellerType !== 'all' ||
      up.floorPreference !== 'any' ||
      up.cornerUnitOnly ||
      Boolean(up.minPlotSqYards);

    if (!hasUnitConstraint) return null;

    return {
      label: hybridResult.parsed.summaryTokens.slice(0, 4).join(' · ') || hybridResult.rawQuery,
      bhk: pf.bhk,
      paymentPlans: sanitizePaymentPlansList(pf.paymentPlans),
      minPrice: pf.minPrice,
      maxPrice: pf.maxPrice,
      minArea: pf.minArea,
      maxArea: pf.maxArea,
      facing: up.facing || undefined,
      sellerType: up.sellerType,
      floorPreference: up.floorPreference,
      cornerUnitOnly: up.cornerUnitOnly,
      onlyAvailable: up.onlyAvailable,
      minPlotSqYards: up.minPlotSqYards ?? null,
    };
  }

  const plans = sanitizePaymentPlansList(
    filters.paymentPlans && filters.paymentPlans.length > 0
      ? filters.paymentPlans
      : filters.paymentPlan && filters.paymentPlan !== 'all'
        ? [filters.paymentPlan]
        : []
  );

  const hasFilterConstraint =
    filters.bhk.length > 0 ||
    plans.length > 0 ||
    filters.minPrice !== null ||
    filters.maxPrice !== null ||
    filters.minArea !== null ||
    filters.maxArea !== null;

  if (!hasFilterConstraint) return null;

  const bits: string[] = [];
  if (filters.bhk.length > 0) bits.push(filters.bhk.join(', '));
  if (plans.length > 0) bits.push(plans.join(', '));
  if (filters.maxPrice !== null) {
    bits.push(
      filters.maxPrice >= 10_000_000
        ? `Under ₹${(filters.maxPrice / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`
        : `Under ₹${Math.round(filters.maxPrice / 100_000)} L`
    );
  }
  if (filters.minArea !== null) bits.push(`${filters.minArea.toLocaleString()}+ sq.ft.`);

  return {
    label: bits.join(' · ') || 'Active Search Filters',
    bhk: filters.bhk,
    paymentPlans: plans,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    minArea: filters.minArea,
    maxArea: filters.maxArea,
    onlyAvailable: false,
  };
}
