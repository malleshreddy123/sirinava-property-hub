import {
  FlatConfig,
  PaymentPlanOption,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  TowerSpec,
  UNIT_SELLER_CATEGORIES,
  UnitAvailabilityStatus,
  UnitSellerCategory,
} from '../types/property';
import { resolveEffectiveCarpetAreaSqFt } from './carpetAreaCalculator';
import {
  getCurrencySymbol,
  isCorruptedPriceDisplay,
  isPlausibleRatePerSqFt,
  isPlausibleUnitPrice,
} from './propertyMetrics';

export function formatCompactUnitPrice(amount: number, currency = 'INR'): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'On Request';
  const sym = getCurrencySymbol(currency).trim();
  if (currency === 'INR') {
    if (amount >= 10000000) {
      return `${sym}${(amount / 10000000).toFixed(2)} Cr`;
    }
    if (amount >= 100000) {
      return `${sym}${(amount / 100000).toFixed(1)} L`;
    }
    return `${sym}${Math.round(amount).toLocaleString('en-IN')}`;
  }
  if (amount >= 1000000) {
    return `${sym}${(amount / 1000000).toFixed(2)}M`;
  }
  if (amount >= 1000) {
    return `${sym}${Math.round(amount / 1000)}K`;
  }
  return `${sym}${Math.round(amount).toLocaleString('en-US')}`;
}

export interface BlockAvailabilitySummary {
  blockName: string;
  total: number;
  available: number;
  reserved: number;
  sold: number;
  availabilityPct: number;
  reservedPct: number;
  soldPct: number;
}

export interface ConfigAvailabilitySummary {
  configId: string;
  label: string;
  bhk: string;
  areaLabel: string;
  priceFormatted: string;
  total: number;
  available: number;
  reserved: number;
  sold: number;
  availabilityPct: number;
  reservedPct: number;
  soldPct: number;
}

export interface FloorBandAvailabilitySummary {
  bandLabel: string;
  floorRange: string;
  total: number;
  available: number;
  reserved: number;
  sold: number;
  availabilityPct: number;
  reservedPct: number;
  soldPct: number;
}

export interface PropertyUnitInventorySummary {
  units: PropertyUnitItem[];
  totalCount: number;
  availableCount: number;
  reservedCount: number;
  soldCount: number;
  availabilityPct: number;
  reservedPct: number;
  soldPct: number;
  minAvailablePrice: number | null;
  minAvailablePriceFormatted: string;
  persistedOverrideCount: number;
  hasMultiFloorTowers: boolean;
  sellerCounts: Record<UnitSellerCategory, number>;
  blocks: BlockAvailabilitySummary[];
  configs: ConfigAvailabilitySummary[];
  floorBands: FloorBandAvailabilitySummary[];
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function deriveBlockPrefix(blockName: string, index: number): string {
  const towerLetter = blockName.match(/tower\s+([a-z0-9]+)/i);
  if (towerLetter?.[1]) return towerLetter[1].toUpperCase();

  const clusterWord = blockName.match(/cluster\s+([a-z0-9]+)/i);
  if (clusterWord?.[1]) return clusterWord[1].slice(0, 1).toUpperCase();

  const cleaned = blockName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length >= 1) return cleaned.slice(0, 1);
  return String.fromCharCode(65 + (index % 26));
}

function getDefaultStatusRatios(
  property: PropertyRecord,
  blockStatus?: string
): { soldRatio: number; reservedRatio: number } {
  if (property.publishStatus === 'sold_out') {
    return { soldRatio: 1, reservedRatio: 0 };
  }
  const statusText = `${blockStatus || ''} ${property.possessionStatus}`.toLowerCase();
  if (statusText.includes('ready to move') || statusText.includes('oc received')) {
    return { soldRatio: 0.64, reservedRatio: 0.12 };
  }
  if (statusText.includes('structure complete')) {
    return { soldRatio: 0.52, reservedRatio: 0.14 };
  }
  if (statusText.includes('new launch') || statusText.includes('excavation')) {
    return { soldRatio: 0.2, reservedRatio: 0.14 };
  }
  return { soldRatio: 0.46, reservedRatio: 0.14 };
}

function deriveStatusFromHash(
  property: PropertyRecord,
  unitId: string,
  blockStatus?: string
): UnitAvailabilityStatus {
  const { soldRatio, reservedRatio } = getDefaultStatusRatios(property, blockStatus);
  if (soldRatio >= 1) return 'sold';
  const hashPct = (stableHash(`${property.id}::${unitId}`) % 1000) / 1000;
  if (hashPct < soldRatio) return 'sold';
  if (hashPct < soldRatio + reservedRatio) return 'reserved';
  return 'available';
}

function parseRateFromText(raw: string | undefined, currency: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '');
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const val = Number(match[1]);
  return isPlausibleRatePerSqFt(val, currency) ? Math.round(val) : 0;
}

