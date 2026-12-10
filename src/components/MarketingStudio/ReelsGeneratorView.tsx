import React, { useState } from 'react';
import { Video, Sparkles, Check, Play, Film } from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { ReelsJob } from '../../types/marketing';

interface ReelsGeneratorViewProps {
  properties: PropertyRecord[];
  reels: ReelsJob[];
  onSaveReel: (reel: ReelsJob) => void;
}

export const ReelsGeneratorView: React.FC<ReelsGeneratorViewProps> = ({
  properties,
  reels,
  onSaveReel,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(properties[0]?.id || '');
  const [durationSec, setDurationSec] = useState<15 | 30 | 45 | 60>(30);
  const [format, setFormat] = useState<'Instagram Reels' | 'Facebook Reels' | 'YouTube Shorts'>('Instagram Reels');
  const [generated, setGenerated] = useState(false);

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || properties[0];

  const handleGenerateReel = () => {
    if (!selectedProperty) return;
    const newReel: ReelsJob = {
      id: `reel-${Date.now()}`,
      propertyId: selectedProperty.id,
      propertyTitle: selectedProperty.title,
      durationSec,
      format,
      concept: `Luxury cinematic walkthrough highlighting ${selectedProperty.title} amenities & spacious floor plans.`,
      hook: `Stop scrolling! Discover Hyderabad's most talked about ${selectedProperty.propertyType} project.`,
      voiceoverScript: `Welcome to ${selectedProperty.title} by ${selectedProperty.developer} in ${selectedProperty.locality}. Offering ultra-luxurious configurations starting at ${selectedProperty.priceDisplay}. Book your exclusive site visit today!`,
      status: 'Ready',
      createdAtMs: Date.now(),
    };
    onSaveReel(newReel);
    setGenerated(true);
    setTimeout(() => setGenerated(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <Video className="w-5 h-5 text-teal-700" />
            AI Reels & Video Generator Studio
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Create AI video concepts, voiceover scripts (English & Telugu via Sarvam AI), and storyboard prompts.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Select Property
            </label>
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.locality})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Video Duration
            </label>
            <select
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value) as 15 | 30 | 45 | 60)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value={15}>15 Seconds (Quick Hook)</option>
              <option value={30}>30 Seconds (Standard Reel)</option>
              <option value={45}>45 Seconds (Detailed Walkthrough)</option>
              <option value={60}>60 Seconds (Full Showcase)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Platform Format
            </label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as any)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="Instagram Reels">Instagram Reels (9:16)</option>
              <option value="Facebook Reels">Facebook Reels (9:16)</option>
              <option value="YouTube Shorts">YouTube Shorts (9:16)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleGenerateReel}
            className="w-full h-11 bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            {generated ? (
              <>
                <Check className="w-4 h-4 text-emerald-300" />
                Reel Script & Storyboard Saved!
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Generate AI Reel Script & Assembly
              </>
            )}
          </button>
        </div>

        {/* Reels preview & list */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
            <h4 className="font-display text-sm font-bold text-slate-950 flex items-center gap-2">
              <Film className="w-4 h-4 text-teal-700" />
              Generated Reels Pipeline ({reels.length})
            </h4>

            {reels.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No AI Reels generated yet. Create your first reel above.</p>
            ) : (
              <div className="space-y-3">
                {reels.map((reel) => (
                  <div key={reel.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{reel.propertyTitle}</span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-teal-100 text-teal-800">
                        {reel.format} · {reel.durationSec}s
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">
                      <strong>Hook:</strong> {reel.hook}
                    </p>
                    <p className="text-xs text-slate-600 italic">
                      <strong>Voiceover:</strong> &ldquo;{reel.voiceoverScript}&rdquo;
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
