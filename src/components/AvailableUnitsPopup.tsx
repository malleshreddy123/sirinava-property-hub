import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search, Tag, X } from 'lucide-react';
import {
  PropertyUnitItem,
  sanitizePaymentPlansList,
  TowerSpec,
  UNIT_SELLER_CATEGORIES,
  UnitSellerCategory,
} from '../types/property';
import { formatCurrencyExact } from '../utils/costSheetGenerator';

interface AvailableUnitsPopupProps {
  isOpen: boolean;
  onClose: () => void;
  propertyTitle: string;
  currency: string;
  sellerCategory: 'all' | UnitSellerCategory;
  onChangeSellerCategory: (cat: 'all' | UnitSellerCategory) => void;
  units: PropertyUnitItem[];
  towers?: TowerSpec[];
  selectedUnitId?: string;
  onSelectUnit: (unit: PropertyUnitItem) => void;
  allowCategoriseExisting?: boolean;
  onAssignUnitCategory?: (
    unit: PropertyUnitItem,
    category: UnitSellerCategory
  ) => Promise<void> | void;
  assigningUnitId?: string | null;
}

export const AvailableUnitsPopup: React.FC<AvailableUnitsPopupProps> = ({
  isOpen,
  onClose,
  propertyTitle,
  currency,
  sellerCategory,
  onChangeSellerCategory,
  units,
  towers = [],
  selectedUnitId,
  onSelectUnit,
  allowCategoriseExisting = false,
  onAssignUnitCategory,
  assigningUnitId = null,
}) => {
  const [towerFilter, setTowerFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [includeUnavailable, setIncludeUnavailable] = useState<boolean>(false);
  const [unitToTagId, setUnitToTagId] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setTowerFilter('all');
    setSearchQuery('');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | UnitSellerCategory, number> = {
      all: 0,
      'Builder Unit': 0,
      'Investor Unit': 0,
      'Landlord Unit': 0,
      Resale: 0,
    };
    for (const u of units) {
      if (u.status !== 'available') continue;
      const seller = u.sellerType || 'Builder Unit';
      counts.all += 1;
      counts[seller] += 1;
    }
    return counts;
  }, [units]);

  const towerOptions = useMemo(
    () => Array.from(new Set(units.map((u) => u.blockName).filter(Boolean))),
    [units]
  );

  const towerPhaseByBlock = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of towers) {
      if (t.name && t.phaseName) {
        map.set(t.name.trim().toLowerCase(), t.phaseName.trim());
      }
    }
    return map;
  }, [towers]);

  const filteredUnits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return units.filter((u) => {
      if (!includeUnavailable && u.status !== 'available') return false;
      const seller = u.sellerType || 'Builder Unit';
      if (sellerCategory !== 'all' && seller !== sellerCategory) return false;
      if (towerFilter !== 'all' && u.blockName !== towerFilter) return false;
      if (q) {
        const phase = towerPhaseByBlock.get((u.blockName || '').trim().toLowerCase()) || '';
        const hay = `${u.unitNumber} ${u.blockName} ${phase} ${u.bhk} ${u.configLabel} ${u.facing} ${u.ownerName || ''} ${u.notes || ''} ${seller}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [units, includeUnavailable, sellerCategory, towerFilter, searchQuery, towerPhaseByBlock]);

  const candidateUnitsToTag = useMemo(() => {
    if (sellerCategory === 'all') return [];
    return units
      .filter(
        (u) =>
          u.status === 'available' &&
          (u.sellerType || 'Builder Unit') !== sellerCategory
      )
      .slice(0, 80);
  }, [units, sellerCategory]);

  useEffect(() => {
    if (
      candidateUnitsToTag.length > 0 &&
      !candidateUnitsToTag.some((u) => u.id === unitToTagId)
    ) {
      setUnitToTagId(candidateUnitsToTag[0].id);
    }
  }, [candidateUnitsToTag, unitToTagId]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Available Units Selector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold text-slate-950">
              {sellerCategory === 'all'
                ? 'Available Inventory Units'
                : `Available ${sellerCategory}s`}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {propertyTitle} · {filteredUnits.length} matching unit
              {filteredUnits.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close available units popup"
            className="p-1.5 text-slate-500 hover:text-slate-950 rounded-lg hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter Tabs + Search Row */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(
              [
                ['all', `All Units (${categoryCounts.all})`],
                ...UNIT_SELLER_CATEGORIES.map((cat) => [
                  cat,
                  `${cat} (${categoryCounts[cat]})`,
                ]),
              ] as Array<['all' | UnitSellerCategory, string]>
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                onClick={() => onChangeSellerCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sellerCategory === cat
                    ? 'bg-white text-slate-950 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by unit number, owner, BHK, facing, or notes..."
                className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <select
              value={towerFilter}
              onChange={(e) => setTowerFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
            >
              <option value="all">All Towers ({towerOptions.length})</option>
              {towerOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={includeUnavailable}
                onChange={(e) => setIncludeUnavailable(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              Show Reserved / Sold
            </label>
          </div>
        </div>

        {/* Units Grid */}
        <div className="p-5 overflow-y-auto flex-1">
          {filteredUnits.length === 0 ? (
            <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60 space-y-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  No{' '}
                  {sellerCategory === 'all'
                    ? 'matching'
                    : sellerCategory}{' '}
                  units available right now
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  {sellerCategory === 'all'
                    ? 'Try clearing your search or tower filter to view inventory.'
                    : `No units in ${propertyTitle} are currently tagged as ${sellerCategory}.`}
                </p>
              </div>

              {allowCategoriseExisting &&
                sellerCategory !== 'all' &&
                onAssignUnitCategory &&
                candidateUnitsToTag.length > 0 && (
                  <div className="max-w-lg mx-auto p-3.5 bg-white border border-slate-200 rounded-lg text-left space-y-2.5">
                    <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-teal-700" />
                      Categorise an Existing Unit as {sellerCategory}
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={unitToTagId}
                        onChange={(e) => setUnitToTagId(e.target.value)}
                        className="flex-1 h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                      >
                        {candidateUnitsToTag.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.unitNumber} · {u.blockName} · {u.bhk} (Currently{' '}
                            {u.sellerType || 'Builder Unit'})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!unitToTagId || assigningUnitId !== null}
                        onClick={() => {
                          const target = candidateUnitsToTag.find(
                            (u) => u.id === unitToTagId
                          );
                          if (target) {
                            void onAssignUnitCategory(target, sellerCategory);
                          }
                        }}
                        className="px-3.5 h-9 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {assigningUnitId
                          ? 'Assigning...'
                          : `Assign & Load Sheet`}
                      </button>
                    </div>
                  </div>
                )}

              {sellerCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => onChangeSellerCategory('all')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  View All Available Units ({categoryCounts.all})
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredUnits.slice(0, 120).map((unit) => {
                const isSelected = unit.id === selectedUnitId;
                const seller = unit.sellerType || 'Builder Unit';
                const plans = sanitizePaymentPlansList(unit.paymentPlans, [
                  'Flexible',
                ]);
                const areaDisplay = unit.plotSizeSqYards
                  ? `${unit.plotSizeSqYards.toLocaleString('en-IN')} Sq.Yds`
                  : `${unit.areaSqFt.toLocaleString('en-IN')} SFT`;
                const phaseName = towerPhaseByBlock.get(
                  (unit.blockName || '').trim().toLowerCase()
                );

                return (
                  <button
                    key={unit.id}
                    type="button"
                    onClick={() => {
                      onSelectUnit(unit);
                      onClose();
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700'
                        : 'border-slate-200 bg-white hover:border-teal-600 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono-nums text-sm font-bold text-slate-950">
                              {unit.unitNumber}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {phaseName ? `${phaseName} · ` : ''}
                            {unit.blockName}
                            {unit.floorNumber > 0
                              ? ` · Floor ${unit.floorNumber}`
                              : ''}
                          </p>
                        </div>

                        <span className="font-mono-nums text-xs font-bold text-teal-800 whitespace-nowrap shrink-0">
                          {unit.price > 0
                            ? formatCurrencyExact(unit.price, currency)
                            : unit.priceFormatted || 'On Request'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 font-medium">
                        {unit.bhk} · {areaDisplay} · {unit.facing}
                        {unit.isCornerUnit ? ' · Corner' : ''}
                      </div>

                      <div className="text-[11px] text-slate-500 truncate">
                        <span>{seller}</span>
                        {unit.ownerName && (
                          <span className="text-slate-700 font-medium">
                            {' '}
                            · {unit.ownerName}
                          </span>
                        )}
                        <span aria-hidden="true"> · </span>
                        <span
                          className={
                            unit.status === 'available'
                              ? 'text-emerald-700 font-medium'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {unit.status === 'available'
                            ? 'Available'
                            : unit.status === 'reserved'
                              ? 'Reserved'
                              : 'Sold'}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 truncate">
                        Plans: {plans.join(', ')}
                      </span>
                      <span className="font-semibold text-teal-800 whitespace-nowrap shrink-0">
                        Select
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
