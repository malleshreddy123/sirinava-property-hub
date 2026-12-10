import type express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import type { PropertyRecord } from '../src/types/property';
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
  VALID_SEO_ID_RE,
} from '../src/utils/seoMeta';
import {
  CONTENT_PILLARS,
  EDITORIAL_ARTICLES,
  EditorialArticle,
  getRelatedEditorialArticles,
  resolveEditorialArticleBySlug,
} from '../src/data/editorialContent';
import {
  getAllDiscoverableLocalityGuides,
  getProjectsForLocalityGuide,
  LocalityGuide,
  resolveLocalityGuide,
} from '../src/data/localityGuides';
import {
  extractCitySummaries,
  extractDeveloperSummaries,
  getCategorySlugForPropertyType,
  getProjectDiscoveryTaxonomyLinks,
  PROPERTY_CATEGORIES,
  ResolvedTaxonomyHub,
  resolveCategoryHub,
  resolveCityHub,
  resolveDeveloperHub,
  slugifyEntity,
} from '../src/data/portalTaxonomy';
import { getSanitizedPropertyMetrics } from '../src/utils/propertyMetrics';
import {
  fetchPublishedProperties,
  fetchPublishedPropertyById,
  getCachedPublishedPropertiesIfWarm,
  getCachedPublishedPropertyIfWarm,
  invalidateServerPropertiesCache,
  resolveRequestBaseUrl,
  sendSafeFeedImage,
  toIsoTimestamp,
} from './crmFeed';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');

export function invalidateSeoCaches(propertyId?: string): void {
  invalidateServerPropertiesCache(propertyId);
}

async function getCachedPublishedProperties(): Promise<PropertyRecord[]> {
  return fetchPublishedProperties({ fallbackToStaleOnError: true });
}

async function getCachedPublishedPropertyById(
  propertyId: string
): Promise<PropertyRecord | null> {
  if (!VALID_SEO_ID_RE.test(propertyId)) return null;
  return fetchPublishedPropertyById(propertyId, { fallbackToStaleOnError: true });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeJsonLdStringify(obj: Record<string, unknown>): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function replaceOrInsertHeadTag(
  html: string,
  pattern: RegExp,
  replacement: string
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, () => replacement);
  }
  return html.replace('</head>', () => `  ${replacement}\n  </head>`);
}

function resolveSeoSlugAliasesForProperty(prop: PropertyRecord): string[] {
  const rawSlugs = [
    ...(prop.seo?.previousSlugs || []),
    ...(prop.costSheet?.seo?.previousSlugs || []),
    prop.seo?.canonicalSlug,
    prop.costSheet?.seo?.canonicalSlug,
  ];
  const normalized = new Set<string>();
  for (const entry of rawSlugs) {
    if (typeof entry !== 'string') continue;
    const stripped = entry
      .trim()
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/^\/?(projects|site)\//i, '')
      .replace(/\/+$/, '');
    if (!stripped) continue;
    normalized.add(stripped.toLowerCase());
    const slugified = slugifyEntity(stripped);
    if (slugified) normalized.add(slugified);
  }
  const titleSlug = slugifyEntity(prop.title || '');
  if (titleSlug) normalized.add(titleSlug);
  return Array.from(normalized);
}

const CITY_CANONICAL_REDIRECT_ALIASES: Record<string, string> = {
  bangalore: 'bengaluru',
  secunderabad: 'hyderabad',
};

const CATEGORY_CANONICAL_REDIRECT_ALIASES: Record<string, string> = {
  apartment: 'apartments',
  flat: 'apartments',
  flats: 'apartments',
  villa: 'villas',
  penthouse: 'penthouses',
  'sky-villa': 'penthouses',
  'sky-villas': 'penthouses',
  plot: 'plots',
  'open-plot': 'plots',
  'open-plots': 'plots',
  'new-launches': 'new-launch',
  'new-launch-projects': 'new-launch',
};

export function createSeoRedirectMiddleware(): express.RequestHandler {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }

    const reqPath = req.path || '/';
    if (
      reqPath.startsWith('/api') ||
      reqPath.startsWith('/@') ||
      reqPath.startsWith('/src/') ||
      reqPath.startsWith('/node_modules/') ||
      reqPath.startsWith('/assets/') ||
      reqPath === '/robots.txt' ||
      reqPath === '/sitemap.xml'
    ) {
      return next();
    }
    const lastSeg = reqPath.split('/').pop() || '';
    if (lastSeg.includes('.')) {
      return next();
    }

    // 1. Legacy query-parameter entry URLs -> 301 clean canonical path
    if (reqPath === '/' || reqPath === '') {
      const propertyParam =
        typeof req.query.property === 'string' ? req.query.property.trim() : '';
      if (propertyParam && VALID_SEO_ID_RE.test(propertyParam)) {
        return res.redirect(301, getCanonicalProjectPath(propertyParam));
      }
      const siteParam =
        typeof req.query.site === 'string' ? req.query.site.trim() : '';
      if (siteParam && VALID_SEO_ID_RE.test(siteParam)) {
        return res.redirect(301, getCanonicalMicrositePath(siteParam));
      }
      const areaParam =
        typeof req.query.area === 'string' ? req.query.area.trim() : '';
      if (areaParam && VALID_SEO_ID_RE.test(areaParam)) {
        return res.redirect(301, getCanonicalLocalityPath(areaParam));
      }
      return next();
    }

    // 2. Strip trailing slashes on non-root public paths with 301
    if (reqPath.length > 1 && reqPath.endsWith('/')) {
      const trimmedPath = reqPath.replace(/\/+$/, '') || '/';
      const rawQueryIndex = (req.originalUrl || '').indexOf('?');
      const rawQuery = rawQueryIndex >= 0 ? (req.originalUrl || '').slice(rawQueryIndex) : '';
      return res.redirect(301, `${trimmedPath}${rawQuery}`);
    }

    // 3. Canonicalize city & category slug aliases with 301
    const cityTypeMatch = reqPath.match(
      /^\/cities\/([a-zA-Z0-9_-]{1,128})\/([a-zA-Z0-9_-]{1,128})$/
    );
    if (cityTypeMatch) {
      const rawCity = slugifyEntity(decodeURIComponent(cityTypeMatch[1]));
      const rawType = slugifyEntity(decodeURIComponent(cityTypeMatch[2]));
      const canonCity = CITY_CANONICAL_REDIRECT_ALIASES[rawCity] || rawCity;
      const canonType = CATEGORY_CANONICAL_REDIRECT_ALIASES[rawType] || rawType;
      if (canonCity !== rawCity || canonType !== rawType) {
        return res.redirect(301, getCanonicalCategoryPath(canonType, canonCity));
      }
    }

    const cityMatch = reqPath.match(/^\/cities\/([a-zA-Z0-9_-]{1,128})$/);
    if (cityMatch) {
      const rawCity = slugifyEntity(decodeURIComponent(cityMatch[1]));
      const canonCity = CITY_CANONICAL_REDIRECT_ALIASES[rawCity];
      if (canonCity && canonCity !== rawCity) {
        return res.redirect(301, getCanonicalCityPath(canonCity));
      }
    }

    const typeMatch = reqPath.match(/^\/types\/([a-zA-Z0-9_-]{1,128})$/);
    if (typeMatch) {
      const rawType = slugifyEntity(decodeURIComponent(typeMatch[1]));
      const canonType = CATEGORY_CANONICAL_REDIRECT_ALIASES[rawType];
      if (canonType && canonType !== rawType) {
        return res.redirect(301, getCanonicalCategoryPath(canonType));
      }
    }

    // 4. Permanent 301 redirect for changed / legacy project or microsite slugs
    // Avoid uncached Firestore reads on ordinary human browser reloads; check live Firestore for crawlers or warm cache only.
    const projMatch = reqPath.match(/^\/(projects|site)\/([a-zA-Z0-9_-]{1,128})$/);
    if (projMatch) {
      const routeKind = projMatch[1] as 'projects' | 'site';
      const rawSlug = decodeURIComponent(projMatch[2]).trim();
      const lowerSlug = rawSlug.toLowerCase();
      const normalizedSlug = slugifyEntity(rawSlug);
      try {
        const isCrawler = isCrawlerUserAgent(req);
        const warmMatch = getCachedPublishedPropertyIfWarm(rawSlug);
        const directMatch = warmMatch
          ? warmMatch
          : isCrawler
            ? await getCachedPublishedPropertyById(rawSlug)
            : null;
        if (!directMatch && (isCrawler || getCachedPublishedPropertiesIfWarm() !== null)) {
          const allPublished =
            getCachedPublishedPropertiesIfWarm() ??
            (await getCachedPublishedProperties());
          const aliasTarget = allPublished.find((prop) => {
            if (prop.id.toLowerCase() === lowerSlug) return true;
            const aliases = resolveSeoSlugAliasesForProperty(prop);
            return aliases.includes(lowerSlug) || aliases.includes(normalizedSlug);
          });
          if (aliasTarget && aliasTarget.id !== rawSlug) {
            const targetPath =
              routeKind === 'site' && aliasTarget.microsite?.enabled
                ? getCanonicalMicrositePath(aliasTarget.id)
                : getCanonicalProjectPath(aliasTarget.id);
            return res.redirect(301, targetPath);
          }
        }
      } catch {
        // Proceed gracefully to SPA / SSR rendering on lookup errors
      }
    }

    return next();
  };
}

