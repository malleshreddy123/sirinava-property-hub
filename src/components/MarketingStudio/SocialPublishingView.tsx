import React, { useState } from 'react';
import { Calendar, CheckCircle2, Plus, Share2, Sparkles, Send } from 'lucide-react';
import { PropertyRecord } from '../../types/property';
import { SocialPost, FlyerAsset } from '../../types/marketing';

interface SocialPublishingViewProps {
  properties: PropertyRecord[];
  flyers: FlyerAsset[];
  posts: SocialPost[];
  onSavePost: (post: SocialPost) => void;
}

export const SocialPublishingView: React.FC<SocialPublishingViewProps> = ({
  properties,
  flyers,
  posts,
  onSavePost,
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(properties[0]?.id || '');
  const [platform, setPlatform] = useState<'Facebook' | 'Instagram' | 'Both'>('Both');
  const [caption, setCaption] = useState<string>('Explore luxury living at its finest. Book your site visit today!');
  const [successMsg, setSuccessMsg] = useState(false);

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || properties[0];

  const handlePublishNow = () => {
    if (!selectedProperty) return;
    const newPost: SocialPost = {
      id: `post-${Date.now()}`,
      propertyId: selectedProperty.id,
      title: selectedProperty.title,
      platform,
      caption,
      scheduledTimeIso: new Date().toISOString(),
      status: 'Published',
    };
    onSavePost(newPost);
    setSuccessMsg(true);
    setTimeout(() => setSuccessMsg(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-950 flex items-center gap-2">
            <Share2 className="w-5 h-5 text-teal-700" />
            Organic Social Media Publishing & Calendar
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Connect Meta Graph API to publish or schedule property flyers and captions to Facebook & Instagram.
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
              Target Platform
            </label>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as any)}
              className="w-full h-10 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
            >
              <option value="Both">Facebook & Instagram (Both)</option>
              <option value="Facebook">Facebook Page Only</option>
              <option value="Instagram">Instagram Professional Only</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Post Caption & Hashtags
            </label>
            <textarea
              rows={4}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full p-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700 resize-none"
            />
          </div>

          <button
            type="button"
            onClick={handlePublishNow}
            className="w-full h-11 bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            {successMsg ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                Published to Meta Successfully!
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                Publish to Meta Now
              </>
            )}
          </button>
        </div>

        {/* Posts History & Calendar Queue */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
          <h4 className="font-display text-sm font-bold text-slate-950 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-700" />
            Publishing Queue & History ({posts.length})
          </h4>

          {posts.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No social posts published or scheduled yet.</p>
          ) : (
            <div className="space-y-3">
              {posts.map((post) => (
                <div key={post.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{post.title}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {post.status} · {post.platform}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 line-clamp-2">{post.caption}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
