import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  GitCompareArrows,
  LayoutGrid,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Ruler,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useUnitInventorySync } from '../hooks/useUnitInventorySync';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';
import {
  collectFloorPlanImagesForConfig,
  computeRoomAreaBreakdown,
  formatCarpetEfficiency,
  resolveEffectiveCarpetAreaSqFt,
} from '../utils/carpetAreaCalculator';
import {
  ActiveSearchUnitCriteria,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PropertyMediaItem,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UNIT_SELLER_CATEGORIES,
  UnitAvailabilityStatus,
  UnitSellerCategory,
} from '../types/property';

interface PropertyUnitsTabProps {
  property: PropertyRecord;
  isAdmin: boolean;
  adminUid?: string;
  floorPlanMedia?: PropertyMediaItem[];
  onCalculateConfigCarpetArea?: (configId: string) => Promise<void>;
  calculatingCarpetConfigId?: string | null;
  carpetCalcError?: string | null;
  onSelectUnitForInquiry: (unit: PropertyUnitItem) => void;
  onCalculateEmiForConfig: (configId: string) => void;
  onViewFloorPlanForConfig?: (configId: string, unitId?: string) => void;
  onCompareUnits?: (unitIds: string[], focusUnitId?: string) => void;
  initialUnitId?: string;
  initialSellerFilter?: 'all' | UnitSellerCategory;
  initialPaymentPlanFilter?: 'all' | PaymentPlanOption;
  activeSearchCriteria?: ActiveSearchUnitCriteria | null;
}

type UnitsViewMode = 'grid' | 'chart';
type StatusFilter = 'all' | UnitAvailabilityStatus;

const STATUS_META: Record<
  UnitAvailabilityStatus,
  {
    label: string;
    shortLabel: string;
    cellClasses: string;
    badgeTextClass: string;
  }
> = {
  available: {
    label: 'Available',
    shortLabel: 'Available',
    cellClasses:
      'bg-teal-50/85 border-teal-300 text-teal-950 hover:bg-teal-100/80',
    badgeTextClass: 'text-teal-800',
  },
  reserved: {
    label: 'Reserved',
    shortLabel: 'Reserved',
    cellClasses:
      'bg-amber-50/90 border-amber-300 text-amber-950 hover:bg-amber-100/80',
    badgeTextClass: 'text-amber-800',
  },
  sold: {
    label: 'Sold',
    shortLabel: 'Sold',
    cellClasses:
      'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200/70',
    badgeTextClass: 'text-slate-600',
  },
};

function renderStatusIcon(status: UnitAvailabilityStatus, className = 'w-3 h-3') {
  if (status === 'available') {
    return <CheckCircle2 className={`${className} text-teal-700`} aria-hidden="true" />;
  }
  if (status === 'reserved') {
    return <Clock className={`${className} text-amber-600`} aria-hidden="true" />;
  }
  return <Lock className={`${className} text-slate-400`} aria-hidden="true" />;
}