const CRAWLER_USER_AGENT_RE =
  /googlebot|google-inspectiontool|adsbot-google|apis-google|mediapartners-google|bingbot|msnbot|slurp|duckduckbot|baiduspider|yandexbot|sogou|exabot|applebot|facebookexternalhit|facebot|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|slackbot|skypeuripreview|pinterest|vkshare|w3c_validator|lighthouse|chrome-lighthouse|pagespeed|gtmetrix|gptbot|oai-searchbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|ccbot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|curl\/|wget\/|python-requests|aiohttp|httpx|axios|got\/|undici|node-fetch|headlesschrome/i;

function isCrawlerUserAgent(req: express.Request): boolean {
  const ua = (req.get('user-agent') || '').trim();
  if (!ua) return false;
  // Standard desktop and mobile browsers should never be treated as crawler bots
  if (
    /Mozilla\/5\.0/i.test(ua) &&
    !/googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|applebot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|slackbot|lighthouse|chrome-lighthouse|gptbot|oai-searchbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|ccbot|semrushbot|ahrefsbot/i.test(
      ua
    )
  ) {
    return false;
  }
  return CRAWLER_USER_AGENT_RE.test(ua);
}

function buildSsrShellHtml(innerHtml: string): string {
  return `<main data-ssr-seo="true" style="max-width:1120px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;line-height:1.55">${innerHtml}</main>`;
}

function renderBrandedAppBootShell(): string {
  return [
    `<div data-sirinava-boot-shell="true" style="min-height:100vh;display:flex;flex-direction:column;background:#F8F9FA;color:#0f172a;font-family:'DM Sans',system-ui,-apple-system,sans-serif">`,
    `  <header style="height:64px;background:rgba(255,255,255,0.96);border-bottom:1px solid #e2e8f0;display:flex;align-items:center">`,
    `    <div style="max-width:1440px;width:100%;margin:0 auto;padding:0 24px;display:flex;align-items:center;justify-content:space-between;gap:24px">`,
    `      <div style="display:flex;align-items:center;gap:10px">`,
    `        <span style="height:48px;width:112px;overflow:hidden;display:inline-flex;align-items:center;justify-content:center">`,
    `          <img src="/assets/aistudio/SIRINAVA_Final_Logo_Design_PNG_1e9b8b06.png" alt="Sirinava Estates" style="height:104px;width:auto;max-width:none;display:block" />`,
    `        </span>`,
    `        <span style="font-size:11px;font-weight:600;letter-spacing:0.2em;text-transform:uppercase;color:#065f46;border-left:1px solid #e2e8f0;padding-left:10px">Estates</span>`,
    `      </div>`,
    `      <div style="display:flex;align-items:center;gap:18px" aria-hidden="true">`,
    `        <span style="width:48px;height:10px;border-radius:4px;background:#e2e8f0"></span>`,
    `        <span style="width:62px;height:10px;border-radius:4px;background:#e2e8f0"></span>`,
    `        <span style="width:54px;height:10px;border-radius:4px;background:#e2e8f0"></span>`,
    `        <span style="width:44px;height:10px;border-radius:4px;background:#e2e8f0"></span>`,
    `        <span style="width:48px;height:10px;border-radius:4px;background:#e2e8f0"></span>`,
    `      </div>`,
    `      <div style="width:74px;height:32px;border-radius:8px;background:#0f766e" aria-hidden="true"></div>`,
    `    </div>`,
    `  </header>`,
    `  <div style="background:#ffffff;border-bottom:1px solid #e2e8f0;padding:12px 24px" aria-hidden="true">`,
    `    <div style="max-width:1440px;margin:0 auto;display:flex;flex-wrap:wrap;gap:10px;align-items:center">`,
    `      <div style="flex:1 1 240px;height:36px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0"></div>`,
    `      <div style="width:110px;height:36px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0"></div>`,
    `      <div style="width:110px;height:36px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0"></div>`,
    `      <div style="width:96px;height:36px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0"></div>`,
    `    </div>`,
    `  </div>`,
    `  <div style="flex:1;max-width:1440px;width:100%;margin:0 auto;padding:24px;box-sizing:border-box" aria-hidden="true">`,
    `    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px">`,
    `      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">`,
    `        <div style="height:176px;background:#e2e8f0"></div>`,
    `        <div style="padding:16px;display:flex;flex-direction:column;gap:10px">`,
    `          <div style="width:45%;height:12px;border-radius:4px;background:#e2e8f0"></div>`,
    `          <div style="width:82%;height:18px;border-radius:4px;background:#cbd5e1"></div>`,
    `          <div style="width:60%;height:12px;border-radius:4px;background:#f1f5f9"></div>`,
    `        </div>`,
    `      </div>`,
    `      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">`,
    `        <div style="height:176px;background:#e2e8f0"></div>`,
    `        <div style="padding:16px;display:flex;flex-direction:column;gap:10px">`,
    `          <div style="width:40%;height:12px;border-radius:4px;background:#e2e8f0"></div>`,
    `          <div style="width:76%;height:18px;border-radius:4px;background:#cbd5e1"></div>`,
    `          <div style="width:55%;height:12px;border-radius:4px;background:#f1f5f9"></div>`,
    `        </div>`,
    `      </div>`,
    `      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">`,
    `        <div style="height:176px;background:#e2e8f0"></div>`,
    `        <div style="padding:16px;display:flex;flex-direction:column;gap:10px">`,
    `          <div style="width:50%;height:12px;border-radius:4px;background:#e2e8f0"></div>`,
    `          <div style="width:78%;height:18px;border-radius:4px;background:#cbd5e1"></div>`,
    `          <div style="width:58%;height:12px;border-radius:4px;background:#f1f5f9"></div>`,
    `        </div>`,
    `      </div>`,
    `    </div>`,
    `  </div>`,
    `</div>`,
  ].join('');
}

