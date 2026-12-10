import React from 'react';
import {
  BarChart2,
  Calendar,
  CheckCircle2,
  DollarSign,
  FileText,
  Image as ImageIcon,
  Layers,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Video,
} from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { FlyerAsset, ReelsJob, SocialPost, AdCampaign } from '../../types/marketing';

interface MarketingStudioDashboardProps {
  properties: PropertyRecord[];
  flyers: FlyerAsset[];
  reels: ReelsJob[];
  posts: SocialPost[];
  campaigns: AdCampaign[];
  onNavigateSub: (sub: 'copy' | 'flyer' | 'reels' | 'social' | 'ads' | 'library' | 'analytics') => void;
}

export const MarketingStudioDashboard: React.FC<MarketingStudioDashboardProps> = ({
  properties,
  flyers,
  reels,
  posts,
  campaigns,
  onNavigateSub,
}) => {
  const publishedCount = posts.filter((p) => p.status === 'Published').length;
  const scheduledCount = posts.filter((p) => p.status === 'Scheduled' || p.status === 'Draft').length;
  const totalSpend = campaigns.reduce((sum, c) => sum + c.spend, 0);
  const totalLeads = campaigns.reduce((sum, c) => sum + c.leads, 0);
  const costPerLead = totalLeads > 0 ? Math.round(totalSpend / totalLeads) : 0;

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-teal-900 to-emerald-900 text-white p-6 sm:p-8 relative overflow-hidden shadow-lg">
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 pointer-events-none hidden sm:block">
          <Sparkles className="w-48 h-48" />
        </div>
        <div className="relative z-10 max-w-2xl space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-emerald-300 text-xs font-semibold backdrop-blur-xs">
            <Sparkles className="w-3.5 h-3.5" />
            AI Marketing Studio Active
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Automated Real Estate Marketing Command Center
          </h2>
          <p className="text-sm text-teal-100/90 leading-relaxed">
            Reuse your master property inventory instantly to generate professional copywriting, high-conversion flyers, promotional Reels, and manage Meta ad campaigns with zero data duplication.
          </p>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Active Projects</span>
            <Layers className="w-4 h-4 text-teal-700" />
          </div>
          <p className="text-2xl font-bold font-mono-nums text-slate-950">{properties.length}</p>
          <p className="text-[11px] text-slate-500">Master source inventory linked</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Flyers & Creatives</span>
            <ImageIcon className="w-4 h-4 text-teal-700" />
          </div>
          <p className="text-2xl font-bold font-mono-nums text-slate-950">{flyers.length}</p>
          <p className="text-[11px] text-slate-500">Multi-format designs generated</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Social Posts</span>
            <Calendar className="w-4 h-4 text-teal-700" />
          </div>
          <p className="text-2xl font-bold font-mono-nums text-slate-950">
            {publishedCount} <span className="text-xs font-normal text-slate-400">({scheduledCount} sched)</span>
          </p>
          <p className="text-[11px] text-slate-500">Published via Meta Graph API</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Leads & Cost / Lead</span>
            <Users className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-2xl font-bold font-mono-nums text-slate-950">
            {totalLeads} <span className="text-sm font-semibold text-emerald-700">₹{costPerLead}/lead</span>
          </p>
          <p className="text-[11px] text-slate-500">Total Spend: ₹{totalSpend.toLocaleString('en-IN')}</p>
        </div>
      </div>

      {/* Quick Action Navigation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div
          onClick={() => onNavigateSub('copy')}
          className="bg-white border border-slate-200 hover:border-teal-600 rounded-xl p-6 cursor-pointer transition-all hover:shadow-md space-y-3 group"
        >
          <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center group-hover:bg-teal-700 group-hover:text-white transition-colors">
            <FileText className="w-5 h-5" />
          </div>
          <h3 className="font-display font-semibold text-slate-950">AI Copy Generator</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Generate multilingual real-estate copywriting, Instagram captions, WhatsApp messages, and ad copy in seconds.
          </p>
        </div>

        <div
          onClick={() => onNavigateSub('flyer')}
          className="bg-white border border-slate-200 hover:border-teal-600 rounded-xl p-6 cursor-pointer transition-all hover:shadow-md space-y-3 group"
        >
          <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center group-hover:bg-teal-700 group-hover:text-white transition-colors">
            <ImageIcon className="w-5 h-5" />
          </div>
          <h3 className="font-display font-semibold text-slate-950">Flyer Generator</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Create professional real-estate flyers across Instagram, Facebook, and WhatsApp formats using verified property photos.
          </p>
        </div>

        <div
          onClick={() => onNavigateSub('ads')}
          className="bg-white border border-slate-200 hover:border-teal-600 rounded-xl p-6 cursor-pointer transition-all hover:shadow-md space-y-3 group"
        >
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center group-hover:bg-emerald-700 group-hover:text-white transition-colors">
            <Target className="w-5 h-5" />
          </div>
          <h3 className="font-display font-semibold text-slate-950">Meta Ads Manager</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Launch and monitor Facebook & Instagram advertising campaigns with mandatory administrator review and approval.
          </p>
        </div>
      </div>
    </div>
  );
};
