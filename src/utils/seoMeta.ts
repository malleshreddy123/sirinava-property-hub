import { PropertyRecord } from '../types/property';
import { getSanitizedPropertyMetrics } from './propertyMetrics';
import {
  getCanonicalLocalityPath,
  LocalityGuide,
  slugifyLocality,
} from '../data/localityGuides';
import {
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  getProjectDiscoveryTaxonomyLinks,
  ResolvedTaxonomyHub,
  slugifyEntity,
} from '../data/portalTaxonomy';
import {
  EditorialArticle,
  getCanonicalArticlePath,
  getCanonicalInsightsPath,
} from '../data/editorialContent';

export const SITE_NAME = 'Sirinava Estates';
export const DEFAULT_SEO_TITLE =
  'Sirinava Estates – Verified Luxury Properties & Homes';
export const DEFAULT_SEO_DESCRIPTION =
  'Discover RERA-verified luxury apartments, villas, and plots in Hyderabad with transparent cost sheets, floor plans, and interactive maps.';
export const DEFAULT_OG_IMAGE_PATH =
  '/assets/aistudio/SIRINAVA_Final_Logo_Design_PNG_1e9b8b06.png';

export const VALID_SEO_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export const FILTER_SEO_QUERY_KEYS = [
  'bhk',
  'minPrice',
  'maxPrice',
  'minArea',
  'maxArea',
  'possession',
  'possessionStatus',
  'plan',
  'paymentPlan',
  'seller',
  'sellerType',
  'sort',
  'sortBy',
  'q',
  'query',
  'view',
  'filter',
  'type',
  'propertyType',
  'city',
  'locality',
  'amenity',
  'facing',
] as const;

export const NOINDEX_SECTION_ROUTES = new Set([
  'alerts',
  'saved',
  'admin',
  'marketing',
]);

export const SECTION_SEO_OVERRIDES: Record<
  string,
  { title: string; description: string; noindex?: boolean }
> = {
  areas: {
    title: 'Top Growth Corridors & Locality Guides | Sirinava',
    description:
      'Explore Hyderabad & Bengaluru residential micro-markets curated from verified developments, RERA filings, connectivity, and per-sq.ft. pricing.',
  },
  trends: {
    title: 'Market Trends & PriceIQ Benchmarks | Sirinava Estates',
    description:
      'Analyze real-estate price benchmarks, RERA corridor supply, and per-sq.ft. market trends across luxury developments in Hyderabad.',
  },
  insights: {
    title: 'Hyderabad Property Guides & Research | Sirinava Estates',
    description:
      'Independent Hyderabad real estate research: project cost sheets, corridor living guides, price trends, TS-RERA legal checklists, and neighbourhood comparisons.',
  },
  news: {
    title: 'Real Estate News & Market Dispatch | Sirinava Estates',
    description:
      'Stay updated with live Hyderabad and Bengaluru real-estate infrastructure updates, RERA policy changes, and property news.',
  },
  alerts: {
    title: 'Property Price Alerts & Watchlist | Sirinava Estates',
    description:
      'Track custom price thresholds, BHK filters, and instant project inventory notifications with Sirinava Estates Price Alerts.',
    noindex: true,
  },
  saved: {
    title: 'Saved Shortlist & Properties | Sirinava Estates',
    description:
      'Review and compare your shortlisted luxury apartments, villas, and plots with verified RERA details and cost sheets.',
    noindex: true,
  },
  admin: {
    title: 'Portfolio Administration | Sirinava Estates',
    description: 'Internal real-estate portfolio and inventory workspace.',
    noindex: true,
  },
  marketing: {
    title: 'Marketing Workspace | Sirinava Estates',
    description: 'Internal campaign and lead intelligence workspace.',
    noindex: true,
  },
};

export type SeoViewMode =
  | 'home'
  | 'project'
  | 'microsite'
  | 'locality'
  | 'city'
  | 'category'
  | 'developer'
  | 'article';

export interface ParsedSeoRoute {
  mode: SeoViewMode;
  propertyId: string | null;
  localitySlug: string | null;
  citySlug: string | null;
  typeSlug: string | null;
  developerSlug: string | null;
  articleSlug?: string | null;
  sectionKey?: string | null;
}

