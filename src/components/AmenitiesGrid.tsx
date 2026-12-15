import React, { useMemo, useState } from 'react';
import { AmenityCategoryKey, CategorizedAmenities } from '../types/property';
import { resolveCategorizedAmenities } from '../utils/amenitiesAndSpecs';
import { handleScrollChaining, SUB_SCROLLER_CLASS } from '../utils/scrollChaining';
import { AmenityIcon } from './AmenityIcon';

interface AmenitiesGridProps {
  amenities: string[];
  categorizedAmenities?: CategorizedAmenities;
  collapsedLimit?: number;
  compactColumns?: boolean;
}

export const AmenitiesGrid: React.FC<AmenitiesGridProps> = ({
  amenities,
  categorizedAmenities,
  collapsedLimit = 18,
  compactColumns = false,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'all' | AmenityCategoryKey>('all');
  const [expanded, setExpanded] = useState(false);

  const categoryGroups = useMemo(
    () =>
      resolveCategorizedAmenities({
        amenities,
        categorizedAmenities,
      }),
    [amenities, categorizedAmenities]
  );

  const totalCount = useMemo(
    () => categoryGroups.reduce((sum, group) => sum + group.items.length, 0),
    [categoryGroups]
  );

  if (totalCount === 0) return null;

  const activeGroups =
    selectedCategory === 'all'
      ? categoryGroups
      : categoryGroups.filter((g) => g.meta.key === selectedCategory);

  const gridColsClass = compactColumns
    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
    : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5';

  // Build visible slices across active groups if "all" view is collapsed
  const shouldCollapse = selectedCategory === 'all' && !expanded && totalCount > collapsedLimit + 2;
  let remainingBudget = shouldCollapse ? collapsedLimit : Number.POSITIVE_INFINITY;

  const renderedGroups = activeGroups
    .map((group) => {
      if (remainingBudget <= 0) return null;
      const items = group.items.slice(0, remainingBudget);
      remainingBudget -= items.length;
      return {
        meta: group.meta,
        totalInCategory: group.items.length,
        items,
      };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null && g.items.length > 0);

  const hiddenCount = Math.max(0, totalCount - collapsedLimit);

  return (
    <div className="space-y-4">
      {/* Case-by-case category filter bar — only renders categories this project actually has */}
      {categoryGroups.length > 1 && (
        <div
          role="tablist"
          aria-label="Amenity categories"
          className="flex flex-wrap items-center gap-1.5 pb-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-[#0F2942] border-[#0F2942] text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
            }`}
          >
            All ({totalCount})
          </button>
          {categoryGroups.map((group) => {
            const active = selectedCategory === group.meta.key;
            return (
              <button
                key={group.meta.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedCategory(group.meta.key);
                  setExpanded(false);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800'
                }`}
              >
                {group.meta.shortLabel} ({group.items.length})
              </button>
            );
          })}
        </div>
      )}

      {/* Categorized amenity sections */}
      <div
        onWheel={handleScrollChaining}
        className={`space-y-5 max-h-[380px] sm:max-h-[440px] overscroll-auto ${SUB_SCROLLER_CLASS}`}
      >
        {renderedGroups.map((group) => (
          <div key={group.meta.key} className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  {group.meta.label}
                </h4>
              </div>
              <span className="font-mono-nums text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                {group.totalInCategory} {group.totalInCategory === 1 ? 'amenity' : 'amenities'}
              </span>
            </div>

            <div className={`grid ${gridColsClass} gap-2.5`}>
              {group.items.map((amenity, idx) => (
                <div
                  key={`${group.meta.key}-${amenity}-${idx}`}
                  title={amenity}
                  className="h-[98px] px-2.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-300 flex flex-col items-center justify-center gap-2 text-center transition-colors"
                >
                  <AmenityIcon amenity={amenity} className="w-9 h-9 shrink-0" />
                  <span className="text-[12px] font-medium text-slate-900 leading-tight line-clamp-2 w-full">
                    {amenity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {selectedCategory === 'all' && totalCount > collapsedLimit + 2 && (
        <div className="pt-1 flex items-center justify-between text-xs text-slate-500">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 transition-colors"
          >
            {expanded
              ? 'Show Fewer Amenities'
              : `Show All ${totalCount} Amenities (+${hiddenCount} more)`}
          </button>
          <span className="text-[11px] text-slate-400">
            Scroll inside to browse all {totalCount} amenities
          </span>
        </div>
      )}
    </div>
  );
};
