import {
  downloadDriveFileAsBrowserFile,
  DriveFileEntry,
  isExplicitElevationPath,
  isImageDriveEntry,
  isPdfDriveEntry,
  ScannedDriveProject,
} from '../services/googleDriveService';
import {
  FlatConfig,
  MediaCategory,
  ParsedPropertyPayload,
  PaymentPlanOption,
  PropertyMediaItem,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UnitSellerCategory,
} from '../types/property';
import { parseApiJsonResponse } from './apiResponse';
import {
  compressImageFile,
  cropFloorPlanRegion,
  ExtractedPageImage,
  extractNeatMasterElevationImage,
  isMeaningfulSubRegionCrop,
  prepareBrochureDocument,
  prepareCostSheetDocument,
  PreparedDocument,
} from './documentProcessor';
import {
  cropDetectedFloorPlanPanels,
  matchDetectedPanelToFlatConfig,
  resolveExactFloorPlanForConfig,
  splitFloorPlanImageWithApi,
} from './floorPlanGrouping';
import {
  detectMasterLayoutHotspotsWithApi,
  mergeDetectedHotspotsIntoTowers,
} from './masterLayoutHotspots';
import {
  buildPersistableExtractedUnits,
  parseUnitsFromSheetCsv,
} from './sheetUnitParser';
import {
  buildCleanMediaTitle,
  normalizeSectionType,
  resolvePersistedSectionTag,
} from './brochureSections';
import { formatCompactUnitPrice } from './unitInventory';
import {
  isCorruptedPriceDisplay,
  isPlausibleUnitPrice,
} from './propertyMetrics';

export interface DriveMediaAsset {
  id: string;
  category: MediaCategory;
  title: string;
  flatConfigLabel: string;
  floorLevel: string;
  imageUrl: string;
  sourceName: string;
  isExplicitElevation?: boolean;
}

export interface PreparedDriveProjectBundle {
  brochureDoc: PreparedDocument | null;
  costSheetDoc: PreparedDocument | null;
  landlordUnitsDoc: PreparedDocument | null;
  extraCostSheetDocs: PreparedDocument[];
  extraInventoryDocs: PreparedDocument[];
  landlordUnitsText: string;
  landlordUnitsFileNames: string[];
  driveMediaAssets: DriveMediaAsset[];
  extraNotes: string;
  assetManifest: string[];
  brochureFileName: string;
  costSheetFileName: string;
}

const MAX_API_INLINE_PAGE_IMAGES = 22;
const MAX_API_JSON_CHARS = 12_000_000;
const MAX_COMBINED_API_JSON_CHARS = 17_500_000;

function stripExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function inferFloorLevelFromName(name: string): string {
  const lower = name.toLowerCase();
  if (/\bground\b|\bgf\b/.test(lower)) return 'Ground Floor';
  if (/\bfirst\b|\b1st\b|\bff\b/.test(lower)) return 'First Floor';
  if (/\bsecond\b|\b2nd\b|\bsf\b/.test(lower)) return 'Second Floor';
  return '';
}

function trimPayloadForServer(
  doc: PreparedDocument | null,
  maxChars = MAX_API_JSON_CHARS,
  maxPages = MAX_API_INLINE_PAGE_IMAGES
) {
  if (!doc) return undefined;
  let pageImages = doc.base64 ? undefined : doc.pageImages;
  if (pageImages && pageImages.length > 0) {
    const trimmed: ExtractedPageImage[] = [];
    let totalChars = 0;
    for (const pg of pageImages.slice(0, maxPages)) {
      if (totalChars + pg.dataUrl.length > maxChars) break;
      trimmed.push(pg);
      totalChars += pg.dataUrl.length;
    }
    pageImages = trimmed;
  }
  const trimmedText = doc.textContent?.slice(0, 120000);
  const base64 =
    doc.base64 && doc.base64.length <= maxChars ? doc.base64 : undefined;
  return {
    name: doc.name,
    mimeType: doc.mimeType,
    base64,
    textContent: trimmedText,
    pageCount: doc.pageCount,
    pageImages,
  };
}

function buildBoundedServerDocs(bundle: PreparedDriveProjectBundle) {
  const hasMultipleVisualDocs =
    [bundle.brochureDoc, bundle.costSheetDoc, bundle.landlordUnitsDoc].filter(
      (d) => d && (d.base64 || (d.pageImages && d.pageImages.length > 0))
    ).length > 1;

  const brochureBudget = hasMultipleVisualDocs ? 10_500_000 : MAX_API_JSON_CHARS;
  const sheetBudget = 3_500_000;

  let brochure = trimPayloadForServer(
    bundle.brochureDoc,
    brochureBudget,
    hasMultipleVisualDocs ? 18 : MAX_API_INLINE_PAGE_IMAGES
  );
  let costSheet = trimPayloadForServer(bundle.costSheetDoc, sheetBudget, 6);
  let landlordUnits = trimPayloadForServer(bundle.landlordUnitsDoc, sheetBudget, 6);

  const approxChars = () =>
    JSON.stringify({ brochure, costSheet, landlordUnits }).length;

  // If combined payload still approaches proxy ceiling, drop redundant binary payloads on text-rich sheets first
  if (approxChars() > MAX_COMBINED_API_JSON_CHARS) {
    if (costSheet?.textContent && costSheet.textContent.length >= 400) {
      costSheet = { ...costSheet, base64: undefined, pageImages: undefined };
    }
    if (
      approxChars() > MAX_COMBINED_API_JSON_CHARS &&
      landlordUnits?.textContent &&
      landlordUnits.textContent.length >= 400
    ) {
      landlordUnits = { ...landlordUnits, base64: undefined, pageImages: undefined };
    }
    if (
      approxChars() > MAX_COMBINED_API_JSON_CHARS &&
      brochure?.pageImages &&
      brochure.pageImages.length > 8
    ) {
      brochure = trimPayloadForServer(bundle.brochureDoc, 8_500_000, 12);
    }
  }

  const extraCostSheetDocs = bundle.extraCostSheetDocs
    .map((d) => trimPayloadForServer(d, 2_000_000, 4))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .slice(0, 2);
  const extraInventoryDocs = bundle.extraInventoryDocs
    .map((d) => trimPayloadForServer(d, 2_000_000, 4))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .slice(0, 2);

  return { brochure, costSheet, landlordUnits, extraCostSheetDocs, extraInventoryDocs };
}

