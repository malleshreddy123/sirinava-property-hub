import React, { useEffect, useMemo, useState } from 'react';
import { BellPlus, CheckCircle2, X } from 'lucide-react';
import { PropertyRecord, SearchFilterState } from '../types/property';
import {
  doesPropertyMatchAlert,
  formatAlertCriteriaTokens,
  suggestPriceAlertName,
} from '../utils/priceAlerts';
import { normalizeSearchFilters } from '../utils/recentSearches';

interface PriceAlertModalProps {
  filters: SearchFilterState;
  properties: PropertyRecord[];
  onSave: (params: {
    name: string;
    targetMaxPrice: number | null;
    targetMaxRatePerSqFt: number | null;
    filters: SearchFilterState;
    knownMatchingIds: string[];
  }) => Promise<void> | void;
  onClose: () => void;
}

export const PriceAlertModal: React.FC<PriceAlertModalProps> = ({
  filters,
  properties,
  onSave,
  onClose,
}) => {
  const normalizedFilters = useMemo(
    () => normalizeSearchFilters(filters),
    [filters]
  );

  const [targetMaxPriceInput, setTargetMaxPriceInput] = useState<string>(() =>
    normalizedFilters.maxPrice !== null ? String(normalizedFilters.maxPrice) : ''
  );
  const [targetMaxRateInput, setTargetMaxRateInput] = useState<string>('');
  const [name, setName] = useState<string>(() =>
    suggestPriceAlertName(normalizedFilters, normalizedFilters.maxPrice, null)
  );
  const [hasCustomName, setHasCustomName] = useState(false);
  const [baselineOnlyNew, setBaselineOnlyNew] = useState(true);
  const [requestBrowserPush, setRequestBrowserPush] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedMaxPrice = useMemo(() => {
    const trimmed = targetMaxPriceInput.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }, [targetMaxPriceInput]);

  const parsedMaxRate = useMemo(() => {
    const trimmed = targetMaxRateInput.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }, [targetMaxRateInput]);

  useEffect(() => {
    if (!hasCustomName) {
      setName(
        suggestPriceAlertName(normalizedFilters, parsedMaxPrice, parsedMaxRate)
      );
    }
  }, [hasCustomName, normalizedFilters, parsedMaxPrice, parsedMaxRate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const previewFilters = useMemo<SearchFilterState>(
    () => ({
      ...normalizedFilters,
      maxPrice: parsedMaxPrice,
    }),
    [normalizedFilters, parsedMaxPrice]
  );

  const matchingProperties = useMemo(
    () =>
      properties.filter((prop) =>
        doesPropertyMatchAlert(prop, {
          filters: previewFilters,
          targetMaxPrice: parsedMaxPrice,
          targetMaxRatePerSqFt: parsedMaxRate,
        })
      ),
    [properties, previewFilters, parsedMaxPrice, parsedMaxRate]
  );

  const criteriaTokens = useMemo(
    () =>
      formatAlertCriteriaTokens({
        id: 'preview',
        name,
        active: true,
        targetMaxPrice: parsedMaxPrice,
        targetMaxRatePerSqFt: parsedMaxRate,
        filters: previewFilters,
        knownMatchingIds: [],
        createdAtMs: 0,
        updatedAtMs: 0,
      }),
    [name, parsedMaxPrice, parsedMaxRate, previewFilters]
  );

  const canPromptBrowserPush =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    window.Notification.permission === 'default';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Please enter a short name for this price alert.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      if (
        requestBrowserPush &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'default'
      ) {
        try {
          await window.Notification.requestPermission();
        } catch {
          // Continue saving even if browser permission prompt is dismissed
        }
      }

      await onSave({
        name: trimmedName.slice(0, 140),
        targetMaxPrice: parsedMaxPrice,
        targetMaxRatePerSqFt: parsedMaxRate,
        filters: previewFilters,
        knownMatchingIds: baselineOnlyNew
          ? matchingProperties.map((p) => p.id).slice(-100)
          : [],
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save price alert.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-price-alert-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BellPlus className="w-4 h-4 text-teal-700 shrink-0" />
            <h2
              id="create-price-alert-title"
              className="font-display text-base font-semibold text-slate-950 truncate"
            >
              Set Price Alert
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-5">
          {/* Criteria Summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">Monitored Criteria</span>
              <span className="font-mono-nums tabular-nums text-teal-800 font-medium">
                {matchingProperties.length}{' '}
                {matchingProperties.length === 1 ? 'match' : 'matches'} right now
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {criteriaTokens.join(' · ')}
            </p>
          </div>

          <div>
            <label
              htmlFor="price-alert-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Alert Name
            </label>
            <input
              id="price-alert-name"
              type="text"
              maxLength={140}
              value={name}
              onChange={(e) => {
                setHasCustomName(true);
                setName(e.target.value);
              }}
              placeholder="e.g. Whitefield 3 BHK under 2.5 Cr"
              className="w-full h-10 px-3.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="alert-max-price"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Max Price Ceiling (Base Units)
              </label>
              <input
                id="alert-max-price"
                type="number"
                min={0}
                step={500000}
                value={targetMaxPriceInput}
                onChange={(e) => setTargetMaxPriceInput(e.target.value)}
                placeholder="No upper limit"
                className="w-full h-10 px-3.5 text-sm font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label
                htmlFor="alert-max-rate"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Max Rate / sq.ft. (Optional)
              </label>
              <input
                id="alert-max-rate"
                type="number"
                min={0}
                step={250}
                value={targetMaxRateInput}
                onChange={(e) => setTargetMaxRateInput(e.target.value)}
                placeholder="e.g. 12000"
                className="w-full h-10 px-3.5 text-sm font-mono-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700">
              <input
                type="checkbox"
                checked={baselineOnlyNew}
                onChange={(e) => setBaselineOnlyNew(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              <span>
                Only notify me for newly published properties or future price drops into this range
              </span>
            </label>

            {canPromptBrowserPush && (
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={requestBrowserPush}
                  onChange={(e) => setRequestBrowserPush(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                <span>
                  Also send desktop browser notifications when a new match arrives
                </span>
              </label>
            )}
          </div>

          {errorMsg && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving ? 'Saving Alert...' : 'Create Price Alert'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
