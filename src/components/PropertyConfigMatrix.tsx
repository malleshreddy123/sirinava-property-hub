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

const STATUS_TEXT_CLASSES: Record<PropertyConfigDisplayRow['status'], string> = {
  available: 'text-emerald-700',
  limited: 'text-amber-700',
  sold_out: 'text-rose-600',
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
      className={`rounded-xl bg-slate-50/75 border border-slate-200/80 divide-y divide-slate-200/70 overflow-y-auto thin-scrollbar ${
        compact ? 'max-h-[82px]' : 'max-h-[96px]'
      } ${className}`}
      aria-label={`${property.title} unit configurations, availability, sizes, and prices`}
    >
      {rows.map((row) => (
        <div
          key={row.configId}
          title={`${row.fullLabel}${row.facing ? ` · ${row.facing} Facing` : ''} · ${row.statusLabel}`}
          className={`grid grid-cols-[minmax(0,1fr)_auto_auto_minmax(64px,auto)] items-center gap-2.5 ${
            compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
          }`}
        >
          <span className="text-xs font-semibold text-slate-900 truncate">
            {row.unitLabel}
          </span>

          <span
            className={`text-[11px] font-semibold leading-none whitespace-nowrap shrink-0 ${
              STATUS_TEXT_CLASSES[row.status]
            }`}
          >
            {row.statusLabel}
          </span>

          <span className="font-mono-nums text-xs text-slate-600 text-right whitespace-nowrap">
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