export async function prepareDriveProjectBundle(
  project: ScannedDriveProject,
  accessToken: string,
  onProgress?: (stepMessage: string) => void
): Promise<PreparedDriveProjectBundle> {
  const totalUseful =
    project.brochures.length +
    project.costSheets.length +
    project.landlordUnitFiles.length +
    project.floorPlans.length +
    project.layouts.length +
    project.elevations.length;

  if (totalUseful === 0) {
    throw new Error(
      `No supported brochures, cost sheets, landlord unit files, floor plans, or images found in "${project.folderName}".`
    );
  }

  let brochureDoc: PreparedDocument | null = null;
  let costSheetDoc: PreparedDocument | null = null;
  let landlordUnitsDoc: PreparedDocument | null = null;
  const extraCostSheetDocs: PreparedDocument[] = [];
  const extraInventoryDocs: PreparedDocument[] = [];
  const driveMediaAssets: DriveMediaAsset[] = [];
  const extraTextParts: string[] = [];

  // 1. Download & prepare Brochures
  if (project.brochures.length > 0) {
    const primaryBrochure = project.brochures[0];
    onProgress?.(`Downloading brochure (${primaryBrochure.name})...`);
    const file = await downloadDriveFileAsBrowserFile(primaryBrochure, accessToken);
    onProgress?.(`Extracting brochure (${primaryBrochure.name})...`);
    brochureDoc = await prepareBrochureDocument(file);

    for (const extraBrochure of project.brochures.slice(1, 3)) {
      try {
        onProgress?.(`Reading extra brochure (${extraBrochure.name})...`);
        const extraFile = await downloadDriveFileAsBrowserFile(
          extraBrochure,
          accessToken
        );
        const preparedExtra = await prepareBrochureDocument(extraFile);
        if (preparedExtra.textContent) {
          extraTextParts.push(
            `=== Additional Brochure (${extraBrochure.name}) ===\n${preparedExtra.textContent.slice(
              0,
              30000
            )}`
          );
        }
      } catch {
        // Non-fatal if secondary brochure fails
      }
    }
  }

  // 2. Download & prepare Cost Sheets (merge text across multiple sheets and keep secondary PDF/image docs)
  if (project.costSheets.length > 0) {
    const mergedCostTexts: string[] = [];
    let primaryCostSheet: PreparedDocument | null = null;

    for (const csEntry of project.costSheets.slice(0, 4)) {
      try {
        onProgress?.(`Downloading cost sheet (${csEntry.name})...`);
        const csFile = await downloadDriveFileAsBrowserFile(csEntry, accessToken);
        const prepared = await prepareCostSheetDocument(csFile);
        if (!primaryCostSheet) {
          primaryCostSheet = prepared;
        } else if (prepared.base64 || prepared.pageImages.length > 0) {
          extraCostSheetDocs.push(prepared);
        }
        if (prepared.textContent) {
          mergedCostTexts.push(
            `=== Cost Sheet: ${csEntry.relativePath} ===\n${prepared.textContent}`
          );
        }
      } catch (err) {
        if (!primaryCostSheet && project.brochures.length === 0) {
          throw err;
        }
      }
    }

    if (primaryCostSheet) {
      costSheetDoc = {
        ...primaryCostSheet,
        name: project.costSheets.map((c) => c.name).join(', '),
        textContent:
          mergedCostTexts.length > 0
            ? mergedCostTexts.join('\n\n').slice(0, 120000)
            : primaryCostSheet.textContent,
      };
    }
  }

  // 2b. Download & prepare dedicated Landlord / Investor Inventory files separately (NOT part of Cost Sheet)
  if (project.landlordUnitFiles.length > 0) {
    const mergedLandlordTexts: string[] = [];
    let primaryLandlordDoc: PreparedDocument | null = null;

    for (const luEntry of project.landlordUnitFiles.slice(0, 4)) {
      try {
        onProgress?.(`Downloading inventory sheet (${luEntry.name})...`);
        const luFile = await downloadDriveFileAsBrowserFile(luEntry, accessToken);
        const prepared = await prepareCostSheetDocument(luFile);
        if (!primaryLandlordDoc) {
          primaryLandlordDoc = prepared;
        } else if (prepared.base64 || prepared.pageImages.length > 0) {
          extraInventoryDocs.push(prepared);
        }
        if (prepared.textContent) {
          mergedLandlordTexts.push(
            `=== Sheet: ${luEntry.relativePath} ===\n${prepared.textContent}`
          );
        }
      } catch (err) {
        if (
          !primaryLandlordDoc &&
          project.brochures.length === 0 &&
          project.costSheets.length === 0
        ) {
          throw err;
        }
      }
    }

    if (primaryLandlordDoc) {
      landlordUnitsDoc = {
        ...primaryLandlordDoc,
        name: project.landlordUnitFiles.map((c) => c.name).join(', '),
        textContent:
          mergedLandlordTexts.length > 0
            ? mergedLandlordTexts.join('\n\n').slice(0, 120000)
            : primaryLandlordDoc.textContent,
      };
    }
  }

  // 3. Download & prepare dedicated Elevations, Master Layouts & Floor Plans
  const visualQueue: Array<{ entry: DriveFileEntry; category: MediaCategory }> = [
    ...project.elevations.slice(0, 4).map((entry) => ({
      entry,
      category: 'elevation' as const,
    })),
    ...project.layouts.slice(0, 4).map((entry) => ({
      entry,
      category: 'layout' as const,
    })),
    ...project.floorPlans.slice(0, 12).map((entry) => ({
      entry,
      category: 'floor_plan' as const,
    })),
  ];

  for (let i = 0; i < visualQueue.length; i++) {
    const { entry, category } = visualQueue[i];
    try {
      onProgress?.(
        `Downloading ${category.replace('_', ' ')} (${i + 1}/${visualQueue.length})...`
      );
      const file = await downloadDriveFileAsBrowserFile(entry, accessToken);

      if (isImageDriveEntry(entry)) {
        const isFloorPlan = category === 'floor_plan';
        const compressedUrl = await compressImageFile(
          file,
          isFloorPlan ? 2400 : 1800,
          isFloorPlan ? 342000 : 338000,
          isFloorPlan
            ? { preserveOriginalIfUnderBudget: true, minQuality: 0.72, minWidth: 1400 }
            : { preserveOriginalIfUnderBudget: true }
        );
        const rawCleanTitle = stripExtension(entry.name);
        const sectionType = normalizeSectionType(undefined, category, rawCleanTitle);
        const cleanTitle = buildCleanMediaTitle({
          rawTitle: rawCleanTitle,
          sectionType,
          category,
          propertyTitle: project.folderName,
          flatConfigLabel: category === 'floor_plan' ? rawCleanTitle : '',
          floorLevel:
            category === 'floor_plan' ? inferFloorLevelFromName(entry.relativePath) : '',
        });
        const sectionTag = resolvePersistedSectionTag(
          sectionType,
          category,
          category === 'floor_plan' ? inferFloorLevelFromName(entry.relativePath) : ''
        );
        driveMediaAssets.push({
          id: `drive-${entry.id}`,
          category,
          title: cleanTitle,
          flatConfigLabel: category === 'floor_plan' ? rawCleanTitle : '',
          floorLevel: sectionTag,
          imageUrl: compressedUrl,
          sourceName: entry.relativePath,
          isExplicitElevation:
            category === 'elevation' && isExplicitElevationPath(entry.relativePath),
        });
      } else if (isPdfDriveEntry(entry)) {
        const isFloorPlan = category === 'floor_plan';
        const extractedPdf = await prepareBrochureDocument(file, {
          highResAllPages: isFloorPlan,
        });
        if (extractedPdf.textContent) {
          extraTextParts.push(
            `=== ${category.toUpperCase()} PDF (${entry.relativePath}) ===\n${extractedPdf.textContent.slice(
              0,
              25000
            )}`
          );
        }
        const rawCleanTitle = stripExtension(entry.name);
        const sectionType = normalizeSectionType(undefined, category, rawCleanTitle);
        const floorHint =
          category === 'floor_plan' ? inferFloorLevelFromName(entry.relativePath) : '';
        const sectionTag = resolvePersistedSectionTag(sectionType, category, floorHint);
        const pagesToKeep = extractedPdf.pageImages.slice(0, isFloorPlan ? 12 : 8);
        for (const pg of pagesToKeep) {
          const cleanTitle =
            pagesToKeep.length > 1
              ? `${rawCleanTitle || project.folderName} — Sheet ${pg.pageNumber}`
              : buildCleanMediaTitle({
                  rawTitle: rawCleanTitle,
                  sectionType,
                  category,
                  propertyTitle: project.folderName,
                  flatConfigLabel: isFloorPlan ? rawCleanTitle : '',
                  floorLevel: floorHint,
                });
          driveMediaAssets.push({
            id: `drive-${entry.id}-p${pg.pageNumber}`,
            category,
            title: cleanTitle,
            flatConfigLabel: isFloorPlan ? rawCleanTitle : '',
            floorLevel: sectionTag,
            imageUrl: pg.dataUrl,
            sourceName: entry.relativePath,
            isExplicitElevation:
              category === 'elevation' && isExplicitElevationPath(entry.relativePath),
          });
        }
      } else {
        // Text/Doc floor plan notes
        const extractedDoc = await prepareBrochureDocument(file);
        if (extractedDoc.textContent) {
          extraTextParts.push(
            `=== ${category.toUpperCase()} (${entry.relativePath}) ===\n${extractedDoc.textContent.slice(
              0,
              20000
            )}`
          );
        }
      }
    } catch {
      // Continue cleanly if an individual supplementary media file fails
    }
  }

  // 4. Fallback if folder had no brochure document — synthesize visual doc from folder media
  if (!brochureDoc && driveMediaAssets.length > 0) {
    brochureDoc = {
      name: `${project.folderName}_Folder_Assets`,
      mimeType: 'application/pdf',
      formatLabel: 'Drive Folder Assets',
      textContent: extraTextParts.join('\n\n').slice(0, 120000) || undefined,
      pageCount: driveMediaAssets.length,
      pageImages: driveMediaAssets.slice(0, 16).map((asset, idx) => ({
        pageNumber: idx + 1,
        dataUrl: asset.imageUrl,
      })),
    };
  }

  return {
    brochureDoc,
    costSheetDoc,
    landlordUnitsDoc,
    extraCostSheetDocs,
    extraInventoryDocs,
    landlordUnitsText: landlordUnitsDoc?.textContent || '',
    landlordUnitsFileNames: project.landlordUnitFiles.map((c) => c.name),
    driveMediaAssets,
    extraNotes: extraTextParts.join('\n\n').slice(0, 60000),
    assetManifest: project.files.map((f) => `${f.role}: ${f.relativePath}`),
    brochureFileName:
      project.brochures.map((b) => b.name).join(', ') ||
      (driveMediaAssets.length > 0 ? `${project.folderName} Drive Folder` : ''),
    costSheetFileName: project.costSheets.map((c) => c.name).join(', '),
  };
}

