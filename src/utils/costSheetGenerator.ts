import { jsPDF } from 'jspdf';
import {
  CostComponentInclusionMode,
  FlatConfig,
  PaymentMilestone,
  PaymentPlanOption,
  PlanComponentPricingProfile,
  PriceComponentOverride,
  PricingComponentKey,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  TowerSpec,
  UnitSellerCategory,
} from '../types/property';
import { resolveEffectiveCarpetAreaSqFt } from './carpetAreaCalculator';
import { getCurrencySymbol, isPlausibleUnitPrice } from './propertyMetrics';

export type CostSheetSectionKey = 'base' | 'statutory' | 'possession';
export type CostCalcMode = 'per_area' | 'fixed' | 'percent_of_base';

export interface EditableCostLineItem {
  id: string;
  section: CostSheetSectionKey;
  componentKey?:
    | PricingComponentKey
    | 'basePrice'
    | 'evCharging'
    | 'gst'
    | 'registration'
    | 'legal'
    | 'maintenance'
    | 'corpus';
  componentMode?: CostComponentInclusionMode;
  label: string;
  uom: string;
  qtyOrArea: number;
  rate: number;
  calcMode: CostCalcMode;
  taxPct: number;
  note?: string;
  baseAmount: number;
  taxAmount: number;
  amount: number;
}

export interface ComputedPaymentMilestone {
  id: string;
  milestone: string;
  percentageText: string;
  percentageNum: number;
  notes: string;
  amount: number;
}

export interface GeneratedCostSheetDocument {
  quoteNumber: string;
  generatedDate: string;
  validUntilDate: string;
  propertyId: string;
  propertyTitle: string;
  developer: string;
  propertyType: string;
  possessionStatus: string;
  reraId: string;
  address: string;
  locality: string;
  city: string;
  currency: string;
  towerName: string;
  phaseName?: string;
  towerReraId?: string;
  towerCompletionDate?: string;
  unitNumber: string;
  floorNumber: number;
  configId: string;
  configLabel: string;
  bhk: string;
  areaSqFt: number;
  carpetAreaSqFt: number;
  plotSizeSqYards?: number;
  facing: string;
  isCornerUnit: boolean;
  clientName: string;
  clientPhone: string;
  preparedBy: string;
  remarks: string;
  items: EditableCostLineItem[];
  paymentSchedule: ComputedPaymentMilestone[];
  totalBasePrice: number;
  totalStatutoryCharges: number;
  totalUnitCost: number;
  totalPossessionCharges: number;
  grandTotalPayable: number;
  effectiveRatePerSqFt: number;
  sellerType?: UnitSellerCategory;
  ownerName?: string;
  paymentPlanUsed?: PaymentPlanOption;
}

export interface BuildCostSheetInput {
  property: PropertyRecord;
  towerName?: string;
  unitNumber?: string;
  floorNumber?: number;
  config?: FlatConfig;
  unit?: PropertyUnitItem | null;
  paymentPlan?: PaymentPlanOption | null;
  ownerName?: string;
  clientName?: string;
  clientPhone?: string;
  preparedBy?: string;
}

function normalizeNumberString(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Extracts an Indian/standard currency amount from strings like
 * "₹11,800 / sq.ft.", "₹6,50,000 per bay", "₹1.76 Cr", "₹75,000".
 */
function parseMoneyAmount(raw?: string): number | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (
    lower.includes('exempt') ||
    lower.includes('not applicable') ||
    lower.includes('included') ||
    lower === 'none' ||
    lower === 'nil' ||
    lower === 'n/a'
  ) {
    // Only treat as 0 if no explicit positive number follows "included" for separate optional fee
    const hasNumberAfter = raw.match(/(?:₹|rs\.?|inr|\$|€|£)\s*([\d,]+(?:\.\d+)?)/i);
    if (!hasNumberAfter && (lower.includes('exempt') || lower.includes('not applicable') || lower.includes('included'))) {
      return 0;
    }
  }

  const croreMatch = raw.match(/([\d,.]+)\s*(?:cr|crore)\b/i);
  if (croreMatch) {
    const val = normalizeNumberString(croreMatch[1]);
    if (val !== null) return Math.round(val * 10000000);
  }

  const lakhMatch = raw.match(/([\d,.]+)\s*(?:l|lac|lakh|lakhs)\b/i);
  if (lakhMatch) {
    const val = normalizeNumberString(lakhMatch[1]);
    if (val !== null) return Math.round(val * 100000);
  }

  const currencyPrefixed = raw.match(/(?:₹|rs\.?|inr|\$|€|£)\s*([\d,]+(?:\.\d+)?)/i);
  if (currencyPrefixed) {
    const val = normalizeNumberString(currencyPrefixed[1]);
    if (val !== null) return val;
  }

  const plain = raw.match(/([\d,]+(?:\.\d+)?)/);
  if (plain) {
    const val = normalizeNumberString(plain[1]);
    if (val !== null) return val;
  }

  return null;
}