function resolveTowerSpecificRate(
  tower: TowerSpec | undefined,
  defaultPlan: PaymentPlanOption | undefined,
  currency: string
): number {
  if (!tower) return 0;
  const planRate = defaultPlan ? Number(tower.planBaseRates?.[defaultPlan]) : 0;
  if (isPlausibleRatePerSqFt(planRate, currency)) return Math.round(planRate);
  const baseRate = Number(tower.baseRatePerSqFt);
  return isPlausibleRatePerSqFt(baseRate, currency) ? Math.round(baseRate) : 0;
}

function computeFloorAdjustedPrice(
  baseConfig: FlatConfig | undefined,
  property: PropertyRecord,
  floorNumber: number,
  isMultiFloor: boolean,
  tower?: TowerSpec,
  defaultPlan?: PaymentPlanOption
): { price: number; priceFormatted: string } {
  const rawPrice =
    baseConfig?.allInclusivePrice ||
    baseConfig?.basePrice ||
    property.minPrice ||
    0;

  const towerRate = resolveTowerSpecificRate(tower, defaultPlan, property.currency);
  const areaSqFt =
    baseConfig?.superBuiltUpSqFt ||
    (baseConfig?.plotSizeSqYards ? baseConfig.plotSizeSqYards * 9 : 0) ||
    property.minAreaSqFt ||
    0;

  let effectiveBasePrice = rawPrice;
  if (towerRate > 0 && areaSqFt > 0) {
    const validTowerRates = (property.towers || [])
      .map((t) => resolveTowerSpecificRate(t, defaultPlan, property.currency))
      .filter((r) => r > 0);
    const parsedProjectRate = parseRateFromText(
      property.costSheet?.baseRatePerSqFt,
      property.currency
    );
    const referenceBaseRate =
      parsedProjectRate > 0
        ? parsedProjectRate
        : validTowerRates.length > 0
          ? Math.min(...validTowerRates)
          : 0;

    if (effectiveBasePrice > 0 && referenceBaseRate > 0) {
      const rateDelta = towerRate - referenceBaseRate;
      if (Math.abs(rateDelta) >= 1) {
        effectiveBasePrice = Math.max(
          Math.round(towerRate * areaSqFt * 0.85),
          Math.round(effectiveBasePrice + rateDelta * areaSqFt)
        );
      }
    } else if (effectiveBasePrice <= 0) {
      effectiveBasePrice = Math.round(towerRate * areaSqFt);
    }
  }

  if (!effectiveBasePrice) {
    return {
      price: 0,
      priceFormatted:
        baseConfig?.priceFormatted || property.priceDisplay || 'On Request',
    };
  }
  if (
    !isMultiFloor ||
    floorNumber <= 4 ||
    property.propertyType === 'Plot' ||
    property.propertyType === 'Villa'
  ) {
    return {
      price: effectiveBasePrice,
      priceFormatted:
        effectiveBasePrice === rawPrice && baseConfig?.priceFormatted
          ? baseConfig.priceFormatted
          : formatCompactUnitPrice(effectiveBasePrice, property.currency),
    };
  }
  const floorRiseMultiplier = 1 + Math.min(0.08, (floorNumber - 4) * 0.003);
  const adjusted = Math.round(effectiveBasePrice * floorRiseMultiplier);
  return {
    price: adjusted,
    priceFormatted: formatCompactUnitPrice(adjusted, property.currency),
  };
}

function resolveDefaultConfigs(property: PropertyRecord): FlatConfig[] {
  if (property.flatConfigs && property.flatConfigs.length > 0) {
    return property.flatConfigs;
  }
  const fallbackArea =
    property.minAreaSqFt ||
    property.maxAreaSqFt ||
    (property.propertyType === 'Plot' ? 1800 : 1450);
  const fallbackPrice = property.minPrice || property.maxPrice || 12500000;
  return [
    {
      id: `${property.id}-default-cfg`,
      label:
        property.propertyType === 'Plot'
          ? 'Standard Plot'
          : property.propertyType === 'Villa'
            ? 'Standard Villa'
            : property.bhkOptions?.[0] || 'Standard Residence',
      bhk:
        property.propertyType === 'Plot'
          ? `${Math.round(fallbackArea / 9)} Sq.Yds`
          : property.bhkOptions?.[0] || '3 BHK',
      carpetAreaSqFt: Math.round(fallbackArea * 0.74),
      superBuiltUpSqFt: fallbackArea,
      facing: 'East',
      bathrooms: property.propertyType === 'Plot' ? 0 : 2,
      balconies: property.propertyType === 'Plot' ? 0 : 2,
      basePrice: fallbackPrice,
      allInclusivePrice: fallbackPrice,
      priceFormatted: formatCompactUnitPrice(fallbackPrice, property.currency),
    },
  ];
}

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

