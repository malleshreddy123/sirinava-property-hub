import {
  PAYMENT_PLAN_DETAILS,
  PropertyFaqItem,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
} from '../types/property';
import {
  formatCurrencyExact,
} from './costSheetGenerator';
import {
  formatPropertyPossessionMonthYear,
  getSanitizedPropertyMetrics,
} from './propertyMetrics';
import { validateReraNumber } from './reraValidator';
import { buildPropertyConfigDisplayRows } from './unitInventory';

export type ResolvedFaqOrigin =
  | 'auto'
  | 'admin_override'
  | 'admin_answered'
  | 'custom'
  | 'needs_answer';

export interface ResolvedPropertyFaqItem {
  id: string;
  question: string;
  answer: string;
  autoAnswer: string;
  adminAnswer: string;
  origin: ResolvedFaqOrigin;
  isAnswered: boolean;
  hint?: string;
}

function slugifyId(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'item'
  );
}

function isInformativeText(val: string | undefined, placeholders: string[] = []): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower === 'on request' ||
    lower === 'tbd' ||
    lower === 'none' ||
    lower === 'n/a' ||
    lower === 'na' ||
    lower === '-' ||
    lower === 'as applicable' ||
    lower === 'included / optional'
  ) {
    return false;
  }
  return !placeholders.some((p) => lower === p.toLowerCase());
}

