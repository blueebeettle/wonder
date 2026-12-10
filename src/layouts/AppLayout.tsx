import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { Sidebar } from '../components/Sidebar';
import { useLocalStorage } from '../hooks/useLocalStorage';

export function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useLocalStorage(
    'rh.sidebarCollapsed',
    false
  );
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0F1115] text-[#F2EFE9]">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile header */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#12151B] px-4 md:hidden">
          <BrandMark />
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-lg border border-white/10 bg-[#1A1E26] p-2 text-[#F2EFE9]"
          >
            <Menu className="h-4 w-4" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
