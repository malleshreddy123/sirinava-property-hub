import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileDown,
  FileSpreadsheet,
  Layers,
  MessageCircle,
  Plus,
  RefreshCw,
  Share2,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  fetchPropertyUnits,
  formatFirestoreErrorMessage,
  upsertPropertyUnitDetails,
} from '../services/propertyService';
import {
  FlatConfig,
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
  buildGeneratedCostSheet,
  buildWhatsAppCostSheetText,
  buildWhatsAppShareUrl,
  canSharePdfFileNatively,
  CostCalcMode,
  CostSheetSectionKey,
  downloadCostSheetPdf,
  EditableCostLineItem,
  formatCurrencyExact,
  GeneratedCostSheetDocument,
  recalculateCostSheetDocument,
  shareCostSheetPdfNatively,
} from '../utils/costSheetGenerator';
import { applyCostSheetAvailabilityOverrides } from '../utils/costSheetAvailability';
import { buildPropertyUnitInventory } from '../utils/unitInventory';
import { AvailableUnitsPopup } from './AvailableUnitsPopup';

interface AdminCostSheetStudioProps {
  properties: PropertyRecord[];
  defaultPreparedBy?: string;
  adminUid?: string;
}

const SECTION_META: {
  key: CostSheetSectionKey;
  title: string;
  subtotalLabel: string;
}[] = [
  {
    key: 'base',
    title: 'A. Base Price & Preferential Charges',
    subtotalLabel: 'Total Base Price (Agreement Value)',
  },
  {
    key: 'statutory',
    title: 'B. Statutory Taxes & Registration',
    subtotalLabel: 'Total Flat / Unit Cost',
  },
  {
    key: 'possession',
    title: 'C. Possession, Legal & Maintenance Charges',
    subtotalLabel: 'Total All-Inclusive Cost',
  },
];

