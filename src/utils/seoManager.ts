import { PropertyRecord } from '../types/property';
import { LocalityGuide } from '../data/localityGuides';
import { ResolvedTaxonomyHub } from '../data/portalTaxonomy';
import { EditorialArticle } from '../data/editorialContent';
import {
  buildArticleJsonLd,
  buildArticleSeoDescription,
  buildArticleSeoTitle,
  buildDescriptivePropertyImageAlt,
  buildHomeJsonLd,
  buildLocalityJsonLd,
  buildLocalitySeoDescription,
  buildLocalitySeoTitle,
  buildProjectJsonLd,
  buildProjectSeoDescription,
  buildProjectSeoTitle,
  buildTaxonomyJsonLd,
  DEFAULT_OG_IMAGE_PATH,
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  getCanonicalArticlePath,
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  getCanonicalInsightsPath,
  getCanonicalLocalityPath,
  getCanonicalMicrositePath,
  getCanonicalProjectPath,
  getCanonicalTaxonomyPath,
  hasSeoFilterQueryParams,
  NOINDEX_SECTION_ROUTES,
  parseSeoRoute,
  resolveArticleSeoImageUrl,
  resolveSeoImageUrl,
  SECTION_SEO_OVERRIDES,
} from './seoMeta';

export {
  getCanonicalArticlePath,
  getCanonicalCategoryPath,
  getCanonicalCityPath,
  getCanonicalDeveloperPath,
  getCanonicalInsightsPath,
  getCanonicalLocalityPath,
  getCanonicalMicrositePath,
  getCanonicalProjectPath,
  getCanonicalTaxonomyPath,
  parseSeoRoute,
};

export function getCanonicalProjectUrl(propertyId: string): string {
  const path = getCanonicalProjectPath(propertyId);
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path}`;
}

export function getCanonicalMicrositeUrl(propertyId: string): string {
  const path = getCanonicalMicrositePath(propertyId);
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path}`;
}