function renderSsrProjectSnapshot(params: {
  property: PropertyRecord;
  mode: 'project' | 'microsite';
  imageUrl: string;
  allPublished: PropertyRecord[];
}): string {
  const { property, mode, imageUrl, allPublished } = params;
  const metrics = getSanitizedPropertyMetrics(property);
  const taxLinks = getProjectDiscoveryTaxonomyLinks(property);
  const imageAlt = buildDescriptivePropertyImageAlt(property, 'Exterior Elevation');

  const relatedProjects = allPublished
    .filter(
      (p) =>
        p.id !== property.id &&
        ((p.locality || '').toLowerCase() === (property.locality || '').toLowerCase() ||
          (p.city || '').toLowerCase() === (property.city || '').toLowerCase())
    )
    .slice(0, 6);

  const configsHtml =
    property.flatConfigs && property.flatConfigs.length > 0
      ? `<h2>Available Configurations &amp; Floor Plans</h2><ul>${property.flatConfigs
          .slice(0, 12)
          .map(
            (cfg) =>
              `<li>${escapeHtml(cfg.label)} (${escapeHtml(cfg.bhk)}) — ${cfg.superBuiltUpSqFt ? `${cfg.superBuiltUpSqFt.toLocaleString('en-IN')} sq.ft.` : ''}${cfg.carpetAreaSqFt ? ` · RERA Carpet ${cfg.carpetAreaSqFt.toLocaleString('en-IN')} sq.ft.` : ''} · ${escapeHtml(cfg.priceFormatted || 'On Request')}</li>`
          )
          .join('')}</ul>`
      : '';

  const faqsHtml =
    property.faqs && property.faqs.length > 0
      ? `<h2>Frequently Asked Questions</h2><dl>${property.faqs
          .slice(0, 8)
          .map(
            (faq) =>
              `<dt><strong>${escapeHtml(faq.question)}</strong></dt><dd>${escapeHtml(faq.answer)}</dd>`
          )
          .join('')}</dl>`
      : '';

  const relatedHtml =
    relatedProjects.length > 0
      ? `<h2>Related Projects in ${escapeHtml(property.locality || property.city)}</h2><ul>${relatedProjects
          .map(
            (rel) =>
              `<li><a href="${escapeHtml(getCanonicalProjectPath(rel.id))}">${escapeHtml(rel.title)} in ${escapeHtml(rel.locality)}, ${escapeHtml(rel.city)} — ${escapeHtml(getSanitizedPropertyMetrics(rel).priceDisplay)}</a></li>`
          )
          .join('')}</ul>`
      : '';

  return buildSsrShellHtml(`
    <nav aria-label="Breadcrumb">
      <ol style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0 0 12px 0;font-size:13px">
        <li><a href="/">Home</a> /</li>
        <li><a href="${escapeHtml(taxLinks.cityPath)}">${escapeHtml(taxLinks.cityLabel)}</a> /</li>
        ${
          taxLinks.localityPath
            ? `<li><a href="${escapeHtml(taxLinks.localityPath)}">${escapeHtml(taxLinks.localityLabel)}</a> /</li>`
            : `<li>${escapeHtml(property.locality)} /</li>`
        }
        <li><span>${escapeHtml(property.title)}</span></li>
      </ol>
    </nav>
    <article>
      <h1>${escapeHtml(property.title)}${mode === 'microsite' ? ' — Official Project Overview' : ''}</h1>
      <p>By <strong>${escapeHtml(property.developer)}</strong> · ${escapeHtml(property.locality)}, ${escapeHtml(property.city)} · ${escapeHtml(property.propertyType)} · ${escapeHtml(property.possessionStatus)}${property.reraId ? ` · RERA: ${escapeHtml(property.reraId)}` : ''}</p>
      <p><strong>Price Range:</strong> ${escapeHtml(metrics.priceDisplay)}${metrics.minAreaSqFt > 0 ? ` · <strong>Sizes:</strong> ${metrics.minAreaSqFt.toLocaleString('en-IN')} – ${metrics.maxAreaSqFt.toLocaleString('en-IN')} sq.ft.` : ''}</p>
      <figure style="margin:16px 0">
        <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(imageAlt)}" width="1200" height="630" style="max-width:100%;height:auto;border-radius:12px" />
      </figure>
      ${property.description ? `<p>${escapeHtml(property.description)}</p>` : ''}
      ${configsHtml}
      ${faqsHtml}
      <nav aria-label="Explore Related Category, Locality and Builder Pages">
        <h2>Explore Locality &amp; Category Guides</h2>
        <ul>
          <li><a href="${escapeHtml(taxLinks.cityPath)}">Verified Projects in ${escapeHtml(taxLinks.cityLabel)}</a></li>
          ${
            taxLinks.localityPath
              ? `<li><a href="${escapeHtml(taxLinks.localityPath)}">${escapeHtml(taxLinks.localityLabel)} Locality Guide</a></li>`
              : ''
          }
          <li><a href="${escapeHtml(taxLinks.categoryPath)}">${escapeHtml(taxLinks.categoryLabel)}</a></li>
          ${
            taxLinks.developerPath && taxLinks.developerLabel
              ? `<li><a href="${escapeHtml(taxLinks.developerPath)}">More Projects by ${escapeHtml(taxLinks.developerLabel)}</a></li>`
              : ''
          }
        </ul>
      </nav>
      ${relatedHtml}
    </article>
  `);
}

