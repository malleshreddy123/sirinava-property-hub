import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Lightbulb,
  Loader2,
  RefreshCw,
  ScanSearch,
} from 'lucide-react';
import {
  FlatConfig,
  FloorPlanLayoutAnalysis,
  PropertyMediaItem,
  PropertyType,
  PropertyUnitItem,
} from '../types/property';
import { formatCarpetEfficiency } from '../utils/carpetAreaCalculator';
import {
  analyzeFloorPlanLayoutApi,
  getCachedFloorPlanAnalysis,
} from '../utils/floorPlanAnalyzer';

export interface FloorPlanAnalysisPalette {
  surfaceBg: string;
  altSurfaceBg: string;
  border: string;
  pageText: string;
  mutedText: string;
  accentBg: string;
  accentBgHover: string;
  accentText: string;
  accentContrastText: string;
  isDark?: boolean;
}

interface FloorPlanAiAnalysisPanelProps {
  propertyId?: string;
  projectTitle?: string;
  propertyType: PropertyType;
  locality?: string;
  config: FlatConfig;
  floorPlanMedia?: PropertyMediaItem[];
  selectedUnit?: PropertyUnitItem | null;
  floorLevel?: string;
  matchingFloorPlanImage?: string | null;
  onSaveConfigAnalysis?: (
    configId: string,
    analysis: FloorPlanLayoutAnalysis
  ) => void | Promise<void>;
  palette?: FloorPlanAnalysisPalette;
}

const DEFAULT_PORTAL_PALETTE: FloorPlanAnalysisPalette = {
  surfaceBg: 'bg-white',
  altSurfaceBg: 'bg-slate-50',
  border: 'border-slate-200',
  pageText: 'text-slate-950',
  mutedText: 'text-slate-500',
  accentBg: 'bg-teal-700',
  accentBgHover: 'hover:bg-teal-800',
  accentText: 'text-teal-800',
  accentContrastText: 'text-white',
  isDark: false,
};

