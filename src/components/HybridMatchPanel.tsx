import React from 'react';
import { Building2, Loader2, X } from 'lucide-react';
import { HybridSearchResult, PropertyRecord } from '../types/property';

interface HybridMatchPanelProps {
  result: HybridSearchResult | null;
  matchedProperties: PropertyRecord[];
  loading: boolean;
  error: string | null;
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
  onClear,
  onRunSuggestedPrompt,
  compact = false,
}) => {
  if (!loading && !error && (!result || matchedProperties.length > 0)) {
    return null;
  }

  return (
    <div className="bg-slate-50/85 border-b border-slate-200 shrink-0">
      <div
        className={`${
          compact ? 'w-full px-4 sm:px-5 py-2.5' : 'max-w-[1440px] mx-auto px-6 py-3'
        }`}
      >
        {loading && (
          <div className="flex items-center justify-between gap-3 py-0.5">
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
          <div className="flex items-center justify-between gap-3 bg-white border border-red-200 rounded-lg px-3.5 py-2 text-xs text-red-700">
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

        {!loading && !error && result && matchedProperties.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {result.databaseNote ||
                  'No projects in the database matched every constraint in this query.'}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {onRunSuggestedPrompt && (
                <button
                  type="button"
                  onClick={() => onRunSuggestedPrompt(HYBRID_SEARCH_EXAMPLES[0])}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
                >
                  Try example query
                </button>
              )}
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                Clear
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