function renderSsrLocalitySnapshot(params: {
  guide: LocalityGuide;
  liveProjects: PropertyRecord[];
  baseUrl: string;
}): string {
  const { guide, liveProjects, baseUrl } = params;
  const cityPath = getCanonicalCityPath(guide.city);
  return buildSsrShellHtml(`
    <nav aria-label="Breadcrumb">
      <ol style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0 0 12px 0;font-size:13px">
        <li><a href="/">Home</a> /</li>
        <li><a href="${escapeHtml(cityPath)}">${escapeHtml(guide.city)}</a> /</li>
        <li><span>${escapeHtml(guide.locality)}</span></li>
      </ol>
    </nav>
    <article>
      <h1>${escapeHtml(guide.headline)}</h1>
      <p>${escapeHtml(guide.subheadline)}</p>
      <p>${escapeHtml(guide.overviewParagraphs?.[0] || guide.subheadline)}</p>
      ${
        liveProjects.length > 0
          ? `<h2>Verified Projects in ${escapeHtml(guide.locality)}</h2><ul>${liveProjects
              .slice(0, 18)
              .map(
                (p) =>
                  `<li><a href="${escapeHtml(getCanonicalProjectPath(p.id))}">${escapeHtml(p.title)} by ${escapeHtml(p.developer)} — ${escapeHtml(getSanitizedPropertyMetrics(p).priceDisplay)}</a> <img src="${escapeHtml(resolveSeoImageUrl(p, baseUrl))}" alt="${escapeHtml(buildDescriptivePropertyImageAlt(p))}" width="320" height="200" loading="lazy" /></li>`
              )
              .join('')}</ul>`
          : ''
      }
      ${
        guide.faqs.length > 0
          ? `<h2>${escapeHtml(guide.locality)} Real Estate FAQs</h2><dl>${guide.faqs
              .map(
                (faq) =>
                  `<dt><strong>${escapeHtml(faq.question)}</strong></dt><dd>${escapeHtml(faq.answer)}</dd>`
              )
              .join('')}</dl>`
          : ''
      }
      ${
        guide.nearbySlugs.length > 0
          ? `<nav aria-label="Nearby Locality Guides"><h2>Nearby Neighborhood Guides</h2><ul>${guide.nearbySlugs
              .map(
                (slug) =>
                  `<li><a href="${escapeHtml(getCanonicalLocalityPath(slug))}">${escapeHtml(slug.replace(/-/g, ' '))}</a></li>`
              )
              .join('')}</ul></nav>`
          : ''
      }
    </article>
  `);
}

function renderSsrTaxonomySnapshot(params: {
  hub: ResolvedTaxonomyHub;
  baseUrl: string;
}): string {
  const { hub, baseUrl } = params;
  const projects = hub.kind === 'developer' ? hub.developer.projects : hub.projects;
  const heading =
    hub.kind === 'city'
      ? `Real Estate & Verified Projects in ${hub.cityName}`
      : hub.kind === 'category'
        ? hub.cityName
          ? `${hub.category.label} in ${hub.cityName}`
          : hub.category.headline
        : `${hub.developer.name} — Projects & Floor Plans`;

  return buildSsrShellHtml(`
    <nav aria-label="Breadcrumb">
      <ol style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0 0 12px 0;font-size:13px">
        <li><a href="/">Home</a> /</li>
        ${
          hub.kind === 'category' && hub.cityName && hub.citySlug
            ? `<li><a href="${escapeHtml(getCanonicalCityPath(hub.citySlug))}">${escapeHtml(hub.cityName)}</a> /</li>`
            : ''
        }
        <li><span>${escapeHtml(heading)}</span></li>
      </ol>
    </nav>
    <article>
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(hub.seoDescription)}</p>
      <ul>
        ${projects
          .slice(0, 24)
          .map(
            (p) =>
              `<li><a href="${escapeHtml(getCanonicalProjectPath(p.id))}">${escapeHtml(p.title)} in ${escapeHtml(p.locality)}, ${escapeHtml(p.city)} — ${escapeHtml(getSanitizedPropertyMetrics(p).priceDisplay)}</a> <img src="${escapeHtml(resolveSeoImageUrl(p, baseUrl))}" alt="${escapeHtml(buildDescriptivePropertyImageAlt(p))}" width="320" height="200" loading="lazy" /></li>`
          )
          .join('')}
      </ul>
    </article>
  `);
}

function renderSsrHomeSnapshot(params: {
  projects: PropertyRecord[];
  baseUrl: string;
  sectionTitle?: string;
  sectionDescription?: string;
}): string {
  const { projects, baseUrl, sectionTitle, sectionDescription } = params;
  const citySummaries = extractCitySummaries(projects);
  const guides = getAllDiscoverableLocalityGuides(projects).slice(0, 12);

  return buildSsrShellHtml(`
    <header>
      <h1>${escapeHtml(sectionTitle || DEFAULT_SEO_TITLE)}</h1>
      <p>${escapeHtml(sectionDescription || DEFAULT_SEO_DESCRIPTION)}</p>
    </header>
    <section>
      <h2>Explore Cities &amp; Property Categories</h2>
      <ul>
        ${citySummaries
          .map(
            (c) =>
              `<li><a href="${escapeHtml(getCanonicalCityPath(c.slug))}">Projects in ${escapeHtml(c.name)} (${c.projectCount})</a></li>`
          )
          .join('')}
        ${PROPERTY_CATEGORIES.map(
          (cat) =>
            `<li><a href="${escapeHtml(getCanonicalCategoryPath(cat.slug))}">${escapeHtml(cat.label)}</a></li>`
        ).join('')}
      </ul>
    </section>
    ${
      guides.length > 0
        ? `<section><h2>Featured Locality Guides</h2><ul>${guides
            .map(
              ({ guide }) =>
                `<li><a href="${escapeHtml(getCanonicalLocalityPath(guide.slug))}">${escapeHtml(guide.targetKeyword)} (${escapeHtml(guide.city)})</a></li>`
            )
            .join('')}</ul></section>`
        : ''
    }
    ${
      projects.length > 0
        ? `<section><h2>Verified Luxury Developments</h2><ul>${projects
            .slice(0, 24)
            .map(
              (p) =>
                `<li><a href="${escapeHtml(getCanonicalProjectPath(p.id))}">${escapeHtml(p.title)} by ${escapeHtml(p.developer)} in ${escapeHtml(p.locality)}, ${escapeHtml(p.city)} — ${escapeHtml(getSanitizedPropertyMetrics(p).priceDisplay)}</a> <img src="${escapeHtml(resolveSeoImageUrl(p, baseUrl))}" alt="${escapeHtml(buildDescriptivePropertyImageAlt(p))}" width="320" height="200" loading="lazy" /></li>`
            )
            .join('')}</ul></section>`
        : ''
    }
    <section>
      <h2><a href="${escapeHtml(getCanonicalInsightsPath())}">Hyderabad Buyer Research, Cost Sheets &amp; Corridor Guides</a></h2>
      <ul>
        ${EDITORIAL_ARTICLES.map(
          (art) =>
            `<li><a href="${escapeHtml(getCanonicalArticlePath(art.slug))}">${escapeHtml(art.pillarLabel)}: ${escapeHtml(art.title)}</a></li>`
        ).join('')}
      </ul>
    </section>
  `);
}

