import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileDown,
  GitCompareArrows,
  MessageSquare,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  PAYMENT_PLAN_DETAILS,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PropertyRecord,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UNIT_SELLER_CATEGORIES,
  UnitSellerCategory,
} from '../types/property';
import {
  downloadCostSheetPdf,
  formatCurrencyExact,
} from '../utils/costSheetGenerator';
import {
  buildUnitComparisonColumn,
  ComparisonComponentCell,
  ComparisonPresetId,
  getAvailableComparisonPresets,
  normalizeUnitMatchKey,
  pickSmartComparisonUnits,
  UnitComparisonColumnData,
} from '../utils/unitPriceComparison';

interface UnitPriceComparisonPanelProps {
  property: PropertyRecord;
  units: PropertyUnitItem[];
  initialSelectedUnitIds?: string[];
  initialFocusUnitId?: string | null;
  onSelectUnitForInquiry?: (unit: PropertyUnitItem) => void;
  onFeedback?: (message: string) => void;
}

const SELLER_ORDER: UnitSellerCategory[] = [...UNIT_SELLER_CATEGORIES];

function formatCompactDelta(amount: number, currency = 'INR'): string {
  const abs = Math.abs(Math.round(amount));
  if (currency === 'INR') {
    if (abs >= 10_000_000) return `₹${(abs / 10_000_000).toFixed(2)} Cr`;
    if (abs >= 100_000) return `₹${(abs / 100_000).toFixed(2)} L`;
    return `₹${abs.toLocaleString('en-IN')}`;
  }
  return formatCurrencyExact(abs, currency);
}