export function getCanonicalLocalityUrl(slug: string): string {
  const path = getCanonicalLocalityPath(slug);
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path}`;
}

function upsertMetaTag(
  attrName: 'name' | 'property',
  attrValue: string,
  content: string
) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(
    `meta[${attrName}="${attrValue}"]`
  ) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector(
    'link[rel="canonical"]'
  ) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLd(data: Record<string, unknown>) {
  if (typeof document === 'undefined') return;
  let script = document.getElementById(
    'sirinava-seo-jsonld'
  ) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'sirinava-seo-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

function applySocialPreviewTags(params: {
  ogType: 'website' | 'article';
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl: string;
  imageAlt: string;
  robotsContent: string;
}) {
  const {
    ogType,
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    robotsContent,
  } = params;

  document.title = title;
  upsertMetaTag('name', 'description', description);
  upsertMetaTag('name', 'robots', robotsContent);
  upsertCanonicalLink(canonicalUrl);

  upsertMetaTag('property', 'og:type', ogType);
  upsertMetaTag('property', 'og:locale', 'en_IN');
  upsertMetaTag('property', 'og:site_name', 'Sirinava Estates');
  upsertMetaTag('property', 'og:title', title);
  upsertMetaTag('property', 'og:description', description);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:image', imageUrl);
  upsertMetaTag('property', 'og:image:secure_url', imageUrl);
  upsertMetaTag('property', 'og:image:width', '1200');
  upsertMetaTag('property', 'og:image:height', '630');
  upsertMetaTag('property', 'og:image:alt', imageAlt);

  upsertMetaTag('name', 'twitter:card', 'summary_large_image');
  upsertMetaTag('name', 'twitter:title', title);
  upsertMetaTag('name', 'twitter:description', description);
  upsertMetaTag('name', 'twitter:image', imageUrl);
  upsertMetaTag('name', 'twitter:image:alt', imageAlt);
}

export function applyPortalHomeSeo(
  activeSection?: string,
  options?: { hasActiveFilters?: boolean }
) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const baseUrl = window.location.origin;
  const override = activeSection ? SECTION_SEO_OVERRIDES[activeSection] : undefined;
  const title = override?.title || DEFAULT_SEO_TITLE;
  const description = override?.description || DEFAULT_SEO_DESCRIPTION;

  const rawPath = window.location.pathname || '/';
  const cleanPath =
    rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const canonicalPath =
    activeSection === 'areas' ||
    activeSection === 'trends' ||
    activeSection === 'insights' ||
    activeSection === 'news' ||
    activeSection === 'alerts' ||
    activeSection === 'saved'
      ? `/${activeSection}`
      : cleanPath === '/' || cleanPath === ''
        ? '/'
        : cleanPath;
  const canonicalUrl = `${baseUrl}${canonicalPath}`;
  const imageUrl = resolveSeoImageUrl(null, baseUrl);
  const imageAlt = 'Sirinava Estates – Verified Luxury Properties in Hyderabad';

  const hasFilterParams =
    Boolean(options?.hasActiveFilters) ||
    hasSeoFilterQueryParams(window.location.search);

  let robotsContent = 'index, follow, max-image-preview:large';
  if (activeSection === 'admin' || activeSection === 'marketing') {
    robotsContent = 'noindex, nofollow';
  } else if (
    (activeSection && (NOINDEX_SECTION_ROUTES.has(activeSection) || override?.noindex)) ||
    hasFilterParams
  ) {
    robotsContent = 'noindex, follow';
  }

  applySocialPreviewTags({
    ogType: 'website',
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    robotsContent,
  });

  upsertJsonLd(buildHomeJsonLd(baseUrl));
}

export function applyProjectSeo(
  property: PropertyRecord,
  mode: 'project' | 'microsite'
) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const baseUrl = window.location.origin;
  const title = buildProjectSeoTitle(property, mode);
  const description = buildProjectSeoDescription(property, mode);
  const canonicalUrl =
    mode === 'microsite'
      ? getCanonicalMicrositeUrl(property.id)
      : getCanonicalProjectUrl(property.id);
  const imageUrl = resolveSeoImageUrl(property, baseUrl);
  const imageAlt = buildDescriptivePropertyImageAlt(property, 'Exterior Elevation');

  applySocialPreviewTags({
    ogType: 'website',
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    robotsContent: 'index, follow, max-image-preview:large',
  });

  upsertJsonLd(
    buildProjectJsonLd({
      property,
      mode,
      canonicalUrl,
      imageUrl,
      baseUrl,
    })
  );
}

export function applyLocalitySeo(
  guide: LocalityGuide,
  liveProjects: PropertyRecord[],
  options?: { hasActiveFilters?: boolean }
) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const baseUrl = window.location.origin;
  const title = buildLocalitySeoTitle(guide);
  const description = buildLocalitySeoDescription(guide);
  const canonicalUrl = getCanonicalLocalityUrl(guide.slug);
  const firstProp = liveProjects[0] || null;
  const imageUrl = firstProp
    ? resolveSeoImageUrl(firstProp, baseUrl)
    : (() => {
        const coverPath = guide.coverImage?.startsWith('/src/assets/')
          ? DEFAULT_OG_IMAGE_PATH
          : guide.coverImage || DEFAULT_OG_IMAGE_PATH;
        return /^https?:\/\//i.test(coverPath)
          ? coverPath
          : `${baseUrl}${coverPath.startsWith('/') ? coverPath : `/${coverPath}`}`;
      })();
  const imageAlt = firstProp
    ? buildDescriptivePropertyImageAlt(firstProp, 'Locality Overview')
    : `${guide.headline}, ${guide.city}`;

  const hasFilterParams =
    Boolean(options?.hasActiveFilters) ||
    hasSeoFilterQueryParams(window.location.search);

  applySocialPreviewTags({
    ogType: 'article',
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    robotsContent: hasFilterParams
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large',
  });

  upsertJsonLd(
    buildLocalityJsonLd({
      guide,
      liveProjects,
      canonicalUrl,
      imageUrl,
      baseUrl,
    })
  );
}

export function applyTaxonomySeo(
  hub: ResolvedTaxonomyHub,
  options?: { hasActiveFilters?: boolean }
) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const baseUrl = window.location.origin;
  const title = hub.seoTitle;
  const description = hub.seoDescription;
  const path = getCanonicalTaxonomyPath(hub);
  const canonicalUrl = `${baseUrl}${path}`;
  const firstProp =
    hub.kind === 'developer' ? hub.developer.projects[0] : hub.projects[0];
  const imageUrl = resolveSeoImageUrl(firstProp || null, baseUrl);
  const imageAlt = firstProp
    ? buildDescriptivePropertyImageAlt(firstProp, 'Portfolio Showcase')
    : hub.seoTitle;

  const hasFilterParams =
    Boolean(options?.hasActiveFilters) ||
    hasSeoFilterQueryParams(window.location.search);

  applySocialPreviewTags({
    ogType: 'website',
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    robotsContent: hasFilterParams
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large',
  });

  upsertJsonLd(
    buildTaxonomyJsonLd({
      hub,
      canonicalUrl,
      imageUrl,
      baseUrl,
    })
  );
}

export function applyArticleSeo(article: EditorialArticle) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const baseUrl = window.location.origin;
  const title = buildArticleSeoTitle(article);
  const description = buildArticleSeoDescription(article);
  const canonicalUrl = `${baseUrl}${getCanonicalArticlePath(article.slug)}`;
  const imageUrl = resolveArticleSeoImageUrl(article, baseUrl);
  const imageAlt = article.coverImageAlt || article.title;

  applySocialPreviewTags({
    ogType: 'article',
    title,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    robotsContent: 'index, follow, max-image-preview:large',
  });

  upsertJsonLd(
    buildArticleJsonLd({
      article,
      canonicalUrl,
      imageUrl,
      baseUrl,
    })
  );
}