export {
  getCanonicalArticlePath,
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  getCanonicalInsightsPath,
  getCanonicalLocalityPath,
};

export function getCanonicalProjectPath(propertyId: string): string {
  return `/projects/${encodeURIComponent(propertyId)}`;
}

export function getCanonicalMicrositePath(propertyId: string): string {
  return `/site/${encodeURIComponent(propertyId)}`;
}

export function hasSeoFilterQueryParams(search: string): boolean {
  if (!search) return false;
  const rawSearch = search.startsWith('?') ? search.slice(1) : search;
  if (!rawSearch) return false;
  const params = new URLSearchParams(rawSearch);
  for (const key of FILTER_SEO_QUERY_KEYS) {
    const val = params.get(key);
    if (val !== null && val.trim() !== '' && val.trim().toLowerCase() !== 'all') {
      return true;
    }
  }
  return false;
}

export function parseSeoRoute(pathname: string, search: string): ParsedSeoRoute {
  const cleanPath = (pathname || '/').split('?')[0].split('#')[0];

  const cityTypeMatch = cleanPath.match(
    /^\/cities\/([a-zA-Z0-9_-]{1,128})\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (cityTypeMatch) {
    return {
      mode: 'category',
      propertyId: null,
      localitySlug: null,
      citySlug: slugifyEntity(decodeURIComponent(cityTypeMatch[1])),
      typeSlug: slugifyEntity(decodeURIComponent(cityTypeMatch[2])),
      developerSlug: null,
      sectionKey: null,
    };
  }

  const cityMatch = cleanPath.match(
    /^\/cities\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (cityMatch) {
    return {
      mode: 'city',
      propertyId: null,
      localitySlug: null,
      citySlug: slugifyEntity(decodeURIComponent(cityMatch[1])),
      typeSlug: null,
      developerSlug: null,
      sectionKey: null,
    };
  }

  const categoryMatch = cleanPath.match(
    /^\/types\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (categoryMatch) {
    return {
      mode: 'category',
      propertyId: null,
      localitySlug: null,
      citySlug: null,
      typeSlug: slugifyEntity(decodeURIComponent(categoryMatch[1])),
      developerSlug: null,
      sectionKey: null,
    };
  }

  const developerMatch = cleanPath.match(
    /^\/developers\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (developerMatch) {
    return {
      mode: 'developer',
      propertyId: null,
      localitySlug: null,
      citySlug: null,
      typeSlug: null,
      developerSlug: slugifyEntity(decodeURIComponent(developerMatch[1])),
      sectionKey: null,
    };
  }

  const localityPathMatch = cleanPath.match(
    /^\/areas\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (localityPathMatch) {
    return {
      mode: 'locality',
      propertyId: null,
      localitySlug: slugifyLocality(decodeURIComponent(localityPathMatch[1])),
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      sectionKey: null,
    };
  }

  const micrositePathMatch = cleanPath.match(
    /^\/site\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (micrositePathMatch) {
    return {
      mode: 'microsite',
      propertyId: decodeURIComponent(micrositePathMatch[1]),
      localitySlug: null,
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      sectionKey: null,
    };
  }

  const projectPathMatch = cleanPath.match(
    /^\/projects\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (projectPathMatch) {
    return {
      mode: 'project',
      propertyId: decodeURIComponent(projectPathMatch[1]),
      localitySlug: null,
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      articleSlug: null,
      sectionKey: null,
    };
  }

  const articlePathMatch = cleanPath.match(
    /^\/insights\/([a-zA-Z0-9_-]{1,128})\/?$/
  );
  if (articlePathMatch) {
    return {
      mode: 'article',
      propertyId: null,
      localitySlug: null,
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      articleSlug: slugifyEntity(decodeURIComponent(articlePathMatch[1])),
      sectionKey: 'insights',
    };
  }

  const rawSearch = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(rawSearch);

  const areaParam = params.get('area')?.trim() || '';
  if (areaParam && VALID_SEO_ID_RE.test(areaParam)) {
    return {
      mode: 'locality',
      propertyId: null,
      localitySlug: slugifyLocality(areaParam),
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      sectionKey: null,
    };
  }

  const siteParam = params.get('site')?.trim() || '';
  if (siteParam && VALID_SEO_ID_RE.test(siteParam)) {
    return {
      mode: 'microsite',
      propertyId: siteParam,
      localitySlug: null,
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      sectionKey: null,
    };
  }

  const propertyParam = params.get('property')?.trim() || '';
  if (propertyParam && VALID_SEO_ID_RE.test(propertyParam)) {
    return {
      mode: 'project',
      propertyId: propertyParam,
      localitySlug: null,
      citySlug: null,
      typeSlug: null,
      developerSlug: null,
      sectionKey: null,
    };
  }

  const sectionMatch = cleanPath.match(/^\/(areas|trends|insights|news|alerts|saved|admin|marketing)\/?$/i);

  return {
    mode: 'home',
    propertyId: null,
    localitySlug: null,
    citySlug: null,
    typeSlug: null,
    developerSlug: null,
    articleSlug: null,
    sectionKey: sectionMatch ? sectionMatch[1].toLowerCase() : null,
  };
}

function collapseSpaces(raw?: string | null): string {
  return (raw || '').replace(/\s+/g, ' ').trim();
}

function trimToMaxLength(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const sliced = text.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,:;.\-\u2013\u2014]+$/, '').trim()}…`;
}

export function buildDescriptiveImageFilename(
  property: Pick<PropertyRecord, 'id' | 'title' | 'locality' | 'city' | 'coverImage'>,
  descriptor = 'exterior-elevation'
): string {
  const parts = [
    slugifyEntity(property.title || property.id),
    slugifyEntity(property.locality || ''),
    slugifyEntity(property.city || ''),
    slugifyEntity(descriptor),
  ].filter(Boolean);
  const baseSlug = Array.from(new Set(parts)).join('-').slice(0, 96) || 'sirinava-property';
  const cover = (property.coverImage || '').trim().toLowerCase();
  const extMatch = cover.match(/\.(png|webp)(?:$|\?)/i) || cover.match(/^data:image\/(png|webp);/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  return `${baseSlug}.${ext}`;
}

export function buildDescriptivePropertyImageAlt(
  property: Pick<
    PropertyRecord,
    'title' | 'locality' | 'city' | 'propertyType' | 'bhkOptions' | 'developer'
  >,
  contextLabel = 'Exterior Elevation'
): string {
  const title = collapseSpaces(property.title) || 'Residential Development';
  const bhkPart =
    property.bhkOptions && property.bhkOptions.length > 0
      ? ` ${property.bhkOptions.slice(0, 3).join(', ')}`
      : '';
  const typePart = property.propertyType ? ` ${property.propertyType}` : '';
  const placePart = [collapseSpaces(property.locality), collapseSpaces(property.city)]
    .filter(Boolean)
    .join(', ');
  const devPart = collapseSpaces(property.developer);
  const base = `${title}${bhkPart}${typePart}${placePart ? ` in ${placePart}` : ''}${
    devPart ? ` by ${devPart}` : ''
  } – ${collapseSpaces(contextLabel) || 'Architectural View'}`;
  return base.slice(0, 180);
}

export function buildProjectSeoTitle(
  property: PropertyRecord,
  mode: 'project' | 'microsite'
): string {
  const manual = property.seo?.manualTitle || property.costSheet?.seo?.manualTitle;
  if (manual && manual.trim()) {
    return manual.trim().slice(0, 60);
  }
  const title = collapseSpaces(property.title) || 'Featured Residence';
  const locality = collapseSpaces(property.locality);
  const city = collapseSpaces(property.city);
  const developer = collapseSpaces(property.developer);

  const place =
    locality && city && locality.toLowerCase() !== city.toLowerCase()
      ? `${locality}, ${city}`
      : locality || city;

  const candidates: string[] = [];
  if (mode === 'microsite') {
    if (place) candidates.push(`${title}, ${place} | Sirinava Estates`);
    if (city) candidates.push(`${title} – ${city} | Sirinava Estates`);
    if (developer) candidates.push(`${title} by ${developer} | Sirinava`);
  } else {
    if (place) candidates.push(`${title} in ${place} | Sirinava`);
    if (city) candidates.push(`${title} – ${city} | Sirinava Estates`);
    if (developer) candidates.push(`${title} by ${developer} | Sirinava`);
  }
  candidates.push(`${title} – Verified Residences | Sirinava Estates`);

  const optimal = candidates.find((c) => c.length >= 30 && c.length <= 60);
  if (optimal) return optimal;

  const under60 = candidates.find((c) => c.length <= 60);
  if (under60) {
    if (under60.length >= 30) return under60;
    const padded = `${title} – Luxury ${property.propertyType || 'Homes'} | Sirinava Estates`;
    return padded.length <= 60 ? padded : trimToMaxLength(padded, 60);
  }

  return trimToMaxLength(candidates[0] || DEFAULT_SEO_TITLE, 60);
}

export function buildProjectSeoDescription(
  property: PropertyRecord,
  mode: 'project' | 'microsite'
): string {
  const manual = property.seo?.manualDescription || property.costSheet?.seo?.manualDescription;
  if (manual && manual.trim()) {
    return manual.trim().slice(0, 160);
  }
  const title = collapseSpaces(property.title) || 'This residential project';
  const developer = collapseSpaces(property.developer);
  const locality = collapseSpaces(property.locality);
  const city = collapseSpaces(property.city);
  const metrics = getSanitizedPropertyMetrics(property);

  const place =
    locality && city && locality.toLowerCase() !== city.toLowerCase()
      ? `${locality}, ${city}`
      : locality || city || 'Hyderabad';

  const bhkText =
    property.bhkOptions && property.bhkOptions.length > 0
      ? `${property.bhkOptions.slice(0, 3).join(', ')} ${property.propertyType || 'Homes'}`
      : property.propertyType || 'Residences';

  const pricePart =
    metrics.priceDisplay && metrics.priceDisplay !== 'Price on Request'
      ? ` starting ${metrics.priceDisplay}`
      : '';

  const possessionPart = property.possessionStatus
    ? ` (${property.possessionStatus})`
    : '';

  const reraPart = property.reraId ? ` RERA: ${collapseSpaces(property.reraId)}.` : '';

  const cta =
    mode === 'microsite'
      ? 'Explore residences, floor plans, amenities & book a viewing.'
      : 'View floor plans, live units & transparent cost sheets.';

  const lead = developer
    ? `Explore ${title} by ${developer} in ${place}.`
    : `Explore ${title} in ${place}.`;

  let full = collapseSpaces(
    `${lead} ${bhkText}${pricePart}${possessionPart}.${reraPart} ${cta}`
  );

  if (full.length > 160) {
    full = collapseSpaces(`${lead} ${bhkText}${pricePart}. ${cta}`);
  }
  if (full.length > 160) {
    full = collapseSpaces(`${lead} ${bhkText}${pricePart}. View floor plans & cost sheets.`);
  }
  if (full.length > 160) {
    full = trimToMaxLength(full, 159);
  }

  if (full.length < 120) {
    const descSnippet = collapseSpaces(property.description);
    if (descSnippet) {
      full = trimToMaxLength(collapseSpaces(`${full} ${descSnippet}`), 158);
    } else {
      full = trimToMaxLength(
        `${full} Verified pricing and availability on Sirinava Estates.`,
        158
      );
    }
  }

  return full;
}

export function resolveSeoImageUrl(
  property: PropertyRecord | null,
  baseUrl: string
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (!property) {
    return `${cleanBase}${DEFAULT_OG_IMAGE_PATH}`;
  }
  const cover = (property.coverImage || '').trim();
  if (!cover) {
    return `${cleanBase}${DEFAULT_OG_IMAGE_PATH}`;
  }
  const descriptiveSlug = buildDescriptiveImageFilename(property, 'exterior-elevation');
  return `${cleanBase}/api/seo/images/${encodeURIComponent(property.id)}/${encodeURIComponent(descriptiveSlug)}`;
}

export function buildOrganizationJsonLdNode(baseUrl: string): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const homeUrl = cleanBase ? `${cleanBase}/` : '/';
  const orgId = cleanBase ? `${cleanBase}/#organization` : '/#organization';
  const logoUrl = cleanBase
    ? `${cleanBase}${DEFAULT_OG_IMAGE_PATH}`
    : DEFAULT_OG_IMAGE_PATH;

  return {
    '@type': ['Organization', 'RealEstateAgent'],
    '@id': orgId,
    name: SITE_NAME,
    url: homeUrl,
    logo: {
      '@type': 'ImageObject',
      url: logoUrl,
    },
    description: DEFAULT_SEO_DESCRIPTION,
    areaServed: ['Hyderabad', 'Bengaluru'],
  };
}

export function buildHomeJsonLd(baseUrl: string): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const homeUrl = cleanBase ? `${cleanBase}/` : '/';
  const orgNode = buildOrganizationJsonLdNode(baseUrl);
  const orgId = String(orgNode['@id']);

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': cleanBase ? `${cleanBase}/#website` : '/#website',
        name: SITE_NAME,
        url: homeUrl,
        publisher: { '@id': orgId },
      },
      orgNode,
    ],
  };
}

