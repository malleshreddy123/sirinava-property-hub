import React from 'react';
import { Columns2, LayoutList, LogOut, Map as MapIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { ExplorerViewMode } from './SearchFilterBar';

export type AppSection = 'explore' | 'areas' | 'map' | 'trends' | 'insights' | 'news' | 'saved' | 'alerts' | 'admin' | 'marketing';

interface NavbarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  viewMode: ExplorerViewMode;
  isExplorerView: boolean;
  onViewModeChange: (mode: ExplorerViewMode) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeSection,
  onNavigate,
  viewMode,
  isExplorerView,
  onViewModeChange,
}) => {
  const { user, profile, isAdmin, signInWithGoogle, logout } = useAuth();

  const navLinkClass = (active: boolean) =>
    `whitespace-nowrap shrink-0 h-16 inline-flex items-center text-[13px] transition-colors border-b-2 cursor-pointer ${
      active
        ? 'text-slate-950 font-semibold border-teal-700'
        : 'text-slate-600 font-medium border-transparent hover:text-slate-950 hover:border-slate-300'
    }`;

  const displayName = profile?.displayName || user?.email || 'Account';
  const userInitials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';

  return (
    <header className="sticky top-0 z-40 shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200/85">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 xl:gap-8">
        {/* Zone 1: Brand Logo & Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('explore')}
          aria-label="Sirinava Estates"
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-lg py-0.5 pr-1 cursor-pointer"
        >
          <span className="h-10 w-24 overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/SIRINAVA_Final_Logo_Design_PNG_1e9b8b06.png"
              alt="Sirinava — Building Your Future On Solid Surface"
              className="h-[88px] w-auto max-w-none shrink-0 pointer-events-none select-none"
            />
          </span>
          <span className="h-5 w-px bg-slate-200 hidden sm:inline-block" aria-hidden="true" />
          <span className="font-display text-[15px] font-semibold tracking-tight text-teal-900 hidden sm:inline">
            Estates
          </span>
        </button>

        {/* Zone 2: Primary Discovery Navigation */}
        <nav className="hidden lg:flex items-center gap-5 xl:gap-7" aria-label="Primary Navigation">
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className={navLinkClass(activeSection === 'explore' || activeSection === 'map')}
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
        </nav>

        {/* Zone 3: View Mode Switcher (List | Split | Map) & Account */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div
            className="flex items-center gap-0.5 p-1 h-9 bg-slate-100/90 border border-slate-200/80 rounded-xl shrink-0"
            role="group"
            aria-label="Property View Mode"
          >
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              aria-pressed={isExplorerView && viewMode === 'grid'}
              className={`inline-flex items-center gap-1.5 px-2.5 h-full text-[12.5px] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                isExplorerView && viewMode === 'grid'
                  ? 'bg-white text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-600 font-medium hover:text-slate-950'
              }`}
            >
              <LayoutList
                className={`w-3.5 h-3.5 ${
                  isExplorerView && viewMode === 'grid' ? 'text-teal-700' : ''
                }`}
              />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('split')}
              aria-pressed={isExplorerView && viewMode === 'split'}
              className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 h-full text-[12.5px] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                isExplorerView && viewMode === 'split'
                  ? 'bg-white text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-600 font-medium hover:text-slate-950'
              }`}
            >
              <Columns2
                className={`w-3.5 h-3.5 ${
                  isExplorerView && viewMode === 'split' ? 'text-teal-700' : ''
                }`}
              />
              <span>Split</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('map')}
              aria-pressed={isExplorerView && viewMode === 'map'}
              className={`inline-flex items-center gap-1.5 px-2.5 h-full text-[12.5px] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                isExplorerView && viewMode === 'map'
                  ? 'bg-white text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-600 font-medium hover:text-slate-950'
              }`}
            >
              <MapIcon
                className={`w-3.5 h-3.5 ${
                  isExplorerView && viewMode === 'map' ? 'text-teal-700' : ''
                }`}
              />
              <span>Map</span>
            </button>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => void logout()}
              title={`Signed in as ${profile?.email || user.email}${isAdmin ? ' (Admin)' : ''} — Click to sign out`}
              className="group inline-flex items-center gap-2 h-9 pl-1.5 pr-2.5 sm:pr-3 text-[13px] font-medium text-slate-800 bg-white border border-slate-200/90 hover:border-slate-300 hover:bg-slate-50/70 rounded-full shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full bg-teal-700 text-white text-[11px] font-semibold inline-flex items-center justify-center shrink-0">
                {userInitials}
              </span>
              <span className="hidden sm:inline max-w-[115px] xl:max-w-[140px] truncate">
                {displayName}
              </span>
              <LogOut className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 transition-colors shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="h-9 px-3.5 sm:px-4 text-[13px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
            activeSection === 'explore' || activeSection === 'map'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600'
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
      </div>
    </header>
  );
};
