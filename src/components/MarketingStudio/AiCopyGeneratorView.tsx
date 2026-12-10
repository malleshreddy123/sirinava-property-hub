import React, { useState } from 'react';
import { Copy, Check, Loader2, Sparkles, FileText, Building2 } from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { MarketingLanguage, MarketingStyle, MarketingCopyResult } from '../../types/marketing';

interface AiCopyGeneratorViewProps {
  properties: PropertyRecord[];
}

export const AiCopyGeneratorView: React.FC<AiCopyGeneratorViewProps> = ({ properties }) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(properties[0]?.id || '');
  const [language, setLanguage] = useState<MarketingLanguage>('English');
  const [style, setStyle] = useState<MarketingStyle>('Luxury');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MarketingCopyResult | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || properties[0];

  const handleGenerate = async () => {
    if (!selectedProperty) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/marketing/copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          property: selectedProperty,
          language,
          style,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate copy.');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error generating copy.');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, fieldKey: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldKey);
    setTimeout(() => setCopiedField(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-teal-700" />
            AI Real Estate Copy Generator
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Select your master property inventory and instantly generate professional multilingual copy and captions.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Select Property / Project
            </label>
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.locality}, {p.city})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Language & Region Style
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as MarketingLanguage)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="English">English</option>
              <option value="Telugu">Telugu</option>
              <option value="Hindi">Hindi</option>
              <option value="English + Telugu">English + Telugu (Bilingual)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Marketing Style / Tone
            </label>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value as MarketingStyle)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="Luxury">Luxury</option>
              <option value="Premium">Premium</option>
              <option value="Investment opportunity">Investment Opportunity</option>
              <option value="Family living">Family Living</option>
              <option value="Project launch">Project Launch</option>
              <option value="Limited-period offer">Limited-Period Offer</option>
              <option value="Informational">Informational</option>
            </select>
          </div>

          <button
            type="button"
            disabled={loading || !selectedProperty}
            onClick={() => void handleGenerate()}
            className="w-full h-11 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Generating Copy via Gemini AI...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Generate Marketing Copy
              </>
            )}
          </button>
        </div>

        {/* Results Column */}
        <div className="lg:col-span-7 space-y-4">
          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {!result && !loading && (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="font-semibold text-sm text-slate-800">No Copy Generated Yet</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Select your property and click generate to create professional headlines, captions, and ad copy.
              </p>
            </div>
          )}

          {loading && (
            <div className="bg-white border border-slate-200 rounded-xl p-16 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-teal-700 animate-spin mx-auto" />
              <p className="text-xs text-slate-600 font-medium">Crafting tailored real estate copy...</p>
            </div>
          )}

          {result && !loading && (
            <div className="space-y-4">
              {/* Primary Headline Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">Primary Headline</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(result.headline, 'headline')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950"
                  >
                    {copiedField === 'headline' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedField === 'headline' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-base font-bold text-slate-950">{result.headline}</p>
                <p className="text-xs text-slate-600">{result.subheadline}</p>
              </div>

              {/* Instagram Caption */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">Instagram & Facebook Caption</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(`${result.instagramCaption}\n\n${result.hashtags.join(' ')}`, 'ig')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950"
                  >
                    {copiedField === 'ig' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedField === 'ig' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {result.instagramCaption}
                </p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {result.hashtags.map((tag, idx) => (
                    <span key={idx} className="text-[11px] text-teal-700 bg-teal-50 px-2 py-0.5 rounded">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              {/* WhatsApp Message */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">WhatsApp Promotional Message</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(result.whatsappMessage, 'wa')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950"
                  >
                    {copiedField === 'wa' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedField === 'wa' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed bg-emerald-50/50 p-3 rounded-lg border border-emerald-100">
                  {result.whatsappMessage}
                </p>
              </div>

              {/* Ad Copy */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 shadow-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">Meta Ad Copy</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <div>
                    <span className="font-semibold text-slate-500 block mb-1">Headline</span>
                    <span className="text-slate-900 font-bold">{result.adHeadline}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-500 block mb-1">Description</span>
                    <span className="text-slate-900">{result.adDescription}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
