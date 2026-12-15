import React, { useState } from 'react';
import { Layers } from 'lucide-react';
import { PropertySpecificationItem } from '../types/property';
import { sanitizeSpecificationsList } from '../utils/amenitiesAndSpecs';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';

interface PropertySpecificationsPanelProps {
  specifications?: PropertySpecificationItem[];
  collapsedLimit?: number;
}

export const PropertySpecificationsPanel: React.FC<PropertySpecificationsPanelProps> = ({
  specifications,
  collapsedLimit = 7,
}) => {
  const [expanded, setExpanded] = useState(false);

  const items = sanitizeSpecificationsList(specifications) || [];
  if (items.length === 0) return null;

  const hasOverflow = items.length > collapsedLimit;
  const visibleItems = hasOverflow && !expanded ? items.slice(0, collapsedLimit) : items;

  return (
    <aside
      aria-label="Project Specifications"
      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
            <Layers className="w-4 h-4 text-teal-700 shrink-0" />
            Specifications
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Structural, finishing, electrical &amp; MEP build standards
          </p>
        </div>
        <span className="font-mono-nums text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-2 py-0.5 whitespace-nowrap shrink-0">
          {items.length} {items.length === 1 ? 'section' : 'sections'}
        </span>
      </div>

      <dl
        onWheel={handleScrollChaining}
        className={`divide-y divide-slate-200/75 max-h-[380px] sm:max-h-[440px] overscroll-auto ${SUB_SCROLLER_CLASS}`}
      >
        {visibleItems.map((spec, idx) => (
          <div key={`${spec.category}-${idx}`} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
            <dt className="text-xs font-semibold text-[#0F2942]">{spec.category}</dt>
            <dd className="text-xs text-slate-600 leading-relaxed">{spec.details}</dd>
          </div>
        ))}
      </dl>

      {hasOverflow && (
        <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex-1 py-2 px-3 text-xs font-semibold text-teal-800 bg-white border border-slate-200 hover:border-teal-700 rounded-lg transition-colors text-center"
          >
            {expanded
              ? 'Show Fewer Specifications'
              : `View All ${items.length} Specifications (+${items.length - collapsedLimit} more)`}
          </button>
        </div>
      )}
    </aside>
  );
};