function renderSsrInsightsHubSnapshot(): string {
  return buildSsrShellHtml(`
    <nav aria-label="Breadcrumb">
      <ol style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0 0 12px 0;font-size:13px">
        <li><a href="/">Home</a> /</li>
        <li><span>Insights &amp; Guides</span></li>
      </ol>
    </nav>
    <header>
      <h1>${escapeHtml(SECTION_SEO_OVERRIDES.insights.title)}</h1>
      <p>${escapeHtml(SECTION_SEO_OVERRIDES.insights.description)}</p>
    </header>
    <section>
      <h2>Editorial Content Pillars</h2>
      <ul>
        ${CONTENT_PILLARS.map(
          (pillar) =>
            `<li><strong>${escapeHtml(pillar.label)}</strong>: ${escapeHtml(pillar.description)}</li>`
        ).join('')}
      </ul>
    </section>
    <section>
      <h2>Published Research &amp; Buyer Handbooks</h2>
      <ul>
        ${EDITORIAL_ARTICLES.map(
          (art) =>
            `<li><a href="${escapeHtml(getCanonicalArticlePath(art.slug))}">${escapeHtml(art.title)}</a> — ${escapeHtml(art.pillarLabel)} · ${art.readTimeMinutes} min read</li>`
        ).join('')}
      </ul>
    </section>
  `);
}

