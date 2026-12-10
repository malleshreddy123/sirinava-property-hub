import React from 'react';
import {
  ArrowUpRight,
  Building2,
  ChevronRight,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  HybridMatchedUnit,
  HybridSearchResult,
  PropertyRecord,
} from '../types/property';
import { getSanitizedPropertyMetrics } from '../utils/propertyMetrics';

interface HybridMatchPanelProps {
  result: HybridSearchResult | null;
  matchedProperties: PropertyRecord[];
  loading: boolean;
  error: string | null;
  onSelectProjectForUnits: (property: PropertyRecord) => void;
  onInspectProject: (property: PropertyRecord) => void;
  onSelectMatchedUnit: (match: HybridMatchedUnit) => void;
  onClear: () => void;
  onRunSuggestedPrompt?: (prompt: string) => void;
  compact?: boolean;
}

export const HYBRID_SEARCH_EXAMPLES = [
  'I need a 3 BHK under ₹1.5 crore within 30 minutes of Financial District, with good schools nearby.',
  '3 BHK East facing Landlord Unit under ₹1.8 Cr with OTP plan',
  'Ready to move Villa with home theater and clubhouse',
  'Open Plots 300+ Sq.Yds on 60ft road',
] as const;

export const HybridMatchPanel: React.FC<HybridMatchPanelProps> = ({
  result,
  matchedProperties,
  loading,
  error,
  onSelectProjectForUnits,
  onInspectProject,
  onSelectMatchedUnit,
  onClear,
  onRunSuggestedPrompt,
  compact = false,
}) => {
  if (!loading && !error && !result) {
    return null;
  }

  const selectedProject =
    result && result.selectedProjectId
      ? matchedProperties.find((p) => p.id === result.selectedProjectId) || null
      : null;

  const isLoadingSelectedUnits = Boolean(
    result &&
      result.selectedProjectId &&
      result.loadingProjectUnitsId === result.selectedProjectId
  );

  const selectedLoadedUnits: HybridMatchedUnit[] =
    result && result.selectedProjectId
      ? result.loadedUnitsByPropertyId[result.selectedProjectId] || []
      : [];

  const hasLoadedSelectedUnits = Boolean(
    result &&
      result.selectedProjectId &&
      Object.prototype.hasOwnProperty.call(
        result.loadedUnitsByPropertyId,
        result.selectedProjectId
      )
  );

  return (
    <div
      className={`bg-slate-50/85 border-b border-slate-200 shrink-0 ${
        compact ? 'max-h-[38vh] overflow-y-auto' : ''
      }`}
    >
      <div
        className={`${
          compact ? 'w-full px-4 sm:px-5 py-3' : 'max-w-[1440px] mx-auto px-6 py-3.5'
        } space-y-3`}
      >
        {loading && (
          <div className="flex items-center justify-between gap-3 py-1">
            <div className="flex items-center gap-2.5 text-xs text-slate-700">
              <Loader2 className="w-4 h-4 text-teal-700 animate-spin shrink-0" />
              <span className="font-medium">
                Searching project database for matching properties...
              </span>
            </div>
            <button
              type="button"
              onClick={onClear}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {!loading && error && (
          <div className="flex items-center justify-between gap-3 bg-white border border-red-200 rounded-lg px-3.5 py-2.5 text-xs text-red-700">
            <span>{error}</span>
            <button
              type="button"
              onClick={onClear}
              aria-label="Dismiss search error"
              className="p-1 text-red-500 hover:text-red-800 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!loading && !error && result && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-900">
                  <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span className="font-semibold">
                    {result.parsed.interpretation}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                  <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                    <SlidersHorizontal className="w-3 h-3 text-teal-700" aria-hidden="true" />
                    {matchedProperties.length}{' '}
                    {matchedProperties.length === 1 ? 'matching project' : 'matching projects'}
                  </span>
                  {selectedProject && hasLoadedSelectedUnits && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-700 font-medium">
                        {selectedLoadedUnits.length}{' '}
                        {selectedLoadedUnits.length === 1 ? 'matching unit' : 'matching units'} in{' '}
                        {selectedProject.title}
                      </span>
                    </>
                  )}
                  {result.parsed.summaryTokens.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-teal-800 font-medium">
                        {result.parsed.summaryTokens.join(' · ')}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onClear}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Clear AI Search
              </button>
            </div>

            {matchedProperties.length > 0 ? (
              <div className="space-y-2.5">
                {/* Step 1: Fast Matched Projects Strip */}
                <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
                  {matchedProperties.slice(0, 12).map((prop) => {
                    const isSelected = result.selectedProjectId === prop.id;
                    const isLoadingThis = result.loadingProjectUnitsId === prop.id;
                    const loadedUnits = result.loadedUnitsByPropertyId[prop.id];
                    const hasLoaded = Boolean(loadedUnits);
                    const estConfigs = result.matchedUnitCountsByPropertyId[prop.id] || 0;
                    const reason = result.propertyReasonsById[prop.id];

                    return (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() => onSelectProjectForUnits(prop)}
                        className={`group text-left min-w-[245px] max-w-[280px] shrink-0 rounded-lg px-3.5 py-2.5 border transition-colors flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                          isSelected
                            ? 'bg-teal-50/75 border-teal-700 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-teal-700'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-950 truncate">
                              {prop.title}
                            </p>
                            <span className="text-xs font-bold text-teal-800 tabular-nums whitespace-nowrap shrink-0">
                              {getSanitizedPropertyMetrics(prop).priceDisplay}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {prop.locality}, {prop.city} · {prop.propertyType}
                          </p>
                          {reason && (
                            <p className="text-[11px] text-slate-600 truncate">
                              {reason}
                            </p>
                          )}
                        </div>

                        <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-600 tabular-nums truncate">
                            {hasLoaded
                              ? `${loadedUnits.length} matching ${
                                  loadedUnits.length === 1 ? 'unit' : 'units'
                                }`
                              : estConfigs > 0
                                ? `${estConfigs} matching ${
                                    estConfigs === 1 ? 'config' : 'configs'
                                  }`
                                : prop.possessionStatus}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-teal-700 group-hover:text-teal-900 whitespace-nowrap shrink-0">
                            {isLoadingThis ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Loading...
                              </>
                            ) : isSelected ? (
                              <>
                                Units Loaded
                                <ChevronRight className="w-3 h-3" />
                              </>
                            ) : (
                              <>
                                Load Units
                                <ChevronRight className="w-3 h-3" />
                              </>
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Step 2: Matching Units for Selected Project Only */}
                {selectedProject && (
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        Matching Units in {selectedProject.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectProject(selectedProject)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                      >
                        Open Project Details
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isLoadingSelectedUnits ? (
                      <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-600">
                        <Loader2 className="w-3.5 h-3.5 text-teal-700 animate-spin shrink-0" />
                        <span>
                          Loading matching units for {selectedProject.title}...
                        </span>
                      </div>
                    ) : hasLoadedSelectedUnits && selectedLoadedUnits.length > 0 ? (
                      <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
                        {selectedLoadedUnits.slice(0, 12).map((match) => {
                          const unitKey = `${match.property.id}-${match.unit.id}`;
                          const metaBits = [
                            match.unit.bhk || match.unit.configLabel,
                            match.unit.areaSqFt > 0
                              ? `${match.unit.areaSqFt.toLocaleString()} sq.ft.`
                              : '',
                            match.unit.facing ? `${match.unit.facing} Facing` : '',
                            match.unit.floorNumber > 0
                              ? `Floor ${match.unit.floorNumber}`
                              : match.property.propertyType === 'Villa' ||
                                  match.property.propertyType === 'Plot'
                                ? ''
                                : 'Ground Floor',
                          ].filter(Boolean);

                          const commercialBits = [
                            match.unit.sellerType || 'Builder Unit',
                            match.unit.paymentPlans && match.unit.paymentPlans.length > 0
                              ? match.unit.paymentPlans.join(', ')
                              : '',
                            match.unit.status === 'reserved' ? 'Reserved' : 'Available',
                          ].filter(Boolean);

                          return (
                            <button
                              key={unitKey}
                              type="button"
                              onClick={() => onSelectMatchedUnit(match)}
                              className="group text-left min-w-[250px] max-w-[285px] shrink-0 bg-white border border-slate-200 hover:border-teal-700 rounded-lg px-3.5 py-2.5 transition-colors flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                            >
                              <div className="space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-950 truncate">
                                      {match.unit.unitNumber} · {match.unit.blockName}
                                    </p>
                                    <p className="text-[11px] text-slate-500 truncate">
                                      {match.matchReasons.join(' · ') || match.property.title}
                                    </p>
                                  </div>
                                  <span className="text-xs font-bold text-teal-800 tabular-nums whitespace-nowrap shrink-0">
                                    {match.unit.priceFormatted ||
                                      getSanitizedPropertyMetrics(match.property).priceDisplay}
                                  </span>
                                </div>

                                <p className="text-[11px] text-slate-600 truncate tabular-nums">
                                  {metaBits.join(' · ')}
                                </p>
                              </div>

                              <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                <span className="text-[11px] font-medium text-slate-700 truncate">
                                  {commercialBits.join(' · ')}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 group-hover:text-teal-900 whitespace-nowrap shrink-0">
                                  Inspect
                                  <ArrowUpRight className="w-3 h-3" />
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : hasLoadedSelectedUnits ? (
                      <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>
                          No individual units in {selectedProject.title} matched every unit-level filter.
                        </span>
                        <button
                          type="button"
                          onClick={() => onInspectProject(selectedProject)}
                          className="text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                        >
                          View All Units in {selectedProject.title}
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {result.databaseNote ||
                      'No projects in the database matched every constraint in this query.'}
                  </span>
                </div>
                {onRunSuggestedPrompt && (
                  <button
                    type="button"
                    onClick={() => onRunSuggestedPrompt(HYBRID_SEARCH_EXAMPLES[0])}
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                  >
                    Try example query
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