export async function parseDriveBundleWithServer(
  bundle: PreparedDriveProjectBundle,
  project: ScannedDriveProject,
  onStatusUpdate?: (stepMessage: string) => void,
  options?: {
    defaultSellerType?: UnitSellerCategory;
    defaultPaymentPlans?: PaymentPlanOption[];
  }
): Promise<ParsedPropertyPayload> {
  const boundedDocs = buildBoundedServerDocs(bundle);
  const requestBody = JSON.stringify({
    brochure: boundedDocs.brochure,
    costSheet: boundedDocs.costSheet,
    landlordUnits: boundedDocs.landlordUnits,
    extraCostSheetDocs: boundedDocs.extraCostSheetDocs,
    extraInventoryDocs: boundedDocs.extraInventoryDocs,
    projectHint: {
      folderName: project.folderName,
      assetManifest: bundle.assetManifest.slice(0, 60),
      extraNotes: bundle.extraNotes,
      ...(bundle.landlordUnitsFileNames.length > 0
        ? { landlordUnitsFileNames: bundle.landlordUnitsFileNames }
        : {}),
      ...(options?.defaultSellerType
        ? { defaultSellerType: options.defaultSellerType }
        : {}),
      ...(options?.defaultPaymentPlans && options.defaultPaymentPlans.length > 0
        ? { defaultPaymentPlans: options.defaultPaymentPlans }
        : {}),
    },
  });

  const retryDelaysMs = [2500, 5000];
  let payload: { data?: ParsedPropertyPayload; error?: string } | null = null;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      const response = await fetch('/api/parse-property', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        credentials: 'same-origin',
        body: requestBody,
      });

      const isRetryableStatus =
        response.status === 503 ||
        response.status === 429 ||
        response.status === 502 ||
        response.status === 504;

      if (isRetryableStatus && attempt < retryDelaysMs.length) {
        const waitMs = retryDelaysMs[attempt];
        onStatusUpdate?.(
          `Model busy (HTTP ${response.status}) — retrying in ${Math.round(waitMs / 1000)}s...`
        );
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }

      payload = await parseApiJsonResponse<{
        data?: ParsedPropertyPayload;
        error?: string;
      }>(response, 'Project synthesis failed.');
      break;
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isRetryableErr =
        msg.includes('503') ||
        msg.includes('high demand') ||
        msg.includes('unavailable') ||
        msg.includes('429') ||
        msg.includes('502') ||
        msg.includes('504') ||
        msg.includes('empty response') ||
        msg.includes('unexpected html page') ||
        msg.includes('malformed server response') ||
        msg.includes('failed to fetch');

      if (isRetryableErr && attempt < retryDelaysMs.length) {
        const waitMs = retryDelaysMs[attempt];
        onStatusUpdate?.(
          `Temporary synthesis interruption — retrying in ${Math.round(waitMs / 1000)}s...`
        );
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      throw err;
    }
  }

  if (!payload) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Project synthesis failed.');
  }

  if (!payload.data) {
    throw new Error(payload.error || 'Project synthesis returned empty data.');
  }

  // Refine map coordinates using Google Maps Geocoding if address/title/city exists
  const parsed = payload.data;
  const fallbackAddress = [parsed.address, parsed.locality, parsed.city]
    .filter(Boolean)
    .join(', ');
  if (fallbackAddress) {
    try {
      const geoResp = await fetch('/api/resolve-maps-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: parsed.googleMapsUrl || '',
          fallbackAddress,
        }),
      });
      if (geoResp.ok) {
        const geoJson = (await geoResp.json()) as {
          data?: { lat: number; lng: number; resolvedUrl?: string };
        };
        if (geoJson.data?.lat && geoJson.data?.lng) {
          parsed.approximateLat = geoJson.data.lat;
          parsed.approximateLng = geoJson.data.lng;
        }
      }
    } catch {
      // Keep Gemini's coordinates if geocoding endpoint skips
    }
  }

  return parsed;
}

