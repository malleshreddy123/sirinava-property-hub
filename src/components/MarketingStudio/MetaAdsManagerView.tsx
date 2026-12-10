import React, { useState } from 'react';
import { Target, CheckCircle2, AlertTriangle, ShieldCheck, Play, Plus, DollarSign } from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { AdCampaign } from '../../types/marketing';

interface MetaAdsManagerViewProps {
  properties: PropertyRecord[];
  campaigns: AdCampaign[];
  onSaveCampaign: (campaign: AdCampaign) => void;
}

export const MetaAdsManagerView: React.FC<MetaAdsManagerViewProps> = ({
  properties,
  campaigns,
  onSaveCampaign,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(properties[0]?.id || '');
  const [campaignName, setCampaignName] = useState<string>('Luxury Living Lead Gen Campaign');
  const [objective, setObjective] = useState<'Lead Generation' | 'Traffic' | 'Engagement'>('Lead Generation');
  const [budgetAmount, setBudgetAmount] = useState<number>(25000);
  const [scheduleDays, setScheduleDays] = useState<number>(7);
  const [targetLocation, setTargetLocation] = useState<string>('Hyderabad (25km radius)');
  const [successMsg, setSuccessMsg] = useState(false);

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || properties[0];

  const handleCreateCampaign = () => {
    if (!selectedProperty) return;
    const newCampaign: AdCampaign = {
      id: `camp-${Date.now()}`,
      propertyId: selectedProperty.id,
      campaignName,
      objective,
      budgetAmount,
      currency: 'INR',
      scheduleDays,
      targetLocation,
      status: 'Draft Pending Approval',
      impressions: 0,
      clicks: 0,
      leads: 0,
      spend: 0,
      approved: false,
      createdAtMs: Date.now(),
    };
    onSaveCampaign(newCampaign);
    setSuccessMsg(true);
    setTimeout(() => setSuccessMsg(false), 2500);
  };

  const handleApproveCampaign = (campId: string) => {
    const updated = campaigns.map((c) => (c.id === campId ? { ...c, approved: true, status: 'Active' as const } : c));
    // Save/update logic handled in container state
    onSaveCampaign(updated.find((c) => c.id === campId)!);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <Target className="w-5 h-5 text-emerald-700" />
            Meta Advertising Campaign Manager
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Prepare campaigns with mandatory administrator review and approval before submitting to Meta Marketing API.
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
              Campaign Name
            </label>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Campaign Objective
              </label>
              <select
                value={objective}
                onChange={(e) => setObjective(e.target.value as any)}
                className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
              >
                <option value="Lead Generation">Lead Generation</option>
                <option value="Traffic">Website Traffic</option>
                <option value="Engagement">Engagement</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Total Budget (INR)
              </label>
              <input
                type="number"
                value={budgetAmount}
                onChange={(e) => setBudgetAmount(Number(e.target.value))}
                className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700 font-mono-nums"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              <strong>Mandatory Approval Workflow:</strong> Campaigns are created in PAUSED status and require administrator sign-off before launching on Meta.
            </span>
          </div>

          <button
            type="button"
            onClick={handleCreateCampaign}
            className="w-full h-11 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            {successMsg ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                Campaign Prepared for Approval!
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                Prepare Campaign & Submit for Approval
              </>
            )}
          </button>
        </div>

        {/* Campaign List & Approval Queue */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
          <h4 className="font-display text-sm font-bold text-slate-950 flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-700" />
            Advertising Campaigns & Approvals ({campaigns.length})
          </h4>

          {campaigns.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No ad campaigns prepared yet.</p>
          ) : (
            <div className="space-y-3">
              {campaigns.map((camp) => (
                <div key={camp.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-slate-900">{camp.campaignName}</span>
                      <p className="text-[11px] text-slate-500">{camp.objective} · ₹{camp.budgetAmount.toLocaleString('en-IN')}</p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                        camp.approved ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {camp.approved ? 'Active' : 'Pending Approval'}
                    </span>
                  </div>

                  {!camp.approved && (
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                      <span className="text-[11px] text-slate-600">Requires Admin Sign-off</span>
                      <button
                        type="button"
                        onClick={() => handleApproveCampaign(camp.id)}
                        className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" />
                        Approve & Launch Campaign
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