function renderSsrArticleSnapshot(params: {
  article: EditorialArticle;
  imageUrl: string;
}): string {
  const { article, imageUrl } = params;
  const related = getRelatedEditorialArticles(article, 3);
  return buildSsrShellHtml(`
    <nav aria-label="Breadcrumb">
      <ol style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0 0 12px 0;font-size:13px">
        <li><a href="/">Home</a> /</li>
        <li><a href="${escapeHtml(getCanonicalInsightsPath())}">Insights &amp; Guides</a> /</li>
        <li><span>${escapeHtml(article.title)}</span></li>
      </ol>
    </nav>
    <article>
      <p><strong>${escapeHtml(article.pillarLabel)}</strong> · ${escapeHtml(article.city)} · ${article.readTimeMinutes} min read · Updated ${escapeHtml(article.publishedLabel)}</p>
      <h1>${escapeHtml(article.title)}</h1>
      <p>${escapeHtml(article.subtitle)}</p>
      <figure style="margin:16px 0">
        <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(article.coverImageAlt)}" width="1200" height="630" style="max-width:100%;height:auto;border-radius:12px" />
      </figure>
      ${article.sections
        .map(
          (sec) =>
            `<section><h2>${escapeHtml(sec.heading)}</h2>${sec.paragraphs
              .map((p) => `<p>${escapeHtml(p)}</p>`)
              .join('')}${
              sec.bullets && sec.bullets.length > 0
                ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
                : ''
            }</section>`
        )
        .join('')}
      ${
        article.comparisonTable
          ? `<section><h2>${escapeHtml(article.comparisonTable.caption)}</h2><table><thead><tr>${article.comparisonTable.columns
              .map((c) => `<th>${escapeHtml(c)}</th>`)
              .join('')}</tr></thead><tbody>${article.comparisonTable.rows
              .map(
                (r) =>
                  `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
              )
              .join('')}</tbody></table></section>`
          : ''
      }
      ${
        article.faqs.length > 0
          ? `<section><h2>Buyer Questions &amp; Clarifications</h2><dl>${article.faqs
              .map(
                (f) =>
                  `<dt><strong>${escapeHtml(f.question)}</strong></dt><dd>${escapeHtml(f.answer)}</dd>`
              )
              .join('')}</dl></section>`
          : ''
      }
      ${
        related.length > 0
          ? `<nav aria-label="Related Guides"><h2>Related Research</h2><ul>${related
              .map(
                (r) =>
                  `<li><a href="${escapeHtml(getCanonicalArticlePath(r.slug))}">${escapeHtml(r.title)}</a></li>`
              )
              .join('')}</ul></nav>`
          : ''
      }
    </article>
  `);
}

export async function injectSeoIntoHtml(
  html: string,
  req: express.Request
): Promise<string> {
  const baseUrl = resolveRequestBaseUrl(req);
  const rawUrl = req.originalUrl || req.url || '/';
  const [pathnamePart, searchPart = ''] = rawUrl.split('?');
  const searchStr = searchPart ? `?${searchPart}` : '';
  const parsed = parseSeoRoute(pathnamePart, searchStr);
  const hasFilterParams = hasSeoFilterQueryParams(searchStr);

  let title = DEFAULT_SEO_TITLE;
  let description = DEFAULT_SEO_DESCRIPTION;
  let canonicalUrl = `${baseUrl}/`;
  let imageUrl = resolveSeoImageUrl(null, baseUrl);
  let imageAlt = 'Sirinava Estates – Verified Luxury Properties in Hyderabad';
  let ogType = 'website';
  let jsonLd = buildHomeJsonLd(baseUrl);
  let robotsContent = 'index, follow, max-image-preview:large';
  let ssrBodyHtml = '';

  const isCrawler = isCrawlerUserAgent(req);
  let cachedProjects: PropertyRecord[] = [];
  const loadPublishedList = async () => {
    if (cachedProjects.length > 0) return cachedProjects;
    const warm = getCachedPublishedPropertiesIfWarm();
    if (warm) {
      cachedProjects = warm;
      return cachedProjects;
    }
    if (!isCrawler) {
      // Avoid triggering uncached Firestore reads on human page reloads; the client SPA manages paginated cached loading.
      return [];
    }
    try {
      cachedProjects = await getCachedPublishedProperties();
    } catch {
      cachedProjects = [];
    }
    return cachedProjects;
  };

  if (parsed.mode === 'city' && parsed.citySlug) {
    const projects = await loadPublishedList();
    const hub = resolveCityHub(parsed.citySlug, projects);
    if (hub) {
      title = hub.seoTitle;
      description = hub.seoDescription;
      canonicalUrl = `${baseUrl}${getCanonicalTaxonomyPath(hub)}`;
      const coverProp = hub.projects[0] || null;
      imageUrl = resolveSeoImageUrl(coverProp, baseUrl);
      imageAlt = coverProp
        ? buildDescriptivePropertyImageAlt(coverProp)
        : `Verified Real Estate in ${hub.cityName} | Sirinava Estates`;
      jsonLd = buildTaxonomyJsonLd({ hub, canonicalUrl, imageUrl, baseUrl });
      ssrBodyHtml = renderSsrTaxonomySnapshot({ hub, baseUrl });
    } else {
      robotsContent = 'noindex, follow';
      canonicalUrl = `${baseUrl}/`;
    }
  } else if (parsed.mode === 'category' && parsed.typeSlug) {
    const projects = await loadPublishedList();
    const hub = resolveCategoryHub(parsed.typeSlug, projects, parsed.citySlug);
    if (hub) {
      title = hub.seoTitle;
      description = hub.seoDescription;
      canonicalUrl = `${baseUrl}${getCanonicalTaxonomyPath(hub)}`;
      const coverProp = hub.projects[0] || null;
      imageUrl = resolveSeoImageUrl(coverProp, baseUrl);
      imageAlt = coverProp
        ? buildDescriptivePropertyImageAlt(coverProp)
        : `${hub.seoTitle}`;
      jsonLd = buildTaxonomyJsonLd({ hub, canonicalUrl, imageUrl, baseUrl });
      ssrBodyHtml = renderSsrTaxonomySnapshot({ hub, baseUrl });
    } else {
      robotsContent = 'noindex, follow';
      canonicalUrl = `${baseUrl}/`;
    }
  } else if (parsed.mode === 'developer' && parsed.developerSlug) {
    const projects = await loadPublishedList();
    const hub = resolveDeveloperHub(parsed.developerSlug, projects);
    if (hub) {
      title = hub.seoTitle;
      description = hub.seoDescription;
      canonicalUrl = `${baseUrl}${getCanonicalTaxonomyPath(hub)}`;
      const coverProp = hub.developer.projects[0] || null;
      imageUrl = resolveSeoImageUrl(coverProp, baseUrl);
      imageAlt = coverProp
        ? buildDescriptivePropertyImageAlt(coverProp)
        : `${hub.developer.name} Projects | Sirinava Estates`;
      jsonLd = buildTaxonomyJsonLd({ hub, canonicalUrl, imageUrl, baseUrl });
      ssrBodyHtml = renderSsrTaxonomySnapshot({ hub, baseUrl });
    } else {
      robotsContent = 'noindex, follow';
      canonicalUrl = `${baseUrl}/`;
    }
  } else if (parsed.mode === 'article' && parsed.articleSlug) {
    const article = resolveEditorialArticleBySlug(parsed.articleSlug);
    if (article) {
      title = buildArticleSeoTitle(article);
      description = buildArticleSeoDescription(article);
      canonicalUrl = `${baseUrl}${getCanonicalArticlePath(article.slug)}`;
      ogType = 'article';
      imageUrl = resolveArticleSeoImageUrl(article, baseUrl);
      imageAlt = article.coverImageAlt || article.title;
      jsonLd = buildArticleJsonLd({
        article,
        canonicalUrl,
        imageUrl,
        baseUrl,
      });
      ssrBodyHtml = renderSsrArticleSnapshot({ article, imageUrl });
    } else {
      robotsContent = 'noindex, follow';
      canonicalUrl = `${baseUrl}${getCanonicalInsightsPath()}`;
    }
  } else if (parsed.mode === 'locality' && parsed.localitySlug) {
    const projects = await loadPublishedList();
    const guide = resolveLocalityGuide(parsed.localitySlug, projects);
    if (guide) {
      const liveProjects = getProjectsForLocalityGuide(guide, projects);
      title = buildLocalitySeoTitle(guide);
      description = buildLocalitySeoDescription(guide);
      canonicalUrl = `${baseUrl}${getCanonicalLocalityPath(guide.slug)}`;
      ogType = 'article';
      const coverProp = liveProjects[0] || null;
      imageUrl = resolveSeoImageUrl(coverProp, baseUrl);
      imageAlt = coverProp
        ? buildDescriptivePropertyImageAlt(coverProp)
        : `${guide.headline}, ${guide.city}`;
      jsonLd = buildLocalityJsonLd({
        guide,
        liveProjects,
        canonicalUrl,
        imageUrl,
        baseUrl,
      });
      ssrBodyHtml = renderSsrLocalitySnapshot({ guide, liveProjects, baseUrl });
    } else {
      robotsContent = 'noindex, follow';
      canonicalUrl = `${baseUrl}/`;
    }
  } else if (parsed.mode !== 'home' && parsed.propertyId) {
    try {
      const warmProperty = getCachedPublishedPropertyIfWarm(parsed.propertyId);
      const property = warmProperty
        ? warmProperty
        : isCrawler
          ? await getCachedPublishedPropertyById(parsed.propertyId)
          : null;
      if (property) {
        const effectiveMode: 'project' | 'microsite' =
          parsed.mode === 'microsite' && property.microsite?.enabled
            ? 'microsite'
            : 'project';

        title = buildProjectSeoTitle(property, effectiveMode);
        description = buildProjectSeoDescription(property, effectiveMode);
        canonicalUrl =
          effectiveMode === 'microsite'
            ? `${baseUrl}${getCanonicalMicrositePath(property.id)}`
            : `${baseUrl}${getCanonicalProjectPath(property.id)}`;
        imageUrl = resolveSeoImageUrl(property, baseUrl);
        imageAlt = buildDescriptivePropertyImageAlt(property, 'Exterior Elevation');
        jsonLd = buildProjectJsonLd({
          property,
          mode: effectiveMode,
          canonicalUrl,
          imageUrl,
          baseUrl,
          dateModified: toIsoTimestamp(property.updatedAt),
        });
        if (isCrawler) {
          const allPublished = await loadPublishedList();
          ssrBodyHtml = renderSsrProjectSnapshot({
            property,
            mode: effectiveMode,
            imageUrl,
            allPublished,
          });
        }
      } else if (isCrawler) {
        robotsContent = 'noindex, follow';
        canonicalUrl = `${baseUrl}/`;
      } else {
        canonicalUrl =
          parsed.mode === 'microsite'
            ? `${baseUrl}${getCanonicalMicrositePath(parsed.propertyId)}`
            : `${baseUrl}${getCanonicalProjectPath(parsed.propertyId)}`;
      }
    } catch (err) {
      console.warn(
        '[seo] Failed to fetch project metadata for HTML head injection:',
        err instanceof Error ? err.message : String(err)
      );
    }
  } else {
    const sectionMeta = parsed.sectionKey
      ? SECTION_SEO_OVERRIDES[parsed.sectionKey]
      : undefined;
    if (sectionMeta && parsed.sectionKey) {
      title = sectionMeta.title;
      description = sectionMeta.description;
      canonicalUrl = `${baseUrl}/${parsed.sectionKey}`;
      if (parsed.sectionKey === 'admin' || parsed.sectionKey === 'marketing') {
        robotsContent = 'noindex, nofollow';
      } else if (NOINDEX_SECTION_ROUTES.has(parsed.sectionKey) || sectionMeta.noindex) {
        robotsContent = 'noindex, follow';
      }
    }
    if (robotsContent.startsWith('index') && isCrawlerUserAgent(req)) {
      if (parsed.sectionKey === 'insights') {
        ssrBodyHtml = renderSsrInsightsHubSnapshot();
      } else {
        const projects = await loadPublishedList();
        ssrBodyHtml = renderSsrHomeSnapshot({
          projects,
          baseUrl,
          sectionTitle: sectionMeta?.title,
          sectionDescription: sectionMeta?.description,
        });
      }
    }
  }

  // Filter SEO: prevent duplicate parameterized filter URLs from being indexed
  if (hasFilterParams && robotsContent.startsWith('index')) {
    robotsContent = 'noindex, follow';
  }

  let output = html;
  output = replaceOrInsertHeadTag(
    output,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(title)}</title>`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(description)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtml(robotsContent)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(title)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(description)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtml(imageUrl)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:image:secure_url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />`
  );
  output = replaceOrInsertHeadTag(
    output,
    /<script\s+id="sirinava-seo-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="sirinava-seo-jsonld" type="application/ld+json">${safeJsonLdStringify(jsonLd)}</script>`
  );

  const rootBootstrapHtml =
    isCrawlerUserAgent(req) && ssrBodyHtml
      ? ssrBodyHtml
      : renderBrandedAppBootShell();

  if (rootBootstrapHtml) {
    output = output.replace(
      /<div\s+id="root"\s*><\/div>/i,
      () => `<div id="root">${rootBootstrapHtml}</div>`
    );
  }

  return output;
}

export function isHtmlPageRequest(req: express.Request): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const p = req.path || '/';
  if (
    p.startsWith('/api') ||
    p.startsWith('/@') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    p.startsWith('/assets/') ||
    p === '/robots.txt' ||
    p === '/sitemap.xml'
  ) {
    return false;
  }
  const ext = p.split('/').pop() || '';
  if (ext.includes('.')) return false;
  const accept = (req.get('accept') || '').toLowerCase();
  if (!accept) return true;
  return accept.includes('text/html') || accept.includes('*/*');
}