function renderComponentCell(
  cell: ComparisonComponentCell,
  currency: string
): React.ReactNode {
  if (cell.amount > 0) {
    return (
      <div className="space-y-0.5 font-mono-nums">
        <p className="font-medium text-slate-900">
          {formatCurrencyExact(cell.amount, currency)}
        </p>
        <p className="text-[11px] font-sans text-slate-500">
          {cell.calcMode === 'per_area' && cell.rate > 0
            ? `${formatCurrencyExact(cell.rate, currency)} / ${cell.uom}`
            : cell.note || 'Fixed surcharge'}
        </p>
      </div>
    );
  }
  if (cell.mode === 'included') {
    return (
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-teal-700">Included</p>
        {cell.note && (
          <p className="text-[11px] text-slate-500 line-clamp-1">{cell.note}</p>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-slate-500">Not Included</p>
      {cell.note && (
        <p className="text-[11px] text-slate-400 line-clamp-1">{cell.note}</p>
      )}
    </div>
  );
}

export const UnitPriceComparisonPanel: React.FC<UnitPriceComparisonPanelProps> = ({
  property,
  units,
  initialSelectedUnitIds,
  initialFocusUnitId = null,
  onSelectUnitForInquiry,
  onFeedback,
}) => {
  const presets = useMemo(() => getAvailableComparisonPresets(units), [units]);

  const [activePreset, setActivePreset] = useState<ComparisonPresetId | 'custom'>(
    () => presets[0]?.id || 'unit_variants'
  );
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>(() => {
    if (initialSelectedUnitIds && initialSelectedUnitIds.length >= 2) {
      return initialSelectedUnitIds.slice(0, 4);
    }
    return pickSmartComparisonUnits(units, {
      focusUnitId: initialFocusUnitId,
      preset: presets[0]?.id,
      maxColumns: 4,
    }).map((u) => u.id);
  });

  const [globalPlanMode, setGlobalPlanMode] = useState<'native' | PaymentPlanOption>(
    'native'
  );
  const [columnPlans, setColumnPlans] = useState<Record<string, PaymentPlanOption>>(
    {}
  );
  const [differencesOnly, setDifferencesOnly] = useState(false);

  const lastAppliedTriggerRef = useRef<string>('');

  // Sync only when caller explicitly sends a new focus/selection trigger (preserving user manual swaps)
  useEffect(() => {
    const idsSig = (initialSelectedUnitIds || []).join(',');
    const triggerSig = `${property.id}::${initialFocusUnitId || ''}::${idsSig}`;
    if (lastAppliedTriggerRef.current === triggerSig) {
      return;
    }

    if (initialSelectedUnitIds && initialSelectedUnitIds.length >= 2) {
      lastAppliedTriggerRef.current = triggerSig;
      setSelectedUnitIds(initialSelectedUnitIds.slice(0, 4));
      setActivePreset('custom');
      setColumnPlans({});
      return;
    }

    if (initialFocusUnitId && units.some((u) => u.id === initialFocusUnitId)) {
      lastAppliedTriggerRef.current = triggerSig;
      const smart = pickSmartComparisonUnits(units, {
        focusUnitId: initialFocusUnitId,
        maxColumns: 4,
      });
      if (smart.length > 0) {
        setSelectedUnitIds(smart.map((u) => u.id));
        const focusSeller = units.find((u) => u.id === initialFocusUnitId)?.sellerType;
        const matchedPreset =
          focusSeller === 'Investor Unit'
            ? presets.find((p) => p.id === 'investor_builder_resale')?.id
            : focusSeller === 'Resale'
              ? presets.find((p) => p.id === 'builder_vs_resale')?.id
              : presets.find((p) => p.id === 'landlord_builder_resale')?.id;
        setActivePreset(matchedPreset || presets[0]?.id || 'unit_variants');
        setColumnPlans({});
      }
    }
  }, [property.id, initialSelectedUnitIds, initialFocusUnitId, units, presets]);

  // Keep valid selection if property or unit list reloads
  useEffect(() => {
    const validIds = new Set(units.map((u) => u.id));
    setSelectedUnitIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length >= Math.min(2, units.length)) {
        return kept;
      }
      return pickSmartComparisonUnits(units, {
        focusUnitId: initialFocusUnitId,
        preset: presets[0]?.id,
        maxColumns: 4,
      }).map((u) => u.id);
    });
  }, [property.id, units, initialFocusUnitId, presets]);

  const selectedUnits = useMemo(() => {
    const unitMap = new Map(units.map((u) => [u.id, u]));
    return selectedUnitIds
      .map((id) => unitMap.get(id))
      .filter((u): u is PropertyUnitItem => Boolean(u));
  }, [units, selectedUnitIds]);

  const availableProjectPlans = useMemo(() => {
    const set = new Set<PaymentPlanOption>(
      sanitizePaymentPlansList(property.paymentPlans, ['Flexible'])
    );
    units.forEach((u) => {
      sanitizePaymentPlansList(u.paymentPlans).forEach((p) => set.add(p));
    });
    return PAYMENT_PLAN_OPTIONS.filter((p) => set.has(p));
  }, [property.paymentPlans, units]);

  const columns: UnitComparisonColumnData[] = useMemo(() => {
    return selectedUnits.map((unit) => {
      const override =
        columnPlans[unit.id] ??
        (globalPlanMode === 'native' ? 'native' : globalPlanMode);
      return buildUnitComparisonColumn({
        property,
        unit,
        planOverride: override,
      });
    });
  }, [selectedUnits, columnPlans, globalPlanMode, property]);

  const groupedUnitsForSelect = useMemo(() => {
    const bySeller = new Map<UnitSellerCategory, PropertyUnitItem[]>();
    SELLER_ORDER.forEach((cat) => bySeller.set(cat, []));
    units.forEach((u) => {
      const cat: UnitSellerCategory = u.sellerType || 'Builder Unit';
      const arr = bySeller.get(cat) || [];
      arr.push(u);
      bySeller.set(cat, arr);
    });
    return Array.from(bySeller.entries())
      .filter(([, list]) => list.length > 0)
      .map(([cat, list]) => ({
        category: cat,
        items: [...list].sort((a, b) => {
          const rank = (s: PropertyUnitItem['status']) =>
            s === 'available' ? 0 : s === 'reserved' ? 1 : 2;
          const rDiff = rank(a.status) - rank(b.status);
          if (rDiff !== 0) return rDiff;
          return a.unitNumber.localeCompare(b.unitNumber, undefined, {
            numeric: true,
          });
        }),
      }));
  }, [units]);

  const lowestGrandTotal = useMemo(() => {
    const totals = columns
      .map((c) => c.doc.grandTotalPayable)
      .filter((v) => v > 0);
    return totals.length > 0 ? Math.min(...totals) : 0;
  }, [columns]);

  // Benchmark against the Builder column if present, otherwise the highest grand total
  const benchmarkColumn = useMemo(() => {
    if (columns.length < 2) return null;
    const builderCols = columns.filter((c) => c.sellerType === 'Builder Unit');
    if (builderCols.length > 0) {
      return builderCols.reduce((prev, cur) =>
        cur.doc.grandTotalPayable > prev.doc.grandTotalPayable ? cur : prev
      );
    }
    return columns.reduce((prev, cur) =>
      cur.doc.grandTotalPayable > prev.doc.grandTotalPayable ? cur : prev
    );
  }, [columns]);

  const lowestEffectiveRate = useMemo(() => {
    const rates = columns
      .map((c) => c.doc.effectiveRatePerSqFt)
      .filter((r) => r > 0);
    return rates.length > 0 ? Math.min(...rates) : 0;
  }, [columns]);

  const handleApplyPreset = (presetId: ComparisonPresetId, keepFocusId?: string | null) => {
    setActivePreset(presetId);
    const next = pickSmartComparisonUnits(units, {
      focusUnitId: keepFocusId ?? undefined,
      preset: presetId,
      maxColumns: 4,
    });
    setSelectedUnitIds(next.map((u) => u.id));
    setColumnPlans({});
  };

  const handleGlobalPlanSelect = (mode: 'native' | PaymentPlanOption) => {
    setGlobalPlanMode(mode);
    setColumnPlans({});
  };

  const handleSwapUnit = (slotIndex: number, nextUnitId: string) => {
    if (!nextUnitId) return;
    setActivePreset('custom');
    setSelectedUnitIds((prev) => {
      const next = [...prev];
      const existingIdx = next.indexOf(nextUnitId);
      if (existingIdx !== -1 && existingIdx !== slotIndex) {
        const prevId = next[slotIndex];
        next[slotIndex] = nextUnitId;
        next[existingIdx] = prevId;
        return next;
      }
      next[slotIndex] = nextUnitId;
      return next;
    });
  };

  const handleAddUnitSlot = (nextUnitId: string) => {
    if (!nextUnitId || selectedUnitIds.includes(nextUnitId) || selectedUnitIds.length >= 4) {
      return;
    }
    setActivePreset('custom');
    setSelectedUnitIds((prev) => [...prev, nextUnitId]);
  };

  const handleRemoveSlot = (unitId: string) => {
    if (selectedUnitIds.length <= 2) return;
    setActivePreset('custom');
    setSelectedUnitIds((prev) => prev.filter((id) => id !== unitId));
  };

  const availableAddUnits = useMemo(() => {
    const used = new Set(selectedUnitIds);
    return units.filter((u) => !used.has(u.id));
  }, [units, selectedUnitIds]);

  const sellerCategoryMix = useMemo(() => {
    const counts: Partial<Record<UnitSellerCategory, number>> = {};
    units.forEach((u) => {
      const cat: UnitSellerCategory = u.sellerType || 'Builder Unit';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return SELLER_ORDER.filter((cat) => (counts[cat] || 0) > 0).map(
      (cat) => `${cat}: ${counts[cat]}`
    );
  }, [units]);

  const currency = property.currency || 'INR';

  interface ComparisonRowDef {
    id: string;
    section: 'profile' | 'base' | 'statutory' | 'possession' | 'total' | 'cashflow';
    label: string;
    hint?: string;
    isHighlight?: boolean;
    signature: (c: UnitComparisonColumnData) => string;
    render: (c: UnitComparisonColumnData) => React.ReactNode;
  }

  const allRows: ComparisonRowDef[] = useMemo(
    () => [
      {
        id: 'unit-specs',
        section: 'profile',
        label: 'Size, Phase & Facing',
        signature: (c) =>
          `${c.doc.areaSqFt}-${c.doc.phaseName || ''}-${c.doc.towerName}-${c.doc.towerCompletionDate || ''}-${c.doc.towerReraId || ''}-${c.doc.floorNumber}-${c.doc.facing}-${c.doc.isCornerUnit}`,
        render: (c) => (
          <div className="space-y-0.5 text-xs">
            <p className="font-mono-nums font-semibold text-slate-900">
              {c.doc.plotSizeSqYards
                ? `${c.doc.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds (${c.doc.areaSqFt.toLocaleString('en-IN')} SFT)`
                : `${c.doc.areaSqFt.toLocaleString('en-IN')} sq.ft.`}
            </p>
            <p className="text-[11px] text-slate-500">
              {c.doc.phaseName ? `${c.doc.phaseName} · ` : ''}
              {c.doc.towerName}
              {c.doc.floorNumber > 0 ? ` · Flr ${c.doc.floorNumber}` : ''}
              {` · ${c.doc.facing}`}
              {c.doc.isCornerUnit ? ' · Corner' : ''}
            </p>
            {(c.doc.towerCompletionDate || c.doc.towerReraId) && (
              <p className="text-[10px] font-mono-nums text-slate-400">
                {c.doc.towerCompletionDate ? `Handover: ${c.doc.towerCompletionDate}` : ''}
                {c.doc.towerCompletionDate && c.doc.towerReraId ? ' · ' : ''}
                {c.doc.towerReraId ? `RERA: ${c.doc.towerReraId}` : ''}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'seller-status',
        section: 'profile',
        label: 'Seller & Owner',
        signature: (c) => `${c.sellerType}-${c.unit.ownerName || ''}-${c.unit.status}`,
        render: (c) => (
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-slate-900">
              {c.sellerType}
              {c.unit.ownerName ? (
                <span className="text-slate-700 font-medium"> · {c.unit.ownerName}</span>
              ) : null}
            </p>
            <p
              className={`text-[11px] font-medium ${
                c.unit.status === 'available'
                  ? 'text-teal-700'
                  : c.unit.status === 'reserved'
                    ? 'text-amber-700'
                    : 'text-slate-500'
              }`}
            >
              {c.unit.status === 'available'
                ? 'Available now'
                : c.unit.status === 'reserved'
                  ? 'Reserved / Waitlist'
                  : 'Sold'}
            </p>
          </div>
        ),
      },
      {
        id: 'active-plan',
        section: 'profile',
        label: 'Selected Payment Plan',
        signature: (c) => `${c.activePlan}-${c.isPlanOfferedByUnit}`,
        render: (c) => (
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-slate-900">
              {c.activePlan}
              <span className="font-normal text-slate-500 ml-1">
                ({PAYMENT_PLAN_DETAILS[c.activePlan].shortLabel})
              </span>
            </p>
            <p className="text-[11px] text-slate-500">
              {c.isPlanOfferedByUnit ? (
                <span className="text-teal-700 font-medium">
                  Offered on this unit
                  {c.hasExplicitPlanQuote ? ' · Sheet quote' : ''}
                </span>
              ) : (
                <span className="text-amber-700">
                  Native plans: {c.unitSupportedPlans.join(', ')}
                </span>
              )}
            </p>
          </div>
        ),
      },
      {
        id: 'base-rate',
        section: 'base',
        label: 'Base / Quoted Unit Price',
        hint: 'Rate × billing area',
        signature: (c) => `${c.baseItemRate}-${c.baseItemAmount}`,
        render: (c) => (
          <div className="space-y-0.5 font-mono-nums">
            <p className="font-semibold text-slate-900">
              {formatCurrencyExact(c.baseItemAmount, currency)}
            </p>
            <p className="text-[11px] text-slate-500">
              {formatCurrencyExact(c.baseItemRate, currency)} /{' '}
              {c.doc.plotSizeSqYards ? 'Sq.Yd' : 'sq.ft.'}
            </p>
          </div>
        ),
      },
      {
        id: 'comp-floor-rise',
        section: 'base',
        label: 'Floor Rise Charges',
        hint: 'Per floor / fixed surcharge',
        signature: (c) =>
          `${c.components.floorRise.mode}-${c.components.floorRise.amount}`,
        render: (c) => renderComponentCell(c.components.floorRise, currency),
      },
      {
        id: 'comp-facing',
        section: 'base',
        label: 'Facing Charges',
        hint: 'Direction / East / North PLC',
        signature: (c) =>
          `${c.components.facing.mode}-${c.components.facing.amount}`,
        render: (c) => renderComponentCell(c.components.facing, currency),
      },
      {
        id: 'comp-corner-view',
        section: 'base',
        label: 'Corner / View Charges',
        hint: 'Corner & park / lake exposure',
        signature: (c) =>
          `${c.components.cornerView.mode}-${c.components.cornerView.amount}`,
        render: (c) => renderComponentCell(c.components.cornerView, currency),
      },
      {
        id: 'comp-amenities',
        section: 'base',
        label: 'Amenities Charges',
        hint: 'Project lifestyle amenities',
        signature: (c) =>
          `${c.components.amenities.mode}-${c.components.amenities.amount}`,
        render: (c) => renderComponentCell(c.components.amenities, currency),
      },
      {
        id: 'comp-car-parking',
        section: 'base',
        label: 'Car Parking Charges',
        hint: 'Covered parking bay(s)',
        signature: (c) =>
          `${c.components.carParking.mode}-${c.components.carParking.amount}`,
        render: (c) => renderComponentCell(c.components.carParking, currency),
      },
      {
        id: 'comp-clubhouse',
        section: 'base',
        label: 'Clubhouse Charges',
        hint: 'Club membership & facilities',
        signature: (c) =>
          `${c.components.clubhouse.mode}-${c.components.clubhouse.amount}`,
        render: (c) => renderComponentCell(c.components.clubhouse, currency),
      },
      {
        id: 'comp-infra',
        section: 'base',
        label: 'Infrastructure & EV Charges',
        hint: 'Water, power grid, STP & EV',
        signature: (c) =>
          `${c.components.infra.mode}-${c.components.infra.amount}`,
        render: (c) => renderComponentCell(c.components.infra, currency),
      },
      {
        id: 'total-base',
        section: 'base',
        label: 'Total Agreement / Base Value',
        isHighlight: true,
        signature: (c) => `${c.doc.totalBasePrice}`,
        render: (c) => (
          <span className="font-mono-nums font-bold text-slate-950">
            {formatCurrencyExact(c.doc.totalBasePrice, currency)}
          </span>
        ),
      },
      {
        id: 'gst-tax',
        section: 'statutory',
        label: 'GST on Agreement Value',
        signature: (c) => `${c.gstCell.mode}-${c.gstRate}-${c.gstAmount}`,
        render: (c) => (
          <div className="space-y-0.5 font-mono-nums">
            <p
              className={`font-medium ${
                c.gstAmount === 0 && c.gstCell.mode === 'included'
                  ? 'text-teal-700 font-sans text-xs'
                  : c.gstAmount === 0
                    ? 'text-slate-500 font-sans text-xs'
                    : 'text-slate-800'
              }`}
            >
              {c.gstAmount > 0
                ? formatCurrencyExact(c.gstAmount, currency)
                : c.gstCell.mode === 'included'
                  ? 'Included'
                  : c.sellerType === 'Resale'
                    ? 'Not Included / Exempt'
                    : 'Not Included'}
            </p>
            <p className="text-[11px] font-sans text-slate-500">
              {c.gstAmount > 0
                ? c.gstCell.calcMode === 'fixed'
                  ? c.gstCell.note || 'Fixed GST charge'
                  : `${c.gstRate}% applicable GST`
                : c.gstCell.note ||
                  (c.gstCell.mode === 'included'
                    ? 'Included in quoted price'
                    : c.sellerType === 'Resale'
                      ? '0% GST / not extra'
                      : 'Excluded')}
            </p>
          </div>
        ),
      },
      {
        id: 'stamp-reg',
        section: 'statutory',
        label: 'Stamp Duty & Registration',
        signature: (c) =>
          `${c.registrationCell.mode}-${c.registrationRate}-${c.registrationAmount}`,
        render: (c) => (
          <div className="space-y-0.5 font-mono-nums">
            <p
              className={`font-medium ${
                c.registrationAmount === 0 && c.registrationCell.mode === 'included'
                  ? 'text-teal-700 font-sans text-xs'
                  : c.registrationAmount === 0
                    ? 'text-slate-500 font-sans text-xs'
                    : 'text-slate-800'
              }`}
            >
              {c.registrationAmount > 0
                ? formatCurrencyExact(c.registrationAmount, currency)
                : c.registrationCell.mode === 'included'
                  ? 'Included'
                  : 'Not Included'}
            </p>
            <p className="text-[11px] font-sans text-slate-500">
              {c.registrationAmount > 0
                ? c.registrationCell.calcMode === 'fixed'
                  ? c.registrationCell.note || 'Fixed registration charge'
                  : `${c.registrationRate}% statutory registration`
                : c.registrationCell.note || 'Excluded'}
            </p>
          </div>
        ),
      },
      {
        id: 'possession-charges',
        section: 'possession',
        label: 'Maintenance, Corpus & Legal',
        hint: '12m Adv. Maint + 5% GST, Corpus & Legal',
        signature: (c) =>
          `${c.doc.totalPossessionCharges}-${c.maintenanceCell.mode}-${c.corpusCell.mode}-${c.legalCell.mode}`,
        render: (c) => {
          const fmtComp = (
            amt: number,
            cell: ComparisonComponentCell
          ): string =>
            amt > 0
              ? formatCurrencyExact(amt, currency)
              : cell.mode === 'included'
                ? 'Included'
                : 'Not Incl.';
          const allIncluded =
            c.doc.totalPossessionCharges === 0 &&
            (c.maintenanceCell.mode === 'included' ||
              c.corpusCell.mode === 'included' ||
              c.legalCell.mode === 'included');
          return (
            <div className="space-y-0.5 font-mono-nums">
              <p
                className={`font-medium ${
                  allIncluded
                    ? 'text-teal-700 font-sans text-xs'
                    : c.doc.totalPossessionCharges === 0
                      ? 'text-slate-500 font-sans text-xs'
                      : 'text-slate-800'
                }`}
              >
                {c.doc.totalPossessionCharges > 0
                  ? formatCurrencyExact(c.doc.totalPossessionCharges, currency)
                  : allIncluded
                    ? 'Included'
                    : 'Not Included'}
              </p>
              <p className="text-[11px] font-sans text-slate-500">
                {`Maint ${fmtComp(c.maintenanceAmount, c.maintenanceCell)} · Corpus ${fmtComp(c.corpusAmount, c.corpusCell)}`}
                {c.legalAmount > 0 || c.legalCell.mode === 'included'
                  ? ` · Legal ${fmtComp(c.legalAmount, c.legalCell)}`
                  : ''}
              </p>
            </div>
          );
        },
      },
      {
        id: 'grand-total',
        section: 'total',
        label: 'All-Inclusive Landed Outflow',
        isHighlight: true,
        signature: (c) => `${c.doc.grandTotalPayable}`,
        render: (c) => {
          const isLowest =
            columns.length > 1 &&
            lowestGrandTotal > 0 &&
            c.doc.grandTotalPayable === lowestGrandTotal;
          const deltaVsBenchmark =
            benchmarkColumn && benchmarkColumn.unit.id !== c.unit.id
              ? c.doc.grandTotalPayable - benchmarkColumn.doc.grandTotalPayable
              : 0;
          const pctVsBenchmark =
            benchmarkColumn &&
            benchmarkColumn.unit.id !== c.unit.id &&
            benchmarkColumn.doc.grandTotalPayable > 0
              ? (deltaVsBenchmark / benchmarkColumn.doc.grandTotalPayable) * 100
              : 0;

          return (
            <div className="space-y-0.5">
              <p
                className={`font-mono-nums text-sm font-bold ${
                  isLowest ? 'text-teal-800' : 'text-slate-950'
                }`}
              >
                {formatCurrencyExact(c.doc.grandTotalPayable, currency)}
              </p>
              {benchmarkColumn && benchmarkColumn.unit.id !== c.unit.id ? (
                <p
                  className={`font-mono-nums text-[11px] font-medium ${
                    deltaVsBenchmark < 0
                      ? 'text-teal-700'
                      : deltaVsBenchmark > 0
                        ? 'text-amber-700'
                        : 'text-slate-500'
                  }`}
                >
                  {deltaVsBenchmark < 0
                    ? `Saves ${formatCompactDelta(deltaVsBenchmark, currency)} (${Math.abs(pctVsBenchmark).toFixed(1)}%) vs ${benchmarkColumn.unit.unitNumber}`
                    : deltaVsBenchmark > 0
                      ? `+${formatCompactDelta(deltaVsBenchmark, currency)} (+${pctVsBenchmark.toFixed(1)}%) vs ${benchmarkColumn.unit.unitNumber}`
                      : `Matches ${benchmarkColumn.unit.unitNumber}`}
                </p>
              ) : isLowest ? (
                <p className="text-[11px] font-medium text-teal-700">
                  Lowest landed cost
                </p>
              ) : (
                <p className="text-[11px] text-slate-500">Benchmark unit</p>
              )}
            </div>
          );
        },
      },
      {
        id: 'effective-rate',
        section: 'total',
        label: 'Effective All-In / Sq.Ft.',
        signature: (c) => `${c.doc.effectiveRatePerSqFt}`,
        render: (c) => {
          const isLowestRate =
            columns.length > 1 &&
            lowestEffectiveRate > 0 &&
            c.doc.effectiveRatePerSqFt === lowestEffectiveRate;
          return (
            <div className="font-mono-nums">
              <span
                className={`font-semibold ${
                  isLowestRate ? 'text-teal-800' : 'text-slate-900'
                }`}
              >
                {formatCurrencyExact(c.doc.effectiveRatePerSqFt, currency)} / sq.ft.
              </span>
            </div>
          );
        },
      },
      {
        id: 'cashflow-upfront',
        section: 'cashflow',
        label: 'Upfront Due (0–45 Days)',
        hint: 'Booking + immediate settlement on agreement value',
        signature: (c) => `${c.cashflow.upfrontPct}-${c.cashflow.upfrontAmount}`,
        render: (c) => (
          <div className="space-y-0.5 font-mono-nums">
            <p className="font-semibold text-slate-900">
              {formatCurrencyExact(c.cashflow.upfrontAmount, currency)}
            </p>
            <p className="text-[11px] text-slate-500">
              {c.cashflow.upfrontPct}% of agreement value
            </p>
          </div>
        ),
      },
      {
        id: 'cashflow-construction',
        section: 'cashflow',
        label: 'Construction / Loan Slabs',
        signature: (c) =>
          `${c.cashflow.constructionPct}-${c.cashflow.constructionAmount}`,
        render: (c) => (
          <div className="space-y-0.5 font-mono-nums">
            <p className="font-medium text-slate-800">
              {c.cashflow.constructionAmount > 0
                ? formatCurrencyExact(c.cashflow.constructionAmount, currency)
                : '₹0'}
            </p>
            <p className="text-[11px] text-slate-500">
              {c.cashflow.constructionPct}% during build / loan
            </p>
          </div>
        ),
      },
      {
        id: 'cashflow-handover',
        section: 'cashflow',
        label: 'On Possession / Registration',
        hint: 'Agreement handover % (excl. statutory & possession dues)',
        signature: (c) => `${c.cashflow.handoverPct}-${c.cashflow.handoverAmount}`,
        render: (c) => (
          <div className="space-y-0.5 font-mono-nums">
            <p className="font-medium text-slate-800">
              {c.cashflow.handoverAmount > 0
                ? formatCurrencyExact(c.cashflow.handoverAmount, currency)
                : '₹0'}
            </p>
            <p className="text-[11px] text-slate-500">
              {c.cashflow.handoverPct}% at handover
            </p>
          </div>
        ),
      },
      {
        id: 'plan-options-matrix',
        section: 'cashflow',
        label: 'All Available Plan Quotes',
        hint: 'Click any plan to preview its sheet',
        signature: (c) =>
          c.allPlanSummaries
            .map((p) => `${p.plan}:${p.grandTotalPayable}`)
            .join('|'),
        render: (c) => (
          <div className="space-y-1">
            {c.allPlanSummaries.map((planItem) => {
              const isActive = planItem.plan === c.activePlan;
              return (
                <button
                  key={planItem.plan}
                  type="button"
                  onClick={() =>
                    setColumnPlans((prev) => ({
                      ...prev,
                      [c.unit.id]: planItem.plan,
                    }))
                  }
                  className={`w-full px-2.5 py-1.5 rounded-md border text-left flex items-center justify-between gap-2 transition-colors ${
                    isActive
                      ? 'bg-teal-50 border-teal-300 text-teal-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-medium truncate">
                    {planItem.plan}
                    {!planItem.isSupportedByUnit ? ' (Req)' : ''}
                  </span>
                  <span className="font-mono-nums text-[11px] font-semibold shrink-0">
                    {formatCompactDelta(planItem.grandTotalPayable, currency)} ·{' '}
                    {planItem.upfrontPct}% down
                  </span>
                </button>
              );
            })}
          </div>
        ),
      },
    ],
    [columns.length, lowestGrandTotal, lowestEffectiveRate, benchmarkColumn, currency]
  );

  const visibleRows = useMemo(() => {
    if (!differencesOnly) return allRows;
    return allRows.filter((row) => {
      if (row.id === 'grand-total' || row.id === 'active-plan') return true;
      return new Set(columns.map((c) => row.signature(c))).size > 1;
    });
  }, [allRows, differencesOnly, columns]);

  if (units.length < 2) {
    return (
      <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
        <GitCompareArrows className="w-6 h-6 text-teal-700 mx-auto" />
        <h4 className="font-display text-sm font-semibold text-slate-950">
          Need at Least 2 Units to Compare
        </h4>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Add or import Builder, Landlord, Investor, or Resale unit inventory for this project to compare price sheets side-by-side across payment plans.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Smart Comparison Presets */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h4 className="font-display text-sm font-semibold text-slate-950 flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4 text-teal-700 shrink-0" />
            Compare Unit Price Sheets &amp; Payment Plans
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Available inventory mix: {sellerCategoryMix.join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none mr-1">
            <input
              type="checkbox"
              checked={differencesOnly}
              onChange={(e) => setDifferencesOnly(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
            />
            Differences only
          </label>

          {availableAddUnits.length > 0 && selectedUnitIds.length < 4 && (
            <div className="inline-flex items-center gap-1">
              <Plus className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <select
                aria-label="Add another unit to compare"
                value=""
                onChange={(e) => handleAddUnitSlot(e.target.value)}
                className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-700"
              >
                <option value="">+ Add Unit ({selectedUnitIds.length}/4)</option>
                {groupedUnitsForSelect.map((group) => (
                  <optgroup
                    key={group.category}
                    label={`${group.category} (${group.items.length})`}
                  >
                    {group.items
                      .filter((u) => !selectedUnitIds.includes(u.id))
                      .slice(0, 60)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.unitNumber}
                          {u.ownerName ? ` (${u.ownerName})` : ''} · {u.bhk} ·{' '}
                          {u.areaSqFt} SFT · {u.priceFormatted}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              handleApplyPreset(
                presets[0]?.id || 'unit_variants',
                selectedUnitIds[0] || initialFocusUnitId
              )
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            Auto-Match Builder
          </button>
        </div>
      </div>

      {/* Preset & Payment Plan Controls */}
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2.5">
        {presets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 mr-1">
              Quick Match:
            </span>
            {presets.map((preset) => {
              const active = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => handleApplyPreset(preset.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80">
          <span className="text-[11px] font-medium text-slate-500 mr-1">
            Payment Plan:
          </span>
          <button
            type="button"
            onClick={() => handleGlobalPlanSelect('native')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              globalPlanMode === 'native' && Object.keys(columnPlans).length === 0
                ? 'bg-teal-700 border-teal-700 text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Each Unit&apos;s Best Plan
          </button>
          {availableProjectPlans.map((plan) => {
            const active =
              globalPlanMode === plan && Object.keys(columnPlans).length === 0;
            return (
              <button
                key={plan}
                type="button"
                onClick={() => handleGlobalPlanSelect(plan)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {plan}
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Column Price Sheet Comparison Table */}
      <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
        <table className="w-full border-collapse text-left text-xs min-w-[740px]">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="w-48 p-3.5 align-bottom text-slate-500 font-medium border-r border-slate-200">
                <div>Price Sheet Line Item</div>
                <div className="text-[11px] font-normal text-slate-400 mt-0.5">
                  Comparing {columns.length} units
                </div>
              </th>

              {columns.map((col, idx) => {
                const isLowest =
                  columns.length > 1 &&
                  lowestGrandTotal > 0 &&
                  col.doc.grandTotalPayable === lowestGrandTotal;
                const colUnitKey = normalizeUnitMatchKey(col.unit.unitNumber);
                const matchesPeerUnitNumber =
                  Boolean(colUnitKey) &&
                  columns.some(
                    (other, oIdx) =>
                      oIdx !== idx &&
                      normalizeUnitMatchKey(other.unit.unitNumber) === colUnitKey
                  );

                return (
                  <th
                    key={`${col.unit.id}-${idx}`}
                    className="p-3.5 align-top min-w-[205px] border-r border-slate-200 last:border-r-0 bg-white font-normal"
                  >
                    <div className="space-y-2">
                      {/* Seller & Remove */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[11px] font-semibold text-teal-800 truncate">
                            {col.sellerType}
                            {col.unit.ownerName ? ` · ${col.unit.ownerName}` : ''} ·{' '}
                            {col.unit.status === 'available'
                              ? 'Available'
                              : col.unit.status === 'reserved'
                                ? 'Reserved'
                                : 'Sold'}
                          </span>
                          {matchesPeerUnitNumber && (
                            <span className="block text-[10px] font-medium text-teal-700 truncate">
                              {col.sellerType === 'Builder Unit'
                                ? 'Same Unit · Builder Price'
                                : 'Exact Unit Match'}
                            </span>
                          )}
                        </div>
                        {columns.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSlot(col.unit.id)}
                            aria-label={`Remove ${col.unit.unitNumber} from comparison`}
                            className="p-1 rounded-md text-slate-400 hover:text-red-700 hover:bg-slate-100 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Swap Unit Selector */}
                      <select
                        aria-label={`Select unit for column ${idx + 1}`}
                        value={col.unit.id}
                        onChange={(e) => handleSwapUnit(idx, e.target.value)}
                        className="w-full h-8 px-2 text-xs font-semibold text-slate-950 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-teal-700"
                      >
                        {groupedUnitsForSelect.map((group) => (
                          <optgroup
                            key={group.category}
                            label={`${group.category} (${group.items.length})`}
                          >
                            {group.items.slice(0, 80).map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.unitNumber}
                                {u.ownerName ? ` (${u.ownerName})` : ''} · {u.bhk} ·{' '}
                                {u.areaSqFt} SFT
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>

                      {/* Per-Column Payment Plan Override */}
                      <select
                        aria-label={`Payment plan for unit ${col.unit.unitNumber}`}
                        value={col.activePlan}
                        onChange={(e) =>
                          setColumnPlans((prev) => ({
                            ...prev,
                            [col.unit.id]: e.target.value as PaymentPlanOption,
                          }))
                        }
                        className="w-full h-7 px-2 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-700"
                      >
                        {PAYMENT_PLAN_OPTIONS.map((plan) => {
                          const supported = col.unitSupportedPlans.includes(plan);
                          return (
                            <option key={plan} value={plan}>
                              Plan: {plan}
                              {supported ? ' (Offered)' : ' (Custom/Req)'}
                            </option>
                          );
                        })}
                      </select>

                      {/* Headline Price Summary */}
                      <div className="pt-1 border-t border-slate-100">
                        <p className="text-[11px] text-slate-500">
                          All-Inclusive Total ({col.activePlan})
                        </p>
                        <div className="flex items-baseline justify-between gap-1.5 mt-0.5">
                          <span
                            className={`font-mono-nums text-base font-bold ${
                              isLowest ? 'text-teal-800' : 'text-slate-950'
                            }`}
                          >
                            {formatCurrencyExact(
                              col.doc.grandTotalPayable,
                              currency
                            )}
                          </span>
                          {isLowest && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              Lowest
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {visibleRows.map((row) => (
              <tr
                key={row.id}
                className={
                  row.id === 'grand-total'
                    ? 'bg-teal-50/45 border-y border-teal-200'
                    : row.isHighlight
                      ? 'bg-slate-50/70'
                      : 'hover:bg-slate-50/50'
                }
              >
                <th className="p-3.5 align-top font-medium text-slate-700 bg-slate-50/70 border-r border-slate-200">
                  <div>{row.label}</div>
                  {row.hint && (
                    <div className="text-[11px] font-normal text-slate-400 mt-0.5">
                      {row.hint}
                    </div>
                  )}
                </th>

                {columns.map((col, idx) => (
                  <td
                    key={`${row.id}-${col.unit.id}-${idx}`}
                    className="p-3.5 align-top border-r border-slate-200 last:border-r-0"
                  >
                    {row.render(col)}
                  </td>
                ))}
              </tr>
            ))}

            {/* Per-Column Action Row */}
            <tr className="bg-slate-50/60 border-t border-slate-200">
              <th className="p-3.5 font-medium text-slate-600 border-r border-slate-200">
                Unit Actions
              </th>
              {columns.map((col, idx) => (
                <td
                  key={`actions-${col.unit.id}-${idx}`}
                  className="p-3.5 border-r border-slate-200 last:border-r-0"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        downloadCostSheetPdf(col.doc);
                        onFeedback?.(
                          `Downloaded ${col.unit.unitNumber} (${col.sellerType} · ${col.activePlan}) Cost Sheet PDF.`
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                    >
                      <FileDown className="w-3 h-3" />
                      PDF Sheet
                    </button>
                    {onSelectUnitForInquiry && col.unit.status !== 'sold' && (
                      <button
                        type="button"
                        onClick={() => onSelectUnitForInquiry(col.unit)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap"
                      >
                        <MessageSquare className="w-3 h-3" />
                        Inquire
                      </button>
                    )}
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