function parsePercentValue(raw?: string): number | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower.includes('exempt') || lower.includes('0%') || lower.includes('nil')) {
    return 0;
  }
  const match = raw.match(/(\d+(?:\.\d+)?)\s*%/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

function isPerSqFtText(raw?: string): boolean {
  if (!raw) return false;
  return /\/\s*(?:sq\.?\s*ft|sft)|per\s+(?:sq\.?\s*ft|sft)|sq\.?\s*ft\b/i.test(raw);
}

function parseFloorThreshold(raw?: string): number {
  if (!raw) return 5;
  const match = raw.match(/(\d+)(?:st|nd|rd|th)\s*floor/i);
  if (match) {
    const num = Number(match[1]);
    if (Number.isFinite(num) && num >= 1 && num <= 60) return num;
  }
  return 5;
}

function parseInclusionModeFromText(
  raw: string | undefined,
  emptyDefault: CostComponentInclusionMode
): CostComponentInclusionMode {
  if (!raw || !raw.trim()) return emptyDefault;
  const lower = raw.toLowerCase();
  if (/\b(included|inclusive|bundled|complimentary|free)\b/.test(lower)) {
    return 'included';
  }
  if (/\b(excluded|not\s*included|not\s*applicable|exempt|waived|none|nil|n\/?a)\b/.test(lower)) {
    return 'excluded';
  }
  return emptyDefault;
}

export const PRICING_COMPONENT_KEYS: PricingComponentKey[] = [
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

export function mergePlanPricingProfiles(
  base?: PlanComponentPricingProfile,
  overlay?: PlanComponentPricingProfile
): PlanComponentPricingProfile {
  const merged: PlanComponentPricingProfile = {};
  if (overlay?.baseRatePerSqFt !== undefined && overlay.baseRatePerSqFt > 0) {
    merged.baseRatePerSqFt = overlay.baseRatePerSqFt;
  } else if (base?.baseRatePerSqFt !== undefined && base.baseRatePerSqFt > 0) {
    merged.baseRatePerSqFt = base.baseRatePerSqFt;
  }

  if (overlay?.totalPackagePrice !== undefined && overlay.totalPackagePrice > 0) {
    merged.totalPackagePrice = overlay.totalPackagePrice;
  } else if (base?.totalPackagePrice !== undefined && base.totalPackagePrice > 0) {
    merged.totalPackagePrice = base.totalPackagePrice;
  }

  if (overlay?.gstPct !== undefined && Number.isFinite(overlay.gstPct)) {
    merged.gstPct = overlay.gstPct;
  } else if (base?.gstPct !== undefined && Number.isFinite(base.gstPct)) {
    merged.gstPct = base.gstPct;
  }

  for (const key of PRICING_COMPONENT_KEYS) {
    const ov = overlay?.[key];
    const bs = base?.[key];
    if (ov) merged[key] = ov;
    else if (bs) merged[key] = bs;
  }

  return merged;
}

function isTelanganaProperty(property: PropertyRecord): boolean {
  const hay = [
    property.city || '',
    property.locality || '',
    property.address || '',
    property.reraId || '',
    property.costSheet?.stampDutyNotes || '',
  ]
    .join(' ')
    .toLowerCase();

  return (
    /\b(telangana|hyderabad|secunderabad|cyberabad|rangareddy|ranga\s*reddy|medchal|sangareddy|warangal|karimnagar|nizamabad|kokapet|tellapur|gachibowli|financial\s*district|narsingi|kondapur|kollur|mokila|miyapur|kompally|bachupally|shamshabad|patancheru|puppalaguda|manikonda|nallagandla|nanakramguda|raidurg|madhapur|hitec\s*city|banjara\s*hills|jubilee\s*hills|tgrera|tsrera)\b/i.test(
      hay
    ) || /\bp0[124]\d{6,}/i.test(property.reraId || '')
  );
}

function isKarnatakaProperty(property: PropertyRecord): boolean {
  const hay = [
    property.city || '',
    property.locality || '',
    property.address || '',
    property.reraId || '',
    property.costSheet?.stampDutyNotes || '',
  ]
    .join(' ')
    .toLowerCase();

  return /\b(karnataka|bengaluru|bangalore|mysuru|mysore|mangaluru|whitefield|sarjapur|sadashivanagar|devanahalli|hebbal|yelahanka|electronic\s*city|prm\/ka\/rera)\b/i.test(
    hay
  );
}

function parseAdvanceMaintenanceDetails(otherRaw: string): {
  rate: number;
  taxPct: number;
  note: string;
  matchedExplicitly: boolean;
} {
  const clauseMatch = otherRaw.match(
    /(?:advance\s+)?maint(?:enance)?[^;\n|]*/i
  );
  if (!clauseMatch) {
    return {
      rate: 0,
      taxPct: 5,
      note: '12 months advance maintenance (₹4/SFT/mo + 5% GST)',
      matchedExplicitly: false,
    };
  }

  // Stop before unrelated charge items if comma-separated in the same line
  const rawClause = clauseMatch[0].split(
    /,(?=\s*(?:corpus|sinking|legal|ev\b|infra(?:structure)?|clubhouse))/i
  )[0];
  const lower = rawClause.toLowerCase();

  // Extract explicit duration in months (e.g. "1 Year" -> 12, "2 Years" -> 24, "18 months" -> 18)
  let durationMonths: number | null = null;
  const yearMatch = rawClause.match(/\b(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i);
  if (yearMatch) {
    const yrs = Number(yearMatch[1]);
    if (Number.isFinite(yrs) && yrs > 0) {
      durationMonths = Math.round(yrs * 12);
    }
  } else {
    const monthCountMatch = rawClause.match(
      /\b(\d+)\s*(?:months?|mos?|mths?)\b/i
    );
    if (monthCountMatch) {
      const m = Number(monthCountMatch[1]);
      if (Number.isFinite(m) && m > 0) {
        durationMonths = m;
      }
    }
  }

  // Detect monthly rate explicitly (e.g. "₹4/- per Sft/month", "₹4/month", "₹4 p.m.")
  const monthlyRateMatch = rawClause.match(
    /(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(?:\/-)?\s*(?:(?:per\s*)?(?:sq\.?\s*ft\.?|sft|sq\.?\s*yd\.?|sqyd)?\s*(?:\/|per)\s*(?:month|mo|mth)\b|p\.?m\.?\b)/i
  );
  const monthlyRate = monthlyRateMatch
    ? normalizeNumberString(monthlyRateMatch[1])
    : null;

  // Fallback first currency/number after maintenance keyword
  const firstNumMatch = rawClause.match(
    /(?:maint(?:enance)?|advance\s*maint(?:enance)?)[^₹\d\n]*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)/i
  );
  const firstRate = firstNumMatch
    ? normalizeNumberString(firstNumMatch[1])
    : null;

  let resolvedRate = 0;
  if (monthlyRate !== null && monthlyRate > 0) {
    const effectiveMonths = durationMonths ?? 12;
    resolvedRate = Math.round(monthlyRate * effectiveMonths * 100) / 100;
  } else if (firstRate !== null && firstRate > 0) {
    // If a small per-sft monthly rate (<= 25) is paired with a duration ("for 1 year", "for 24 months"), annualize it
    if (durationMonths !== null && durationMonths >= 6 && firstRate <= 25) {
      resolvedRate = Math.round(firstRate * durationMonths * 100) / 100;
    } else {
      resolvedRate = firstRate;
    }
  }

  // Parse GST % for Advance Maintenance (5% default when "+ GST" or standard advance maintenance)
  let taxPct = 5;
  const explicitGstMatch =
    rawClause.match(/(\d+(?:\.\d+)?)\s*%\s*gst/i) ||
    rawClause.match(/gst\s*(?:@|at|:)?\s*(\d+(?:\.\d+)?)\s*%/i);
  if (explicitGstMatch) {
    const parsedGst = Number(explicitGstMatch[1]);
    if (Number.isFinite(parsedGst) && parsedGst >= 0) {
      taxPct = parsedGst;
    }
  } else if (
    /\b(?:no\s*gst|nil\s*gst|gst\s*exempt|exempt(?:ed)?|gst\s*included|inclusive\s*of\s*gst)\b/i.test(
      lower
    )
  ) {
    taxPct = 0;
  }

  return {
    rate: resolvedRate,
    taxPct,
    note: rawClause.trim(),
    matchedExplicitly: resolvedRate > 0,
  };
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function generateQuoteNumber(propertyId: string, unitNumber: string): string {
  const projPrefix = (propertyId || 'SRN')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(3, 'X');
  const unitClean = (unitNumber || 'UNIT')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 5);
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `SE-${projPrefix}-${unitClean}-${yy}${mm}${dd}`;
}

export function formatCurrencyExact(amount: number, currency = 'INR'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sym = getCurrencySymbol(currency);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${sym}${safe.toLocaleString(locale)}`;
}

/**
 * jsPDF built-in Helvetica only supports Latin-1 / WinAnsi glyphs,
 * so the Unicode Rupee sign (U+20B9) renders incorrectly in PDF files.
 * Use ASCII currency prefix (`Rs. `, `$`, `EUR `, `GBP `) inside jsPDF.
 */
export function formatCurrencyPdf(amount: number, currency = 'INR'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const formatted = safe.toLocaleString(locale);
  switch (currency) {
    case 'INR':
      return `Rs. ${formatted}`;
    case 'USD':
      return `$${formatted}`;
    case 'EUR':
      return `EUR ${formatted}`;
    case 'GBP':
      return `GBP ${formatted}`;
    default:
      return `${currency} ${formatted}`;
  }
}

export function recalculateCostSheetDocument(
  doc: GeneratedCostSheetDocument
): GeneratedCostSheetDocument {
  // Pass 1: Base section items
  let totalBasePrice = 0;
  const pass1Items = doc.items.map((item) => {
    if (item.section !== 'base') return item;
    let baseAmount = 0;
    if (item.calcMode === 'per_area') {
      baseAmount = Math.round((Number(item.qtyOrArea) || 0) * (Number(item.rate) || 0));
    } else if (item.calcMode === 'fixed') {
      baseAmount = Math.round(Number(item.rate) || 0);
    } else {
      // percent_of_base isn't standard inside base, treat rate as fixed if used
      baseAmount = Math.round(Number(item.rate) || 0);
    }
    const taxAmount = Math.round(baseAmount * ((Number(item.taxPct) || 0) / 100));
    const amount = baseAmount + taxAmount;
    totalBasePrice += amount;
    return {
      ...item,
      baseAmount,
      taxAmount,
      amount,
    };
  });

  // Pass 2: Statutory & Possession items
  let totalStatutoryCharges = 0;
  let totalPossessionCharges = 0;

  const finalItems = pass1Items.map((item) => {
    if (item.section === 'base') return item;

    let baseAmount = 0;
    if (item.calcMode === 'percent_of_base') {
      baseAmount = Math.round(totalBasePrice * ((Number(item.rate) || 0) / 100));
    } else if (item.calcMode === 'per_area') {
      baseAmount = Math.round((Number(item.qtyOrArea) || 0) * (Number(item.rate) || 0));
    } else {
      baseAmount = Math.round(Number(item.rate) || 0);
    }

    const taxAmount = Math.round(baseAmount * ((Number(item.taxPct) || 0) / 100));
    const amount = baseAmount + taxAmount;

    if (item.section === 'statutory') {
      totalStatutoryCharges += amount;
    } else {
      totalPossessionCharges += amount;
    }

    return {
      ...item,
      baseAmount,
      taxAmount,
      amount,
    };
  });

  const totalUnitCost = totalBasePrice + totalStatutoryCharges;
  const grandTotalPayable = totalUnitCost + totalPossessionCharges;

  const paymentSchedule = doc.paymentSchedule.map((row) => {
    const pctNum =
      parsePercentValue(row.percentageText) ??
      (Number.isFinite(row.percentageNum) ? row.percentageNum : 0);
    return {
      ...row,
      percentageNum: pctNum,
      amount: Math.round((pctNum / 100) * totalBasePrice),
    };
  });

  const effectiveArea = doc.areaSqFt > 0 ? doc.areaSqFt : 1;
  const effectiveRatePerSqFt = Math.round(grandTotalPayable / effectiveArea);

  return {
    ...doc,
    items: finalItems,
    paymentSchedule,
    totalBasePrice,
    totalStatutoryCharges,
    totalUnitCost,
    totalPossessionCharges,
    grandTotalPayable,
    effectiveRatePerSqFt,
  };
}

export interface ParsedUnitNotesPricing {
  sheetRatePerSqFt: number | null;
  planQuotes: Partial<Record<PaymentPlanOption, { totalPrice?: number; ratePerSqFt?: number }>>;
}

function parseNotesPriceOrRate(
  rawValue: string,
  currency: string
): { totalPrice?: number; ratePerSqFt?: number } | null {
  const cleaned = rawValue.trim();
  if (!cleaned) return null;
  const isPerUnitArea = /\/\s*(?:sq\.?\s*ft|sft|sq\.?\s*yd|sqyd)|per\s+(?:sq\.?\s*ft|sft|sq\.?\s*yd)/i.test(
    cleaned
  );
  const parsed = parseMoneyAmount(cleaned);
  if (!parsed || parsed <= 0) return null;
  if (isPerUnitArea || (parsed >= 300 && parsed <= 100000)) {
    return { ratePerSqFt: Math.round(parsed) };
  }
  if (isPlausibleUnitPrice(parsed, currency)) {
    return { totalPrice: Math.round(parsed) };
  }
  return null;
}

export function parseUnitNotesPricing(
  notes: string | undefined,
  currency = 'INR'
): ParsedUnitNotesPricing {
  const result: ParsedUnitNotesPricing = {
    sheetRatePerSqFt: null,
    planQuotes: {},
  };
  if (!notes || !notes.trim()) return result;

  const sheetRateMatch = notes.match(
    /sheet\s*rate\s*[:=-]\s*([^·|;\n]+)/i
  );
  if (sheetRateMatch?.[1]) {
    const parsed = parseNotesPriceOrRate(sheetRateMatch[1], currency);
    if (parsed?.ratePerSqFt) {
      result.sheetRatePerSqFt = parsed.ratePerSqFt;
    }
  }

  const planPatterns: Array<{ plan: PaymentPlanOption; regex: RegExp }> = [
    { plan: 'OTP', regex: /(?:^|[·|,;\n])\s*(?:otp|one[\s-]*time)\s*[:=-]\s*([^·|;\n]+)/i },
    { plan: '50:50', regex: /(?:^|[·|,;\n])\s*50\s*[:/-]\s*50\s*[:=-]\s*([^·|;\n]+)/i },
    { plan: '20:80', regex: /(?:^|[·|,;\n])\s*20\s*[:/-]\s*80\s*[:=-]\s*([^·|;\n]+)/i },
    { plan: '10:80:10', regex: /(?:^|[·|,;\n])\s*10\s*[:/-]\s*80\s*[:/-]\s*10\s*[:=-]\s*([^·|;\n]+)/i },
    { plan: 'No Pre-EMI', regex: /(?:^|[·|,;\n])\s*(?:no|zero)\s*pre[\s-]*emi\s*[:=-]\s*([^·|;\n]+)/i },
    { plan: '1% Monthly', regex: /(?:^|[·|,;\n])\s*1\s*%\s*monthly\s*[:=-]\s*([^·|;\n]+)/i },
    { plan: 'Flexible', regex: /(?:^|[·|,;\n])\s*(?:flexible|clp)\s*[:=-]\s*([^·|;\n]+)/i },
  ];

  for (const entry of planPatterns) {
    const m = notes.match(entry.regex);
    if (m?.[1]) {
      const parsed = parseNotesPriceOrRate(m[1], currency);
      if (parsed) {
        result.planQuotes[entry.plan] = parsed;
      }
    }
  }

  return result;
}

export function buildPaymentScheduleForPlan(
  plan: PaymentPlanOption | null | undefined,
  projectSchedule: PaymentMilestone[] = [],
  sellerType?: UnitSellerCategory
): ComputedPaymentMilestone[] {
  const defaultProjectMilestones: PaymentMilestone[] =
    projectSchedule.length > 0
      ? projectSchedule
      : [
          { milestone: 'Booking Amount', percentage: '10%', notes: 'On unit allotment' },
          { milestone: 'Agreement Execution', percentage: '10%', notes: 'Within 30 days' },
          { milestone: 'Plinth & Superstructure', percentage: '60%', notes: 'Construction-linked slabs' },
          { milestone: 'Handover & Possession', percentage: '20%', notes: 'On OC & registration' },
        ];

  let chosen: PaymentMilestone[];
  switch (plan) {
    case 'OTP':
      chosen = [
        { milestone: 'Booking Token / Allotment', percentage: '10%', notes: 'At unit lock-in' },
        {
          milestone: sellerType === 'Resale' ? 'Sale Deed Settlement (Within 30–45 Days)' : 'One-Time Balance Settlement (30–45 Days)',
          percentage: '90%',
          notes: sellerType === 'Resale' ? 'Full payment on registration & handover' : 'Single upfront settlement on agreement',
        },
      ];
      break;
    case '50:50':
      chosen = [
        { milestone: 'Booking & Agreement (Within 30 Days)', percentage: '50%', notes: 'Initial 50% milestone on allotment' },
        { milestone: 'Possession & Registration (OC)', percentage: '50%', notes: 'Balance 50% payable at handover' },
      ];
      break;
    case '20:80':
      chosen = [
        { milestone: 'Booking & Agreement Execution', percentage: '20%', notes: '20% upfront within 30 days' },
        { milestone: 'Superstructure Completion / Handover', percentage: '80%', notes: '80% deferred till completion / possession' },
      ];
      break;
    case '10:80:10':
      chosen = [
        { milestone: 'Booking & Allotment', percentage: '10%', notes: 'Initial buyer contribution' },
        { milestone: 'Bank Loan Construction Slabs', percentage: '80%', notes: 'Disbursed across approved construction stages' },
        { milestone: 'Handover & Possession (OC)', percentage: '10%', notes: 'Final 10% at registration' },
      ];
      break;
    case 'No Pre-EMI':
      chosen = [
        { milestone: 'Booking & Agreement (20% Down)', percentage: '20%', notes: 'Upfront buyer equity contribution' },
        { milestone: 'Loan Tranches (No Pre-EMI Subvention)', percentage: '70%', notes: 'Builder services pre-EMI interest till OC' },
        { milestone: 'Final Possession & Registration', percentage: '10%', notes: 'On OC & handover' },
      ];
      break;
    case '1% Monthly':
      chosen = [
        { milestone: 'Booking & Allotment', percentage: '10%', notes: 'Initial booking amount' },
        { milestone: '1% Monthly Installments (36 Months)', percentage: '36%', notes: '1% of agreement value paid monthly' },
        { milestone: 'Balance at Possession / OC', percentage: '54%', notes: 'Remaining balance at handover' },
      ];
      break;
    case 'Flexible':
    default:
      chosen =
        sellerType === 'Resale'
          ? [
              { milestone: 'Token / Agreement of Sale', percentage: '20%', notes: 'On signing Agreement of Sale' },
              { milestone: 'Sale Deed & Registration Settlement', percentage: '80%', notes: 'Loan disbursement / balance at transfer' },
            ]
          : defaultProjectMilestones;
      break;
  }

  return chosen.map((m, idx) => ({
    id: `ms-${idx + 1}`,
    milestone: m.milestone,
    percentageText: m.percentage,
    percentageNum: parsePercentValue(m.percentage) ?? 0,
    notes: m.notes,
    amount: 0,
  }));
}

function normalizeTowerLookupToken(raw?: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^(tower|block|wing|phase|cluster)\s*[-:.]?\s*/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

export function resolveTowerSpec(
  property: PropertyRecord,
  towerName?: string
): TowerSpec | undefined {
  const towers = property.towers || [];
  if (towers.length === 0) return undefined;
  const rawLower = (towerName || '').trim().toLowerCase();
  if (!rawLower) return towers[0];

  const exact = towers.find((t) => t.name.trim().toLowerCase() === rawLower);
  if (exact) return exact;

  const targetNorm = normalizeTowerLookupToken(towerName);
  if (targetNorm) {
    const tokenMatch = towers.find(
      (t) => normalizeTowerLookupToken(t.name) === targetNorm
    );
    if (tokenMatch) return tokenMatch;
  }

  return towers.find(
    (t) =>
      t.name.toLowerCase().includes(rawLower) ||
      rawLower.includes(t.name.toLowerCase())
  );
}

export function resolveTowerBuilderBaseRate(
  property: PropertyRecord,
  towerName?: string,
  paymentPlan?: PaymentPlanOption
): { rate: number | null; towerSpec?: TowerSpec; isPlanSpecific: boolean } {
  const towerSpec = resolveTowerSpec(property, towerName);
  if (!towerSpec) {
    return { rate: null, isPlanSpecific: false };
  }
  const planRate = paymentPlan ? Number(towerSpec.planBaseRates?.[paymentPlan]) : 0;
  if (Number.isFinite(planRate) && planRate > 0) {
    return { rate: Math.round(planRate), towerSpec, isPlanSpecific: true };
  }
  const baseRate = Number(towerSpec.baseRatePerSqFt);
  if (Number.isFinite(baseRate) && baseRate > 0) {
    return { rate: Math.round(baseRate), towerSpec, isPlanSpecific: false };
  }
  return { rate: null, towerSpec, isPlanSpecific: false };
}

export function buildGeneratedCostSheet({
  property,
  towerName,
  unitNumber,
  floorNumber,
  config,
  unit,
  paymentPlan,
  ownerName,
  clientName = '',
  clientPhone = '',
  preparedBy = 'Sirinava Advisory Desk',
}: BuildCostSheetInput): GeneratedCostSheetDocument {
  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';

  const resolvedConfig =
    config ||
    (unit ? property.flatConfigs.find((f) => f.id === unit.configId) : undefined) ||
    property.flatConfigs[0];

  const resolvedTower =
    towerName ||
    unit?.blockName ||
    property.towers[0]?.name ||
    (isPlot ? 'Phase A' : isVilla ? 'Cluster East' : 'Tower A');

  const resolvedFloor =
    typeof floorNumber === 'number' && Number.isFinite(floorNumber)
      ? Math.max(0, Math.round(floorNumber))
      : unit?.floorNumber ?? (isPlot || isVilla ? 0 : 1);

  const resolvedUnitNo =
    unitNumber ||
    unit?.unitNumber ||
    (isPlot ? 'P-101' : isVilla ? 'V-01' : `A-${Math.max(1, resolvedFloor)}01`);

  const plotSqYards = unit?.plotSizeSqYards || resolvedConfig?.plotSizeSqYards;
  const areaSqFt =
    unit?.areaSqFt ||
    resolvedConfig?.superBuiltUpSqFt ||
    (plotSqYards ? plotSqYards * 9 : 0) ||
    property.minAreaSqFt ||
    1500;

  const billingArea = isPlot && plotSqYards ? plotSqYards : areaSqFt;
  const uom = isPlot && plotSqYards ? 'SQ.YD' : 'SFT';

  const carpetAreaSqFt = resolveEffectiveCarpetAreaSqFt({
    carpetAreaSqFt: resolvedConfig?.carpetAreaSqFt || unit?.carpetAreaSqFt,
    carpetAreaRooms: resolvedConfig?.carpetAreaRooms || unit?.carpetAreaRooms,
    superBuiltUpSqFt: areaSqFt,
    plotSizeSqYards: plotSqYards,
    propertyType: property.propertyType,
  });
  const facing = unit?.facing || resolvedConfig?.facing || 'East';
  const isCornerUnit = Boolean(unit?.isCornerUnit ?? resolvedConfig?.isCornerUnit);
  const bhk = unit?.bhk || resolvedConfig?.bhk || property.bhkOptions[0] || property.propertyType;
  const configLabel = unit?.configLabel || resolvedConfig?.label || bhk;

  const cs = property.costSheet || {
    baseRatePerSqFt: '',
    floorRiseCharge: '',
    plcNotes: '',
    carParkingFee: '',
    clubhouseFee: '',
    gstNotes: '',
    stampDutyNotes: '',
    otherCharges: '',
    paymentSchedule: [],
  };

  const sellerType: UnitSellerCategory = unit?.sellerType || 'Builder Unit';
  const isResale = sellerType === 'Resale';
  const unitPlans = sanitizePaymentPlansList(
    unit?.paymentPlans,
    sanitizePaymentPlansList(property.paymentPlans, ['Flexible'])
  );
  const resolvedPlan: PaymentPlanOption =
    paymentPlan || unitPlans[0] || 'Flexible';

  // 1. Base Rate per SFT / Sq.Yd (Builder units honor per-tower / per-plan base rates first;
  //    always resolve towerSpec so Phase, Tower RERA, and Handover Date populate for all seller types)
  const resolvedTowerSpec = resolveTowerSpec(property, resolvedTower);
  const towerRateInfo =
    sellerType === 'Builder Unit'
      ? resolveTowerBuilderBaseRate(property, resolvedTower, resolvedPlan)
      : { rate: null, towerSpec: resolvedTowerSpec, isPlanSpecific: false };
  const parsedBaseRate = parseMoneyAmount(cs.baseRatePerSqFt);
  const derivedBaseRateFromConfig =
    resolvedConfig && resolvedConfig.basePrice > 0 && billingArea > 0
      ? Math.round(resolvedConfig.basePrice / billingArea)
      : property.minPrice > 0 && billingArea > 0
        ? Math.round((property.minPrice * 0.88) / billingArea)
        : 7500;
  const baseRate =
    towerRateInfo.rate && towerRateInfo.rate > 0
      ? towerRateInfo.rate
      : parsedBaseRate && parsedBaseRate > 0
        ? parsedBaseRate
        : derivedBaseRateFromConfig;

  // 2. High Rise / Floor Rise
  const floorRisePerFloorRate = parseMoneyAmount(cs.floorRiseCharge) ?? 0;
  const thresholdFloor = parseFloorThreshold(cs.floorRiseCharge);
  const chargeableFloors =
    !isPlot && !isVilla && floorRisePerFloorRate > 0 && resolvedFloor >= thresholdFloor
      ? resolvedFloor - thresholdFloor + 1
      : 0;
  const effectiveFloorRiseRate = chargeableFloors * floorRisePerFloorRate;

  // 3. Preferential Location Charges (PLC) split cleanly into Corner / Facing / Premium View
  const plcLower = (cs.plcNotes || '').toLowerCase();
  const parsedPlcAmount = parseMoneyAmount(cs.plcNotes) ?? 0;
  const plcIsPerArea = isPerSqFtText(cs.plcNotes) || (parsedPlcAmount > 0 && parsedPlcAmount <= 2500);

  let cornerRate = 0;
  let facingRate = 0;
  let viewRate = 0;

  if (parsedPlcAmount > 0) {
    if (isCornerUnit && (plcLower.includes('corner') || !plcLower.includes('view'))) {
      cornerRate = parsedPlcAmount;
    } else if (
      (facing.toLowerCase().includes('east') || facing.toLowerCase().includes('north')) &&
      plcLower.includes('facing')
    ) {
      facingRate = parsedPlcAmount;
    } else if (
      plcLower.includes('view') ||
      plcLower.includes('lake') ||
      plcLower.includes('park') ||
      plcLower.includes('water')
    ) {
      viewRate = parsedPlcAmount;
    } else if (isCornerUnit) {
      cornerRate = parsedPlcAmount;
    }
  }

  // 4. Car Parking
  const parsedParking = parseMoneyAmount(cs.carParkingFee) ?? 0;
  const parkingIsPerArea =
    isPerSqFtText(cs.carParkingFee) && parsedParking > 0 && parsedParking <= 2000;
  const parkingBaseMode: CostComponentInclusionMode =
    parsedParking > 0
      ? 'charge'
      : parseInclusionModeFromText(cs.carParkingFee, 'included');

  // 5. Amenities & Clubhouse (separated cleanly while keeping legacy single clubhouseFee compatible)
  const parsedAmenities = cs.amenitiesFee ? parseMoneyAmount(cs.amenitiesFee) ?? 0 : 0;
  const amenitiesIsPerArea =
    Boolean(cs.amenitiesFee) &&
    isPerSqFtText(cs.amenitiesFee) &&
    parsedAmenities > 0 &&
    parsedAmenities <= 2000;
  const amenitiesBaseMode: CostComponentInclusionMode =
    parsedAmenities > 0
      ? 'charge'
      : parseInclusionModeFromText(cs.amenitiesFee, 'included');

  const parsedClubhouse = parseMoneyAmount(cs.clubhouseFee) ?? 0;
  const clubhouseIsPerArea =
    isPerSqFtText(cs.clubhouseFee) && parsedClubhouse > 0 && parsedClubhouse <= 2000;
  const clubhouseBaseMode: CostComponentInclusionMode =
    parsedClubhouse > 0
      ? 'charge'
      : parseInclusionModeFromText(cs.clubhouseFee, 'included');

  // 6. EV Charging & Infra from cs.infraFee / otherCharges
  const otherRaw = cs.otherCharges || '';
  const evMatch = otherRaw.match(/ev[^₹\d\n]*(?:₹|rs\.?|inr)?\s*([\d,]+)/i);
  const evAmount = evMatch ? normalizeNumberString(evMatch[1]) ?? 0 : 0;

  const explicitInfraVal = cs.infraFee ? parseMoneyAmount(cs.infraFee) : null;
  const infraMatch = otherRaw.match(/infra(?:structure)?[^₹\d\n]*(?:₹|rs\.?|inr)?\s*([\d,]+)/i);
  const infraAmount =
    explicitInfraVal !== null
      ? explicitInfraVal
      : infraMatch
        ? normalizeNumberString(infraMatch[1]) ?? 0
        : 0;
  const infraIsPerArea =
    Boolean(cs.infraFee) &&
    isPerSqFtText(cs.infraFee) &&
    infraAmount > 0 &&
    infraAmount <= 2000;
  const infraBaseMode: CostComponentInclusionMode =
    infraAmount > 0
      ? 'charge'
      : parseInclusionModeFromText(cs.infraFee, 'excluded');

  // 7. Statutory Taxes: GST & Stamp Duty / Registration
  const isReadyToMove =
    property.possessionStatus === 'Ready to Move' ||
    cs.gstNotes.toLowerCase().includes('exempt') ||
    cs.gstNotes.toLowerCase().includes('oc received');
  const parsedGstPct = parsePercentValue(cs.gstNotes);
  const gstPct = isReadyToMove ? 0 : parsedGstPct !== null ? parsedGstPct : 5;

  const isTelangana = isTelanganaProperty(property);
  const isKarnataka = !isTelangana && isKarnatakaProperty(property);
  const parsedStampPct = parsePercentValue(cs.stampDutyNotes);
  const stampDutyPct = isTelangana
    ? parsedStampPct !== null && parsedStampPct !== 6.6
      ? parsedStampPct
      : 7.6
    : parsedStampPct !== null
      ? parsedStampPct
      : isKarnataka
        ? 6.6
        : 7.6;

  // 8. Possession Charges: Legal, Maintenance, Corpus Fund
  const legalMatch = otherRaw.match(
    /(?:legal|doc(?:umentation)?)[^₹\d\n]*(?:₹|rs\.?|inr)?\s*([\d,]+)/i
  );
  const legalAmount = legalMatch ? normalizeNumberString(legalMatch[1]) ?? 25000 : 25000;

  const maintParsed = parseAdvanceMaintenanceDetails(otherRaw);

  const corpusMatch = otherRaw.match(
    /(?:corpus|sinking\s*fund)[^₹\d\n]*(?:₹|rs\.?|inr)?\s*([\d,]+)/i
  );
  const corpusRateParsed = corpusMatch ? normalizeNumberString(corpusMatch[1]) ?? 0 : 0;

  // Fallback combined parsing if otherCharges mentions both e.g. "Corpus & 24-month advance maintenance at ₹180 / sq.ft."
  const combinedMaintCorpus =
    !maintParsed.matchedExplicitly &&
    corpusRateParsed === 0 &&
    (otherRaw.toLowerCase().includes('corpus') || otherRaw.toLowerCase().includes('maintenance'))
      ? parseMoneyAmount(otherRaw) ?? 0
      : 0;

  const maintRate = maintParsed.matchedExplicitly
    ? maintParsed.rate
    : combinedMaintCorpus > 0
      ? Math.round(combinedMaintCorpus * 0.55)
      : 48;
  const maintTaxPct = maintParsed.matchedExplicitly ? maintParsed.taxPct : 5;
  const corpusRate = corpusRateParsed || (combinedMaintCorpus > 0 ? Math.round(combinedMaintCorpus * 0.45) : 60);

  const items: EditableCostLineItem[] = [
    {
      id: 'base-price',
      section: 'base',
      componentKey: 'basePrice',
      componentMode: 'charge',
      label: 'BASE PRICE',
      uom,
      qtyOrArea: billingArea,
      rate: baseRate,
      calcMode: 'per_area',
      taxPct: 0,
      note:
        towerRateInfo.rate && towerRateInfo.rate > 0
          ? `${towerRateInfo.towerSpec?.name || resolvedTower} Builder Rate${towerRateInfo.isPlanSpecific ? ` (${resolvedPlan})` : ''}`
          : cs.baseRatePerSqFt || 'Basic sale price',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'high-rise',
      section: 'base',
      componentKey: 'floorRise',
      componentMode:
        effectiveFloorRiseRate > 0
          ? 'charge'
          : floorRisePerFloorRate > 0
            ? 'excluded'
            : parseInclusionModeFromText(cs.floorRiseCharge, 'excluded'),
      label:
        floorRisePerFloorRate > 0
          ? `HIGH RISE (Rs ${floorRisePerFloorRate} from Floor ${thresholdFloor})`
          : 'HIGH RISE / FLOOR RISE',
      uom,
      qtyOrArea: billingArea,
      rate: effectiveFloorRiseRate,
      calcMode: 'per_area',
      taxPct: 0,
      note:
        chargeableFloors > 0
          ? `${chargeableFloors} chargeable floor(s) @ ${floorRisePerFloorRate}/${uom}`
          : cs.floorRiseCharge || 'Floor rise charges',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'corner-premium',
      section: 'base',
      componentKey: 'corner',
      componentMode: cornerRate > 0 ? 'charge' : isCornerUnit ? 'included' : 'excluded',
      label: 'CORNER PREMIUM CHARGES',
      uom: plcIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: cornerRate,
      calcMode: plcIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: isCornerUnit ? 'Corner unit PLC' : 'Standard non-corner',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'facing-charges',
      section: 'base',
      componentKey: 'facing',
      componentMode: facingRate > 0 ? 'charge' : 'excluded',
      label: 'FACING CHARGES',
      uom: plcIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: facingRate,
      calcMode: plcIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: `${facing} facing`,
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'premium-view',
      section: 'base',
      componentKey: 'view',
      componentMode: viewRate > 0 ? 'charge' : 'excluded',
      label: 'VIEW / EXPOSURE CHARGES',
      uom: plcIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: viewRate,
      calcMode: plcIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: cs.plcNotes || 'Standard exposure',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'amenities',
      section: 'base',
      componentKey: 'amenities',
      componentMode: amenitiesBaseMode,
      label: 'AMENITIES CHARGES',
      uom: amenitiesIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: parsedAmenities,
      calcMode: amenitiesIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: cs.amenitiesFee || 'Project lifestyle amenities (bundled)',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'car-parking',
      section: 'base',
      componentKey: 'carParking',
      componentMode: parkingBaseMode,
      label: isPlot ? 'DEVELOPMENT / PLOT PARKING' : 'CAR PARKINGS',
      uom: parkingIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: parsedParking,
      calcMode: parkingIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: cs.carParkingFee || 'Covered car parking bay(s)',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'clubhouse',
      section: 'base',
      componentKey: 'clubhouse',
      componentMode: clubhouseBaseMode,
      label: 'CLUBHOUSE CHARGES',
      uom: clubhouseIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: parsedClubhouse,
      calcMode: clubhouseIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: cs.clubhouseFee || 'Clubhouse membership & facilities',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'ev-charging',
      section: 'base',
      componentKey: 'evCharging',
      componentMode: evAmount > 0 ? 'charge' : 'excluded',
      label: 'EV CHARGING PROVISION',
      uom: 'FIXED',
      qtyOrArea: billingArea,
      rate: evAmount,
      calcMode: 'fixed',
      taxPct: 0,
      note: 'Dedicated EV power point',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'infra',
      section: 'base',
      componentKey: 'infra',
      componentMode: infraBaseMode,
      label: 'INFRASTRUCTURE & UTILITIES',
      uom: infraIsPerArea ? uom : 'FIXED',
      qtyOrArea: billingArea,
      rate: infraAmount,
      calcMode: infraIsPerArea ? 'per_area' : 'fixed',
      taxPct: 0,
      note: cs.infraFee || 'Water, STP, DG & power grid',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    // Section B: Statutory
    {
      id: 'gst',
      section: 'statutory',
      componentKey: 'gst',
      componentMode: gstPct > 0 ? 'charge' : 'excluded',
      label: 'GST ON AGREEMENT VALUE',
      uom: '%',
      qtyOrArea: billingArea,
      rate: gstPct,
      calcMode: 'percent_of_base',
      taxPct: 0,
      note: cs.gstNotes || (isReadyToMove ? 'Exempt (OC received)' : '5% on agreement value'),
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'registration',
      section: 'statutory',
      componentKey: 'registration',
      componentMode: stampDutyPct > 0 ? 'charge' : 'excluded',
      label: 'REGISTRATION & STAMP DUTY',
      uom: '%',
      qtyOrArea: billingArea,
      rate: stampDutyPct,
      calcMode: 'percent_of_base',
      taxPct: 0,
      note:
        isTelangana && parsedStampPct === 6.6
          ? cs.stampDutyNotes.replace(/6\.6\s*%/g, '7.6%')
          : cs.stampDutyNotes ||
            (isTelangana
              ? '7.6% Telangana stamp duty & registration'
              : 'As per state registration norms'),
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    // Section C: Possession / Legal / Maintenance
    {
      id: 'legal-doc',
      section: 'possession',
      componentKey: 'legal',
      componentMode: legalAmount > 0 ? 'charge' : 'excluded',
      label: 'LEGAL AND DOCUMENT CHARGES',
      uom: 'FIXED',
      qtyOrArea: billingArea,
      rate: legalAmount,
      calcMode: 'fixed',
      taxPct: 0,
      note: 'Sale deed & agreement drafting',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'maintenance',
      section: 'possession',
      componentKey: 'maintenance',
      componentMode: maintRate > 0 ? 'charge' : 'excluded',
      label: 'ADVANCE MAINTENANCE',
      uom,
      qtyOrArea: billingArea,
      rate: maintRate,
      calcMode: 'per_area',
      taxPct: maintTaxPct,
      note: maintParsed.note || cs.otherCharges || '12 months advance maintenance (₹4/SFT/mo + 5% GST)',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
    {
      id: 'corpus-fund',
      section: 'possession',
      componentKey: 'corpus',
      componentMode: corpusRate > 0 ? 'charge' : 'excluded',
      label: 'CORPUS FUND',
      uom,
      qtyOrArea: billingArea,
      rate: corpusRate,
      calcMode: 'per_area',
      taxPct: 0,
      note: 'Sinking / society reserve fund',
      baseAmount: 0,
      taxAmount: 0,
      amount: 0,
    },
  ];

  const builderProfile =
    sellerType === 'Builder Unit'
      ? cs.builderPlanPricing?.[resolvedPlan]
      : undefined;
  const unitProfile = mergePlanPricingProfiles(
    unit?.pricingMatrix?.defaultPricing,
    unit?.pricingMatrix?.byPlan?.[resolvedPlan]
  );
  const activeProfile = mergePlanPricingProfiles(builderProfile, unitProfile);

  const notesPricing = parseUnitNotesPricing(unit?.notes, property.currency || 'INR');
  const activePlanQuote = notesPricing.planQuotes[resolvedPlan];

  const resolveOverrideForItem = (
    item: EditableCostLineItem
  ): PriceComponentOverride | undefined => {
    switch (item.componentKey) {
      case 'floorRise':
        return activeProfile.floorRise;
      case 'facing':
        return activeProfile.facing;
      case 'amenities':
        return activeProfile.amenities;
      case 'carParking':
        return activeProfile.carParking;
      case 'corner':
        return activeProfile.corner;
      case 'view':
        return activeProfile.view;
      case 'clubhouse':
        return activeProfile.clubhouse;
      case 'infra':
        return activeProfile.infra;
      case 'gst':
        return activeProfile.gst;
      case 'registration':
        return activeProfile.registration;
      case 'corpus':
        return activeProfile.corpus;
      case 'maintenance':
        return activeProfile.maintenance;
      case 'legal':
        return activeProfile.legal;
      default:
        return undefined;
    }
  };

  const applyComponentOverride = (
    item: EditableCostLineItem,
    override: PriceComponentOverride
  ): EditableCostLineItem => {
    if (override.mode === 'included') {
      return {
        ...item,
        rate: 0,
        taxPct: 0,
        componentMode: 'included',
        note: override.note || `Included in ${resolvedPlan} package / rate`,
      };
    }
    if (override.mode === 'excluded') {
      return {
        ...item,
        rate: 0,
        taxPct: 0,
        componentMode: 'excluded',
        note: override.note || 'Not included / Waived',
      };
    }
    // mode === 'charge'
    const unitKind: CostCalcMode =
      override.unit === 'per_area'
        ? 'per_area'
        : override.unit === 'percent_of_base'
          ? 'percent_of_base'
          : override.unit === 'fixed'
            ? 'fixed'
            : item.calcMode;
    const rawAmt = Math.max(0, Number(override.amount) || 0);
    if (item.componentKey === 'floorRise') {
      if (unitKind === 'fixed') {
        return {
          ...item,
          calcMode: 'fixed',
          uom: 'FIXED',
          rate: rawAmt,
          componentMode: rawAmt > 0 ? 'charge' : 'excluded',
          note: override.note || `Fixed floor rise (${resolvedPlan})`,
        };
      }
      const effThreshold =
        override.thresholdFloor !== undefined
          ? Math.max(0, Math.round(override.thresholdFloor))
          : thresholdFloor;
      const effectiveChargeRate =
        effThreshold === 0 || isPlot || isVilla
          ? rawAmt
          : resolvedFloor >= effThreshold
            ? (resolvedFloor - effThreshold + 1) * rawAmt
            : 0;
      return {
        ...item,
        calcMode: 'per_area',
        uom,
        rate: effectiveChargeRate,
        componentMode:
          effectiveChargeRate > 0 ? 'charge' : rawAmt > 0 ? 'excluded' : 'included',
        note:
          override.note ||
          (effThreshold === 0
            ? `Floor rise @ ${rawAmt}/${uom}`
            : `Floor rise ${rawAmt}/${uom}/floor from Floor ${effThreshold}`),
      };
    }

    if (unitKind === 'percent_of_base') {
      return {
        ...item,
        calcMode: 'percent_of_base',
        uom: '%',
        rate: rawAmt,
        componentMode: rawAmt > 0 ? 'charge' : 'excluded',
        note: override.note || `${rawAmt}% of agreement value (${resolvedPlan})`,
      };
    }

    return {
      ...item,
      calcMode: unitKind,
      uom: unitKind === 'per_area' ? uom : 'FIXED',
      rate: rawAmt,
      componentMode: rawAmt > 0 ? 'charge' : 'included',
      note:
        override.note ||
        `${unitKind === 'per_area' ? `${rawAmt}/${uom}` : 'Fixed'} (${resolvedPlan})`,
    };
  };

  // Apply explicit component & GST overrides first
  const overriddenKeys = new Set<string>();
  const itemsWithProfileOverrides = items.map((item) => {
    const override = resolveOverrideForItem(item);
    if (override) {
      overriddenKeys.add(item.id);
      return applyComponentOverride(item, override);
    }
    if (
      item.id === 'gst' &&
      activeProfile.gstPct !== undefined &&
      Number.isFinite(activeProfile.gstPct)
    ) {
      const gstOverride = Math.max(0, Number(activeProfile.gstPct));
      return {
        ...item,
        rate: gstOverride,
        componentMode: gstOverride > 0 ? ('charge' as const) : ('excluded' as const),
        note:
          gstOverride === 0
            ? `0% GST (Exempt / Waived for ${resolvedPlan})`
            : `${gstOverride}% GST (${resolvedPlan})`,
      };
    }
    return item;
  });

  let finalItems = itemsWithProfileOverrides;

  const computeBaseItemMoney = (item: EditableCostLineItem) =>
    item.calcMode === 'per_area'
      ? Math.round((Number(item.qtyOrArea) || 0) * (Number(item.rate) || 0))
      : Math.round(Number(item.rate) || 0);

  if (isResale) {
    const explicitChargedAddons = itemsWithProfileOverrides
      .filter((i) => i.section === 'base' && i.id !== 'base-price' && overriddenKeys.has(i.id))
      .reduce((acc, item) => acc + computeBaseItemMoney(item), 0);

    const resaleBaseTotal =
      activeProfile.baseRatePerSqFt && activeProfile.baseRatePerSqFt > 0
        ? Math.round(activeProfile.baseRatePerSqFt * billingArea) + explicitChargedAddons
        : activeProfile.totalPackagePrice && activeProfile.totalPackagePrice > 0
          ? activeProfile.totalPackagePrice
          : activePlanQuote?.totalPrice ||
            (activePlanQuote?.ratePerSqFt
              ? Math.round(activePlanQuote.ratePerSqFt * billingArea)
              : 0) ||
            (unit?.price && unit.price > 0 ? unit.price : 0) ||
            resolvedConfig?.allInclusivePrice ||
            property.minPrice ||
            Math.round(baseRate * billingArea);
    const remainingResaleBase = Math.max(0, resaleBaseTotal - explicitChargedAddons);
    const resaleRate =
      activeProfile.baseRatePerSqFt && activeProfile.baseRatePerSqFt > 0
        ? activeProfile.baseRatePerSqFt
        : Math.round(remainingResaleBase / Math.max(1, billingArea));

    const hasExplicitGst =
      activeProfile.gstPct !== undefined && Number.isFinite(activeProfile.gstPct);

    finalItems = itemsWithProfileOverrides.map((item) => {
      if (item.id === 'base-price') {
        return {
          ...item,
          label: 'RESALE DEAL VALUE',
          rate: resaleRate,
          calcMode: 'per_area',
          componentMode: 'charge',
          note: unit?.notes || 'Agreed secondary resale consideration',
        };
      }
      if (item.section === 'base') {
        if (overriddenKeys.has(item.id)) return item;
        return {
          ...item,
          rate: 0,
          componentMode: 'included',
          note: 'Included in resale asking price',
        };
      }
      if (item.id === 'gst') {
        if (overriddenKeys.has('gst') || hasExplicitGst) return item;
        return {
          ...item,
          rate: 0,
          componentMode: 'excluded',
          note: '0% (GST exempt on secondary resale)',
        };
      }
      if (item.id === 'maintenance') {
        if (overriddenKeys.has('maintenance')) return item;
        return {
          ...item,
          rate: 0,
          taxPct: 0,
          componentMode: 'excluded',
          note: 'Payable directly to society monthly',
        };
      }
      if (item.id === 'corpus-fund') {
        if (overriddenKeys.has('corpus-fund')) return item;
        return {
          ...item,
          rate: 0,
          componentMode: 'excluded',
          note: 'Paid by original allottee (society transfer fees extra if any)',
        };
      }
      if (item.id === 'legal-doc') {
        if (overriddenKeys.has('legal-doc')) return item;
        return {
          ...item,
          note: 'Resale sale deed, EC & society NOC documentation',
        };
      }
      return item;
    });
  } else if (unit || activeProfile.baseRatePerSqFt || activeProfile.totalPackagePrice) {
    const hasProfileBaseRate = Boolean(
      activeProfile.baseRatePerSqFt && activeProfile.baseRatePerSqFt > 0
    );
    const hasProfileTotal = Boolean(
      activeProfile.totalPackagePrice && activeProfile.totalPackagePrice > 0
    );
    const hasCustomPlanTotal = Boolean(
      activePlanQuote?.totalPrice && activePlanQuote.totalPrice > 0
    );
    const hasCustomPlanRate = Boolean(
      activePlanQuote?.ratePerSqFt && activePlanQuote.ratePerSqFt > 0
    );
    const hasSheetRate = Boolean(
      notesPricing.sheetRatePerSqFt && notesPricing.sheetRatePerSqFt > 0
    );

    const templateBasePrice = itemsWithProfileOverrides
      .filter((i) => i.section === 'base')
      .reduce((acc, item) => {
        const amt = computeBaseItemMoney(item);
        return acc + amt + Math.round(amt * ((item.taxPct || 0) / 100));
      }, 0);

    const hasDifferentUnitPrice =
      Boolean(unit && unit.price > 0) &&
      (sellerType !== 'Builder Unit' ||
        (Boolean(unit?.isPersisted) &&
          Math.abs((unit?.price || 0) - templateBasePrice) >
            Math.max(150000, templateBasePrice * 0.025)));

    const hasExplicitUnitRate = Boolean(
      unitProfile.baseRatePerSqFt && unitProfile.baseRatePerSqFt > 0
    );
    const hasTowerPlanRate = Boolean(
      sellerType === 'Builder Unit' &&
        towerRateInfo.isPlanSpecific &&
        towerRateInfo.rate &&
        towerRateInfo.rate > 0
    );

    if (hasExplicitUnitRate) {
      const targetRate = unitProfile.baseRatePerSqFt!;
      finalItems = itemsWithProfileOverrides.map((item) =>
        item.id === 'base-price'
          ? {
              ...item,
              rate: targetRate,
              note: `${sellerType} (${resolvedPlan}) rate`,
            }
          : item
      );
    } else if (hasTowerPlanRate) {
      const targetRate = towerRateInfo.rate!;
      finalItems = itemsWithProfileOverrides.map((item) =>
        item.id === 'base-price'
          ? {
              ...item,
              rate: targetRate,
              note: `${towerRateInfo.towerSpec?.name || resolvedTower} Builder (${resolvedPlan}) rate`,
            }
          : item
      );
    } else if (hasProfileBaseRate) {
      const targetRate = activeProfile.baseRatePerSqFt!;
      finalItems = itemsWithProfileOverrides.map((item) =>
        item.id === 'base-price'
          ? {
              ...item,
              rate: targetRate,
              note: `${sellerType} (${resolvedPlan}) rate`,
            }
          : item
      );
    } else if (hasCustomPlanRate) {
      const targetRate = activePlanQuote!.ratePerSqFt!;
      finalItems = itemsWithProfileOverrides.map((item) =>
        item.id === 'base-price'
          ? {
              ...item,
              rate: targetRate,
              note: `${sellerType} (${resolvedPlan}) quoted rate`,
            }
          : item
      );
    } else if (
      hasProfileTotal ||
      hasCustomPlanTotal ||
      hasDifferentUnitPrice
    ) {
      if (
        !hasProfileTotal &&
        !hasCustomPlanTotal &&
        hasSheetRate &&
        notesPricing.sheetRatePerSqFt
      ) {
        const targetRate = notesPricing.sheetRatePerSqFt;
        finalItems = itemsWithProfileOverrides.map((item) =>
          item.id === 'base-price'
            ? {
                ...item,
                rate: targetRate,
                note: `${sellerType} sheet rate`,
              }
            : item
        );
      } else {
        const targetQuotedTotal =
          activeProfile.totalPackagePrice ||
          activePlanQuote?.totalPrice ||
          unit?.price ||
          0;
        const fixedAddonsSum = itemsWithProfileOverrides
          .filter((i) => i.section === 'base' && i.id !== 'base-price')
          .reduce((acc, item) => acc + computeBaseItemMoney(item), 0);

        const explicitAddonsSum = itemsWithProfileOverrides
          .filter(
            (i) =>
              i.section === 'base' &&
              i.id !== 'base-price' &&
              overriddenKeys.has(i.id)
          )
          .reduce((acc, item) => acc + computeBaseItemMoney(item), 0);

        const remainingForBase = targetQuotedTotal - fixedAddonsSum;
        if (remainingForBase >= Math.round(targetQuotedTotal * 0.55) && billingArea > 0) {
          const calibratedRate = Math.round(remainingForBase / billingArea);
          finalItems = itemsWithProfileOverrides.map((item) =>
            item.id === 'base-price'
              ? {
                  ...item,
                  rate: calibratedRate,
                  note: `${sellerType} (${resolvedPlan}) base rate`,
                }
              : item
          );
        } else {
          // If unit quoted price is lower than project template + addons, keep any EXPLICITLY overridden unit addons and bundle non-explicit project defaults
          const remainingAfterExplicit = Math.max(
            0,
            targetQuotedTotal - explicitAddonsSum
          );
          const pureRate = Math.round(
            remainingAfterExplicit / Math.max(1, billingArea)
          );
          finalItems = itemsWithProfileOverrides.map((item) => {
            if (item.id === 'base-price') {
              return {
                ...item,
                rate: pureRate,
                note: `${sellerType} (${resolvedPlan}) package price`,
              };
            }
            if (item.section === 'base') {
              if (overriddenKeys.has(item.id)) return item;
              return {
                ...item,
                rate: 0,
                componentMode: 'included',
                note: 'Included in quoted unit price',
              };
            }
            return item;
          });
        }
      }
    }
  }

  const paymentSchedule: ComputedPaymentMilestone[] = buildPaymentScheduleForPlan(
    resolvedPlan,
    cs.paymentSchedule,
    sellerType
  );

  const resolvedOwnerName = (ownerName ?? unit?.ownerName ?? '').trim() || undefined;
  const resolvedPhaseName = resolvedTowerSpec?.phaseName?.trim() || undefined;
  const resolvedTowerRera = resolvedTowerSpec?.reraId?.trim() || undefined;
  const resolvedTowerCompletion = resolvedTowerSpec?.completionDate?.trim() || undefined;
  const resolvedReraId = resolvedTowerRera || property.reraId || 'Pending / On Request';

  const finalGstItem = finalItems.find((i) => i.id === 'gst');
  const gstStatusRemark =
    finalGstItem?.componentMode === 'included'
      ? 'GST included in quoted all-inclusive price'
      : finalGstItem?.componentMode === 'charge' && finalGstItem.rate > 0
        ? `${finalGstItem.rate}% GST applicable`
        : 'GST exempt / not charged';

  const now = new Date();
  const validUntil = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);

  const remarks = isResale
    ? `Secondary resale transfer${resolvedOwnerName ? ` (${resolvedOwnerName})` : ''} — ${gstStatusRemark}; registration & stamp duty payable at actuals.`
    : sellerType !== 'Builder Unit'
      ? `${sellerType}${resolvedOwnerName ? ` (${resolvedOwnerName})` : ''} allotment (${resolvedPlan} plan) — Statutory taxes (GST, Stamp Duty & Registration) subject to prevailing rates at registration.`
      : 'Government statutory taxes (GST, Stamp Duty & Registration) are subject to prevailing rates at the time of registration. Prices valid for 15 days from quotation date.';

  return recalculateCostSheetDocument({
    quoteNumber: generateQuoteNumber(property.id, resolvedUnitNo),
    generatedDate: formatShortDate(now),
    validUntilDate: formatShortDate(validUntil),
    propertyId: property.id,
    propertyTitle: property.title,
    developer: property.developer,
    propertyType: property.propertyType,
    possessionStatus: property.possessionStatus,
    reraId: resolvedReraId,
    address: property.address,
    locality: property.locality,
    city: property.city,
    currency: property.currency || 'INR',
    towerName: resolvedTower,
    ...(resolvedPhaseName ? { phaseName: resolvedPhaseName } : {}),
    ...(resolvedTowerRera ? { towerReraId: resolvedTowerRera } : {}),
    ...(resolvedTowerCompletion ? { towerCompletionDate: resolvedTowerCompletion } : {}),
    unitNumber: resolvedUnitNo,
    floorNumber: resolvedFloor,
    configId: resolvedConfig?.id || '',
    configLabel,
    bhk,
    areaSqFt,
    carpetAreaSqFt,
    plotSizeSqYards: plotSqYards,
    facing,
    isCornerUnit,
    clientName: clientName.trim(),
    clientPhone: clientPhone.trim(),
    preparedBy,
    remarks,
    items: finalItems,
    paymentSchedule,
    totalBasePrice: 0,
    totalStatutoryCharges: 0,
    totalUnitCost: 0,
    totalPossessionCharges: 0,
    grandTotalPayable: 0,
    effectiveRatePerSqFt: 0,
    sellerType,
    ...(resolvedOwnerName ? { ownerName: resolvedOwnerName } : {}),
    paymentPlanUsed: resolvedPlan,
  });
}

function drawPdfHeader(
  pdf: jsPDF,
  doc: GeneratedCostSheetDocument,
  pageNum: number
): number {
  const pageWidth = pdf.internal.pageSize.getWidth();
  // Dark architectural slate header band
  pdf.setFillColor(15, 23, 42); // slate-950
  pdf.rect(0, 0, pageWidth, 26, 'F');

  // Teal accent rule at bottom of header
  pdf.setFillColor(15, 118, 110); // teal-700
  pdf.rect(0, 26, pageWidth, 1.8, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text('SIRINAVA ESTATES', 14, 11.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(203, 213, 225); // slate-300
  pdf.text(
    `${doc.propertyTitle.toUpperCase()}  |  OFFICIAL UNIT COST SHEET`,
    14,
    18.5
  );

  // Right metadata in header
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(94, 234, 212); // teal-300
  pdf.text(`QUOTE # ${doc.quoteNumber}`, pageWidth - 14, 11.5, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(203, 213, 225);
  pdf.text(
    `Date: ${doc.generatedDate}  |  Valid: ${doc.validUntilDate}${pageNum > 1 ? `  |  Page ${pageNum}` : ''}`,
    pageWidth - 14,
    18.5,
    { align: 'right' }
  );

  return 34;
}

export function createCostSheetPdfInstance(doc: GeneratedCostSheetDocument): jsPDF {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  let pageNum = 1;

  let y = drawPdfHeader(pdf, doc, pageNum);

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 18) {
      pdf.addPage();
      pageNum += 1;
      y = drawPdfHeader(pdf, doc, pageNum);
    }
  };

  // Project & Unit Summary Card
  pdf.setFillColor(248, 250, 252); // slate-50
  pdf.setDrawColor(226, 232, 240); // slate-200
  pdf.roundedRect(marginX, y, contentWidth, 31, 2, 2, 'FD');

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(doc.propertyTitle, marginX + 4, y + 6.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    `${doc.developer}  |  ${doc.locality}, ${doc.city}  |  RERA: ${doc.reraId}${doc.towerCompletionDate ? `  |  Handover: ${doc.towerCompletionDate}` : ''}`,
    marginX + 4,
    y + 11.5
  );

  // Horizontal divider inside card
  pdf.setDrawColor(226, 232, 240);
  pdf.line(marginX + 4, y + 14.5, marginX + contentWidth - 4, y + 14.5);

  const areaLine = doc.plotSizeSqYards
    ? `${doc.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds (${doc.areaSqFt.toLocaleString('en-IN')} SFT)`
    : `${doc.areaSqFt.toLocaleString('en-IN')} SFT (Carpet: ${doc.carpetAreaSqFt.toLocaleString('en-IN')} SFT)`;

  const metaCols = [
    {
      label: 'PHASE / TOWER',
      value: `${doc.towerName}${doc.phaseName ? ` (${doc.phaseName})` : ''}`,
    },
    {
      label: 'UNIT & OWNER / SELLER',
      value: `${doc.unitNumber}${doc.floorNumber > 0 ? ` · Flr ${doc.floorNumber}` : ''}${doc.sellerType ? ` · ${doc.sellerType}` : ''}${doc.ownerName ? ` (${doc.ownerName})` : ''}`,
    },
    {
      label: 'CONFIG & PLAN',
      value: `${doc.bhk} · ${doc.facing}${doc.paymentPlanUsed ? ` · ${doc.paymentPlanUsed}` : ''}`,
    },
    { label: 'SALEABLE AREA', value: areaLine },
  ];

  const colW = (contentWidth - 8) / 4;
  metaCols.forEach((col, i) => {
    const cx = marginX + 4 + i * colW;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(col.label, cx, y + 19.5);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(15, 23, 42);
    const clipped = pdf.splitTextToSize(col.value, colW - 3)[0] || col.value;
    pdf.text(clipped, cx, y + 25.5);
  });

  y += 35;

  // Optional Client Row
  if (doc.clientName || doc.clientPhone) {
    pdf.setFillColor(240, 253, 250); // teal-50
    pdf.setDrawColor(153, 246, 228); // teal-200
    pdf.roundedRect(marginX, y, contentWidth, 9.5, 1.5, 1.5, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(17, 94, 89); // teal-800
    const clientLine = [
      doc.clientName ? `Prepared For: ${doc.clientName}` : null,
      doc.clientPhone ? `Contact: ${doc.clientPhone}` : null,
      doc.preparedBy ? `Advisor: ${doc.preparedBy}` : null,
    ]
      .filter(Boolean)
      .join('   |   ');
    pdf.text(clientLine, marginX + 4, y + 6);
    y += 13;
  }

  // Table column X coordinates (contentWidth = 182mm)
  const colItemX = marginX + 2;
  const colUomX = marginX + 76;
  const colAreaX = marginX + 97;
  const colRateX = marginX + 123;
  const colTaxX = marginX + 144;
  const colAmtX = marginX + contentWidth - 2;

  const drawTableHeader = () => {
    pdf.setFillColor(241, 245, 249); // slate-100
    pdf.setDrawColor(203, 213, 225);
    pdf.rect(marginX, y, contentWidth, 7.5, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(51, 65, 85);
    pdf.text('ITEMS / PARTICULARS', colItemX, y + 5);
    pdf.text('UOM', colUomX, y + 5, { align: 'center' });
    pdf.text('AREA / QTY', colAreaX, y + 5, { align: 'right' });
    pdf.text('RATE / %', colRateX, y + 5, { align: 'right' });
    pdf.text('TAX %', colTaxX, y + 5, { align: 'right' });
    pdf.text('AMOUNT', colAmtX, y + 5, { align: 'right' });
    y += 7.5;
  };

  drawTableHeader();

  const drawSectionBanner = (title: string) => {
    ensureSpace(8);
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(marginX, y, contentWidth, 6.2, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.3);
    pdf.setTextColor(15, 118, 110); // teal-700
    pdf.text(title, colItemX, y + 4.3);
    y += 6.2;
  };

  const drawItemRow = (item: EditableCostLineItem, idx: number) => {
    const rowH = 6.5;
    if (y + rowH > pageHeight - 18) {
      pdf.addPage();
      pageNum += 1;
      y = drawPdfHeader(pdf, doc, pageNum);
      drawTableHeader();
    }

    if (idx % 2 === 1) {
      pdf.setFillColor(252, 253, 255);
      pdf.rect(marginX, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(241, 245, 249);
    pdf.line(marginX, y + rowH, marginX + contentWidth, y + rowH);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(15, 23, 42);
    const labelClipped = pdf.splitTextToSize(item.label, 68)[0] || item.label;
    pdf.text(labelClipped, colItemX, y + 4.5);

    pdf.setTextColor(71, 85, 105);
    pdf.text(item.uom, colUomX, y + 4.5, { align: 'center' });

    const qtyDisplay =
      item.calcMode === 'fixed' || item.calcMode === 'percent_of_base'
        ? '—'
        : item.qtyOrArea.toLocaleString('en-IN');
    pdf.text(qtyDisplay, colAreaX, y + 4.5, { align: 'right' });

    const rateDisplay =
      item.calcMode === 'percent_of_base'
        ? `${item.rate}%`
        : item.calcMode === 'fixed'
          ? item.rate > 0
            ? formatCurrencyPdf(item.rate, doc.currency)
            : '0'
          : item.rate > 0
            ? item.rate.toLocaleString('en-IN')
            : '0';
    pdf.text(rateDisplay, colRateX, y + 4.5, { align: 'right' });

    pdf.text(item.taxPct > 0 ? `${item.taxPct}%` : '—', colTaxX, y + 4.5, {
      align: 'right',
    });

    const amountDisplay =
      item.amount > 0
        ? formatCurrencyPdf(item.amount, doc.currency)
        : item.componentMode === 'included'
          ? 'Included'
          : item.componentMode === 'excluded'
            ? 'Not Incl.'
            : formatCurrencyPdf(item.amount, doc.currency);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(
      item.amount === 0 && item.componentMode === 'included' ? 15 : 15,
      item.amount === 0 && item.componentMode === 'included' ? 118 : 23,
      item.amount === 0 && item.componentMode === 'included' ? 110 : 42
    );
    pdf.text(amountDisplay, colAmtX, y + 4.5, {
      align: 'right',
    });

    y += rowH;
  };

  const drawSubtotalRow = (
    label: string,
    amount: number,
    variant: 'subtotal' | 'grand'
  ) => {
    ensureSpace(9);
    const rowH = variant === 'grand' ? 8.5 : 7.2;
    if (variant === 'grand') {
      pdf.setFillColor(15, 118, 110); // teal-700
      pdf.rect(marginX, y, contentWidth, rowH, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(9);
    } else {
      pdf.setFillColor(240, 253, 250); // teal-50
      pdf.setDrawColor(153, 246, 228);
      pdf.rect(marginX, y, contentWidth, rowH, 'FD');
      pdf.setTextColor(17, 94, 89);
      pdf.setFontSize(8.2);
    }
    pdf.setFont('helvetica', 'bold');
    pdf.text(label, colItemX, y + (variant === 'grand' ? 5.7 : 4.9));
    pdf.text(
      formatCurrencyPdf(amount, doc.currency),
      colAmtX,
      y + (variant === 'grand' ? 5.7 : 4.9),
      { align: 'right' }
    );
    y += rowH;
  };

  const baseItems = doc.items.filter((i) => i.section === 'base');
  const statutoryItems = doc.items.filter((i) => i.section === 'statutory');
  const possessionItems = doc.items.filter((i) => i.section === 'possession');

  drawSectionBanner('A. BASE PRICE & PREFERENTIAL CHARGES');
  baseItems.forEach((item, idx) => drawItemRow(item, idx));
  drawSubtotalRow('TOTAL BASE PRICE (AGREEMENT VALUE)', doc.totalBasePrice, 'subtotal');

  drawSectionBanner('B. STATUTORY TAXES & REGISTRATION');
  statutoryItems.forEach((item, idx) => drawItemRow(item, idx));
  drawSubtotalRow('TOTAL FLAT / UNIT COST', doc.totalUnitCost, 'subtotal');

  drawSectionBanner('C. POSSESSION, LEGAL & MAINTENANCE CHARGES');
  possessionItems.forEach((item, idx) => drawItemRow(item, idx));
  drawSubtotalRow('TOTAL ALL-INCLUSIVE PAYABLE COST', doc.grandTotalPayable, 'grand');

  y += 6;

  // Section D: Payment Schedule
  if (doc.paymentSchedule.length > 0) {
    ensureSpace(22);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    pdf.text('D. CONSTRUCTION-LINKED PAYMENT SCHEDULE (ON BASE AGREEMENT VALUE)', marginX, y + 4);
    y += 7;

    pdf.setFillColor(241, 245, 249);
    pdf.setDrawColor(203, 213, 225);
    pdf.rect(marginX, y, contentWidth, 6.8, 'FD');
    pdf.setFontSize(7.2);
    pdf.setTextColor(51, 65, 85);
    pdf.text('MILESTONE STAGE', marginX + 2, y + 4.6);
    pdf.text('DUE %', marginX + 106, y + 4.6, { align: 'right' });
    pdf.text('EST. AMOUNT', marginX + 140, y + 4.6, { align: 'right' });
    pdf.text('REMARKS', marginX + 144, y + 4.6);
    y += 6.8;

    doc.paymentSchedule.forEach((ms, idx) => {
      ensureSpace(7);
      const rowH = 6.2;
      if (idx % 2 === 1) {
        pdf.setFillColor(250, 252, 254);
        pdf.rect(marginX, y, contentWidth, rowH, 'F');
      }
      pdf.setDrawColor(241, 245, 249);
      pdf.line(marginX, y + rowH, marginX + contentWidth, y + rowH);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.6);
      pdf.setTextColor(15, 23, 42);
      pdf.text(pdf.splitTextToSize(ms.milestone, 88)[0] || ms.milestone, marginX + 2, y + 4.3);

      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(15, 118, 110);
      pdf.text(ms.percentageText, marginX + 106, y + 4.3, { align: 'right' });

      pdf.setTextColor(15, 23, 42);
      pdf.text(formatCurrencyPdf(ms.amount, doc.currency), marginX + 140, y + 4.3, {
        align: 'right',
      });

      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(100, 116, 139);
      pdf.text(pdf.splitTextToSize(ms.notes || '—', 36)[0] || '—', marginX + 144, y + 4.3);
      y += rowH;
    });

    y += 5;
  }

  // Notes & Signatory Footer
  ensureSpace(24);
  pdf.setDrawColor(226, 232, 240);
  pdf.line(marginX, y, marginX + contentWidth, y);
  y += 4;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text('TERMS & DISCLOSURES', marginX, y + 2);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(100, 116, 139);
  const remarkLines = pdf.splitTextToSize(doc.remarks, contentWidth - 52);
  pdf.text(remarkLines, marginX, y + 6);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.text('Prepared / Authorized By', marginX + contentWidth, y + 6, { align: 'right' });
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(15, 23, 42);
  pdf.text(doc.preparedBy || 'Sirinava Advisory Desk', marginX + contentWidth, y + 11, {
    align: 'right',
  });

  return pdf;
}

export function buildCostSheetFileName(doc: GeneratedCostSheetDocument): string {
  const cleanTitle = doc.propertyTitle
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const cleanUnit = doc.unitNumber
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${cleanTitle}_${cleanUnit}_Cost_Sheet.pdf`;
}

export function downloadCostSheetPdf(doc: GeneratedCostSheetDocument): void {
  const pdf = createCostSheetPdfInstance(doc);
  pdf.save(buildCostSheetFileName(doc));
}

export function createCostSheetPdfFile(doc: GeneratedCostSheetDocument): File {
  const pdf = createCostSheetPdfInstance(doc);
  const blob = pdf.output('blob');
  return new File([blob], buildCostSheetFileName(doc), {
    type: 'application/pdf',
  });
}

export function buildWhatsAppCostSheetText(
  doc: GeneratedCostSheetDocument,
  propertyUrl?: string
): string {
  const cur = doc.currency;
  const areaLabel = doc.plotSizeSqYards
    ? `${doc.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds (${doc.areaSqFt.toLocaleString('en-IN')} SFT)`
    : `${doc.areaSqFt.toLocaleString('en-IN')} SFT`;

  const nonZeroBaseLines = doc.items
    .filter(
      (i) =>
        i.section === 'base' &&
        (i.amount > 0 || (doc.sellerType && doc.sellerType !== 'Builder Unit' && i.componentMode === 'included'))
    )
    .map((i) =>
      i.amount > 0
        ? `  • ${i.label}: ${formatCurrencyExact(i.amount, cur)}`
        : `  • ${i.label}: Included`
    );

  const nonZeroStatutoryLines = doc.items
    .filter(
      (i) => i.section === 'statutory' && (i.amount > 0 || i.componentMode === 'included')
    )
    .map((i) =>
      i.amount > 0
        ? `  • ${i.label} (${i.rate}%): ${formatCurrencyExact(i.amount, cur)}`
        : `  • ${i.label}: Included`
    );

  const nonZeroPossessionLines = doc.items
    .filter(
      (i) => i.section === 'possession' && (i.amount > 0 || i.componentMode === 'included')
    )
    .map((i) =>
      i.amount > 0
        ? `  • ${i.label}${i.taxPct > 0 ? ` (incl. ${i.taxPct}% GST)` : ''}: ${formatCurrencyExact(i.amount, cur)}`
        : `  • ${i.label}: Included`
    );

  const lines: string[] = [
    `*${doc.propertyTitle.toUpperCase()} — OFFICIAL COST SHEET*`,
    `Quote Ref: ${doc.quoteNumber} | Date: ${doc.generatedDate}`,
    doc.clientName ? `Prepared For: *${doc.clientName}*` : '',
    `RERA ID: ${doc.reraId}${doc.towerCompletionDate ? ` | Handover: ${doc.towerCompletionDate}` : ''}`,
    '',
    `*UNIT DETAILS*`,
    `• Tower/Cluster: ${doc.towerName}${doc.phaseName ? ` (${doc.phaseName})` : ''}`,
    `• Unit No: *${doc.unitNumber}*${doc.floorNumber > 0 ? ` (Floor ${doc.floorNumber})` : ''}`,
    doc.sellerType
      ? `• Seller / Owner: ${doc.sellerType}${doc.ownerName ? ` · ${doc.ownerName}` : ''}${doc.paymentPlanUsed ? ` (${doc.paymentPlanUsed} Plan)` : ''}`
      : '',
    `• Config: ${doc.bhk} | Facing: ${doc.facing}${doc.isCornerUnit ? ' (Corner)' : ''}`,
    `• Area: ${areaLabel}`,
    '',
    `*A. BASE & PREFERENTIAL CHARGES*`,
    ...nonZeroBaseLines,
    `*Total Base Price:* *${formatCurrencyExact(doc.totalBasePrice, cur)}*`,
    '',
    `*B. STATUTORY TAXES & REGISTRATION*`,
    ...(nonZeroStatutoryLines.length > 0
      ? nonZeroStatutoryLines
      : ['  • Exempt / As applicable']),
    `*Total Unit Cost:* *${formatCurrencyExact(doc.totalUnitCost, cur)}*`,
    '',
    `*C. POSSESSION, LEGAL & MAINTENANCE*`,
    ...(nonZeroPossessionLines.length > 0
      ? nonZeroPossessionLines
      : ['  • Nil / At actuals']),
    '',
    `*TOTAL ALL-INCLUSIVE COST: ${formatCurrencyExact(doc.grandTotalPayable, cur)}*`,
    `(Effective Rate: ${formatCurrencyExact(doc.effectiveRatePerSqFt, cur)}/${doc.plotSizeSqYards ? 'Sq.Yd' : 'SFT'})`,
  ];

  if (propertyUrl) {
    lines.push('', `View Project Details: ${propertyUrl}`);
  }

  return lines.filter((l) => l !== undefined && l !== null).join('\n');
}

export function buildWhatsAppShareUrl(
  doc: GeneratedCostSheetDocument,
  propertyUrl?: string,
  targetPhone?: string
): string {
  const message = buildWhatsAppCostSheetText(doc, propertyUrl);
  const digits = (targetPhone || doc.clientPhone || '').replace(/[^\d]/g, '');
  const base = digits.length >= 10 ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

export function canSharePdfFileNatively(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File(['%PDF'], 'probe.pdf', { type: 'application/pdf' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function shareCostSheetPdfNatively(
  doc: GeneratedCostSheetDocument,
  propertyUrl?: string
): Promise<'shared' | 'unsupported' | 'cancelled'> {
  if (!canSharePdfFileNatively()) {
    return 'unsupported';
  }
  try {
    const file = createCostSheetPdfFile(doc);
    await navigator.share({
      title: `${doc.propertyTitle} — Unit ${doc.unitNumber} Cost Sheet`,
      text: buildWhatsAppCostSheetText(doc, propertyUrl),
      files: [file],
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
