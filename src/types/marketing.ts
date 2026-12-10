import { PropertyRecord } from './property';

export type MarketingSubView =
  | 'dashboard'
  | 'copy'
  | 'flyer'
  | 'reels'
  | 'social'
  | 'ads'
  | 'library'
  | 'analytics'
  | 'settings';

export type MarketingLanguage = 'English' | 'Telugu' | 'Hindi' | 'English + Telugu';

export type MarketingStyle =
  | 'Luxury'
  | 'Premium'
  | 'Investment opportunity'
  | 'Family living'
  | 'Project launch'
  | 'Limited-period offer'
  | 'Informational';

export type FlyerFormat =
  | 'Instagram portrait (1080x1350)'
  | 'Instagram square (1080x1080)'
  | 'Instagram Story (1080x1920)'
  | 'Facebook portrait'
  | 'Facebook landscape'
  | 'WhatsApp promotional';

export type FlyerDesignStyle =
  | 'Luxury Premium'
  | 'Modern Minimal'
  | 'Investment Opportunity'
  | 'Project Launch'
  | 'Limited Period Offer'
  | 'Ultra Luxury Villas'
  | 'Residential Apartments';

export interface MarketingCopyResult {
  headline: string;
  subheadline: string;
  projectDescription: string;
  shortPromo: string;
  instagramCaption: string;
  facebookCaption: string;
  whatsappMessage: string;
  adHeadline: string;
  adDescription: string;
  callToAction: string;
  hashtags: string[];
  youtubeDescription: string;
}

export interface FlyerAsset {
  id: string;
  propertyId: string;
  propertyTitle: string;
  format: FlyerFormat;
  designStyle: FlyerDesignStyle;
  headline: string;
  priceText: string;
  imageUrl: string;
  createdAtMs: number;
  approved: boolean;
}

export interface ReelsJob {
  id: string;
  propertyId: string;
  propertyTitle: string;
  durationSec: 15 | 30 | 45 | 60;
  format: 'Instagram Reels' | 'Facebook Reels' | 'YouTube Shorts';
  concept: string;
  hook: string;
  voiceoverScript: string;
  status: 'Draft' | 'Generating Voiceover' | 'Assembling Video' | 'Ready' | 'Published';
  createdAtMs: number;
}

export interface SocialPost {
  id: string;
  propertyId: string;
  title: string;
  platform: 'Facebook' | 'Instagram' | 'Both';
  caption: string;
  mediaUrl?: string;
  scheduledTimeIso: string;
  status: 'Draft' | 'Scheduled' | 'Published' | 'Failed';
}

export interface AdCampaign {
  id: string;
  propertyId: string;
  campaignName: string;
  objective: 'Lead Generation' | 'Traffic' | 'Engagement';
  budgetAmount: number;
  currency: string;
  scheduleDays: number;
  targetLocation: string;
  status: 'Draft Pending Approval' | 'Active Paused' | 'Active' | 'Completed';
  impressions: number;
  clicks: number;
  leads: number;
  spend: number;
  approved: boolean;
  createdAtMs: number;
}

export interface MarketingBrandSettings {
  companyName: string;
  logoUrl: string;
  phone: string;
  whatsappNumber: string;
  website: string;
  primaryColor: string;
  accentColor: string;
}