async function sendDescriptiveSeoImage(params: {
  rawCover: string | undefined;
  downloadFilename: string;
  req: express.Request;
  res: express.Response;
}) {
  const { rawCover, downloadFilename, req, res } = params;
  const safeFilename = downloadFilename.replace(/[^a-zA-Z0-9._-]/g, '-');
  const trimmed = (rawCover || '').trim();

  if (trimmed.startsWith('data:image/')) {
    res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
    return sendSafeFeedImage(trimmed, req, res, false);
  }

  // Try resolving local project asset files from disk so crawlers (WhatsApp / Googlebot) receive HTTP 200 bytes directly
  const tryLocalPaths: string[] = [];
  if (trimmed.startsWith('/src/assets/') && !trimmed.includes('..')) {
    tryLocalPaths.push(path.resolve(ROOT_DIR, trimmed.slice(1)));
  } else if (trimmed.startsWith('/assets/') && !trimmed.includes('..')) {
    tryLocalPaths.push(path.resolve(ROOT_DIR, 'public', trimmed.slice(1)));
    tryLocalPaths.push(path.resolve(ROOT_DIR, trimmed.slice(1)));
  }
  tryLocalPaths.push(path.resolve(ROOT_DIR, 'public', DEFAULT_OG_IMAGE_PATH.slice(1)));

  if (!/^https?:\/\//i.test(trimmed)) {
    for (const candidatePath of tryLocalPaths) {
      if (!candidatePath.startsWith(ROOT_DIR)) continue;
      try {
        const buf = await fs.readFile(candidatePath);
        const lower = candidatePath.toLowerCase();
        const mime = lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.send(buf);
      } catch {
        // try next candidate
      }
    }
  }

  return sendSafeFeedImage(trimmed || DEFAULT_OG_IMAGE_PATH, req, res, false);
}