function matchFlatConfigForAsset(
  asset: DriveMediaAsset,
  flatConfigs: FlatConfig[]
): FlatConfig | undefined {
  if (flatConfigs.length === 0) return undefined;
  const hay = `${asset.title} ${asset.sourceName}`.toLowerCase();

  let best: FlatConfig | undefined;
  let bestScore = 0;

  for (const cfg of flatConfigs) {
    let score = 0;
    const bhk = (cfg.bhk || '').toLowerCase().trim();
    const label = (cfg.label || '').toLowerCase().trim();
    const facing = (cfg.facing || '').toLowerCase().trim();
    const areaStr = cfg.superBuiltUpSqFt > 0 ? String(cfg.superBuiltUpSqFt) : '';
    const plotStr = cfg.plotSizeSqYards ? String(cfg.plotSizeSqYards) : '';

    if (label && hay.includes(label)) score += 6;
    if (bhk && hay.includes(bhk.replace(/\s+/g, ''))) score += 4;
    if (bhk && hay.includes(bhk)) score += 4;
    if (areaStr && hay.includes(areaStr)) score += 5;
    if (plotStr && hay.includes(plotStr)) score += 5;
    if (facing && hay.includes(facing)) score += 2;

    if (score > bestScore) {
      bestScore = score;
      best = cfg;
    }
  }

  return bestScore >= 3 ? best : undefined;
}