export const PropertyUnitsTab: React.FC<PropertyUnitsTabProps> = ({
  property,
  isAdmin,
  adminUid,
  floorPlanMedia = [],
  onCalculateConfigCarpetArea,
  calculatingCarpetConfigId,
  carpetCalcError,
  onSelectUnitForInquiry,
  onCalculateEmiForConfig,
  onViewFloorPlanForConfig,
  onCompareUnits,
  initialUnitId = '',
  initialSellerFilter = 'all',
  initialPaymentPlanFilter = 'all',
  activeSearchCriteria = null,
}) => {
  const {
    liveProperty,
    inventory,
    loading: loadingUnits,
    refreshing,
    updatingUnitId,
    statusActionError,
    costSheetMatchedCount,
    refreshInventory,
    updateUnitStatus,
  } = useUnitInventorySync({
    property,
    isAdmin,
    adminUid,
  });

  const [viewMode, setViewMode] = useState<UnitsViewMode>('grid');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sellerFilter, setSellerFilter] = useState<'all' | UnitSellerCategory>(
    initialSellerFilter !== 'all'
      ? initialSellerFilter
      : activeSearchCriteria?.sellerType || 'all'
  );
  const [paymentPlanFilter, setPaymentPlanFilter] = useState<'all' | PaymentPlanOption>(
    initialPaymentPlanFilter !== 'all'
      ? initialPaymentPlanFilter
      : activeSearchCriteria?.paymentPlans?.[0] || 'all'
  );
  const [applySearchCriteria, setApplySearchCriteria] = useState<boolean>(
    Boolean(activeSearchCriteria)
  );
  const [selectedBlock, setSelectedBlock] = useState<string>('all');
  const [selectedConfigId, setSelectedConfigId] = useState<string>('all');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(initialUnitId);
  const [showCarpetBreakdown, setShowCarpetBreakdown] = useState(false);
  const [compareQueueIds, setCompareQueueIds] = useState<string[]>([]);

  const toggleCompareQueue = (unitId: string) => {
    setCompareQueueIds((prev) => {
      if (prev.includes(unitId)) return prev.filter((id) => id !== unitId);
      if (prev.length >= 4) return [...prev.slice(1), unitId];
      return [...prev, unitId];
    });
  };

  useEffect(() => {
    setSelectedBlock('all');
    setSelectedConfigId('all');
    setStatusFilter('all');
    setSellerFilter(
      initialSellerFilter !== 'all'
        ? initialSellerFilter
        : activeSearchCriteria?.sellerType || 'all'
    );
    setPaymentPlanFilter(
      initialPaymentPlanFilter !== 'all'
        ? initialPaymentPlanFilter
        : activeSearchCriteria?.paymentPlans?.[0] || 'all'
    );
    setApplySearchCriteria(Boolean(activeSearchCriteria));
    setSelectedUnitId(initialUnitId);
    setShowCarpetBreakdown(false);
    setCompareQueueIds([]);
  }, [
    property.id,
    initialUnitId,
    initialSellerFilter,
    initialPaymentPlanFilter,
    activeSearchCriteria,
  ]);

  const unitMatchesSearchCriteria = (
    u: PropertyUnitItem,
    criteria: ActiveSearchUnitCriteria
  ): boolean => {
    if (criteria.onlyAvailable && u.status === 'sold') return false;
    if (
      criteria.sellerType &&
      criteria.sellerType !== 'all' &&
      (u.sellerType || 'Builder Unit') !== criteria.sellerType
    ) {
      return false;
    }
    if (criteria.bhk.length > 0) {
      const hay = `${u.bhk || ''} ${u.configLabel || ''}`.toLowerCase();
      const bhkHit = criteria.bhk.some((w) =>
        w === '5+ BHK' ? /[5-9]\s*bhk/i.test(hay) : hay.includes(w.toLowerCase())
      );
      if (!bhkHit) return false;
    }
    if (criteria.minPrice !== null && u.price > 0 && u.price < criteria.minPrice) {
      return false;
    }
    if (criteria.maxPrice !== null && (u.price <= 0 || u.price > criteria.maxPrice)) {
      return false;
    }
    if (criteria.minArea !== null && u.areaSqFt > 0 && u.areaSqFt < criteria.minArea) {
      return false;
    }
    if (criteria.maxArea !== null && u.areaSqFt > 0 && u.areaSqFt > criteria.maxArea) {
      return false;
    }
    if (criteria.minPlotSqYards && criteria.minPlotSqYards > 0) {
      const yds =
        u.plotSizeSqYards && u.plotSizeSqYards > 0
          ? u.plotSizeSqYards
          : Math.round((u.areaSqFt || 0) / 9);
      if (yds > 0 && yds < criteria.minPlotSqYards) return false;
    }
    if (criteria.paymentPlans.length > 0) {
      const unitPlans = sanitizePaymentPlansList(
        u.paymentPlans,
        sanitizePaymentPlansList(liveProperty.paymentPlans, ['Flexible'])
      );
      if (!criteria.paymentPlans.some((p) => unitPlans.includes(p))) return false;
    }
    if (criteria.facing) {
      const wanted = criteria.facing.toLowerCase().replace(/facing/g, '').replace(/[^a-z]/g, '');
      const actual = (u.facing || '').toLowerCase().replace(/facing/g, '').replace(/[^a-z]/g, '');
      if (wanted && (!actual || (wanted.length >= 6 ? actual !== wanted : !actual.includes(wanted)))) {
        return false;
      }
    }
    if (
      criteria.cornerUnitOnly &&
      !u.isCornerUnit &&
      !/\bcorner\b/i.test(`${u.configLabel || ''} ${u.notes || ''}`)
    ) {
      return false;
    }
    if (criteria.floorPreference && criteria.floorPreference !== 'any') {
      const f = u.floorNumber || 0;
      if (criteria.floorPreference === 'ground' && f > 1) return false;
      if (criteria.floorPreference === 'low' && (f < 1 || f > 4)) return false;
      if (criteria.floorPreference === 'mid' && (f < 4 || f > 11)) return false;
      if (criteria.floorPreference === 'high' && f < 10) return false;
    }
    return true;
  };

  const filteredUnits = useMemo(() => {
    return inventory.units.filter((u) => {
      if (applySearchCriteria && activeSearchCriteria && !unitMatchesSearchCriteria(u, activeSearchCriteria)) {
        return false;
      }
      if (selectedBlock !== 'all' && u.blockName !== selectedBlock) return false;
      if (selectedConfigId !== 'all' && u.configId !== selectedConfigId) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (sellerFilter !== 'all' && (u.sellerType || 'Builder Unit') !== sellerFilter) {
        return false;
      }
      if (paymentPlanFilter !== 'all') {
        const unitPlans = sanitizePaymentPlansList(
          u.paymentPlans,
          sanitizePaymentPlansList(liveProperty.paymentPlans, ['Flexible'])
        );
        if (!unitPlans.includes(paymentPlanFilter)) return false;
      }
      return true;
    });
  }, [
    inventory.units,
    applySearchCriteria,
    activeSearchCriteria,
    selectedBlock,
    selectedConfigId,
    statusFilter,
    sellerFilter,
    paymentPlanFilter,
    liveProperty.paymentPlans,
  ]);

  const selectedUnit = useMemo(() => {
    return (
      inventory.units.find((u) => u.id === selectedUnitId) ||
      filteredUnits.find((u) => u.status === 'available') ||
      filteredUnits.find((u) => u.status === 'reserved') ||
      filteredUnits[0] ||
      inventory.units[0] ||
      null
    );
  }, [inventory.units, filteredUnits, selectedUnitId]);

  const selectedUnitConfig = useMemo(() => {
    if (!selectedUnit) return undefined;
    return property.flatConfigs.find(
      (c) =>
        c.id === selectedUnit.configId ||
        c.label.toLowerCase() === selectedUnit.configLabel.toLowerCase()
    );
  }, [property.flatConfigs, selectedUnit]);

  const towerSpecByBlock = useMemo(() => {
    const map = new Map<string, (typeof liveProperty.towers)[number]>();
    for (const t of liveProperty.towers) {
      if (t.name) {
        map.set(t.name.trim().toLowerCase(), t);
      }
    }
    return map;
  }, [liveProperty.towers]);

  const selectedUnitTowerSpec = useMemo(() => {
    if (!selectedUnit?.blockName) return undefined;
    return towerSpecByBlock.get(selectedUnit.blockName.trim().toLowerCase());
  }, [selectedUnit, towerSpecByBlock]);

  const selectedUnitCarpetRooms =
    selectedUnitConfig?.carpetAreaRooms || selectedUnit?.carpetAreaRooms || [];
  const selectedUnitCarpetSource =
    selectedUnitConfig?.carpetAreaSource || selectedUnit?.carpetAreaSource;

  const resolvedUnitCarpetArea = useMemo(() => {
    if (!selectedUnit) return 0;
    return resolveEffectiveCarpetAreaSqFt({
      carpetAreaSqFt:
        selectedUnitConfig && selectedUnitConfig.carpetAreaSqFt > 0
          ? selectedUnitConfig.carpetAreaSqFt
          : selectedUnit.carpetAreaSqFt,
      carpetAreaRooms: selectedUnitCarpetRooms,
      superBuiltUpSqFt:
        selectedUnitConfig?.superBuiltUpSqFt || selectedUnit.areaSqFt,
      plotSizeSqYards: selectedUnit.plotSizeSqYards,
      propertyType: liveProperty.propertyType,
    });
  }, [
    selectedUnit,
    selectedUnitConfig,
    selectedUnitCarpetRooms,
    liveProperty.propertyType,
  ]);

  const selectedUnitRoomBreakdown = useMemo(
    () => computeRoomAreaBreakdown(selectedUnitCarpetRooms),
    [selectedUnitCarpetRooms]
  );
  const selectedUnitFloorPlanUrls = useMemo(() => {
    if (!selectedUnitConfig) return [];
    return collectFloorPlanImagesForConfig(
      selectedUnitConfig,
      floorPlanMedia,
      liveProperty.propertyType
    );
  }, [selectedUnitConfig, floorPlanMedia, liveProperty.propertyType]);

  const groupedByBlockAndFloor = useMemo(() => {
    const blocksMap = new Map<
      string,
      {
        blockName: string;
        floors: { floorNumber: number; units: PropertyUnitItem[] }[];
      }
    >();

    filteredUnits.forEach((u) => {
      let blockEntry = blocksMap.get(u.blockName);
      if (!blockEntry) {
        blockEntry = { blockName: u.blockName, floors: [] };
        blocksMap.set(u.blockName, blockEntry);
      }
      let floorEntry = blockEntry.floors.find(
        (f) => f.floorNumber === u.floorNumber
      );
      if (!floorEntry) {
        floorEntry = { floorNumber: u.floorNumber, units: [] };
        blockEntry.floors.push(floorEntry);
      }
      floorEntry.units.push(u);
    });

    const result = Array.from(blocksMap.values());
    result.forEach((block) => {
      block.floors.sort((a, b) =>
        inventory.hasMultiFloorTowers
          ? b.floorNumber - a.floorNumber
          : a.floorNumber - b.floorNumber
      );
      block.floors.forEach((f) => {
        f.units.sort((a, b) => a.unitIndexOnFloor - b.unitIndexOnFloor);
      });
    });

    return result;
  }, [filteredUnits, inventory.hasMultiFloorTowers]);

  const isPlot = liveProperty.propertyType === 'Plot';
  const isVilla = liveProperty.propertyType === 'Villa';

  const chartConfigData = useMemo(
    () =>
      inventory.configs.map((c) => ({
        name: c.bhk || c.label,
        fullLabel: c.label,
        Available: c.available,
        Reserved: c.reserved,
        Sold: c.sold,
      })),
    [inventory.configs]
  );

  const chartBlockData = useMemo(
    () =>
      inventory.blocks.map((b) => ({
        name: b.blockName,
        Available: b.available,
        Reserved: b.reserved,
        Sold: b.sold,
      })),
    [inventory.blocks]
  );

  const chartFloorBandData = useMemo(
    () =>
      inventory.floorBands.map((fb) => ({
        name: fb.floorRange,
        bandLabel: fb.bandLabel,
        Available: fb.available,
        Reserved: fb.reserved,
        Sold: fb.sold,
      })),
    [inventory.floorBands]
  );

  return (
    <div className="space-y-5">
      {/* Header & View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-700" />
            {isPlot
              ? 'Plot Types & Inventory Status'
              : isVilla
                ? 'Villa Types & Availability Matrix'
                : 'Unit Types & Availability Matrix'}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {costSheetMatchedCount > 0 && inventory.persistedOverrideCount > 0
              ? `Synced with ${inventory.persistedOverrideCount} unit status updates and ${costSheetMatchedCount} cost-sheet inventory allocations.`
              : costSheetMatchedCount > 0
                ? `Synced with ${costSheetMatchedCount} cost-sheet inventory allocations across every floor and wing.`
                : inventory.persistedOverrideCount > 0
                  ? `Synced with ${inventory.persistedOverrideCount} live Firestore unit status updates · Inspect unit types and availability below.`
                  : 'Unit types paired with Available, Reserved, and Sold status across every floor and wing.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => void refreshInventory()}
            disabled={refreshing || loadingUnits}
            aria-label="Refresh unit inventory"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Stacking Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('chart')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'chart'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Availability Chart
            </button>
          </div>
        </div>
      </div>

      {activeSearchCriteria && (
        <div className="px-3.5 py-2.5 rounded-xl border border-teal-200 bg-teal-50/75 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0 text-teal-950">
            <span className="font-semibold">
              {applySearchCriteria
                ? `Filtered to matching units (${filteredUnits.length} of ${inventory.totalCount})`
                : 'Showing full project unit inventory'}
            </span>
            <span className="text-teal-800 ml-2">· {activeSearchCriteria.label}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setApplySearchCriteria((prev) => {
                const next = !prev;
                if (!next) {
                  setSellerFilter('all');
                  setPaymentPlanFilter('all');
                } else {
                  setSellerFilter(activeSearchCriteria.sellerType || 'all');
                  setPaymentPlanFilter(activeSearchCriteria.paymentPlans?.[0] || 'all');
                }
                return next;
              });
            }}
            className="px-2.5 py-1 rounded-md bg-white border border-teal-300 text-teal-800 hover:bg-teal-100 font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            {applySearchCriteria ? 'Show All Units' : 'Only Matching Units'}
          </button>
        </div>
      )}

      {/* 4-Column Summary KPI Strip */}
      {loadingUnits ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-[78px] rounded-xl border border-slate-200 bg-slate-50 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
            <p className="text-[11px] text-slate-500">Total Units</p>
            <p className="font-mono-nums text-lg font-bold text-slate-950 mt-0.5">
              {inventory.totalCount}
            </p>
            <p className="font-mono-nums text-[11px] text-slate-500 mt-0.5 truncate">
              From {inventory.minAvailablePriceFormatted}
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50/75">
            <p className="text-[11px] text-teal-800 flex items-center gap-1 font-medium">
              <CheckCircle2 className="w-3 h-3 text-teal-700" />
              Available
            </p>
            <p className="font-mono-nums text-lg font-bold text-teal-900 mt-0.5">
              {inventory.availableCount}
            </p>
            <p className="font-mono-nums text-[11px] text-teal-800 mt-0.5">
              {inventory.availabilityPct}% open
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/80">
            <p className="text-[11px] text-amber-800 flex items-center gap-1 font-medium">
              <Clock className="w-3 h-3 text-amber-600" />
              Reserved
            </p>
            <p className="font-mono-nums text-lg font-bold text-amber-900 mt-0.5">
              {inventory.reservedCount}
            </p>
            <p className="font-mono-nums text-[11px] text-amber-800 mt-0.5">
              {inventory.reservedPct}% held
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
            <p className="text-[11px] text-slate-600 flex items-center gap-1 font-medium">
              <Lock className="w-3 h-3 text-slate-500" />
              Sold
            </p>
            <p className="font-mono-nums text-lg font-bold text-slate-800 mt-0.5">
              {inventory.soldCount}
            </p>
            <p className="font-mono-nums text-[11px] text-slate-500 mt-0.5">
              {inventory.soldPct}% booked
            </p>
          </div>
        </div>
      )}

      {/* Overall 3-State Absorption Bar */}
      <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-900">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
              Available ({inventory.availableCount})
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-900">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              Reserved ({inventory.reservedCount})
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              Sold ({inventory.soldCount})
            </span>
          </div>
          <span className="font-mono-nums text-[11px] text-slate-500">
            Showing {filteredUnits.length} of {inventory.totalCount} units
          </span>
        </div>
        <div
          className="h-2.5 w-full rounded-md overflow-hidden bg-slate-200 flex"
          role="img"
          aria-label={`${inventory.availableCount} available (${inventory.availabilityPct}%), ${inventory.reservedCount} reserved (${inventory.reservedPct}%), ${inventory.soldCount} sold (${inventory.soldPct}%)`}
        >
          <div
            className="h-full bg-teal-700 transition-all duration-300"
            style={{ width: `${inventory.availabilityPct}%` }}
          />
          <div
            className="h-full bg-amber-500 transition-all duration-300"
            style={{ width: `${inventory.reservedPct}%` }}
          />
          <div
            className="h-full bg-slate-300 transition-all duration-300"
            style={{ width: `${inventory.soldPct}%` }}
          />
        </div>
      </div>

      {/* Unit Types × Availability Breakdown (Click to filter grid by Unit Type) */}
      {inventory.configs.length > 0 && (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">
              Availability by Unit Type
            </span>
            {selectedConfigId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedConfigId('all')}
                className="text-[11px] font-medium text-teal-800 hover:underline"
              >
                Show all unit types
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4 font-medium">Unit Type</th>
                  <th className="py-2 px-3 font-medium">Size & Price</th>
                  <th className="py-2 px-3 font-medium text-right text-teal-800">
                    Available
                  </th>
                  <th className="py-2 px-3 font-medium text-right text-amber-800">
                    Reserved
                  </th>
                  <th className="py-2 px-3 font-medium text-right text-slate-600">
                    Sold
                  </th>
                  <th className="py-2 px-4 font-medium w-32 hidden sm:table-cell">
                    Status Mix
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inventory.configs.map((cfg) => {
                  const isActiveRow = selectedConfigId === cfg.configId;
                  return (
                    <tr
                      key={cfg.configId}
                      onClick={() =>
                        setSelectedConfigId((prev) =>
                          prev === cfg.configId ? 'all' : cfg.configId
                        )
                      }
                      className={`cursor-pointer transition-colors ${
                        isActiveRow
                          ? 'bg-teal-50/70'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-950">
                          {cfg.bhk}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {cfg.label}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-nums text-slate-700 whitespace-nowrap">
                        <div>{cfg.areaLabel}</div>
                        <div className="text-[11px] text-slate-500">
                          {cfg.priceFormatted}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-teal-800">
                        {cfg.available}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-amber-700">
                        {cfg.reserved}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums text-slate-600">
                        {cfg.sold}
                      </td>
                      <td className="py-2.5 px-4 hidden sm:table-cell">
                        <div className="h-2 w-full rounded-sm overflow-hidden bg-slate-200 flex">
                          <div
                            className="h-full bg-teal-700"
                            style={{ width: `${cfg.availabilityPct}%` }}
                          />
                          <div
                            className="h-full bg-amber-500"
                            style={{ width: `${cfg.reservedPct}%` }}
                          />
                          <div
                            className="h-full bg-slate-300"
                            style={{ width: `${cfg.soldPct}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Seller Category Interactive Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/80">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSellerFilter('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              sellerFilter === 'all'
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            All Sellers ({inventory.totalCount})
          </button>
          {UNIT_SELLER_CATEGORIES.map((category) => {
            const count = inventory.sellerCounts[category] || 0;
            const active = sellerFilter === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() =>
                  setSellerFilter((prev) => (prev === category ? 'all' : category))
                }
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {category} ({count})
              </button>
            );
          })}
        </div>

        <select
          aria-label="Filter units by accepted payment plan"
          value={paymentPlanFilter}
          onChange={(e) =>
            setPaymentPlanFilter(e.target.value as 'all' | PaymentPlanOption)
          }
          className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Payment Plans</option>
          {PAYMENT_PLAN_OPTIONS.map((plan) => (
            <option key={plan} value={plan}>
              {plan}
            </option>
          ))}
        </select>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'available', 'reserved', 'sold'] as StatusFilter[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {st === 'all'
                ? `All (${inventory.totalCount})`
                : st === 'available'
                  ? `Available (${inventory.availableCount})`
                  : st === 'reserved'
                    ? `Reserved (${inventory.reservedCount})`
                    : `Sold (${inventory.soldCount})`}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {inventory.blocks.length > 1 && (
            <select
              aria-label="Filter by tower or block"
              value={selectedBlock}
              onChange={(e) => setSelectedBlock(e.target.value)}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-700"
            >
              <option value="all">
                All {isPlot ? 'Phases' : isVilla ? 'Clusters' : 'Towers'} ({inventory.blocks.length})
              </option>
              {inventory.blocks.map((b) => (
                <option key={b.blockName} value={b.blockName}>
                  {b.blockName} ({b.available} avail)
                </option>
              ))}
            </select>
          )}

          {inventory.configs.length > 1 && (
            <select
              aria-label="Filter by unit type"
              value={selectedConfigId}
              onChange={(e) => setSelectedConfigId(e.target.value)}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-700"
            >
              <option value="all">All Unit Types</option>
              {inventory.configs.map((c) => (
                <option key={c.configId} value={c.configId}>
                  {c.bhk} · {c.label} ({c.available} avail)
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Main Visualization Area */}
      {viewMode === 'chart' ? (
        <div className="space-y-5">
          {/* Chart 1: Availability by Unit Type */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-slate-950">
                  Available, Reserved & Sold by Unit Type
                </h4>
                <p className="text-[11px] text-slate-500">
                  Unit inventory split across configurations (e.g., 2 BHK, 3 BHK, 4 BHK)
                </p>
              </div>
              <span className="font-mono-nums text-[11px] text-slate-500">
                {inventory.configs.length} unit types
              </span>
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartConfigData}
                  margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Available" stackId="inv" fill="#0F766E" />
                  <Bar dataKey="Reserved" stackId="inv" fill="#D97706" />
                  <Bar dataKey="Sold" stackId="inv" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Tower/Cluster & Floor-Tier Breakdown */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
              <div>
                <h4 className="text-xs font-semibold text-slate-950">
                  {isPlot
                    ? 'Phase-Wise Availability'
                    : isVilla
                      ? 'Cluster-Wise Availability'
                      : 'Tower-Wise Availability'}
                </h4>
                <p className="text-[11px] text-slate-500">
                  Available, Reserved & Sold counts across wings
                </p>
              </div>
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartBlockData}
                    margin={{ top: 8, right: 8, left: -14, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10, fill: '#475569' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E2E8F0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="Available" stackId="blk" fill="#0F766E" />
                    <Bar dataKey="Reserved" stackId="blk" fill="#D97706" />
                    <Bar dataKey="Sold" stackId="blk" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {chartFloorBandData.length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <div>
                  <h4 className="text-xs font-semibold text-slate-950">
                    Floor-Tier Absorption
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Available, Reserved & Sold across elevation bands
                  </p>
                </div>
                <div className="h-[200px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartFloorBandData}
                      margin={{ top: 8, right: 8, left: -14, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 10, fill: '#475569' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E2E8F0',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="Available" stackId="flr" fill="#0F766E" />
                      <Bar dataKey="Reserved" stackId="flr" fill="#D97706" />
                      <Bar dataKey="Sold" stackId="flr" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Stacking Grid View */
        <div className="space-y-4">
          {filteredUnits.length === 0 ? (
            <div className="p-8 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
              <p className="text-xs font-medium text-slate-700">
                No units match your active filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setSellerFilter('all');
                  setPaymentPlanFilter('all');
                  setSelectedBlock('all');
                  setSelectedConfigId('all');
                }}
                className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 rounded-lg hover:bg-teal-50"
              >
                Reset Unit Filters
              </button>
            </div>
          ) : (
            <div
              onWheel={handleScrollChaining}
              className={`space-y-4 max-h-[460px] overscroll-auto ${SUB_SCROLLER_CLASS}`}
            >
              {groupedByBlockAndFloor.map((block) => {
                const blockSummary = inventory.blocks.find(
                  (b) => b.blockName === block.blockName
                );
                const blockTowerSpec = towerSpecByBlock.get(
                  block.blockName.trim().toLowerCase()
                );
                return (
                  <div
                    key={block.blockName}
                    className="border border-slate-200 rounded-xl overflow-hidden bg-white"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {blockTowerSpec?.phaseName ? `${blockTowerSpec.phaseName} · ` : ''}
                        {block.blockName}
                        {blockTowerSpec?.completionDate ? (
                          <span className="font-normal text-slate-500 ml-1.5">
                            · Handover {blockTowerSpec.completionDate}
                          </span>
                        ) : null}
                      </span>
                      {blockSummary && (
                        <span className="font-mono-nums text-[11px] text-slate-600">
                          {blockSummary.available} Available · {blockSummary.reserved} Reserved ·{' '}
                          {blockSummary.sold} Sold
                        </span>
                      )}
                    </div>

                    {inventory.hasMultiFloorTowers ? (
                      <div className="divide-y divide-slate-100">
                        {block.floors.map((floor) => (
                          <div
                            key={floor.floorNumber}
                            className="px-3 py-2 flex items-center gap-3"
                          >
                            <span className="w-10 shrink-0 font-mono-nums text-[11px] font-semibold text-slate-500 text-right">
                              F{String(floor.floorNumber).padStart(2, '0')}
                            </span>
                            <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {floor.units.map((unit) => {
                                const isSelected = selectedUnit?.id === unit.id;
                                const meta = STATUS_META[unit.status];
                                return (
                                  <button
                                    key={unit.id}
                                    type="button"
                                    onClick={() => setSelectedUnitId(unit.id)}
                                    aria-label={`Unit ${unit.unitNumber}, ${unit.bhk}, ${meta.label}`}
                                    className={`px-2.5 py-2 rounded-lg border text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                                      meta.cellClasses
                                    } ${isSelected ? 'ring-2 ring-teal-700 border-teal-700' : ''}`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-mono-nums text-xs font-bold truncate">
                                        {unit.unitNumber}
                                      </span>
                                      {renderStatusIcon(unit.status)}
                                    </div>
                                    <div className="flex items-center justify-between gap-1 mt-0.5 text-[10px]">
                                      <span className="font-medium truncate">
                                        {unit.bhk}
                                      </span>
                                      <span
                                        className={`font-semibold shrink-0 ${meta.badgeTextClass}`}
                                      >
                                        {meta.shortLabel}
                                      </span>
                                    </div>
                                    {((unit.sellerType && unit.sellerType !== 'Builder Unit') ||
                                      unit.ownerName) && (
                                      <div className="mt-0.5 text-[10px] text-slate-600 truncate">
                                        {unit.sellerType || 'Builder Unit'}
                                        {unit.ownerName ? ` · ${unit.ownerName}` : ''}
                                        {unit.paymentPlans && unit.paymentPlans.length > 0
                                          ? ` · ${unit.paymentPlans[0]}`
                                          : ''}
                                      </div>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-3 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
                        {block.floors
                          .flatMap((f) => f.units)
                          .map((unit) => {
                            const isSelected = selectedUnit?.id === unit.id;
                            const meta = STATUS_META[unit.status];
                            return (
                              <button
                                key={unit.id}
                                type="button"
                                onClick={() => setSelectedUnitId(unit.id)}
                                aria-label={`Unit ${unit.unitNumber}, ${unit.bhk}, ${meta.label}`}
                                className={`px-2.5 py-2 rounded-lg border text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                                  meta.cellClasses
                                } ${isSelected ? 'ring-2 ring-teal-700 border-teal-700' : ''}`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-mono-nums text-xs font-bold truncate">
                                    {unit.unitNumber}
                                  </span>
                                  {renderStatusIcon(unit.status)}
                                </div>
                                <div className="flex items-center justify-between gap-1 mt-0.5 text-[10px]">
                                  <span className="font-medium truncate">
                                    {unit.bhk}
                                  </span>
                                  <span
                                    className={`font-semibold shrink-0 ${meta.badgeTextClass}`}
                                  >
                                    {meta.shortLabel}
                                  </span>
                                </div>
                                {((unit.sellerType && unit.sellerType !== 'Builder Unit') ||
                                  unit.ownerName) && (
                                  <div className="mt-0.5 text-[10px] text-slate-600 truncate">
                                    {unit.sellerType || 'Builder Unit'}
                                    {unit.ownerName ? ` · ${unit.ownerName}` : ''}
                                    {unit.paymentPlans && unit.paymentPlans.length > 0
                                      ? ` · ${unit.paymentPlans[0]}`
                                      : ''}
                                  </div>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Selected Unit Spec Inspector */}
      {selectedUnit && (
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>
                  {selectedUnitTowerSpec?.phaseName
                    ? `${selectedUnitTowerSpec.phaseName} · `
                    : ''}
                  {selectedUnit.blockName}
                </span>
                {selectedUnitTowerSpec?.completionDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Handover {selectedUnitTowerSpec.completionDate}</span>
                  </>
                )}
                {selectedUnitTowerSpec?.reraId && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-nums">
                      RERA {selectedUnitTowerSpec.reraId}
                    </span>
                  </>
                )}
                {inventory.hasMultiFloorTowers && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-nums">
                      Floor {selectedUnit.floorNumber}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    STATUS_META[selectedUnit.status].badgeTextClass
                  }`}
                >
                  {renderStatusIcon(selectedUnit.status, 'w-3.5 h-3.5')}
                  {STATUS_META[selectedUnit.status].label}
                </span>
              </div>
              <h4 className="font-display text-base font-bold text-slate-950 mt-0.5">
                Unit {selectedUnit.unitNumber} · {selectedUnit.bhk} ({selectedUnit.configLabel})
              </h4>
            </div>

            <div className="text-left sm:text-right">
              <p className="text-[11px] text-slate-500">All-Inclusive Price</p>
              <p className="font-mono-nums text-base font-bold text-teal-800">
                {selectedUnit.priceFormatted}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-200 text-xs">
            <div>
              <p className="text-[11px] text-slate-500">Unit Type & Category</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {selectedUnit.bhk} · {selectedUnit.unitCategory || liveProperty.propertyType}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">
                {selectedUnit.plotSizeSqYards ? 'Plot Extent' : 'Super Built-Up'}
              </p>
              <p className="font-mono-nums font-semibold text-slate-900 mt-0.5">
                {selectedUnit.plotSizeSqYards
                  ? `${selectedUnit.plotSizeSqYards.toLocaleString()} Sq.Yds`
                  : `${selectedUnit.areaSqFt.toLocaleString()} sq.ft.`}
              </p>
              {selectedUnit.plotSizeSqYards && (
                <p className="font-mono-nums text-[10px] text-slate-500 mt-0.5">
                  ({selectedUnit.areaSqFt.toLocaleString()} sq.ft.)
                </p>
              )}
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Carpet Area</p>
              <p className="font-mono-nums font-semibold text-slate-900 mt-0.5">
                {resolvedUnitCarpetArea.toLocaleString()} sq.ft.
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                {!selectedUnit.plotSizeSqYards &&
                  formatCarpetEfficiency(resolvedUnitCarpetArea, selectedUnit.areaSqFt) && (
                    <span className="text-[10px] text-slate-500 font-mono-nums">
                      {formatCarpetEfficiency(resolvedUnitCarpetArea, selectedUnit.areaSqFt)} eff.
                    </span>
                  )}
                {selectedUnitCarpetSource === 'floor_plan_dimensions' && (
                  <span className="text-[10px] text-teal-800 font-medium">
                    · From plan
                  </span>
                )}
                {!selectedUnit.plotSizeSqYards &&
                  selectedUnitConfig &&
                  onCalculateConfigCarpetArea &&
                  selectedUnitFloorPlanUrls.length > 0 && (
                    <button
                      type="button"
                      disabled={calculatingCarpetConfigId === selectedUnitConfig.id}
                      onClick={() => {
                        void onCalculateConfigCarpetArea(selectedUnitConfig.id).then(() => {
                          setShowCarpetBreakdown(true);
                        });
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-60"
                    >
                      {calculatingCarpetConfigId === selectedUnitConfig.id ? (
                        <>
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          Calculating...
                        </>
                      ) : selectedUnitCarpetRooms.length > 0 ? (
                        'Recalc'
                      ) : (
                        <>
                          <Ruler className="w-2.5 h-2.5" />
                          Calc from plan
                        </>
                      )}
                    </button>
                  )}
              </div>
              {selectedUnitCarpetRooms.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCarpetBreakdown((prev) => !prev)}
                  className="text-[10px] font-medium text-slate-600 hover:text-slate-950 underline mt-0.5"
                >
                  {showCarpetBreakdown
                    ? 'Hide room breakdown'
                    : `View ${selectedUnitCarpetRooms.length} rooms`}
                </button>
              )}
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Seller & Owner</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {selectedUnit.sellerType || 'Builder Unit'}
                {selectedUnit.ownerName ? ` · ${selectedUnit.ownerName}` : ''}
                {selectedUnit.isCornerUnit ? ' · Corner' : ''}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Orientation & Source</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {selectedUnit.facing} ·{' '}
                {selectedUnit.isPersisted ? 'Live Record' : 'Matrix'}
              </p>
            </div>
          </div>

          {carpetCalcError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
              {carpetCalcError}
            </p>
          )}

          {showCarpetBreakdown && selectedUnitCarpetRooms.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="px-3 py-2 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-800 flex items-center gap-1.5">
                  <Ruler className="w-3 h-3 text-teal-700" />
                  Floor Plan Carpet Area Breakdown ({selectedUnit.configLabel})
                </span>
                <span className="font-mono-nums text-[11px] font-bold text-teal-800">
                  Total: {resolvedUnitCarpetArea.toLocaleString()} sq.ft.
                  {selectedUnitRoomBreakdown.balconySqFt +
                    selectedUnitRoomBreakdown.utilitySqFt >
                  0
                    ? ` (incl. ${(
                        selectedUnitRoomBreakdown.balconySqFt +
                        selectedUnitRoomBreakdown.utilitySqFt
                      ).toLocaleString()} sq.ft. Utility & Balconies)`
                    : ''}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-100 text-[11px]">
                {selectedUnitCarpetRooms.map((rm, idx) => (
                  <div
                    key={`${rm.room}-${idx}`}
                    className="px-3 py-1.5 bg-white flex items-center justify-between gap-2"
                  >
                    <span className="text-slate-700 truncate">
                      {rm.room}
                      {rm.dimensions ? (
                        <span className="text-slate-400 font-mono-nums ml-1.5">
                          ({rm.dimensions})
                        </span>
                      ) : null}
                    </span>
                    <span className="font-mono-nums font-medium text-slate-900 shrink-0">
                      {rm.areaSqFt.toLocaleString()} sq.ft.
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <div>
              <span className="text-[11px] text-slate-500 mr-2">
                Accepted Payment Plans:
              </span>
              <span className="font-medium text-slate-900">
                {sanitizePaymentPlansList(
                  selectedUnit.paymentPlans,
                  sanitizePaymentPlansList(liveProperty.paymentPlans, ['Flexible'])
                ).join(' · ')}
              </span>
            </div>
            {selectedUnit.notes && (
              <p className="text-[11px] text-slate-600">{selectedUnit.notes}</p>
            )}
          </div>

          {statusActionError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
              {statusActionError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {selectedUnit.status !== 'sold' && (
              <button
                type="button"
                onClick={() => onSelectUnitForInquiry(selectedUnit)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
              >
                {selectedUnit.status === 'reserved'
                  ? `Request Waitlist for ${selectedUnit.unitNumber}`
                  : `Inquire About Unit ${selectedUnit.unitNumber}`}
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}

            {onCompareUnits && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onCompareUnits(
                      compareQueueIds.length >= 2 ? compareQueueIds : [],
                      selectedUnit.id
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <GitCompareArrows className="w-3.5 h-3.5 text-teal-700" />
                  Compare Price Sheets
                </button>

                <button
                  type="button"
                  onClick={() => toggleCompareQueue(selectedUnit.id)}
                  className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    compareQueueIds.includes(selectedUnit.id)
                      ? 'bg-teal-50 border-teal-300 text-teal-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {compareQueueIds.includes(selectedUnit.id) ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
                      Selected ({compareQueueIds.length}/4)
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      Add to Compare ({compareQueueIds.length}/4)
                    </>
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onCalculateEmiForConfig(selectedUnit.configId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5" />
              Calculate EMI
            </button>

            {onViewFloorPlanForConfig && (
              <button
                type="button"
                onClick={() =>
                  onViewFloorPlanForConfig(selectedUnit.configId, selectedUnit.id)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Ruler className="w-3.5 h-3.5" />
                View Layout
              </button>
            )}

            {isAdmin && adminUid && (
              <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg ml-auto">
                <span className="text-[11px] text-slate-500 px-1.5">Set Status:</span>
                {(['available', 'reserved', 'sold'] as UnitAvailabilityStatus[]).map(
                  (targetStatus) => {
                    const active = selectedUnit.status === targetStatus;
                    const busy = updatingUnitId === selectedUnit.id;
                    return (
                      <button
                        key={targetStatus}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void updateUnitStatus(selectedUnit, targetStatus)
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? targetStatus === 'available'
                              ? 'bg-teal-700 text-white'
                              : targetStatus === 'reserved'
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-700 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {busy && active && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        {STATUS_META[targetStatus].label}
                      </button>
                    );
                  }
                )}
              </div>
            )}
          </div>
          {onCompareUnits && compareQueueIds.length > 0 && (
            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 text-slate-700">
                <span className="font-medium text-slate-500">Compare tray:</span>
                {compareQueueIds.map((uid) => {
                  const u = inventory.units.find((item) => item.id === uid);
                  if (!u) return null;
                  return (
                    <span
                      key={uid}
                      className="inline-flex items-center gap-1 font-mono-nums text-[11px] font-semibold text-slate-900 bg-white border border-slate-200 rounded px-2 py-0.5"
                    >
                      {u.unitNumber} ({u.sellerType || 'Builder Unit'})
                      <button
                        type="button"
                        aria-label={`Remove ${u.unitNumber} from compare list`}
                        onClick={() => toggleCompareQueue(uid)}
                        className="text-slate-400 hover:text-red-700"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setCompareQueueIds([])}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onCompareUnits(
                      compareQueueIds.length >= 2 ? compareQueueIds : [],
                      compareQueueIds.length === 1 ? compareQueueIds[0] : selectedUnit.id
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
                >
                  <GitCompareArrows className="w-3.5 h-3.5" />
                  {compareQueueIds.length >= 2
                    ? `Compare ${compareQueueIds.length} Units`
                    : 'Compare with Similar Units'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
