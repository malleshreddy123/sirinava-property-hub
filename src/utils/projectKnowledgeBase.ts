import {
  FlatConfig,
  PAYMENT_PLAN_DETAILS,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
} from '../types/property';
import { resolveCategorizedAmenities } from './amenitiesAndSpecs';
import { formatCurrencyExact } from './costSheetGenerator';
import { resolvePropertyFaqs } from './propertyFaqs';
import {
  formatCurrencyPerSqFt,
  formatPropertyPossessionMonthYear,
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from './propertyMetrics';
import {
  buildPropertyConfigDisplayRows,
  buildPropertyUnitInventory,
} from './unitInventory';

export interface ProjectKnowledgeCoverageStats {
  towersCount: number;
  configsCount: number;
  unitsCount: number;
  availableUnitsCount: number;
  amenitiesCount: number;
  specsCount: number;
  landmarksCount: number;
  banksCount: number;
  answeredFaqsCount: number;
  hasCustomNotes: boolean;
}

export function getProjectKnowledgeCoverageStats(
  property: PropertyRecord,
  persistedUnits: Partial<PropertyUnitItem>[] = []
): ProjectKnowledgeCoverageStats {
  const inventory = buildPropertyUnitInventory(property, persistedUnits);
  const categorized = resolveCategorizedAmenities(property);
  const uniqueAmenities = new Set<string>(property.amenities || []);
  for (const group of categorized) {
    for (const item of group.items) {
      uniqueAmenities.add(item);
    }
  }

  const answeredFaqs = resolvePropertyFaqs(property, persistedUnits).filter(
    (f) => f.isAnswered && f.answer.trim().length > 0
  );
  const aiKnowledge = property.aiKnowledge ?? property.costSheet?.aiKnowledge;
  const hasCustomNotes = Boolean(
    aiKnowledge?.customKnowledge?.trim() || aiKnowledge?.welcomeNote?.trim()
  );

  return {
    towersCount: (property.towers || []).length,
    configsCount: (property.flatConfigs || []).length,
    unitsCount: inventory.totalCount,
    availableUnitsCount: inventory.availableCount,
    amenitiesCount: uniqueAmenities.size,
    specsCount: (property.specifications || []).length,
    landmarksCount: (property.locationHighlights || []).length,
    banksCount: (property.approvedBanks || []).length,
    answeredFaqsCount: answeredFaqs.length,
    hasCustomNotes,
  };
}

export function buildProjectSuggestedQuestions(
  property: PropertyRecord,
  persistedUnits: Partial<PropertyUnitItem>[] = []
): string[] {
  const aiKnowledge = property.aiKnowledge ?? property.costSheet?.aiKnowledge;
  const customPrompts = (aiKnowledge?.suggestedPrompts || [])
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (customPrompts.length >= 2) {
    return customPrompts.slice(0, 4);
  }

  const questions: string[] = [];
  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';

  if (isPlot) {
    questions.push(`What plot sizes and road widths are available in ${property.title}?`);
  } else if (isVilla) {
    questions.push(`Compare the villa floor plans, carpet areas & prices in ${property.title}`);
  } else {
    questions.push(`Compare BHK configurations, carpet areas & prices in ${property.title}`);
  }

  questions.push(`Break down the cost sheet, GST, floor rise & payment plans`);

  const inventory = buildPropertyUnitInventory(property, persistedUnits);
  const hasLandlordOrInvestor =
    (inventory.sellerCounts['Landlord Unit'] || 0) > 0 ||
    (inventory.sellerCounts['Investor Unit'] || 0) > 0;
  if (hasLandlordOrInvestor) {
    questions.push(`Compare Builder vs Landlord / Investor unit options & pricing`);
  } else if (property.isGroupBuyEnabled) {
    questions.push(`How does Group Buy pricing & savings work for ${property.title}?`);
  } else if ((property.approvedBanks || []).length > 0 || property.reraId) {
    questions.push(`What is the RERA ID, possession timeline & approved bank list?`);
  } else {
    questions.push(`When is expected possession and what towers are included?`);
  }

  questions.push(`What amenities, specifications & nearby landmarks stand out?`);

  return [...customPrompts, ...questions]
    .filter((q, idx, arr) => arr.indexOf(q) === idx)
    .slice(0, 4);
}

export function buildProjectKnowledgeDossier(
  property: PropertyRecord,
  persistedUnits: Partial<PropertyUnitItem>[] = []
): string {
  const currency = property.currency || 'INR';
  const metrics = getSanitizedPropertyMetrics(property, persistedUnits);
  const rateSummary = getPropertyRatePerSqFt(property);
  const possessionText = formatPropertyPossessionMonthYear(property);
  const configRows = buildPropertyConfigDisplayRows(property, persistedUnits);
  const inventory = buildPropertyUnitInventory(property, persistedUnits);
  const categorizedAmenities = resolveCategorizedAmenities(property);
  const answeredFaqs = resolvePropertyFaqs(property, persistedUnits).filter(
    (f) => f.isAnswered && f.answer.trim().length > 0
  );
  const aiKnowledge = property.aiKnowledge ?? property.costSheet?.aiKnowledge;
  const activePaymentPlans = sanitizePaymentPlansList(property.paymentPlans, ['Flexible']);

  const sections: string[] = [];

  // 1. Project Identity & Core Overview
  sections.push(
    [
      `[PROJECT OVERVIEW]`,
      `Title: ${property.title}`,
      `Developer: ${property.developer}`,
      `Property Type: ${property.propertyType}`,
      `Possession Status: ${property.possessionStatus}${possessionText ? ` (Target Handover: ${possessionText})` : ''}`,
      property.reraId ? `RERA ID: ${property.reraId}` : `RERA ID: Not stated in portal record`,
      `Location: ${property.address}, ${property.locality}, ${property.city}`,
      `Price Range: ${metrics.priceDisplay}`,
      rateSummary.avgRate > 0 ? `Effective Avg Rate: ${rateSummary.display}` : '',
      `Area Range: ${metrics.minAreaSqFt > 0 ? `${metrics.minAreaSqFt.toLocaleString()}–${metrics.maxAreaSqFt.toLocaleString()} sq.ft.` : 'As per config'}`,
      `Scale: ${property.totalUnits || inventory.totalCount} total units · ${property.totalTowers || (property.towers || []).length} towers/blocks`,
      property.landExtent ? `Land Extent: ${property.landExtent}` : '',
      Array.isArray(property.roadWidthsFt) && property.roadWidthsFt.length > 0
        ? `Road Widths: ${property.roadWidthsFt.map((w) => `${w} ft`).join(', ')}`
        : '',
      typeof property.hasClubhouse === 'boolean'
        ? `Clubhouse: ${property.hasClubhouse ? 'Yes' : 'Not specified'}`
        : '',
      property.isGroupBuyEnabled
        ? `Group Buy Program: Enabled${property.groupBuyMaxSavings ? ` (Savings up to ${property.groupBuyMaxSavings})` : ''}`
        : `Group Buy Program: Not enabled`,
      property.description ? `Architectural Summary: ${property.description}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  );

  // 2. Admin-Curated Custom Knowledge & Talking Points
  if (aiKnowledge?.customKnowledge?.trim() || aiKnowledge?.welcomeNote?.trim()) {
    sections.push(
      [
        `[DEDICATED PROJECT SPECIALIST NOTES — CURATED BY PROJECT TEAM]`,
        aiKnowledge.welcomeNote?.trim()
          ? `Project Greeting / Focus: ${aiKnowledge.welcomeNote.trim()}`
          : '',
        aiKnowledge.customKnowledge?.trim() || '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  // 3. Unit Configurations & Carpet Areas
  const configById = new Map<string, FlatConfig>();
  for (const cfg of property.flatConfigs || []) {
    if (cfg.id) configById.set(cfg.id, cfg);
  }

  if (configRows.length > 0) {
    const configLines = configRows.map((row) => {
      const cfg = configById.get(row.configId);
      const basePrice = cfg?.basePrice && cfg.basePrice > 0 ? cfg.basePrice : row.priceNumeric;
      const parts = [
        `${row.fullLabel} (${row.unitLabel})`,
        cfg?.plotSizeSqYards && cfg.plotSizeSqYards > 0
          ? `Plot: ${cfg.plotSizeSqYards} Sq.Yds (${row.sizeText})`
          : `Size: ${row.sizeText}${
              cfg?.carpetAreaSqFt && cfg.carpetAreaSqFt > 0
                ? `, RERA Carpet: ${cfg.carpetAreaSqFt.toLocaleString()} sq.ft.`
                : ''
            }`,
        row.facing ? `Facing: ${row.facing}` : '',
        `All-Inc Price: ${row.priceText}${
          basePrice > 0 && basePrice !== row.priceNumeric
            ? ` (Base: ${formatCurrencyExact(basePrice, currency)})`
            : ''
        }`,
        `Config Status: ${row.statusLabel}`,
        `Units: ${row.availableCount}/${row.totalCount} available`,
        cfg?.bathrooms ? `${cfg.bathrooms} Baths` : '',
        cfg?.balconies ? `${cfg.balconies} Balconies` : '',
        cfg?.villaType ? `Villa Style: ${cfg.villaType}` : '',
        cfg?.hasMaidRoom ? 'Includes Maid Room' : '',
        cfg?.hasHomeTheater ? 'Includes Home Theater' : '',
        cfg?.isCornerUnit ? 'Corner Unit' : '',
        cfg?.roadWidthFt ? `${cfg.roadWidthFt} ft Road` : '',
        cfg?.unitSeries ? `Series: ${cfg.unitSeries}` : '',
        cfg?.layoutAnalysis?.strengths?.length
          ? `Layout Strengths: ${cfg.layoutAnalysis.strengths.map((s) => s.title).join('; ')}`
          : '',
        cfg?.layoutAnalysis?.limitations?.length
          ? `Layout Limitations: ${cfg.layoutAnalysis.limitations.map((l) => l.title).join('; ')}`
          : '',
      ];
      return `- ${parts.filter(Boolean).join(' | ')}`;
    });
    sections.push(`[CONFIGURATIONS & FLOOR PLAN SPECS]\n${configLines.join('\n')}`);
  }

  // 4. Towers & Phases
  const towers = property.towers || [];
  if (towers.length > 0) {
    const towerLines = towers.map((t) => {
      const parts = [
        t.name,
        t.phaseName ? `Phase: ${t.phaseName}` : '',
        t.reraId ? `Phase/Tower RERA: ${t.reraId}` : '',
        `${t.floors} floors`,
        t.unitsPerFloor ? `${t.unitsPerFloor} units/floor` : '',
        t.liftsPerFloor ? `${t.liftsPerFloor} lifts/floor` : '',
        `Status: ${t.status}`,
        t.completionDate ? `Completion: ${t.completionDate}` : '',
        t.baseRatePerSqFt
          ? `Tower Base Rate: ${formatCurrencyPerSqFt(t.baseRatePerSqFt, currency)}/sq.ft.`
          : '',
        t.highlights ? `Highlights: ${t.highlights}` : '',
      ];
      return `- ${parts.filter(Boolean).join(' | ')}`;
    });
    sections.push(`[TOWERS & PHASES]\n${towerLines.join('\n')}`);
  }

  // 5. Cost Sheet, Payment Plans & Milestones
  const cs = property.costSheet;
  const costLines = [
    `Base Rate: ${cs?.baseRatePerSqFt || 'On Request'}`,
    `Floor Rise Charge: ${cs?.floorRiseCharge || 'As applicable'}`,
    `PLC / Facing / Corner Notes: ${cs?.plcNotes || 'Standard'}`,
    `Car Parking Fee: ${cs?.carParkingFee || 'Included / Optional'}`,
    `Clubhouse Fee: ${cs?.clubhouseFee || 'Included'}`,
    cs?.amenitiesFee ? `Amenities Fee: ${cs.amenitiesFee}` : '',
    cs?.infraFee ? `Infrastructure / Utilities Fee: ${cs.infraFee}` : '',
    `GST Notes: ${cs?.gstNotes || 'As per prevailing norms'}`,
    `Stamp Duty & Registration: ${cs?.stampDutyNotes || 'At actuals'}`,
    `Other Charges: ${cs?.otherCharges || 'None'}`,
    `Accepted Payment Plans: ${activePaymentPlans
      .map((p) => `${p} (${PAYMENT_PLAN_DETAILS[p]?.shortLabel || p})`)
      .join('; ')}`,
  ].filter(Boolean);

  if ((cs?.paymentSchedule || []).length > 0) {
    costLines.push(
      `Payment Milestones:\n${cs.paymentSchedule
        .map((m) => `  * ${m.milestone}: ${m.percentage}${m.notes ? ` (${m.notes})` : ''}`)
        .join('\n')}`
    );
  }
  sections.push(`[COST SHEET & PAYMENT STRUCTURE]\n${costLines.join('\n')}`);

  // 6. Live Unit Inventory Summary & Representative Units
  const units = inventory.units;
  if (units.length > 0) {
    const bySeller = new Map<
      string,
      { total: number; available: number; minPrice: number; maxPrice: number }
    >();
    for (const u of units) {
      const seller = u.sellerType || 'Builder Unit';
      const cur = bySeller.get(seller) || {
        total: 0,
        available: 0,
        minPrice: Number.POSITIVE_INFINITY,
        maxPrice: 0,
      };
      cur.total += 1;
      if (u.status === 'available') cur.available += 1;
      if (u.price > 0) {
        cur.minPrice = Math.min(cur.minPrice, u.price);
        cur.maxPrice = Math.max(cur.maxPrice, u.price);
      }
      bySeller.set(seller, cur);
    }

    const sellerSummaryLines = Array.from(bySeller.entries()).map(([seller, stats]) => {
      const range =
        Number.isFinite(stats.minPrice) && stats.maxPrice > 0
          ? ` | Price Range: ${formatCurrencyExact(stats.minPrice, currency)}–${formatCurrencyExact(stats.maxPrice, currency)}`
          : '';
      return `- ${seller}: ${stats.available} available / ${stats.total} total${range}`;
    });

    const prioritizedUnits = [...units]
      .sort((a, b) => {
        const aPersisted = a.isPersisted ? 0 : 1;
        const bPersisted = b.isPersisted ? 0 : 1;
        if (aPersisted !== bPersisted) return aPersisted - bPersisted;
        const aAvail = a.status === 'available' ? 0 : 1;
        const bAvail = b.status === 'available' ? 0 : 1;
        if (aAvail !== bAvail) return aAvail - bAvail;
        return a.price - b.price;
      })
      .slice(0, 48);

    const sampleUnitLines = prioritizedUnits.map((u) => {
      const plans = (u.paymentPlans || ['Flexible']).join('/');
      const sizeStr =
        u.plotSizeSqYards && u.plotSizeSqYards > 0
          ? `${u.plotSizeSqYards} Sq.Yds`
          : `${u.areaSqFt} sq.ft.`;
      return `- Unit ${u.unitNumber} (${u.blockName}${u.floorNumber > 0 ? `, Fl ${u.floorNumber}` : ''}) | ${u.bhk} · ${sizeStr} · ${u.facing} | ${u.priceFormatted || formatCurrencyExact(u.price, currency)} | ${u.status} | ${u.sellerType || 'Builder Unit'}${u.ownerName ? ` (${u.ownerName})` : ''} | Plans: ${plans}${u.notes ? ` | Note: ${u.notes}` : ''}`;
    });

    sections.push(
      [
        `[LIVE UNIT INVENTORY (${inventory.totalCount} tracked units: ${inventory.availableCount} available, ${inventory.reservedCount} reserved, ${inventory.soldCount} sold)]`,
        `By Seller Category:\n${sellerSummaryLines.join('\n')}`,
        `Unit Roster Sample:\n${sampleUnitLines.join('\n')}`,
      ].join('\n')
    );
  }

  // 7. Amenities & Technical Specifications
  if (categorizedAmenities.length > 0) {
    const amenityLines = categorizedAmenities.map(
      (group) => `${group.meta.label}: ${group.items.join(', ')}`
    );
    sections.push(`[AMENITIES]\n${amenityLines.join('\n')}`);
  } else if ((property.amenities || []).length > 0) {
    sections.push(`[AMENITIES]\n${property.amenities.join(', ')}`);
  }

  const specs = property.specifications || [];
  if (specs.length > 0) {
    const specLines = specs.map((s) => `- ${s.category}: ${s.details}`);
    sections.push(`[CONSTRUCTION & TECHNICAL SPECIFICATIONS]\n${specLines.join('\n')}`);
  }

  // 8. Location Connectivity, Approved Banks, Builder Profile
  const locationHighlights = property.locationHighlights || [];
  if (locationHighlights.length > 0) {
    const locLines = locationHighlights.map(
      (l) => `- [${l.category}] ${l.name}: ${l.distance}${l.travelTime ? ` (${l.travelTime})` : ''}`
    );
    sections.push(`[NEARBY LANDMARKS & CONNECTIVITY]\n${locLines.join('\n')}`);
  }

  const trustLines: string[] = [];
  const approvedBanks = property.approvedBanks || [];
  if (approvedBanks.length > 0) {
    trustLines.push(`Home Loan Approved Banks: ${approvedBanks.join(', ')}`);
  }
  if (property.builderAbout) {
    trustLines.push(`About Developer (${property.developer}): ${property.builderAbout}`);
  }
  if (property.builderExperienceYears) {
    trustLines.push(`Developer Track Record: ${property.builderExperienceYears}+ years`);
  }
  const builderLocations = property.builderLocations || [];
  if (builderLocations.length > 0) {
    trustLines.push(`Developer Presence: ${builderLocations.join(', ')}`);
  }
  if (trustLines.length > 0) {
    sections.push(`[BANKS & DEVELOPER PROFILE]\n${trustLines.join('\n')}`);
  }

  // 9. Pros, Cons & Curated FAQs
  const pros = property.pros || [];
  const cons = property.cons || [];
  if (pros.length > 0 || cons.length > 0) {
    const pcLines: string[] = [];
    if (pros.length > 0) {
      pcLines.push(`Strengths / Pros:\n${pros.map((p) => `- ${p}`).join('\n')}`);
    }
    if (cons.length > 0) {
      pcLines.push(`Buyer Considerations / Cons:\n${cons.map((c) => `- ${c}`).join('\n')}`);
    }
    sections.push(`[PROJECT PROS & CONS]\n${pcLines.join('\n')}`);
  }

  if (answeredFaqs.length > 0) {
    const faqLines = answeredFaqs
      .slice(0, 24)
      .map((f) => `Q: ${f.question}\nA: ${f.answer}`);
    sections.push(`[VERIFIED PROJECT FAQS]\n${faqLines.join('\n\n')}`);
  }

  return sections.join('\n\n').slice(0, 34000);
}