export function registerSeoRoutes(app: express.Express) {
  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolveRequestBaseUrl(req);
    const lines = [
      'User-agent: *',
      'Allow: /',
      'Allow: /cities/',
      'Allow: /areas/',
      'Allow: /types/',
      'Allow: /developers/',
      'Allow: /projects/',
      'Allow: /site/',
      'Allow: /trends',
      'Allow: /insights',
      'Allow: /insights/',
      'Allow: /news',
      'Allow: /api/seo/',
      'Disallow: /api/',
      'Disallow: /admin',
      'Disallow: /marketing',
      'Disallow: /alerts',
      'Disallow: /saved',
      'Disallow: /*?*bhk=',
      'Disallow: /*?*minPrice=',
      'Disallow: /*?*maxPrice=',
      'Disallow: /*?*minArea=',
      'Disallow: /*?*maxArea=',
      'Disallow: /*?*possession=',
      'Disallow: /*?*possessionStatus=',
      'Disallow: /*?*plan=',
      'Disallow: /*?*paymentPlan=',
      'Disallow: /*?*seller=',
      'Disallow: /*?*sellerType=',
      'Disallow: /*?*sort=',
      'Disallow: /*?*sortBy=',
      'Disallow: /*?*q=',
      'Disallow: /*?*query=',
      'Disallow: /*?*filter=',
      'Disallow: /*?*utm_',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ];
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(lines.join('\n'));
  });

  app.get('/sitemap.xml', async (req, res) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      let projects: PropertyRecord[] = [];
      try {
        projects = await getCachedPublishedProperties();
      } catch {
        projects = [];
      }
      const todayIso = new Date().toISOString().split('T')[0];

      const entries: Array<{
        loc: string;
        lastmod: string;
        changefreq: string;
        priority: string;
        image?: { loc: string; title: string; caption: string };
      }> = [
        {
          loc: `${baseUrl}/`,
          lastmod: todayIso,
          changefreq: 'daily',
          priority: '1.0',
        },
        {
          loc: `${baseUrl}/areas`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: '0.9',
        },
        {
          loc: `${baseUrl}/trends`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: '0.75',
        },
        {
          loc: `${baseUrl}/insights`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: '0.85',
        },
        {
          loc: `${baseUrl}/news`,
          lastmod: todayIso,
          changefreq: 'daily',
          priority: '0.75',
        },
      ];

      for (const article of EDITORIAL_ARTICLES) {
        entries.push({
          loc: `${baseUrl}${getCanonicalArticlePath(article.slug)}`,
          lastmod: article.updatedDate || todayIso,
          changefreq: 'monthly',
          priority: '0.85',
          image: {
            loc: resolveArticleSeoImageUrl(article, baseUrl),
            title: article.title,
            caption: article.coverImageAlt,
          },
        });
      }

      const citySummaries = extractCitySummaries(projects);
      for (const city of citySummaries) {
        entries.push({
          loc: `${baseUrl}${getCanonicalCityPath(city.slug)}`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: '0.9',
        });
      }

      for (const cat of PROPERTY_CATEGORIES) {
        entries.push({
          loc: `${baseUrl}${getCanonicalCategoryPath(cat.slug)}`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: '0.85',
        });
        for (const city of citySummaries) {
          entries.push({
            loc: `${baseUrl}${getCanonicalCategoryPath(cat.slug, city.slug)}`,
            lastmod: todayIso,
            changefreq: 'weekly',
            priority: '0.8',
          });
        }
      }

      for (const dev of extractDeveloperSummaries(projects)) {
        entries.push({
          loc: `${baseUrl}${getCanonicalDeveloperPath(dev.slug)}`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: '0.8',
        });
      }

      for (const { guide } of getAllDiscoverableLocalityGuides(projects)) {
        entries.push({
          loc: `${baseUrl}${getCanonicalLocalityPath(guide.slug)}`,
          lastmod: todayIso,
          changefreq: 'weekly',
          priority: guide.isFeaturedSeoGuide ? '0.9' : '0.8',
        });
      }

      for (const prop of projects) {
        const updatedIso = toIsoTimestamp(prop.updatedAt);
        const lastmod = updatedIso ? updatedIso.split('T')[0] : todayIso;
        const propImgUrl = resolveSeoImageUrl(prop, baseUrl);
        const propImgAlt = buildDescriptivePropertyImageAlt(prop, 'Exterior Elevation');
        entries.push({
          loc: `${baseUrl}${getCanonicalProjectPath(prop.id)}`,
          lastmod,
          changefreq: 'weekly',
          priority: '0.9',
          image: {
            loc: propImgUrl,
            title: prop.title,
            caption: propImgAlt,
          },
        });
        if (prop.microsite?.enabled) {
          entries.push({
            loc: `${baseUrl}${getCanonicalMicrositePath(prop.id)}`,
            lastmod,
            changefreq: 'weekly',
            priority: '0.85',
            image: {
              loc: propImgUrl,
              title: `${prop.title} Website`,
              caption: propImgAlt,
            },
          });
        }
      }

      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
        ...entries.map((e) => {
          const imageXml = e.image
            ? `\n    <image:image>\n      <image:loc>${escapeXml(e.image.loc)}</image:loc>\n      <image:title>${escapeXml(e.image.title)}</image:title>\n      <image:caption>${escapeXml(e.image.caption)}</image:caption>\n    </image:image>`
            : '';
          return `  <url>\n    <loc>${escapeXml(e.loc)}</loc>\n    <lastmod>${escapeXml(e.lastmod)}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>${imageXml}\n  </url>`;
        }),
        '</urlset>',
      ].join('\n');

      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.send(xml);
    } catch (err) {
      console.error('[/sitemap.xml] error:', err);
      return res.status(500).type('text/plain').send('Failed to generate sitemap.');
    }
  });

  // Immediate XML sitemap & SSR cache invalidation on publishing/updating/deleting (lazy refresh)
  app.post('/api/seo/revalidate', (req, res) => {
    const propertyId =
      typeof req.body?.propertyId === 'string' && VALID_SEO_ID_RE.test(req.body.propertyId.trim())
        ? req.body.propertyId.trim()
        : undefined;
    invalidateSeoCaches(propertyId);
    return res.json({
      ok: true,
      revalidatedAt: new Date().toISOString(),
    });
  });

  // Descriptive SEO image route (/api/seo/images/:projectId/:descriptive-slug.jpg)
  app.get('/api/seo/images/:projectId/:imageSlug', async (req, res) => {
    const rawId = String(req.params.projectId || '').trim();
    const rawSlug = String(req.params.imageSlug || 'property-elevation.jpg').trim();
    if (!VALID_SEO_ID_RE.test(rawId)) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }
    try {
      const property = await getCachedPublishedPropertyById(rawId);
      if (!property) {
        return res.status(404).json({ error: 'Published project not found.' });
      }
      return sendDescriptiveSeoImage({
        rawCover: property.coverImage,
        downloadFilename: rawSlug,
        req,
        res,
      });
    } catch (err) {
      console.error('[/api/seo/images] error:', err);
      return res.status(500).json({ error: 'Failed to load SEO image.' });
    }
  });

  // Legacy cover alias kept for backwards compatibility
  app.get('/api/seo/projects/:projectId/cover', async (req, res) => {
    const rawId = String(req.params.projectId || '').trim();
    if (!VALID_SEO_ID_RE.test(rawId)) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }
    try {
      const property = await getCachedPublishedPropertyById(rawId);
      if (!property) {
        return res.status(404).json({ error: 'Published project not found.' });
      }
      return sendDescriptiveSeoImage({
        rawCover: property.coverImage,
        downloadFilename: `${rawId}-exterior-elevation.jpg`,
        req,
        res,
      });
    } catch (err) {
      console.error('[/api/seo/projects/:projectId/cover] error:', err);
      return res.status(500).json({ error: 'Failed to load SEO cover image.' });
    }
  });

  // Descriptive SEO cover route for editorial articles (/api/seo/articles/:slug/cover)
  app.get('/api/seo/articles/:slug/cover', async (req, res) => {
    const rawSlug = String(req.params.slug || '').trim();
    const article = resolveEditorialArticleBySlug(rawSlug);
    if (!article) {
      return res.status(404).json({ error: 'Editorial article not found.' });
    }
    return sendDescriptiveSeoImage({
      rawCover: article.coverImage,
      downloadFilename: `${article.slug}.jpg`,
      req,
      res,
    });
  });
}
