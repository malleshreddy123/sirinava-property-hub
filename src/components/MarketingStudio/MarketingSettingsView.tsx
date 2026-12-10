import React, { useState } from 'react';
import { Settings, CheckCircle2, Building2 } from 'lucide-react';
import { MarketingBrandSettings } from '../../types/marketing';

interface MarketingSettingsViewProps {
  brandSettings: MarketingBrandSettings;
  onSaveBrandSettings: (settings: MarketingBrandSettings) => void;
}

export const MarketingSettingsView: React.FC<MarketingSettingsViewProps> = ({
  brandSettings,
  onSaveBrandSettings,
}) => {
  const [form, setForm] = useState<MarketingBrandSettings>(brandSettings);
  const [success, setSuccess] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveBrandSettings(form);
    setSuccess(true);
    setTimeout(() => setSuccess(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <Settings className="w-5 h-5 text-teal-700" />
            Marketing Settings & Brand Identity
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure company branding, logo, contact numbers, and WhatsApp details for automated flyers and ad creatives.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-4 shadow-xs">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Agency Name</label>
          <input
            type="text"
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Phone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Number</label>
            <input
              type="text"
              value={form.whatsappNumber}
              onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Website URL</label>
          <input
            type="text"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
            className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
          />
        </div>

        <button
          type="submit"
          className="h-11 px-6 bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center gap-2"
        >
          {success ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-200" />
              Settings Saved Successfully!
            </>
          ) : (
            'Save Brand Settings'
          )}
        </button>
      </form>
    </div>
  );
};
