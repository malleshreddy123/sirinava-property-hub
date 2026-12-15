import React, { useEffect, useState } from 'react';
import { ArrowRight, Database, Loader2, Sparkles, X } from 'lucide-react';

export const IDEAL_HOME_PROMPT_EXAMPLES = [
  'I need a 3 BHK under ₹1.5 crore within 30 minutes of Financial District, with good schools nearby.',
  '3 BHK East facing Landlord Unit under ₹1.8 Cr with OTP plan',
  'Ready to move Villa with home theater and clubhouse',
  'Open Plots 300+ Sq.Yds on 60ft road',
] as const;

interface IdealHomeAiSearchCardProps {
  initialQuery?: string;
  loading?: boolean;
  onSearch: (query: string) => void;
  onOpenAskAi?: (query?: string) => void;
  onClose?: () => void;
  compact?: boolean;
}

export const IdealHomeAiSearchCard: React.FC<IdealHomeAiSearchCardProps> = ({
  initialQuery = '',
  loading = false,
  onSearch,
  onOpenAskAi,
  onClose,
  compact = false,
}) => {
  const [promptText, setPromptText] = useState(initialQuery);

  useEffect(() => {
    setPromptText(initialQuery);
  }, [initialQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promptText.trim();
    if (!cleaned || loading) return;
    onSearch(cleaned);
  };

  return (
    <div
      className={`bg-white border border-slate-200 rounded-2xl shadow-xs ${
        compact ? 'p-4 space-y-3' : 'p-5 sm:p-6 space-y-3.5'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
            <h3 className="font-display text-base sm:text-lg font-bold text-slate-950 tracking-tight">
              Find your ideal home
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>Describe your requirements in plain English</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-teal-800 font-medium">
              <Database className="w-3 h-3 shrink-0" aria-hidden="true" />
              Retrieves strictly from live verified database
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenAskAi && (
            <button
              type="button"
              onClick={() => onOpenAskAi(promptText.trim())}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-700" />
              <span>Ask AI Chat</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Home Finder"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="relative">
          <textarea
            rows={compact ? 2 : 3}
            value={promptText}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            onChange={(e) => setPromptText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const cleaned = promptText.trim();
                if (cleaned && !loading) onSearch(cleaned);
              }
            }}
            placeholder="I need a 3 BHK under ₹1.5 crore within 30 minutes of Financial District, with good schools nearby."
            aria-label="Describe your ideal home requirements in plain English"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-teal-700 focus:outline-none px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 resize-none leading-relaxed transition-colors"
          />
          {promptText && (
            <button
              type="button"
              onClick={() => setPromptText('')}
              aria-label="Clear prompt text"
              className="absolute right-2.5 top-2.5 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={loading || !promptText.trim()}
          className="w-full h-11 px-5 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Searching Database for Verified Matches...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-teal-400 shrink-0" />
              <span>Search Matching Properties in Database</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </>
          )}
        </button>
      </form>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5">
        <p className="text-[11px] text-slate-500">
          Search by budget, lifestyle, commute, location and possession timeline.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
        <span className="text-[11px] font-medium text-slate-500 mr-1">
          Try example:
        </span>
        {IDEAL_HOME_PROMPT_EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            disabled={loading}
            onClick={() => {
              setPromptText(example);
              onSearch(example);
            }}
            className="text-left px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-600 text-[11px] text-slate-700 hover:text-teal-900 transition-colors disabled:opacity-50"
          >
            {example}
          </button>
        ))}
      </div>
    </div>
  );
};
