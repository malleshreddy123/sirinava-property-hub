import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ChevronRight,
  GitCompareArrows,
  Minus,
  X,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  getPropertyRatePerSqFt,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';
import { AmenityIcon } from './AmenityIcon';

interface PropertyComparisonModalProps {
  properties: PropertyRecord[];
  onRemoveProperty: (propertyId: string) => void;
  onInspectProperty: (property: PropertyRecord) => void;
  onClose: () => void;
}

function getEffectiveRatePerSqFt(prop: PropertyRecord): {
  minRate: number;
  maxRate: number;
  display: string;
} {
  return getPropertyRatePerSqFt(prop);
}

export const PropertyComparisonModal: React.FC<PropertyComparisonModalProps> = ({
  properties,
  onRemoveProperty,
  onInspectProperty,
  onClose,
}) => {
  const [differencesOnly, setDifferencesOnly] = useState(false);

  const effectiveRates = useMemo(() => {
    const map: Record<string, ReturnType<typeof getEffectiveRatePerSqFt>> = {};
    properties.forEach((p) => {
      map[p.id] = getEffectiveRatePerSqFt(p);
    });
    return map;
  }, [properties]);

  const lowestMinRate = useMemo(() => {
    const finiteRates = properties
      .map((p) => effectiveRates[p.id]?.minRate ?? Infinity)
      .filter((r) => Number.isFinite(r));
    return finiteRates.length > 0 ? Math.min(...finiteRates) : Infinity;
  }, [properties, effectiveRates]);

  const allAmenities = useMemo(() => {
    const set = new Set<string>();
    properties.forEach((p) => {
      p.amenities.forEach((a) => {
        if (a.trim()) set.add(a.trim());
      });
    });
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b));
    if (!differencesOnly) return sorted;
    return sorted.filter((amenity) => {
      const counts = properties.map((p) =>
        p.amenities.some((a) => a.trim().toLowerCase() === amenity.toLowerCase())
      );
      return !(counts.every(Boolean) || counts.every((v) => !v));
    });
  }, [properties, differencesOnly]);

  const specRows: Array<{
    label: string;
    render: (p: PropertyRecord) => React.ReactNode;
    isDifferent?: boolean;
  }> = useMemo(() => {
    const rows = [
      {
        label: 'Price Range',
        values: properties.map((p) => getSanitizedPropertyMetrics(p).priceDisplay),
        render: (p: PropertyRecord) => (
          <span className="font-mono-nums font-semibold text-slate-950">
            {getSanitizedPropertyMetrics(p).priceDisplay}
          </span>
        ),
      },
      {
        label: 'Effective All-In / sq.ft.',
        values: properties.map((p) => effectiveRates[p.id]?.display || '—'),
        render: (p: PropertyRecord) => {
          const rateInfo = effectiveRates[p.id];
          const isLowest =
            properties.length > 1 &&
            Number.isFinite(lowestMinRate) &&
            Math.round(rateInfo.minRate) === Math.round(lowestMinRate);
          return (
            <div>
              <span
                className={`font-mono-nums font-semibold ${
                  isLowest ? 'text-teal-800' : 'text-slate-900'
                }`}
              >
                {rateInfo.display}
              </span>
              {isLowest && (
                <p className="text-[11px] font-medium text-teal-700 mt-0.5">
                  Lowest effective rate
                </p>
              )}
            </div>
          );
        },
      },
      {
        label: 'Cost Sheet Base Rate',
        values: properties.map((p) => p.costSheet.baseRatePerSqFt || 'On Request'),
        render: (p: PropertyRecord) => (
          <span className="font-mono-nums text-slate-800">
            {p.costSheet.baseRatePerSqFt || 'On Request'}
          </span>
        ),
      },
      {
        label: 'Flat Size Range',
        values: properties.map((p) => {
          const m = getSanitizedPropertyMetrics(p);
          return `${m.minAreaSqFt}-${m.maxAreaSqFt}`;
        }),
        render: (p: PropertyRecord) => {
          const m = getSanitizedPropertyMetrics(p);
          return (
            <span className="font-mono-nums text-slate-800">
              {m.minAreaSqFt > 0
                ? `${m.minAreaSqFt.toLocaleString()} – ${m.maxAreaSqFt.toLocaleString()} sq.ft.`
                : 'Size on Request'}
            </span>
          );
        },
      },
      {
        label: 'Configurations (BHK)',
        values: properties.map((p) => p.bhkOptions.join(', ')),
        render: (p: PropertyRecord) => (
          <span className="text-slate-800">
            {p.bhkOptions.join(', ') || 'Custom Units'}
          </span>
        ),
      },
      {
        label: 'Property Type',
        values: properties.map((p) => p.propertyType),
        render: (p: PropertyRecord) => (
          <span className="text-slate-800">{p.propertyType}</span>
        ),
      },
      {
        label: 'Possession Status',
        values: properties.map((p) => p.possessionStatus),
        render: (p: PropertyRecord) => (
          <span className="text-slate-800">{p.possessionStatus}</span>
        ),
      },
      {
        label: 'Project Scale & Land',
        values: properties.map(
          (p) =>
            `${p.propertyType}-${p.totalTowers}-${p.totalUnits}-${p.landExtent || ''}-${(p.roadWidthsFt || []).join(',')}`
        ),
        render: (p: PropertyRecord) => (
          <div className="space-y-0.5 font-mono-nums text-slate-800">
            <div>
              {p.propertyType === 'Villa'
                ? `${p.totalUnits.toLocaleString()} Villas${p.hasClubhouse ? ' · Clubhouse' : ''}`
                : p.propertyType === 'Plot'
                  ? `${p.totalUnits.toLocaleString()} Open Plots${p.hasClubhouse ? ' · Clubhouse' : ''}`
                  : `${p.totalTowers} ${p.totalTowers === 1 ? 'Tower' : 'Towers'} · ${p.totalUnits.toLocaleString()} Units`}
            </div>
            {(p.landExtent || (p.roadWidthsFt && p.roadWidthsFt.length > 0)) && (
              <div className="text-[11px] font-sans text-slate-500">
                {[
                  p.landExtent,
                  p.roadWidthsFt?.length
                    ? `${p.roadWidthsFt.join('/')} ft Roads`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        ),
      },
      {
        label: 'Floor Rise & PLC',
        values: properties.map(
          (p) => `${p.costSheet.floorRiseCharge} | ${p.costSheet.plcNotes}`
        ),
        render: (p: PropertyRecord) => (
          <div className="space-y-0.5 text-slate-700">
            <div>{p.costSheet.floorRiseCharge || 'Standard'}</div>
            <div className="text-[11px] text-slate-500">
              {p.costSheet.plcNotes || 'Standard PLC'}
            </div>
          </div>
        ),
      },
      {
        label: 'Parking & Clubhouse Fee',
        values: properties.map(
          (p) => `${p.costSheet.carParkingFee} | ${p.costSheet.clubhouseFee}`
        ),
        render: (p: PropertyRecord) => (
          <div className="space-y-0.5 text-slate-700">
            <div>Parking: {p.costSheet.carParkingFee || 'As applicable'}</div>
            <div className="text-[11px] text-slate-500">
              Club: {p.costSheet.clubhouseFee || 'Included'}
            </div>
          </div>
        ),
      },
      {
        label: 'Unit Plans Breakdown',
        values: properties.map((p) =>
          p.flatConfigs.map((f) => `${f.label}:${f.superBuiltUpSqFt}`).join(',')
        ),
        render: (p: PropertyRecord) => (
          <ul className="space-y-1">
            {p.flatConfigs.slice(0, 4).map((cfg) => (
              <li
                key={cfg.id}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="text-slate-700 truncate">
                  {cfg.label}
                  {cfg.villaType ? ` (${cfg.villaType})` : ''}
                  {cfg.isCornerUnit ? ' · Corner' : ''}
                </span>
                <span className="font-mono-nums text-slate-900 shrink-0">
                  {cfg.plotSizeSqYards
                    ? `${cfg.plotSizeSqYards.toLocaleString()} Sq.Yds`
                    : `${cfg.superBuiltUpSqFt.toLocaleString()} sq.ft.`}{' '}
                  · {cfg.priceFormatted}
                </span>
              </li>
            ))}
          </ul>
        ),
      },
      {
        label: 'Top Location Highlights',
        values: properties.map((p) =>
          p.locationHighlights.map((l) => `${l.name}:${l.distance}`).join(',')
        ),
        render: (p: PropertyRecord) => (
          <ul className="space-y-1">
            {p.locationHighlights.slice(0, 3).map((loc, idx) => (
              <li
                key={idx}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="text-slate-700 truncate">{loc.name}</span>
                <span className="font-mono-nums text-slate-500 shrink-0">
                  {loc.distance}
                </span>
              </li>
            ))}
          </ul>
        ),
      },
    ];

    return rows
      .map((r) => ({
        label: r.label,
        render: r.render,
        isDifferent: new Set(r.values).size > 1,
      }))
      .filter((r) => !differencesOnly || r.isDifferent);
  }, [properties, effectiveRates, lowestMinRate, differencesOnly]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 lg:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="property-comparison-title"
    >
      <div className="bg-white w-full max-w-[1320px] sm:rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-screen sm:max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-3">
            <GitCompareArrows className="w-5 h-5 text-teal-700 shrink-0" />
            <div>
              <h2
                id="property-comparison-title"
                className="font-display text-lg sm:text-xl font-bold text-slate-950"
              >
                Side-by-Side Property Comparison
              </h2>
              <p className="text-xs text-slate-500">
                Comparing {properties.length} developments across pricing, rate per sq.ft., unit sizes, and amenities
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={differencesOnly}
                onChange={(e) => setDifferencesOnly(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              Show differences only
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close comparison view"
              className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-950 hover:bg-slate-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Comparison Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs min-w-[760px]">
            <thead className="sticky top-0 z-20 bg-white border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="w-52 p-4 align-bottom bg-slate-50 text-slate-500 font-medium border-r border-slate-200">
                  Development Specs
                </th>
                {properties.map((prop) => (
                  <th
                    key={prop.id}
                    className="p-4 align-top min-w-[230px] border-r border-slate-100 last:border-r-0 bg-white"
                  >
                    <div className="space-y-2.5">
                      <div className="relative aspect-[16/10] rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                        {prop.coverImage ? (
                          <img
                            src={prop.coverImage}
                            alt={`${prop.title} elevation`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400">
                            <Building2 className="w-6 h-6" />
                          </div>
                        )}
                        {properties.length > 2 && (
                          <button
                            type="button"
                            onClick={() => onRemoveProperty(prop.id)}
                            aria-label={`Remove ${prop.title} from comparison`}
                            className="absolute top-2 right-2 w-7 h-7 rounded-md bg-white/95 border border-slate-200 text-slate-600 hover:text-red-700 flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div>
                        <p className="text-[11px] font-normal text-slate-500 truncate">
                          {prop.locality}, {prop.city} · {prop.developer}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onInspectProperty(prop);
                          }}
                          className="font-display text-sm font-bold text-slate-950 hover:text-teal-800 inline-flex items-center gap-1 text-left mt-0.5"
                        >
                          <span className="line-clamp-1">{prop.title}</span>
                          <ChevronRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        </button>
                      </div>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {specRows.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/60">
                  <th className="p-4 font-medium text-slate-600 bg-slate-50/70 border-r border-slate-200 align-top">
                    {row.label}
                  </th>
                  {properties.map((prop) => (
                    <td
                      key={prop.id}
                      className="p-4 align-top border-r border-slate-100 last:border-r-0"
                    >
                      {row.render(prop)}
                    </td>
                  ))}
                </tr>
              ))}

              {/* Amenities Section Header */}
              <tr className="bg-slate-100/80 border-y border-slate-200">
                <th
                  colSpan={properties.length + 1}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-800 font-display"
                >
                  Amenities Comparison ({allAmenities.length})
                </th>
              </tr>

              {allAmenities.length === 0 ? (
                <tr>
                  <td
                    colSpan={properties.length + 1}
                    className="p-6 text-center text-xs text-slate-500"
                  >
                    {differencesOnly
                      ? 'All selected developments include identical listed amenities.'
                      : 'No amenities recorded for these developments.'}
                  </td>
                </tr>
              ) : (
                allAmenities.map((amenity) => (
                  <tr key={amenity} className="hover:bg-slate-50/60">
                    <th className="px-4 py-2.5 font-medium text-slate-700 bg-slate-50/70 border-r border-slate-200">
                      <span className="inline-flex items-center gap-2">
                        <AmenityIcon amenity={amenity} className="w-5 h-5 shrink-0" />
                        <span>{amenity}</span>
                      </span>
                    </th>
                    {properties.map((prop) => {
                      const hasAmenity = prop.amenities.some(
                        (a) => a.trim().toLowerCase() === amenity.toLowerCase()
                      );
                      return (
                        <td
                          key={prop.id}
                          className="px-4 py-2.5 border-r border-slate-100 last:border-r-0"
                        >
                          {hasAmenity ? (
                            <span className="inline-flex items-center gap-1.5 text-teal-800 font-medium">
                              <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                              Included
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-slate-400">
                              <Minus className="w-3.5 h-3.5 shrink-0" />
                              Not listed
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
