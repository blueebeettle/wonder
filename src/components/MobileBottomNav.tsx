import { NavLink } from 'react-router-dom';
import { NAV_ITEMS } from './navItems';

const PRIMARY_ITEMS = NAV_ITEMS.filter((item) => item.primary);

/**
 * Bottom navigation for narrow viewports (below `md`). It sits in the layout's flex column rather than floating
 * over the page, so it can never cover content, and it pads for the device's home-indicator safe area.
 * Challenges is secondary: it stays reachable from the menu in the header.
 */
export function MobileBottomNav() {
  return (
    <nav
      aria-label="Main"
      className="shrink-0 border-t border-white/[0.07] bg-[#12151B] pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="flex items-stretch">
        {PRIMARY_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <li key={to} className="min-w-0 flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `relative flex min-h-14 min-w-11 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#8B7CF6] ${
                  isActive
                    ? 'text-[#F2EFE9]'
                    : 'text-[#9CA3AF] active:text-[#F2EFE9]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-[#8B7CF6]"
                    />
                  )}
                  <Icon
                    className={`h-5 w-5 shrink-0 ${
                      isActive ? 'text-[#8B7CF6]' : 'text-[#6B7280]'
                    }`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="max-w-full truncate leading-none">
                    {label}
                  </span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