export function buildProjectJsonLd(params: {
  property: PropertyRecord;
  mode: 'project' | 'microsite';
  canonicalUrl: string;
  imageUrl: string;
  baseUrl: string;
  dateModified?: string;
}): Record<string, unknown> {
  const { property, mode, canonicalUrl, imageUrl, baseUrl, dateModified } = params;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const homeUrl = cleanBase ? `${cleanBase}/` : '/';
  const metrics = getSanitizedPropertyMetrics(property);
  const seoDesc = buildProjectSeoDescription(property, mode);
  const orgNode = buildOrganizationJsonLdNode(baseUrl);
  const orgId = String(orgNode['@id']);
  const devPath = getCanonicalDeveloperPath(property.developer || 'developer');
  const developerOrgId = `${cleanBase}${devPath}#organization`;

  const residenceType =
    property.propertyType === 'Apartment'
      ? 'ApartmentComplex'
      : property.propertyType === 'Villa'
        ? 'SingleFamilyResidence'
        : 'Residence';

  const postalAddress: Record<string, unknown> = {
    '@type': 'PostalAddress',
    addressCountry: 'IN',
  };
  if (property.address?.trim()) postalAddress.streetAddress = property.address.trim();
  if (property.locality?.trim()) postalAddress.addressLocality = property.locality.trim();
  if (property.city?.trim()) postalAddress.addressRegion = property.city.trim();

  const developerNode: Record<string, unknown> = {
    '@type': 'Organization',
    '@id': developerOrgId,
    name: property.developer || SITE_NAME,
    url: `${cleanBase}${devPath}`,
    ...(property.builderAbout?.trim() ? { description: property.builderAbout.trim().slice(0, 400) } : {}),
  };

  const residenceNode: Record<string, unknown> = {
    '@type': residenceType,
    '@id': `${canonicalUrl}#residence`,
    name: property.title,
    description: property.description?.trim() || seoDesc,
    url: canonicalUrl,
    image: imageUrl,
    address: postalAddress,
    brand: { '@id': developerOrgId },
  };

  if (
    typeof property.lat === 'number' &&
    typeof property.lng === 'number' &&
    Number.isFinite(property.lat) &&
    Number.isFinite(property.lng) &&
    property.lat !== 0 &&
    property.lng !== 0
  ) {
    residenceNode.geo = {
      '@type': 'GeoCoordinates',
      latitude: property.lat,
      longitude: property.lng,
    };
  }

  if (property.amenities && property.amenities.length > 0) {
    residenceNode.amenityFeature = property.amenities.slice(0, 12).map((name) => ({
      '@type': 'LocationFeatureSpecification',
      name,
      value: true,
    }));
  }

  const listingNode: Record<string, unknown> = {
    '@type': 'RealEstateListing',
    '@id': `${canonicalUrl}#listing`,
    name: property.title,
    description: seoDesc,
    url: canonicalUrl,
    image: [imageUrl],
    publisher: { '@id': orgId },
    provider: { '@id': developerOrgId },
    mainEntity: { '@id': `${canonicalUrl}#residence` },
  };

  if (dateModified) {
    listingNode.dateModified = dateModified;
  }

  if (metrics.minPrice > 0) {
    listingNode.offers =
      metrics.maxPrice > metrics.minPrice
        ? {
            '@type': 'AggregateOffer',
            priceCurrency: property.currency || 'INR',
            lowPrice: metrics.minPrice,
            highPrice: metrics.maxPrice,
            availability: 'https://schema.org/InStock',
            seller: { '@id': orgId },
          }
        : {
            '@type': 'Offer',
            priceCurrency: property.currency || 'INR',
            price: metrics.minPrice,
            availability: 'https://schema.org/InStock',
            seller: { '@id': orgId },
          };
  }

  const taxLinks = getProjectDiscoveryTaxonomyLinks(property);
  const breadcrumbElements: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: homeUrl,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: taxLinks.cityLabel,
      item: `${cleanBase}${taxLinks.cityPath}`,
    },
  ];
  if (taxLinks.localityPath) {
    breadcrumbElements.push({
      '@type': 'ListItem',
      position: 3,
      name: taxLinks.localityLabel,
      item: `${cleanBase}${taxLinks.localityPath}`,
    });
  }
  breadcrumbElements.push({
    '@type': 'ListItem',
    position: breadcrumbElements.length + 1,
    name: property.title,
    item: canonicalUrl,
  });

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbElements,
  };

  const graph: Record<string, unknown>[] = [
    orgNode,
    developerNode,
    listingNode,
    residenceNode,
    breadcrumbNode,
  ];

  const validFaqs = (property.faqs || []).filter(
    (f) => f.question?.trim() && f.answer?.trim()
  );
  if (validFaqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: validFaqs.slice(0, 12).map((faq) => ({
        '@type': 'Question',
        name: faq.question.trim(),
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer.trim(),
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export function buildLocalitySeoTitle(guide: LocalityGuide): string {
  const title = collapseSpaces(guide.seoTitle);
  if (title.length >= 30 && title.length <= 60) return title;
  const fallback = `${guide.targetKeyword} – Guide | Sirinava`;
  return trimToMaxLength(fallback, 60);
}

export function buildLocalitySeoDescription(guide: LocalityGuide): string {
  const desc = collapseSpaces(guide.seoDescription);
  if (desc.length >= 120 && desc.length <= 160) return desc;
  return trimToMaxLength(desc, 159);
}

export function buildLocalityJsonLd(params: {
  guide: LocalityGuide;
  liveProjects: PropertyRecord[];
  canonicalUrl: string;
  imageUrl: string;
  baseUrl: string;
}): Record<string, unknown> {
  const { guide, liveProjects, canonicalUrl, imageUrl, baseUrl } = params;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const homeUrl = cleanBase ? `${cleanBase}/` : '/';
  const orgNode = buildOrganizationJsonLdNode(baseUrl);
  const orgId = String(orgNode['@id']);

  const graph: Record<string, unknown>[] = [
    orgNode,
    {
      '@type': 'WebPage',
      name: buildLocalitySeoTitle(guide),
      description: buildLocalitySeoDescription(guide),
      url: canonicalUrl,
      primaryImageOfPage: imageUrl,
      publisher: { '@id': orgId },
      about: {
        '@type': 'Place',
        name: `${guide.locality}, ${guide.city}`,
        address: {
          '@type': 'PostalAddress',
          addressLocality: guide.locality,
          addressRegion: guide.city,
          addressCountry: 'IN',
        },
        geo: {
          '@type': 'GeoCoordinates',
          latitude: guide.centerCoords.lat,
          longitude: guide.centerCoords.lng,
        },
      },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: homeUrl,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: guide.city,
          item: `${cleanBase}${getCanonicalCityPath(guide.city)}`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: guide.targetKeyword,
          item: canonicalUrl,
        },
      ],
    },
  ];

  if (liveProjects.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: `${guide.targetKeyword} – Verified Projects`,
      numberOfItems: liveProjects.length,
      itemListElement: liveProjects.slice(0, 12).map((prop, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: prop.title,
        url: `${cleanBase}${getCanonicalProjectPath(prop.id)}`,
      })),
    });
  }

  if (guide.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: guide.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export function getCanonicalTaxonomyPath(hub: ResolvedTaxonomyHub): string {
  if (hub.kind === 'city') return getCanonicalCityPath(hub.slug);
  if (hub.kind === 'category') {
    return getCanonicalCategoryPath(hub.category.slug, hub.citySlug);
  }
  return getCanonicalDeveloperPath(hub.developer.slug);
}

export function buildTaxonomyJsonLd(params: {
  hub: ResolvedTaxonomyHub;
  canonicalUrl: string;
  imageUrl: string;
  baseUrl: string;
}): Record<string, unknown> {
  const { hub, canonicalUrl, imageUrl, baseUrl } = params;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const homeUrl = cleanBase ? `${cleanBase}/` : '/';
  const orgNode = buildOrganizationJsonLdNode(baseUrl);
  const orgId = String(orgNode['@id']);
  const projects =
    hub.kind === 'developer' ? hub.developer.projects : hub.projects;

  const breadcrumbItems: Array<Record<string, unknown>> = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: homeUrl },
  ];
  if (hub.kind === 'city') {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: hub.cityName,
      item: canonicalUrl,
    });
  } else if (hub.kind === 'category') {
    if (hub.cityName && hub.citySlug) {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: hub.cityName,
        item: `${cleanBase}${getCanonicalCityPath(hub.citySlug)}`,
      });
    }
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: hub.cityName ? `${hub.category.label} in ${hub.cityName}` : hub.category.label,
      item: canonicalUrl,
    });
  } else {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: `${hub.developer.name} Projects`,
      item: canonicalUrl,
    });
  }

  const graph: Record<string, unknown>[] = [
    orgNode,
    {
      '@type': 'CollectionPage',
      name: hub.seoTitle,
      description: hub.seoDescription,
      url: canonicalUrl,
      primaryImageOfPage: imageUrl,
      publisher: { '@id': orgId },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbItems,
    },
  ];

  if (hub.kind === 'developer') {
    graph.push({
      '@type': 'Organization',
      name: hub.developer.name,
      url: canonicalUrl,
      areaServed: hub.developer.cities,
    });
  }

  if (projects.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: hub.seoTitle,
      numberOfItems: projects.length,
      itemListElement: projects.slice(0, 20).map((prop, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: prop.title,
        url: `${cleanBase}${getCanonicalProjectPath(prop.id)}`,
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export function buildArticleSeoTitle(article: EditorialArticle): string {
  const title = collapseSpaces(article.seoTitle || article.title);
  if (title.length >= 30 && title.length <= 60) return title;
  if (title.length < 30) {
    const padded = `${title} | Sirinava`;
    return padded.length <= 60 ? padded : trimToMaxLength(padded, 60);
  }
  return trimToMaxLength(title, 60);
}

export function buildArticleSeoDescription(article: EditorialArticle): string {
  const desc = collapseSpaces(article.seoDescription || article.subtitle);
  if (desc.length >= 120 && desc.length <= 160) return desc;
  return trimToMaxLength(desc, 159);
}

export function resolveArticleSeoImageUrl(
  article: EditorialArticle,
  baseUrl: string
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/api/seo/articles/${encodeURIComponent(article.slug)}/cover`;
}

export function buildArticleJsonLd(params: {
  article: EditorialArticle;
  canonicalUrl: string;
  imageUrl: string;
  baseUrl: string;
}): Record<string, unknown> {
  const { article, canonicalUrl, imageUrl, baseUrl } = params;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const homeUrl = cleanBase ? `${cleanBase}/` : '/';
  const insightsUrl = `${cleanBase}${getCanonicalInsightsPath()}`;
  const orgNode = buildOrganizationJsonLdNode(baseUrl);
  const orgId = String(orgNode['@id']);

  const graph: Record<string, unknown>[] = [
    orgNode,
    {
      '@type': 'Article',
      '@id': `${canonicalUrl}#article`,
      headline: article.title,
      description: buildArticleSeoDescription(article),
      image: [imageUrl],
      datePublished: article.publishedDate,
      dateModified: article.updatedDate,
      articleSection: article.pillarLabel,
      keywords: [article.targetKeyword, article.pillarLabel, article.city].join(', '),
      inLanguage: 'en-IN',
      author: {
        '@type': 'Person',
        name: article.authorName,
        jobTitle: article.authorRole,
      },
      publisher: { '@id': orgId },
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': canonicalUrl,
      },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: homeUrl,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Insights & Guides',
          item: insightsUrl,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: article.title,
          item: canonicalUrl,
        },
      ],
    },
  ];

  if (article.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: article.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
