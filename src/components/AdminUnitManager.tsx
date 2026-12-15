import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  FileSpreadsheet,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deletePropertyUnit,
  fetchPropertyUnits,
  saveExtractedUnitsBatch,
  updatePropertyInventorySummary,
  upsertPropertyUnitDetails,
} from '../services/propertyService';
import {
  CostComponentInclusionMode,
  CostComponentPricingUnit,
  FIELD_LIMITS,
  PAYMENT_PLAN_OPTIONS,
  PaymentPlanOption,
  PlanComponentPricingProfile,
  PriceComponentOverride,
  PricingComponentKey,
  PropertyRecord,
  PropertyType,
  PropertyUnitItem,
  sanitizePaymentPlansList,
  UNIT_SELLER_CATEGORIES,
  UnitAvailabilityStatus,
  UnitPricingMatrix,
  UnitSellerCategory,
} from '../types/property';
import {
  ParsedInventorySheetResult,
  parseStandaloneInventorySheet,
} from '../utils/inventorySheetImporter';
import {
  buildPropertyUnitInventory,
  formatCompactUnitPrice,
} from '../utils/unitInventory';

interface AdminUnitManagerProps {
  properties: PropertyRecord[];
  initialPropertyId?: string;
  adminUid: string;
  onBackToPortfolio?: () => void;
}

interface UnitEditorDraft {
  unitId?: string;
  unitNumber: string;
  unitCategory: PropertyType;
  sellerType: UnitSellerCategory;
  ownerName: string;
  paymentPlans: PaymentPlanOption[];
  blockName: string;
  floorNumber: number;
  configId: string;
  configLabel: string;
  bhk: string;
  areaSqFt: number;
  plotSizeSqYards: number;
  facing: string;
  price: number;
  priceFormatted: string;
  status: UnitAvailabilityStatus;
  notes: string;
  pricingMatrix?: UnitPricingMatrix;
}

const COMPONENT_PRICING_FIELDS: Array<{
  key: PricingComponentKey;
  label: string;
  group: 'base' | 'statutory';
  supportsThreshold?: boolean;
  defaultUnit?: CostComponentPricingUnit;
}> = [
  { key: 'floorRise', label: 'Floor Rise', group: 'base', supportsThreshold: true, defaultUnit: 'per_area' },
  { key: 'facing', label: 'Facing Charges', group: 'base', defaultUnit: 'per_area' },
  { key: 'amenities', label: 'Amenities Charges', group: 'base', defaultUnit: 'fixed' },
  { key: 'carParking', label: 'Car Parking Charges', group: 'base', defaultUnit: 'fixed' },
  { key: 'corner', label: 'Corner Premium', group: 'base', defaultUnit: 'per_area' },
  { key: 'view', label: 'View Premium', group: 'base', defaultUnit: 'per_area' },
  { key: 'clubhouse', label: 'Clubhouse Charges', group: 'base', defaultUnit: 'fixed' },
  { key: 'infra', label: 'Infra & EV Charges', group: 'base', defaultUnit: 'fixed' },
  { key: 'gst', label: 'GST on Agreement Value', group: 'statutory', defaultUnit: 'percent_of_base' },
  { key: 'registration', label: 'Registration & Stamp Duty', group: 'statutory', defaultUnit: 'percent_of_base' },
  { key: 'corpus', label: 'Corpus Fund', group: 'statutory', defaultUnit: 'per_area' },
  { key: 'maintenance', label: 'Advance Maintenance', group: 'statutory', defaultUnit: 'per_area' },
  { key: 'legal', label: 'Legal & Doc Charges', group: 'statutory', defaultUnit: 'fixed' },
];

