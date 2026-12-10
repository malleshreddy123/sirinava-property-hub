import React, { useState } from 'react';
import { Download, ImageIcon, Sparkles, Check, Building2 } from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { FlyerFormat, FlyerDesignStyle, FlyerAsset, MarketingBrandSettings } from '../../types/marketing';

interface FlyerGeneratorViewProps {
  properties: PropertyRecord[];
  flyers: FlyerAsset[];
  onSaveFlyer: (flyer: FlyerAsset) => void;
  brandSettings: MarketingBrandSettings;
}

export const FlyerGeneratorView: React.FC<FlyerGeneratorViewProps> = ({
  properties,
  flyers,
  onSaveFlyer,
  brandSettings,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(properties[0]?.id || '');
  const [format, setFormat] = useState<FlyerFormat>('Instagram portrait (1080x1350)');
  const [designStyle, setDesignStyle] = useState<FlyerDesignStyle>('Luxury Premium');
  const [customHeadline, setCustomHeadline] = useState<string>('Experience Unmatched Luxury Living');
  const [savedSuccess, setSavedSuccess] = useState(false);

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || properties[0];
  const coverImg = selectedProperty?.coverImage || 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1200&q=80';

  const handleCreateFlyer = () => {
    if (!selectedProperty) return;
    const newAsset: FlyerAsset = {
      id: `flyer-${Date.now()}`,
      propertyId: selectedProperty.id,
      propertyTitle: selectedProperty.title,
      format,
      designStyle,
      headline: customHeadline,
      priceText: selectedProperty.priceDisplay || 'Price on Request',
      imageUrl: coverImg,
      createdAtMs: Date.now(),
      approved: true,
    };
    onSaveFlyer(newAsset);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-teal-700" />
            AI Real Estate Flyer Design Engine
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Design professional social media flyers using verified property elevations and brand formatting.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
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
              Output Format
            </label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as FlyerFormat)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="Instagram portrait (1080x1350)">Instagram Portrait (1080 x 1350)</option>
              <option value="Instagram square (1080x1080)">Instagram Square (1080 x 1080)</option>
              <option value="Instagram Story (1080x1920)">Instagram Story (1080 x 1920)</option>
              <option value="Facebook portrait">Facebook Portrait</option>
              <option value="Facebook landscape">Facebook Landscape</option>
              <option value="WhatsApp promotional">WhatsApp Promotional</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Design Style
            </label>
            <select
              value={designStyle}
              onChange={(e) => setDesignStyle(e.target.value as FlyerDesignStyle)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="Luxury Premium">Luxury Premium</option>
              <option value="Modern Minimal">Modern Minimal</option>
              <option value="Investment Opportunity">Investment Opportunity</option>
              <option value="Project Launch">Project Launch</option>
              <option value="Limited Period Offer">Limited Period Offer</option>
              <option value="Ultra Luxury Villas">Ultra Luxury Villas</option>
              <option value="Residential Apartments">Residential Apartments</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Flyer Headline / Banner Text
            </label>
            <input
              type="text"
              value={customHeadline}
              onChange={(e) => setCustomHeadline(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            />
          </div>

          <button
            type="button"
            onClick={handleCreateFlyer}
            className="w-full h-11 bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            {savedSuccess ? (
              <>
                <Check className="w-4 h-4 text-emerald-300" />
                Flyer Saved to Creative Library!
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Save & Generate Flyer
              </>
            )}
          </button>
        </div>

        {/* Live Preview Column */}
        <div className="lg:col-span-7 bg-slate-900 rounded-xl p-6 flex flex-col items-center justify-center min-h-[480px] shadow-lg relative overflow-hidden">
          <div className="absolute top-4 left-4 text-[11px] font-mono text-slate-400">
            Live Preview · {format}
          </div>

          {/* Render Flyer Mockup Card */}
          <div className="w-full max-w-[360px] bg-white rounded-xl overflow-hidden shadow-2xl border border-slate-800 text-slate-900 flex flex-col">
            <div className="relative h-[220px] bg-slate-100">
              <img
                src={coverImg}
                alt={selectedProperty?.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute top-3 left-3 bg-slate-950/70 backdrop-blur-xs text-white text-[10px] font-semibold px-2.5 py-1 rounded-md">
                {designStyle}
              </div>
            </div>

            <div className="p-5 space-y-3">
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700">
                  {selectedProperty?.developer}
                </span>
                <h4 className="font-display font-bold text-slate-950 text-base leading-snug">
                  {customHeadline}
                </h4>
                <p className="text-xs text-slate-600">
                  {selectedProperty?.title} · {selectedProperty?.locality}, {selectedProperty?.city}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 block">Starting Price</span>
                  <span className="font-mono-nums font-bold text-teal-800 text-sm">
                    {selectedProperty?.priceDisplay || 'On Request'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">Contact</span>
                  <span className="font-mono-nums font-semibold text-slate-800">
                    {brandSettings.phone}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-slate-950 text-white py-2 px-4 text-center text-[10px] font-medium tracking-wide">
              {brandSettings.companyName} · RERA Verified
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
