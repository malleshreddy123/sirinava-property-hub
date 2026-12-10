import {
  CostComponentPricingUnit,
  ExtractedUnitPayload,
  extractPaymentPlansFromText,
  normalizeSellerType,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PlanComponentPricingProfile,
  PriceComponentOverride,
  PricingComponentKey,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UnitAvailabilityStatus,
  UnitPricingMatrix,
  UnitSellerCategory,
} from '../types/property';
import { formatCompactUnitPrice } from './unitInventory';
import {
  isPlausibleRatePerSqFt,
  isPlausibleUnitPrice,
} from './propertyMetrics';

const SHEET_COMPONENT_KEYS: PricingComponentKey[] = [
  'floorRise',
  'facing',
  'amenities',
  'carParking',
  'corner',
  'view',
  'clubhouse',
  'infra',
  'gst',
  'registration',
  'corpus',
  'maintenance',
  'legal',
];

function mergePricingProfileLocal(
  base?: PlanComponentPricingProfile,
  overlay?: PlanComponentPricingProfile
): PlanComponentPricingProfile | undefined {
  if (!base && !overlay) return undefined;
  const out: PlanComponentPricingProfile = {
    ...(base || {}),
    ...(overlay || {}),
  };
  for (const key of SHEET_COMPONENT_KEYS) {
    if (overlay?.[key]) out[key] = overlay[key];
    else if (base?.[key]) out[key] = base[key];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function mergeUnitPricingMatrixLocal(
  base?: UnitPricingMatrix,
  overlay?: UnitPricingMatrix
): UnitPricingMatrix | undefined {
  if (!base && !overlay) return undefined;
  const defaultPricing = mergePricingProfileLocal(
    base?.defaultPricing,
    overlay?.defaultPricing
  );
  const byPlan: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> = {};
  let hasByPlan = false;
  for (const plan of PAYMENT_PLAN_OPTIONS) {
    const merged = mergePricingProfileLocal(base?.byPlan?.[plan], overlay?.byPlan?.[plan]);
    if (merged) {
      byPlan[plan] = merged;
      hasByPlan = true;
    }
  }
  if (!defaultPricing && !hasByPlan) return undefined;
  return {
    ...(defaultPricing ? { defaultPricing } : {}),
    ...(hasByPlan ? { byPlan } : {}),
  };
}

function parseComponentCellOverride(
  rawCell: string,
  headerHint: string,
  componentKey: PricingComponentKey,
  currency: string
): PriceComponentOverride | undefined {
  const trimmed = (rawCell || '').trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();

  if (/\b(included|inclusive|bundled|complimentary|free)\b/.test(lower)) {
    return { mode: 'included', note: trimmed.slice(0, 80) };
  }
  if (
    /^(?:-|–|na|n\/?a|nil|none|0|zero)$/i.test(lower) ||
    /\b(not\s*included|excluded|not\s*applicable|exempt|waived)\b/.test(lower)
  ) {
    return { mode: 'excluded', note: trimmed.slice(0, 80) };
  }

  const headerLower = (headerHint || '').toLowerCase();
  const isPctKey = componentKey === 'gst' || componentKey === 'registration';
  const pctMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*%/);
  if (isPctKey && (pctMatch || (trimmed && !isNaN(Number(trimmed)) && Number(trimmed) > 0 && Number(trimmed) <= 25))) {
    const pctVal = pctMatch ? Number(pctMatch[1]) : Number(trimmed);
    if (Number.isFinite(pctVal) && pctVal > 0) {
      return {
        mode: 'charge',
        amount: pctVal,
        unit: 'percent_of_base',
      };
    }
  }

  const explicitlyPerArea =
    /\/\s*(?:sq\.?\s*ft|sft|sq\.?\s*yd)|per\s+(?:sq\.?\s*ft|sft|sq\.?\s*yd)/i.test(
      `${trimmed} ${headerHint}`
    );

  // Use raw number first for small per-sq.ft. charges (e.g. "25" in Floor Rise or "150" in Facing)
  const rawNum = parsePositiveNumber(trimmed);
  const hasLargeSuffix = /\b(l|lac|lacs|lakh|lakhs|cr|crore|crores|k|m|mn)\b/i.test(trimmed);

  let amount = 0;
  let unit: CostComponentPricingUnit = 'fixed';

  if (!hasLargeSuffix && rawNum > 0 && rawNum <= 2500 && (explicitlyPerArea || componentKey === 'floorRise')) {
    amount = rawNum;
    unit = 'per_area';
  } else {
    amount = parseSheetPriceValue(trimmed, headerHint, currency);
    if (explicitlyPerArea || (amount > 0 && amount <= 1500 && !hasLargeSuffix && /\b(sft|sqft|rate)\b/.test(headerLower))) {
      unit = 'per_area';
    }
  }

  if (amount <= 0) return undefined;

  return {
    mode: 'charge',
    amount,
    unit,
    ...(componentKey === 'floorRise' && unit === 'per_area' ? { thresholdFloor: 0 } : {}),
  };
}

export interface ParsedSheetInventorySummary {
  units: ExtractedUnitPayload[];
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
  paymentPlans: PaymentPlanOption[];
  sellerTypes: UnitSellerCategory[];
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parsePositiveNumber(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹$,\s]/g, '').replace(/[^\d.]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function parseSheetPriceValue(
  rawCell: string,
  headerHint = '',
  currency = 'INR'
): number {
  const raw = (rawCell || '').trim();
  if (!raw) return 0;

  const lower = raw.toLowerCase();
  const headerLower = (headerHint || '').toLowerCase();

  // Explicit unit suffix in cell takes precedence
  const crMatch = lower.match(/([\d,.]+)\s*(?:cr|crore|crores)\b/);
  if (crMatch) {
    const n = Number(crMatch[1].replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10_000_000) : 0;
  }

  const lakhMatch = lower.match(/([\d,.]+)\s*(?:lac|lacs|lakh|lakhs|l)\b/);
  if (lakhMatch) {
    const n = Number(lakhMatch[1].replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100_000) : 0;
  }

  const millionMatch = lower.match(/([\d,.]+)\s*(?:m|mn|million)\b/);
  if (millionMatch) {
    const n = Number(millionMatch[1].replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1_000_000) : 0;
  }

  const kMatch = lower.match(/([\d,.]+)\s*k\b/);
  if (kMatch) {
    const n = Number(kMatch[1].replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1_000) : 0;
  }

  const numeric = parsePositiveNumber(raw);
  if (numeric <= 0) return 0;

  if (/\b(in\s*cr|crore|crores|\(cr\))\b/.test(headerLower) && numeric < 500) {
    return Math.round(numeric * 10_000_000);
  }
  if (/\b(in\s*lakh|lakhs|lacs|\(l\)|\(lac\))\b/.test(headerLower) && numeric < 10000) {
    return Math.round(numeric * 100_000);
  }

  // Indian heuristic: bare values like 1.85 in a total price column are in Crores; 30..950 are Lakhs.
  // Never scale up rate/area/floor/fee/tax/s.no columns.
  const isNonTotalHeader =
    /\b(rate|sft|sqft|sqyd|area|size|floor|bhk|year|no|sl|sr|gst|tax|tds|booking|token|maint|corpus|parking|club|percent|%)\b/.test(
      headerLower
    );
  const isPriceHeaderHint =
    /\b(price|cost|amount|value|budget|offer|total|otp|50:50|20:80|10:80:10)\b/.test(
      headerLower
    );
  if (currency === 'INR' && !isNonTotalHeader && (isPriceHeaderHint || !headerLower)) {
    if (numeric > 0 && numeric < 30 && !raw.includes(',')) {
      return Math.round(numeric * 10_000_000);
    }
    if (numeric >= 30 && numeric < 950 && !raw.includes(',')) {
      return Math.round(numeric * 100_000);
    }
  }

  return Math.round(numeric);
}

function normalizeUnitStatus(raw: string): UnitAvailabilityStatus {
  const lower = (raw || '').trim().toLowerCase();
  if (!lower) return 'available';
  if (/\b(sold|booked|allotted|closed|na|not available)\b/.test(lower)) return 'sold';
  if (/\b(reserved|hold|blocked|token)\b/.test(lower)) return 'reserved';
  return 'available';
}

function inferFloorFromUnitNumber(unitNumber: string): number {
  const digitsMatch = unitNumber.match(/(?:^|[-_\s/])(\d{3,4})(?:[a-zA-Z]?)$/);
  if (digitsMatch?.[1]) {
    const num = Number(digitsMatch[1]);
    if (num >= 100) {
      return Math.min(200, Math.floor(num / 100));
    }
  }
  return 0;
}

function formatPriceRangeDisplay(
  minPrice: number,
  maxPrice: number,
  currency = 'INR'
): string {
  if (minPrice <= 0 && maxPrice <= 0) return '';
  const lo = minPrice > 0 ? minPrice : maxPrice;
  const hi = maxPrice >= lo ? maxPrice : lo;
  const minText = formatCompactUnitPrice(lo, currency);
  const maxText = formatCompactUnitPrice(hi, currency);
  if (lo === hi || minText === maxText) return minText;
  return `${minText} – ${maxText}`;
}

interface SectionBlock {
  label: string;
  lines: string[];
}

function splitSheetSections(rawText: string): SectionBlock[] {
  const lines = rawText.split(/\r?\n/);
  const sections: SectionBlock[] = [];
  let currentLabel = '';
  let currentLines: string[] = [];

  for (const line of lines) {
    const headerMatch = line.match(/^===\s*(?:Cost Sheet|Sheet):\s*(.+?)\s*===$/i);
    if (headerMatch) {
      if (currentLines.length > 0) {
        sections.push({ label: currentLabel, lines: currentLines });
      }
      currentLabel = currentLabel && !line.includes('Cost Sheet:')
        ? `${currentLabel.split(' :: ')[0]} :: ${headerMatch[1]}`
        : headerMatch[1];
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    sections.push({ label: currentLabel, lines: currentLines });
  }
  return sections;
}

export function parseUnitsFromSheetCsv(params: {
  sheetText?: string;
  currency?: string;
  folderName?: string;
  defaultSellerType?: UnitSellerCategory;
  forcedSellerType?: UnitSellerCategory;
  defaultPaymentPlans?: PaymentPlanOption[];
}): ParsedSheetInventorySummary {
  const {
    sheetText = '',
    currency = 'INR',
    folderName = '',
    defaultSellerType,
    forcedSellerType,
    defaultPaymentPlans = [],
  } = params;

  if (!sheetText.trim()) {
    return {
      units: [],
      minPrice: 0,
      maxPrice: 0,
      priceDisplay: '',
      paymentPlans: [],
      sellerTypes: [],
    };
  }

  const folderSeller = normalizeSellerType(folderName);
  const folderPlans = extractPaymentPlansFromText(folderName);
  const sections = splitSheetSections(sheetText);

  const extractedUnits: ExtractedUnitPayload[] = [];
  const allDetectedPlans = new Set<PaymentPlanOption>(folderPlans);
  const allSellerTypes = new Set<UnitSellerCategory>();
  const allPrices: number[] = [];

  for (const section of sections) {
    const sectionSeller = normalizeSellerType(section.label);
    const sectionPlans = extractPaymentPlansFromText(section.label);
    sectionPlans.forEach((p) => allDetectedPlans.add(p));

    const parsedRows = section.lines
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => parseCsvLine(l))
      .filter((cells) => cells.some((c) => c.length > 0));

    if (parsedRows.length < 2) continue;

    // Locate table header row within first 15 rows
    let headerIdx = -1;
    let headers: string[] = [];

    for (let r = 0; r < Math.min(15, parsedRows.length); r++) {
      const candidate = parsedRows[r].map((h) => h.toLowerCase().trim());
      const score = candidate.reduce((acc, col) => {
        if (
          /\b(unit|flat|villa|plot|door|house)\b/.test(col) ||
          /\b(tower|block|wing|phase)\b/.test(col) ||
          /\b(price|cost|amount|rate|sft|sqft|area|bhk|payment|plan|seller|landlord|investor|facing)\b/.test(
            col
          )
        ) {
          return acc + 1;
        }
        return acc;
      }, 0);
      if (score >= 2) {
        headerIdx = r;
        headers = parsedRows[r];
        break;
      }
    }

      if (headerIdx === -1) {
      // Fallback for simple "Landlord / Investor Units" lists without multi-column headers
      const fallbackUnitSeller =
        forcedSellerType || sectionSeller || defaultSellerType || folderSeller;
      if (fallbackUnitSeller) {
        const fallbackPlans: PaymentPlanOption[] =
          sectionPlans.length > 0
            ? sectionPlans
            : defaultPaymentPlans.length > 0
              ? defaultPaymentPlans
              : ['Flexible'];
        fallbackPlans.forEach((p) => allDetectedPlans.add(p));

        for (const cells of parsedRows) {
          for (const rawCell of cells) {
            const cell = rawCell.trim();
            if (
              !cell ||
              /^(land[\s_-]*lord|land[\s_-]*owner|investor|sl\.?\s*no|s\.?\s*no|sr\.?\s*no|total|sheet|page)/i.test(
                cell
              )
            ) {
              continue;
            }
            const looksLikeUnit =
              /^(?:[A-Z]{1,4}[-\s/]?)?\d{1,5}[A-Z]?$/i.test(cell) ||
              /^(?:tower|block|villa|plot|flat|unit)[\s#-]*[A-Z0-9-]+$/i.test(cell);
            if (!looksLikeUnit) continue;

            allSellerTypes.add(fallbackUnitSeller);
            extractedUnits.push({
              unitNumber: cell.slice(0, 40),
              blockName: 'Tower A',
              floorNumber: inferFloorFromUnitNumber(cell),
              configLabel: fallbackUnitSeller,
              bhk: '3 BHK',
              areaSqFt: 0,
              facing: 'East',
              price: 0,
              priceFormatted: 'On Request',
              status: 'available',
              sellerType: fallbackUnitSeller,
              paymentPlans: fallbackPlans,
            });
          }
        }
      }
      continue;
    }

    const normHeaders = headers.map((h) => h.toLowerCase().trim());
    const findCol = (regex: RegExp) => normHeaders.findIndex((h) => regex.test(h));

    const NON_UNIT_PRICE_COL_REGEX =
      /\b(booking|token|advance|gst|tax|tds|corpus|maintenance|maint|parking|club\s*house|clubhouse|amenity|amenities|floor\s*rise|plc|facing\s*charge|infra|legal|doc|registration|stamp|s\.?\s*no|sr\.?\s*no|sl\.?\s*no)\b/i;
    const RATE_COL_HINT_REGEX = /\b(rate|per\s*sft|per\s*sq|\/sft|\/sq)\b/i;

    const unitCol = findCol(/\b(unit\s*(?:no|num|number|id)?|flat\s*(?:no|num)?|villa\s*(?:no)?|plot\s*(?:no)?|door\s*no)\b/);
    const blockCol = findCol(/\b(tower|block|wing|phase|cluster|building)\b/);
    const floorCol = findCol(/\b(floor|flr|level)\b/);
    const bhkCol = findCol(/\b(bhk|config|configuration|type|variant|series)\b/);
    const areaSqFtCol = findCol(/\b(sba|super\s*built|built\s*up|saleable|area|sq\.?\s*ft|sqft|sft|size)\b/);
    const plotSqYdCol = findCol(/\b(sq\.?\s*yd|sqyd|yard|yards|plot\s*area)\b/);
    const facingCol = findCol(/\b(facing|direction|face)\b/);
    const ownerCol = findCol(/\b(owner\s*name|landlord\s*name|investor\s*name|allottee|party\s*name|seller\s*name|owner)\b/);
    const sellerCol = findCol(/\b(seller(?:\s*type|\s*category)?|quota|share|category|party|allotment|source|inventory\s*type)\b/);
    const planCol = normHeaders.findIndex(
      (h) =>
        !/\b(model\s*(?:flat|villa|unit|apartment)|3d\s*model)\b/i.test(h) &&
        /\b(payment\s*(?:plan|mode|model|terms?|schedule|type|scheme)|pay\s*(?:plan|mode|model)|plan\s*type|scheme|terms|schedule|model|mode)\b/i.test(
          h
        )
    );
    const rateCol = normHeaders.findIndex(
      (h) =>
        /\b(rate|price\/sft|per\s*sft|per\s*sq|base\s*rate|sft\s*rate|yd\s*rate|quoted\s*rate|offer\s*rate)\b/.test(h) &&
        !NON_UNIT_PRICE_COL_REGEX.test(h) &&
        !/\b(total|all[\s-]*inclusive|flat\s*cost|villa\s*cost|plot\s*cost|unit\s*price|grand\s*total)\b/.test(h)
    );

    let totalPriceCol = normHeaders.findIndex(
      (h) =>
        /\b(all[\s-]*inclusive|total\s*(?:unit\s*|flat\s*|villa\s*|plot\s*)?(?:price|cost|value|amount)|grand\s*total|final\s*price|offer\s*price|asking\s*price|quoted\s*price|deal\s*price|resale\s*price|sale\s*price|package\s*cost|unit\s*price|flat\s*cost|villa\s*cost|plot\s*cost|landlord\s*price|investor\s*price|net\s*price|consideration)\b/.test(
          h
        ) &&
        !NON_UNIT_PRICE_COL_REGEX.test(h) &&
        !RATE_COL_HINT_REGEX.test(h)
    );
    if (totalPriceCol < 0) {
      totalPriceCol = normHeaders.findIndex(
        (h) =>
          /\b(price|amount|cost|value)\b/.test(h) &&
          !NON_UNIT_PRICE_COL_REGEX.test(h) &&
          !RATE_COL_HINT_REGEX.test(h)
      );
    }

    const statusCol = findCol(/\b(status|availability|avail)\b/);
    const notesCol = findCol(/\b(note|notes|remark|remarks|comment|comments|highlight)\b/);

    // Optional per-component pricing columns
    const floorRiseCol = findCol(/\b(floor\s*rise|high\s*rise)\b/);
    const facingChargeCol = findCol(/\b(facing\s*(?:charge|plc|premium|cost|fee)|direction\s*charge)\b/);
    const amenitiesCol = findCol(/\b(amenit(?:y|ies)\s*(?:charge|fee|cost)?)\b/);
    const carParkingCol = findCol(/\b(car\s*park(?:ing)?|parking\s*(?:charge|fee|cost|slot))\b/);
    const cornerCol = findCol(/\b(corner\s*(?:charge|plc|premium|cost|fee))\b/);
    const viewCol = findCol(/\b(view\s*(?:charge|plc|premium|cost|fee)|lake\s*view|park\s*view)\b/);
    const clubhouseCol = findCol(/\b(club\s*house|club\s*(?:charge|fee|cost|membership))\b/);
    const infraCol = findCol(/\b(infra(?:structure)?\s*(?:charge|fee|cost)?)\b/);
    const gstCol = findCol(/\b(gst(?:\s*%|(?:\s*charge|\s*status|\s*incl))?)\b/);
    const registrationCol = findCol(/\b(reg(?:istration)?(?:\s*&\s*stamp|\s*duty|\s*charge|\s*extra)?|stamp\s*duty)\b/);
    const corpusCol = findCol(/\b(corpus(?:\s*fund)?|sinking\s*fund)\b/);
    const maintenanceCol = findCol(/\b(maint(?:enance)?(?:\s*charge|\s*fee)?)\b/);
    const legalCol = findCol(/\b(legal(?:\s*charge|\s*fee|\s*doc)?|documentation\s*(?:charge|fee))\b/);

    // Detect plan-specific price columns e.g. "OTP Price", "50:50 Price", "20:80 Cost"
    const planPriceCols: Array<{ idx: number; header: string; plan: PaymentPlanOption }> = [];
    normHeaders.forEach((h, idx) => {
      if (idx === planCol || NON_UNIT_PRICE_COL_REGEX.test(h)) return;
      const plansInCol = extractPaymentPlansFromText(h);
      if (
        plansInCol.length > 0 &&
        /\b(price|cost|amount|rate|value|total|offer)\b/.test(h)
      ) {
        planPriceCols.push({ idx, header: headers[idx], plan: plansInCol[0] });
      }
    });

    for (let r = headerIdx + 1; r < parsedRows.length; r++) {
      const cells = parsedRows[r];
      const joinedRow = cells.join(' ').trim();
      if (!joinedRow) continue;
      if (/^(total|grand\s*total|summary|note|disclaimer)\b/i.test(joinedRow)) continue;

      const rawUnit = unitCol >= 0 ? (cells[unitCol] || '').trim() : '';
      const rawBlock = blockCol >= 0 ? (cells[blockCol] || '').trim() : '';
      const rawBhk = bhkCol >= 0 ? (cells[bhkCol] || '').trim() : '';

      // Scan pricing & plans even for summary/config rows
      const rowPlans = new Set<PaymentPlanOption>([
        ...sectionPlans,
        ...(planCol >= 0 ? extractPaymentPlansFromText(cells[planCol] || '') : []),
        ...extractPaymentPlansFromText(notesCol >= 0 ? cells[notesCol] || '' : ''),
      ]);

      const plotSizeSqYards =
        plotSqYdCol >= 0 ? Math.round(parsePositiveNumber(cells[plotSqYdCol] || '')) : 0;
      let areaSqFt =
        areaSqFtCol >= 0 ? Math.round(parsePositiveNumber(cells[areaSqFtCol] || '')) : 0;
      if (areaSqFt <= 0 && plotSizeSqYards > 0) {
        areaSqFt = plotSizeSqYards * 9;
      }
      if (areaSqFt > 250_000 || (areaSqFt > 0 && areaSqFt < 150)) {
        areaSqFt = 0;
      }

      const rawExplicitTotal =
        totalPriceCol >= 0
          ? parseSheetPriceValue(cells[totalPriceCol] || '', headers[totalPriceCol], currency)
          : 0;
      const explicitTotalPrice = isPlausibleUnitPrice(rawExplicitTotal, currency)
        ? rawExplicitTotal
        : 0;

      const planPrices: Array<{ plan: PaymentPlanOption; price: number }> = [];
      for (const pCol of planPriceCols) {
        const val = parseSheetPriceValue(cells[pCol.idx] || '', pCol.header, currency);
        if (val <= 0) continue;
        rowPlans.add(pCol.plan);
        if (isPlausibleUnitPrice(val, currency)) {
          planPrices.push({ plan: pCol.plan, price: val });
        } else if (isPlausibleRatePerSqFt(val, currency)) {
          const mult = pCol.header.toLowerCase().includes('yd') && plotSizeSqYards > 0
            ? plotSizeSqYards
            : areaSqFt;
          if (mult > 0) {
            const multiplied = Math.round(val * mult);
            if (isPlausibleUnitPrice(multiplied, currency)) {
              planPrices.push({ plan: pCol.plan, price: multiplied });
            }
          }
        }
      }

      const rawRateVal =
        rateCol >= 0 ? parsePositiveNumber(cells[rateCol] || '') : 0;
      const rateVal = isPlausibleRatePerSqFt(rawRateVal, currency) ? rawRateVal : 0;

      let resolvedPrice = explicitTotalPrice;
      if (resolvedPrice <= 0 && planPrices.length > 0) {
        resolvedPrice = Math.min(...planPrices.map((p) => p.price));
      }
      if (resolvedPrice <= 0 && rateVal > 0) {
        const isYdRate =
          rateCol >= 0 && /\b(yd|yard|sq\.?\s*yd)\b/i.test(headers[rateCol] || '');
        const multiplier = isYdRate && plotSizeSqYards > 0 ? plotSizeSqYards : areaSqFt;
        if (multiplier > 0) {
          const computed = Math.round(rateVal * multiplier);
          if (isPlausibleUnitPrice(computed, currency)) {
            resolvedPrice = computed;
          }
        }
      }

      if (!isPlausibleUnitPrice(resolvedPrice, currency)) {
        resolvedPrice = 0;
      }

      if (resolvedPrice > 0) {
        allPrices.push(resolvedPrice);
      }
      planPrices.forEach((pp) => {
        if (isPlausibleUnitPrice(pp.price, currency)) {
          allPrices.push(pp.price);
        }
      });

      const sellerFromCell =
        sellerCol >= 0 ? normalizeSellerType(cells[sellerCol] || '') : null;
      const sellerFromRowText = normalizeSellerType(joinedRow);
      const resolvedSeller: UnitSellerCategory =
        forcedSellerType ||
        sellerFromCell ||
        sellerFromRowText ||
        sectionSeller ||
        defaultSellerType ||
        folderSeller ||
        'Builder Unit';
      allSellerTypes.add(resolvedSeller);

      const finalRowPlans: PaymentPlanOption[] =
        rowPlans.size > 0
          ? Array.from(rowPlans)
          : defaultPaymentPlans.length > 0
            ? defaultPaymentPlans
            : ['Flexible'];
      finalRowPlans.forEach((p) => allDetectedPlans.add(p));

      // Require a unit number (or block+bhk) to treat row as an individual unit entry
      if (!rawUnit && !rawBlock) continue;

      const unitNumber = rawUnit || `${rawBlock}-${r - headerIdx}`;
      const rawFloor = floorCol >= 0 ? (cells[floorCol] || '').trim() : '';
      const parsedFloor = rawFloor
        ? Math.min(200, Math.max(0, Math.round(parsePositiveNumber(rawFloor))))
        : inferFloorFromUnitNumber(unitNumber);

      const noteParts: string[] = [];
      if (notesCol >= 0 && cells[notesCol]?.trim()) {
        noteParts.push(cells[notesCol].trim());
      }
      if (rateVal > 0 && areaSqFt > 0) {
        noteParts.push(
          `Sheet rate: ${formatCompactUnitPrice(rateVal, currency)}/sq.ft.`
        );
      }
      if (planPrices.length > 0) {
        noteParts.push(
          planPrices
            .map((pp) => `${pp.plan}: ${formatCompactUnitPrice(pp.price, currency)}`)
            .join(' · ')
        );
      }

      const bhkMatch = rawBhk.match(/\b([1-6]\s*BHK|Penthouse|Duplex|Triplex|\d+\s*Sq\.?\s*Yds?)\b/i);
      const cleanBhk = bhkMatch ? bhkMatch[1].replace(/\s+/g, ' ').toUpperCase() : rawBhk;

      // Capture per-component overrides & plan-specific pricing matrix if present in sheet
      const rowDefaultProfile: PlanComponentPricingProfile = {};
      let hasDefaultProfile = false;
      if (rateVal > 0 && explicitTotalPrice <= 0) {
        rowDefaultProfile.baseRatePerSqFt = Math.round(rateVal);
        hasDefaultProfile = true;
      }
      const componentCols: Array<{ key: PricingComponentKey; colIdx: number }> = [
        { key: 'floorRise', colIdx: floorRiseCol },
        { key: 'facing', colIdx: facingChargeCol },
        { key: 'amenities', colIdx: amenitiesCol },
        { key: 'carParking', colIdx: carParkingCol },
        { key: 'corner', colIdx: cornerCol },
        { key: 'view', colIdx: viewCol },
        { key: 'clubhouse', colIdx: clubhouseCol },
        { key: 'infra', colIdx: infraCol },
        { key: 'gst', colIdx: gstCol },
        { key: 'registration', colIdx: registrationCol },
        { key: 'corpus', colIdx: corpusCol },
        { key: 'maintenance', colIdx: maintenanceCol },
        { key: 'legal', colIdx: legalCol },
      ];
      for (const entry of componentCols) {
        if (entry.colIdx < 0) continue;
        const parsedComp = parseComponentCellOverride(
          cells[entry.colIdx] || '',
          headers[entry.colIdx] || '',
          entry.key,
          currency
        );
        if (parsedComp) {
          rowDefaultProfile[entry.key] = parsedComp;
          hasDefaultProfile = true;
        }
      }

      const rowByPlan: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> = {};
      let hasByPlan = false;
      for (const pp of planPrices) {
        if (pp.price > 0) {
          rowByPlan[pp.plan] = { totalPackagePrice: pp.price };
          hasByPlan = true;
        }
      }

      const rowPricingMatrix: UnitPricingMatrix | undefined =
        hasDefaultProfile || hasByPlan
          ? {
              ...(hasDefaultProfile ? { defaultPricing: rowDefaultProfile } : {}),
              ...(hasByPlan ? { byPlan: rowByPlan } : {}),
            }
          : undefined;

      const rawOwnerCandidate =
        ownerCol >= 0
          ? (cells[ownerCol] || '').trim()
          : sellerCol >= 0 && !normalizeSellerType(cells[sellerCol] || '')
            ? (cells[sellerCol] || '').trim()
            : '';
      const cleanOwnerName =
        rawOwnerCandidate && !/^(builder|na|n\/?a|none|-)$/i.test(rawOwnerCandidate)
          ? rawOwnerCandidate.slice(0, 80)
          : '';

      extractedUnits.push({
        unitNumber: unitNumber.slice(0, 40),
        blockName: (rawBlock || 'Tower A').slice(0, 80),
        floorNumber: parsedFloor,
        configLabel: rawBhk || cleanBhk || `${resolvedSeller} Unit`,
        bhk: cleanBhk || '3 BHK',
        areaSqFt,
        ...(plotSizeSqYards > 0 ? { plotSizeSqYards } : {}),
        facing: facingCol >= 0 && cells[facingCol]?.trim() ? cells[facingCol].trim().slice(0, 40) : 'East',
        price: resolvedPrice,
        priceFormatted:
          resolvedPrice > 0
            ? formatCompactUnitPrice(resolvedPrice, currency)
            : 'On Request',
        status: statusCol >= 0 ? normalizeUnitStatus(cells[statusCol] || '') : 'available',
        sellerType: resolvedSeller,
        ...(cleanOwnerName ? { ownerName: cleanOwnerName } : {}),
        paymentPlans: finalRowPlans,
        ...(noteParts.length > 0 ? { notes: noteParts.join(' · ').slice(0, 300) } : {}),
        ...(rowPricingMatrix ? { pricingMatrix: rowPricingMatrix } : {}),
      });
    }
  }

  const validPrices = allPrices.filter((p) => Number.isFinite(p) && p > 0);
  const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : 0;
  const maxPrice = validPrices.length > 0 ? Math.max(...validPrices) : 0;

  return {
    units: extractedUnits.slice(0, 350),
    minPrice,
    maxPrice,
    priceDisplay: formatPriceRangeDisplay(minPrice, maxPrice, currency),
    paymentPlans: Array.from(allDetectedPlans),
    sellerTypes: Array.from(allSellerTypes),
  };
}

export function buildPersistableExtractedUnits(params: {
  property: Pick<
    PropertyRecord,
    'id' | 'publishStatus' | 'propertyType' | 'currency' | 'minPrice' | 'minAreaSqFt' | 'paymentPlans' | 'flatConfigs'
  >;
  aiUnits?: ExtractedUnitPayload[];
  sheetSummary?: ParsedSheetInventorySummary;
  landlordSheetSummary?: ParsedSheetInventorySummary;
  defaultSellerType?: UnitSellerCategory;
  defaultPaymentPlans?: PaymentPlanOption[];
}): {
  units: Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>>;
  aggregatedPaymentPlans: PaymentPlanOption[];
  minPrice: number;
  maxPrice: number;
  priceDisplay: string;
} {
  const {
    property,
    aiUnits = [],
    sheetSummary,
    landlordSheetSummary,
    defaultSellerType,
    defaultPaymentPlans = [],
  } = params;

  const projectPlans = sanitizePaymentPlansList(property.paymentPlans);
  const mergedUnitMap = new Map<string, ExtractedUnitPayload>();

  const makeKey = (u: ExtractedUnitPayload) => {
    const seller =
      normalizeSellerType(u.sellerType) || defaultSellerType || 'Builder Unit';
    return `${(u.blockName || '').trim().toLowerCase()}::${(u.unitNumber || '').trim().toLowerCase()}::${seller}`;
  };

  // 1. Seed with AI-extracted units first
  for (const raw of aiUnits) {
    if (!raw?.unitNumber?.trim()) continue;
    const key = makeKey(raw);
    const cleanedPlans = sanitizePaymentPlansList(
      raw.paymentPlans?.flatMap((p) => extractPaymentPlansFromText(p))
    );
    mergedUnitMap.set(key, {
      ...raw,
      unitNumber: raw.unitNumber.trim(),
      blockName: raw.blockName?.trim() || 'Tower A',
      sellerType:
        normalizeSellerType(raw.sellerType) || defaultSellerType || 'Builder Unit',
      paymentPlans:
        cleanedPlans.length > 0
          ? cleanedPlans
          : defaultPaymentPlans.length > 0
            ? defaultPaymentPlans
            : projectPlans.length > 0
              ? projectPlans
              : ['Flexible'],
    });
  }

  // 2. Overlay / append deterministic CSV/Excel parsed rows (sheet prices & plans win when explicit;
  //    dedicated Landlord/Investor Inventory rows overlay only matching sellerType slots)
  const deterministicRows = [
    ...(sheetSummary?.units || []),
    ...(landlordSheetSummary?.units || []),
  ];

  for (const row of deterministicRows) {
    if (!row.unitNumber?.trim()) continue;
    const key = makeKey(row);
    const prev = mergedUnitMap.get(key);
    if (!prev) {
      mergedUnitMap.set(key, row);
    } else {
      const mergedMatrix = mergeUnitPricingMatrixLocal(
        prev.pricingMatrix,
        row.pricingMatrix
      );
      mergedUnitMap.set(key, {
        ...prev,
        ...row,
        areaSqFt: row.areaSqFt && row.areaSqFt > 0 ? row.areaSqFt : prev.areaSqFt,
        price: row.price && row.price > 0 ? row.price : prev.price,
        priceFormatted:
          row.price && row.price > 0
            ? row.priceFormatted
            : prev.priceFormatted,
        paymentPlans:
          row.paymentPlans && row.paymentPlans.length > 0
            ? Array.from(new Set([...(row.paymentPlans || []), ...(prev.paymentPlans || [])])).slice(0, 10)
            : prev.paymentPlans,
        sellerType: row.sellerType || prev.sellerType || defaultSellerType || 'Builder Unit',
        ...(row.ownerName?.trim() || prev.ownerName?.trim()
          ? { ownerName: (row.ownerName?.trim() || prev.ownerName?.trim() || '').slice(0, 80) }
          : {}),
        notes: row.notes || prev.notes,
        ...(mergedMatrix ? { pricingMatrix: mergedMatrix } : {}),
      });
    }
  }

  const allPlans = new Set<PaymentPlanOption>([
    ...projectPlans,
    ...(sheetSummary?.paymentPlans || []),
    ...(landlordSheetSummary?.paymentPlans || []),
    ...defaultPaymentPlans,
  ]);
  const unitPrices: number[] = [];

  const units: Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>> = [];

  let idx = 0;
  for (const raw of mergedUnitMap.values()) {
    idx += 1;
    const blockName = (
      raw.blockName ||
      (property.propertyType === 'Plot'
        ? 'Phase A'
        : property.propertyType === 'Villa'
          ? 'Cluster East'
          : 'Tower A')
    )
      .trim()
      .slice(0, 80);
    const unitNumber = raw.unitNumber.trim().slice(0, 40);
    const rawAreaSqFt = Math.max(0, Math.round(Number(raw.areaSqFt) || 0));
    const matchedCfg =
      property.flatConfigs?.find(
        (c) =>
          (raw.configLabel &&
            c.label.toLowerCase() === raw.configLabel.toLowerCase()) ||
          (raw.bhk && c.bhk.toLowerCase() === raw.bhk.toLowerCase())
      ) ||
      (rawAreaSqFt > 0
        ? property.flatConfigs?.find(
            (c) =>
              c.superBuiltUpSqFt > 0 &&
              Math.abs(c.superBuiltUpSqFt - rawAreaSqFt) / c.superBuiltUpSqFt <= 0.02
          )
        : undefined);
    const areaSqFt = Math.max(
      0,
      Math.round(rawAreaSqFt || matchedCfg?.superBuiltUpSqFt || property.minAreaSqFt || 0)
    );
    const currency = property.currency || 'INR';
    const rawPriceNum = Number(raw.price);
    const plausibleRawPrice = isPlausibleUnitPrice(rawPriceNum, currency) ? rawPriceNum : 0;
    const cfgAllInc = Number(matchedCfg?.allInclusivePrice);
    const cfgBase = Number(matchedCfg?.basePrice);
    const propMin = Number(property.minPrice);
    const price = Math.max(
      0,
      Math.round(
        plausibleRawPrice ||
          (isPlausibleUnitPrice(cfgAllInc, currency) ? cfgAllInc : 0) ||
          (isPlausibleUnitPrice(cfgBase, currency) ? cfgBase : 0) ||
          (isPlausibleUnitPrice(propMin, currency) ? propMin : 0)
      )
    );
    if (isPlausibleUnitPrice(price, currency)) {
      unitPrices.push(price);
    }

    const resolvedPlans = sanitizePaymentPlansList(
      raw.paymentPlans,
      defaultPaymentPlans.length > 0
        ? defaultPaymentPlans
        : projectPlans.length > 0
          ? projectPlans
          : ['Flexible']
    );
    resolvedPlans.forEach((p) => allPlans.add(p));

    const sellerType: UnitSellerCategory =
      normalizeSellerType(raw.sellerType) || defaultSellerType || 'Builder Unit';
    const sellerSlug =
      sellerType === 'Landlord Unit'
        ? '-landlord'
        : sellerType === 'Investor Unit'
          ? '-investor'
          : sellerType === 'Resale'
            ? '-resale'
            : '';

    const cleanUnitId = `${property.id}-${blockName}-${unitNumber}${sellerSlug}`
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96);

    const status: UnitAvailabilityStatus =
      raw.status === 'sold'
        ? 'sold'
        : raw.status === 'reserved'
          ? 'reserved'
          : 'available';

    units.push({
      id: cleanUnitId || `${property.id}-unit-${idx}`,
      propertyId: property.id,
      publishStatus: property.publishStatus,
      unitNumber,
      blockName,
      floorNumber: Math.min(200, Math.max(0, Math.round(Number(raw.floorNumber) || 0))),
      unitIndexOnFloor: idx,
      configId: matchedCfg?.id || `${property.id}-cfg-${idx}`,
      configLabel: (raw.configLabel || matchedCfg?.label || raw.bhk || `${sellerType} Unit`).slice(
        0,
        80
      ),
      bhk: (raw.bhk || matchedCfg?.bhk || property.propertyType).slice(0, 40),
      areaSqFt,
      ...(raw.plotSizeSqYards && raw.plotSizeSqYards > 0
        ? { plotSizeSqYards: Math.round(Number(raw.plotSizeSqYards)) }
        : {}),
      facing: (raw.facing || matchedCfg?.facing || 'East').slice(0, 40),
      price,
      priceFormatted: (
        raw.priceFormatted ||
        (price > 0
          ? formatCompactUnitPrice(price, property.currency || 'INR')
          : 'On Request')
      ).slice(0, 50),
      status,
      unitCategory: property.propertyType,
      sellerType,
      ...(raw.ownerName?.trim() ? { ownerName: raw.ownerName.trim().slice(0, 80) } : {}),
      paymentPlans: resolvedPlans,
      ...(raw.notes?.trim() ? { notes: raw.notes.trim().slice(0, 300) } : {}),
      ...(raw.pricingMatrix ? { pricingMatrix: raw.pricingMatrix } : {}),
      isPersisted: true,
    });
  }

  const currency = property.currency || 'INR';
  const allSheetPrices = [
    ...(sheetSummary?.minPrice ? [sheetSummary.minPrice] : []),
    ...(sheetSummary?.maxPrice ? [sheetSummary.maxPrice] : []),
    ...(landlordSheetSummary?.minPrice ? [landlordSheetSummary.minPrice] : []),
    ...(landlordSheetSummary?.maxPrice ? [landlordSheetSummary.maxPrice] : []),
    ...unitPrices,
  ].filter((p) => isPlausibleUnitPrice(p, currency));

  const minPrice = allSheetPrices.length > 0 ? Math.min(...allSheetPrices) : 0;
  const maxPrice = allSheetPrices.length > 0 ? Math.max(...allSheetPrices) : 0;
  const priceDisplay =
    minPrice > 0
      ? formatPriceRangeDisplay(minPrice, maxPrice, currency)
      : '';

  return {
    units: units.slice(0, 350),
    aggregatedPaymentPlans:
      allPlans.size > 0 ? Array.from(allPlans).slice(0, 10) : ['Flexible'],
    minPrice,
    maxPrice,
    priceDisplay,
  };
}
