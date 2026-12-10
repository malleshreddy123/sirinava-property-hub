import React from 'react';
import { BarChart2, TrendingUp, Users, DollarSign, Target } from 'lucide-react';
import { AdCampaign } from '../../types/marketing';

interface CampaignAnalyticsViewProps {
  campaigns: AdCampaign[];
}

export const CampaignAnalyticsView: React.FC<CampaignAnalyticsViewProps> = ({ campaigns }) => {
  const totalSpend = campaigns.reduce((s, c) => s + c.spend, 0);
  const totalLeads = campaigns.reduce((s, c) => s + c.leads, 0);
  const totalClicks = campaigns.reduce((s, c) => s + c.clicks, 0);
  const cpl = totalLeads > 0 ? Math.round(totalSpend / totalLeads) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-teal-700" />
            Campaign Performance & Marketing Analytics
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Track organic reach, paid advertising expenditure, click-through rates, and lead acquisition costs.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-500">Total Ad Spend</span>
          <p className="text-2xl font-bold font-mono-nums text-slate-950">₹{totalSpend.toLocaleString('en-IN')}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-500">Total Leads Generated</span>
          <p className="text-2xl font-bold font-mono-nums text-emerald-700">{totalLeads}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-500">Cost Per Lead (CPL)</span>
          <p className="text-2xl font-bold font-mono-nums text-teal-800">₹{cpl}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-500">Total Ad Clicks</span>
          <p className="text-2xl font-bold font-mono-nums text-slate-950">{totalClicks}</p>
        </div>
      </div>
    </div>
  );
};
