import {
  PropertyRecord,
  PropertyUnitItem,
  UnitAvailabilityStatus,
} from '../types/property';

export interface CostSheetUnitStatusRule {
  scope: 'unit' | 'floor_range' | 'tower' | 'config' | 'facing';
  status: UnitAvailabilityStatus;
  matcher: string;
  floorStart?: number;
  floorEnd?: number;
  sourceText: string;
}

export interface CostSheetAvailabilitySignals {
  fingerprint: string;
  unitStatusByToken: Map<string, UnitAvailabilityStatus>;
  rules: CostSheetUnitStatusRule[];
  aggregateSoldRatio?: number;
  aggregateReservedRatio?: number;
  hasExplicitRules: boolean;
  summaries: string[];
}

export interface CostSheetReconciliationResult {
  units: PropertyUnitItem[];
  costSheetMatchedCount: number;
  changedNonPersistedUnits: PropertyUnitItem[];
  signals: CostSheetAvailabilitySignals;
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeUnitToken(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/^#/, '');
}

function detectStatusInClause(clause: string): UnitAvailabilityStatus | null {
  const lower = clause.toLowerCase();
  if (
    /\b(sold\s*out|sold|booked|allotted|exhausted|closed|unavailable|not\s*available)\b/i.test(
      lower
    )
  ) {
    return 'sold';
  }
  if (
    /\b(reserved|on\s*hold|hold|blocked|waitlist|optioned|under\s*negotiation)\b/i.test(
      lower
    )
  ) {
    return 'reserved';
  }
  if (/\b(available|unsold|open\s*for\s*booking|vacant|ready\s*to\s*book)\b/i.test(lower)) {
    return 'available';
  }
  return null;
}

export function buildCostSheetFingerprint(property: PropertyRecord): string {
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
  return JSON.stringify({
    id: property.id,
    publishStatus: property.publishStatus,
    costSheetFileName: property.costSheetFileName || '',
    costSheet: cs,
    towers: (property.towers || []).map((t) => ({
      name: t.name,
      status: t.status,
      highlights: t.highlights,
    })),
  });
}

/**
 * Parses availability cues (Sold, Reserved, Available) from parsed cost-sheet fields,
 * payment schedule notes, and tower highlights.
 */
export function extractCostSheetAvailability(
  property: PropertyRecord
): CostSheetAvailabilitySignals {
  const cs = property.costSheet;
  const fingerprint = buildCostSheetFingerprint(property);
  const unitStatusByToken = new Map<string, UnitAvailabilityStatus>();
  const rules: CostSheetUnitStatusRule[] = [];
  const summaries: string[] = [];

  const textSources: string[] = [
    cs?.baseRatePerSqFt || '',
    cs?.floorRiseCharge || '',
    cs?.plcNotes || '',
    cs?.carParkingFee || '',
    cs?.clubhouseFee || '',
    cs?.gstNotes || '',
    cs?.stampDutyNotes || '',
    cs?.otherCharges || '',
    ...(cs?.paymentSchedule || []).flatMap((p) => [p.milestone || '', p.notes || '']),
    ...(property.towers || []).flatMap((t) => [
      `${t.name} ${t.status || ''} ${t.highlights || ''}`,
    ]),
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  // Split into meaningful clauses by sentence/semicolon/newline/bullet
  const clauses: string[] = [];
  textSources.forEach((src) => {
    src
      .split(/[;\n|•]+|\.(?=\s+[A-Z0-9])/)
      .map((part) => part.trim())
      .filter((part) => part.length >= 4)
      .forEach((part) => clauses.push(part));
  });

  let aggregateSoldRatio: number | undefined;
  let aggregateReservedRatio: number | undefined;

  for (const clause of clauses) {
    const status = detectStatusInClause(clause);
    if (!status) continue;

    // 1. Explicit unit numbers like "Flat No 1605", "Unit A-401", "Plot P-105", "Villa V-02", "#1204"
    const explicitUnitMatches = clause.matchAll(
      /\b(?:flat|unit|apartment|villa|plot)\s*(?:no\.?|number|#)?\s*([a-z]{0,3}[-\s]?\d{2,5}[a-z]?)\b|\b([a-z]{1,2}-\d{2,4}[a-z]?)\b/gi
    );
    let matchedSpecificUnit = false;
    for (const m of explicitUnitMatches) {
      const rawToken = m[1] || m[2];
      if (!rawToken) continue;
      const norm = normalizeUnitToken(rawToken);
      if (norm.length >= 2) {
        unitStatusByToken.set(norm, status);
        // Also index stripped digits for matches like "1605" vs "A-1605"
        const digitsOnly = norm.replace(/^[A-Z]+-?/, '');
        if (digitsOnly.length >= 3 && !unitStatusByToken.has(digitsOnly)) {
          unitStatusByToken.set(digitsOnly, status);
        }
        rules.push({
          scope: 'unit',
          status,
          matcher: norm,
          sourceText: clause.slice(0, 100),
        });
        matchedSpecificUnit = true;
      }
    }

    // 2. Floor range rules: e.g. "floors 1-5 sold", "1st to 4th floor sold", "above 10th floor available", "floor 6 reserved"
    const floorRangeMatch = clause.match(
      /floors?\s*(\d{1,2})\s*(?:-|to|–|&)\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to|–)\s*(\d{1,2})(?:st|nd|rd|th)?\s*floors?/i
    );
    if (floorRangeMatch) {
      const start = Number(floorRangeMatch[1] || floorRangeMatch[3]);
      const end = Number(floorRangeMatch[2] || floorRangeMatch[4]);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        rules.push({
          scope: 'floor_range',
          status,
          matcher: `F${start}-F${end}`,
          floorStart: start,
          floorEnd: end,
          sourceText: clause.slice(0, 100),
        });
      }
    } else {
      const aboveFloorMatch = clause.match(
        /(?:above|from)\s*(\d{1,2})(?:st|nd|rd|th)?\s*floor/i
      );
      const singleFloorMatch = clause.match(
        /\bfloor\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\s*floor\b/i
      );
      if (aboveFloorMatch) {
        const start = Number(aboveFloorMatch[1]);
        if (Number.isFinite(start) && start >= 1) {
          rules.push({
            scope: 'floor_range',
            status,
            matcher: `F${start}+`,
            floorStart: start,
            floorEnd: 200,
            sourceText: clause.slice(0, 100),
          });
        }
      } else if (singleFloorMatch && !matchedSpecificUnit) {
        const fl = Number(singleFloorMatch[1] || singleFloorMatch[2]);
        if (Number.isFinite(fl) && fl >= 1) {
          rules.push({
            scope: 'floor_range',
            status,
            matcher: `F${fl}`,
            floorStart: fl,
            floorEnd: fl,
            sourceText: clause.slice(0, 100),
          });
        }
      }
    }

    // 3. Tower / Wing / Phase matching against project towers
    for (const tower of property.towers || []) {
      const towerName = tower.name.trim();
      if (!towerName) continue;
      const lowerClause = clause.toLowerCase();
      const lowerTower = towerName.toLowerCase();
      const shortTower = lowerTower.replace(/^(tower|wing|block|phase)\s+/i, '');
      const hasTowerRef =
        lowerClause.includes(lowerTower) ||
        (shortTower.length >= 1 &&
          new RegExp(`\\b(?:tower|wing|block|phase)\\s+${shortTower}\\b`, 'i').test(
            clause
          ));
      if (hasTowerRef && !matchedSpecificUnit) {
        rules.push({
          scope: 'tower',
          status,
          matcher: lowerTower,
          sourceText: clause.slice(0, 100),
        });
      }
    }

    // 4. Config / BHK matching (e.g. "2 BHK sold out")
    for (const cfg of property.flatConfigs || []) {
      const bhk = (cfg.bhk || '').trim().toLowerCase();
      const label = (cfg.label || '').trim().toLowerCase();
      const lowerClause = clause.toLowerCase();
      if (
        (bhk && lowerClause.includes(bhk)) ||
        (label && label.length >= 4 && lowerClause.includes(label))
      ) {
        rules.push({
          scope: 'config',
          status,
          matcher: cfg.id,
          sourceText: clause.slice(0, 100),
        });
      }
    }

    // 5. Facing / Corner cues (e.g. "East facing reserved", "Corner plots sold")
    const facingMatch = clause.match(
      /\b(north-east|north-west|south-east|south-west|east|west|north|south)\s*(?:facing)?\b/i
    );
    if (facingMatch && !matchedSpecificUnit) {
      rules.push({
        scope: 'facing',
        status,
        matcher: facingMatch[1].toLowerCase(),
        sourceText: clause.slice(0, 100),
      });
    }

    // 6. Aggregate absorption percentages in cost sheet notes (e.g. "70% sold")
    const pctSoldMatch = clause.match(/(\d{1,3})\s*%\s*(?:units?\s*)?(?:sold|booked)/i);
    if (pctSoldMatch) {
      const pctNum = Math.min(100, Math.max(0, Number(pctSoldMatch[1])));
      aggregateSoldRatio = pctNum / 100;
    }
    const pctReservedMatch = clause.match(
      /(\d{1,3})\s*%\s*(?:units?\s*)?(?:reserved|hold|blocked)/i
    );
    if (pctReservedMatch) {
      const pctNum = Math.min(100, Math.max(0, Number(pctReservedMatch[1])));
      aggregateReservedRatio = pctNum / 100;
    }
  }

  const seenSummary = new Set<string>();
  rules.forEach((r) => {
    const label = `${r.matcher} → ${r.status.toUpperCase()}`;
    if (!seenSummary.has(label) && summaries.length < 4) {
      seenSummary.add(label);
      summaries.push(label);
    }
  });
  if (aggregateSoldRatio !== undefined && summaries.length < 4) {
    summaries.push(`${Math.round(aggregateSoldRatio * 100)}% sold in cost sheet`);
  }

  return {
    fingerprint,
    unitStatusByToken,
    rules,
    aggregateSoldRatio,
    aggregateReservedRatio,
    hasExplicitRules:
      unitStatusByToken.size > 0 ||
      rules.length > 0 ||
      aggregateSoldRatio !== undefined ||
      aggregateReservedRatio !== undefined,
    summaries,
  };
}

function matchUnitToCostSheetRule(
  unit: PropertyUnitItem,
  signals: CostSheetAvailabilitySignals
): UnitAvailabilityStatus | null {
  const normNumber = normalizeUnitToken(unit.unitNumber);
  const direct = signals.unitStatusByToken.get(normNumber);
  if (direct) return direct;

  const suffixDigits = normNumber.replace(/^[A-Z]+-?/, '');
  if (suffixDigits.length >= 3) {
    const suffixMatch = signals.unitStatusByToken.get(suffixDigits);
    if (suffixMatch) return suffixMatch;
  }

  // Specificity priority: floor_range > tower > config > facing
  for (const rule of signals.rules) {
    if (
      rule.scope === 'floor_range' &&
      rule.floorStart !== undefined &&
      rule.floorEnd !== undefined &&
      unit.floorNumber >= rule.floorStart &&
      unit.floorNumber <= rule.floorEnd
    ) {
      return rule.status;
    }
  }

  for (const rule of signals.rules) {
    if (
      rule.scope === 'tower' &&
      unit.blockName.toLowerCase().includes(rule.matcher)
    ) {
      return rule.status;
    }
  }

  for (const rule of signals.rules) {
    if (rule.scope === 'config' && unit.configId === rule.matcher) {
      return rule.status;
    }
  }

  for (const rule of signals.rules) {
    if (
      rule.scope === 'facing' &&
      unit.facing.toLowerCase().includes(rule.matcher)
    ) {
      return rule.status;
    }
  }

  if (
    signals.aggregateSoldRatio !== undefined ||
    signals.aggregateReservedRatio !== undefined
  ) {
    const soldRatio = signals.aggregateSoldRatio ?? 0.4;
    const reservedRatio = signals.aggregateReservedRatio ?? 0.12;
    const pctHash =
      (stableHash(`${unit.propertyId}::${unit.id}::${signals.fingerprint}`) %
        1000) /
      1000;
    if (pctHash < soldRatio) return 'sold';
    if (pctHash < soldRatio + reservedRatio) return 'reserved';
    return 'available';
  }

  return null;
}

/**
 * Reconciles baseline inventory units with parsed cost-sheet availability rules.
 * Explicit persisted Firestore unit records always retain highest priority.
 */
export function applyCostSheetAvailabilityOverrides(
  units: PropertyUnitItem[],
  property: PropertyRecord,
  signalsOverride?: CostSheetAvailabilitySignals
): CostSheetReconciliationResult {
  const signals = signalsOverride || extractCostSheetAvailability(property);
  let costSheetMatchedCount = 0;
  const changedNonPersistedUnits: PropertyUnitItem[] = [];

  const reconciled = units.map((unit) => {
    // Explicit Firestore-persisted unit overrides take highest precedence
    if (unit.isPersisted) {
      return unit;
    }

    const derived = matchUnitToCostSheetRule(unit, signals);
    if (!derived) {
      return unit;
    }

    costSheetMatchedCount += 1;
    if (derived !== unit.status) {
      const updatedUnit: PropertyUnitItem = {
        ...unit,
        status: derived,
      };
      changedNonPersistedUnits.push(updatedUnit);
      return updatedUnit;
    }
    return unit;
  });

  return {
    units: reconciled,
    costSheetMatchedCount,
    changedNonPersistedUnits,
    signals,
  };
}