function prunePricingProfile(
  profile?: PlanComponentPricingProfile
): PlanComponentPricingProfile | undefined {
  if (!profile) return undefined;
  const next: PlanComponentPricingProfile = {};
  if (typeof profile.baseRatePerSqFt === 'number' && profile.baseRatePerSqFt > 0) {
    next.baseRatePerSqFt = profile.baseRatePerSqFt;
  }
  if (typeof profile.totalPackagePrice === 'number' && profile.totalPackagePrice > 0) {
    next.totalPackagePrice = profile.totalPackagePrice;
  }
  if (typeof profile.gstPct === 'number' && profile.gstPct >= 0) {
    next.gstPct = profile.gstPct;
  }
  for (const field of COMPONENT_PRICING_FIELDS) {
    const ov = profile[field.key];
    if (ov && (ov.mode === 'charge' || ov.mode === 'included' || ov.mode === 'excluded')) {
      const cleanedOv: PriceComponentOverride = { mode: ov.mode };
      if (ov.mode === 'charge') {
        if (typeof ov.amount === 'number' && Number.isFinite(ov.amount) && ov.amount >= 0) {
          cleanedOv.amount = ov.amount;
        }
        if (
          ov.unit === 'per_area' ||
          ov.unit === 'fixed' ||
          ov.unit === 'percent_of_base'
        ) {
          cleanedOv.unit = ov.unit;
        }
        if (
          field.supportsThreshold &&
          typeof ov.thresholdFloor === 'number' &&
          ov.thresholdFloor >= 0
        ) {
          cleanedOv.thresholdFloor = ov.thresholdFloor;
        }
      }
      if (ov.note && ov.note.trim()) {
        cleanedOv.note = ov.note.trim();
      }
      next[field.key] = cleanedOv;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function prunePricingMatrix(
  matrix?: UnitPricingMatrix
): UnitPricingMatrix | undefined {
  if (!matrix) return undefined;
  const defaultPricing = prunePricingProfile(matrix.defaultPricing);
  const byPlan: Partial<Record<PaymentPlanOption, PlanComponentPricingProfile>> = {};
  if (matrix.byPlan) {
    for (const [planKey, profile] of Object.entries(matrix.byPlan)) {
      const pruned = prunePricingProfile(profile);
      if (pruned) {
        byPlan[planKey as PaymentPlanOption] = pruned;
      }
    }
  }
  if (!defaultPricing && Object.keys(byPlan).length === 0) {
    return undefined;
  }
  return {
    ...(defaultPricing ? { defaultPricing } : {}),
    ...(Object.keys(byPlan).length > 0 ? { byPlan } : {}),
  };
}

function countProfileOverrides(profile?: PlanComponentPricingProfile): number {
  if (!profile) return 0;
  let count = 0;
  if (typeof profile.baseRatePerSqFt === 'number' && profile.baseRatePerSqFt > 0) count++;
  if (typeof profile.totalPackagePrice === 'number' && profile.totalPackagePrice > 0) count++;
  if (typeof profile.gstPct === 'number' && profile.gstPct >= 0) count++;
  for (const field of COMPONENT_PRICING_FIELDS) {
    if (profile[field.key]) count++;
  }
  return count;
}

function buildInitialUnitDraft(property?: PropertyRecord): UnitEditorDraft {
  const firstCfg = property?.flatConfigs?.[0];
  const defaultType: PropertyType = property?.propertyType || 'Apartment';
  const defaultBlock =
    property?.towers?.[0]?.name ||
    (defaultType === 'Plot'
      ? 'Phase A'
      : defaultType === 'Villa'
        ? 'Cluster East'
        : 'Tower A');
  const defaultPlans: PaymentPlanOption[] = sanitizePaymentPlansList(
    property?.paymentPlans,
    ['Flexible']
  );
  const defaultPrice =
    firstCfg?.allInclusivePrice || firstCfg?.basePrice || property?.minPrice || 0;

  return {
    unitId: undefined,
    unitNumber: '',
    unitCategory: defaultType,
    sellerType: 'Builder Unit',
    ownerName: '',
    paymentPlans: defaultPlans,
    blockName: defaultBlock,
    floorNumber: defaultType === 'Plot' || defaultType === 'Villa' ? 0 : 1,
    configId: firstCfg?.id || '',
    configLabel:
      firstCfg?.label ||
      (defaultType === 'Plot'
        ? 'Residential Plot'
        : defaultType === 'Villa'
          ? 'Luxury Villa'
          : '3 BHK Residence'),
    bhk:
      firstCfg?.bhk ||
      (defaultType === 'Plot' ? '240 Sq.Yds' : '3 BHK'),
    areaSqFt: firstCfg?.superBuiltUpSqFt || property?.minAreaSqFt || 1800,
    plotSizeSqYards: firstCfg?.plotSizeSqYards || 0,
    facing: firstCfg?.facing || 'East',
    price: defaultPrice,
    priceFormatted:
      firstCfg?.priceFormatted ||
      formatCompactUnitPrice(defaultPrice, property?.currency || 'INR'),
    status: 'available',
    notes: '',
    pricingMatrix: undefined,
  };
}

export const AdminUnitManager: React.FC<AdminUnitManagerProps> = ({
  properties,
  initialPropertyId,
  adminUid,
  onBackToPortfolio,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(
    initialPropertyId || properties[0]?.id || ''
  );
  const [persistedUnits, setPersistedUnits] = useState<Partial<PropertyUnitItem>[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showMatrixRows, setShowMatrixRows] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSeller, setFilterSeller] = useState<'all' | UnitSellerCategory>('all');
  const [filterPlan, setFilterPlan] = useState<'all' | PaymentPlanOption>('all');

  // Bulk Landlord / Investor Inventory Sheet Import State (PDF, Image, Excel)
  const [sheetSellerHint, setSheetSellerHint] = useState<'auto' | UnitSellerCategory>('auto');
  const [sheetFallbackPlans, setSheetFallbackPlans] = useState<PaymentPlanOption[]>([]);
  const [syncProjectSummary, setSyncProjectSummary] = useState(true);
  const [sheetDragOver, setSheetDragOver] = useState(false);
  const [parsingSheet, setParsingSheet] = useState(false);
  const [parseSheetStatus, setParseSheetStatus] = useState<string>('');
  const [savingSheetBatch, setSavingSheetBatch] = useState(false);
  const [sheetPreview, setSheetPreview] = useState<ParsedInventorySheetResult | null>(null);

  const selectedProperty = useMemo(
    () =>
      properties.find((p) => p.id === selectedPropertyId) || properties[0] || undefined,
    [properties, selectedPropertyId]
  );

  const [form, setForm] = useState<UnitEditorDraft>(() =>
    buildInitialUnitDraft(selectedProperty)
  );
  const [showComponentPricing, setShowComponentPricing] = useState(false);
  const [activePricingTab, setActivePricingTab] = useState<'default' | PaymentPlanOption>('default');
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>([]);
  const [showBatchDrawer, setShowBatchDrawer] = useState(false);
  const [batchSellerType, setBatchSellerType] = useState<UnitSellerCategory>('Landlord Unit');
  const [batchOwnerName, setBatchOwnerName] = useState('');
  const [batchBaseRate, setBatchBaseRate] = useState('');
  const [batchPackagePrice, setBatchPackagePrice] = useState('');
  const [batchRules, setBatchRules] = useState<Partial<Record<PricingComponentKey, '' | CostComponentInclusionMode>>>({});
  const [applyingBatch, setApplyingBatch] = useState(false);

  useEffect(() => {
    if (initialPropertyId && properties.some((p) => p.id === initialPropertyId)) {
      setSelectedPropertyId(initialPropertyId);
    } else if (!selectedPropertyId && properties[0]?.id) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [initialPropertyId, properties, selectedPropertyId]);

  const loadUnits = async (propId: string) => {
    if (!propId) {
      setPersistedUnits([]);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = await fetchPropertyUnits(propId, true);
      setPersistedUnits(rows);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to fetch project units.'
      );
      setPersistedUnits([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedProperty) return;
    setForm(buildInitialUnitDraft(selectedProperty));
    setShowComponentPricing(false);
    setActivePricingTab('default');
    setSheetPreview(null);
    setFeedback(null);
    void loadUnits(selectedProperty.id);
  }, [selectedProperty?.id]);

  useEffect(() => {
    setSelectedLedgerIds([]);
    setShowBatchDrawer(false);
  }, [selectedProperty?.id]);

  const inventory = useMemo(() => {
    if (!selectedProperty) return null;
    return buildPropertyUnitInventory(selectedProperty, persistedUnits);
  }, [selectedProperty, persistedUnits]);

  const visibleUnits = useMemo(() => {
    if (!inventory) return [];
    const q = searchTerm.trim().toLowerCase();
    return inventory.units.filter((u) => {
      if (!showMatrixRows && !u.isPersisted) return false;
      if (filterSeller !== 'all' && (u.sellerType || 'Builder Unit') !== filterSeller) {
        return false;
      }
      if (
        filterPlan !== 'all' &&
        !(u.paymentPlans && u.paymentPlans.includes(filterPlan))
      ) {
        return false;
      }
      if (q) {
        const hay = `${u.unitNumber} ${u.blockName} ${u.bhk} ${u.configLabel} ${
          u.sellerType || ''
        } ${u.ownerName || ''} ${u.unitCategory || ''} ${u.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inventory, showMatrixRows, filterSeller, filterPlan, searchTerm]);

  const togglePaymentPlan = (plan: PaymentPlanOption) => {
    setForm((prev) => {
      const exists = prev.paymentPlans.includes(plan);
      if (exists && prev.paymentPlans.length === 1) {
        return prev;
      }
      const next = exists
        ? prev.paymentPlans.filter((p) => p !== plan)
        : [...prev.paymentPlans, plan];
      return { ...prev, paymentPlans: next };
    });
  };

  const handleApplyConfigTemplate = (configId: string) => {
    if (!selectedProperty) return;
    const cfg = selectedProperty.flatConfigs.find((c) => c.id === configId);
    if (!cfg) return;
    const price = cfg.allInclusivePrice || cfg.basePrice || selectedProperty.minPrice;
    setForm((prev) => ({
      ...prev,
      configId: cfg.id,
      configLabel: cfg.label,
      bhk: cfg.bhk,
      areaSqFt: cfg.superBuiltUpSqFt,
      plotSizeSqYards: cfg.plotSizeSqYards || 0,
      facing: cfg.facing || prev.facing,
      price,
      priceFormatted:
        cfg.priceFormatted ||
        formatCompactUnitPrice(price, selectedProperty.currency),
    }));
  };

  const handleEditUnit = (unit: PropertyUnitItem) => {
    setFeedback(null);
    setErrorMsg(null);
    const hasPricing = Boolean(
      unit.pricingMatrix?.defaultPricing ||
        (unit.pricingMatrix?.byPlan && Object.keys(unit.pricingMatrix.byPlan).length > 0)
    );
    setShowComponentPricing(hasPricing);
    setActivePricingTab('default');
    setForm({
      unitId: unit.id,
      unitNumber: unit.unitNumber,
      unitCategory: unit.unitCategory || selectedProperty?.propertyType || 'Apartment',
      sellerType: unit.sellerType || 'Builder Unit',
      ownerName: unit.ownerName || '',
      paymentPlans: sanitizePaymentPlansList(
        unit.paymentPlans,
        sanitizePaymentPlansList(selectedProperty?.paymentPlans, ['Flexible'])
      ),
      blockName: unit.blockName,
      floorNumber: unit.floorNumber,
      configId: unit.configId,
      configLabel: unit.configLabel,
      bhk: unit.bhk,
      areaSqFt: unit.areaSqFt,
      plotSizeSqYards: unit.plotSizeSqYards || 0,
      facing: unit.facing,
      price: unit.price,
      priceFormatted: unit.priceFormatted,
      status: unit.status,
      notes: unit.notes || '',
      pricingMatrix: unit.pricingMatrix,
    });
  };

  const activePricingProfile: PlanComponentPricingProfile = useMemo(() => {
    if (activePricingTab === 'default') {
      return form.pricingMatrix?.defaultPricing || {};
    }
    return form.pricingMatrix?.byPlan?.[activePricingTab] || {};
  }, [form.pricingMatrix, activePricingTab]);

  const updateActivePricingProfile = (
    updater: (prev: PlanComponentPricingProfile) => PlanComponentPricingProfile
  ) => {
    setForm((prev) => {
      const currentMatrix = prev.pricingMatrix || {};
      const currentProfile =
        activePricingTab === 'default'
          ? currentMatrix.defaultPricing || {}
          : currentMatrix.byPlan?.[activePricingTab] || {};
      const nextProfile = updater(currentProfile);
      const nextMatrix: UnitPricingMatrix =
        activePricingTab === 'default'
          ? { ...currentMatrix, defaultPricing: nextProfile }
          : {
              ...currentMatrix,
              byPlan: {
                ...(currentMatrix.byPlan || {}),
                [activePricingTab]: nextProfile,
              },
            };
      return {
        ...prev,
        pricingMatrix: prunePricingMatrix(nextMatrix),
      };
    });
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProperty) return;
    if (!form.unitNumber.trim()) {
      setErrorMsg('Enter a Flat / Villa / Plot number (e.g. A-1204, V-08, P-112).');
      return;
    }
    if (form.paymentPlans.length === 0) {
      setErrorMsg('Select at least one accepted payment plan for this unit.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const cleanedPricingMatrix = prunePricingMatrix(form.pricingMatrix);
      const savedUnitId = await upsertPropertyUnitDetails({
        propertyId: selectedProperty.id,
        publishStatus: selectedProperty.publishStatus,
        unitId: form.unitId,
        unitNumber: form.unitNumber.trim(),
        blockName: form.blockName.trim() || 'Tower A',
        floorNumber: form.floorNumber,
        status: form.status,
        unitCategory: form.unitCategory,
        sellerType: form.sellerType,
        ownerName: form.ownerName.trim() || undefined,
        paymentPlans: form.paymentPlans,
        configId: form.configId || undefined,
        configLabel: form.configLabel.trim() || form.bhk.trim() || form.unitNumber.trim(),
        bhk: form.bhk.trim() || form.unitCategory,
        areaSqFt: form.areaSqFt,
        plotSizeSqYards: form.plotSizeSqYards > 0 ? form.plotSizeSqYards : undefined,
        facing: form.facing.trim() || 'East',
        price: form.price,
        priceFormatted:
          form.priceFormatted.trim() ||
          formatCompactUnitPrice(form.price, selectedProperty.currency),
        notes: form.notes.trim(),
        pricingMatrix: cleanedPricingMatrix,
        uid: adminUid,
      });

      await loadUnits(selectedProperty.id);
      setFeedback(
        `${form.unitId ? 'Updated' : 'Added'} ${form.sellerType} · ${form.unitCategory} ${form.unitNumber.trim()} (${savedUnitId}) with ${form.paymentPlans.join(', ')}.`
      );
      setForm(buildInitialUnitDraft(selectedProperty));
      setShowComponentPricing(false);
      setActivePricingTab('default');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save unit inventory record.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUnit = async (unit: PropertyUnitItem) => {
    if (!selectedProperty || !unit.isPersisted) return;
    setDeletingId(unit.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await deletePropertyUnit(selectedProperty.id, unit.id);
      await loadUnits(selectedProperty.id);
      if (form.unitId === unit.id) {
        setForm(buildInitialUnitDraft(selectedProperty));
      }
      setFeedback(`Removed custom record for ${unit.unitNumber}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to delete unit record.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const toggleLedgerSelection = (unitId: string) => {
    setSelectedLedgerIds((prev) =>
      prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId]
    );
  };

  const handleApplyBatchOwnerAndRules = async () => {
    if (!selectedProperty || !inventory || selectedLedgerIds.length === 0) return;
    setApplyingBatch(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const selectedUnits = inventory.units.filter((u) => selectedLedgerIds.includes(u.id));
      const baseRateNum = Number(batchBaseRate);
      const pkgNum = Number(batchPackagePrice);
      const currency = selectedProperty.currency || 'INR';

      const batchPayload: Array<Omit<PropertyUnitItem, 'createdBy' | 'createdAt' | 'updatedAt'>> =
        selectedUnits.map((u) => {
          const prevDefault = u.pricingMatrix?.defaultPricing || {};
          const nextDefault: PlanComponentPricingProfile = { ...prevDefault };
          if (Number.isFinite(baseRateNum) && baseRateNum > 0) {
            nextDefault.baseRatePerSqFt = Math.round(baseRateNum);
          }
          if (Number.isFinite(pkgNum) && pkgNum > 0) {
            nextDefault.totalPackagePrice = Math.round(pkgNum);
          }
          for (const field of COMPONENT_PRICING_FIELDS) {
            const rule = batchRules[field.key];
            if (rule === 'included' || rule === 'excluded') {
              nextDefault[field.key] = { mode: rule };
            } else if (rule === 'charge') {
              nextDefault[field.key] = {
                mode: 'charge',
                amount: prevDefault[field.key]?.amount ?? 0,
                unit: prevDefault[field.key]?.unit ?? field.defaultUnit ?? 'fixed',
                ...(field.supportsThreshold
                  ? { thresholdFloor: prevDefault[field.key]?.thresholdFloor ?? 5 }
                  : {}),
              };
            }
          }

          const nextMatrix = prunePricingMatrix({
            ...(u.pricingMatrix || {}),
            defaultPricing: nextDefault,
          });
          const computedPrice =
            Number.isFinite(pkgNum) && pkgNum > 0
              ? Math.round(pkgNum)
              : Number.isFinite(baseRateNum) && baseRateNum > 0 && u.areaSqFt > 0
                ? Math.round(baseRateNum * u.areaSqFt)
                : u.price;
          const cleanOwner = batchOwnerName.trim() || u.ownerName;
          return {
            id: u.id,
            propertyId: selectedProperty.id,
            publishStatus: selectedProperty.publishStatus,
            unitNumber: u.unitNumber,
            blockName: u.blockName,
            floorNumber: u.floorNumber,
            unitIndexOnFloor: u.unitIndexOnFloor,
            configId: u.configId,
            configLabel: u.configLabel,
            bhk: u.bhk,
            areaSqFt: u.areaSqFt,
            ...(u.plotSizeSqYards ? { plotSizeSqYards: u.plotSizeSqYards } : {}),
            facing: u.facing,
            price: computedPrice,
            priceFormatted: formatCompactUnitPrice(computedPrice, currency),
            status: u.status,
            unitCategory: u.unitCategory || selectedProperty.propertyType,
            sellerType: batchSellerType,
            ...(cleanOwner ? { ownerName: cleanOwner.slice(0, 80) } : {}),
            paymentPlans: sanitizePaymentPlansList(
              u.paymentPlans,
              sanitizePaymentPlansList(selectedProperty.paymentPlans, ['Flexible'])
            ),
            ...(u.notes ? { notes: u.notes } : {}),
            ...(nextMatrix ? { pricingMatrix: nextMatrix } : {}),
            isPersisted: true,
          };
        });

      const savedCount = await saveExtractedUnitsBatch({
        propertyId: selectedProperty.id,
        publishStatus: selectedProperty.publishStatus,
        units: batchPayload,
        uid: adminUid,
      });

      await loadUnits(selectedProperty.id);
      setFeedback(
        `Applied ${batchSellerType}${batchOwnerName.trim() ? ` (${batchOwnerName.trim()})` : ''} & component rules to ${savedCount} unit(s).`
      );
      setSelectedLedgerIds([]);
      setShowBatchDrawer(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to apply batch unit updates.'
      );
    } finally {
      setApplyingBatch(false);
    }
  };

  const toggleSheetFallbackPlan = (plan: PaymentPlanOption) => {
    setSheetFallbackPlans((prev) =>
      prev.includes(plan) ? prev.filter((p) => p !== plan) : [...prev, plan]
    );
  };

  const processInventorySheetFile = async (file: File) => {
    if (!selectedProperty) return;
    setParsingSheet(true);
    setParseSheetStatus(`Reading ${file.name}...`);
    setErrorMsg(null);
    setFeedback(null);
    setSheetPreview(null);

    try {
      const result = await parseStandaloneInventorySheet({
        file,
        property: selectedProperty,
        sellerCategoryHint: sheetSellerHint,
        defaultPaymentPlans: sheetFallbackPlans,
        onProgress: (msg) => setParseSheetStatus(msg),
      });

      if (result.units.length === 0) {
        setErrorMsg(
          `No unit rows were detected inside "${file.name}". Please ensure unit numbers (e.g. A-1204, V-08, P-104) are visible and clear.`
        );
      } else {
        setSheetPreview(result);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to extract Landlord / Investor inventory sheet.'
      );
    } finally {
      setParsingSheet(false);
      setParseSheetStatus('');
    }
  };

  const handleInventorySheetInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processInventorySheetFile(file);
  };

  const updatePreviewRow = (
    index: number,
    patch: Partial<ParsedInventorySheetResult['units'][number]>
  ) => {
    setSheetPreview((prev) => {
      if (!prev) return prev;
      const nextUnits = prev.units.map((u, i) => (i === index ? { ...u, ...patch } : u));
      return { ...prev, units: nextUnits };
    });
  };

  const applySellerToAllPreviewRows = (seller: UnitSellerCategory) => {
    setSheetPreview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        detectedSellerTypes: [seller],
        units: prev.units.map((u) => ({ ...u, sellerType: seller })),
      };
    });
  };

  const handleSaveExtractedSheetBatch = async () => {
    if (!selectedProperty || !sheetPreview || sheetPreview.units.length === 0) return;
    setSavingSheetBatch(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const savedCount = await saveExtractedUnitsBatch({
        propertyId: selectedProperty.id,
        publishStatus: selectedProperty.publishStatus,
        units: sheetPreview.units,
        uid: adminUid,
      });

      let summaryMsg = '';
      if (syncProjectSummary) {
        const updated = await updatePropertyInventorySummary({
          property: selectedProperty,
          importedUnits: sheetPreview.units,
          importedPaymentPlans: sheetPreview.detectedPaymentPlans,
          updatePriceRange: true,
          updatePaymentPlans: true,
        });
        summaryMsg = ` Project pricing (${updated.priceDisplay}) & payment plans (${updated.paymentPlans.join(', ')}) updated.`;
      }

      await loadUnits(selectedProperty.id);
      const sellerLabel = sheetPreview.detectedSellerTypes.join(' / ') || 'Inventory';
      setFeedback(
        `Saved ${savedCount} ${sellerLabel} unit(s) from "${sheetPreview.fileName}" into ${selectedProperty.title}.${summaryMsg}`
      );
      setSheetPreview(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save extracted inventory units.'
      );
    } finally {
      setSavingSheetBatch(false);
    }
  };

  if (properties.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-3" />
        <h2 className="font-display text-base font-semibold text-slate-950 mb-1">
          Create a Project First
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Add a project via Brochure upload, Google Sheets, or Manual Entry first, then return here to manage its Flats, Villas, Plots, seller types, and unit-level payment plans.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Project Selector & Seller Category KPIs */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="flex-1 min-w-[260px] max-w-xl">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Select Project to Manage Flats, Villas & Plots
            </label>
            <select
              aria-label="Select project for unit management"
              value={selectedProperty?.id || ''}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full h-10 px-3 text-sm font-medium border border-slate-200 rounded-lg bg-white text-slate-950 focus:outline-none focus:border-teal-700"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.propertyType} ({p.locality}, {p.city}) [{p.publishStatus}]
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onBackToPortfolio && (
              <button
                type="button"
                onClick={onBackToPortfolio}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                Back to Portfolio
              </button>
            )}
          </div>
        </div>

        {inventory && selectedProperty && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-2 border-t border-slate-100">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Custom / Saved</p>
              <p className="font-mono-nums text-base font-bold text-teal-800 mt-0.5">
                {persistedUnits.length}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Builder Units</p>
              <p className="font-mono-nums text-base font-bold text-slate-950 mt-0.5">
                {inventory.sellerCounts['Builder Unit']}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Investor Units</p>
              <p className="font-mono-nums text-base font-bold text-slate-950 mt-0.5">
                {inventory.sellerCounts['Investor Unit']}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Landlord Units</p>
              <p className="font-mono-nums text-base font-bold text-slate-950 mt-0.5">
                {inventory.sellerCounts['Landlord Unit']}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Resale Units</p>
              <p className="font-mono-nums text-base font-bold text-slate-950 mt-0.5">
                {inventory.sellerCounts.Resale}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Project Plans</p>
              <p className="font-mono-nums text-xs font-semibold text-slate-800 mt-1 truncate">
                {sanitizePaymentPlansList(selectedProperty.paymentPlans, ['Flexible']).join(' · ')}
              </p>
            </div>
          </div>
        )}
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-teal-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Bulk Landlord / Investor Inventory Sheet Importer (PDF, Image, Excel) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-950 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-teal-700" />
              Import Landlord / Investor Inventory Sheet (PDF, Image, Excel)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Upload separate Landlord or Investor unit sheets with pricing and payment models to update units and project pricing in bulk.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={syncProjectSummary}
              onChange={(e) => setSyncProjectSummary(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
            />
            <span>Update project price range &amp; payment plans</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Sheet Seller Category
              </label>
              <select
                aria-label="Sheet seller category override"
                value={sheetSellerHint}
                onChange={(e) =>
                  setSheetSellerHint(e.target.value as 'auto' | UnitSellerCategory)
                }
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
              >
                <option value="auto">Auto-Detect from Sheet / Filename (Recommended)</option>
                {UNIT_SELLER_CATEGORIES.map((seller) => (
                  <option key={seller} value={seller}>
                    Force All Rows: {seller}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">
                  Fallback Payment Model (if omitted on rows)
                </label>
                {sheetFallbackPlans.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSheetFallbackPlans([])}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_PLAN_OPTIONS.map((plan) => {
                  const active = sheetFallbackPlans.includes(plan);
                  return (
                    <button
                      key={plan}
                      type="button"
                      onClick={() => toggleSheetFallbackPlan(plan)}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-teal-50 border-teal-700 text-teal-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {plan}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setSheetDragOver(true);
            }}
            onDragLeave={() => setSheetDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setSheetDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void processInventorySheetFile(file);
            }}
            className={`lg:col-span-7 block border border-dashed rounded-xl p-5 cursor-pointer transition-colors ${
              sheetDragOver
                ? 'border-teal-700 bg-teal-50/60'
                : 'border-slate-300 hover:border-teal-700 bg-slate-50/70'
            }`}
          >
            <input
              type="file"
              disabled={parsingSheet || savingSheetBatch}
              accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.ods,.csv,.tsv,.docx,.doc,.rtf,.txt,application/pdf,image/png,image/jpeg,image/webp,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => void handleInventorySheetInput(e)}
              className="hidden"
            />
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                {parsingSheet ? (
                  <Loader2 className="w-5 h-5 text-teal-700 animate-spin" />
                ) : (
                  <Upload className="w-5 h-5 text-teal-700" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900">
                  {parsingSheet
                    ? parseSheetStatus || 'Extracting inventory, pricing & payment models...'
                    : 'Upload or Drop Landlord / Investor Sheet'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Supports PDF, JPEG/PNG screenshot/photo, Excel (.xlsx/.xls), CSV, or Word (.doc/.docx)
                </p>
                {sheetPreview && !parsingSheet && (
                  <p className="mt-1.5 text-[11px] font-medium text-teal-800 truncate">
                    Ready to save: {sheetPreview.fileName} ({sheetPreview.units.length} units ·{' '}
                    {sheetPreview.priceDisplay || 'Check prices below'})
                  </p>
                )}
              </div>
            </div>
          </label>
        </div>

        {/* Extracted Sheet Preview & Batch Save Toolbar */}
        {sheetPreview && sheetPreview.units.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-semibold text-slate-950 font-mono-nums">
                    {sheetPreview.units.length} units parsed from {sheetPreview.fileName}
                  </span>
                  <span className="text-slate-600">
                    Categories:{' '}
                    <strong className="text-slate-900">
                      {sheetPreview.detectedSellerTypes.join(', ')}
                    </strong>
                  </span>
                  <span className="text-slate-600 font-mono-nums">
                    Range:{' '}
                    <strong className="text-slate-900">
                      {sheetPreview.priceDisplay || 'Per-unit pricing'}
                    </strong>
                  </span>
                  <span className="text-slate-600">
                    Plans:{' '}
                    <strong className="text-slate-900">
                      {sheetPreview.detectedPaymentPlans.join(', ')}
                    </strong>
                  </span>
                </div>
                {sheetPreview.priceNotes && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    {sheetPreview.priceNotes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  aria-label="Apply seller type to all extracted rows"
                  defaultValue=""
                  onChange={(e) => {
                    const val = e.target.value as UnitSellerCategory;
                    if (val) applySellerToAllPreviewRows(val);
                    e.target.value = '';
                  }}
                  className="h-8 px-2 text-[11px] border border-slate-200 rounded-md bg-white text-slate-700"
                >
                  <option value="">Set All Rows Category...</option>
                  {UNIT_SELLER_CATEGORIES.map((s) => (
                    <option key={s} value={s}>
                      All → {s}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={savingSheetBatch}
                  onClick={() => setSheetPreview(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Discard
                </button>
                <button
                  type="button"
                  disabled={savingSheetBatch}
                  onClick={() => void handleSaveExtractedSheetBatch()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-md whitespace-nowrap shrink-0 transition-colors"
                >
                  {savingSheetBatch ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Saving Inventory...
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Save {sheetPreview.units.length} Units &amp; Update Project
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white text-slate-500 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-3 font-medium">Unit No.</th>
                    <th className="py-2 px-3 font-medium">Tower / Phase</th>
                    <th className="py-2 px-3 font-medium">BHK &amp; Area</th>
                    <th className="py-2 px-3 font-medium">Seller Category</th>
                    <th className="py-2 px-3 font-medium text-right">Total Price</th>
                    <th className="py-2 px-3 font-medium">Payment Models</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sheetPreview.units.slice(0, 160).map((unit, idx) => (
                    <tr key={`${unit.id}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono-nums font-bold text-slate-950 whitespace-nowrap">
                        {unit.unitNumber}
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {unit.blockName}
                        {unit.floorNumber > 0 ? ` · F${unit.floorNumber}` : ''}
                      </td>
                      <td className="py-2 px-3 text-slate-700 font-mono-nums whitespace-nowrap">
                        {unit.bhk} · {unit.areaSqFt > 0 ? `${unit.areaSqFt.toLocaleString()} sq.ft.` : '—'}
                      </td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`Seller category for ${unit.unitNumber}`}
                          value={unit.sellerType || 'Landlord Unit'}
                          onChange={(e) =>
                            updatePreviewRow(idx, {
                              sellerType: e.target.value as UnitSellerCategory,
                            })
                          }
                          className="h-7 px-2 text-[11px] border border-slate-200 rounded bg-white text-slate-800"
                        >
                          {UNIT_SELLER_CATEGORIES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                        {unit.priceFormatted}
                      </td>
                      <td className="py-2 px-3 text-slate-700 max-w-[200px]">
                        <div className="truncate font-mono-nums text-[11px]">
                          {(unit.paymentPlans || ['Flexible']).join(' · ')}
                        </div>
                        {unit.notes && (
                          <div className="text-[10px] text-slate-400 truncate">
                            {unit.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`Status for ${unit.unitNumber}`}
                          value={unit.status}
                          onChange={(e) =>
                            updatePreviewRow(idx, {
                              status: e.target.value as UnitAvailabilityStatus,
                            })
                          }
                          className="h-7 px-2 text-[11px] border border-slate-200 rounded bg-white text-slate-800"
                        >
                          <option value="available">Available</option>
                          <option value="reserved">Reserved</option>
                          <option value="sold">Sold</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Main Split: Left Add/Edit Unit Form + Right Project Unit Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveUnit}
          className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-950">
                {form.unitId
                  ? `Edit Unit ${form.unitNumber}`
                  : 'Add Flat / Villa / Plot Inventory'}
              </h3>
              <p className="text-[11px] text-slate-500">
                Mention seller type and specific payment plans accepted for this unit.
              </p>
            </div>
            {form.unitId && (
              <button
                type="button"
                onClick={() => {
                  setForm(buildInitialUnitDraft(selectedProperty));
                  setShowComponentPricing(false);
                  setActivePricingTab('default');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50"
              >
                <RotateCcw className="w-3 h-3" />
                New Unit
              </button>
            )}
          </div>

          {/* Seller Category Selector & Named Owner */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Unit Seller Category
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {UNIT_SELLER_CATEGORIES.map((seller) => {
                  const active = form.sellerType === seller;
                  return (
                    <button
                      key={seller}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, sellerType: seller }))}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border text-left flex items-center justify-between transition-colors ${
                        active
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{seller}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {form.sellerType !== 'Builder Unit' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    Owner / Party Name (e.g. Dealer, Owner, Suresh)
                  </label>
                  {form.sellerType === 'Resale' && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, ownerName: 'Dealer' }))
                        }
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                          form.ownerName.trim().toLowerCase() === 'dealer'
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-teal-700'
                        }`}
                      >
                        Dealer
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, ownerName: 'Owner' }))
                        }
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                          form.ownerName.trim().toLowerCase() === 'owner'
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-teal-700'
                        }`}
                      >
                        Owner
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.OWNER_NAME_MAX}
                  value={form.ownerName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, ownerName: e.target.value }))
                  }
                  placeholder={`e.g. ${form.sellerType === 'Resale' ? 'Dealer or Owner' : 'Santosh'}`}
                  className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
                />
              </div>
            )}
          </div>

          {/* Accepted Payment Plans Multi-Select */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700">
                Accepted Payment Plans for This Unit
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    paymentPlans: [...PAYMENT_PLAN_OPTIONS],
                  }))
                }
                className="text-[11px] font-medium text-teal-700 hover:underline"
              >
                Select All
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-1.5">
              {PAYMENT_PLAN_OPTIONS.map((plan) => {
                const active = form.paymentPlans.includes(plan);
                return (
                  <button
                    key={plan}
                    type="button"
                    onClick={() => togglePaymentPlan(plan)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left flex items-center justify-between transition-colors ${
                      active
                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{plan}</span>
                    {active && <Check className="w-3 h-3 text-teal-700 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unit Core Attributes */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Asset Category
              </label>
              <select
                value={form.unitCategory}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    unitCategory: e.target.value as PropertyType,
                  }))
                }
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
              >
                <option value="Apartment">Flat / Apartment</option>
                <option value="Villa">Villa</option>
                <option value="Penthouse">Penthouse</option>
                <option value="Plot">Open Plot</option>
                <option value="Mixed-Use">Mixed-Use</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Availability Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    status: e.target.value as UnitAvailabilityStatus,
                  }))
                }
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
              >
                <option value="available">Available</option>
                <option value="reserved">Reserved</option>
                <option value="sold">Sold</option>
              </select>
            </div>
          </div>

          {selectedProperty && selectedProperty.flatConfigs.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Pre-fill Specs from Project Config (Optional)
              </label>
              <select
                value={form.configId}
                onChange={(e) => handleApplyConfigTemplate(e.target.value)}
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
              >
                <option value="">Custom Spec (Enter manually below)</option>
                {selectedProperty.flatConfigs.map((cfg) => (
                  <option key={cfg.id} value={cfg.id}>
                    {cfg.label} · {cfg.bhk} ({cfg.superBuiltUpSqFt.toLocaleString()} sq.ft. ·{' '}
                    {cfg.priceFormatted})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Flat / Villa / Plot No.
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.UNIT_NUMBER_MAX}
                value={form.unitNumber}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, unitNumber: e.target.value }))
                }
                placeholder="e.g. A-1204 / V-08"
                className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tower / Cluster / Phase
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.UNIT_BLOCK_MAX}
                value={form.blockName}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, blockName: e.target.value }))
                }
                placeholder="Tower A / Phase A"
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Floor / Row No.
              </label>
              <input
                type="number"
                min={0}
                max={200}
                value={form.floorNumber}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    floorNumber: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Configuration Label
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.FLAT_LABEL_MAX}
                value={form.configLabel}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, configLabel: e.target.value }))
                }
                placeholder="3 BHK Corner / 240 Sq.Yds Plot"
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                BHK / Size Tag
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.bhk}
                onChange={(e) => setForm((prev) => ({ ...prev, bhk: e.target.value }))}
                placeholder="3 BHK / 240 Sq.Yds"
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Area (sq.ft.)
              </label>
              <input
                type="number"
                min={0}
                max={1000000}
                value={form.areaSqFt}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    areaSqFt: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Plot (Sq.Yds)
              </label>
              <input
                type="number"
                min={0}
                max={100000}
                value={form.plotSizeSqYards}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    plotSizeSqYards: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Facing
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.facing}
                onChange={(e) => setForm((prev) => ({ ...prev, facing: e.target.value }))}
                placeholder="East / North-East"
                className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Price (Numeric)
              </label>
              <input
                type="number"
                min={0}
                value={form.price}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  setForm((prev) => ({
                    ...prev,
                    price: val,
                    priceFormatted: formatCompactUnitPrice(
                      val,
                      selectedProperty?.currency || 'INR'
                    ),
                  }));
                }}
                className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Price Display
              </label>
              <input
                type="text"
                maxLength={50}
                value={form.priceFormatted}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, priceFormatted: e.target.value }))
                }
                placeholder="₹2.49 Cr"
                className="w-full h-9 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* Component Pricing & Payment Mode Breakdown (Optional) */}
          <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50">
            <button
              type="button"
              onClick={() => setShowComponentPricing((prev) => !prev)}
              className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left bg-white hover:bg-slate-50 transition-colors"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Component Pricing &amp; Payment Mode Breakdown (Optional)
                </div>
                <div className="text-[11px] text-slate-500">
                  Set Base Rate, Floor Rise, Facing, Amenities, Parking, Corner/View, Clubhouse &amp; Infra per payment plan.
                </div>
              </div>
              <span className="text-[11px] font-mono-nums font-semibold text-teal-800 whitespace-nowrap shrink-0">
                {showComponentPricing ? 'Hide' : 'Configure'}
              </span>
            </button>

            {showComponentPricing && (
              <div className="p-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActivePricingTab('default')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                      activePricingTab === 'default'
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    All Plans (Default)
                    {countProfileOverrides(form.pricingMatrix?.defaultPricing) > 0
                      ? ` (${countProfileOverrides(form.pricingMatrix?.defaultPricing)})`
                      : ''}
                  </button>
                  {form.paymentPlans.map((plan) => {
                    const count = countProfileOverrides(form.pricingMatrix?.byPlan?.[plan]);
                    const active = activePricingTab === plan;
                    return (
                      <button
                        key={plan}
                        type="button"
                        onClick={() => setActivePricingTab(plan)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {plan}
                        {count > 0 ? ` (${count})` : ''}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Base Rate (₹/sq.ft.)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={activePricingProfile.baseRatePerSqFt ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateActivePricingProfile((prev) => ({
                          ...prev,
                          baseRatePerSqFt: raw === '' ? undefined : Math.max(0, Number(raw) || 0),
                        }));
                      }}
                      placeholder="Inherit"
                      className="w-full h-8 px-2 text-xs font-mono-nums bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Package Override (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={activePricingProfile.totalPackagePrice ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateActivePricingProfile((prev) => ({
                          ...prev,
                          totalPackagePrice: raw === '' ? undefined : Math.max(0, Number(raw) || 0),
                        }));
                      }}
                      placeholder="Auto"
                      className="w-full h-8 px-2 text-xs font-mono-nums bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      GST Override (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step="0.5"
                      value={activePricingProfile.gstPct ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateActivePricingProfile((prev) => ({
                          ...prev,
                          gstPct:
                            raw === ''
                              ? undefined
                              : Math.max(0, Math.min(30, Number(raw) || 0)),
                        }));
                      }}
                      placeholder="Default 5%"
                      className="w-full h-8 px-2 text-xs font-mono-nums bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePricingProfile((prev) => ({
                        ...prev,
                        carParking: { mode: 'excluded', note: '1 Car Parking not charged' },
                        amenities: { mode: 'excluded', note: 'Amenities not charged' },
                        view: { mode: 'excluded', note: 'View charges not charged' },
                      }))
                    }
                    className="px-2 py-1 text-[10px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded transition-colors whitespace-nowrap"
                  >
                    Preset: Landlord (Parking/Amenities/View Waived)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePricingProfile((prev) => ({
                        ...prev,
                        floorRise: { mode: 'included', note: 'Included in all-inclusive price' },
                        facing: { mode: 'included', note: 'Included in all-inclusive price' },
                        amenities: { mode: 'included', note: 'Included in all-inclusive price' },
                        carParking: { mode: 'included', note: 'Included in all-inclusive price' },
                        infra: { mode: 'included', note: 'Included in all-inclusive price' },
                        gst: { mode: 'included', note: 'GST included in all-inclusive quote' },
                        corpus: { mode: 'included', note: 'Corpus included in resale deal' },
                        maintenance: { mode: 'included', note: 'Maintenance included in resale deal' },
                      }))
                    }
                    className="px-2 py-1 text-[10px] font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                  >
                    Preset: Resale All-In (Only Reg. Extra)
                  </button>
                </div>

                {(['base', 'statutory'] as const).map((groupKey) => (
                  <div key={groupKey} className="space-y-1.5 pt-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {groupKey === 'base'
                        ? 'Base & Preferential Components'
                        : 'Statutory & Possession Components'}
                    </div>
                    {COMPONENT_PRICING_FIELDS.filter((f) => f.group === groupKey).map((field) => {
                      const currentOv = activePricingProfile[field.key];
                      const modeVal: '' | CostComponentInclusionMode = currentOv?.mode || '';
                      return (
                        <div
                          key={field.key}
                          className="p-2 bg-white border border-slate-200 rounded-md space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-slate-800">
                              {field.label}
                            </span>
                            <select
                              aria-label={`${field.label} mode`}
                              value={modeVal}
                              onChange={(e) => {
                                const nextMode = e.target.value as '' | CostComponentInclusionMode;
                                updateActivePricingProfile((prev) => {
                                  const next = { ...prev };
                                  if (!nextMode) {
                                    delete next[field.key];
                                    return next;
                                  }
                                  if (nextMode === 'charge') {
                                    next[field.key] = {
                                      mode: 'charge',
                                      amount: prev[field.key]?.amount ?? 0,
                                      unit:
                                        prev[field.key]?.unit ??
                                        field.defaultUnit ??
                                        'fixed',
                                      ...(field.supportsThreshold
                                        ? { thresholdFloor: prev[field.key]?.thresholdFloor ?? 5 }
                                        : {}),
                                    };
                                  } else {
                                    next[field.key] = { mode: nextMode };
                                  }
                                  return next;
                                });
                              }}
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded bg-white text-slate-800"
                            >
                              <option value="">Project Default</option>
                              <option value="charge">Custom Charge</option>
                              <option value="included">Included (₹0)</option>
                              <option value="excluded">Not Included (₹0)</option>
                            </select>
                          </div>

                          {modeVal === 'charge' && (
                            <div className="grid grid-cols-12 gap-1.5">
                              <input
                                type="number"
                                min={0}
                                step={currentOv?.unit === 'percent_of_base' ? '0.1' : '1'}
                                aria-label={`${field.label} amount`}
                                value={currentOv?.amount ?? 0}
                                onChange={(e) => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  updateActivePricingProfile((prev) => ({
                                    ...prev,
                                    [field.key]: {
                                      ...(prev[field.key] || { mode: 'charge' }),
                                      mode: 'charge',
                                      amount: val,
                                    },
                                  }));
                                }}
                                placeholder="Amount"
                                className="col-span-5 h-7 px-2 text-[11px] font-mono-nums border border-slate-200 rounded"
                              />
                              <select
                                aria-label={`${field.label} unit`}
                                value={currentOv?.unit || field.defaultUnit || 'fixed'}
                                onChange={(e) => {
                                  const unitVal = e.target.value as CostComponentPricingUnit;
                                  updateActivePricingProfile((prev) => ({
                                    ...prev,
                                    [field.key]: {
                                      ...(prev[field.key] || { mode: 'charge' }),
                                      mode: 'charge',
                                      unit: unitVal,
                                    },
                                  }));
                                }}
                                className="col-span-4 h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white text-slate-800"
                              >
                                <option value="fixed">Fixed (₹)</option>
                                <option value="per_area">Per Sq.Ft.</option>
                                <option value="percent_of_base">% of Base</option>
                              </select>
                              {field.supportsThreshold && (
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  aria-label="Floor rise starts from floor"
                                  value={currentOv?.thresholdFloor ?? 5}
                                  onChange={(e) => {
                                    const thr = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                    updateActivePricingProfile((prev) => ({
                                      ...prev,
                                      floorRise: {
                                        ...(prev.floorRise || { mode: 'charge' }),
                                        mode: 'charge',
                                        thresholdFloor: thr,
                                      },
                                    }));
                                  }}
                                  placeholder="Flr ≥"
                                  title="Charge starts above floor"
                                  className="col-span-3 h-7 px-1.5 text-[11px] font-mono-nums border border-slate-200 rounded"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Payment / Seller Terms Note (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.UNIT_NOTES_MAX}
              value={form.notes}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="e.g. Landlord share flat accepting OTP and 50:50 within 45 days."
              className="w-full p-2.5 text-xs border border-slate-200 rounded-lg resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
          >
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving Unit to Firestore...
              </>
            ) : form.unitId ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Update Unit Inventory
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                Add Unit to Project Inventory
              </>
            )}
          </button>
        </form>

        {/* Right: Project Units Ledger */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-950">
                  {selectedProperty?.title} · Unit Inventory Ledger
                </h3>
                <p className="text-[11px] text-slate-500">
                  Showing {visibleUnits.length} {showMatrixRows ? 'matrix & custom' : 'saved Firestore'} units
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setShowMatrixRows(false)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    !showMatrixRows
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  Saved Units ({persistedUnits.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowMatrixRows(true)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    showMatrixRows
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  All Matrix ({inventory?.totalCount || 0})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search unit, owner, tower, BHK..."
                  className="w-full h-8 pl-8 pr-2.5 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <select
                aria-label="Filter ledger by seller type"
                value={filterSeller}
                onChange={(e) =>
                  setFilterSeller(e.target.value as 'all' | UnitSellerCategory)
                }
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700"
              >
                <option value="all">All Seller Types</option>
                {UNIT_SELLER_CATEGORIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter ledger by payment plan"
                value={filterPlan}
                onChange={(e) =>
                  setFilterPlan(e.target.value as 'all' | PaymentPlanOption)
                }
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700"
              >
                <option value="all">All Payment Plans</option>
                {PAYMENT_PLAN_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {selectedLedgerIds.length > 0 && (
              <div className="p-3 rounded-lg bg-teal-50/70 border border-teal-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-teal-950 font-mono-nums">
                    {selectedLedgerIds.length} unit(s) selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBatchDrawer((prev) => !prev)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      {showBatchDrawer ? 'Hide Batch Editor' : 'Assign Owner & Pricing Rules'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLedgerIds([]);
                        setShowBatchDrawer(false);
                      }}
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {showBatchDrawer && (
                  <div className="pt-2 border-t border-teal-200 space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                          Seller Category
                        </label>
                        <select
                          value={batchSellerType}
                          onChange={(e) =>
                            setBatchSellerType(e.target.value as UnitSellerCategory)
                          }
                          className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                        >
                          {UNIT_SELLER_CATEGORIES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                          Owner Name
                        </label>
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.OWNER_NAME_MAX}
                          value={batchOwnerName}
                          onChange={(e) => setBatchOwnerName(e.target.value)}
                          placeholder="e.g. Santosh"
                          className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                          Base Rate (₹/sft)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={batchBaseRate}
                          onChange={(e) => setBatchBaseRate(e.target.value)}
                          placeholder="e.g. 9000"
                          className="w-full h-8 px-2 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                          All-In Package (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={batchPackagePrice}
                          onChange={(e) => setBatchPackagePrice(e.target.value)}
                          placeholder="Optional total"
                          className="w-full h-8 px-2 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {COMPONENT_PRICING_FIELDS.map((field) => (
                        <div key={field.key}>
                          <label className="block text-[10px] text-slate-600 mb-0.5 truncate">
                            {field.label}
                          </label>
                          <select
                            value={batchRules[field.key] || ''}
                            onChange={(e) =>
                              setBatchRules((prev) => ({
                                ...prev,
                                [field.key]: e.target.value as '' | CostComponentInclusionMode,
                              }))
                            }
                            className="w-full h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white"
                          >
                            <option value="">Keep Existing</option>
                            <option value="charge">Charge</option>
                            <option value="included">Included (₹0)</option>
                            <option value="excluded">Not Included</option>
                          </select>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={applyingBatch}
                        onClick={() => void handleApplyBatchOwnerAndRules()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-md"
                      >
                        {applyingBatch ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Applying...
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Save to {selectedLedgerIds.length} Unit(s)
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
              Loading project inventory...
            </div>
          ) : visibleUnits.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-xs font-medium text-slate-700">
                {showMatrixRows
                  ? 'No units match the active filters.'
                  : 'No custom Investor, Landlord, Resale, or overridden units saved in Firestore yet.'}
              </p>
              {!showMatrixRows && (
                <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                  Use the form on the left to add Flats, Villas, or Plots with seller type and payment plans, or switch to &ldquo;All Matrix&rdquo; above to customize an existing slot.
                </p>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-2.5 pl-3 pr-1 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible units"
                        checked={
                          visibleUnits.slice(0, 120).length > 0 &&
                          visibleUnits
                            .slice(0, 120)
                            .every((u) => selectedLedgerIds.includes(u.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedLedgerIds(visibleUnits.slice(0, 120).map((u) => u.id));
                          } else {
                            setSelectedLedgerIds([]);
                          }
                        }}
                        className="rounded border-slate-300 text-teal-700"
                      />
                    </th>
                    <th className="py-2.5 px-3 font-medium">Unit &amp; Type</th>
                    <th className="py-2.5 px-3 font-medium">Seller &amp; Owner</th>
                    <th className="py-2.5 px-3 font-medium">Accepted Plans</th>
                    <th className="py-2.5 px-3 font-medium text-right">Price</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleUnits.slice(0, 120).map((unit) => (
                    <tr
                      key={unit.id}
                      className={`hover:bg-slate-50/70 ${
                        form.unitId === unit.id ? 'bg-teal-50/60' : ''
                      }`}
                    >
                      <td className="py-2.5 pl-3 pr-1">
                        <input
                          type="checkbox"
                          aria-label={`Select unit ${unit.unitNumber}`}
                          checked={selectedLedgerIds.includes(unit.id)}
                          onChange={() => toggleLedgerSelection(unit.id)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono-nums font-bold text-slate-950">
                          {unit.unitNumber}{' '}
                          <span className="font-sans font-medium text-slate-600">
                            · {unit.bhk}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {unit.unitCategory || selectedProperty?.propertyType} · {unit.blockName}
                          {unit.floorNumber > 0 ? ` · Floor ${unit.floorNumber}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {unit.sellerType || 'Builder Unit'}
                        </div>
                        {unit.ownerName && (
                          <div className="text-[11px] font-medium text-teal-800">
                            {unit.ownerName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[200px]">
                        <div className="truncate font-mono-nums text-[11px]">
                          {sanitizePaymentPlansList(unit.paymentPlans, ['Flexible']).join(' · ')}
                        </div>
                        {unit.notes && (
                          <div className="text-[10px] text-slate-400 truncate">
                            {unit.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                        {unit.priceFormatted}
                      </td>
                      <td className="py-2.5 px-3 capitalize font-medium text-slate-700 whitespace-nowrap">
                        {unit.status}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditUnit(unit)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          {unit.isPersisted && (
                            <button
                              type="button"
                              aria-label={`Delete custom unit ${unit.unitNumber}`}
                              disabled={deletingId === unit.id}
                              onClick={() => void handleDeleteUnit(unit)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 disabled:opacity-50"
                            >
                              {deletingId === unit.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
