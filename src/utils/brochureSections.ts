import {
  BrochureSectionType,
  MediaCategory,
  ParsedPageClassification,
  ParsedPropertyPayload,
  PropertyMediaItem,
  PropertyType,
} from '../types/property';

export const BROCHURE_SECTION_LABELS: Record<
  Exclude<BrochureSectionType, 'blank_or_contact'>,
  string
> = {
  entrance_arch: 'Entrance Arch',
  layout_plan: 'Layout Plan',
  tower_elevation: 'Tower Elevations',
  villa_elevation: 'Villa Elevations',
  model_flat_interior: 'Model Flat Interiors',
  clubhouse_amenities: 'Clubhouse & Amenities',
  floor_plan: 'Floor Plans',
  location_map: 'Location Map',
  location_highlights: 'Location Highlights',
  parks_courtyards: 'Parks & Courtyards',
};

const SECTION_TYPE_BY_LABEL = new Map<
  string,
  Exclude<BrochureSectionType, 'blank_or_contact'>
>(
  Object.entries(BROCHURE_SECTION_LABELS).map(([k, v]) => [
    v.toLowerCase(),
    k as Exclude<BrochureSectionType, 'blank_or_contact'>,
  ])
);

const BLANK_OR_CONTACT_REGEX =
  /\b(contact\s*(?:us|details|info|information|numbers?|page)?|thank\s*you|for\s*(?:enquiries|bookings|sales)\s*(?:call|contact)|reach\s*us|corporate\s*office|site\s*address.*phone|toll\s*free|disclaimer|legal\s*notice|terms\s*(?:&|and)\s*conditions|blank\s*page|empty\s*page|back\s*cover|qr\s*code\s*only)\b/i;

const GENERIC_BROCHURE_PAGE_TITLE_REGEX =
  /^(?:brochure\s*)?page\s*\d+(?:\s*of\s*\d+)?$/i;

export function isBlankOrContactTitle(title?: string): boolean {
  const clean = (title || '').trim();
  if (!clean) return false;
  return BLANK_OR_CONTACT_REGEX.test(clean);
}

export function isGenericBrochurePageTitle(title?: string): boolean {
  const clean = (title || '').trim();
  if (!clean) return true;
  return GENERIC_BROCHURE_PAGE_TITLE_REGEX.test(clean);
}

export function normalizeSectionType(
  rawSection?: string,
  category?: string,
  title?: string,
  propertyType?: PropertyType
): BrochureSectionType {
  const raw = (rawSection || '').trim().toLowerCase();
  if (
    raw === 'entrance_arch' ||
    raw === 'layout_plan' ||
    raw === 'tower_elevation' ||
    raw === 'villa_elevation' ||
    raw === 'model_flat_interior' ||
    raw === 'clubhouse_amenities' ||
    raw === 'floor_plan' ||
    raw === 'location_map' ||
    raw === 'location_highlights' ||
    raw === 'parks_courtyards' ||
    raw === 'blank_or_contact'
  ) {
    return raw;
  }

  const hay = `${raw} ${title || ''}`.toLowerCase();
  if (isBlankOrContactTitle(hay)) return 'blank_or_contact';
  if (category === 'floor_plan' || /\b(floor\s*plan|unit\s*plan|typical\s*plan|bhk.*plan|ground\s*floor|first\s*floor|second\s*floor)\b/.test(hay)) {
    return 'floor_plan';
  }
  if (/\b(entrance\s*arch|arrival\s*gate|main\s*gate|entry\s*portal|entry\s*arch)\b/.test(hay)) {
    return 'entrance_arch';
  }
  if (/\b(location\s*map|route\s*map|connectivity\s*map|key\s*plan\s*map)\b/.test(hay)) {
    return 'location_map';
  }
  if (/\b(location\s*highlight|proximity|nearby\s*landmark|connectivity\s*highlight|travel\s*time)\b/.test(hay)) {
    return 'location_highlights';
  }
  if (/\b(park|courtyard|walking\s*track|jogging|play\s*area|children|kids\s*play|tot\s*lot|central\s*green|amphitheatre|garden|landscape|pergola|gazebo)\b/.test(hay)) {
    return 'parks_courtyards';
  }
  if (/\b(clubhouse|club\s*house|banquet|swimming\s*pool|gym|indoor\s*game|spa|amenities|lounge|rooftop)\b/.test(hay)) {
    return 'clubhouse_amenities';
  }
  if (/\b(model\s*flat|sample\s*flat|show\s*flat|interior|living\s*room|dining\s*area|kitchen\s*design|bedroom\s*interior|foyer\s*interior)\b/.test(hay)) {
    return 'model_flat_interior';
  }
  if (/\b(layout\s*plan|master\s*plan|site\s*plan|cluster\s*plan|plot\s*layout|estate\s*plan)\b/.test(hay)) {
    return 'layout_plan';
  }
  if (/\b(villa\s*elevation|villa\s*exterior|villa\s*facade|villa\s*streetscape)\b/.test(hay)) {
    return 'villa_elevation';
  }
  if (/\b(tower\s*elevation|building\s*elevation|exterior\s*elevation|facade|master\s*elevation|aerial\s*view)\b/.test(hay)) {
    return propertyType === 'Villa' ? 'villa_elevation' : 'tower_elevation';
  }

  if (category === 'layout') return 'layout_plan';
  if (category === 'elevation') {
    return propertyType === 'Villa' ? 'villa_elevation' : 'tower_elevation';
  }
  return 'blank_or_contact';
}

