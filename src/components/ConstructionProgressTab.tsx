import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CircleDashed,
  Hammer,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import {
  buildConstructionTimeline,
  ConstructionMilestoneItem,
  MilestoneStatus,
} from '../utils/constructionTimeline';

interface ConstructionProgressTabProps {
  property: PropertyRecord;
}

function renderStageIcon(status: MilestoneStatus) {
  if (status === 'completed') {
    return <CheckCircle2 className="w-4 h-4 text-white" aria-hidden="true" />;
  }
  if (status === 'in_progress') {
    return <Clock className="w-4 h-4 text-white" aria-hidden="true" />;
  }
  return <CircleDashed className="w-4 h-4 text-slate-400" aria-hidden="true" />;
}

export const ConstructionProgressTab: React.FC<ConstructionProgressTabProps> = ({
  property,
}) => {
  const [selectedTower, setSelectedTower] = useState<string>('all');
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string>('');
  const scrollTrackRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  useEffect(() => {
    setSelectedTower('all');
    setSelectedMilestoneId('');
  }, [property.id]);

  const timeline = useMemo(
    () => buildConstructionTimeline(property, selectedTower),
    [property, selectedTower]
  );

  const activeMilestone: ConstructionMilestoneItem = useMemo(() => {
    const found = timeline.milestones.find((m) => m.id === selectedMilestoneId);
    if (found) return found;
    return (
      timeline.milestones.find((m) => m.status === 'in_progress') ||
      timeline.milestones[timeline.milestones.length - 1]
    );
  }, [timeline.milestones, selectedMilestoneId]);

  const updateScrollButtons = () => {
    const el = scrollTrackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  };

  useEffect(() => {
    updateScrollButtons();
    const timer = window.setTimeout(updateScrollButtons, 80);
    return () => window.clearTimeout(timer);
  }, [timeline.milestones.length, selectedTower, property.id]);

  const handleScrollTrack = (direction: 'left' | 'right') => {
    const el = scrollTrackRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction === 'left' ? -300 : 300,
      behavior: 'smooth',
    });
  };

  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';

  return (
    <div className="space-y-6">
      {/* Header & Overall Progress Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
            <Hammer className="w-4 h-4 text-teal-700" />
            Construction Progress & Milestone Timeline
          </h3>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
            <span>{timeline.scopeLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">
              Current Stage: {timeline.currentPhaseTitle}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-nums">
              Target Handover: {timeline.targetCompletionLabel}
            </span>
          </div>
        </div>

        {/* Scroll Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleScrollTrack('left')}
            disabled={!canScrollLeft}
            aria-label="Scroll timeline left"
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleScrollTrack('right')}
            disabled={!canScrollRight}
            aria-label="Scroll timeline right"
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tower / Cluster Filter & Progress Meter */}
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/80 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          {property.towers.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setSelectedTower('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedTower === 'all'
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Overall Project
              </button>
              {property.towers.map((tower) => (
                <button
                  key={tower.name}
                  type="button"
                  onClick={() => setSelectedTower(tower.name)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedTower === tower.name
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {tower.name}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs font-medium text-slate-700">
              {property.possessionStatus} Schedule
            </span>
          )}

          <div className="flex items-center gap-3 text-xs">
            <span className="text-slate-500">
              Milestones:{' '}
              <strong className="font-mono-nums text-slate-900">
                {timeline.completedCount}/{timeline.totalCount}
              </strong>
            </span>
            <span className="font-mono-nums font-bold text-teal-800">
              {timeline.overallProgressPct}% Complete
            </span>
          </div>
        </div>

        <div
          className="w-full h-2 bg-slate-200 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={timeline.overallProgressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Overall construction progress percentage"
        >
          <div
            className="h-full bg-teal-700 rounded-full transition-all duration-300"
            style={{ width: `${timeline.overallProgressPct}%` }}
          />
        </div>
      </div>

      {/* Horizontal Scrollable Milestone Track */}
      <div className="border border-slate-200 rounded-xl bg-white p-4">
        <div
          ref={scrollTrackRef}
          onScroll={updateScrollButtons}
          className="flex items-stretch gap-4 overflow-x-auto pb-3 snap-x snap-mandatory"
        >
          {timeline.milestones.map((ms, idx) => {
            const isSelected = activeMilestone.id === ms.id;
            const isCompleted = ms.status === 'completed';
            const isInProgress = ms.status === 'in_progress';
            const isLast = idx === timeline.milestones.length - 1;

            return (
              <div
                key={ms.id}
                className="min-w-[238px] max-w-[260px] shrink-0 snap-start flex flex-col"
              >
                {/* Node + Horizontal Rail */}
                <div className="relative flex items-center mb-3 h-8">
                  {!isLast && (
                    <div
                      aria-hidden="true"
                      className={`absolute left-8 right-[-16px] top-1/2 -translate-y-1/2 h-0.5 ${
                        isCompleted ? 'bg-teal-600' : 'bg-slate-200'
                      }`}
                    />
                  )}
                  <div
                    className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isCompleted
                        ? 'bg-teal-700 text-white'
                        : isInProgress
                          ? 'bg-amber-600 text-white ring-4 ring-amber-100'
                          : 'bg-slate-100 border border-slate-300 text-slate-400'
                    }`}
                  >
                    {renderStageIcon(ms.status)}
                  </div>
                  <div className="ml-2.5 text-[11px] font-mono-nums text-slate-500">
                    Stage {String(ms.stepNumber).padStart(2, '0')}
                  </div>
                </div>

                {/* Clickable Milestone Card */}
                <button
                  type="button"
                  onClick={() => setSelectedMilestoneId(ms.id)}
                  className={`flex-1 text-left p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'border-teal-700 bg-teal-50/40 ring-1 ring-teal-700/20'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`font-semibold ${
                          isCompleted
                            ? 'text-teal-800'
                            : isInProgress
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {ms.statusLabel}
                      </span>
                      <span className="font-mono-nums text-slate-500">
                        {ms.completionPct}%
                      </span>
                    </div>

                    <h4 className="font-display text-sm font-semibold text-slate-950 leading-snug">
                      {ms.title}
                    </h4>

                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {ms.summary}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono-nums font-medium text-slate-800">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{ms.dateLabel}</span>
                    </div>
                    {ms.linkedPaymentMilestone && (
                      <p className="text-[11px] text-teal-800 truncate">
                        Linked: {ms.linkedPaymentMilestone}
                      </p>
                    )}
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-400 mt-1">
          Scroll horizontally or use the arrow buttons to inspect all phases from approvals to handover.
        </p>
      </div>

      {/* Selected Milestone Scope Breakdown */}
      <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-mono-nums text-slate-500">
              Stage {String(activeMilestone.stepNumber).padStart(2, '0')} ·{' '}
              {activeMilestone.statusLabel}
            </p>
            <h4 className="font-display text-sm font-bold text-slate-950 mt-0.5">
              {activeMilestone.title}
            </h4>
          </div>
          <span className="font-mono-nums text-xs font-semibold text-teal-800">
            {activeMilestone.dateLabel}
          </span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          {activeMilestone.summary}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          {activeMilestone.deliverables.map((item, i) => (
            <div
              key={i}
              className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 flex items-center gap-2"
            >
              {activeMilestone.status === 'completed' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              ) : activeMilestone.status === 'in_progress' ? (
                <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <CircleDashed className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Tower / Phase Target Completion Table */}
      {property.towers.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-slate-800 mb-2.5 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-teal-700" />
            {isPlot
              ? 'Phase-Wise Handover Schedule'
              : isVilla
                ? 'Cluster Completion Schedule'
                : 'Tower-Wise Construction Schedule'}
          </h4>
          <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">
                    {isPlot ? 'Phase' : isVilla ? 'Cluster' : 'Tower / Wing'}
                  </th>
                  <th className="py-2.5 px-4 font-medium">Current Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    {isPlot ? 'Rows' : 'Floors'}
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    Target Completion
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {property.towers.map((tower, idx) => (
                  <tr
                    key={idx}
                    onClick={() => setSelectedTower(tower.name)}
                    className={`cursor-pointer transition-colors ${
                      selectedTower === tower.name
                        ? 'bg-teal-50/50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {tower.name}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{tower.status}</td>
                    <td className="py-2.5 px-4 text-right font-mono-nums text-slate-700">
                      {tower.floors}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-teal-800">
                      {tower.completionDate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