export const FloorPlanAiAnalysisPanel: React.FC<FloorPlanAiAnalysisPanelProps> = ({
  propertyId,
  projectTitle,
  propertyType,
  locality,
  config,
  floorPlanMedia = [],
  selectedUnit = null,
  floorLevel,
  matchingFloorPlanImage = null,
  onSaveConfigAnalysis,
  palette = DEFAULT_PORTAL_PALETTE,
}) => {
  const queryParams = useMemo(
    () => ({
      propertyId,
      projectTitle,
      propertyType,
      locality,
      config,
      floorPlanMedia,
      selectedUnit,
      floorLevel,
      matchingFloorPlanImage,
    }),
    [
      propertyId,
      projectTitle,
      propertyType,
      locality,
      config,
      floorPlanMedia,
      selectedUnit,
      floorLevel,
      matchingFloorPlanImage,
    ]
  );

  const [analysis, setAnalysis] = useState<FloorPlanLayoutAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    const cached = getCachedFloorPlanAnalysis(queryParams);
    if (cached) {
      setAnalysis(cached);
    } else if (!selectedUnit && config.layoutAnalysis) {
      setAnalysis(config.layoutAnalysis);
    } else {
      setAnalysis(null);
    }
  }, [queryParams, selectedUnit, config.layoutAnalysis]);

  const efficiencyPct = formatCarpetEfficiency(
    selectedUnit?.carpetAreaSqFt || config.carpetAreaSqFt,
    selectedUnit?.areaSqFt || config.superBuiltUpSqFt
  );

  const hasPlanImage = Boolean(
    matchingFloorPlanImage ||
      config.floorPlanUrl ||
      config.groundFloorPlanUrl ||
      config.firstFloorPlanUrl ||
      config.secondFloorPlanUrl ||
      floorPlanMedia.some((m) => m.category === 'floor_plan')
  );

  const handleRunAnalysis = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await analyzeFloorPlanLayoutApi(queryParams);
      setAnalysis(result);
      if (!selectedUnit && onSaveConfigAnalysis) {
        await Promise.resolve(onSaveConfigAnalysis(config.id, result)).catch(
          () => {}
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to analyze this floor plan right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  const contextMeta = [
    selectedUnit ? `Unit ${selectedUnit.unitNumber}` : config.label,
    `${selectedUnit?.facing || config.facing} Facing`,
    efficiencyPct ? `${efficiencyPct} Carpet Ratio` : '',
    analysis
      ? analysis.analysisMode === 'vision_and_specs'
        ? 'Drawing + Specs Reviewed'
        : 'Specs Reviewed'
      : hasPlanImage
        ? 'Plan Drawing Ready'
        : 'Specification Review',
  ]
    .filter(Boolean)
    .join(' · ');

  const isDark = Boolean(palette.isDark);

  return (
    <div className={`border ${palette.border} rounded-xl overflow-hidden ${palette.surfaceBg}`}>
      {/* Header Row */}
      <div
        className={`px-4 sm:px-5 py-3.5 border-b ${palette.border} ${palette.altSurfaceBg} flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ScanSearch className={`w-4 h-4 shrink-0 ${palette.accentText}`} />
            <h4 className={`font-display text-sm font-semibold ${palette.pageText}`}>
              AI Floor Plan Analysis
            </h4>
          </div>
          <p className={`text-[11px] font-mono-nums mt-0.5 truncate ${palette.mutedText}`}>
            {contextMeta}
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRunAnalysis()}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
            analysis
              ? `${palette.surfaceBg} border ${palette.border} ${palette.pageText} hover:opacity-85`
              : `${palette.accentBg} ${palette.accentBgHover} ${palette.accentContrastText}`
          }`}
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Analyzing Layout...
            </>
          ) : analysis ? (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              Re-analyze Layout
            </>
          ) : (
            <>
              <ScanSearch className="w-3.5 h-3.5" />
              Analyze Strengths & Limitations
            </>
          )}
        </button>
      </div>

      {/* Error State */}
      {error && (
        <div
          className={`px-4 sm:px-5 py-3 border-b ${palette.border} ${
            isDark ? 'bg-red-950/40 text-red-200' : 'bg-red-50 text-red-800'
          } text-xs flex flex-wrap items-center justify-between gap-2`}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void handleRunAnalysis()}
            className="font-semibold underline whitespace-nowrap"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Loading State */}
      {loading && !analysis && (
        <div className="p-5 sm:p-6 flex items-center gap-3 text-xs">
          <Loader2 className={`w-4 h-4 animate-spin shrink-0 ${palette.accentText}`} />
          <p className={palette.mutedText}>
            Evaluating room proportions, natural light exposure, circulation paths, privacy zoning, and space efficiency for{' '}
            <span className={`font-semibold ${palette.pageText}`}>
              {selectedUnit ? `Unit ${selectedUnit.unitNumber}` : config.label}
            </span>
            ...
          </p>
        </div>
      )}

      {/* Initial Pre-Analysis Prompt */}
      {!loading && !analysis && (
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className={`text-xs leading-relaxed ${palette.mutedText} max-w-2xl`}>
            Get an objective architectural breakdown of{' '}
            <span className={`font-medium ${palette.pageText}`}>
              {selectedUnit ? `Unit ${selectedUnit.unitNumber}` : config.label}
            </span>
            : layout strengths, structural limitations or trade-offs, cross-ventilation &amp; daylight notes, carpet-to-SBU efficiency, and practical walkthrough checks.
          </p>
        </div>
      )}

      {/* Completed Analysis */}
      {analysis && (
        <div className="p-4 sm:p-5 space-y-5">
          {/* Executive Architectural Summary + Efficiency & Buyer Fit */}
          <div className="space-y-3">
            <p className={`text-xs sm:text-[13px] leading-relaxed ${palette.pageText}`}>
              {analysis.summary}
            </p>

            {(analysis.efficiencyVerdict || analysis.idealBuyerFit) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {analysis.efficiencyVerdict && (
                  <div className={`p-3 rounded-lg border ${palette.border} ${palette.altSurfaceBg}`}>
                    <p className={`text-[11px] font-medium ${palette.mutedText}`}>
                      Space &amp; Efficiency Verdict
                    </p>
                    <p className={`text-xs font-medium mt-1 leading-snug ${palette.pageText}`}>
                      {analysis.efficiencyVerdict}
                    </p>
                  </div>
                )}
                {analysis.idealBuyerFit && (
                  <div className={`p-3 rounded-lg border ${palette.border} ${palette.altSurfaceBg}`}>
                    <p className={`text-[11px] font-medium ${palette.mutedText}`}>
                      Best Suited For
                    </p>
                    <p className={`text-xs font-medium mt-1 leading-snug ${palette.pageText}`}>
                      {analysis.idealBuyerFit}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Balanced Two-Column Strengths vs Limitations */}
          <div className={`grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t ${palette.border}`}>
            {/* Layout Strengths */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h5
                  className={`text-xs font-semibold flex items-center gap-1.5 ${
                    isDark ? 'text-emerald-300' : 'text-teal-900'
                  }`}
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      isDark ? 'text-emerald-400' : 'text-teal-700'
                    }`}
                  />
                  Layout Strengths ({analysis.strengths.length})
                </h5>
              </div>

              <div className="space-y-2">
                {analysis.strengths.map((item, idx) => (
                  <div
                    key={`${item.title}-${idx}`}
                    className={`p-3 rounded-lg border ${palette.border} ${
                      isDark ? 'bg-emerald-950/15' : 'bg-teal-50/40'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-semibold tracking-wide ${
                        isDark ? 'text-emerald-300/90' : 'text-teal-800'
                      }`}
                    >
                      {item.category}
                    </p>
                    <p className={`text-xs font-semibold mt-0.5 ${palette.pageText}`}>
                      {item.title}
                    </p>
                    <p className={`text-xs mt-1 leading-relaxed ${palette.mutedText}`}>
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Layout Limitations & Trade-Offs */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h5
                  className={`text-xs font-semibold flex items-center gap-1.5 ${
                    isDark ? 'text-amber-300' : 'text-amber-900'
                  }`}
                >
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      isDark ? 'text-amber-400' : 'text-amber-600'
                    }`}
                  />
                  Layout Limitations &amp; Trade-offs ({analysis.limitations.length})
                </h5>
              </div>

              <div className="space-y-2">
                {analysis.limitations.map((item, idx) => (
                  <div
                    key={`${item.title}-${idx}`}
                    className={`p-3 rounded-lg border ${palette.border} ${
                      isDark ? 'bg-amber-950/15' : 'bg-amber-50/45'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-semibold tracking-wide ${
                        isDark ? 'text-amber-300/90' : 'text-amber-800'
                      }`}
                    >
                      {item.category}
                    </p>
                    <p className={`text-xs font-semibold mt-0.5 ${palette.pageText}`}>
                      {item.title}
                    </p>
                    <p className={`text-xs mt-1 leading-relaxed ${palette.mutedText}`}>
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Orientation / Vastu + Practical Buyer Tips */}
          {(analysis.vastuAndOrientationNote || analysis.practicalTips.length > 0) && (
            <div className={`grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t ${palette.border}`}>
              {analysis.vastuAndOrientationNote && (
                <div className={`p-3.5 rounded-lg border ${palette.border} ${palette.altSurfaceBg}`}>
                  <p className={`text-xs font-semibold flex items-center gap-1.5 ${palette.pageText}`}>
                    <Compass className={`w-3.5 h-3.5 shrink-0 ${palette.accentText}`} />
                    Daylight, Orientation &amp; Vastu Note
                  </p>
                  <p className={`text-xs mt-1.5 leading-relaxed ${palette.mutedText}`}>
                    {analysis.vastuAndOrientationNote}
                  </p>
                </div>
              )}

              {analysis.practicalTips.length > 0 && (
                <div className={`p-3.5 rounded-lg border ${palette.border} ${palette.altSurfaceBg}`}>
                  <p className={`text-xs font-semibold flex items-center gap-1.5 ${palette.pageText}`}>
                    <Lightbulb className={`w-3.5 h-3.5 shrink-0 ${palette.accentText}`} />
                    Walkthrough &amp; Furnishing Tips
                  </p>
                  <ol className={`mt-1.5 space-y-1 text-xs ${palette.mutedText} list-decimal list-inside`}>
                    {analysis.practicalTips.map((tip, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {tip}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
