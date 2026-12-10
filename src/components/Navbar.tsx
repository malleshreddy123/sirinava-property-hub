import React from 'react';
import { LogOut, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export type AppSection = 'explore' | 'areas' | 'map' | 'trends' | 'insights' | 'news' | 'saved' | 'alerts' | 'admin' | 'marketing';

interface NavbarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  savedCount: number;
  alertUnreadCount?: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeSection,
  onNavigate,
  savedCount,
  alertUnreadCount = 0,
}) => {
  const { user, profile, isAdmin, signInWithGoogle, logout } = useAuth();

  const navLinkClass = (active: boolean) =>
    `whitespace-nowrap shrink-0 text-sm font-medium transition-colors pb-1 border-b-2 ${
      active
        ? 'text-slate-950 border-teal-700'
        : 'text-slate-600 border-transparent hover:text-slate-950'
    }`;

  return (
    <header className="sticky top-0 z-40 shrink-0 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Brand Logo & Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('explore')}
          aria-label="Sirinava Estates"
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-md py-0.5 pr-1"
        >
          <span className="h-12 w-28 overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/SIRINAVA_Final_Logo_Design_PNG_1e9b8b06.png"
              alt="Sirinava — Building Your Future On Solid Surface"
              className="h-[104px] w-auto max-w-none shrink-0 pointer-events-none select-none"
            />
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-800 border-l border-slate-200 pl-2.5 hidden sm:inline">
            Estates
          </span>
        </button>

        {/* Zone 2: Navigation links */}
        <nav className="hidden lg:flex items-center gap-3.5 xl:gap-5" aria-label="Primary Navigation">
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className={navLinkClass(activeSection === 'explore')}
          >
            Explore
          </button>
          <button
            type="button"
            onClick={() => onNavigate('areas')}
            className={navLinkClass(activeSection === 'areas')}
          >
            Top Areas
          </button>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className={navLinkClass(activeSection === 'map')}
          >
            Map View
          </button>
          <button
            type="button"
            onClick={() => onNavigate('trends')}
            className={navLinkClass(activeSection === 'trends')}
          >
            Trends
          </button>
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            className={navLinkClass(activeSection === 'insights')}
          >
            Insights
          </button>
          <button
            type="button"
            onClick={() => onNavigate('news')}
            className={navLinkClass(activeSection === 'news')}
          >
            News
          </button>
          <button
            type="button"
            onClick={() => onNavigate('saved')}
            className={navLinkClass(activeSection === 'saved')}
          >
            Saved{savedCount > 0 ? ` (${savedCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            className={navLinkClass(activeSection === 'alerts')}
          >
            Alerts{alertUnreadCount > 0 ? ` (${alertUnreadCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('marketing')}
            className={navLinkClass(activeSection === 'marketing')}
          >
            AI Studio
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={navLinkClass(activeSection === 'admin')}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void logout()}
              title={`Signed in as ${profile?.email || user.email}${isAdmin ? ' (Admin)' : ''} — Click to sign out`}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <UserCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="max-w-[140px] truncate">
                {profile?.displayName || user.email}
              </span>
              <LogOut className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </div>

      {/* Mobile & Tablet Navigation Row (below lg) */}
      <div className="lg:hidden border-t border-slate-100 px-4 py-2 flex items-center justify-between gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => onNavigate('explore')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'explore' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Explore
        </button>
        <button
          type="button"
          onClick={() => onNavigate('areas')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'areas' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Top Areas
        </button>
        <button
          type="button"
          onClick={() => onNavigate('map')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'map' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Map View
        </button>
        <button
          type="button"
          onClick={() => onNavigate('trends')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'trends' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Trends
        </button>
        <button
          type="button"
          onClick={() => onNavigate('insights')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'insights' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Insights
        </button>
        <button
          type="button"
          onClick={() => onNavigate('news')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'news' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          News
        </button>
        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'saved' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Saved{savedCount > 0 ? ` (${savedCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('alerts')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'alerts' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Alerts{alertUnreadCount > 0 ? ` (${alertUnreadCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
            activeSection === 'admin' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          Admin Studio
        </button>
      </div>
    </header>
  );
};
