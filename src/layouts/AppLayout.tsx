import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Search, Sparkles } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { MobileBottomNav } from '../components/MobileBottomNav';
import { Sidebar } from '../components/Sidebar';
import { useLocalStorage } from '../hooks/useLocalStorage';

export function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useLocalStorage(
    'rh.sidebarCollapsed',
    false
  );
  const [secondaryOpen, setSecondaryOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!secondaryOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setSecondaryOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSecondaryOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [secondaryOpen]);

  return (
    // `100dvh` follows the visible viewport on phones (the URL bar no longer hides the bottom navigation);
    // `h-screen` is the fallback for browsers that do not know the unit.
    <div
      className="flex h-screen w-full overflow-hidden bg-[#0F1115] text-[#F2EFE9]"
      style={{ height: '100dvh' }}
    >
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={false}
        onCloseMobile={() => {}}
      />

      {/* Side safe-area padding keeps content clear of a landscape notch; it is zero on desktop. */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:p-0">
        {/* Compact mobile header: logo without tagline + quick search + secondary menu (Challenges). */}
        <header className="relative flex min-h-12 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#12151B] px-3 py-0.5 pt-[env(safe-area-inset-top)] md:hidden">
          <Link
            to="/"
            aria-label="Wonder home"
            className="rounded-lg py-0.5 focus-visible:outline-2 focus-visible:outline-[#8B7CF6]"
          >
            <BrandMark compact />
          </Link>

          <div ref={menuRef} className="flex items-center gap-1">
            <Link
              to="/"
              aria-label="Search or start another topic"
              title="Search or start another topic"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1A1E26] hover:text-[#F2EFE9]"
            >
              <Search className="h-4.5 w-4.5" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={() => setSecondaryOpen((prev) => !prev)}
              aria-expanded={secondaryOpen}
              aria-haspopup="menu"
              aria-label="More destinations"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1A1E26] hover:text-[#F2EFE9]"
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            </button>

            {secondaryOpen && (
              <div
                role="menu"
                aria-label="Secondary navigation"
                className="absolute top-full right-3 z-50 mt-1 w-48 rounded-xl border border-white/[0.1] bg-[#15181E] p-1.5 shadow-xl"
              >
                <Link
                  role="menuitem"
                  to="/challenges"
                  onClick={() => setSecondaryOpen(false)}
                  className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
                >
                  <Sparkles className="h-4 w-4 text-[#A78BFA]" aria-hidden="true" />
                  Challenges
                </Link>
                <Link
                  role="menuitem"
                  to="/"
                  onClick={() => setSecondaryOpen(false)}
                  className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-xs font-medium text-[#9CA3AF] hover:bg-[#1E232D] hover:text-[#F2EFE9]"
                >
                  <Search className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                  New topic search
                </Link>
              </div>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <Outlet />
        </main>

        <MobileBottomNav />
      </div>
    </div>
  );
}
