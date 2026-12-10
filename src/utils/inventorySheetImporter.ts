import {
  ExtractedUnitPayload,
  normalizeSellerType,
  PaymentPlanOption,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UnitSellerCategory,
} from '../types/property';
import { parseApiJsonResponse } from './apiResponse';
import {
  prepareCostSheetDocument,
  PreparedDocument,
} from './documentProcessor';
import { isPlausibleUnitPrice } from './propertyMetrics';
import {
  buildPersistableExtractedUnits,
  ParsedSheetInventorySummary,
  parseUnitsFromSheetCsv,
} from './sheetUnitParser';

export interface ParsedInventorySheetResult {
  units: Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>>;
  detectedPaymentPlans: PaymentPlanOption[];
  detectedSellerTypes: UnitSellerCategory[];
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
  priceNotes: string;
  formatLabel: string;
  fileName: string;
}

interface ServerInventorySheetResponse {
  extractedUnits?: ExtractedUnitPayload[];
  detectedSellerTypes?: string[];
  detectedPaymentPlans?: string[];
  priceNotes?: string;
}

export async function parseStandaloneInventorySheet(params: {
  file: File;
  property: PropertyRecord;
  sellerCategoryHint?: 'auto' | UnitSellerCategory;
  defaultPaymentPlans?: PaymentPlanOption[];
  onProgress?: (message: string) => void;
}): Promise<ParsedInventorySheetResult> {
  const {
    file,
    property,
    sellerCategoryHint = 'auto',
    defaultPaymentPlans = [],
    onProgress,
  } = params;

  onProgress?.(`Reading ${file.name}...`);
  const prepared: PreparedDocument = await prepareCostSheetDocument(file);
  const currency = property.currency || 'INR';
  const explicitSeller =
    sellerCategoryHint !== 'auto' ? sellerCategoryHint : undefined;
  const filenameSeller = normalizeSellerType(file.name) || undefined;

  const isTabularSpreadsheet =
    /\.(xlsx|xls|ods|csv|tsv)$/i.test(file.name) ||
    prepared.mimeType === 'text/csv';

  let csvSummary: ParsedSheetInventorySummary | undefined;
  if (prepared.textContent && prepared.textContent.trim()) {
    const labeledText = prepared.textContent.includes('=== Sheet:')
      ? prepared.textContent
      : `=== Sheet: ${prepared.name} ===\n${prepared.textContent}`;
    csvSummary = parseUnitsFromSheetCsv({
      sheetText: labeledText,
      currency,
      folderName: file.name,
      forcedSellerType: explicitSeller,
      defaultSellerType: explicitSeller || filenameSeller || 'Landlord Unit',
      defaultPaymentPlans,
    });
  }

  const csvUnitsCount = csvSummary?.units.length || 0;
  const csvPricedCount = (csvSummary?.units || []).filter((u) =>
    isPlausibleUnitPrice(Number(u.price), currency)
  ).length;
  const needsAiExtraction =
    !isTabularSpreadsheet ||
    Boolean(prepared.base64) ||
    prepared.pageImages.length > 0 ||
    csvUnitsCount === 0 ||
    csvPricedCount < Math.ceil(csvUnitsCount * 0.5);

  let aiUnits: ExtractedUnitPayload[] = [];
  let aiDetectedPlans: PaymentPlanOption[] = [];
  let priceNotes = '';

  if (needsAiExtraction) {
    onProgress?.(
      isTabularSpreadsheet
        ? 'Interpreting pricing & payment models...'
        : `Extracting inventory, pricing & payment models from ${prepared.formatLabel}...`
    );

    const cappedPageImages = prepared.base64
      ? undefined
      : prepared.pageImages.slice(0, 12);

    const response = await fetch('/api/parse-inventory-sheet', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        file: {
          name: prepared.name,
          mimeType: prepared.mimeType,
          base64: prepared.base64,
          textContent: prepared.textContent?.slice(0, 120000),
          pageCount: prepared.pageCount,
          pageImages: cappedPageImages,
        },
        projectContext: {
          title: property.title,
          propertyType: property.propertyType,
          currency,
          defaultBlock:
            property.towers?.[0]?.name ||
            (property.propertyType === 'Plot'
              ? 'Phase A'
              : property.propertyType === 'Villa'
                ? 'Cluster East'
                : 'Tower A'),
          flatConfigs: (property.flatConfigs || []).slice(0, 20).map((c) => ({
            label: c.label,
            bhk: c.bhk,
            superBuiltUpSqFt: c.superBuiltUpSqFt,
            ...(c.plotSizeSqYards ? { plotSizeSqYards: c.plotSizeSqYards } : {}),
            facing: c.facing,
          })),
        },
        sellerCategoryHint,
        defaultPaymentPlans,
      }),
    });

    const payload = await parseApiJsonResponse<{
      data?: ServerInventorySheetResponse;
      error?: string;
    }>(response, 'Inventory sheet extraction failed.');

    if (!payload.data) {
      throw new Error(payload.error || 'Inventory sheet extraction failed.');
    }

    aiUnits = Array.isArray(payload.data.extractedUnits)
      ? payload.data.extractedUnits
      : [];
    aiDetectedPlans = sanitizePaymentPlansList(payload.data.detectedPaymentPlans);
    priceNotes = (payload.data.priceNotes || '').trim();
  }

  const mergedBundle = buildPersistableExtractedUnits({
    property,
    aiUnits,
    sheetSummary: csvSummary,
    defaultSellerType: explicitSeller || filenameSeller || 'Landlord Unit',
    defaultPaymentPlans:
      defaultPaymentPlans.length > 0 ? defaultPaymentPlans : aiDetectedPlans,
  });

  const finalUnits = explicitSeller
    ? mergedBundle.units.map((u) => ({ ...u, sellerType: explicitSeller }))
    : mergedBundle.units;

  const detectedSellerTypes = Array.from(
    new Set(
      finalUnits
        .map((u) => u.sellerType)
        .filter((s): s is UnitSellerCategory => Boolean(s))
    )
  );

  const detectedPaymentPlans = sanitizePaymentPlansList(
    [
      ...mergedBundle.aggregatedPaymentPlans,
      ...aiDetectedPlans,
      ...finalUnits.flatMap((u) => u.paymentPlans || []),
    ],
    ['Flexible']
  );

  return {
    units: finalUnits,
    detectedPaymentPlans,
    detectedSellerTypes,
    minPrice: mergedBundle.minPrice,
    maxPrice: mergedBundle.maxPrice,
    priceDisplay: mergedBundle.priceDisplay,
    priceNotes,
    formatLabel: prepared.formatLabel,
    fileName: prepared.name,
  };
}