export function buildPropertyUnitInventory(
  property: PropertyRecord,
  persistedUnits: Partial<PropertyUnitItem>[] = []
): PropertyUnitInventorySummary {
  const configs = resolveDefaultConfigs(property);
  // Partition persisted overrides so Landlord / Investor / Resale units NEVER erase or overwrite a Builder Unit slot
  const builderPersistedUnits = persistedUnits.filter(
    (u) => !u.sellerType || u.sellerType === 'Builder Unit'
  );
  const overrideById = new Map<string, Partial<PropertyUnitItem>>();
  const overrideByBlockAndNumber = new Map<string, Partial<PropertyUnitItem>>();
  const overrideByNumber = new Map<string, Partial<PropertyUnitItem>>();
  const ambiguousUnitNumbers = new Set<string>();

  builderPersistedUnits.forEach((u) => {
    if (u.id) overrideById.set(u.id, u);
    const numKey = u.unitNumber?.trim().toLowerCase();
    if (numKey) {
      const blkKey = (u.blockName || '').trim().toLowerCase();
      if (blkKey) {
        overrideByBlockAndNumber.set(`${blkKey}::${numKey}`, u);
      }
      if (overrideByNumber.has(numKey)) {
        ambiguousUnitNumbers.add(numKey);
      } else {
        overrideByNumber.set(numKey, u);
      }
    }
  });

  const findOverride = (
    unitId: string,
    blockName: string,
    unitNumber: string
  ): Partial<PropertyUnitItem> | undefined => {
    const byId = overrideById.get(unitId);
    if (byId) return byId;
    const numKey = unitNumber.trim().toLowerCase();
    const blkKey = blockName.trim().toLowerCase();
    const byBlock = overrideByBlockAndNumber.get(`${blkKey}::${numKey}`);
    if (byBlock) return byBlock;
    if (!ambiguousUnitNumbers.has(numKey)) {
      return overrideByNumber.get(numKey);
    }
    return undefined;
  };

  const units: PropertyUnitItem[] = [];
  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';

  const hasMultiFloorTowers =
    !isPlot &&
    !isVilla &&
    property.towers.length > 0 &&
    property.towers.some((t) => (Number(t.floors) || 0) > 1);

  const defaultProjectPlans: PaymentPlanOption[] = sanitizePaymentPlansList(
    property.paymentPlans,
    ['Flexible']
  );

  const matchedPersistedIds = new Set<string>();

  const applyPersistedFields = (
    base: PropertyUnitItem,
    override?: Partial<PropertyUnitItem>
  ): PropertyUnitItem => {
    if (!override) return base;
    if (override.id) matchedPersistedIds.add(override.id);
    const resolvedPrice =
      override.price !== undefined && override.price > 0
        ? override.price
        : base.price;
    const resolvedPriceFormatted =
      override.priceFormatted ||
      (override.price !== undefined && override.price > 0
        ? formatCompactUnitPrice(override.price, property.currency)
        : base.priceFormatted);
    const resolvedPlotYds =
      override.plotSizeSqYards !== undefined && override.plotSizeSqYards > 0
        ? override.plotSizeSqYards
        : base.plotSizeSqYards;

    const resolvedAreaSqFt =
      override.areaSqFt !== undefined && override.areaSqFt > 0
        ? override.areaSqFt
        : base.areaSqFt;
    const matchedCfg = configs.find(
      (c) =>
        c.id === (override.configId || base.configId) ||
        c.label.toLowerCase() === (override.configLabel || base.configLabel).toLowerCase()
    );
    const resolvedCarpet = resolveEffectiveCarpetAreaSqFt({
      carpetAreaSqFt:
        matchedCfg && matchedCfg.carpetAreaSqFt > 0
          ? matchedCfg.carpetAreaSqFt
          : base.carpetAreaSqFt,
      carpetAreaRooms: matchedCfg?.carpetAreaRooms || base.carpetAreaRooms,
      superBuiltUpSqFt: resolvedAreaSqFt,
      plotSizeSqYards: resolvedPlotYds,
      propertyType: property.propertyType,
    });

    return {
      ...base,
      unitNumber: override.unitNumber || base.unitNumber,
      blockName: override.blockName || base.blockName,
      floorNumber:
        override.floorNumber !== undefined ? override.floorNumber : base.floorNumber,
      configId: override.configId || base.configId,
      configLabel: override.configLabel || base.configLabel,
      bhk: override.bhk || base.bhk,
      areaSqFt: resolvedAreaSqFt,
      carpetAreaSqFt: resolvedCarpet,
      ...(matchedCfg?.carpetAreaRooms ? { carpetAreaRooms: matchedCfg.carpetAreaRooms } : {}),
      ...(matchedCfg?.carpetAreaSource ? { carpetAreaSource: matchedCfg.carpetAreaSource } : {}),
      ...(resolvedPlotYds ? { plotSizeSqYards: resolvedPlotYds } : {}),
      facing: override.facing || base.facing,
      price: resolvedPrice,
      priceFormatted: resolvedPriceFormatted,
      status: override.status || base.status,
      unitCategory: override.unitCategory || base.unitCategory,
      sellerType: override.sellerType || base.sellerType,
      ...(override.ownerName || base.ownerName
        ? { ownerName: override.ownerName || base.ownerName }
        : {}),
      paymentPlans: sanitizePaymentPlansList(
        override.paymentPlans,
        base.paymentPlans || defaultProjectPlans
      ),
      ...(override.pricingMatrix || base.pricingMatrix
        ? { pricingMatrix: override.pricingMatrix || base.pricingMatrix }
        : {}),
      ...(override.notes ? { notes: override.notes } : {}),
      isPersisted: true,
      createdBy: override.createdBy,
      createdAt: override.createdAt,
      updatedAt: override.updatedAt,
    };
  };

  if (hasMultiFloorTowers) {
    const capTotal =
      property.totalUnits > 0 ? Math.min(property.totalUnits, 600) : 480;

    property.towers.forEach((tower, tIdx) => {
      const prefix = deriveBlockPrefix(tower.name, tIdx);
      const floors = Math.min(60, Math.max(1, Number(tower.floors) || 1));
      const unitsPerFloor = Math.min(
        16,
        Math.max(1, Number(tower.unitsPerFloor) || 4)
      );

      for (let floor = 1; floor <= floors; floor++) {
        for (let stack = 1; stack <= unitsPerFloor; stack++) {
          if (units.length >= capTotal && property.totalUnits > 0) {
            continue;
          }
          const unitNumber = `${prefix}-${floor}${String(stack).padStart(2, '0')}`;
          const unitId = `${property.id}-t${tIdx + 1}-f${floor}-u${stack}`
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, '-');
          const cfg = configs[(stack - 1 + tIdx) % configs.length];
          const { price, priceFormatted } = computeFloorAdjustedPrice(
            cfg,
            property,
            floor,
            true,
            tower,
            defaultProjectPlans[0]
          );

          const override = findOverride(unitId, tower.name, unitNumber);

          const derivedStatus = deriveStatusFromHash(
            property,
            unitId,
            tower.status
          );

          units.push(
            applyPersistedFields(
              {
                id: unitId,
                propertyId: property.id,
                publishStatus: property.publishStatus,
                unitNumber,
                blockName: tower.name,
                floorNumber: floor,
                unitIndexOnFloor: stack,
                configId: cfg.id,
                configLabel: cfg.label,
                bhk: cfg.bhk,
                areaSqFt: cfg.superBuiltUpSqFt,
                carpetAreaSqFt:
                  cfg.carpetAreaSqFt > 0
                    ? cfg.carpetAreaSqFt
                    : Math.round(cfg.superBuiltUpSqFt * 0.72),
                ...(cfg.carpetAreaRooms ? { carpetAreaRooms: cfg.carpetAreaRooms } : {}),
                ...(cfg.carpetAreaSource ? { carpetAreaSource: cfg.carpetAreaSource } : {}),
                facing: cfg.facing,
                price,
                priceFormatted,
                status: derivedStatus,
                unitCategory: property.propertyType,
                sellerType: 'Builder Unit',
                paymentPlans: defaultProjectPlans,
                isCornerUnit: cfg.isCornerUnit,
                isPersisted: false,
              },
              override
            )
          );
        }
      }
    });
  } else {
    const rawCount =
      property.totalUnits > 0
        ? Math.min(property.totalUnits, 320)
        : Math.max(configs.length * 8, 24);
    const blocks =
      property.towers.length > 0
        ? property.towers.map((t) => ({ name: t.name, status: t.status }))
        : isPlot
          ? [
              {
                name: 'Phase A · East Boulevard',
                status: property.possessionStatus,
              },
              {
                name: 'Phase B · Central Avenue',
                status: property.possessionStatus,
              },
            ]
          : [
              { name: 'Cluster East', status: property.possessionStatus },
              { name: 'Cluster West', status: property.possessionStatus },
            ];

    const perBlock = Math.ceil(rawCount / blocks.length);
    for (let idx = 0; idx < rawCount; idx++) {
      const blockIdx = Math.min(blocks.length - 1, Math.floor(idx / perBlock));
      const block = blocks[blockIdx];
      const numInBlock = (idx % perBlock) + 1;
      const rowNumber = Math.floor((numInBlock - 1) / 6) + 1;
      const unitNumber = isPlot
        ? `P-${String(idx + 101)}`
        : `V-${String(idx + 1).padStart(2, '0')}`;
      const unitId = `${property.id}-${unitNumber}`
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-');
      const cfg = configs[idx % configs.length];
      const { price, priceFormatted } = computeFloorAdjustedPrice(
        cfg,
        property,
        0,
        false
      );

      const override = findOverride(unitId, block.name, unitNumber);
      const derivedStatus = deriveStatusFromHash(
        property,
        unitId,
        block.status
      );

      units.push(
        applyPersistedFields(
          {
            id: unitId,
            propertyId: property.id,
            publishStatus: property.publishStatus,
            unitNumber,
            blockName: block.name,
            floorNumber: rowNumber,
            unitIndexOnFloor: ((numInBlock - 1) % 6) + 1,
            configId: cfg.id,
            configLabel: cfg.label,
            bhk: cfg.bhk,
            areaSqFt: cfg.superBuiltUpSqFt,
            carpetAreaSqFt:
              cfg.carpetAreaSqFt > 0
                ? cfg.carpetAreaSqFt
                : isPlot
                  ? cfg.superBuiltUpSqFt
                  : Math.round(cfg.superBuiltUpSqFt * 0.72),
            ...(cfg.carpetAreaRooms ? { carpetAreaRooms: cfg.carpetAreaRooms } : {}),
            ...(cfg.carpetAreaSource ? { carpetAreaSource: cfg.carpetAreaSource } : {}),
            plotSizeSqYards: cfg.plotSizeSqYards,
            facing: cfg.facing,
            price,
            priceFormatted,
            status: derivedStatus,
            unitCategory: property.propertyType,
            sellerType: 'Builder Unit',
            paymentPlans: defaultProjectPlans,
            isCornerUnit: cfg.isCornerUnit,
            isPersisted: false,
          },
          override
        )
      );
    }
  }

  // Append any admin-added custom units (Landlord/Investor/Resale OR custom Builder units) not replacing a synthetic slot
  const builderUnitsByNumber = new Map<string, PropertyUnitItem>();
  units.forEach((u) => {
    if ((u.sellerType || 'Builder Unit') === 'Builder Unit') {
      builderUnitsByNumber.set(u.unitNumber.trim().toLowerCase(), u);
    }
  });

  persistedUnits.forEach((p, idx) => {
    if (!p.id || matchedPersistedIds.has(p.id)) return;
    const matchingBuilderUnit = p.unitNumber
      ? builderUnitsByNumber.get(p.unitNumber.trim().toLowerCase())
      : undefined;
    const areaSqFt =
      Number(p.areaSqFt) ||
      matchingBuilderUnit?.areaSqFt ||
      property.minAreaSqFt ||
      0;
    const plotYds =
      p.plotSizeSqYards && p.plotSizeSqYards > 0
        ? p.plotSizeSqYards
        : matchingBuilderUnit?.plotSizeSqYards;
    const matchedCfg = configs.find(
      (c) =>
        (p.configId && c.id === p.configId) ||
        (matchingBuilderUnit?.configId && c.id === matchingBuilderUnit.configId) ||
        (p.configLabel && c.label.toLowerCase() === p.configLabel.toLowerCase()) ||
        (p.bhk && c.bhk.toLowerCase() === p.bhk.toLowerCase())
    );
    const price =
      Number(p.price) ||
      matchingBuilderUnit?.price ||
      matchedCfg?.allInclusivePrice ||
      property.minPrice ||
      0;
    const derivedCarpet = resolveEffectiveCarpetAreaSqFt({
      carpetAreaSqFt:
        matchedCfg && matchedCfg.carpetAreaSqFt > 0
          ? matchedCfg.carpetAreaSqFt
          : matchingBuilderUnit?.carpetAreaSqFt,
      carpetAreaRooms:
        matchedCfg?.carpetAreaRooms || matchingBuilderUnit?.carpetAreaRooms,
      superBuiltUpSqFt: areaSqFt,
      plotSizeSqYards: plotYds,
      propertyType: property.propertyType,
    });
    units.push({
      id: p.id,
      propertyId: property.id,
      publishStatus: p.publishStatus || property.publishStatus,
      unitNumber: p.unitNumber || p.id,
      blockName:
        p.blockName ||
        matchingBuilderUnit?.blockName ||
        (property.propertyType === 'Plot'
          ? 'Phase A'
          : property.propertyType === 'Villa'
            ? 'Cluster East'
            : 'Tower A'),
      floorNumber:
        p.floorNumber !== undefined && Number(p.floorNumber) > 0
          ? Math.max(0, Number(p.floorNumber))
          : matchingBuilderUnit?.floorNumber || 0,
      unitIndexOnFloor: 900 + idx,
      configId: p.configId || matchingBuilderUnit?.configId || `custom-${p.id}`,
      configLabel:
        p.configLabel ||
        matchingBuilderUnit?.configLabel ||
        p.bhk ||
        `${p.unitCategory || property.propertyType} Unit`,
      bhk:
        p.bhk ||
        matchingBuilderUnit?.bhk ||
        (plotYds ? `${plotYds} Sq.Yds` : property.propertyType),
      areaSqFt,
      carpetAreaSqFt: derivedCarpet,
      ...(matchedCfg?.carpetAreaRooms ? { carpetAreaRooms: matchedCfg.carpetAreaRooms } : {}),
      ...(matchedCfg?.carpetAreaSource ? { carpetAreaSource: matchedCfg.carpetAreaSource } : {}),
      ...(plotYds ? { plotSizeSqYards: plotYds } : {}),
      facing: p.facing || matchingBuilderUnit?.facing || 'East',
      price,
      priceFormatted:
        p.priceFormatted || formatCompactUnitPrice(price, property.currency),
      status: p.status || 'available',
      unitCategory: p.unitCategory || property.propertyType,
      sellerType: p.sellerType || 'Builder Unit',
      ...(p.ownerName ? { ownerName: p.ownerName } : {}),
      paymentPlans: sanitizePaymentPlansList(p.paymentPlans, defaultProjectPlans),
      ...(p.pricingMatrix ? { pricingMatrix: p.pricingMatrix } : {}),
      ...(matchingBuilderUnit?.isCornerUnit ? { isCornerUnit: matchingBuilderUnit.isCornerUnit } : {}),
      ...(p.notes ? { notes: p.notes } : {}),
      isPersisted: true,
      createdBy: p.createdBy,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    });
  });

  // Safety guarantee: Every property MUST have at least one Builder Unit
  const hasBuilderUnit = units.some(
    (u) => !u.sellerType || u.sellerType === 'Builder Unit'
  );
  if (!hasBuilderUnit && configs.length > 0) {
    configs.forEach((cfg, idx) => {
      const { price, priceFormatted } = computeFloorAdjustedPrice(
        cfg,
        property,
        isPlot || isVilla ? 0 : 1,
        !isPlot && !isVilla
      );
      units.push({
        id: `${property.id}-builder-cfg-${idx + 1}`,
        propertyId: property.id,
        publishStatus: property.publishStatus,
        unitNumber: isPlot ? `P-${idx + 101}` : isVilla ? `V-${idx + 1}` : `A-10${idx + 1}`,
        blockName:
          property.towers[0]?.name ||
          (isPlot ? 'Phase A' : isVilla ? 'Cluster East' : 'Tower A'),
        floorNumber: isPlot || isVilla ? 0 : 1,
        unitIndexOnFloor: idx + 1,
        configId: cfg.id,
        configLabel: cfg.label,
        bhk: cfg.bhk,
        areaSqFt: cfg.superBuiltUpSqFt,
        carpetAreaSqFt:
          cfg.carpetAreaSqFt > 0
            ? cfg.carpetAreaSqFt
            : Math.round(cfg.superBuiltUpSqFt * 0.72),
        ...(cfg.plotSizeSqYards ? { plotSizeSqYards: cfg.plotSizeSqYards } : {}),
        facing: cfg.facing,
        price,
        priceFormatted,
        status: 'available',
        unitCategory: property.propertyType,
        sellerType: 'Builder Unit',
        paymentPlans: defaultProjectPlans,
        isCornerUnit: cfg.isCornerUnit,
        isPersisted: false,
      });
    });
  }

  return summarizePropertyUnitInventory(units, property, configs);
}

