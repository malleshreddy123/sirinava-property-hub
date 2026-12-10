import React, { useMemo } from 'react';
import { PropertyRecord, PropertyUnitItem } from '../types/property';
import {
  buildPropertyConfigDisplayRows,
  PropertyConfigDisplayRow,
} from '../utils/unitInventory';

interface PropertyConfigMatrixProps {
  property: PropertyRecord;
  persistedUnits?: Partial<PropertyUnitItem>[];
  compact?: boolean;
  className?: string;
}

const STATUS_BADGE_CLASSES: Record<PropertyConfigDisplayRow['status'], string> = {
  available: 'bg-emerald-50 text-emerald-800 border border-emerald-200/90',
  limited: 'bg-amber-50 text-amber-800 border border-amber-200/90',
  sold_out: 'bg-rose-50 text-rose-800 border border-rose-200/90',
};

export const PropertyConfigMatrix: React.FC<PropertyConfigMatrixProps> = ({
  property,
  persistedUnits,
  compact = false,
  className = '',
}) => {
  const rows = useMemo(
    () => buildPropertyConfigDisplayRows(property, persistedUnits),
    [property, persistedUnits]
  );

  if (rows.length === 0) return null;

  return (
    <div
      onWheel={(e) => e.stopPropagation()}
      className={`rounded-lg bg-slate-50/90 border border-slate-200/90 divide-y divide-slate-200/75 overflow-y-auto thin-scrollbar ${
        compact ? 'max-h-[78px]' : 'max-h-[90px]'
      } ${className}`}
      aria-label={`${property.title} unit configurations, availability, sizes, and prices`}
    >
      {rows.map((row) => (
        <div
          key={row.configId}
          title={`${row.fullLabel}${row.facing ? ` · ${row.facing} Facing` : ''} · ${row.statusLabel}`}
          className={`grid grid-cols-[minmax(0,1fr)_auto_auto_minmax(60px,auto)] items-center gap-2 ${
            compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'
          }`}
        >
          <span className="text-xs font-semibold text-slate-900 truncate">
            {row.unitLabel}
          </span>

          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap shrink-0 ${
              STATUS_BADGE_CLASSES[row.status]
            }`}
          >
            {row.statusLabel}
          </span>

          <span className="font-mono-nums text-xs text-slate-700 text-right whitespace-nowrap">
            {row.sizeText}
          </span>

          <span
            className={`font-mono-nums text-xs text-right whitespace-nowrap ${
              row.status === 'sold_out'
                ? 'font-medium text-slate-400'
                : 'font-semibold text-slate-950'
            }`}
          >
            {row.priceText}
          </span>
        </div>
      ))}
    </div>
  );
};
