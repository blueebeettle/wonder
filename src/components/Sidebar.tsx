import { NavLink } from 'react-router-dom';
import {
  Bookmark,
  Compass,
  GitBranch,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/explore', label: 'Explore', icon: Compass },
  { to: '/trails', label: 'My Trails', icon: GitBranch },
  { to: '/saved', label: 'Saved', icon: Bookmark },
  { to: '/challenges', label: 'Challenges', icon: Sparkles },
  { to: '/profile', label: 'Profile', icon: User },
];

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/[0.07] bg-[#12151B] transition-all duration-200 ease-out md:static md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-[72px]' : 'w-64'}`}
      >
        {/* Top brand header */}
        <div className="flex h-16 items-center justify-between border-b border-white/[0.06] px-4">
          <NavLink
            to="/"
            onClick={onCloseMobile}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B7CF6]"
          >
            <BrandMark collapsed={collapsed} />
          </NavLink>

          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-[#1A1E26] hover:text-[#F2EFE9] md:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onCloseMobile}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  collapsed ? 'justify-center px-2' : ''
                } ${
                  isActive
                    ? 'bg-[#1D222B] text-[#F2EFE9] shadow-[inset_2px_0_0_#8B7CF6]'
                    : 'text-[#9CA3AF] hover:bg-[#181C23] hover:text-[#F2EFE9]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      isActive
                        ? 'text-[#8B7CF6]'
                        : 'text-[#6B7280] group-hover:text-[#9CA3AF]'
                    }`}
                    strokeWidth={1.75}
                  />
                  {!collapsed && <span className="truncate">{label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Bottom collapse control (desktop) */}
        <div className="hidden border-t border-white/[0.06] p-3 md:block">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-[#9CA3AF] transition-colors hover:bg-[#1A1E26] hover:text-[#F2EFE9] ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="h-4 w-4 shrink-0" />
                <span>Collapse sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