export function resolveCategoryForSection(
  sectionType: BrochureSectionType,
  fallbackCategory?: string
): MediaCategory | null {
  switch (sectionType) {
    case 'blank_or_contact':
      return null;
    case 'floor_plan':
      return 'floor_plan';
    case 'layout_plan':
    case 'location_map':
    case 'location_highlights':
    case 'parks_courtyards':
      return 'layout';
    case 'entrance_arch':
    case 'tower_elevation':
    case 'villa_elevation':
    case 'model_flat_interior':
    case 'clubhouse_amenities':
      return 'elevation';
    default:
      if (
        fallbackCategory === 'elevation' ||
        fallbackCategory === 'layout' ||
        fallbackCategory === 'floor_plan'
      ) {
        return fallbackCategory;
      }
      return null;
  }
}

export function shouldSkipBrochurePage(
  cls: ParsedPageClassification | undefined,
  propertyType?: PropertyType
): boolean {
  if (!cls) return false;
  if (cls.includeInGallery === false) return true;
  if (cls.sectionType === 'blank_or_contact') return true;
  if (cls.category === 'other') return true;
  if (isBlankOrContactTitle(cls.title)) return true;
  const normalized = normalizeSectionType(
    cls.sectionType,
    cls.category,
    cls.title,
    propertyType
  );
  return normalized === 'blank_or_contact';
}

export function buildCleanMediaTitle(params: {
  rawTitle?: string;
  sectionType: BrochureSectionType;
  category: MediaCategory;
  propertyTitle?: string;
  flatConfigLabel?: string;
  floorLevel?: string;
}): string {
  const cleaned = (params.rawTitle || '')
    .replace(/\s*\(Page\s*\d+\)\s*/gi, '')
    .trim();

  if (cleaned && !isGenericBrochurePageTitle(cleaned)) {
    return cleaned.slice(0, 120);
  }

  if (params.category === 'floor_plan') {
    const parts = [
      params.flatConfigLabel?.trim(),
      params.floorLevel?.trim(),
      'Floor Plan',
    ].filter(Boolean);
    return parts.join(' — ').slice(0, 120) || 'Architectural Floor Plan';
  }

  const sectionLabel =
    params.sectionType !== 'blank_or_contact'
      ? BROCHURE_SECTION_LABELS[params.sectionType]
      : params.category === 'layout'
        ? 'Master Layout Plan'
        : 'Exterior Elevation';

  const prefix = params.propertyTitle?.trim();
  return (prefix ? `${prefix} — ${sectionLabel}` : sectionLabel).slice(0, 120);
}

/**
 * Persists a clean section label (<= 40 chars) inside `floorLevel` for
 * `elevation` and `layout` items so Firestore rules remain untouched while
 * enabling exact 9-section display grouping.
 */
export function resolvePersistedSectionTag(
  sectionType: BrochureSectionType,
  category: MediaCategory,
  existingFloorLevel?: string
): string {
  if (category === 'floor_plan') {
    return (existingFloorLevel || '').trim().slice(0, 40);
  }
  if (sectionType === 'blank_or_contact') return '';
  return BROCHURE_SECTION_LABELS[sectionType].slice(0, 40);
}

export function classifyDisplaySectionForMedia(
  item: Pick<PropertyMediaItem, 'category' | 'title' | 'floorLevel' | 'flatConfigLabel'>,
  propertyType?: PropertyType
): Exclude<BrochureSectionType, 'blank_or_contact'> {
  if (item.category === 'floor_plan') return 'floor_plan';
  const tag = (item.floorLevel || '').trim().toLowerCase();
  const byTag = SECTION_TYPE_BY_LABEL.get(tag);
  if (byTag) {
    return byTag;
  }
  const normalized = normalizeSectionType(
    undefined,
    item.category,
    item.title,
    propertyType
  );
  if (normalized === 'blank_or_contact') {
    return item.category === 'layout'
      ? 'layout_plan'
      : propertyType === 'Villa'
        ? 'villa_elevation'
        : 'tower_elevation';
  }
  return normalized;
}

export function sanitizeDisplayMediaTitle(
  item: Pick<PropertyMediaItem, 'category' | 'title' | 'floorLevel' | 'flatConfigLabel'>,
  propertyType?: PropertyType
): string {
  const sectionType = classifyDisplaySectionForMedia(item, propertyType);
  return buildCleanMediaTitle({
    rawTitle: item.title,
    sectionType,
    category: item.category,
    flatConfigLabel: item.flatConfigLabel,
    floorLevel: item.category === 'floor_plan' ? item.floorLevel : undefined,
  });
}

export function collectFloorPlanPageNumbers(
  parsed: ParsedPropertyPayload
): number[] {
  const pages = new Set<number>();

  (parsed.pageClassification || []).forEach((cls) => {
    if (
      cls.pageNumber > 0 &&
      (cls.category === 'floor_plan' || cls.sectionType === 'floor_plan')
    ) {
      pages.add(cls.pageNumber);
    }
  });

  (parsed.flatConfigs || []).forEach((cfg) => {
    [
      cfg.brochurePageNumber,
      cfg.groundFloorPageNumber,
      cfg.firstFloorPageNumber,
      cfg.secondFloorPageNumber,
    ].forEach((p) => {
      if (typeof p === 'number' && Number.isFinite(p) && p > 0) {
        pages.add(p);
      }
    });
  });

  return Array.from(pages).sort((a, b) => a - b);
}
