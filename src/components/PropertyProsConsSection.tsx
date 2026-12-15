import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ThumbsDown, ThumbsUp } from 'lucide-react';
import { PropertyRecord } from '../types/property';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';

interface PropertyProsConsSectionProps {
  property: PropertyRecord;
}

export const PropertyProsConsSection: React.FC<PropertyProsConsSectionProps> = ({
  property,
}) => {
  const [prosOpen, setProsOpen] = useState(true);
  const [consOpen, setConsOpen] = useState(true);

  const pros = (property.pros || []).map((item) => item.trim()).filter(Boolean);
  const cons = (property.cons || []).map((item) => item.trim()).filter(Boolean);

  return (
    <section
      aria-label={`${property.title} Pros and Cons`}
      className="pt-4 border-t border-slate-100 space-y-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-semibold text-slate-950">
          {property.title} Pros &amp; Cons
        </h3>
        <span className="text-[11px] text-slate-500">
          Curated advisor assessment
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Pros Column */}
        <div className="rounded-xl border border-emerald-200/80 bg-white overflow-hidden">
          <button
            type="button"
            aria-expanded={prosOpen}
            onClick={() => setProsOpen((prev) => !prev)}
            className="w-full px-4 py-3 bg-emerald-50/90 hover:bg-emerald-100/70 transition-colors flex items-center justify-between gap-3 text-left border-b border-emerald-200/70"
          >
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-950">
              <ThumbsUp className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>Pros</span>
              {pros.length > 0 && (
                <span className="font-mono-nums text-xs font-medium text-emerald-800/80">
                  ({pros.length})
                </span>
              )}
            </span>
            {prosOpen ? (
              <ChevronUp className="w-4 h-4 text-emerald-800 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-emerald-800 shrink-0" />
            )}
          </button>

          {prosOpen && (
            <div className="p-4">
              {pros.length > 0 ? (
                <ol
                  onWheel={handleScrollChaining}
                  className={`space-y-2.5 text-sm text-slate-700 leading-relaxed max-h-72 overscroll-auto ${SUB_SCROLLER_CLASS}`}
                >
                  {pros.map((item, idx) => (
                    <li key={`pro-${idx}`} className="flex items-start gap-2.5">
                      <span className="font-mono-nums text-xs font-semibold text-emerald-800 pt-0.5 shrink-0">
                        {idx + 1}.
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Project pros are being reviewed by our advisory team and will be published shortly.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Cons Column */}
        <div className="rounded-xl border border-rose-200/80 bg-white overflow-hidden">
          <button
            type="button"
            aria-expanded={consOpen}
            onClick={() => setConsOpen((prev) => !prev)}
            className="w-full px-4 py-3 bg-rose-50/90 hover:bg-rose-100/70 transition-colors flex items-center justify-between gap-3 text-left border-b border-rose-200/70"
          >
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-rose-950">
              <ThumbsDown className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
              <span>Cons</span>
              {cons.length > 0 && (
                <span className="font-mono-nums text-xs font-medium text-rose-800/80">
                  ({cons.length})
                </span>
              )}
            </span>
            {consOpen ? (
              <ChevronUp className="w-4 h-4 text-rose-800 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-rose-800 shrink-0" />
            )}
          </button>

          {consOpen && (
            <div className="p-4">
              {cons.length > 0 ? (
                <ol
                  onWheel={handleScrollChaining}
                  className={`space-y-2.5 text-sm text-slate-700 leading-relaxed max-h-72 overscroll-auto ${SUB_SCROLLER_CLASS}`}
                >
                  {cons.map((item, idx) => (
                    <li key={`con-${idx}`} className="flex items-start gap-2.5">
                      <span className="font-mono-nums text-xs font-semibold text-rose-800 pt-0.5 shrink-0">
                        {idx + 1}.
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Considerations and trade-offs are being reviewed by our advisory team and will be published shortly.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
