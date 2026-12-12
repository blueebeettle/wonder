import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { MobileBottomNav } from '../components/MobileBottomNav';
import { Sidebar } from '../components/Sidebar';
import { useLocalStorage } from '../hooks/useLocalStorage';

export function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useLocalStorage(
    'rh.sidebarCollapsed',
    false
  );
  const [mobileOpen, setMobileOpen] = useState(false);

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
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      {/* Side safe-area padding keeps content clear of a landscape notch; it is zero on desktop. */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:p-0">
        {/* Mobile header. The menu is the secondary navigation: it lists every section, including Challenges. */}
        <header className="flex min-h-14 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#12151B] px-4 pt-[env(safe-area-inset-top)] md:hidden">
          <BrandMark />
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#1A1E26] text-[#F2EFE9]"
          >
            <Menu className="h-5 w-5" />
          </button>
        </header>

        <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <Outlet />
        </main>

        <MobileBottomNav />
      </div>
    </div>
  );
}