export function resolvePropertyFaqs(
  property: PropertyRecord,
  persistedUnits: Partial<PropertyUnitItem>[] = []
): ResolvedPropertyFaqItem[] {
  const title = property.title || 'this project';
  const currency = property.currency || 'INR';
  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';
  const unitNoun = isPlot ? 'plot' : isVilla ? 'villa' : 'flat';
  const possessionText = formatPropertyPossessionMonthYear(property);
  const metrics = getSanitizedPropertyMetrics(property, persistedUnits);
  const configRows = buildPropertyConfigDisplayRows(property, persistedUnits);

  const storedFaqsById = new Map<string, PropertyFaqItem>();
  const customFaqs: PropertyFaqItem[] = [];
  for (const f of property.faqs || []) {
    if (!f || !f.id || !f.question?.trim()) continue;
    if (f.source === 'custom' || f.id.startsWith('custom-')) {
      customFaqs.push(f);
    } else {
      storedFaqsById.set(f.id, f);
    }
  }

  const resolved: ResolvedPropertyFaqItem[] = [];
  const pushStandard = (
    id: string,
    question: string,
    autoAnswer: string,
    hint?: string
  ) => {
    const stored = storedFaqsById.get(id);
    const adminText = stored?.answer?.trim() || '';
    const autoText = autoAnswer.trim();

    if (adminText) {
      resolved.push({
        id,
        question: stored?.question?.trim() || question,
        answer: adminText,
        autoAnswer: autoText,
        adminAnswer: adminText,
        origin: autoText ? 'admin_override' : 'admin_answered',
        isAnswered: true,
        hint,
      });
    } else if (autoText) {
      resolved.push({
        id,
        question,
        answer: autoText,
        autoAnswer: autoText,
        adminAnswer: '',
        origin: 'auto',
        isAnswered: true,
        hint,
      });
    } else {
      resolved.push({
        id,
        question,
        answer: '',
        autoAnswer: '',
        adminAnswer: '',
        origin: 'needs_answer',
        isAnswered: false,
        hint,
      });
    }
  };

  // 1. Sample flat / model villa visit
  pushStandard(
    'sample-flat-visit',
    isPlot
      ? `Can I visit the project site and model layout of ${title}?`
      : isVilla
        ? `Can I visit the model villa of ${title}?`
        : `Can I visit the sample flat of ${title}?`,
    '',
    'Confirm whether a physical sample flat/villa or site inspection is open and visiting hours.'
  );

  // 2. Expected possession date
  const towerDates = (property.towers || [])
    .filter((t) => t.name && t.completionDate && t.completionDate !== 'TBD')
    .map((t) => `${t.name}: ${t.completionDate}`);
  const possessionAnswer =
    property.possessionStatus === 'Ready to Move'
      ? `${title} is Ready to Move${possessionText ? ` (Handover: ${possessionText})` : ''}. Immediate inspection and registration timelines depend on unit readiness.`
      : possessionText
        ? `The expected possession timeline for ${title} is ${possessionText} (${property.possessionStatus}).${
            towerDates.length > 0 ? ` Tower-wise schedule: ${towerDates.join(' · ')}.` : ''
          }`
        : '';
  pushStandard(
    'possession-date',
    `What is the expected possession date of ${title}?`,
    possessionAnswer,
    'Enter expected handover month/year.'
  );

  // 3. RERA Registration
  const reraCheck = validateReraNumber(
    property.reraId,
    property.city || property.address
  );
  const reraAutoAnswer =
    reraCheck.status === 'valid' || reraCheck.status === 'warning'
      ? `Yes, ${title} is RERA registered. Its RERA registration number is ${reraCheck.normalizedId} under ${reraCheck.authorityName} (${reraCheck.authorityShort}). You can inspect official records in the RERA & Docs tab.`
      : reraCheck.normalizedId
        ? `Yes, ${title} lists RERA registration number ${reraCheck.normalizedId}. You can inspect official records in the RERA & Docs tab.`
        : '';
  pushStandard(
    'rera-registration',
    `Is ${title} RERA registered? What is its RERA number?`,
    reraAutoAnswer,
    'Add the official RERA registration number in Overview or provide RERA status here.'
  );

  // 4. Litigation status (Admin answered)
  pushStandard(
    'litigation-status',
    `Is there any litigation against ${title}?`,
    '',
    'Confirm legal title clarity or any pending litigation status.'
  );

  // 5. Legal documents available (Admin answered)
  pushStandard(
    'legal-documents',
    `What legal documents are available for ${title}?`,
    '',
    'List available legal approvals (Title Deed, Encumbrance Certificate, RERA Certificate, Building Plan Approval, etc.).'
  );

  // 6. Amenities available
  const cleanAmenities = (property.amenities || []).filter((a) => a.trim().length > 0);
  const amenitiesAuto =
    cleanAmenities.length > 0
      ? `${title} offers ${cleanAmenities.length} curated amenities${
          property.hasClubhouse ? ' including a dedicated clubhouse' : ''
        }: ${cleanAmenities.join(', ')}.`
      : '';
  pushStandard(
    'amenities',
    `What amenities are available in ${title}?`,
    amenitiesAuto,
    'List project amenities and clubhouse highlights.'
  );

  // 7. Monthly maintenance charges (Admin answered)
  pushStandard(
    'monthly-maintenance',
    `What are the monthly maintenance charges for ${title}?`,
    '',
    'Specify monthly maintenance rate per sq.ft. or fixed monthly/corpus advance.'
  );

  // 8. Carpet area per BHK / plot size
  const distinctBhkGroups: Array<{ key: string; label: string; configs: typeof property.flatConfigs }> = [];
  if (!isPlot) {
    const seen = new Map<string, typeof property.flatConfigs>();
    for (const cfg of property.flatConfigs || []) {
      const bhkKey = (cfg.bhk || cfg.label || '').trim();
      if (!bhkKey) continue;
      const normalized = bhkKey.replace(/\s+/g, ' ').toUpperCase();
      if (!seen.has(normalized)) {
        seen.set(normalized, []);
      }
      seen.get(normalized)!.push(cfg);
    }
    if (seen.size === 0 && (property.bhkOptions || []).length > 0) {
      for (const opt of property.bhkOptions) {
        const normalized = opt.trim().toUpperCase();
        if (normalized && !seen.has(normalized)) {
          seen.set(normalized, []);
        }
      }
    }
    for (const [normKey, cfgs] of seen.entries()) {
      const displayLabel = cfgs[0]?.bhk?.trim() || normKey;
      distinctBhkGroups.push({ key: slugifyId(normKey), label: displayLabel, configs: cfgs });
    }

    for (const grp of distinctBhkGroups) {
      const withCarpet = grp.configs.filter((c) => c.carpetAreaSqFt > 0);
      let carpetAuto = '';
      if (withCarpet.length > 0) {
        const minCarpet = Math.min(...withCarpet.map((c) => Math.round(c.carpetAreaSqFt)));
        const maxCarpet = Math.max(...withCarpet.map((c) => Math.round(c.carpetAreaSqFt)));
        const minSbu = Math.min(
          ...withCarpet.filter((c) => c.superBuiltUpSqFt > 0).map((c) => Math.round(c.superBuiltUpSqFt)),
          Infinity
        );
        const maxSbu = Math.max(
          ...withCarpet.filter((c) => c.superBuiltUpSqFt > 0).map((c) => Math.round(c.superBuiltUpSqFt)),
          0
        );
        const carpetRange =
          minCarpet === maxCarpet
            ? `${minCarpet.toLocaleString('en-IN')} sq.ft.`
            : `${minCarpet.toLocaleString('en-IN')} – ${maxCarpet.toLocaleString('en-IN')} sq.ft.`;
        const sbuText =
          Number.isFinite(minSbu) && maxSbu > 0
            ? minSbu === maxSbu
              ? ` (Super Built-Up: ${minSbu.toLocaleString('en-IN')} sq.ft.)`
              : ` (Super Built-Up: ${minSbu.toLocaleString('en-IN')} – ${maxSbu.toLocaleString('en-IN')} sq.ft.)`
            : '';
        carpetAuto = `The carpet area for ${grp.label} residences in ${title} is ${carpetRange}${sbuText}. Room-wise dimensions can be inspected in the Floor Plans tab.`;
      }
      pushStandard(
        `carpet-area-${grp.key}`,
        `What is the carpet area of a ${grp.label} in ${title}?`,
        carpetAuto,
        `Specify carpet area (sq.ft.) for ${grp.label}.`
      );
    }

    // 9. All-inclusive price per BHK
    for (const grp of distinctBhkGroups) {
      const rowMatches = configRows.filter((r) =>
        grp.configs.some((c) => c.id === r.configId)
      );
      const pricedRows = rowMatches.filter((r) => r.priceNumeric > 0);
      let priceAuto = '';
      if (pricedRows.length > 0) {
        const minP = Math.min(...pricedRows.map((r) => r.priceNumeric));
        const maxP = Math.max(...pricedRows.map((r) => r.priceNumeric));
        const priceRange =
          minP === maxP
            ? formatCurrencyExact(minP, currency)
            : `${formatCurrencyExact(minP, currency)} – ${formatCurrencyExact(maxP, currency)}`;
        const gstNote = isInformativeText(property.costSheet?.gstNotes)
          ? ` Statutory notes: GST (${property.costSheet.gstNotes})`
          : '';
        priceAuto = `The ${grp.label} configurations in ${title} are priced around ${priceRange} (excluding/as per applicable stamp duty & registration; check the Cost Sheet & Payment tab for unit-by-unit floor rise, parking, and payment plan breakdowns).${gstNote}`;
      } else if (metrics.minPrice > 0 && distinctBhkGroups.length === 1) {
        priceAuto = `${grp.label} configurations in ${title} are priced in the range of ${metrics.priceDisplay}. Visit the Cost Sheet & Payment tab for an itemized breakdown.`;
      }
      pushStandard(
        `all-inclusive-price-${grp.key}`,
        `What is the all-inclusive price of a ${grp.label} in ${title}?`,
        priceAuto,
        `Provide indicative all-inclusive pricing for ${grp.label}.`
      );
    }
  } else {
    const plotYds = (property.flatConfigs || [])
      .map((c) => Math.round(Number(c.plotSizeSqYards) || Math.round((c.superBuiltUpSqFt || 0) / 9)))
      .filter((n) => n > 0);
    const plotAreaAuto =
      plotYds.length > 0
        ? `Available plot sizes in ${title} range from ${Math.min(...plotYds).toLocaleString('en-IN')} Sq.Yds to ${Math.max(...plotYds).toLocaleString('en-IN')} Sq.Yds${
            property.roadWidthsFt?.length
              ? ` along ${property.roadWidthsFt.map((r) => `${r} ft`).join(', ')} internal roads`
              : ''
          }.`
        : '';
    pushStandard(
      'plot-sizes',
      `What plot dimensions and sizes are available in ${title}?`,
      plotAreaAuto,
      'Specify plot dimensions in Sq.Yds.'
    );
    pushStandard(
      'plot-all-inclusive-price',
      `What is the price range for plots in ${title}?`,
      metrics.minPrice > 0
        ? `Plots in ${title} are priced from ${metrics.priceDisplay}, depending on facing, corner premium, and road width. Detailed unit breakdowns are in the Cost Sheet & Payment tab.`
        : '',
      'Specify plot pricing.'
    );
  }

  // 10. Floor plans & configurations available
  const configSummaries = (property.flatConfigs || [])
    .slice(0, 8)
    .map((cfg) => {
      const sizeStr = isPlot && cfg.plotSizeSqYards
        ? `${cfg.plotSizeSqYards} Sq.Yds`
        : cfg.superBuiltUpSqFt > 0
          ? `${cfg.superBuiltUpSqFt.toLocaleString('en-IN')} sq.ft.`
          : '';
      return `${cfg.label}${sizeStr ? ` (${sizeStr}` : ''}${
        cfg.facing ? `${sizeStr ? ', ' : ' ('}${cfg.facing} Facing` : ''
      }${sizeStr || cfg.facing ? ')' : ''}`;
    });
  const floorPlansAuto =
    configSummaries.length > 0
      ? `${title} offers ${property.flatConfigs.length} configuration${
          property.flatConfigs.length > 1 ? 's' : ''
        }: ${configSummaries.join('; ')}. Interactive floor plans and room measurements are available in the Floor Plans tab.`
      : '';
  pushStandard(
    'floor-plans',
    `What are the floor plans and configurations available in ${title}?`,
    floorPlansAuto,
    'Summarize available unit types and layouts.'
  );

  // 11. Parking availability
  const parkingRaw = property.costSheet?.carParkingFee;
  const parkingAuto = isInformativeText(parkingRaw)
    ? `Parking details for ${title} as stated in the project cost sheet: ${parkingRaw.trim()}. Specific slot allocation varies by unit size and payment plan.`
    : '';
  pushStandard(
    'parking-type',
    `What type of parking is available in ${title}?`,
    parkingAuto,
    'Specify covered / stilt / basement / open car parking availability and slots per unit.'
  );

  // 12. Location & nearby landmarks
  const landmarkList = (property.locationHighlights || [])
    .slice(0, 6)
    .map(
      (h) =>
        `${h.name}${h.distance ? ` (${h.distance}${h.travelTime ? `, ${h.travelTime}` : ''})` : ''}`
    );
  const locationAuto = `${title} is located at ${property.address || `${property.locality}, ${property.city}`}.${
    landmarkList.length > 0
      ? ` Key nearby landmarks include: ${landmarkList.join('; ')}.`
      : ''
  }`;
  pushStandard(
    'location-landmarks',
    `Where is ${title} located? What are the nearby landmarks?`,
    locationAuto
  );

  // 13. Payment plans available
  const activePlans = sanitizePaymentPlansList(property.paymentPlans);
  const scheduleCount = property.costSheet?.paymentSchedule?.length || 0;
  const plansAuto =
    activePlans.length > 0
      ? `Supported payment plans in ${title} include: ${activePlans
          .map((p) => `${p} (${PAYMENT_PLAN_DETAILS[p].shortLabel})`)
          .join(', ')}.${
          scheduleCount > 0
            ? ` The standard construction-linked schedule outlines ${scheduleCount} billing milestones.`
            : ''
        } Compare unit-specific Builder, Landlord, Investor, and Resale plans inside the Cost Sheet & Payment tab.`
      : '';
  pushStandard(
    'payment-plans',
    `What payment plans are available for ${title}?`,
    plansAuto,
    'Specify available payment plans (CLP, OTP, 50:50, 20:80, etc.).'
  );

  // 14. Minimum down payment required (Admin answered)
  pushStandard(
    'minimum-down-payment',
    `What is the minimum down payment required for ${title}?`,
    '',
    'Specify booking token and minimum down payment / allotment percentage required.'
  );

  // 15. Approved banks for home loans
  const cleanBanks = (property.approvedBanks || []).filter((b) => b.trim().length > 0);
  const banksAuto =
    cleanBanks.length > 0
      ? `Yes, ${title} is approved for home loans by leading financial institutions including ${cleanBanks.join(', ')}. Use the Mortgage Calculator tab to estimate your monthly EMI.`
      : '';
  pushStandard(
    'approved-banks',
    `Is ${title} approved by banks for home loans?`,
    banksAuto,
    'Add APF-approved banks in Overview or answer home-loan bank approval status here.'
  );

  // 16. Brokerage question
  pushStandard(
    'brokerage-policy',
    `Is there any brokerage when buying ${title} through Meridian Estates?`,
    `No additional platform markup is charged by Meridian Estates on direct Builder units at ${title} — you view transparent Builder cost sheets alongside clearly labeled Landlord, Investor, and Resale inventory where available.`,
    'Clarify brokerage applicability if needed for resale/special units.'
  );

  // 17. Who is the developer
  const devParts = [
    `${title} is developed by ${property.developer}.`,
    property.builderExperienceYears && property.builderExperienceYears > 0
      ? `The developer brings ${property.builderExperienceYears}+ years of real-estate delivery experience.`
      : '',
    property.builderLocations && property.builderLocations.length > 0
      ? `Operating footprint: ${property.builderLocations.join(', ')}.`
      : '',
    property.builderAbout?.trim() || '',
  ].filter(Boolean);
  pushStandard(
    'developer-info',
    `Who is the developer of ${title}?`,
    devParts.join(' ')
  );

  // 18. CC and OC approvals (Admin answered)
  pushStandard(
    'cc-oc-approvals',
    `Does ${title} have CC and OC approvals?`,
    '',
    'Confirm Commencement Certificate (CC) and Occupancy Certificate (OC) status.'
  );

  // 19. Book a site visit
  pushStandard(
    'book-site-visit',
    `Can I book a site visit for ${title}?`,
    `Yes. You can schedule a guided site visit for ${title} directly using the Schedule Tour & Inquiry form on this page or connect immediately via WhatsApp.`
  );

  // 20. NRI eligibility (Admin answered)
  pushStandard(
    'nri-eligibility',
    `Can NRIs buy a ${unitNoun} in ${title}?`,
    '',
    'Clarify NRI purchase eligibility, NRE/NRO payment norms, and GPA/documentation support.'
  );

  // 21. Why good investment (Admin answered)
  pushStandard(
    'good-investment',
    `Why is ${title} considered a good investment?`,
    '',
    'Summarize appreciation drivers, micro-market demand, connectivity, and rental yield outlook.'
  );

  // 22. Why buy through Meridian Estates
  pushStandard(
    'why-meridian',
    `Why should I buy ${title} through Meridian Estates instead of directly from the builder?`,
    `Buying ${title} through Meridian Estates gives you:\n(1) Direct cost-sheet transparency across Builder, Landlord, Investor, and Resale units\n(2) Side-by-side payment plan & component charge comparisons before booking\n(3) Interactive floor plans, RERA carpet area breakdowns, and 3D / 360° virtual tours\n(4) Built-in RERA verification & official document reader\n(5) Honest project Pros & Cons curated by our advisory team`
  );

  // 23. Download price sheet or brochure
  pushStandard(
    'download-brochure-pricesheet',
    `How can I download the price sheet or brochure of ${title}?`,
    `You can generate and download the itemized PDF Cost Sheet for any unit directly from the Cost Sheet & Payment tab, inspect attached technical documents in the RERA & Docs tab, or request the full brochure package via the inquiry form or WhatsApp.`
  );

  // Append any custom Admin FAQs
  for (const cf of customFaqs) {
    resolved.push({
      id: cf.id,
      question: cf.question.trim(),
      answer: cf.answer.trim(),
      autoAnswer: '',
      adminAnswer: cf.answer.trim(),
      origin: cf.answer.trim() ? 'custom' : 'needs_answer',
      isAnswered: Boolean(cf.answer.trim()),
    });
  }

  return resolved;
}

export function generateStarterProsAndCons(property: PropertyRecord): {
  pros: string[];
  cons: string[];
} {
  const pros: string[] = [];
  const cons: string[] = [];

  if (property.developer) {
    pros.push(
      `Developed by ${property.developer}${
        property.builderExperienceYears && property.builderExperienceYears > 0
          ? ` with ${property.builderExperienceYears}+ years of track record`
          : ''
      }, supporting consistent build quality and delivery accountability.`
    );
  }

  const bhkList = (property.bhkOptions || []).filter(Boolean);
  if (bhkList.length > 0 && property.minAreaSqFt > 0) {
    pros.push(
      `Offers ${bhkList.join(', ')} layouts spanning ${property.minAreaSqFt.toLocaleString('en-IN')}–${property.maxAreaSqFt.toLocaleString('en-IN')} sq.ft. across well-planned unit configurations.`
    );
  }

  if ((property.locationHighlights || []).length > 0) {
    const topLandmark = property.locationHighlights[0];
    pros.push(
      `Well-connected micro-market in ${property.locality}, ${property.city} with proximity to ${topLandmark.name}${
        topLandmark.distance ? ` (${topLandmark.distance})` : ''
      }.`
    );
  }

  if ((property.approvedBanks || []).length > 0) {
    pros.push(
      `Pre-approved for home loans by ${property.approvedBanks!.slice(0, 4).join(', ')}, streamlining buyer financing.`
    );
  }

  if (property.possessionStatus === 'Under Construction') {
    const hand = formatPropertyPossessionMonthYear(property);
    cons.push(
      `Currently under construction${hand ? ` (expected possession: ${hand})` : ''}; not suitable for buyers seeking immediate move-in.`
    );
  } else if (property.possessionStatus === 'New Launch') {
    cons.push(
      `Early-stage launch project with a longer wait until full community handover and surrounding infrastructure maturity.`
    );
  }

  if (property.minPrice >= 20000000) {
    cons.push(
      `Premium ticket size starting above ${formatCurrencyExact(property.minPrice, property.currency || 'INR')}, alongside applicable floor-rise, PLC, and statutory charges.`
    );
  }

  return { pros, cons };
}
