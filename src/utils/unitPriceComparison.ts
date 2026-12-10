import {
  CostComponentInclusionMode,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UnitSellerCategory,
} from '../types/property';
import {
  buildGeneratedCostSheet,
  CostCalcMode,
  EditableCostLineItem,
  GeneratedCostSheetDocument,
  parseUnitNotesPricing,
  resolveTowerSpec,
} from './costSheetGenerator';

export type ComparisonPresetId =
  | 'landlord_builder_resale'
  | 'investor_builder_resale'
  | 'builder_vs_resale'
  | 'unit_variants';

export interface ComparisonCashflowSplit {
  upfrontPct: number;
  upfrontAmount: number;
  constructionPct: number;
  constructionAmount: number;
  handoverPct: number;
  handoverAmount: number;
}

export interface ComparisonComponentCell {
  mode: CostComponentInclusionMode;
  amount: number;
  rate: number;
  calcMode: CostCalcMode;
  uom: string;
  note: string;
}

export interface UnitPlanQuoteSummary {
  plan: PaymentPlanOption;
  isSupportedByUnit: boolean;
  totalBasePrice: number;
  grandTotalPayable: number;
  effectiveRatePerSqFt: number;
  upfrontAmount: number;
  upfrontPct: number;
  hasExplicitPlanQuote: boolean;
}

export interface UnitComparisonColumnData {
  unit: PropertyUnitItem;
  sellerType: UnitSellerCategory;
  activePlan: PaymentPlanOption;
  unitSupportedPlans: PaymentPlanOption[];
  isPlanOfferedByUnit: boolean;
  hasExplicitPlanQuote: boolean;
  doc: GeneratedCostSheetDocument;
  baseItemRate: number;
  baseItemAmount: number;
  addonsAmount: number;
  components: {
    basePrice: ComparisonComponentCell;
    floorRise: ComparisonComponentCell;
    facing: ComparisonComponentCell;
    corner: ComparisonComponentCell;
    view: ComparisonComponentCell;
    cornerView: ComparisonComponentCell;
    amenities: ComparisonComponentCell;
    carParking: ComparisonComponentCell;
    clubhouse: ComparisonComponentCell;
    infra: ComparisonComponentCell;
  };
  gstAmount: number;
  gstRate: number;
  gstCell: ComparisonComponentCell;
  registrationAmount: number;
  registrationRate: number;
  registrationCell: ComparisonComponentCell;
  legalAmount: number;
  legalCell: ComparisonComponentCell;
  maintenanceAmount: number;
  maintenanceCell: ComparisonComponentCell;
  corpusAmount: number;
  corpusCell: ComparisonComponentCell;
  cashflow: ComparisonCashflowSplit;
  allPlanSummaries: UnitPlanQuoteSummary[];
}