export const AdminCostSheetStudio: React.FC<AdminCostSheetStudioProps> = ({
  properties,
  defaultPreparedBy = 'Sirinava Advisory Desk',
  adminUid,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(
    properties[0]?.id || ''
  );
  const [persistedUnits, setPersistedUnits] = useState<Partial<PropertyUnitItem>[]>(
    []
  );
  const [unitsFetchEpoch, setUnitsFetchEpoch] = useState(0);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [unitsError, setUnitsError] = useState<string | null>(null);

  const selectedProperty = useMemo(
    () =>
      properties.find((p) => p.id === selectedPropertyId) || properties[0] || null,
    [properties, selectedPropertyId]
  );

  // Sync property ID if portfolio loads async
  useEffect(() => {
    if (!selectedPropertyId && properties.length > 0) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [properties, selectedPropertyId]);

  useEffect(() => {
    if (!selectedProperty?.id) {
      setPersistedUnits([]);
      setUnitsError(null);
      return;
    }
    let active = true;
    setLoadingUnits(true);
    setUnitsError(null);
    fetchPropertyUnits(selectedProperty.id, true)
      .then((rows) => {
        if (active) {
          setPersistedUnits(rows);
          setUnitsFetchEpoch((e) => e + 1);
        }
      })
      .catch((err) => {
        if (active) {
          setPersistedUnits([]);
          setUnitsFetchEpoch((e) => e + 1);
          setUnitsError(
            formatFirestoreErrorMessage(
              err,
              'Unable to load persisted unit inventory from Firestore.'
            )
          );
        }
      })
      .finally(() => {
        if (active) setLoadingUnits(false);
      });
    return () => {
      active = false;
    };
  }, [selectedProperty?.id]);

  const inventory = useMemo(() => {
    if (!selectedProperty) return null;
    const baseInv = buildPropertyUnitInventory(selectedProperty, persistedUnits);
    return applyCostSheetAvailabilityOverrides(baseInv.units, selectedProperty);
  }, [selectedProperty, persistedUnits]);

  const categoryAvailableCounts = useMemo(() => {
    const counts: Record<'all' | UnitSellerCategory, number> = {
      all: 0,
      'Builder Unit': 0,
      'Investor Unit': 0,
      'Landlord Unit': 0,
      Resale: 0,
    };
    if (!inventory) return counts;
    for (const u of inventory.units) {
      if (u.status !== 'available') continue;
      const seller = u.sellerType || 'Builder Unit';
      counts.all += 1;
      counts[seller] += 1;
    }
    return counts;
  }, [inventory]);

  const [selectedSellerFilter, setSelectedSellerFilter] = useState<
    'all' | UnitSellerCategory
  >('all');
  const [showAvailableUnitsPopup, setShowAvailableUnitsPopup] = useState(false);

  const towerOptions = useMemo(() => {
    if (!inventory) return [] as string[];
    return Array.from(new Set(inventory.units.map((u) => u.blockName)));
  }, [inventory]);

  const [selectedTower, setSelectedTower] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [customUnitMode, setCustomUnitMode] = useState<boolean>(false);
  const [customUnitNumber, setCustomUnitNumber] = useState<string>('');
  const [selectedConfigId, setSelectedConfigId] = useState<string>('');
  const [floorNumber, setFloorNumber] = useState<number>(1);
  const [selectedUnitCategory, setSelectedUnitCategory] =
    useState<UnitSellerCategory>('Builder Unit');
  const [selectedPaymentPlan, setSelectedPaymentPlan] =
    useState<PaymentPlanOption>('Flexible');
  const [savingCategory, setSavingCategory] = useState(false);
  const [assigningPopupUnitId, setAssigningPopupUnitId] = useState<string | null>(
    null
  );
  const [categoryFeedback, setCategoryFeedback] = useState<string | null>(null);
  const [clientName, setClientName] = useState<string>('');
  const [ownerName, setOwnerName] = useState<string>('');
  const [clientPhone, setClientPhone] = useState<string>('');
  const [preparedBy, setPreparedBy] = useState<string>(defaultPreparedBy);

  const [docState, setDocState] = useState<GeneratedCostSheetDocument | null>(null);
  const [hasManualEdits, setHasManualEdits] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied'>('idle');
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Reset tower/unit/floor/payment plan when project loads or finishes initial fetch
  useEffect(() => {
    if (!selectedProperty || !inventory) {
      setDocState(null);
      return;
    }
    const firstTower = towerOptions[0] || selectedProperty.towers[0]?.name || 'Tower A';
    const unitsInTower = inventory.units.filter((u) => u.blockName === firstTower);
    const defaultUnit =
      unitsInTower.find((u) => u.status === 'available') ||
      unitsInTower[0] ||
      inventory.units[0] ||
      null;

    const initialSeller: UnitSellerCategory =
      defaultUnit?.sellerType || 'Builder Unit';
    const projectPlans = sanitizePaymentPlansList(selectedProperty.paymentPlans, [
      'Flexible',
    ]);
    const initialPlan: PaymentPlanOption =
      sanitizePaymentPlansList(defaultUnit?.paymentPlans, projectPlans)[0] ||
      'Flexible';

    setSelectedSellerFilter('all');
    setShowAvailableUnitsPopup(false);
    setSelectedTower(firstTower);
    setCustomUnitMode(false);
    setSelectedUnitId(defaultUnit?.id || '');
    setCustomUnitNumber(defaultUnit?.unitNumber || '');
    setSelectedConfigId(
      defaultUnit?.configId || selectedProperty.flatConfigs[0]?.id || ''
    );
    setFloorNumber(defaultUnit?.floorNumber ?? 1);
    setSelectedUnitCategory(initialSeller);
    setSelectedPaymentPlan(initialPlan);
    setOwnerName(defaultUnit?.ownerName || '');
    setCategoryFeedback(null);
    setHasManualEdits(false);

    const freshDoc = buildGeneratedCostSheet({
      property: selectedProperty,
      towerName: firstTower,
      unitNumber: defaultUnit?.unitNumber,
      floorNumber: defaultUnit?.floorNumber ?? 1,
      config:
        selectedProperty.flatConfigs.find(
          (c) => c.id === (defaultUnit?.configId || selectedProperty.flatConfigs[0]?.id)
        ) || selectedProperty.flatConfigs[0],
      unit: defaultUnit,
      paymentPlan: initialPlan,
      ownerName: defaultUnit?.ownerName,
      clientName,
      clientPhone,
      preparedBy,
    });
    setDocState(freshDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProperty?.id, unitsFetchEpoch]);

  const unitsInSelectedTower = useMemo(() => {
    if (!inventory) return [] as PropertyUnitItem[];
    return inventory.units.filter((u) => {
      if (selectedTower && u.blockName !== selectedTower) return false;
      if (
        selectedSellerFilter !== 'all' &&
        (u.sellerType || 'Builder Unit') !== selectedSellerFilter
      ) {
        return false;
      }
      return true;
    });
  }, [inventory, selectedTower, selectedSellerFilter]);

  const activeUnit = useMemo(() => {
    if (customUnitMode || !inventory) return null;
    return inventory.units.find((u) => u.id === selectedUnitId) || null;
  }, [customUnitMode, inventory, selectedUnitId]);

  const activeConfig: FlatConfig | undefined = useMemo(() => {
    if (!selectedProperty) return undefined;
    return (
      selectedProperty.flatConfigs.find((c) => c.id === selectedConfigId) ||
      selectedProperty.flatConfigs[0]
    );
  }, [selectedProperty, selectedConfigId]);

  const buildEffectiveUnit = (
    baseUnit: PropertyUnitItem | null | undefined,
    sellerCat: UnitSellerCategory,
    planOpt: PaymentPlanOption,
    towerStr: string,
    floorNum: number,
    cfg?: FlatConfig,
    unitNoStr?: string
  ): PropertyUnitItem | null => {
    if (!selectedProperty) return baseUnit ?? null;
    if (baseUnit) {
      return {
        ...baseUnit,
        sellerType: sellerCat,
      };
    }
    if (sellerCat === 'Builder Unit') return null;
    return {
      id: `custom-${selectedProperty.id}-${sellerCat.toLowerCase().replace(/\s+/g, '-')}`,
      propertyId: selectedProperty.id,
      unitNumber: unitNoStr || customUnitNumber || 'CUSTOM',
      blockName: towerStr,
      floorNumber: floorNum,
      unitIndexOnFloor: 1,
      configId: cfg?.id || '',
      configLabel: cfg?.label || '',
      bhk: cfg?.bhk || selectedProperty.propertyType,
      areaSqFt: cfg?.superBuiltUpSqFt || selectedProperty.minAreaSqFt || 1500,
      plotSizeSqYards: cfg?.plotSizeSqYards,
      facing: cfg?.facing || 'East',
      price:
        sellerCat === 'Resale'
          ? cfg?.allInclusivePrice || selectedProperty.minPrice || 0
          : 0,
      priceFormatted: cfg?.priceFormatted || selectedProperty.priceDisplay || 'On Request',
      status: 'available',
      sellerType: sellerCat,
      paymentPlans: [planOpt],
    };
  };

  const regenerateSheet = (overrides?: {
    towerName?: string;
    unitNumber?: string;
    floorNum?: number;
    config?: FlatConfig;
    unit?: PropertyUnitItem | null;
    sellerType?: UnitSellerCategory;
    paymentPlan?: PaymentPlanOption;
  }) => {
    if (!selectedProperty) return;
    const nextTower = overrides?.towerName ?? selectedTower;
    const nextFloor = overrides?.floorNum ?? floorNumber;
    const nextConfig = overrides?.config ?? activeConfig;
    const nextUnitRaw =
      overrides?.unit !== undefined ? overrides.unit : activeUnit;
    const nextSeller = overrides?.sellerType ?? selectedUnitCategory;
    const nextPlan = overrides?.paymentPlan ?? selectedPaymentPlan;
    const nextOwner =
      overrides?.unit !== undefined
        ? overrides.unit?.ownerName || ''
        : ownerName;
    const nextUnitNo =
      overrides?.unitNumber ??
      (customUnitMode ? customUnitNumber : nextUnitRaw?.unitNumber);

    const effectiveUnit = buildEffectiveUnit(
      nextUnitRaw,
      nextSeller,
      nextPlan,
      nextTower,
      nextFloor,
      nextConfig,
      nextUnitNo
    );

    const nextDoc = buildGeneratedCostSheet({
      property: selectedProperty,
      towerName: nextTower,
      unitNumber: nextUnitNo,
      floorNumber: nextFloor,
      config: nextConfig,
      unit: effectiveUnit,
      paymentPlan: nextPlan,
      ownerName: nextOwner,
      clientName,
      clientPhone,
      preparedBy,
    });
    setDocState(nextDoc);
    setHasManualEdits(false);
  };

  const loadSpecificUnitIntoStudio = (
    unit: PropertyUnitItem,
    forcedCategory?: UnitSellerCategory
  ) => {
    const unitSeller: UnitSellerCategory =
      forcedCategory || unit.sellerType || 'Builder Unit';
    const projPlans = sanitizePaymentPlansList(selectedProperty?.paymentPlans, [
      'Flexible',
    ]);
    const unitPlans = sanitizePaymentPlansList(unit.paymentPlans, projPlans);
    const nextPlan = unitPlans.includes(selectedPaymentPlan)
      ? selectedPaymentPlan
      : unitPlans[0] || 'Flexible';
    const matchedCfg = selectedProperty?.flatConfigs.find(
      (c) => c.id === unit.configId
    );

    setCustomUnitMode(false);
    setSelectedTower(unit.blockName);
    setSelectedUnitId(unit.id);
    setCustomUnitNumber(unit.unitNumber);
    setSelectedConfigId(unit.configId);
    setFloorNumber(unit.floorNumber);
    setSelectedUnitCategory(unitSeller);
    setOwnerName(unit.ownerName || '');
    setSelectedPaymentPlan(nextPlan);
    setCategoryFeedback(null);

    regenerateSheet({
      towerName: unit.blockName,
      unitNumber: unit.unitNumber,
      floorNum: unit.floorNumber,
      config: matchedCfg,
      unit,
      sellerType: unitSeller,
      paymentPlan: nextPlan,
    });
  };

  const handleSellerCategoryFilterChange = (cat: 'all' | UnitSellerCategory) => {
    setSelectedSellerFilter(cat);
    if (cat !== 'all') {
      setShowAvailableUnitsPopup(true);
      const matchingAvail = inventory?.units.find(
        (u) =>
          u.status === 'available' && (u.sellerType || 'Builder Unit') === cat
      );
      if (matchingAvail) {
        loadSpecificUnitIntoStudio(matchingAvail);
      } else {
        setSelectedUnitCategory(cat);
        regenerateSheet({ sellerType: cat });
      }
    }
  };

  const handleTowerChange = (newTower: string) => {
    setSelectedTower(newTower);
    if (!inventory) return;
    const towerUnits = inventory.units.filter((u) => {
      if (u.blockName !== newTower) return false;
      if (
        selectedSellerFilter !== 'all' &&
        (u.sellerType || 'Builder Unit') !== selectedSellerFilter
      ) {
        return false;
      }
      return true;
    });
    const nextUnit =
      towerUnits.find((u) => u.status === 'available') || towerUnits[0] || null;
    if (nextUnit && !customUnitMode) {
      loadSpecificUnitIntoStudio(nextUnit);
    } else {
      regenerateSheet({ towerName: newTower });
    }
  };

  const handleUnitSelectionChange = (unitId: string) => {
    if (unitId === '__custom__') {
      setCustomUnitMode(true);
      setSelectedUnitId('');
      regenerateSheet({ unit: null });
      return;
    }
    const unit = inventory?.units.find((u) => u.id === unitId) || null;
    if (!unit) return;
    loadSpecificUnitIntoStudio(unit);
  };

  const handleUnitCategoryChange = (nextCategory: UnitSellerCategory) => {
    setSelectedUnitCategory(nextCategory);
    setCategoryFeedback(null);
    regenerateSheet({ sellerType: nextCategory });
  };

  const handleSaveUnitCategory = async (
    targetUnit: PropertyUnitItem,
    newCategory: UnitSellerCategory,
    viaPopup = false
  ) => {
    if (!selectedProperty || !adminUid) return;
    if (viaPopup) {
      setAssigningPopupUnitId(targetUnit.id);
    } else {
      setSavingCategory(true);
    }
    setCategoryFeedback(null);
    try {
      const savedId = await upsertPropertyUnitDetails({
        propertyId: selectedProperty.id,
        unitId: targetUnit.id,
        publishStatus: targetUnit.publishStatus || selectedProperty.publishStatus,
        unitNumber: targetUnit.unitNumber,
        blockName: targetUnit.blockName,
        floorNumber: targetUnit.floorNumber,
        status: targetUnit.status,
        unitCategory: targetUnit.unitCategory || selectedProperty.propertyType,
        sellerType: newCategory,
        ownerName: targetUnit.ownerName,
        paymentPlans: sanitizePaymentPlansList(
          targetUnit.paymentPlans,
          selectedProperty.paymentPlans || ['Flexible']
        ),
        configId: targetUnit.configId,
        configLabel: targetUnit.configLabel,
        bhk: targetUnit.bhk,
        areaSqFt: targetUnit.areaSqFt,
        plotSizeSqYards: targetUnit.plotSizeSqYards,
        facing: targetUnit.facing,
        price: targetUnit.price,
        priceFormatted: targetUnit.priceFormatted,
        notes: targetUnit.notes,
        pricingMatrix: targetUnit.pricingMatrix,
        uid: adminUid,
      });

      const updatedRow: PropertyUnitItem = {
        ...targetUnit,
        id: savedId || targetUnit.id,
        sellerType: newCategory,
        isPersisted: true,
      };
      setPersistedUnits((prev) => {
        const idx = prev.findIndex((p) => p.id === updatedRow.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...updatedRow };
          return next;
        }
        return [...prev, updatedRow];
      });
      loadSpecificUnitIntoStudio(updatedRow, newCategory);
      setCategoryFeedback(
        `Saved ${updatedRow.unitNumber} as ${newCategory} in project inventory.`
      );
      if (viaPopup) {
        setShowAvailableUnitsPopup(false);
      }
    } catch {
      setCategoryFeedback('Could not update unit category. Please verify admin login.');
    } finally {
      setSavingCategory(false);
      setAssigningPopupUnitId(null);
    }
  };

  const handlePaymentPlanChange = (nextPlan: PaymentPlanOption) => {
    setSelectedPaymentPlan(nextPlan);
    regenerateSheet({ paymentPlan: nextPlan });
  };

  const handleFloorChange = (val: number) => {
    const clean = Math.max(0, Math.min(99, Math.round(val) || 0));
    setFloorNumber(clean);
    regenerateSheet({ floorNum: clean });
  };

  const handleConfigChange = (cfgId: string) => {
    setSelectedConfigId(cfgId);
    const cfg = selectedProperty?.flatConfigs.find((c) => c.id === cfgId);
    regenerateSheet({
      config: cfg,
      unit: customUnitMode ? null : activeUnit,
    });
  };

  const syncHeaderMetadata = (patch: Partial<GeneratedCostSheetDocument>) => {
    setDocState((prev) =>
      prev ? recalculateCostSheetDocument({ ...prev, ...patch }) : prev
    );
  };

  const updateLineItem = (
    itemId: string,
    patch: Partial<EditableCostLineItem>
  ) => {
    setHasManualEdits(true);
    setDocState((prev) => {
      if (!prev) return prev;
      const nextItems = prev.items.map((item) =>
        item.id === itemId ? { ...item, ...patch } : item
      );
      return recalculateCostSheetDocument({ ...prev, items: nextItems });
    });
  };

  const addLineItem = (section: CostSheetSectionKey) => {
    setHasManualEdits(true);
    setDocState((prev) => {
      if (!prev) return prev;
      const newItem: EditableCostLineItem = {
        id: `custom-${section}-${Date.now()}`,
        section,
        label:
          section === 'base'
            ? 'CUSTOM PREFERENTIAL CHARGE'
            : section === 'statutory'
              ? 'OTHER STATUTORY DUTY'
              : 'ADDITIONAL POSSESSION FEE',
        uom: section === 'statutory' ? '%' : 'FIXED',
        qtyOrArea: prev.plotSizeSqYards || prev.areaSqFt,
        rate: 0,
        calcMode: section === 'statutory' ? 'percent_of_base' : 'fixed',
        taxPct: 0,
        note: '',
        baseAmount: 0,
        taxAmount: 0,
        amount: 0,
      };
      return recalculateCostSheetDocument({
        ...prev,
        items: [...prev.items, newItem],
      });
    });
  };

  const removeLineItem = (itemId: string) => {
    setHasManualEdits(true);
    setDocState((prev) => {
      if (!prev) return prev;
      return recalculateCostSheetDocument({
        ...prev,
        items: prev.items.filter((i) => i.id !== itemId),
      });
    });
  };

  const updateMilestone = (
    msId: string,
    patch: { milestone?: string; percentageText?: string; notes?: string }
  ) => {
    setHasManualEdits(true);
    setDocState((prev) => {
      if (!prev) return prev;
      const nextSchedule = prev.paymentSchedule.map((row) =>
        row.id === msId ? { ...row, ...patch } : row
      );
      return recalculateCostSheetDocument({
        ...prev,
        paymentSchedule: nextSchedule,
      });
    });
  };

  const addMilestoneRow = () => {
    setHasManualEdits(true);
    setDocState((prev) => {
      if (!prev) return prev;
      return recalculateCostSheetDocument({
        ...prev,
        paymentSchedule: [
          ...prev.paymentSchedule,
          {
            id: `ms-custom-${Date.now()}`,
            milestone: 'Additional Milestone',
            percentageText: '5%',
            percentageNum: 5,
            notes: 'Stage completion',
            amount: 0,
          },
        ],
      });
    });
  };

  const removeMilestoneRow = (msId: string) => {
    setHasManualEdits(true);
    setDocState((prev) => {
      if (!prev) return prev;
      return recalculateCostSheetDocument({
        ...prev,
        paymentSchedule: prev.paymentSchedule.filter((r) => r.id !== msId),
      });
    });
  };

  const propertyShareUrl = useMemo(() => {
    if (typeof window === 'undefined' || !selectedProperty) return undefined;
    const url = new URL(window.location.href);
    url.searchParams.set('property', selectedProperty.id);
    return url.toString();
  }, [selectedProperty]);

  const whatsappUrl = useMemo(() => {
    if (!docState) return 'https://wa.me/';
    return buildWhatsAppShareUrl(docState, propertyShareUrl, clientPhone);
  }, [docState, propertyShareUrl, clientPhone]);

  const supportsNativePdfShare = useMemo(() => canSharePdfFileNatively(), []);

  const handleDownloadPdf = () => {
    if (!docState) return;
    downloadCostSheetPdf(docState);
    setPdfFeedback('PDF downloaded. Ready to attach or share on WhatsApp.');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setPdfFeedback(null), 3500);
  };

  const handleCopyWhatsAppText = async () => {
    if (!docState) return;
    const text = buildWhatsAppCostSheetText(docState, propertyShareUrl);
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback('copied');
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopyFeedback('idle'), 2600);
    } catch {
      // ignore clipboard errors cleanly
    }
  };

  const handleNativeShare = async () => {
    if (!docState) return;
    const outcome = await shareCostSheetPdfNatively(docState, propertyShareUrl);
    if (outcome === 'shared') {
      setPdfFeedback('PDF cost sheet shared.');
    }
  };

  if (properties.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto mb-3" />
        <p className="font-display text-base font-semibold text-slate-900">
          No Projects Available Yet
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Upload a project brochure and price sheet first to generate custom unit cost sheets.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Unit & Project Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-950 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-teal-700" />
              Cost Sheet Generator & Editor
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select Project, Tower, Unit No., and Floor to auto-populate charges from the mapped price sheet. Edit any line item before downloading PDF or sharing on WhatsApp.
            </p>
          </div>

          <button
            type="button"
            onClick={() => regenerateSheet()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {hasManualEdits ? 'Reset to Mapped Price Sheet' : 'Recalculate from Price Sheet'}
          </button>
        </div>

        {/* Inventory Category Selector + Available Units Popup Trigger */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-slate-600">
              Select Seller Category (Filters &amp; Pops Up Available Units)
            </span>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', `All Units (${categoryAvailableCounts.all})`],
                  ...UNIT_SELLER_CATEGORIES.map((cat) => [
                    cat,
                    `${cat} (${categoryAvailableCounts[cat]})`,
                  ]),
                ] as Array<['all' | UnitSellerCategory, string]>
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleSellerCategoryFilterChange(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedSellerFilter === cat
                      ? 'bg-white text-slate-950 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAvailableUnitsPopup(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-200 hover:border-teal-700 hover:text-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start lg:self-end"
          >
            <Layers className="w-3.5 h-3.5 text-teal-700" />
            Browse Available Units (
            {categoryAvailableCounts[selectedSellerFilter]})
          </button>
        </div>

        {unitsError && (
          <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{unitsError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Project */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Project
            </label>
            <select
              value={selectedProperty?.id || ''}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full h-9 px-3 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.locality}, {p.city})
                </option>
              ))}
            </select>
          </div>

          {/* Tower / Cluster */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Tower / Cluster
            </label>
            <select
              value={selectedTower}
              onChange={(e) => handleTowerChange(e.target.value)}
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
            >
              {towerOptions.map((t) => {
                const towerObj = selectedProperty?.towers.find((tw) => tw.name === t);
                const phasePart = towerObj?.phaseName ? `${towerObj.phaseName} · ` : '';
                const ratePart =
                  towerObj?.baseRatePerSqFt && towerObj.baseRatePerSqFt > 0
                    ? ` (₹${towerObj.baseRatePerSqFt.toLocaleString('en-IN')}/sft)`
                    : '';
                return (
                  <option key={t} value={t}>
                    {phasePart}
                    {t}
                    {ratePart}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Unit No */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Unit No. {loadingUnits ? '(Syncing...)' : ''}
            </label>
            {customUnitMode ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customUnitNumber}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomUnitNumber(val);
                    syncHeaderMetadata({ unitNumber: val || 'UNIT' });
                  }}
                  placeholder="e.g. 1605"
                  className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCustomUnitMode(false);
                    const first = unitsInSelectedTower[0] || inventory?.units[0];
                    if (first) handleUnitSelectionChange(first.id);
                  }}
                  className="px-2 h-9 text-[11px] text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  List
                </button>
              </div>
            ) : (
              <select
                value={selectedUnitId}
                onChange={(e) => handleUnitSelectionChange(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
              >
                {unitsInSelectedTower.length === 0 && (
                  <option value="">
                    No {selectedSellerFilter} in {selectedTower}
                  </option>
                )}
                {unitsInSelectedTower.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unitNumber} · {u.bhk} · {u.sellerType || 'Builder Unit'}
                    {u.ownerName ? ` (${u.ownerName})` : ''} ({u.status})
                  </option>
                ))}
                <option value="__custom__">+ Custom Unit Number...</option>
              </select>
            )}
          </div>

          {/* Floor */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Floor Number
            </label>
            <input
              type="number"
              min={0}
              max={99}
              value={floorNumber}
              onChange={(e) => handleFloorChange(Number(e.target.value))}
              className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>

        {/* Unit Configuration + Category + Payment Mode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Unit Configuration
            </label>
            <select
              value={selectedConfigId}
              onChange={(e) => handleConfigChange(e.target.value)}
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
            >
              {selectedProperty?.flatConfigs.map((cfg) => (
                <option key={cfg.id} value={cfg.id}>
                  {cfg.label} ({cfg.superBuiltUpSqFt.toLocaleString('en-IN')} SFT)
                </option>
              ))}
            </select>
          </div>

          {/* Categorise / Override Unit Category */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Categorise Unit (Seller Type)
            </label>
            <div className="flex items-center gap-1.5">
              <select
                value={selectedUnitCategory}
                onChange={(e) =>
                  handleUnitCategoryChange(e.target.value as UnitSellerCategory)
                }
                className="flex-1 h-9 px-3 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
              >
                {UNIT_SELLER_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {adminUid &&
                activeUnit &&
                selectedUnitCategory !== (activeUnit.sellerType || 'Builder Unit') && (
                  <button
                    type="button"
                    disabled={savingCategory}
                    onClick={() =>
                      void handleSaveUnitCategory(activeUnit, selectedUnitCategory)
                    }
                    className="inline-flex items-center gap-1 px-2.5 h-9 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Tag className="w-3 h-3" />
                    {savingCategory ? 'Saving...' : 'Save'}
                  </button>
                )}
            </div>
          </div>

          {/* Payment Mode */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Payment Mode (Updates Price Sheet &amp; Payment Schedule)
            </label>
            <select
              value={selectedPaymentPlan}
              onChange={(e) =>
                handlePaymentPlanChange(e.target.value as PaymentPlanOption)
              }
              className="w-full h-9 px-3 text-xs font-medium border border-teal-300 rounded-lg bg-teal-50/40 text-slate-950 focus:outline-none focus:border-teal-700"
            >
              {PAYMENT_PLAN_OPTIONS.map((plan) => {
                const unitSupported = activeUnit
                  ? sanitizePaymentPlansList(activeUnit.paymentPlans).includes(plan)
                  : false;
                const projectSupported = sanitizePaymentPlansList(
                  selectedProperty?.paymentPlans
                ).includes(plan);
                const hasCustomRates = Boolean(
                  activeUnit?.pricingMatrix?.byPlan?.[plan] ||
                    (selectedUnitCategory === 'Builder Unit' &&
                      (selectedProperty?.costSheet?.builderPlanPricing?.[plan] ||
                        selectedProperty?.towers.find(
                          (t) => t.name === selectedTower
                        )?.planBaseRates?.[plan]))
                );
                const suffix = hasCustomRates
                  ? ' · Plan Price Sheet'
                  : unitSupported
                    ? ' · Unit Plan'
                    : projectSupported
                      ? ' · Project Plan'
                      : '';
                return (
                  <option key={plan} value={plan}>
                    {plan} — {PAYMENT_PLAN_DETAILS[plan].shortLabel}
                    {suffix}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {categoryFeedback && (
          <p className="text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
            {categoryFeedback}
          </p>
        )}

        {/* Buyer, Owner & Advisor Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Owner / Party Name (Landlord / Resale)
            </label>
            <input
              type="text"
              value={ownerName}
              onChange={(e) => {
                const val = e.target.value;
                setOwnerName(val);
                syncHeaderMetadata({ ownerName: val.trim() || undefined });
              }}
              placeholder="e.g. Santosh / Suresh"
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Buyer / Client Name (Optional)
            </label>
            <input
              type="text"
              value={clientName}
              onChange={(e) => {
                setClientName(e.target.value);
                syncHeaderMetadata({ clientName: e.target.value });
              }}
              placeholder="e.g. Aarav Sharma"
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Buyer WhatsApp Number (Optional)
            </label>
            <input
              type="tel"
              value={clientPhone}
              onChange={(e) => {
                setClientPhone(e.target.value);
                syncHeaderMetadata({ clientPhone: e.target.value });
              }}
              placeholder="e.g. +91 98765 43210"
              className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Prepared By
            </label>
            <input
              type="text"
              value={preparedBy}
              onChange={(e) => {
                setPreparedBy(e.target.value);
                syncHeaderMetadata({ preparedBy: e.target.value });
              }}
              placeholder="Advisor Name"
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>
      </div>

      {selectedProperty && inventory && (
        <AvailableUnitsPopup
          isOpen={showAvailableUnitsPopup}
          onClose={() => setShowAvailableUnitsPopup(false)}
          propertyTitle={selectedProperty.title}
          currency={selectedProperty.currency || 'INR'}
          sellerCategory={selectedSellerFilter}
          onChangeSellerCategory={handleSellerCategoryFilterChange}
          units={inventory.units}
          selectedUnitId={selectedUnitId}
          onSelectUnit={(unit) => loadSpecificUnitIntoStudio(unit)}
          allowCategoriseExisting={Boolean(adminUid)}
          onAssignUnitCategory={(unit, category) =>
            handleSaveUnitCategory(unit, category, true)
          }
          assigningUnitId={assigningPopupUnitId}
        />
      )}

      {docState && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT: EDITABLE COST SHEET LEDGER */}
          <div className="xl:col-span-7 space-y-5">
            {SECTION_META.map((sec) => {
              const sectionItems = docState.items.filter(
                (i) => i.section === sec.key
              );
              const subtotal =
                sec.key === 'base'
                  ? docState.totalBasePrice
                  : sec.key === 'statutory'
                    ? docState.totalUnitCost
                    : docState.grandTotalPayable;

              return (
                <div
                  key={sec.key}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      {sec.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() => addLineItem(sec.key)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      Add Row
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/70 text-[11px] text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3 font-medium">Item Description</th>
                          <th className="py-2 px-2 font-medium w-24">Mode</th>
                          <th className="py-2 px-2 font-medium text-right w-20">
                            Area/Qty
                          </th>
                          <th className="py-2 px-2 font-medium text-right w-24">
                            Rate / %
                          </th>
                          <th className="py-2 px-2 font-medium text-right w-16">
                            Tax %
                          </th>
                          <th className="py-2 px-3 font-medium text-right w-28">
                            Amount
                          </th>
                          <th className="py-2 px-2 w-8" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sectionItems.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/50">
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={item.label}
                                  onChange={(e) =>
                                    updateLineItem(item.id, {
                                      label: e.target.value,
                                    })
                                  }
                                  className="w-full min-w-[140px] h-8 px-2 text-xs font-medium text-slate-900 border border-slate-200 rounded bg-white focus:outline-none focus:border-teal-700"
                                />
                                {item.id !== 'base-price' && (
                                  <select
                                    aria-label={`${item.label} status`}
                                    value={item.componentMode || (item.amount > 0 ? 'charge' : 'excluded')}
                                    onChange={(e) => {
                                      const nextMode = e.target.value as
                                        | 'charge'
                                        | 'included'
                                        | 'excluded';
                                      if (nextMode === 'included' || nextMode === 'excluded') {
                                        updateLineItem(item.id, {
                                          componentMode: nextMode,
                                          rate: 0,
                                          taxPct: 0,
                                          note:
                                            nextMode === 'included'
                                              ? 'Included in quoted price'
                                              : 'Not included / Waived',
                                        });
                                      } else {
                                        updateLineItem(item.id, {
                                          componentMode: 'charge',
                                        });
                                      }
                                    }}
                                    className="h-8 px-1.5 text-[10px] font-medium border border-slate-200 rounded bg-slate-50 text-slate-700 shrink-0"
                                  >
                                    <option value="charge">Charge</option>
                                    <option value="included">Incl.</option>
                                    <option value="excluded">Not Incl.</option>
                                  </select>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2">
                              <select
                                value={item.calcMode}
                                onChange={(e) => {
                                  const mode = e.target.value as CostCalcMode;
                                  updateLineItem(item.id, {
                                    calcMode: mode,
                                    uom:
                                      mode === 'percent_of_base'
                                        ? '%'
                                        : mode === 'fixed'
                                          ? 'FIXED'
                                          : docState.plotSizeSqYards
                                            ? 'SQ.YD'
                                            : 'SFT',
                                  });
                                }}
                                className="w-full h-8 px-1.5 text-[11px] border border-slate-200 rounded bg-white text-slate-700"
                              >
                                <option value="per_area">Per SFT</option>
                                <option value="fixed">Fixed</option>
                                <option value="percent_of_base">% Base</option>
                              </select>
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0}
                                disabled={item.calcMode !== 'per_area'}
                                value={
                                  item.calcMode === 'per_area'
                                    ? item.qtyOrArea
                                    : 0
                                }
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    qtyOrArea: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-2 text-xs font-mono-nums text-right border border-slate-200 rounded bg-white disabled:bg-slate-100 disabled:text-slate-400"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0}
                                step={item.calcMode === 'percent_of_base' ? '0.1' : '1'}
                                value={item.rate}
                                onChange={(e) => {
                                  const nextRate = Math.max(0, Number(e.target.value) || 0);
                                  updateLineItem(item.id, {
                                    rate: nextRate,
                                    componentMode: nextRate > 0 ? 'charge' : item.componentMode,
                                  });
                                }}
                                className="w-full h-8 px-2 text-xs font-mono-nums text-right border border-slate-200 rounded bg-white focus:outline-none focus:border-teal-700"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0}
                                step="0.5"
                                value={item.taxPct}
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    taxPct: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-1.5 text-xs font-mono-nums text-right border border-slate-200 rounded bg-white focus:outline-none focus:border-teal-700"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                              {item.amount === 0 && item.componentMode === 'included' ? (
                                <span className="font-sans text-[11px] font-semibold text-teal-700">
                                  Included
                                </span>
                              ) : item.amount === 0 && item.componentMode === 'excluded' ? (
                                <span className="font-sans text-[11px] font-medium text-slate-400">
                                  Not Incl.
                                </span>
                              ) : (
                                formatCurrencyExact(item.amount, docState.currency)
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => removeLineItem(item.id)}
                                aria-label={`Remove ${item.label}`}
                                className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-teal-50/70 border-t border-teal-200">
                          <td
                            colSpan={5}
                            className="py-2.5 px-3 text-xs font-bold text-teal-950"
                          >
                            {sec.subtotalLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-nums text-sm font-bold text-teal-900 whitespace-nowrap">
                            {formatCurrencyExact(subtotal, docState.currency)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              );
            })}

            {/* Payment Schedule Editor */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  D. Construction-Linked Payment Schedule
                </h3>
                <button
                  type="button"
                  onClick={addMilestoneRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Add Milestone
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-[11px] text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3 font-medium">Milestone</th>
                      <th className="py-2 px-2 font-medium w-20 text-right">Due %</th>
                      <th className="py-2 px-2 font-medium">Notes</th>
                      <th className="py-2 px-3 font-medium text-right w-28">
                        Est. Amount
                      </th>
                      <th className="py-2 px-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {docState.paymentSchedule.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.milestone}
                            onChange={(e) =>
                              updateMilestone(row.id, { milestone: e.target.value })
                            }
                            className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            value={row.percentageText}
                            onChange={(e) =>
                              updateMilestone(row.id, {
                                percentageText: e.target.value,
                              })
                            }
                            className="w-full h-8 px-2 text-xs font-mono-nums text-right border border-slate-200 rounded bg-white"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) =>
                              updateMilestone(row.id, { notes: e.target.value })
                            }
                            className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrencyExact(row.amount, docState.currency)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeMilestoneRow(row.id)}
                            aria-label={`Remove milestone ${row.milestone}`}
                            className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-4 border-t border-slate-200 bg-slate-50/50">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Terms & Disclosures (Printed on PDF Footer)
                </label>
                <textarea
                  rows={2}
                  value={docState.remarks}
                  onChange={(e) => syncHeaderMetadata({ remarks: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-teal-700"
                />
              </div>
            </div>
          </div>

          {/* RIGHT: EXECUTIVE PREVIEW + PDF & WHATSAPP SHARE */}
          <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-24">
            {/* Action Bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <FileDown className="w-4 h-4" />
                  Download PDF Cost Sheet
                </button>

                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  Share to WhatsApp
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyWhatsAppText()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {copyFeedback === 'copied' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                      Summary Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy WhatsApp Text
                    </>
                  )}
                </button>

                {supportsNativePdfShare && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Share PDF File
                  </button>
                )}
              </div>

              {pdfFeedback && (
                <p className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
                  {pdfFeedback}
                </p>
              )}
            </div>

            {/* Branded Executive Document Sheet Preview */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              {/* Branded Header */}
              <div className="bg-slate-950 text-white px-5 py-4 border-b-4 border-teal-600 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center">
                    <img
                      src="/assets/aistudio/SIRINAVA_Final_Logo_Design_PNG_1e9b8b06.png"
                      alt="Sirinava Estates"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] tracking-[0.16em] text-teal-300 font-semibold uppercase">
                      Sirinava Estates · Cost Sheet
                    </p>
                    <h4 className="font-display text-sm font-bold truncate">
                      {docState.propertyTitle}
                    </h4>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono-nums text-[11px] font-semibold text-teal-300">
                    {docState.quoteNumber}
                  </p>
                  <p className="text-[10px] text-slate-300">
                    Valid till {docState.validUntilDate}
                  </p>
                </div>
              </div>

              {/* Unit Identity Grid */}
              <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    {docState.developer} ·{' '}
                    <strong className="font-semibold text-slate-900">
                      {docState.sellerType || selectedUnitCategory}
                      {docState.ownerName ? ` (${docState.ownerName})` : ''}
                    </strong>
                    {' · '}
                    <strong className="font-semibold text-teal-800">
                      {docState.paymentPlanUsed || selectedPaymentPlan} Plan
                    </strong>
                  </span>
                  <span className="font-mono-nums text-slate-700 font-medium">
                    RERA: {docState.reraId}
                    {docState.towerCompletionDate ? ` · Handover ${docState.towerCompletionDate}` : ''}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">
                      Tower / Phase
                    </p>
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {docState.towerName}
                      {docState.phaseName ? ` · ${docState.phaseName}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">
                      Unit & Floor
                    </p>
                    <p className="font-mono-nums text-xs font-semibold text-slate-900">
                      {docState.unitNumber}
                      {docState.floorNumber > 0 ? ` · Flr ${docState.floorNumber}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">
                      Config
                    </p>
                    <p className="text-xs font-semibold text-slate-900">
                      {docState.bhk} · {docState.facing}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">
                      Saleable Area
                    </p>
                    <p className="font-mono-nums text-xs font-semibold text-slate-900">
                      {docState.plotSizeSqYards
                        ? `${docState.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds`
                        : `${docState.areaSqFt.toLocaleString('en-IN')} SFT`}
                    </p>
                  </div>
                </div>

                {(docState.clientName || docState.clientPhone) && (
                  <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-teal-900">
                    <span>
                      Prepared for:{' '}
                      <strong className="font-semibold">
                        {docState.clientName || 'Valued Client'}
                      </strong>
                    </span>
                    {docState.clientPhone && (
                      <span className="font-mono-nums">{docState.clientPhone}</span>
                    )}
                  </div>
                )}
              </div>

              {/* Compact Executive Ledger Preview */}
              <div className="p-4 space-y-3 text-xs">
                {SECTION_META.map((sec) => {
                  const rows = docState.items.filter(
                    (i) =>
                      i.section === sec.key &&
                      (i.amount > 0 ||
                        i.rate > 0 ||
                        i.componentMode === 'included' ||
                        i.componentMode === 'excluded')
                  );
                  const subtotal =
                    sec.key === 'base'
                      ? docState.totalBasePrice
                      : sec.key === 'statutory'
                        ? docState.totalUnitCost
                        : docState.grandTotalPayable;

                  return (
                    <div
                      key={sec.key}
                      className="border border-slate-200 rounded-lg overflow-hidden"
                    >
                      <div className="px-3 py-1.5 bg-slate-100 text-[11px] font-semibold text-slate-700">
                        {sec.title}
                      </div>
                      <div className="divide-y divide-slate-100">
                        {rows.map((item) => {
                          const isIncludedZero =
                            item.amount === 0 && item.componentMode === 'included';
                          const isExcludedZero =
                            item.amount === 0 && item.componentMode === 'excluded';
                          return (
                            <div
                              key={item.id}
                              className="px-3 py-1.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <span className="text-slate-800 font-medium block truncate">
                                  {item.label}
                                </span>
                                <span className="text-[10px] font-mono-nums text-slate-400">
                                  {isIncludedZero || isExcludedZero
                                    ? item.note ||
                                      (isIncludedZero ? 'Bundled in price' : 'Waived / Excluded')
                                    : item.calcMode === 'per_area'
                                      ? `${item.qtyOrArea.toLocaleString('en-IN')} ${item.uom} × ${item.rate.toLocaleString('en-IN')}`
                                      : item.calcMode === 'percent_of_base'
                                        ? `${item.rate}% of Base Value`
                                        : 'Fixed Fee'}
                                </span>
                              </div>
                              {isIncludedZero ? (
                                <span className="text-[11px] font-semibold text-teal-700 shrink-0">
                                  Included
                                </span>
                              ) : isExcludedZero ? (
                                <span className="text-[11px] font-medium text-slate-400 shrink-0">
                                  Not Included
                                </span>
                              ) : (
                                <span className="font-mono-nums font-semibold text-slate-900 shrink-0">
                                  {formatCurrencyExact(item.amount, docState.currency)}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div
                        className={`px-3 py-2 flex items-center justify-between font-bold ${
                          sec.key === 'possession'
                            ? 'bg-teal-700 text-white'
                            : 'bg-teal-50 text-teal-900 border-t border-teal-200'
                        }`}
                      >
                        <span className="text-[11px]">{sec.subtotalLabel}</span>
                        <span className="font-mono-nums text-xs">
                          {formatCurrencyExact(subtotal, docState.currency)}
                        </span>
                      </div>
                    </div>
                  );
                })}

                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                  <span>All-Inclusive Effective Rate</span>
                  <span className="font-mono-nums font-semibold text-slate-800">
                    {formatCurrencyExact(
                      docState.effectiveRatePerSqFt,
                      docState.currency
                    )}
                    /{docState.plotSizeSqYards ? 'Sq.Yd' : 'SFT'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