export function summarizePropertyUnitInventory(
  units: PropertyUnitItem[],
  property: PropertyRecord,
  configsOverride?: FlatConfig[]
): PropertyUnitInventorySummary {
  const configs =
    configsOverride && configsOverride.length > 0
      ? configsOverride
      : resolveDefaultConfigs(property);
  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';
  const hasMultiFloorTowers =
    !isPlot &&
    !isVilla &&
    property.towers.length > 0 &&
    property.towers.some((t) => (Number(t.floors) || 0) > 1);

  const totalCount = units.length;
  const availableUnits = units.filter((u) => u.status === 'available');
  const reservedUnits = units.filter((u) => u.status === 'reserved');
  const soldUnits = units.filter((u) => u.status === 'sold');

  const availableCount = availableUnits.length;
  const reservedCount = reservedUnits.length;
  const soldCount = soldUnits.length;

  const availabilityPct = pct(availableCount, totalCount);
  const reservedPct = pct(reservedCount, totalCount);
  const soldPct = pct(soldCount, totalCount);

  const availablePrices = availableUnits
    .map((u) => u.price)
    .filter((p) => Number.isFinite(p) && p > 0);
  const minAvailablePrice =
    availablePrices.length > 0 ? Math.min(...availablePrices) : null;
  const minAvailablePriceFormatted = minAvailablePrice
    ? formatCompactUnitPrice(minAvailablePrice, property.currency)
    : property.priceDisplay || 'On Request';

  const sellerCounts: Record<UnitSellerCategory, number> = {
    'Builder Unit': 0,
    'Investor Unit': 0,
    'Landlord Unit': 0,
    Resale: 0,
  };
  units.forEach((u) => {
    const st: UnitSellerCategory =
      u.sellerType &&
      (UNIT_SELLER_CATEGORIES as readonly string[]).includes(u.sellerType)
        ? u.sellerType
        : 'Builder Unit';
    sellerCounts[st] += 1;
  });

  const blockMap = new Map<string, BlockAvailabilitySummary>();
  units.forEach((u) => {
    const existing = blockMap.get(u.blockName) || {
      blockName: u.blockName,
      total: 0,
      available: 0,
      reserved: 0,
      sold: 0,
      availabilityPct: 0,
      reservedPct: 0,
      soldPct: 0,
    };
    existing.total += 1;
    if (u.status === 'available') existing.available += 1;
    else if (u.status === 'reserved') existing.reserved += 1;
    else existing.sold += 1;
    existing.availabilityPct = pct(existing.available, existing.total);
    existing.reservedPct = pct(existing.reserved, existing.total);
    existing.soldPct = pct(existing.sold, existing.total);
    blockMap.set(u.blockName, existing);
  });

  const configMap = new Map<string, ConfigAvailabilitySummary>();
  configs.forEach((cfg) => {
    configMap.set(cfg.id, {
      configId: cfg.id,
      label: cfg.label,
      bhk: cfg.bhk,
      areaLabel: cfg.plotSizeSqYards
        ? `${cfg.plotSizeSqYards.toLocaleString()} Sq.Yds`
        : `${cfg.superBuiltUpSqFt.toLocaleString()} sq.ft.`,
      priceFormatted: cfg.priceFormatted,
      total: 0,
      available: 0,
      reserved: 0,
      sold: 0,
      availabilityPct: 0,
      reservedPct: 0,
      soldPct: 0,
    });
  });
  units.forEach((u) => {
    const row = configMap.get(u.configId);
    if (!row) return;
    row.total += 1;
    if (u.status === 'available') row.available += 1;
    else if (u.status === 'reserved') row.reserved += 1;
    else row.sold += 1;
    row.availabilityPct = pct(row.available, row.total);
    row.reservedPct = pct(row.reserved, row.total);
    row.soldPct = pct(row.sold, row.total);
  });

  const floorBands: FloorBandAvailabilitySummary[] = [];
  if (hasMultiFloorTowers) {
    const maxFloor = Math.max(...units.map((u) => u.floorNumber), 1);
    const bandSize = maxFloor <= 8 ? 3 : maxFloor <= 18 ? 6 : 8;
    for (let start = 1; start <= maxFloor; start += bandSize) {
      const end = Math.min(maxFloor, start + bandSize - 1);
      const slice = units.filter(
        (u) => u.floorNumber >= start && u.floorNumber <= end
      );
      if (slice.length === 0) continue;
      const avail = slice.filter((u) => u.status === 'available').length;
      const res = slice.filter((u) => u.status === 'reserved').length;
      const sold = slice.length - avail - res;
      floorBands.push({
        bandLabel:
          start === 1
            ? 'Lower Floors'
            : end >= maxFloor
              ? 'Upper Floors'
              : 'Mid Floors',
        floorRange: start === end ? `Floor ${start}` : `Floors ${start}–${end}`,
        total: slice.length,
        available: avail,
        reserved: res,
        sold,
        availabilityPct: pct(avail, slice.length),
        reservedPct: pct(res, slice.length),
        soldPct: pct(sold, slice.length),
      });
    }
  }

  return {
    units,
    totalCount,
    availableCount,
    reservedCount,
    soldCount,
    availabilityPct,
    reservedPct,
    soldPct,
    minAvailablePrice,
    minAvailablePriceFormatted,
    persistedOverrideCount: units.filter((u) => u.isPersisted).length,
    hasMultiFloorTowers,
    sellerCounts,
    blocks: Array.from(blockMap.values()),
    configs: Array.from(configMap.values()).filter((c) => c.total > 0),
    floorBands,
  };
}

