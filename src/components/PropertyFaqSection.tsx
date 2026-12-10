import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle, Search } from 'lucide-react';
import { PropertyRecord, PropertyUnitItem } from '../types/property';
import { resolvePropertyFaqs } from '../utils/propertyFaqs';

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

        {answeredFaqs.length > 8 && (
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

      {filteredFaqs.length === 0 ? (
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
          No FAQs match &ldquo;{searchQuery}&rdquo;. Try clearing your search filter.
        </div>
      ) : (
        <div className="space-y-2">
          {filteredFaqs.map((faq) => {
            const isOpen = Boolean(openIds[faq.id]);
            return (
              <div
                key={faq.id}
                className={`rounded-lg border transition-colors overflow-hidden ${
                  isOpen
                    ? 'border-slate-300 bg-white'
                    : 'border-slate-200 bg-slate-50/80 hover:bg-slate-100/70'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleItem(faq.id)}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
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
                  <div className="px-4 py-3.5 bg-white text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
