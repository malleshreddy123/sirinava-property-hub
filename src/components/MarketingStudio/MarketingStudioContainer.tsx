import React, { useState } from 'react';
import {
  BarChart2,
  Calendar,
  FileText,
  Image as ImageIcon,
  Layers,
  Settings,
  Sparkles,
  Target,
  Video,
} from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { MarketingSubView, FlyerAsset, ReelsJob, SocialPost, AdCampaign, MarketingBrandSettings } from '../../types/marketing';
import { MarketingStudioDashboard } from './MarketingStudioDashboard';
import { AiCopyGeneratorView } from './AiCopyGeneratorView';
import { FlyerGeneratorView } from './FlyerGeneratorView';
import { ReelsGeneratorView } from './ReelsGeneratorView';
import { SocialPublishingView } from './SocialPublishingView';
import { MetaAdsManagerView } from './MetaAdsManagerView';
import { CreativeLibraryView } from './CreativeLibraryView';
import { CampaignAnalyticsView } from './CampaignAnalyticsView';
import { MarketingSettingsView } from './MarketingSettingsView';

interface MarketingStudioContainerProps {
  properties: PropertyRecord[];
}

export const MarketingStudioContainer: React.FC<MarketingStudioContainerProps> = ({ properties }) => {
  const [activeSub, setActiveSub] = useState<MarketingSubView>('dashboard');
  const [flyers, setFlyers] = useState<FlyerAsset[]>([]);
  const [reels, setReels] = useState<ReelsJob[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [brandSettings, setBrandSettings] = useState<MarketingBrandSettings>({
    companyName: 'Sirinava Estates',
    logoUrl: '/assets/aistudio/SIRINAVA_Final_Logo_Design_PNG_1e9b8b06.png',
    phone: '+91 98765 43210',
    whatsappNumber: '+91 98765 43210',
    website: 'https://sirinavaestates.com',
    primaryColor: '#0F766E',
    accentColor: '#10B981',
  });

  const subNavItems: { id: MarketingSubView; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: 'Marketing Dashboard', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'copy', label: 'AI Copy Generator', icon: <FileText className="w-4 h-4" /> },
    { id: 'flyer', label: 'Flyer Generator', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'reels', label: 'AI Reels Generator', icon: <Video className="w-4 h-4" /> },
    { id: 'social', label: 'Social Media Publishing', icon: <Calendar className="w-4 h-4" /> },
    { id: 'ads', label: 'Meta Ads Manager', icon: <Target className="w-4 h-4" /> },
    { id: 'library', label: 'Creative Library', icon: <Layers className="w-4 h-4" /> },
    { id: 'analytics', label: 'Campaign Analytics', icon: <BarChart2 className="w-4 h-4" /> },
    { id: 'settings', label: 'Marketing Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex flex-col md:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full md:w-64 bg-white border-r border-slate-200 shrink-0 p-4 space-y-1">
        <div className="px-3 py-2 mb-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
            AI Marketing Studio
          </span>
        </div>
        {subNavItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveSub(item.id)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
              activeSub === item.id
                ? 'bg-teal-700 text-white font-semibold shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
            }`}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </button>
        ))}
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-6 sm:p-8 max-w-[1200px]">
        {activeSub === 'dashboard' && (
          <MarketingStudioDashboard
            properties={properties}
            flyers={flyers}
            reels={reels}
            posts={posts}
            campaigns={campaigns}
            onNavigateSub={(sub) => setActiveSub(sub)}
          />
        )}
        {activeSub === 'copy' && <AiCopyGeneratorView properties={properties} />}
        {activeSub === 'flyer' && (
          <FlyerGeneratorView
            properties={properties}
            flyers={flyers}
            onSaveFlyer={(f) => setFlyers([f, ...flyers])}
            brandSettings={brandSettings}
          />
        )}
        {activeSub === 'reels' && (
          <ReelsGeneratorView
            properties={properties}
            reels={reels}
            onSaveReel={(r) => setReels([r, ...reels])}
          />
        )}
        {activeSub === 'social' && (
          <SocialPublishingView
            properties={properties}
            flyers={flyers}
            posts={posts}
            onSavePost={(p) => setPosts([p, ...posts])}
          />
        )}
        {activeSub === 'ads' && (
          <MetaAdsManagerView
            properties={properties}
            campaigns={campaigns}
            onSaveCampaign={(c) => {
              const exists = campaigns.some((x) => x.id === c.id);
              if (exists) {
                setCampaigns(campaigns.map((x) => (x.id === c.id ? c : x)));
              } else {
                setCampaigns([c, ...campaigns]);
              }
            }}
          />
        )}
        {activeSub === 'library' && <CreativeLibraryView flyers={flyers} />}
        {activeSub === 'analytics' && <CampaignAnalyticsView campaigns={campaigns} />}
        {activeSub === 'settings' && (
          <MarketingSettingsView
            brandSettings={brandSettings}
            onSaveBrandSettings={(s) => setBrandSettings(s)}
          />
        )}
      </main>
    </div>
  );
};
