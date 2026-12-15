import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle, Search } from 'lucide-react';
import { PropertyRecord, PropertyUnitItem } from '../types/property';
import { resolvePropertyFaqs } from '../utils/propertyFaqs';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';

interface PropertyFaqSectionProps {
  property: PropertyRecord;
  persistedUnits?: Partial<PropertyUnitItem>[];
}

export const PropertyFaqSection: React.FC<PropertyFaqSectionProps> = ({
  property,
  persistedUnits = [],
}) => {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');

  const answeredFaqs = useMemo(
    () =>
      resolvePropertyFaqs(property, persistedUnits).filter(
        (faq) => faq.isAnswered && faq.answer.trim().length > 0
      ),
    [property, persistedUnits]
  );

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return answeredFaqs;
    return answeredFaqs.filter(
      (f) =>
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q)
    );
  }, [answeredFaqs, searchQuery]);

  if (answeredFaqs.length === 0) return null;

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const allExpanded =
    filteredFaqs.length > 0 && filteredFaqs.every((f) => openIds[f.id]);

  const toggleAll = () => {
    if (allExpanded) {
      setOpenIds({});
    } else {
      const next: Record<string, boolean> = {};
      filteredFaqs.forEach((f) => {
        next[f.id] = true;
      });
      setOpenIds(next);
    }
  };

  return (
    <section
      aria-label="Frequently Asked Questions"
      className="pt-4 border-t border-slate-100 space-y-3.5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
            <span>Frequently Asked Questions</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 font-mono-nums">
            {answeredFaqs.length} questions answered for {property.title}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {filteredFaqs.length > 3 && (
            <button
              type="button"
              onClick={toggleAll}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 transition-colors whitespace-nowrap cursor-pointer"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}

          {answeredFaqs.length > 6 && (
            <div className="relative w-full sm:w-64">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search FAQs..."
                aria-label="Search frequently asked questions"
                className="w-full h-8 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>
          )}
        </div>
      </div>

      {filteredFaqs.length === 0 ? (
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
          No FAQs match &ldquo;{searchQuery}&rdquo;. Try clearing your search filter.
        </div>
      ) : (
        <div className="space-y-2">
          {/* Scrollable list container when content exceeds max-height */}
          <div
            onWheel={handleScrollChaining}
            className={`space-y-2 max-h-[440px] sm:max-h-[480px] overscroll-auto ${SUB_SCROLLER_CLASS}`}
          >
            {filteredFaqs.map((faq) => {
              const isOpen = Boolean(openIds[faq.id]);
              return (
                <div
                  key={faq.id}
                  className={`rounded-lg border transition-colors overflow-hidden ${
                    isOpen
                      ? 'border-slate-300 bg-white shadow-2xs'
                      : 'border-slate-200 bg-slate-50/80 hover:bg-slate-100/70'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleItem(faq.id)}
                    className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isOpen ? 'bg-slate-100/80 border-b border-slate-200' : ''
                    }`}
                  >
                    <span className="text-sm font-medium text-slate-900 leading-snug">
                      {faq.question}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-600 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>

                  {isOpen && (
                    <div
                      onWheel={handleScrollChaining}
                      className="px-4 py-3.5 bg-white text-sm text-slate-700 leading-relaxed whitespace-pre-line max-h-60 overflow-y-auto pr-2 [scrollbar-width:thin] border-t border-slate-100 overscroll-auto"
                    >
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {filteredFaqs.length > 6 && (
            <p className="text-[11px] text-slate-500 text-center pt-0.5">
              Showing {filteredFaqs.length} questions · Scroll to view all
            </p>
          )}
        </div>
      )}
    </section>
  );
};