export function mergeDriveAssetsIntoPropertyDraft(
  baseProperty: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>,
  baseMedia: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>,
  driveAssets: DriveMediaAsset[],
  projectFolderName: string
): {
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  media: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>;
} {
  if (driveAssets.length === 0) {
    return {
      property: {
        ...baseProperty,
        title: baseProperty.title || projectFolderName,
      },
      media: baseMedia,
    };
  }

  const matchedDriveAssets = driveAssets.map((asset) => {
    if (asset.category !== 'floor_plan') return asset;
    const matchedCfg = matchFlatConfigForAsset(asset, baseProperty.flatConfigs);
    return matchedCfg
      ? {
          ...asset,
          flatConfigLabel: matchedCfg.label,
        }
      : asset;
  });

  // Order: Dedicated Drive elevations -> layouts -> floor plans -> brochure extracted media
  // Drop placeholder sample media if real Drive media is present
  const realBaseMedia = baseMedia.filter((m) => !m.id.startsWith('sample-'));

  const explicitDriveElevations = matchedDriveAssets.filter(
    (a) => a.category === 'elevation' && a.isExplicitElevation
  );
  const otherDriveElevations = matchedDriveAssets.filter(
    (a) => a.category === 'elevation' && !a.isExplicitElevation
  );
  const orderedDriveLayouts = matchedDriveAssets.filter(
    (a) => a.category === 'layout'
  );
  const orderedDriveFloorPlans = matchedDriveAssets.filter(
    (a) => a.category === 'floor_plan'
  );

  // Prioritize: explicit Drive elevations -> brochure master elevations (already in realBaseMedia) -> remaining Drive elevations -> layouts -> floor plans
  const brochureElevations = realBaseMedia.filter((m) => m.category === 'elevation');
  const brochureOtherMedia = realBaseMedia.filter((m) => m.category !== 'elevation');

  const combined = [
    ...explicitDriveElevations,
    ...brochureElevations,
    ...otherDriveElevations,
    ...orderedDriveLayouts,
    ...orderedDriveFloorPlans,
    ...brochureOtherMedia,
  ];

  // Deduplicate identical imageUrls and cap at 24 items (matches Firestore media save limit)
  const seenUrls = new Set<string>();
  const finalMedia: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }> = [];

  for (const item of combined) {
    if (!item.imageUrl || seenUrls.has(item.imageUrl)) continue;
    seenUrls.add(item.imageUrl);
    finalMedia.push({
      id: item.id,
      category: item.category,
      title: item.title,
      flatConfigLabel: item.flatConfigLabel,
      floorLevel: item.floorLevel,
      imageUrl: item.imageUrl,
    });
    if (finalMedia.length >= 24) break;
  }

  const bestCover =
    finalMedia.find((m) => m.category === 'elevation')?.imageUrl ||
    finalMedia[0]?.imageUrl ||
    baseProperty.coverImage;

  // Fill missing floorPlanUrl entries on flatConfigs from matched Drive floor plans using strict matching
  const patchedFlats = baseProperty.flatConfigs.map((cfg) => {
    if (cfg.floorPlanUrl) return cfg;
    const exactUrl = resolveExactFloorPlanForConfig({
      config: cfg,
      floorPlanMedia: finalMedia,
      propertyType: baseProperty.propertyType,
      totalConfigsCount: baseProperty.flatConfigs.length,
    });
    return exactUrl ? { ...cfg, floorPlanUrl: exactUrl } : cfg;
  });

  return {
    property: {
      ...baseProperty,
      title: baseProperty.title || projectFolderName,
      coverImage: bestCover,
      flatConfigs: patchedFlats,
    },
    media: finalMedia,
  };
}

