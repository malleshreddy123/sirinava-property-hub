import { PropertyRecord, PropertyType } from '../types/property';
import {
  CURATED_LOCALITY_GUIDES,
  findCuratedGuideByLocality,
  getAllDiscoverableLocalityGuides,
  LocalityGuide,
  slugifyLocality,
} from './localityGuides';
import {
  formatCurrencyPerSqFt,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';

export type TaxonomyKind = 'city' | 'category' | 'developer';

export interface PropertyCategoryDefinition {
  slug: string;
  label: string;
  singularLabel: string;
  propertyTypeFilter?: PropertyType;
  possessionFilter?: 'New Launch';
  headline: string;
  seoTitle: string;
  seoDescription: string;
  intro: string;
  highlights: string[];
}

export const PROPERTY_CATEGORIES: PropertyCategoryDefinition[] = [
  {
    slug: 'apartments',
    label: 'Apartments',
    singularLabel: 'Apartment',
    propertyTypeFilter: 'Apartment',
    headline: 'Gated Community & High-Rise Apartments',
    seoTitle: 'Luxury & Gated Apartments in Hyderabad | Sirinava',
    seoDescription:
      'Browse RERA-verified 2, 3 & 4 BHK gated community apartments across Kokapet, Tellapur, Financial District & Kondapur with floor plans and cost sheets.',
    intro:
      'Explore RERA-registered gated apartment developments featuring multi-acre clubhouses, podium greens, and transparent all-inclusive cost sheets.',
    highlights: [
      '2 BHK, 3 BHK & 4 BHK sky-tower configurations across West & North-West corridors',
      'Verified floor-rise pricing, club/corpus fee breakdowns & RERA tower schedules',
      'Direct developer inventory alongside investor & landowner resale options',
    ],
  },
  {
    slug: 'villas',
    label: 'Villas',
    singularLabel: 'Villa',
    propertyTypeFilter: 'Villa',
    headline: 'Gated Luxury Villas & Triplex Estates',
    seoTitle: 'Luxury Villas in Hyderabad & Mokila | Sirinava',
    seoDescription:
      'Explore independent triplex & garden villas in Mokila, Osman Nagar, Tellapur & West Hyderabad. Compare plot sq.yds, built-up areas & RERA approvals.',
    intro:
      'Low-density master-planned villa communities offering private land ownership, backyards, and 4 to 5 BHK architectural floorplates.',
    highlights: [
      '240 to 650+ Sq.Yd. villa plots inside HMDA & RERA gated townships',
      'Independent walls, private terraces, and low community density',
      'Focused clusters across Mokila, Shankarpally belt, Tellapur & Gandipet',
    ],
  },
  {
    slug: 'penthouses',
    label: 'Penthouses',
    singularLabel: 'Penthouse',
    propertyTypeFilter: 'Penthouse',
    headline: 'Sky Villas & Signature Penthouses',
    seoTitle: 'Luxury Penthouses & Sky Villas in Hyderabad | Sirinava',
    seoDescription:
      'Discover panoramic penthouses and duplex sky villas in Kokapet Neopolis & Financial District with private decks and verified RERA floor plans.',
    intro:
      'Signature top-floor duplexes and full-floor sky residences engineered for executive privacy, double-height living rooms, and skyline decks.',
    highlights: [
      '4,500 to 8,000+ sq.ft. expansive residences with private lift foyers',
      'Lakefront & ORR skyline orientations in Neopolis, Kokapet & Financial District',
      'Institutional-grade club privileges and private parking allocations',
    ],
  },
  {
    slug: 'plots',
    label: 'Plots',
    singularLabel: 'Plot',
    propertyTypeFilter: 'Plot',
    headline: 'HMDA & RERA Approved Residential Plots',
    seoTitle: 'HMDA & RERA Approved Residential Plots | Sirinava',
    seoDescription:
      'Compare clear-title residential villa plots across Hyderabad growth corridors with internal road widths, underground utilities & location intelligence.',
    intro:
      'Appreciation-ready plotted layouts with clear link documents, 40-to-100-foot internal blacktop roads, and gated entrance security.',
    highlights: [
      '180 to 600 Sq.Yds. clear-title plots with HMDA/DTCP & RERA layout numbers',
      'Verified internal road widths, overhead/underground cabling & park reserves',
      'Strong long-term land banking along ORR Exits, Tukkuguda & Shankarpally',
    ],
  },
  {
    slug: 'mixed-use',
    label: 'Mixed-Use',
    singularLabel: 'Mixed-Use Development',
    propertyTypeFilter: 'Mixed-Use',
    headline: 'Integrated Live-Work-Shop Mixed-Use Hubs',
    seoTitle: 'Mixed-Use Luxury Developments in Hyderabad | Sirinava',
    seoDescription:
      'Explore integrated residential towers paired with high-street retail and Grade-A workspaces in Financial District, Neopolis & HITEC corridors.',
    intro:
      'Vertical urban destinations combining private residential towers with curated dining, daily retail plazas, and workspace lobbies.',
    highlights: [
      'Walk-to-retail convenience with dedicated residential security zoning',
      'High corporate leasing appeal near Fortune 500 SEZ clusters',
      'Transparent demarcation of residential vs. commercial maintenance',
    ],
  },
  {
    slug: 'new-launch',
    label: 'New Launch Projects',
    singularLabel: 'New Launch Project',
    possessionFilter: 'New Launch',
    headline: 'Newly Launched RERA Developments',
    seoTitle: 'New Launch Residential Projects in Hyderabad | Sirinava',
    seoDescription:
      'Track newly launched RERA-registered apartments, villas & plots across Tellapur, Kokapet, Osman Nagar & Kollur with early-bird price sheets.',
    intro:
      'Freshly registered developer launches offering priority unit selection, construction-linked payment plans, and pre-possession appreciation upside.',
    highlights: [
      'Earliest tower & floor-plate selection before general market absorption',
      'Flexible builder payment schedules (CLP, 20:80, OTP & milestone plans)',
      '100% verified TS-RERA IDs and phased possession timelines',
    ],
  },
];

const CATEGORY_BY_SLUG = new Map<string, PropertyCategoryDefinition>(
  PROPERTY_CATEGORIES.map((c) => [c.slug, c])
);

const CATEGORY_ALIASES: Record<string, string> = {
  apartment: 'apartments',
  flats: 'apartments',
  villa: 'villas',
  penthouse: 'penthouses',
  'sky-villas': 'penthouses',
  plot: 'plots',
  'open-plots': 'plots',
  'mixed-use': 'mixed-use',
  'new-launches': 'new-launch',
  'new-launch-projects': 'new-launch',
};

export function slugifyEntity(raw: string): string {
  return slugifyLocality(raw);
}

export function getCanonicalCityPath(citySlug: string): string {
  return `/${encodeURIComponent(slugifyEntity(citySlug))}/`;
}

export function getCanonicalCategoryPath(
  typeSlug: string,
  citySlug?: string | null
): string {
  const cleanType = slugifyEntity(typeSlug);
  const cleanCity = citySlug ? slugifyEntity(citySlug) : 'hyderabad';
  if (cleanType === 'new-launch' || cleanType === 'new-projects') {
    return `/${cleanCity}/new-projects/`;
  }
  if (cleanType === 'resale') {
    return `/${cleanCity}/resale/`;
  }
  if (cleanType === 'rental' || cleanType === 'rent') {
    return `/${cleanCity}/rent/`;
  }
  return `/${cleanCity}/${encodeURIComponent(cleanType)}/`;
}

export function getCanonicalLocalityPath(localitySlug: string, citySlug = 'hyderabad'): string {
  return `/${encodeURIComponent(slugifyEntity(citySlug))}/${encodeURIComponent(slugifyLocality(localitySlug))}/`;
}

export function getCanonicalDeveloperPath(developerSlug: string): string {
  return `/developers/${encodeURIComponent(slugifyEntity(developerSlug))}/`;
}

export function getCategorySlugForPropertyType(propertyType?: string): string {
  const key = slugifyEntity(propertyType || '');
  if (CATEGORY_BY_SLUG.has(key)) return key;
  if (CATEGORY_ALIASES[key]) return CATEGORY_ALIASES[key];
  return 'apartments';
}

export function findCategoryBySlug(rawSlug: string): PropertyCategoryDefinition | null {
  const clean = slugifyEntity(rawSlug);
  if (!clean) return null;
  if (CATEGORY_BY_SLUG.has(clean)) return CATEGORY_BY_SLUG.get(clean) || null;
  const alias = CATEGORY_ALIASES[clean];
  return alias ? CATEGORY_BY_SLUG.get(alias) || null : null;
}

export interface CityOptionSummary {
  slug: string;
  name: string;
  projectCount: number;
}

export function extractCitySummaries(properties: PropertyRecord[]): CityOptionSummary[] {
  const map = new Map<string, CityOptionSummary>();
  // Always ensure Hyderabad is present as flagship city
  map.set('hyderabad', { slug: 'hyderabad', name: 'Hyderabad', projectCount: 0 });

  for (const prop of properties) {
    const rawCity = (prop.city || '').trim();
    if (!rawCity) continue;
    const lower = rawCity.toLowerCase();
    const canonicalName =
      lower === 'bangalore' || lower === 'bengaluru' ? 'Bengaluru' : rawCity;
    const slug = slugifyEntity(canonicalName);
    const existing = map.get(slug);
    if (existing) {
      existing.projectCount += 1;
    } else {
      map.set(slug, { slug, name: canonicalName, projectCount: 1 });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.projectCount - a.projectCount || a.name.localeCompare(b.name)
  );
}

export interface DeveloperSummary {
  slug: string;
  name: string;
  projects: PropertyRecord[];
  projectCount: number;
  cities: string[];
  localities: string[];
  propertyTypes: string[];
  startingPriceDisplay: string | null;
  avgRateDisplay: string | null;
}

export function extractDeveloperSummaries(properties: PropertyRecord[]): DeveloperSummary[] {
  const groups = new Map<string, { name: string; projects: PropertyRecord[] }>();

  for (const prop of properties) {
    const devName = (prop.developer || '').trim();
    if (!devName) continue;
    const slug = slugifyEntity(devName);
    if (!slug) continue;
    const existing = groups.get(slug);
    if (existing) {
      existing.projects.push(prop);
    } else {
      groups.set(slug, { name: devName, projects: [prop] });
    }
  }

  return Array.from(groups.entries())
    .map(([slug, group]) => {
      const cities = Array.from(
        new Set(group.projects.map((p) => (p.city || '').trim()).filter(Boolean))
      );
      const localities = Array.from(
        new Set(group.projects.map((p) => (p.locality || '').trim()).filter(Boolean))
      );
      const propertyTypes = Array.from(
        new Set(group.projects.map((p) => p.propertyType).filter(Boolean))
      );

      let minPrice = Infinity;
      let rateSum = 0;
      let rateCount = 0;
      const currency = group.projects[0]?.currency || 'INR';

      for (const p of group.projects) {
        const m = getSanitizedPropertyMetrics(p);
        if (m.minPrice > 0 && m.minPrice < minPrice) minPrice = m.minPrice;
        const r = getPropertyRatePerSqFt(p);
        if (r.avgRate > 0) {
          rateSum += r.avgRate;
          rateCount += 1;
        }
      }

      const startingPriceDisplay =
        Number.isFinite(minPrice) && minPrice > 0
          ? `From ₹${(minPrice / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`
          : null;
      const avgRateDisplay =
        rateCount > 0
          ? `Avg ${formatCurrencyPerSqFt(Math.round(rateSum / rateCount), currency)}`
          : null;

      return {
        slug,
        name: group.name,
        projects: group.projects,
        projectCount: group.projects.length,
        cities,
        localities,
        propertyTypes,
        startingPriceDisplay,
        avgRateDisplay,
      };
    })
    .sort((a, b) => b.projectCount - a.projectCount || a.name.localeCompare(b.name));
}

export interface ResolvedCityHub {
  kind: 'city';
  slug: string;
  cityName: string;
  projects: PropertyRecord[];
  localities: Array<{
    slug: string;
    name: string;
    targetKeyword: string;
    projectCount: number;
    guide: LocalityGuide | null;
  }>;
  categories: Array<{
    category: PropertyCategoryDefinition;
    projectCount: number;
  }>;
  developers: DeveloperSummary[];
  newLaunchProjects: PropertyRecord[];
  seoTitle: string;
  seoDescription: string;
}

export interface ResolvedCategoryHub {
  kind: 'category';
  category: PropertyCategoryDefinition;
  citySlug: string | null;
  cityName: string | null;
  projects: PropertyRecord[];
  matchingLocalities: Array<{
    slug: string;
    name: string;
    count: number;
  }>;
  matchingDevelopers: DeveloperSummary[];
  avgRateDisplay: string | null;
  startingPriceDisplay: string | null;
  seoTitle: string;
  seoDescription: string;
}

export interface ResolvedDeveloperHub {
  kind: 'developer';
  developer: DeveloperSummary;
  matchingCategories: Array<{
    category: PropertyCategoryDefinition;
    count: number;
  }>;
  matchingLocalities: Array<{
    slug: string;
    name: string;
    count: number;
  }>;
  seoTitle: string;
  seoDescription: string;
}

export type ResolvedTaxonomyHub =
  | ResolvedCityHub
  | ResolvedCategoryHub
  | ResolvedDeveloperHub;

function cityMatchesSlug(propCity: string | undefined, targetSlug: string): boolean {
  const c = (propCity || '').trim().toLowerCase();
  const normalized = c === 'bangalore' || c === 'bengaluru' ? 'bengaluru' : c;
  return slugifyEntity(normalized) === targetSlug;
}

export function resolveCityHub(
  citySlug: string,
  properties: PropertyRecord[]
): ResolvedCityHub | null {
  const cleanSlug = slugifyEntity(citySlug);
  if (!cleanSlug) return null;

  const cities = extractCitySummaries(properties);
  const cityInfo = cities.find((c) => c.slug === cleanSlug);
  if (!cityInfo) return null;

  const cityProjects = properties.filter((p) => cityMatchesSlug(p.city, cleanSlug));

  // Build localities: start with curated guides in this city, then active DB localities
  const localityMap = new Map<
    string,
    {
      slug: string;
      name: string;
      targetKeyword: string;
      projectCount: number;
      guide: LocalityGuide | null;
    }
  >();

  for (const guide of CURATED_LOCALITY_GUIDES) {
    if (slugifyEntity(guide.city) === cleanSlug) {
      localityMap.set(guide.slug, {
        slug: guide.slug,
        name: guide.locality,
        targetKeyword: guide.targetKeyword,
        projectCount: 0,
        guide,
      });
    }
  }

  for (const p of cityProjects) {
    const rawLoc = (p.locality || '').trim();
    if (!rawLoc) continue;
    const curated = findCuratedGuideByLocality(rawLoc, p.city);
    const locSlug = curated ? curated.slug : slugifyLocality(rawLoc);
    const existing = localityMap.get(locSlug);
    if (existing) {
      existing.projectCount += 1;
    } else {
      localityMap.set(locSlug, {
        slug: locSlug,
        name: rawLoc,
        targetKeyword: `Projects in ${rawLoc}`,
        projectCount: 1,
        guide: null,
      });
    }
  }

  const categories = PROPERTY_CATEGORIES.map((category) => ({
    category,
    projectCount: cityProjects.filter((p) => {
      if (category.propertyTypeFilter) return p.propertyType === category.propertyTypeFilter;
      if (category.possessionFilter) return p.possessionStatus === category.possessionFilter;
      return false;
    }).length,
  }));

  const developers = extractDeveloperSummaries(cityProjects);
  const newLaunchProjects = cityProjects.filter(
    (p) => p.possessionStatus === 'New Launch'
  );

  return {
    kind: 'city',
    slug: cleanSlug,
    cityName: cityInfo.name,
    projects: cityProjects,
    localities: Array.from(localityMap.values()).sort(
      (a, b) => b.projectCount - a.projectCount || a.name.localeCompare(b.name)
    ),
    categories,
    developers,
    newLaunchProjects,
    seoTitle: `Real Estate in ${cityInfo.name} – Projects & Guides | Sirinava`,
    seoDescription: `Explore verified properties in ${cityInfo.name} by locality, property type, and trusted developers. Compare RERA projects, floor plans & pricing.`,
  };
}

export function resolveCategoryHub(
  typeSlug: string,
  properties: PropertyRecord[],
  citySlug?: string | null
): ResolvedCategoryHub | null {
  const category = findCategoryBySlug(typeSlug);
  if (!category) return null;

  const cleanCitySlug = citySlug ? slugifyEntity(citySlug) : null;
  const cityInfo = cleanCitySlug
    ? extractCitySummaries(properties).find((c) => c.slug === cleanCitySlug) || null
    : null;

  if (cleanCitySlug && !cityInfo) {
    return null;
  }

  const matched = properties.filter((p) => {
    if (cleanCitySlug && !cityMatchesSlug(p.city, cleanCitySlug)) return false;
    if (category.propertyTypeFilter) return p.propertyType === category.propertyTypeFilter;
    if (category.possessionFilter) return p.possessionStatus === category.possessionFilter;
    return false;
  });

  const locMap = new Map<string, { slug: string; name: string; count: number }>();
  for (const p of matched) {
    const loc = (p.locality || '').trim();
    if (!loc) continue;
    const curated = findCuratedGuideByLocality(loc, p.city);
    const slug = curated ? curated.slug : slugifyLocality(loc);
    const name = curated ? curated.locality : loc;
    const prev = locMap.get(slug);
    if (prev) prev.count += 1;
    else locMap.set(slug, { slug, name, count: 1 });
  }

  let minPrice = Infinity;
  let rateSum = 0;
  let rateCount = 0;
  const currency = matched[0]?.currency || 'INR';
  for (const p of matched) {
    const m = getSanitizedPropertyMetrics(p);
    if (m.minPrice > 0 && m.minPrice < minPrice) minPrice = m.minPrice;
    const r = getPropertyRatePerSqFt(p);
    if (r.avgRate > 0) {
      rateSum += r.avgRate;
      rateCount += 1;
    }
  }

  const cityLabel = cityInfo ? cityInfo.name : null;
  const seoTitle = cityLabel
    ? `${category.label} in ${cityLabel} – Verified Projects | Sirinava`
    : category.seoTitle;
  const seoDescription = cityLabel
    ? `Browse verified ${category.label.toLowerCase()} in ${cityLabel}. Compare RERA projects, floor plans, pricing benchmarks, developers, and neighborhoods.`
    : category.seoDescription;

  return {
    kind: 'category',
    category,
    citySlug: cityInfo?.slug || null,
    cityName: cityLabel,
    projects: matched,
    matchingLocalities: Array.from(locMap.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name)
    ),
    matchingDevelopers: extractDeveloperSummaries(matched),
    avgRateDisplay:
      rateCount > 0
        ? `Avg ${formatCurrencyPerSqFt(Math.round(rateSum / rateCount), currency)}`
        : null,
    startingPriceDisplay:
      Number.isFinite(minPrice) && minPrice > 0
        ? `From ₹${(minPrice / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`
        : null,
    seoTitle,
    seoDescription,
  };
}

export function resolveDeveloperHub(
  developerSlug: string,
  properties: PropertyRecord[]
): ResolvedDeveloperHub | null {
  const cleanSlug = slugifyEntity(developerSlug);
  if (!cleanSlug) return null;

  const devs = extractDeveloperSummaries(properties);
  const dev = devs.find((d) => d.slug === cleanSlug);
  if (!dev) return null;

  const catCounts = new Map<string, { category: PropertyCategoryDefinition; count: number }>();
  const locCounts = new Map<string, { slug: string; name: string; count: number }>();

  for (const p of dev.projects) {
    const catSlug = getCategorySlugForPropertyType(p.propertyType);
    const cat = findCategoryBySlug(catSlug);
    if (cat) {
      const prev = catCounts.get(cat.slug);
      if (prev) prev.count += 1;
      else catCounts.set(cat.slug, { category: cat, count: 1 });
    }
    const loc = (p.locality || '').trim();
    if (loc) {
      const curated = findCuratedGuideByLocality(loc, p.city);
      const slug = curated ? curated.slug : slugifyLocality(loc);
      const name = curated ? curated.locality : loc;
      const prevLoc = locCounts.get(slug);
      if (prevLoc) prevLoc.count += 1;
      else locCounts.set(slug, { slug, name, count: 1 });
    }
  }

  return {
    kind: 'developer',
    developer: dev,
    matchingCategories: Array.from(catCounts.values()),
    matchingLocalities: Array.from(locCounts.values()),
    seoTitle: `${dev.name} Projects & Price Sheets | Sirinava`,
    seoDescription: `Explore ${dev.projectCount} RERA-verified residential ${dev.projectCount === 1 ? 'project' : 'projects'} by ${dev.name} across ${dev.localities.slice(0, 3).join(', ') || dev.cities[0] || 'Hyderabad'}. View floor plans and live units.`,
  };
}

export interface PortalDirectoryLinks {
  cities: CityOptionSummary[];
  localities: Array<{ slug: string; name: string; city: string; projectCount: number }>;
  categories: Array<{ slug: string; label: string; projectCount: number }>;
  developers: DeveloperSummary[];
  newLaunches: PropertyRecord[];
}

export function buildPortalDirectoryLinks(
  properties: PropertyRecord[]
): PortalDirectoryLinks {
  const cities = extractCitySummaries(properties);

  const localities = getAllDiscoverableLocalityGuides(properties)
    .map(({ guide, liveProjects }) => ({
      slug: guide.slug,
      name: guide.locality,
      city: guide.city,
      projectCount: liveProjects.length,
    }))
    .slice(0, 12);

  const categories = PROPERTY_CATEGORIES.map((c) => ({
    slug: c.slug,
    label: c.label,
    projectCount: properties.filter((p) => {
      if (c.propertyTypeFilter) return p.propertyType === c.propertyTypeFilter;
      if (c.possessionFilter) return p.possessionStatus === c.possessionFilter;
      return false;
    }).length,
  }));

  const developers = extractDeveloperSummaries(properties).slice(0, 10);

  const newLaunches = properties
    .filter((p) => p.possessionStatus === 'New Launch')
    .slice(0, 6);

  return {
    cities,
    localities,
    categories,
    developers,
    newLaunches:
      newLaunches.length > 0 ? newLaunches : properties.slice(0, 4),
  };
}

export function getProjectDiscoveryTaxonomyLinks(property: PropertyRecord): {
  cityPath: string;
  cityLabel: string;
  localityPath: string | null;
  localityLabel: string;
  categoryPath: string;
  categoryLabel: string;
  developerPath: string | null;
  developerLabel: string;
} {
  const cityLabel = (property.city || 'Hyderabad').trim();
  const citySlug = slugifyEntity(
    cityLabel.toLowerCase() === 'bangalore' ? 'Bengaluru' : cityLabel
  );
  const cityPath = getCanonicalCityPath(citySlug);

  const rawLocality = (property.locality || '').trim();
  const curatedLocality = rawLocality
    ? findCuratedGuideByLocality(rawLocality, cityLabel)
    : null;
  const localitySlug = curatedLocality
    ? curatedLocality.slug
    : slugifyLocality(rawLocality);
  const localityLabel = curatedLocality?.locality || rawLocality || cityLabel;
  const localityPath = localitySlug ? getCanonicalLocalityPath(localitySlug) : null;

  const catSlug = getCategorySlugForPropertyType(property.propertyType);
  const catDef = findCategoryBySlug(catSlug);
  const categoryPath = getCanonicalCategoryPath(catSlug, citySlug);
  const categoryLabel = `${catDef?.label || 'Apartments'} in ${cityLabel}`;

  const devName = (property.developer || '').trim();
  const developerSlug = devName ? slugifyEntity(devName) : '';
  const developerPath = developerSlug ? getCanonicalDeveloperPath(developerSlug) : null;

  return {
    cityPath,
    cityLabel,
    localityPath,
    localityLabel,
    categoryPath,
    categoryLabel,
    developerPath,
    developerLabel: devName,
  };
}