export interface PropertyConfigDisplayRow {
  configId: string;
  unitLabel: string;
  fullLabel: string;
  facing: string;
  status: 'available' | 'limited' | 'sold_out';
  statusLabel: 'Available' | 'Limited' | 'Sold Out';
  sizeText: string;
  priceText: string;
  priceNumeric: number;
  areaSqFt: number;
  availableCount: number;
  totalCount: number;
}

export function buildPropertyConfigDisplayRows(
  property: PropertyRecord,
  persistedUnits: Partial<PropertyUnitItem>[] = []
): PropertyConfigDisplayRow[] {
  const configs = resolveDefaultConfigs(property);
  if (configs.length === 0) return [];

  const currency = property.currency || 'INR';
  const inventory = buildPropertyUnitInventory(property, persistedUnits);
  const invConfigById = new Map(inventory.configs.map((c) => [c.configId, c]));

  const validTowerRates = (property.towers || [])
    .map((t) => Number(t.baseRatePerSqFt))
    .filter((r) => isPlausibleRatePerSqFt(r, currency));
  const parsedProjectRate = parseRateFromText(
    property.costSheet?.baseRatePerSqFt,
    currency
  );
  const fallbackRate =
    validTowerRates.length > 0
      ? Math.min(...validTowerRates)
      : parsedProjectRate > 0
        ? parsedProjectRate
        : 0;

  const rows: PropertyConfigDisplayRow[] = configs.map((cfg) => {
    const invRow = invConfigById.get(cfg.id);
    const availableCount = invRow?.available ?? 0;
    const totalCount = invRow?.total ?? 0;
    const availPct = invRow?.availabilityPct ?? 100;

    let status: 'available' | 'limited' | 'sold_out' = 'available';
    if (
      property.publishStatus === 'sold_out' ||
      cfg.availabilityStatus === 'sold_out' ||
      (invRow && totalCount > 0 && availableCount === 0)
    ) {
      status = 'sold_out';
    } else if (
      cfg.availabilityStatus === 'limited' ||
      (invRow && totalCount > 0 && (availableCount <= 4 || availPct <= 25))
    ) {
      status = 'limited';
    } else if (cfg.availabilityStatus === 'available') {
      status = 'available';
    }

    const statusLabel: 'Available' | 'Limited' | 'Sold Out' =
      status === 'sold_out'
        ? 'Sold Out'
        : status === 'limited'
          ? 'Limited'
          : 'Available';

    const plotSqYards =
      cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
        ? Math.round(cfg.plotSizeSqYards)
        : 0;
    const areaSqFt =
      cfg.superBuiltUpSqFt > 0
        ? Math.round(cfg.superBuiltUpSqFt)
        : cfg.carpetAreaSqFt > 0
          ? Math.round(cfg.carpetAreaSqFt)
          : plotSqYards > 0
            ? plotSqYards * 9
            : 0;

    const sizeText =
      property.propertyType === 'Plot' && plotSqYards > 0
        ? `${plotSqYards.toLocaleString('en-IN')} sq.yds`
        : areaSqFt > 0
          ? `${areaSqFt.toLocaleString('en-IN')} sq.ft.`
          : '—';

    const rawUnitLabel =
      property.propertyType === 'Plot' && plotSqYards > 0
        ? `${plotSqYards.toLocaleString('en-IN')} Sq.Yds`
        : (cfg.bhk || '').trim() || (cfg.label || '').trim() || property.propertyType;

    let priceNumeric = 0;
    if (status !== 'sold_out') {
      if (isPlausibleUnitPrice(cfg.allInclusivePrice, currency)) {
        priceNumeric = Math.round(cfg.allInclusivePrice);
      } else if (isPlausibleUnitPrice(cfg.basePrice, currency)) {
        priceNumeric = Math.round(cfg.basePrice);
      } else {
        const availableCfgPrices = inventory.units
          .filter(
            (u) =>
              u.configId === cfg.id &&
              u.status !== 'sold' &&
              isPlausibleUnitPrice(u.price, currency)
          )
          .map((u) => u.price);
        if (availableCfgPrices.length > 0) {
          priceNumeric = Math.round(Math.min(...availableCfgPrices));
        } else if (fallbackRate > 0 && areaSqFt > 0) {
          const billingMult =
            property.propertyType === 'Plot' && plotSqYards > 0
              ? plotSqYards
              : areaSqFt;
          const computed = Math.round(fallbackRate * billingMult);
          if (isPlausibleUnitPrice(computed, currency)) {
            priceNumeric = computed;
          }
        }
      }
    }

    const priceText =
      status === 'sold_out'
        ? '-'
        : priceNumeric > 0
          ? formatCompactUnitPrice(priceNumeric, currency)
          : cfg.priceFormatted && !isCorruptedPriceDisplay(cfg.priceFormatted, currency)
            ? cfg.priceFormatted
            : 'On Request';

    return {
      configId: cfg.id,
      unitLabel: rawUnitLabel,
      fullLabel: cfg.label || rawUnitLabel,
      facing: cfg.facing || '',
      status,
      statusLabel,
      sizeText,
      priceText,
      priceNumeric,
      areaSqFt,
      availableCount,
      totalCount,
    };
  });

  // Prioritize available & limited configurations first, preserving larger/featured order or ascending size neatly
  return rows.sort((a, b) => {
    const rank = (s: PropertyConfigDisplayRow['status']) =>
      s === 'available' ? 0 : s === 'limited' ? 1 : 2;
    const rDiff = rank(a.status) - rank(b.status);
    if (rDiff !== 0) return rDiff;
    return a.areaSqFt - b.areaSqFt;
  });
}

