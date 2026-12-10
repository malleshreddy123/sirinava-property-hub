import React from 'react';
import { Layers, ImageIcon, Download, Trash2 } from 'lucide-react';
import { FlyerAsset } from '../../types/marketing';

interface CreativeLibraryViewProps {
  flyers: FlyerAsset[];
  onDeleteFlyer?: (id: string) => void;
}

export const CreativeLibraryView: React.FC<CreativeLibraryViewProps> = ({ flyers, onDeleteFlyer }) => {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <Layers className="w-5 h-5 text-teal-700" />
            Central Creative Library
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Store and reuse approved flyers, Reels scripts, and social assets across Facebook, Instagram, and WhatsApp.
          </p>
        </div>
      </div>

      {flyers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-16 text-center space-y-3 shadow-xs">
          <ImageIcon className="w-10 h-10 text-slate-300 mx-auto" />
          <h4 className="font-semibold text-sm text-slate-800">No Creatives Saved Yet</h4>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Generate flyers from the Flyer Generator tab to populate your central creative library.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {flyers.map((flyer) => (
            <div key={flyer.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs space-y-3">
              <div className="relative h-48 bg-slate-100">
                <img src={flyer.imageUrl} alt={flyer.propertyTitle} className="w-full h-full object-cover" />
                <span className="absolute top-2.5 right-2.5 bg-slate-950/70 text-white text-[10px] font-semibold px-2 py-0.5 rounded">
                  {flyer.designStyle}
                </span>
              </div>
              <div className="p-4 space-y-2">
                <h4 className="font-semibold text-xs text-slate-950 truncate">{flyer.headline}</h4>
                <p className="text-[11px] text-slate-500">{flyer.propertyTitle} · {flyer.format}</p>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="font-mono-nums font-bold text-teal-800 text-xs">{flyer.priceText}</span>
                  <button
                    type="button"
                    onClick={() => alert(`Downloading flyer asset for ${flyer.propertyTitle}`)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