export async function enrichDraftWithElevationAndUnits(params: {
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  media: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>;
  parsed: ParsedPropertyPayload;
  brochurePageImages?: ExtractedPageImage[];
  costSheetText?: string;
  landlordUnitsText?: string;
  folderName?: string;
  defaultSellerType?: UnitSellerCategory;
  defaultPaymentPlans?: PaymentPlanOption[];
}): Promise<{
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  media: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>;
  extractedUnits: Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>>;
}> {
  const {
    property,
    media,
    parsed,
    brochurePageImages = [],
    costSheetText = '',
    landlordUnitsText = '',
    folderName = '',
    defaultSellerType,
    defaultPaymentPlans = [],
  } = params;

  // 1. Clean every brochure elevation item against multi-panel split collages/gutters
  //    and apply Gemini per-page cropBox when present.
  const pageClassByNumber = new Map<number, (typeof parsed.pageClassification)[number]>();
  (parsed.pageClassification || []).forEach((cls) => {
    if (cls.pageNumber > 0) pageClassByNumber.set(cls.pageNumber, cls);
  });

  let nextMedia = await Promise.all(
    media.map(async (item) => {
      if (item.category !== 'elevation' || !item.imageUrl?.startsWith('data:image/')) {
        return item;
      }
      const pageMatch = item.id.match(/^page-(\d+)$/);
      const pageNum = pageMatch ? Number(pageMatch[1]) : 0;
      const cls = pageNum > 0 ? pageClassByNumber.get(pageNum) : undefined;
      const cleanedUrl = await extractNeatMasterElevationImage(item.imageUrl, {
        cropBox: cls,
        focalPoint: 'center',
        preservePanelAspect: true,
        onlyModifyIfCollageOrMargin: true,
        maxWidth: 1600,
        maxCharLength: 240000,
      });
      return cleanedUrl !== item.imageUrl ? { ...item, imageUrl: cleanedUrl } : item;
    })
  );

  // 2. Extract & fit 16:10 Master Exterior Elevation neatly from brochure (Villa elevation for Villas; Towers elevation for Apartments)
  let nextCover = property.coverImage;

  const masterPageNum = parsed.masterElevation?.pageNumber || 0;
  const masterPageImg =
    masterPageNum > 0
      ? brochurePageImages.find((pg) => pg.pageNumber === masterPageNum)?.dataUrl
      : undefined;

  const isVillaProject = property.propertyType === 'Villa';
  const scoreElevationCandidate = (m: (typeof nextMedia)[number]): number => {
    if (m.category !== 'elevation') return -1000;
    const text = `${m.floorLevel} ${m.title}`.toLowerCase();
    let score = 0;
    if (isVillaProject) {
      if (/villa.*(elevation|exterior|streetscape|cluster|facade)/.test(text)) score += 120;
      if (/villa/.test(text)) score += 30;
    } else {
      if (/(tower.*elevation|all\s*towers|towers.*elevation|master\s*elevation|skyline|aerial|panoramic|full\s*project|overall)/.test(text)) {
        score += 130;
      }
      if (/(tower|towers|facade|exterior\s*elevation|building\s*elevation)/.test(text)) {
        score += 45;
      }
    }
    if (/(elevation|exterior|hero|cover|render)/.test(text)) score += 20;
    if (/(entrance\s*arch|arrival\s*gate|main\s*gate)/.test(text)) score -= 40;
    if (/(clubhouse|club\s*house|pool|gym|amenities)/.test(text)) score -= 50;
    if (/(model\s*flat|interior|living|bedroom|kitchen|floor\s*plan|location\s*map)/.test(text)) {
      score -= 90;
    }
    return score;
  };

  const rankedElevations = nextMedia
    .filter((m) => m.category === 'elevation')
    .map((m, idx) => ({ m, idx, score: scoreElevationCandidate(m) }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const preferredElevationMedia = rankedElevations[0]?.m;

  const fallbackElevationSource =
    masterPageImg || preferredElevationMedia?.imageUrl || nextCover;

  if (fallbackElevationSource && fallbackElevationSource.startsWith('data:image/')) {
    const masterPageCls = masterPageNum > 0 ? pageClassByNumber.get(masterPageNum) : undefined;
    const fittedMaster = await extractNeatMasterElevationImage(fallbackElevationSource, {
      cropBox: masterPageImg ? parsed.masterElevation : masterPageCls,
      focalPoint: parsed.masterElevation?.focalPoint || 'center',
      targetAspect: 16 / 10,
      maxWidth: 1600,
      maxCharLength: 240000,
    });

    if (fittedMaster) {
      nextCover = fittedMaster;
      const defaultMasterTitle = isVillaProject
        ? `${property.title} — Villa Exterior Elevation`
        : `${property.title} — Towers Exterior Elevation`;
      const rawMasterTitle = parsed.masterElevation?.title?.trim() || '';
      const masterTitle =
        rawMasterTitle && !/^(?:brochure\s*)?page\s*\d+/i.test(rawMasterTitle)
          ? rawMasterTitle
          : defaultMasterTitle;
      const sectionLabel = isVillaProject ? 'Villa Elevations' : 'Tower Elevations';
      const hasExistingMaster = nextMedia.some((m) => m.id === 'master-elevation');
      if (!hasExistingMaster) {
        nextMedia = [
          {
            id: 'master-elevation',
            category: 'elevation' as const,
            title: masterTitle,
            flatConfigLabel: '',
            floorLevel: sectionLabel,
            imageUrl: fittedMaster,
          },
          ...nextMedia,
        ].slice(0, 32);
      }
    }
  }

  // 2b. Split & crop individual unit floor plans when Gemini provided per-unit crop bounds
  //     or when multiple flatConfigs share the same unsplit floor-plan page/image.
  let nextFlatConfigs = [...property.flatConfigs];
  const parsedConfigs = Array.isArray(parsed.flatConfigs) ? parsed.flatConfigs : [];
  const replacedMultiUnitSourceUrls = new Set<string>();

  const upsertConfigFloorPlanMedia = (cfg: FlatConfig, imageUrl: string) => {
    const cleanId = `floorplan-${cfg.id.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}`;
    const existingIdx = nextMedia.findIndex(
      (m) =>
        m.id === cleanId ||
        (m.category === 'floor_plan' &&
          m.flatConfigLabel.toLowerCase() === cfg.label.toLowerCase() &&
          (!m.floorLevel || m.floorLevel === 'Ground Floor'))
    );
    const entry = {
      id: cleanId,
      category: 'floor_plan' as const,
      title: `${cfg.label} Floor Plan`,
      flatConfigLabel: cfg.label,
      floorLevel: property.propertyType === 'Villa' ? 'Ground Floor' : '',
      imageUrl,
    };
    if (existingIdx >= 0) {
      nextMedia[existingIdx] = { ...nextMedia[existingIdx], ...entry };
    } else {
      nextMedia.push(entry);
    }
  };

  // Pass A: Direct per-config crop boxes extracted by Gemini during parse-property
  for (let i = 0; i < nextFlatConfigs.length; i++) {
    const cfg = nextFlatConfigs[i];
    const pCfg =
      parsedConfigs.find((pc) => pc.id === cfg.id || pc.label === cfg.label) ||
      parsedConfigs[i];
    if (!pCfg) continue;

    const cropCandidate = {
      yMin: pCfg.floorPlanYMin,
      xMin: pCfg.floorPlanXMin,
      yMax: pCfg.floorPlanYMax,
      xMax: pCfg.floorPlanXMax,
    };
    if (!isMeaningfulSubRegionCrop(cropCandidate)) continue;

    const pageSource =
      pCfg.brochurePageNumber && pCfg.brochurePageNumber > 0
        ? brochurePageImages.find((pg) => pg.pageNumber === pCfg.brochurePageNumber)?.dataUrl
        : undefined;
    const rawSource = pageSource || cfg.floorPlanUrl;
    if (!rawSource || !rawSource.startsWith('data:image/')) continue;

    const croppedUrl = await cropFloorPlanRegion(rawSource, cropCandidate, {
      maxWidth: 1440,
      maxCharLength: 140000,
    });
    if (croppedUrl && croppedUrl !== rawSource) {
      replacedMultiUnitSourceUrls.add(rawSource);
      nextFlatConfigs[i] = {
        ...cfg,
        floorPlanUrl: croppedUrl,
        ...(pCfg.floorPlanGroup && !cfg.floorPlanGroup
          ? { floorPlanGroup: pCfg.floorPlanGroup }
          : {}),
        ...(pCfg.unitSeries && !cfg.unitSeries ? { unitSeries: pCfg.unitSeries } : {}),
      };
      upsertConfigFloorPlanMedia(nextFlatConfigs[i], croppedUrl);
    }
  }

  // Pass B: Detect shared/unsplit multi-unit floor plan sheets across multiple configs
  if (nextFlatConfigs.length > 1) {
    const urlUsageCount = new Map<string, number>();
    for (const cfg of nextFlatConfigs) {
      if (cfg.floorPlanUrl && cfg.floorPlanUrl.startsWith('data:image/')) {
        urlUsageCount.set(cfg.floorPlanUrl, (urlUsageCount.get(cfg.floorPlanUrl) || 0) + 1);
      }
    }

    const sharedUrlsToSplit = Array.from(urlUsageCount.entries())
      .filter(([, count]) => count >= 2)
      .map(([url]) => url)
      .slice(0, 3);

    // Also inspect up to 2 unlinked floor_plan media sheets if many configs still lack individual floorPlanUrls
    const configsMissingPlan = nextFlatConfigs.filter((c) => !c.floorPlanUrl).length;
    if (sharedUrlsToSplit.length === 0 && configsMissingPlan >= 2) {
      for (const m of nextMedia) {
        if (
          m.category === 'floor_plan' &&
          !m.flatConfigLabel &&
          m.imageUrl.startsWith('data:image/')
        ) {
          sharedUrlsToSplit.push(m.imageUrl);
          if (sharedUrlsToSplit.length >= 2) break;
        }
      }
    }

    for (const sharedUrl of sharedUrlsToSplit) {
      try {
        const splitRes = await splitFloorPlanImageWithApi({
          imageUrl: sharedUrl,
          propertyType: property.propertyType,
          existingConfigs: nextFlatConfigs,
        });
        if (splitRes.panels.length <= 1) continue;
        const croppedPanels = await cropDetectedFloorPlanPanels(sharedUrl, splitRes.panels, {
          maxWidth: 1440,
          maxCharLength: 140000,
        });

        const usedCfgIds = new Set<string>();
        let matchedAny = false;
        for (const panel of croppedPanels) {
          const matchedCfg = matchDetectedPanelToFlatConfig(
            panel,
            nextFlatConfigs,
            usedCfgIds
          );
          if (matchedCfg) {
            matchedAny = true;
            usedCfgIds.add(matchedCfg.id);
            const idx = nextFlatConfigs.findIndex((c) => c.id === matchedCfg.id);
            if (idx >= 0) {
              nextFlatConfigs[idx] = {
                ...nextFlatConfigs[idx],
                floorPlanUrl: panel.croppedImageUrl,
                ...(panel.floorPlanGroup && !nextFlatConfigs[idx].floorPlanGroup
                  ? { floorPlanGroup: panel.floorPlanGroup }
                  : {}),
                ...(panel.unitSeries && !nextFlatConfigs[idx].unitSeries
                  ? { unitSeries: panel.unitSeries }
                  : {}),
              };
              upsertConfigFloorPlanMedia(nextFlatConfigs[idx], panel.croppedImageUrl);
            }
          }
        }
        if (matchedAny) {
          replacedMultiUnitSourceUrls.add(sharedUrl);
        }
      } catch {
        // Non-blocking: keep original page image if automatic split endpoint skips
      }
    }
  }

  // Remove superseded unsplit cluster sheets when individual cropped unit plans replaced them
  if (replacedMultiUnitSourceUrls.size > 0) {
    nextMedia = nextMedia.filter(
      (m) =>
        !(
          m.category === 'floor_plan' &&
          !m.id.startsWith('floorplan-') &&
          replacedMultiUnitSourceUrls.has(m.imageUrl)
        )
    );
  }

  // 2c. Detect clickable tower & unit hotspots on primary Master Layout image (non-blocking)
  let nextTowers = [...property.towers];
  const primaryMasterLayoutItem =
    nextMedia.find(
      (m) =>
        m.category === 'layout' &&
        (m.floorLevel === 'Master Site & Layout Plan' ||
          /master\s*plan|site\s*plan|master\s*layout|block\s*plan/i.test(m.title))
    ) ||
    nextMedia.find(
      (m) =>
        m.category === 'layout' &&
        !/location\s*map|location\s*highlights|proximity|connectivity/i.test(
          `${m.floorLevel} ${m.title}`
        )
    );

  if (
    primaryMasterLayoutItem &&
    primaryMasterLayoutItem.imageUrl.startsWith('data:image/') &&
    property.propertyType !== 'Plot' &&
    nextTowers.length > 0
  ) {
    try {
      const detectedLayout = await detectMasterLayoutHotspotsWithApi({
        imageUrl: primaryMasterLayoutItem.imageUrl,
        propertyType: property.propertyType,
        towers: nextTowers,
        existingConfigs: nextFlatConfigs,
      });
      if (detectedLayout.towers.length > 0) {
        nextTowers = mergeDetectedHotspotsIntoTowers({
          towers: nextTowers,
          detection: detectedLayout,
          flatConfigs: nextFlatConfigs,
        });
      }
    } catch {
      // Non-blocking: user/admin can also detect or draw boxes inside the Master Layout viewer
    }
  }

  // 2. Parse Cost Sheet units AND dedicated Landlord / Investor Inventory files
  const sheetSummary = parseUnitsFromSheetCsv({
    sheetText: costSheetText,
    currency: property.currency,
    folderName,
    defaultSellerType,
    defaultPaymentPlans,
  });

  const landlordSheetSummary = landlordUnitsText.trim()
    ? parseUnitsFromSheetCsv({
        sheetText: landlordUnitsText,
        currency: property.currency,
        folderName,
        defaultSellerType: defaultSellerType ?? 'Landlord Unit',
        defaultPaymentPlans,
      })
    : undefined;

  const unitBundle = buildPersistableExtractedUnits({
    property,
    aiUnits: parsed.extractedUnits,
    sheetSummary,
    landlordSheetSummary,
    defaultSellerType,
    defaultPaymentPlans,
  });

  const mergedPlans = sanitizePaymentPlansList(
    [
      ...(property.paymentPlans || []),
      ...(parsed.paymentPlans || []),
      ...unitBundle.aggregatedPaymentPlans,
      ...defaultPaymentPlans,
    ],
    ['Flexible']
  );

  const currency = property.currency || 'INR';
  let nextMinPrice = isPlausibleUnitPrice(property.minPrice, currency)
    ? property.minPrice
    : 0;
  let nextMaxPrice = isPlausibleUnitPrice(property.maxPrice, currency)
    ? property.maxPrice
    : 0;
  let nextPriceDisplay =
    !isCorruptedPriceDisplay(property.priceDisplay, currency) && nextMinPrice > 0
      ? property.priceDisplay
      : '';

  if (isPlausibleUnitPrice(unitBundle.minPrice, currency)) {
    const cleanSheetMax = isPlausibleUnitPrice(unitBundle.maxPrice, currency)
      ? unitBundle.maxPrice
      : unitBundle.minPrice;
    if (nextMinPrice <= 0) {
      nextMinPrice = unitBundle.minPrice;
      nextMaxPrice = cleanSheetMax;
      nextPriceDisplay = unitBundle.priceDisplay || property.priceDisplay;
    } else {
      nextMinPrice = Math.min(nextMinPrice, unitBundle.minPrice);
      nextMaxPrice = Math.max(nextMaxPrice, cleanSheetMax);
      const loText = formatCompactUnitPrice(nextMinPrice, currency);
      const hiText = formatCompactUnitPrice(nextMaxPrice, currency);
      nextPriceDisplay =
        nextMinPrice === nextMaxPrice || loText === hiText
          ? loText
          : `${loText} – ${hiText}`;
    }
  } else if (nextMinPrice > 0 && (!nextPriceDisplay || nextMaxPrice < nextMinPrice)) {
    nextMaxPrice = Math.max(nextMinPrice, nextMaxPrice);
    const loText = formatCompactUnitPrice(nextMinPrice, currency);
    const hiText = formatCompactUnitPrice(nextMaxPrice, currency);
    nextPriceDisplay =
      nextMinPrice === nextMaxPrice || loText === hiText
        ? loText
        : `${loText} – ${hiText}`;
  }

  // Reconcile minAreaSqFt / maxAreaSqFt with verified sheet units & flatConfigs
  const maxAllowedArea = property.propertyType === 'Plot' ? 250_000 : 60_000;
  const sheetAreas = unitBundle.units
    .map((u) => Number(u.areaSqFt))
    .filter((a) => Number.isFinite(a) && a >= 200 && a <= maxAllowedArea);
  const cfgAreas = (property.flatConfigs || [])
    .map((c) => Number(c.superBuiltUpSqFt) || (c.plotSizeSqYards ? c.plotSizeSqYards * 9 : 0))
    .filter((a) => Number.isFinite(a) && a >= 200 && a <= maxAllowedArea);
  const verifiedAreas = sheetAreas.length > 0 ? sheetAreas : cfgAreas;

  let nextMinArea = property.minAreaSqFt;
  let nextMaxArea = property.maxAreaSqFt;
  if (verifiedAreas.length > 0) {
    const vMin = Math.round(Math.min(...verifiedAreas));
    const vMax = Math.round(Math.max(...verifiedAreas));
    if (
      nextMinArea <= 0 ||
      nextMaxArea <= 0 ||
      nextMinArea > nextMaxArea ||
      nextMinArea < vMin * 0.65 ||
      nextMaxArea > vMax * 1.55
    ) {
      nextMinArea = vMin;
      nextMaxArea = vMax;
    } else {
      nextMinArea = Math.min(nextMinArea, vMin);
      nextMaxArea = Math.max(nextMaxArea, vMax);
    }
  }

  return {
    property: {
      ...property,
      coverImage: nextCover,
      towers: nextTowers,
      flatConfigs: nextFlatConfigs,
      paymentPlans: mergedPlans,
      minPrice: nextMinPrice,
      maxPrice: nextMaxPrice,
      priceDisplay: nextPriceDisplay || 'Price on Request',
      minAreaSqFt: nextMinArea,
      maxAreaSqFt: nextMaxArea,
    },
    media: nextMedia.slice(0, 32),
    extractedUnits: unitBundle.units,
  };
}

export function mergeWithExistingPropertyRecord(params: {
  incoming: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  incomingMedia: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>;
  existing: PropertyRecord;
  existingMedia: PropertyMediaItem[];
  hasNewBrochureOrElevation: boolean;
}): {
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  media: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>;
} {
  const { incoming, incomingMedia, existing, existingMedia, hasNewBrochureOrElevation } =
    params;

  const mergedPlans = sanitizePaymentPlansList(
    [...(existing.paymentPlans || []), ...(incoming.paymentPlans || [])],
    ['Flexible']
  );

  const currency = existing.currency || incoming.currency || 'INR';
  const minCandidates = [existing.minPrice, incoming.minPrice].filter((n) =>
    isPlausibleUnitPrice(n, currency)
  );
  const maxCandidates = [existing.maxPrice, incoming.maxPrice].filter((n) =>
    isPlausibleUnitPrice(n, currency)
  );
  const minPrice = minCandidates.length > 0 ? Math.min(...minCandidates) : 0;
  const maxPrice = maxCandidates.length > 0 ? Math.max(...maxCandidates) : minPrice;
  const priceDisplay =
    minPrice > 0
      ? (() => {
          const lo = formatCompactUnitPrice(minPrice, currency);
          const hi = formatCompactUnitPrice(maxPrice, currency);
          return minPrice === maxPrice || lo === hi ? lo : `${lo} – ${hi}`;
        })()
      : existing.priceDisplay || incoming.priceDisplay;

  if (!hasNewBrochureOrElevation) {
    // Sheet-only upload (e.g. Landlord/Investor inventory update): keep existing brochure visual assets intact!
    const preservedMedia = existingMedia.map((m, idx) => ({
      id: m.id || `media-${idx + 1}`,
      category: m.category,
      title: m.title,
      flatConfigLabel: m.flatConfigLabel || '',
      floorLevel: m.floorLevel || '',
      imageUrl: m.imageUrl,
    }));

    return {
      property: {
        ...existing,
        paymentPlans: mergedPlans,
        minPrice,
        maxPrice,
        priceDisplay,
        costSheetFileName: incoming.costSheetFileName || existing.costSheetFileName,
      },
      media: preservedMedia.length > 0 ? preservedMedia : incomingMedia,
    };
  }

  return {
    property: {
      ...incoming,
      id: existing.id,
      paymentPlans: mergedPlans,
      minPrice,
      maxPrice,
      priceDisplay,
      approvedBanks:
        existing.approvedBanks && existing.approvedBanks.length > 0
          ? existing.approvedBanks
          : incoming.approvedBanks,
      categorizedAmenities: incoming.categorizedAmenities || existing.categorizedAmenities,
      specifications:
        incoming.specifications && incoming.specifications.length > 0
          ? incoming.specifications
          : existing.specifications,
      builderAbout: existing.builderAbout || incoming.builderAbout,
      builderExperienceYears:
        existing.builderExperienceYears || incoming.builderExperienceYears,
      builderLocations:
        existing.builderLocations && existing.builderLocations.length > 0
          ? existing.builderLocations
          : incoming.builderLocations,
    },
    media: incomingMedia,
  };
}

export function buildMediaToSaveFromDraft(
  propertyId: string,
  publishStatus: PropertyRecord['publishStatus'],
  media: Array<{
    id: string;
    category: MediaCategory;
    title: string;
    flatConfigLabel: string;
    floorLevel: string;
    imageUrl: string;
  }>
): Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>[] {
  return media.map((m, idx) => ({
    id: m.id,
    propertyId,
    publishStatus,
    category: m.category,
    title: m.title,
    flatConfigLabel: m.flatConfigLabel || undefined,
    floorLevel: m.floorLevel || undefined,
    imageUrl: m.imageUrl,
    sortOrder: idx,
  }));
}