export function normalizeUnitMatchKey(raw?: string): string {
  return (raw || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function toComponentCell(
  item: EditableCostLineItem | undefined,
  fallbackMode: CostComponentInclusionMode = 'excluded'
): ComparisonComponentCell {
  if (!item) {
    return {
      mode: fallbackMode,
      amount: 0,
      rate: 0,
      calcMode: 'fixed',
      uom: 'FIXED',
      note: '',
    };
  }
  const amount = Math.round(Number(item.amount) || 0);
  const mode: CostComponentInclusionMode =
    amount > 0 ? 'charge' : item.componentMode || fallbackMode;
  return {
    mode,
    amount,
    rate: Number(item.rate) || 0,
    calcMode: item.calcMode,
    uom: item.uom,
    note: item.note || '',
  };
}

function mergeTwoComponentCells(
  a: ComparisonComponentCell,
  b: ComparisonComponentCell
): ComparisonComponentCell {
  const amount = a.amount + b.amount;
  const mode: CostComponentInclusionMode =
    amount > 0
      ? 'charge'
      : a.mode === 'included' || b.mode === 'included'
        ? 'included'
        : 'excluded';
  const noteParts = [
    a.amount > 0 ? `${a.note || 'Corner'}` : a.mode === 'included' ? 'Corner incl.' : '',
    b.amount > 0 ? `${b.note || 'View'}` : b.mode === 'included' ? 'View incl.' : '',
  ].filter(Boolean);
  const activePrimary = a.amount > 0 ? a : b;
  return {
    mode,
    amount,
    rate: a.calcMode === b.calcMode ? a.rate + b.rate : amount,
    calcMode: a.calcMode === b.calcMode ? activePrimary.calcMode : 'fixed',
    uom: a.calcMode === b.calcMode ? activePrimary.uom : 'FIXED',
    note: noteParts.join(' · ') || a.note || b.note,
  };
}

export function getCashflowSplitForDoc(
  doc: GeneratedCostSheetDocument
): ComparisonCashflowSplit {
  let upfrontPct = 0;
  let upfrontAmount = 0;
  let constructionPct = 0;
  let constructionAmount = 0;
  let handoverPct = 0;
  let handoverAmount = 0;

  for (const ms of doc.paymentSchedule) {
    const hay = `${ms.milestone} ${ms.notes}`.toLowerCase();
    const pct = Number(ms.percentageNum) || 0;
    const amt = Number(ms.amount) || 0;

    if (
      /\b(handover|possession|oc\b|completion|superstructure|remaining|final|sale\s*deed\s*&\s*registration)\b/.test(
        hay
      ) &&
      !/\b(booking|token|allotment|within\s*30|within\s*45|one[\s-]*time)\b/.test(hay)
    ) {
      handoverPct += pct;
      handoverAmount += amt;
    } else if (
      /\b(booking|token|allotment|agreement|one[\s-]*time|30[\s–-]*45|down)\b/.test(
        hay
      ) &&
      !/\b(loan|slab|monthly|installment|plinth|construction)\b/.test(hay)
    ) {
      upfrontPct += pct;
      upfrontAmount += amt;
    } else {
      constructionPct += pct;
      constructionAmount += amt;
    }
  }

  return {
    upfrontPct: Math.round(upfrontPct * 10) / 10,
    upfrontAmount: Math.round(upfrontAmount),
    constructionPct: Math.round(constructionPct * 10) / 10,
    constructionAmount: Math.round(constructionAmount),
    handoverPct: Math.round(handoverPct * 10) / 10,
    handoverAmount: Math.round(handoverAmount),
  };
}

export function getUnitSupportedPlans(
  unit: PropertyUnitItem,
  property: PropertyRecord
): PaymentPlanOption[] {
  return sanitizePaymentPlansList(
    unit.paymentPlans,
    sanitizePaymentPlansList(property.paymentPlans, ['Flexible'])
  );
}

export function buildUnitComparisonColumn(params: {
  property: PropertyRecord;
  unit: PropertyUnitItem;
  planOverride?: PaymentPlanOption | 'native';
}): UnitComparisonColumnData {
  const { property, unit, planOverride = 'native' } = params;
  const sellerType: UnitSellerCategory = unit.sellerType || 'Builder Unit';
  const unitSupportedPlans = getUnitSupportedPlans(unit, property);
  const projectPlans = sanitizePaymentPlansList(property.paymentPlans, ['Flexible']);

  const activePlan: PaymentPlanOption =
    planOverride === 'native'
      ? unitSupportedPlans[0] || projectPlans[0] || 'Flexible'
      : planOverride;

  const isPlanOfferedByUnit =
    planOverride === 'native' || unitSupportedPlans.includes(activePlan);

  const matchedConfig = property.flatConfigs.find(
    (c) =>
      c.id === unit.configId ||
      c.label.toLowerCase() === unit.configLabel.toLowerCase()
  );

  const doc = buildGeneratedCostSheet({
    property,
    unit,
    config: matchedConfig,
    towerName: unit.blockName,
    unitNumber: unit.unitNumber,
    floorNumber: unit.floorNumber,
    paymentPlan: activePlan,
  });

  const towerSpec =
    sellerType === 'Builder Unit'
      ? resolveTowerSpec(property, unit.blockName)
      : undefined;
  const notesParsed = parseUnitNotesPricing(unit.notes, property.currency || 'INR');
  const hasExplicitPlanQuote = Boolean(
    notesParsed.planQuotes[activePlan] ||
      unit.pricingMatrix?.byPlan?.[activePlan] ||
      (sellerType === 'Builder Unit' &&
        (property.costSheet?.builderPlanPricing?.[activePlan] ||
          (towerSpec?.planBaseRates?.[activePlan] &&
            towerSpec.planBaseRates[activePlan]! > 0)))
  );

  const findItem = (id: string) => doc.items.find((i) => i.id === id);
  const baseItem = findItem('base-price');
  const floorRiseItem = findItem('high-rise');
  const facingItem = findItem('facing-charges');
  const cornerItem = findItem('corner-premium');
  const viewItem = findItem('premium-view');
  const amenitiesItem = findItem('amenities');
  const carParkingItem = findItem('car-parking');
  const clubhouseItem = findItem('clubhouse');
  const infraItem = findItem('infra');
  const evItem = findItem('ev-charging');

  const cornerCell = toComponentCell(cornerItem, 'excluded');
  const viewCell = toComponentCell(viewItem, 'excluded');
  const infraRawCell = toComponentCell(infraItem, 'excluded');
  const evCell = toComponentCell(evItem, 'excluded');
  const combinedInfraCell: ComparisonComponentCell =
    evCell.amount > 0
      ? mergeTwoComponentCells(infraRawCell, evCell)
      : infraRawCell;

  const addonsAmount = doc.items
    .filter((i) => i.section === 'base' && i.id !== 'base-price')
    .reduce((sum, i) => sum + i.amount, 0);
  const gstItem = findItem('gst');
  const regItem = findItem('registration');
  const legalItem = findItem('legal-doc');
  const maintItem = findItem('maintenance');
  const corpusItem = findItem('corpus-fund');

  const cashflow = getCashflowSplitForDoc(doc);

  // Build quick comparison across all distinct plans available on this project/unit
  const candidatePlans = Array.from(
    new Set<PaymentPlanOption>([...unitSupportedPlans, ...projectPlans])
  ).filter((p) => (PAYMENT_PLAN_OPTIONS as readonly string[]).includes(p));

  const allPlanSummaries: UnitPlanQuoteSummary[] = candidatePlans.map((plan) => {
    const planDoc =
      plan === activePlan
        ? doc
        : buildGeneratedCostSheet({
            property,
            unit,
            config: matchedConfig,
            towerName: unit.blockName,
            unitNumber: unit.unitNumber,
            floorNumber: unit.floorNumber,
            paymentPlan: plan,
          });
    const planFlow = getCashflowSplitForDoc(planDoc);
    return {
      plan,
      isSupportedByUnit: unitSupportedPlans.includes(plan),
      totalBasePrice: planDoc.totalBasePrice,
      grandTotalPayable: planDoc.grandTotalPayable,
      effectiveRatePerSqFt: planDoc.effectiveRatePerSqFt,
      upfrontAmount: planFlow.upfrontAmount,
      upfrontPct: planFlow.upfrontPct,
      hasExplicitPlanQuote: Boolean(
        notesParsed.planQuotes[plan] ||
          unit.pricingMatrix?.byPlan?.[plan] ||
          (sellerType === 'Builder Unit' &&
            (property.costSheet?.builderPlanPricing?.[plan] ||
              (towerSpec?.planBaseRates?.[plan] &&
                towerSpec.planBaseRates[plan]! > 0)))
      ),
    };
  });

  return {
    unit,
    sellerType,
    activePlan,
    unitSupportedPlans,
    isPlanOfferedByUnit,
    hasExplicitPlanQuote,
    doc,
    baseItemRate: baseItem?.rate || 0,
    baseItemAmount: baseItem?.amount || 0,
    addonsAmount,
    components: {
      basePrice: toComponentCell(baseItem, 'charge'),
      floorRise: toComponentCell(floorRiseItem, 'excluded'),
      facing: toComponentCell(facingItem, 'excluded'),
      corner: cornerCell,
      view: viewCell,
      cornerView: mergeTwoComponentCells(cornerCell, viewCell),
      amenities: toComponentCell(amenitiesItem, 'included'),
      carParking: toComponentCell(carParkingItem, 'included'),
      clubhouse: toComponentCell(clubhouseItem, 'included'),
      infra: combinedInfraCell,
    },
    gstAmount: gstItem?.amount || 0,
    gstRate: gstItem?.rate || 0,
    gstCell: toComponentCell(gstItem, sellerType === 'Resale' ? 'excluded' : 'charge'),
    registrationAmount: regItem?.amount || 0,
    registrationRate: regItem?.rate || 0,
    registrationCell: toComponentCell(regItem, 'charge'),
    legalAmount: legalItem?.amount || 0,
    legalCell: toComponentCell(legalItem, 'excluded'),
    maintenanceAmount: maintItem?.amount || 0,
    maintenanceCell: toComponentCell(maintItem, sellerType === 'Resale' ? 'excluded' : 'charge'),
    corpusAmount: corpusItem?.amount || 0,
    corpusCell: toComponentCell(corpusItem, sellerType === 'Resale' ? 'excluded' : 'charge'),
    cashflow,
    allPlanSummaries,
  };
}

function similarityScore(anchor: PropertyUnitItem, candidate: PropertyUnitItem): number {
  let score = 0;

  // Exact same unit number match takes highest precedence so e.g. Landlord A-1204
  // automatically picks Builder A-1204 with Builder pricing at comparison time.
  const unitKeyA = normalizeUnitMatchKey(anchor.unitNumber);
  const unitKeyB = normalizeUnitMatchKey(candidate.unitNumber);
  const blockA = normalizeUnitMatchKey(anchor.blockName);
  const blockB = normalizeUnitMatchKey(candidate.blockName);

  if (unitKeyA && unitKeyB) {
    if (unitKeyA === unitKeyB) {
      score += 6000;
      if (blockA && blockB && blockA === blockB) {
        score += 1500;
      }
    } else if (blockA && blockB && blockA === blockB) {
      const stripBlock = (u: string, b: string) =>
        b.length >= 2 && u.startsWith(b) ? u.slice(b.length) : u;
      if (stripBlock(unitKeyA, blockA) === stripBlock(unitKeyB, blockB)) {
        score += 5200;
      }
    }
  }

  if (candidate.status === 'available') score += 500;
  else if (candidate.status === 'reserved') score += 150;

  if (
    anchor.configId &&
    candidate.configId &&
    anchor.configId === candidate.configId
  ) {
    score += 350;
  }

  const bhkA = (anchor.bhk || '').trim().toLowerCase();
  const bhkB = (candidate.bhk || '').trim().toLowerCase();
  if (bhkA && bhkB && bhkA === bhkB) {
    score += 250;
  }

  const areaA = anchor.areaSqFt || 0;
  const areaB = candidate.areaSqFt || 0;
  if (areaA > 0 && areaB > 0) {
    const diffRatio = Math.abs(areaA - areaB) / Math.max(areaA, areaB);
    score += Math.max(0, Math.round(240 * (1 - diffRatio * 2.5)));
  }

  if (
    anchor.facing &&
    candidate.facing &&
    anchor.facing.toLowerCase() === candidate.facing.toLowerCase()
  ) {
    score += 45;
  }

  const floorDiff = Math.abs((anchor.floorNumber || 0) - (candidate.floorNumber || 0));
  score += Math.max(0, 30 - floorDiff * 2);

  if (candidate.price > 0) score += 20;

  return score;
}

function findBestUnitInCategory(
  units: PropertyUnitItem[],
  category: UnitSellerCategory,
  anchor: PropertyUnitItem,
  excludedIds: Set<string>
): PropertyUnitItem | null {
  const pool = units.filter(
    (u) =>
      !excludedIds.has(u.id) &&
      (u.sellerType || 'Builder Unit') === category
  );
  if (pool.length === 0) return null;
  let best = pool[0];
  let bestScore = similarityScore(anchor, best);
  for (let i = 1; i < pool.length; i++) {
    const sc = similarityScore(anchor, pool[i]);
    if (sc > bestScore) {
      bestScore = sc;
      best = pool[i];
    }
  }
  return best;
}

export function getAvailableComparisonPresets(
  units: PropertyUnitItem[]
): Array<{ id: ComparisonPresetId; label: string; description: string }> {
  const hasLandlord = units.some((u) => u.sellerType === 'Landlord Unit');
  const hasInvestor = units.some((u) => u.sellerType === 'Investor Unit');
  const hasBuilder = units.some(
    (u) => !u.sellerType || u.sellerType === 'Builder Unit'
  );
  const hasResale = units.some((u) => u.sellerType === 'Resale');

  const presets: Array<{
    id: ComparisonPresetId;
    label: string;
    description: string;
  }> = [];

  if (hasLandlord && hasBuilder) {
    presets.push({
      id: 'landlord_builder_resale',
      label: hasResale
        ? 'Landlord vs Builder vs Resale'
        : 'Landlord vs Builder',
      description: 'Compare exact or similar units across Landlord, Builder, and Resale',
    });
  }
  if (hasInvestor && hasBuilder) {
    presets.push({
      id: 'investor_builder_resale',
      label: hasResale
        ? 'Investor vs Builder vs Resale'
        : 'Investor vs Builder',
      description: 'Compare investor share pricing against exact Builder unit & resale',
    });
  }
  if (hasBuilder && hasResale) {
    presets.push({
      id: 'builder_vs_resale',
      label: 'Builder vs Resale',
      description: 'Compare primary developer allotment with GST-exempt resale',
    });
  }

  presets.push({
    id: 'unit_variants',
    label: 'Units & Floor Variants',
    description: 'Compare different configurations, floors, or towers side-by-side',
  });

  return presets;
}

export function pickSmartComparisonUnits(
  units: PropertyUnitItem[],
  options?: {
    focusUnitId?: string | null;
    preset?: ComparisonPresetId;
    maxColumns?: number;
  }
): PropertyUnitItem[] {
  if (units.length === 0) return [];
  const maxCols = Math.min(4, Math.max(2, options?.maxColumns ?? 4));

  const focusUnit = options?.focusUnitId
    ? units.find((u) => u.id === options.focusUnitId) || null
    : null;

  const hasSeller = (cat: UnitSellerCategory) =>
    units.some((u) => (u.sellerType || 'Builder Unit') === cat);

  let resolvedPreset: ComparisonPresetId | undefined = options?.preset;
  if (!resolvedPreset && focusUnit) {
    const focusCat = focusUnit.sellerType || 'Builder Unit';
    if (focusCat === 'Landlord Unit' && hasSeller('Builder Unit')) {
      resolvedPreset = 'landlord_builder_resale';
    } else if (focusCat === 'Investor Unit' && hasSeller('Builder Unit')) {
      resolvedPreset = 'investor_builder_resale';
    } else if (focusCat === 'Resale' && hasSeller('Builder Unit')) {
      resolvedPreset = 'builder_vs_resale';
    }
  }

  const preset: ComparisonPresetId =
    resolvedPreset ||
    (hasSeller('Landlord Unit') && hasSeller('Builder Unit')
      ? 'landlord_builder_resale'
      : hasSeller('Investor Unit') && hasSeller('Builder Unit')
        ? 'investor_builder_resale'
        : hasSeller('Builder Unit') && hasSeller('Resale')
          ? 'builder_vs_resale'
          : 'unit_variants');

  const sortPreferred = (list: PropertyUnitItem[]) =>
    [...list].sort((a, b) => {
      const rankStatus = (s: PropertyUnitItem['status']) =>
        s === 'available' ? 0 : s === 'reserved' ? 1 : 2;
      const diff = rankStatus(a.status) - rankStatus(b.status);
      if (diff !== 0) return diff;
      return (a.price || 0) - (b.price || 0);
    });

  if (preset !== 'unit_variants') {
    const categoryOrder: UnitSellerCategory[] =
      preset === 'landlord_builder_resale'
        ? ['Landlord Unit', 'Builder Unit', 'Resale', 'Investor Unit']
        : preset === 'investor_builder_resale'
          ? ['Investor Unit', 'Builder Unit', 'Resale', 'Landlord Unit']
          : ['Builder Unit', 'Resale', 'Landlord Unit', 'Investor Unit'];

    let anchor: PropertyUnitItem | null = focusUnit;
    if (!anchor) {
      const primaryCat = categoryOrder.find((c) => hasSeller(c)) || 'Builder Unit';
      const primaryCandidates = sortPreferred(
        units.filter((u) => (u.sellerType || 'Builder Unit') === primaryCat)
      );

      // Pick the primary unit that finds the strongest cross-seller exact unit/BHK/area match
      let bestAnchor = primaryCandidates[0] || units[0];
      let bestCrossScore = -1;
      for (const candidate of primaryCandidates.slice(0, 30)) {
        let crossScore = 0;
        for (const cat of categoryOrder) {
          if (cat === (candidate.sellerType || 'Builder Unit')) continue;
          const match = findBestUnitInCategory(
            units,
            cat,
            candidate,
            new Set([candidate.id])
          );
          if (match) {
            crossScore += similarityScore(candidate, match);
          }
        }
        if (crossScore > bestCrossScore) {
          bestCrossScore = crossScore;
          bestAnchor = candidate;
        }
      }
      anchor = bestAnchor;
    }

    if (anchor) {
      const picked: PropertyUnitItem[] = [anchor];
      const used = new Set<string>([anchor.id]);
      const anchorCat = anchor.sellerType || 'Builder Unit';

      for (const cat of categoryOrder) {
        if (picked.length >= maxCols) break;
        if (cat === anchorCat) continue;
        const match = findBestUnitInCategory(units, cat, anchor, used);
        if (match) {
          picked.push(match);
          used.add(match.id);
        }
      }

      // If focus unit was Builder and no other categories exist (or only 1 unit picked), add similar-sized peers
      if (picked.length < 2) {
        const peerPool = sortPreferred(units.filter((u) => !used.has(u.id)));
        for (const p of peerPool) {
          if (picked.length >= Math.min(3, maxCols)) break;
          picked.push(p);
          used.add(p.id);
        }
      }

      return picked.slice(0, maxCols);
    }
  }

  // Fallback / 'unit_variants': pick diverse available configurations or floors
  const picked: PropertyUnitItem[] = [];
  const used = new Set<string>();
  if (focusUnit) {
    picked.push(focusUnit);
    used.add(focusUnit.id);
  }

  const ordered = sortPreferred(units);
  const seenKeys = new Set<string>(
    picked.map((u) => `${u.sellerType || 'Builder Unit'}::${u.configId || u.bhk}`)
  );

  for (const u of ordered) {
    if (picked.length >= Math.min(3, maxCols)) break;
    if (used.has(u.id)) continue;
    const key = `${u.sellerType || 'Builder Unit'}::${u.configId || u.bhk}`;
    if (!seenKeys.has(key)) {
      picked.push(u);
      used.add(u.id);
      seenKeys.add(key);
    }
  }

  for (const u of ordered) {
    if (picked.length >= Math.min(3, maxCols)) break;
    if (used.has(u.id)) continue;
    picked.push(u);
    used.add(u.id);
  }

  return picked.slice(0, maxCols);
}
